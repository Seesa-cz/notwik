import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
  await mkdir(join(root, '.hidden'));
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

  it('reads a note with title, tags and properties', async () => {
    const r = await tools.read('sub/B.html');
    expect(r.title).toBe('Beta');
    expect(r.tags).toEqual(['y']);
    expect(r.content).toContain('cheese');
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
  it('creates a note with a checked body and tags, then finds it', async () => {
    const r = await tools.create('sub', 'Fresh', '<p><span style="color:#ff0000">hi</span></p><script>x()</script>', ['new']);
    expect(r.path).toBe('sub/Fresh.html');
    expect(r.issues.length).toBeGreaterThan(0);
    const note = await tools.read(r.path);
    expect(note.title).toBe('Fresh');
    expect(note.tags).toEqual(['new']);
    expect(note.content).toContain('<span class="nw-red">hi</span>');
    expect(note.content).not.toContain('script');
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
  it('fails clearly without the service, and with it uploads changed notes and returns scored hits', async () => {
    await expect(tools.search('anything', [], 'semantic')).rejects.toThrow(SemanticUnavailableError);
    const calls: string[] = [];
    const fake: SemanticIndex = {
      available: async () => true,
      sync: async (stamps) => { calls.push(`sync ${stamps.length}`); return { stale: stamps.map((s) => s.path), removed: 0 }; },
      upsert: async (notes) => { calls.push(`upsert ${notes.length}`); },
      remove: async () => {},
      search: async (q, o) => { calls.push(`search ${q} ${o?.mode}`); return [{ path: 'A.html', title: 'Alpha', tags: [], heading: 'H', snippet: 's', score: 0.8 }]; },
    };
    const semantic = new NotwikTools(new NodeStorage(root), fake);
    const hits = await semantic.search('meaning', [], 'semantic');
    expect(hits).toEqual([{ path: 'A.html', title: 'Alpha', tags: [], snippet: 'H: s', score: 0.8 }]);
    expect(calls[0]).toMatch(/^sync \d+/);
    expect(calls).toContain('search meaning dense');
    expect((await semantic.search('x', [], 'hybrid')).length).toBe(1);
    expect(calls).toContain('search x hybrid');
  });
});
