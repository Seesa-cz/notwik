import { mkdtemp, mkdir, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { NodeStorage } from '../src/node-storage';
import { SemanticUnavailableError, type SemanticIndex } from '@notwik/core';
import { NotwikTools } from '../src/tools';

const note = (title: string, tags: string, body: string) =>
  `<!DOCTYPE html>\n<html><head><title>${title}</title><meta name="keywords" content="${tags}"></head>\n<body>${body}</body></html>\n`;

let root: string;
let tools: NotwikTools;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'notwik-mcp-'));
  await mkdir(join(root, 'sub'));
  await mkdir(join(root, 'undescribed'));
  await mkdir(join(root, '.hidden'));
  await writeFile(join(root, 'sub', '.notwik.yaml'), 'description: Subcategory notes.\n');
  await writeFile(join(root, 'A.html'), note('Alpha', 'x, y', '<p>Hello world <a href="sub/B.html">b</a> <a href="gone.html">gone</a></p>'));
  await writeFile(join(root, 'sub', 'B.html'), note('Beta', 'y', '<p>Second note about cheese <a href="../A.html">a</a></p>'));
  await writeFile(join(root, '.hidden', 'C.html'), note('Hidden', '', '<p>secret</p>'));
  await writeFile(join(root, 'image.png'), 'x');
  tools = new NotwikTools(new NodeStorage(root));
});
afterAll(() => rm(root, { recursive: true, force: true }));

describe('NotwikTools', () => {
  it('lists notes, optionally below a folder, without hidden folders', async () => {
    expect((await tools.list()).map((n) => n.path)).toEqual(['A.html', 'sub/B.html']);
    expect(await tools.list('sub')).toEqual([{ path: 'sub/B.html', title: 'Beta', tags: ['y'] }]);
  });

  it('lists tags, optionally by prefix and capped to the most used', async () => {
    expect(await tools.tags()).toEqual([{ tag: 'x', count: 1 }, { tag: 'y', count: 2 }]);
    expect(await tools.tags('Y')).toEqual([{ tag: 'y', count: 2 }]);
    expect(await tools.tags('q')).toEqual([]);
    expect(await tools.tags(undefined, 1)).toEqual([{ tag: 'y', count: 2 }]);
  });

  it('reads only the body of a note alongside title, tags and properties', async () => {
    const r = await tools.read('sub/B.html');
    expect(r.title).toBe('Beta');
    expect(r.tags).toEqual(['y']);
    expect(r.content).toBe('<p>Second note about cheese <a href="../A.html">a</a></p>');
    expect(r.content).not.toContain('<head>');
    expect(r.content).not.toContain('<title>');
  });

  it('refuses paths outside the DocRoot and non-notes', async () => {
    await expect(tools.read('../x.html')).rejects.toThrow();
    await expect(tools.read('image.png')).rejects.toThrow(/not a note/);
  });

  it('searches the body and filters by tag', async () => {
    expect((await tools.search('cheese')).map((h) => h.path)).toEqual(['sub/B.html']);
    expect((await tools.search('note', ['x']))).toEqual([]);
    expect((await tools.search('secret'))).toEqual([]);
  });

  it('reports links, backlinks and broken links', async () => {
    const a = await tools.links('A.html');
    expect(a.links).toEqual(['sub/B.html', 'gone.html']);
    expect(a.backlinks.map((b) => b.path)).toEqual(['sub/B.html']);
    expect(a.broken).toEqual(['gone.html']);
  });

  it('sees a note changed on disk', async () => {
    await new Promise((r) => setTimeout(r, 20));
    await writeFile(join(root, 'sub', 'B.html'), note('Beta', 'y', '<p>now about bread</p>'));
    expect((await tools.search('bread')).map((h) => h.path)).toEqual(['sub/B.html']);
  });
});

