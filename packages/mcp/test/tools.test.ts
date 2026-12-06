import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NodeStorage } from '../src/node-storage';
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
