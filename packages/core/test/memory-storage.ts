// In-memory Storage used by tests.
import { WriteConflictError, type Storage, type StorageEntry } from '../src';

export class MemoryStorage implements Storage {
  files = new Map<string, string>();
  dirs = new Set<string>();
  writes = 0;
  /** DocRoot location counted into the path length; tests set it to reach the limit. */
  root = '';
  private times = new Map<string, number>();
  private clock = 0;

  constructor(files: Record<string, string> = {}) {
    for (const [p, c] of Object.entries(files)) this.put(p, c);
  }

  put(path: string, content: string): void {
    const parts = path.split('/');
    for (let i = 1; i < parts.length; i++) this.dirs.add(parts.slice(0, i).join('/'));
    this.files.set(path, content);
    this.times.set(path, ++this.clock);
  }

  async list(): Promise<StorageEntry[]> {
    const entry = (path: string, kind: 'file' | 'dir'): StorageEntry =>
      ({ path, kind, size: this.files.get(path)?.length ?? 0, modified: this.times.get(path) ?? 0 });
    return [...[...this.dirs].map((p) => entry(p, 'dir')), ...[...this.files.keys()].map((p) => entry(p, 'file'))];
  }

  async readText(path: string): Promise<string> {
    const c = this.files.get(path);
    if (c === undefined) throw new Error(`not found: ${path}`);
    return c;
  }

  async writeText(path: string, content: string, expected?: string): Promise<void> {
    if (expected !== undefined && (this.files.get(path) ?? '') !== expected) throw new WriteConflictError(path);
    this.writes++;
    this.put(path, content);
  }

  async writeBinary(path: string, data: Uint8Array): Promise<void> {
    if (this.files.has(path)) throw new Error(`exists: ${path}`);
    this.put(path, `binary:${data.length}`);
  }

  async mkdir(path: string): Promise<void> {
    this.dirs.add(path);
  }

  async copy(from: string, to: string): Promise<void> {
    if (this.files.has(to)) throw new Error(`exists: ${to}`);
    this.put(to, await this.readText(from));
  }

  async rename(from: string, to: string): Promise<void> {
    const move = (p: string) => (p === from ? to : p.startsWith(`${from}/`) ? to + p.slice(from.length) : p);
    this.files = new Map([...this.files].map(([p, c]) => [move(p), c]));
    this.dirs = new Set([...this.dirs].map(move));
  }

  async remove(path: string): Promise<void> {
    for (const p of [...this.files.keys()]) if (p === path || p.startsWith(`${path}/`)) this.files.delete(p);
    for (const p of [...this.dirs]) if (p === path || p.startsWith(`${path}/`)) this.dirs.delete(p);
  }

  async watch(): Promise<() => void> {
    return () => {};
  }
}