describe('NotwikTools write', () => {
  it('creates a note with a checked body, tags and status in a described category, and refuses undescribed categories', async () => {
    await expect(tools.create('undescribed', 'Nope')).rejects.toThrow(/notwik_set_category/);
    await expect(tools.create('brand-new', 'Nope')).rejects.toThrow(/notwik_set_category/);
    const r = await tools.create('sub', 'Fresh', '<p><span style="color:#ff0000">hi</span></p><script>x()</script>', ['new'], 'agent', 'draft');
    expect(r.path).toBe('sub/Fresh.html');
    expect(r.issues.length).toBeGreaterThan(0);
    const note = await tools.read(r.path);
    expect(note.title).toBe('Fresh');
    expect(note.tags).toEqual(['new']);
    expect(note.properties.status).toBe('draft');
    expect(note.properties.author).toBe('agent');
    expect(note.content).toContain('<span class="nw-red">hi</span>');
    expect(note.content).not.toContain('script');
    expect(note.content).not.toContain('<head>');
    expect((await tools.search('hi', ['new'])).map((h) => h.path)).toEqual(['sub/Fresh.html']);
    // A taken title gets a number.
    expect((await tools.create('sub', 'Fresh')).path).toBe('sub/Fresh 2.html');
  });

  it('replaces only the body and updates modified', async () => {
    await tools.write('A.html', '<p>replaced</p>');
    const note = await tools.read('A.html');
    expect(note.title).toBe('Alpha');
    expect(note.tags).toEqual(['x', 'y']);
    expect(note.content).toContain('<p>replaced</p>');
    expect(note.properties.modified).toMatch(/^\d{4}-\d\d-\d\dT/);
  });

  it('changes properties and refuses missing notes', async () => {
    await tools.setProperties('A.html', { title: 'Alpha 2', tags: ['z'], status: 'done' });
    const note = await tools.read('A.html');
    expect([note.title, note.tags, note.properties.status]).toEqual(['Alpha 2', ['z'], 'done']);
    await expect(tools.write('nope.html', '<p>x</p>')).rejects.toThrow();
    await expect(tools.setProperties('../x.html', {})).rejects.toThrow();
  });
});

describe('NotwikTools semantic search', () => {
  const fake = (calls: string[]): SemanticIndex => ({
    available: async () => true,
    sync: async (stamps) => { calls.push(`sync ${stamps.length}`); return { stale: stamps.map((s) => s.path), removed: 0 }; },
    upsert: async (notes) => { calls.push(`upsert ${notes.length}`); },
    remove: async () => {},
    search: async (q, o) => { calls.push(`search ${q} ${o?.mode}`); return [{ path: 'A.html', title: 'Alpha', tags: [], heading: 'H', snippet: 's', score: 0.8 }]; },
  });

  it('fails clearly without the service', async () => {
    await expect(tools.search('anything', [], 'semantic')).rejects.toThrow(SemanticUnavailableError);
  });

  it('a search answers from what the service has and never uploads; the background sync does', async () => {
    const calls: string[] = [];
    const semantic = new NotwikTools(new NodeStorage(root), fake(calls));
    const hits = await semantic.search('meaning', [], 'semantic');
    expect(hits).toEqual([{ path: 'A.html', title: 'Alpha', tags: [], snippet: 'H: s', score: 0.8 }]);
    expect(calls).toEqual(['search meaning dense']);
    await semantic.sync();
    expect(calls.find((c) => c.startsWith('sync'))).toMatch(/^sync \d+/);
    expect(calls.some((c) => c.startsWith('upsert'))).toBe(true);
    expect(semantic.status().semantic).toEqual({ enabled: true, pending: 0, syncing: false, error: '' });
    expect(semantic.indexingNote()).toBeNull();
  });

  it('reports a service that cannot be reached and retries', async () => {
    const calls: string[] = [];
    const down = { ...fake(calls), sync: async () => { throw new Error('connection refused'); } };
    const semantic = new NotwikTools(new NodeStorage(root), down, { retryMs: 10_000 });
    await semantic.sync();
    expect(semantic.indexingNote()).toContain('connection refused');
    semantic.stop();
  });

  it('asks again when the service is not ready yet and says so in the status', async () => {
    const calls: string[] = [];
    let ready = false;
    const semantic = new NotwikTools(new NodeStorage(root), { ...fake(calls), available: async () => ready }, { retryMs: 50 });
    await semantic.sync();
    expect(semantic.status().semantic.error).toContain('does not answer');
    expect(calls).toEqual([]);
    ready = true;
    await vi.waitFor(() => expect(semantic.status().semantic.error).toBe(''), { timeout: 5000 });
    expect(calls.some((c) => c.startsWith('sync'))).toBe(true);
    semantic.stop();
  });

  it('start() syncs at once and again after a change of the DocRoot', async () => {
    const calls: string[] = [];
    const semantic = new NotwikTools(new NodeStorage(root), fake(calls), { debounceMs: 50 });
    await semantic.start();
    await vi.waitFor(() => expect(calls.filter((c) => c.startsWith('sync')).length).toBe(1), { timeout: 5000 });
    await writeFile(join(root, 'Late.html'), note('Late', '', '<p>late</p>'));
    await vi.waitFor(() => expect(calls.filter((c) => c.startsWith('sync')).length).toBeGreaterThan(1), { timeout: 5000 });
    expect((await semantic.search('late')).map((h) => h.path)).toContain('Late.html');
    semantic.stop();
  });
});

