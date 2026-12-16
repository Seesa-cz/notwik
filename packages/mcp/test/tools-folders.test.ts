import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NodeStorage } from '../src/node-storage';
import { NotwikTools } from '../src/tools';

const note = (title: string) => `<!DOCTYPE html>\n<html><head><title>${title}</title></head>\n<body><p>${title}</p></body></html>\n`;

let root: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'notwik-mcp-folders-'));
  await mkdir(join(root, 'kb', 'projects', 'x'), { recursive: true });
  await mkdir(join(root, '.notwik-trash', 'old'), { recursive: true });
  await mkdir(join(root, 'other'));
  await writeFile(join(root, 'Top.html'), note('Top'));
  await writeFile(join(root, 'kb', 'projects', 'A.html'), note('A'));
  await writeFile(join(root, 'kb', 'projects', 'B.html'), note('B'));
  await writeFile(join(root, 'kb', 'projects', 'x', 'C.html'), note('C'));
  await writeFile(join(root, 'kb', 'projects', '.notwik.yaml'), 'description: Per-project notes.\nsemantic_search: false\n');
  await writeFile(join(root, '.notwik.yaml'), 'description: Root category.\n');
});
afterAll(() => rm(root, { recursive: true, force: true }));

describe('NotwikTools categories', () => {
  it('lists categories with description and direct note count, without hidden folders', async () => {
    const tools = new NotwikTools(new NodeStorage(root));
    expect(await tools.categories()).toEqual([
      { category: '', description: 'Root category.', notes: 1 },
      { category: 'kb', description: '', notes: 0 },
      { category: 'kb/projects', description: 'Per-project notes.', notes: 2, semanticExcluded: true },
      { category: 'kb/projects/x', description: '', notes: 1, semanticExcluded: true },
      { category: 'other', description: '', notes: 0 },
    ]);
  });

  it('lists only the category and those below it; a missing category is an error', async () => {
    const tools = new NotwikTools(new NodeStorage(root));
    expect((await tools.categories('kb/projects')).map((f) => f.category)).toEqual(['kb/projects', 'kb/projects/x']);
    await expect(tools.categories('nope')).rejects.toThrow('no such category');
  });

  it('creates or updates a category inside the write scope and refuses an empty description', async () => {
    const tools = new NotwikTools(new NodeStorage(root), undefined, { writeDir: 'kb' });
    expect(await tools.setCategory('kb/projects/x', '  Project x.  ')).toEqual({ category: 'kb/projects/x', description: 'Project x.' });
    expect(await readFile(join(root, 'kb', 'projects', 'x', '.notwik.yaml'), 'utf8')).toBe('description: Project x.\n');
    expect((await tools.categories('kb/projects/x'))[0].description).toBe('Project x.');
    // Creates a brand-new category directory with its description.
    expect(await tools.setCategory('kb/solutions', 'Verified fixes.')).toEqual({ category: 'kb/solutions', description: 'Verified fixes.' });
    expect(await readFile(join(root, 'kb', 'solutions', '.notwik.yaml'), 'utf8')).toBe('description: Verified fixes.\n');
    await expect(tools.setCategory('kb/projects/x', '   ')).rejects.toThrow(/must not be empty/);
    // Only the description changes; semantic_search stays.
    await tools.setCategory('kb/projects', 'Projects.');
    expect(await readFile(join(root, 'kb', 'projects', '.notwik.yaml'), 'utf8')).toBe('description: Projects.\nsemantic_search: false\n');
    await expect(tools.setCategory('other', 'no')).rejects.toThrow('writes are limited');
    await expect(tools.setCategory('', 'no')).rejects.toThrow('writes are limited');
  });

  it('refuses hidden or invalid categories and accepts root when all categories are writable', async () => {
    const tools = new NotwikTools(new NodeStorage(root));
    await expect(tools.setCategory('.notwik-trash/old', 'no')).rejects.toThrow('hidden category');
    await expect(tools.setCategory('kb/projects/A.html', 'no')).rejects.toThrow('not a category');
    expect(await tools.setCategory('.', 'Root text')).toEqual({ category: '', description: 'Root text' });
    expect(await readFile(join(root, '.notwik.yaml'), 'utf8')).toBe('description: Root text\n');
  });
});

describe('NotwikTools with Markdown notes', () => {
  it('lists, reads body without frontmatter, searches .md notes and refuses to change them', async () => {
    await writeFile(join(root, 'other', 'Readme.md'), '---\ntitle: Read me\ntags: [docs]\n---\n# Intro\n\nUnique walrus text.\n');
    const tools = new NotwikTools(new NodeStorage(root));
    expect((await tools.list('other')).map((n) => [n.path, n.title, n.tags])).toEqual([['other/Readme.md', 'Read me', ['docs']]]);
    const read = await tools.read('other/Readme.md');
    expect(read.content).toBe('# Intro\n\nUnique walrus text.\n');
    expect(read.content).not.toContain('title: Read me');
    expect((await tools.search('walrus')).map((h) => h.path)).toEqual(['other/Readme.md']);
    await expect(tools.write('other/Readme.md', '<p>x</p>')).rejects.toThrow('read only');
    await expect(tools.setProperties('other/Readme.md', { status: 'x' })).rejects.toThrow('read only');
    await expect(tools.patch('other/Readme.md', 'walrus', 'seal')).rejects.toThrow('read only');
    await expect(tools.move('other/Readme.md', 'other/Moved.md')).rejects.toThrow('read only');
    await expect(tools.delete('other/Readme.md')).rejects.toThrow('read only');
    expect(await readFile(join(root, 'other', 'Readme.md'), 'utf8')).toContain('walrus');
  });
});
