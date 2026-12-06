// Storage over a folder on the local disk for the headless server; the same contract as the app's LocalFsStorage (D13).
import './dom';
import { watch } from 'node:fs';
import { cp, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { dirname, join, resolve, sep } from 'node:path';
import { normalizeDocRootPath, type Storage, type StorageChange, type StorageEntry } from '@notwik/core';

export class NodeStorage implements Storage {
  readonly root: string;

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
    const walk = async (dir: string, prefix: string): Promise<void> => {
      for (const e of await readdir(dir, { withFileTypes: true })) {
        const path = prefix ? `${prefix}/${e.name}` : e.name;
        if (e.isSymbolicLink() || !(e.isDirectory() || e.isFile())) continue;
        const s = await stat(join(dir, e.name));
        out.push({ path, kind: e.isDirectory() ? 'dir' : 'file', size: e.isDirectory() ? 0 : s.size, modified: Math.trunc(s.mtimeMs) });
        if (e.isDirectory()) await walk(join(dir, e.name), path);
      }
    };
    await walk(this.root, '');
    return out;
  }

  readText(path: string): Promise<string> {
    return readFile(this.abs(path), 'utf8');
  }

  async writeText(path: string, content: string): Promise<void> {
    const target = this.abs(path);
    await mkdir(dirname(target), { recursive: true });
    const temp = `${target}.${randomBytes(4).toString('hex')}.tmp`;
    await writeFile(temp, content, 'utf8');
    await rename(temp, target);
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

  /** Recursive watcher on the folder; paths are only a hint (the server re-lists), rename and create events look the same. */
  async watch(onChange: (change: StorageChange) => void): Promise<() => void> {
    const watcher = watch(this.root, { recursive: true }, (_event, name) => onChange({ kind: 'other', paths: name ? [String(name).split(sep).join('/')] : [] }));
    watcher.on('error', () => {});
    return () => watcher.close();
  }
}
