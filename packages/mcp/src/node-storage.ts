// Storage over a folder on the local disk for the headless server; the same contract as the app's LocalFsStorage (D13).
import { watch, type FSWatcher } from 'node:fs';
import { cp, lstat, mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { dirname, join, resolve, sep } from 'node:path';
import { normalizeDocRootPath, WriteConflictError, type Storage, type StorageChange, type StorageEntry } from '@notwik/core';

const STAT_CONCURRENCY = 24;

/**
 * The absolute path of a DocRoot path. '..' and absolute paths are rejected by the normalization; a symbolic link must not lead outside
 * (T197), so the nearest existing ancestor is checked where it really is, like in the desktop app.
 */
export async function resolveInside(root: string, path: string): Promise<string> {
  const full = resolve(root, ...normalizeDocRootPath(path).split('/'));
  const inside = (base: string, p: string) => p === base || p.startsWith(base + sep);
  if (!inside(root, full)) throw new Error(`outside the DocRoot: ${path}`);
  for (let probe = full; probe !== root; probe = dirname(probe)) {
    let real: string;
    try {
      real = await realpath(probe);
    } catch {
      // Not there yet: its parent decides. A link whose target is missing could still create something outside.
      if (await lstat(probe).then((s) => s.isSymbolicLink(), () => false)) throw new Error(`outside the DocRoot: ${path}`);
      continue;
    }
    if (!inside(await realpath(root), real)) throw new Error(`outside the DocRoot: ${path}`);
    break;
  }
  return full;
}

const REASONS: Record<string, string> = {
  ENOENT: 'not found', EEXIST: 'already exists', ERR_FS_CP_EEXIST: 'already exists', EACCES: 'access denied', EPERM: 'access denied', EISDIR: 'is a folder',
  ENOTDIR: 'not a folder', ENOSPC: 'the disk is full', ENAMETOOLONG: 'the name is too long',
};

/** Errors of the file system name the place on the server; browsers and MCP clients get the DocRoot path instead (T204). */
async function named<T>(path: string, action: Promise<T>): Promise<T> {
  try {
    return await action;
  } catch (e) {
    const { code } = e as NodeJS.ErrnoException;
    if (typeof code !== 'string') throw e;
    throw Object.assign(new Error(`${path}: ${REASONS[code] ?? code}`, { cause: e }), { code });
  }
}

export class NodeStorage implements Storage {
  readonly root: string;
  private watcher: FSWatcher | null = null;
  private watchListeners = new Set<(change: StorageChange) => void>();
  /** The last write queued for a file. */
  private writing = new Map<string, Promise<void>>();

  constructor(root: string) {
    this.root = resolve(root);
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

  async readText(path: string): Promise<string> {
    return named(path, readFile(await resolveInside(this.root, path), 'utf8'));
  }

  async writeText(path: string, content: string, expected?: string): Promise<void> {
    const target = await resolveInside(this.root, path);
    await named(path, mkdir(dirname(target), { recursive: true }));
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
    await named(path, done).finally(() => { if (this.writing.get(target) === settled) this.writing.delete(target); });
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
    const target = await resolveInside(this.root, path);
    await named(path, mkdir(dirname(target), { recursive: true }).then(() => writeFile(target, data, { flag: 'wx' })));
  }

  async mkdir(path: string): Promise<void> {
    await named(path, mkdir(await resolveInside(this.root, path), { recursive: true }));
  }

  async copy(from: string, to: string): Promise<void> {
    const [source, target] = [await resolveInside(this.root, from), await resolveInside(this.root, to)];
    await named(to, mkdir(dirname(target), { recursive: true }));
    await named(`${from} → ${to}`, cp(source, target, { errorOnExist: true, force: false }));
  }

  async rename(from: string, to: string): Promise<void> {
    const [source, target] = [await resolveInside(this.root, from), await resolveInside(this.root, to)];
    if (await stat(target).then(() => true, () => false)) throw new Error(`exists: ${to}`);
    await named(to, mkdir(dirname(target), { recursive: true }));
    await named(`${from} → ${to}`, rename(source, target));
  }

  async remove(path: string): Promise<void> {
    await named(path, rm(await resolveInside(this.root, path), { recursive: true }));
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