it.runIf(process.platform !== 'win32')('symbolic links must not lead outside the DocRoot; a linked DocRoot itself works', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'notwik-links-'));
  await mkdir(join(dir, 'docroot', 'in'), { recursive: true });
  await mkdir(join(dir, 'outside'));
  await writeFile(join(dir, 'outside', 'secret.html'), 'secret');
  await writeFile(join(dir, 'docroot', 'in', 'a.html'), 'inside');
  await symlink(join(dir, 'outside'), join(dir, 'docroot', 'link'));
  await symlink(join(dir, 'outside', 'secret.html'), join(dir, 'docroot', 'file.html'));
  await symlink(join(dir, 'outside', 'missing'), join(dir, 'docroot', 'dangling'));
  await symlink(join(dir, 'docroot', 'in'), join(dir, 'docroot', 'local'));
  await symlink(join(dir, 'docroot'), join(dir, 'root-link'));
  for (const base of ['docroot', 'root-link']) {
    const storage = new NodeStorage(join(dir, base));
    for (const path of ['link/secret.html', 'file.html']) await expect(storage.readText(path)).rejects.toThrow('outside the DocRoot');
    for (const path of ['link/new.html', 'link/a/b.html', 'dangling', 'dangling/x.html', 'file.html']) await expect(storage.writeText(path, 'x')).rejects.toThrow('outside the DocRoot');
    await expect(storage.mkdir('dangling/x')).rejects.toThrow('outside the DocRoot');
    await expect(storage.remove('link/secret.html')).rejects.toThrow('outside the DocRoot');
    await expect(storage.rename('in/a.html', 'link/a.html')).rejects.toThrow('outside the DocRoot');
    await expect(storage.copy('in/a.html', 'link/a.html')).rejects.toThrow('outside the DocRoot');
    expect(await storage.readText('local/a.html')).toBe('inside');
    await storage.writeText('new/deep/b.html', 'ok');
    expect(await storage.readText('new/deep/b.html')).toBe('ok');
  }
  expect(await readdir(join(dir, 'outside'))).toEqual(['secret.html']);
  await rm(dir, { recursive: true });
});

describe('NotwikTools write scope', () => {
  it('reads the whole DocRoot but writes only below the write folder', async () => {
    const limited = new NotwikTools(new NodeStorage(root), undefined, { writeDir: 'sub/' });
    expect(limited.writeDir).toBe('sub');
    expect((await limited.list()).map((n) => n.path)).toContain('A.html');
    const before = (await limited.read('A.html')).content;
    expect((await limited.search('beta')).length).toBeGreaterThan(0);
    // Inside the folder: fine.
    expect((await limited.write('sub/B.html', '<p>Updated cheese</p>')).path).toBe('sub/B.html');
    expect((await limited.create('sub', 'Scoped note')).path).toMatch(/^sub\//);
    await limited.setProperties('sub/B.html', { status: 'active' });
    // Outside: refused, and nothing is written.
    await expect(limited.write('A.html', '<p>no</p>')).rejects.toThrow(/limited to category "sub"/);
    await expect(limited.setProperties('A.html', { title: 'No' })).rejects.toThrow(/limited/);
    await expect(limited.create('', 'Outside')).rejects.toThrow(/limited/);
    await expect(limited.create('subx', 'Sibling with the same prefix')).rejects.toThrow(/limited/);
    expect((await limited.read('A.html')).content).toBe(before);
  });

  it("'.' and an empty value mean the whole DocRoot", () => {
    expect(new NotwikTools(new NodeStorage(root), undefined, { writeDir: '.' }).writeDir).toBe('');
    expect(new NotwikTools(new NodeStorage(root)).writeDir).toBe('');
  });
});
