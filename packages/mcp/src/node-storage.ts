// Storage over a folder on the local disk for the headless server; the same contract as the app's LocalFsStorage (D13).
import { watch, type FSWatcher } from 'node:fs';
import { cp, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { dirname, join, resolve, sep } from 'node:path';
import { normalizeDocRootPath, WriteConflictError, type Storage, type StorageChange, type StorageEntry } from '@notwik/core';

const STAT_CONCURRENCY = 24;

export class NodeStorage implements Storage {
  readonly root: string;
  private watcher: FSWatcher | null = null;
  private watchListeners = new Set<(change: StorageChange) => void>();
  /** The last write queued for a file. */
  private writing = new Map<string, Promise<void>>();

  constructor(root: string) {
    this.root = resolve(root);
  }

  /** The absolute path of a DocRoot path; '..' and absolute paths are rejected by the normalization. */
  private abs(path: string): string {
    const full = resolve(this.root, ...normalizeDocRootPath(path).split('/'));
    if (full !== this.root && !full.startsWith(this.root + sep)) throw new Error(`outside the DocRoot: ${path}`);
    return full;
  }

  async list(): Promise<StorageEntry[]> {
    const out: StorageEntry[] = [];
    const dirs: { abs: string; prefix: string }[] = [{ abs: this.root, prefix: '' }];
    const files: { abs: string; path: string }[] = [];
    while (dirs.length) {
      const batch = dirs.splice(0, STAT_CONCURRENCY);
      await Promise.all(batch.map(async ({ abs, prefix }) => {
        let entries;
        try {
          entries = await readdir(abs, { withFileTypes: true });
        } catch {
          return; // Removed meanwhile.
        }
        for (const e of entries) {
          if (e.isSymbolicLink()) continue;
          const path = prefix ? `${prefix}/${e.name}` : e.name;
          const full = join(abs, e.name);
          if (e.isDirectory()) {
            out.push({ path, kind: 'dir', size: 0, modified: 0 });
            dirs.push({ abs: full, prefix: path });
          } else if (e.isFile()) {
            files.push({ abs: full, path });
          }
        }
      }));
    }
    let next = 0;
    const workers = Array.from({ length: Math.min(STAT_CONCURRENCY, files.length) }, async () => {
      while (next < files.length) {
        const { abs, path } = files[next++];
        try {
          const s = await stat(abs);
          out.push({ path, kind: 'file', size: s.size, modified: Math.trunc(s.mtimeMs) });
        } catch {
          // Removed meanwhile.
        }
      }
    });
    await Promise.all(workers);
    return out;
  }

  readText(path: string): Promise<string> {
    return readFile(this.abs(path), 'utf8');
  }

  async writeText(path: string, content: string, expected?: string): Promise<void> {
    const target = this.abs(path);
    await mkdir(dirname(target), { recursive: true });
    // One write to a file at a time, so that nothing of this process comes between the comparison and the rename.
    const write = async () => {
      const temp = `${target}.${randomBytes(4).toString('hex')}.tmp`;
      try {
        await writeFile(temp, content, 'utf8');
        if (expected !== undefined && (await this.currentText(target)) !== expected) throw new WriteConflictError(path);
        await rename(temp, target);
      } catch (e) {
        await rm(temp, { force: true });
        throw e;
      }
    };
    const done = (this.writing.get(target) ?? Promise.resolve()).then(write);
    const settled = done.catch(() => {});
    this.writing.set(target, settled);
    await done.finally(() => { if (this.writing.get(target) === settled) this.writing.delete(target); });
  }

  /** Content of a file, '' when there is none. */
  private async currentText(target: string): Promise<string> {
    try {
      return await readFile(target, 'utf8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return '';
      throw e;
    }
  }

  async writeBinary(path: string, data: Uint8Array): Promise<void> {
    const target = this.abs(path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, data, { flag: 'wx' });
  }

  async mkdir(path: string): Promise<void> {
    await mkdir(this.abs(path), { recursive: true });
  }

  async copy(from: string, to: string): Promise<void> {
    const target = this.abs(to);
    await mkdir(dirname(target), { recursive: true });
    await cp(this.abs(from), target, { errorOnExist: true, force: false });
  }

  async rename(from: string, to: string): Promise<void> {
    const target = this.abs(to);
    if (await stat(target).then(() => true, () => false)) throw new Error(`exists: ${to}`);
    await mkdir(dirname(target), { recursive: true });
    await rename(this.abs(from), target);
  }

  async remove(path: string): Promise<void> {
    await rm(this.abs(path), { recursive: true });
  }

  /** Shared recursive watcher per NodeStorage instance (avoids duplicate OS/inotify watchers when MCP and web SSE both subscribe). */
  async watch(onChange: (change: StorageChange) => void): Promise<() => void> {
    this.watchListeners.add(onChange);
    if (!this.watcher) {
      const watcher = watch(this.root, { recursive: true }, (_event, name) => {
        const change: StorageChange = { kind: 'other', paths: name ? [String(name).split(sep).join('/')] : [] };
        for (const cb of this.watchListeners) cb(change);
      });
      watcher.on('error', () => {});
      this.watcher = watcher;
    }
    return () => {
      this.watchListeners.delete(onChange);
      if (this.watchListeners.size === 0 && this.watcher) {
        this.watcher.close();
        this.watcher = null;
      }
    };
  }
}
