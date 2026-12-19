import { mkdtemp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { NodeStorage } from '../src/node-storage';
import { NotwikTools } from '../src/tools';

const note = (title: string, body: string) => `<!DOCTYPE html>\n<html><head><title>${title}</title></head>\n<body>${body}</body></html>\n`;
const exists = (p: string) => stat(p).then(() => true, () => false);

let root: string;
let tools: NotwikTools;
const roots: string[] = [];

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'notwik-mcp-edit-'));
  roots.push(root);
  await mkdir(join(root, 'w', 'sub'), { recursive: true });
  await mkdir(join(root, 'other'));
  await writeFile(join(root, 'w', '.notwik.yaml'), 'description: Writable root.\n');
  await writeFile(join(root, 'w', 'sub', '.notwik.yaml'), 'description: Subcategory.\n');
  await writeFile(join(root, 'w', 'A.html'), note('Alpha', '<p>one two one</p><p>three</p>'));
  await writeFile(join(root, 'w', 'sub', 'B.html'), note('Beta', '<p>see <a href="../A.html">alpha</a> and <img src="B.assets/p.png"></p>'));
  await mkdir(join(root, 'w', 'sub', 'B.assets'));
  await writeFile(join(root, 'w', 'sub', 'B.assets', 'p.png'), 'png');
  await writeFile(join(root, 'other', 'O.html'), note('Other', '<p>outside</p>'));
  tools = new NotwikTools(new NodeStorage(root), undefined, { writeDir: 'w' });
});
afterAll(async () => { for (const r of roots) await rm(r, { recursive: true, force: true }); });

