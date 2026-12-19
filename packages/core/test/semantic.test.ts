import { describe, expect, it } from 'vitest';
import { HttpSemanticIndex, NullSemanticIndex, SemanticSync, SemanticUnavailableError, type SemanticIndex, type SemanticNote } from '../src/index';
import { MemoryStorage } from './memory-storage';

const note = (title: string, body: string) => `<html><head><title>${title}</title><meta name="keywords" content="t1"></head><body>${body}</body></html>`;

class FakeIndex implements SemanticIndex {
  known = new Map<string, string>();
  uploads: SemanticNote[][] = [];
  async available() { return true; }
  async sync(stamps: { path: string; stamp: string }[]) {
    const stale = stamps.filter((s) => this.known.get(s.path) !== s.stamp).map((s) => s.path);
    const wanted = new Set(stamps.map((s) => s.path));
    const gone = [...this.known.keys()].filter((p) => !wanted.has(p));
    gone.forEach((p) => this.known.delete(p));
    return { stale, removed: gone.length };
  }
  async upsert(notes: SemanticNote[]) { this.uploads.push(notes); notes.forEach((n) => this.known.set(n.path, n.stamp)); }
  async remove(paths: string[]) { paths.forEach((p) => this.known.delete(p)); }
  async search(): Promise<never[]> { return []; }
}

describe('SemanticSync', () => {
  it('uploads only stale notes, with chunks, tags and title', async () => {
    const storage = new MemoryStorage({ 'a.html': note('A', '<h1>H</h1><p>text</p>'), 'b.html': note('B', '<p>other</p>'), '.hid/c.html': note('C', '<p>x</p>'), 'x.png': 'bin' });
    const index = new FakeIndex();
    const sync = new SemanticSync(storage, index);
    expect(await sync.syncAll(await storage.list())).toBe(2);
    expect(index.uploads[0].map((n) => n.path)).toEqual(['a.html', 'b.html']);
    expect(index.uploads[0][0]).toMatchObject({ title: 'A', tags: ['t1'], chunks: [{ heading: 'H', text: 'text' }] });
    // Nothing changed: nothing is uploaded; a changed note is.
    expect(await sync.syncAll(await storage.list())).toBe(0);
    storage.put('b.html', note('B', '<p>changed</p>'));
    expect(await sync.syncAll(await storage.list())).toBe(1);
  });

  it('a note that cannot be parsed does not stop the others; its older version is dropped', async () => {
    const bomb = `---\na: &a [x, x, x, x, x, x, x, x, x]\n${['b', 'c', 'd', 'e', 'f'].map((k, i) => `${k}: &${k} [${Array(9).fill(`*${'abcde'[i]}`).join(', ')}]`).join('\n')}\n---\ntext\n`;
    const storage = new MemoryStorage({ 'a.html': note('A', '<p>x</p>'), 'bad.md': bomb, 'deep.md': `${'>'.repeat(20_000)} x`, 'z.html': note('Z', '<p>y</p>') });
    const index = new FakeIndex();
    await new SemanticSync(storage, index).syncAll(await storage.list());
    const sent = index.uploads.flat();
    expect(sent.filter((n) => n.chunks.length).map((n) => n.path)).toEqual(['a.html', 'z.html']);
    expect(sent.find((n) => n.path === 'bad.md')).toMatchObject({ title: 'bad', chunks: [] });
  });

  it('removes notes the service knows but the DocRoot no longer has', async () => {
    const storage = new MemoryStorage({ 'a.html': note('A', '<p>x</p>') });
    const index = new FakeIndex();
    index.known.set('gone.html', '1:1');
    await new SemanticSync(storage, index).syncAll(await storage.list());
    expect(index.known.has('gone.html')).toBe(false);
  });

  it('leaves out notes in excluded folders and their subfolders, ignoring case, and drops the ones already indexed', async () => {
    const storage = new MemoryStorage({ 'a.html': note('A', '<p>x</p>'), 'Logs/l.html': note('L', '<p>x</p>'), 'logs/deep/d.html': note('D', '<p>x</p>'), 'Logsbook/b.html': note('B', '<p>x</p>') });
    const index = new FakeIndex();
    await new SemanticSync(storage, index).syncAll(await storage.list());
    expect(index.known.size).toBe(4);
    const sync = new SemanticSync(storage, index, ['logs']);
    await sync.syncAll(await storage.list());
    expect([...index.known.keys()].sort()).toEqual(['Logsbook/b.html', 'a.html']);
    await sync.upsert((await storage.list()).find((e) => e.path === 'Logs/l.html')!);
    expect(index.known.has('Logs/l.html')).toBe(false);
  });
});

describe('HttpSemanticIndex', () => {
  const reply = (status: number, body: unknown) => async () => ({ ok: status < 400, status, json: async () => body });

  it('sends the token and the JSON body and returns hits', async () => {
    const calls: { url: string; init: { headers: Record<string, string>; body?: string } }[] = [];
    const index = new HttpSemanticIndex('http://127.0.0.1:7731/', 'tok', async (url, init) => { calls.push({ url, init }); return reply(200, { hits: [{ path: 'a.html', score: 0.9 }] })(); });
    expect(await index.search('cheese', { k: 3 })).toEqual([{ path: 'a.html', score: 0.9 }]);
    expect(calls[0].url).toBe('http://127.0.0.1:7731/v1/search');
    expect(calls[0].init.headers.Authorization).toBe('Bearer tok');
    expect(JSON.parse(calls[0].init.body!)).toEqual({ query: 'cheese', k: 3 });
  });

  it('turns failures into SemanticUnavailableError with a reason', async () => {
    await expect(new HttpSemanticIndex('http://x', 't', reply(401, { error: 'x' })).search('q')).rejects.toThrow(/wrong token/);
    await expect(new HttpSemanticIndex('http://x', 't', reply(503, {})).search('q')).rejects.toThrow(/still loading/);
    await expect(new HttpSemanticIndex('http://x', 't', async () => { throw new Error('ECONNREFUSED'); }).search('q')).rejects.toThrow(SemanticUnavailableError);
    expect(await new HttpSemanticIndex('http://x', 't', async () => { throw new Error('down'); }).available()).toBe(false);
    expect(await new HttpSemanticIndex('http://x', 't', reply(200, { ready: true })).available()).toBe(true);
  });

  it('the null index is unavailable and refuses searches', async () => {
    const none = new NullSemanticIndex();
    expect(await none.available()).toBe(false);
    await expect(none.search()).rejects.toThrow(SemanticUnavailableError);
  });
});