describe('notwik_patch', () => {
  it('replaces a text that occurs once and keeps head and the rest of the body', async () => {
    const r = await tools.patch('w/A.html', 'three', '<strong>3</strong>');
    expect(r).toMatchObject({ path: 'w/A.html', replaced: 1, issues: [] });
    const file = await readFile(join(root, 'w', 'A.html'), 'utf8');
    expect(file).toContain('<p>one two one</p><p><strong>3</strong></p>');
    expect(file).toContain('<title>Alpha</title>');
    expect(file).toMatch(/name="modified"/);
  });

  it('refuses a text that is missing or ambiguous, and replaces all on request', async () => {
    await expect(tools.patch('w/A.html', 'nope', 'x')).rejects.toThrow(/not found/);
    await expect(tools.patch('w/A.html', 'one', 'x')).rejects.toThrow(/occurs 2 times/);
    await expect(tools.patch('w/A.html', '', 'x')).rejects.toThrow(/empty/);
    expect((await tools.patch('w/A.html', 'one', '1', true)).replaced).toBe(2);
    expect(await readFile(join(root, 'w', 'A.html'), 'utf8')).toContain('<p>1 two 1</p>');
  });

  it('parallel edits of one note all take effect', async () => {
    const { path } = await tools.create('w', 'Parallel', Array.from({ length: 8 }, (_, i) => `<p>old${i}.</p>`).join('\n'));
    await Promise.all([
      ...Array.from({ length: 8 }, (_, i) => tools.patch(path, `old${i}.`, `new${i}.`)),
      tools.setProperties(path, { status: 'done' }),
    ]);
    const r = await tools.read(path);
    for (let i = 0; i < 8; i++) expect(r.content).toContain(`new${i}.`);
    expect(r.properties.status).toBe('done');
    expect((await readdir(join(root, 'w'))).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });

  it('notes created at once with one title all exist', async () => {
    const made = await Promise.all(['x', 'y', 'z'].map((t) => tools.create('w', 'Twin', `<p>${t}</p>`)));
    expect(new Set(made.map((m) => m.path)).size).toBe(3);
    const bodies = await Promise.all(made.map(async (m) => (await tools.read(m.path)).content.trim()));
    expect(bodies).toEqual(['<p>x</p>', '<p>y</p>', '<p>z</p>']);
  });

  it('checks the result against the profile', async () => {
    const r = await tools.patch('w/A.html', 'three', '<script>alert(1)</script>ok');
    expect(r.issues.length).toBeGreaterThan(0);
    expect(await readFile(join(root, 'w', 'A.html'), 'utf8')).not.toContain('<script');
  });

  it('only writes below the write folder', async () => {
    await expect(tools.patch('other/O.html', 'outside', 'x')).rejects.toThrow(/writes are limited/);
    expect(await readFile(join(root, 'other', 'O.html'), 'utf8')).toContain('outside');
  });
});

describe('notwik_move', () => {
  it('moves a note with its assets to a described category and rewrites the links, refusing undescribed target categories', async () => {
    await expect(tools.move('w/sub/B.html', 'w/Moved/Bee.html')).rejects.toThrow(/notwik_set_category/);
    await tools.setCategory('w/Moved', 'Moved notes.');
    const r = await tools.move('w/sub/B.html', 'w/Moved/Bee.html');
    expect(r.path).toBe('w/Moved/Bee.html');
    expect(await exists(join(root, 'w', 'sub', 'B.html'))).toBe(false);
    expect(await exists(join(root, 'w', 'Moved', 'Bee.assets', 'p.png'))).toBe(true);
    expect(await exists(join(root, 'w', 'sub', 'B.assets'))).toBe(false);
    const moved = await readFile(join(root, 'w', 'Moved', 'Bee.html'), 'utf8');
    expect(moved).toContain('href="../A.html"');
    expect(moved).toContain('src="Bee.assets/p.png"');
  });

  it('rewrites links in other notes that point to the moved note', async () => {
    await tools.move('w/A.html', 'w/sub/Alpha2.html');
    const b = await readFile(join(root, 'w', 'sub', 'B.html'), 'utf8');
    expect(b).toContain('href="Alpha2.html"');
    expect((await tools.links('w/sub/B.html')).broken).toEqual([]);
  });

  it('refuses a taken target, a target outside the write folder and a non-note name', async () => {
    await expect(tools.move('w/A.html', 'w/sub/B.html')).rejects.toThrow(/already exists/);
    await expect(tools.move('w/A.html', 'other/A.html')).rejects.toThrow(/writes are limited/);
    await expect(tools.move('other/O.html', 'w/O.html')).rejects.toThrow(/writes are limited/);
    await expect(tools.move('w/A.html', 'w/A.txt')).rejects.toThrow(/must be a note/);
    expect(await exists(join(root, 'w', 'A.html'))).toBe(true);
  });

  it('a move to the same path does nothing', async () => {
    expect(await tools.move('w/A.html', 'w/A.html')).toEqual({ path: 'w/A.html', updated_links: [] });
  });
});

describe('notwik_delete', () => {
  it('moves the note and its assets to the hidden trash and tells which links break', async () => {
    await tools.search('x');
    const r = await tools.delete('w/sub/B.html');
    expect(r.path).toBe('w/sub/B.html');
    expect(r.trashed_to).toMatch(/^\.notwik-trash\/\d{8}-\d{6}-\d{3}\/w\/sub\/B\.html$/);
    expect(r.broken_links_in).toEqual([]);
    expect(await exists(join(root, 'w', 'sub', 'B.html'))).toBe(false);
    expect(await exists(join(root, r.trashed_to))).toBe(true);
    expect(await readFile(join(root, r.trashed_to.replace('B.html', 'B.assets/p.png')), 'utf8')).toBe('png');
    expect((await tools.list()).map((n) => n.path)).toEqual(['other/O.html', 'w/A.html']);
    expect(await tools.search('see')).toEqual([]);
    const trash = await readdir(join(root, '.notwik-trash'));
    expect(trash).toHaveLength(1);
  });

  it('lists the notes that linked to the deleted one', async () => {
    const r = await tools.delete('w/A.html');
    expect(r.broken_links_in).toEqual(['w/sub/B.html']);
  });

  it('notes in the trash are neither read nor changed', async () => {
    const all = new NotwikTools(new NodeStorage(root));
    const { trashed_to } = await all.delete('w/A.html');
    const gone = trashed_to.endsWith('.html') ? trashed_to : `${trashed_to}/w/A.html`;
    expect(await exists(join(root, gone))).toBe(true);
    for (const path of [gone, gone.toUpperCase().replace('A.HTML', 'A.html')]) {
      await expect(all.read(path)).rejects.toThrow('in the trash');
      await expect(all.patch(path, 'one', 'two')).rejects.toThrow('in the trash');
      await expect(all.delete(path)).rejects.toThrow('in the trash');
    }
  });

  it('only deletes below the write folder, and never a missing or non-note path', async () => {
    await expect(tools.delete('other/O.html')).rejects.toThrow(/writes are limited/);
    await expect(tools.delete('w/Nope.html')).rejects.toThrow();
    await expect(tools.delete('w/sub/B.assets/p.png')).rejects.toThrow(/not a note/);
    expect(await exists(join(root, 'other', 'O.html'))).toBe(true);
  });
});
