import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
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
  await writeFile(join(root, 'kb', 'projects', '.notwik-folder.yaml'), 'description: Per-project notes.\nsemantic_search: false\n');
  await writeFile(join(root, '.notwik-folder.yaml'), 'description: The DocRoot.\n');
});
afterAll(() => rm(root, { recursive: true, force: true }));

describe('NotwikTools folders', () => {
  it('lists folders with description and direct note count, without hidden folders', async () => {
    const tools = new NotwikTools(new NodeStorage(root));
    expect(await tools.folders()).toEqual([
      { path: '', description: 'The DocRoot.', notes: 1 },
      { path: 'kb', description: '', notes: 0 },
      { path: 'kb/projects', description: 'Per-project notes.', notes: 2, semanticExcluded: true },
      { path: 'kb/projects/x', description: '', notes: 1, semanticExcluded: true },
      { path: 'other', description: '', notes: 0 },
    ]);
  });

  it('lists only the folder and those below it; a missing folder is an error', async () => {
    const tools = new NotwikTools(new NodeStorage(root));
    expect((await tools.folders('kb/projects')).map((f) => f.path)).toEqual(['kb/projects', 'kb/projects/x']);
    await expect(tools.folders('nope')).rejects.toThrow('no such folder');
  });

  it('sets and removes a description inside the write folder only', async () => {
    const tools = new NotwikTools(new NodeStorage(root), undefined, { writeDir: 'kb' });
    expect(await tools.setFolderDescription('kb/projects/x', '  Project x.  ')).toEqual({ path: 'kb/projects/x', description: 'Project x.' });
    expect(await readFile(join(root, 'kb', 'projects', 'x', '.notwik-folder.yaml'), 'utf8')).toBe('description: Project x.\n');
    expect((await tools.folders('kb/projects/x'))[0].description).toBe('Project x.');
    await tools.setFolderDescription('kb/projects/x', ' ');
    expect(existsSync(join(root, 'kb', 'projects', 'x', '.notwik-folder.yaml'))).toBe(false);
    // Only the description changes; semantic_search stays.
    await tools.setFolderDescription('kb/projects', 'Projects.');
    expect(await readFile(join(root, 'kb', 'projects', '.notwik-folder.yaml'), 'utf8')).toBe('description: Projects.\nsemantic_search: false\n');
    await expect(tools.setFolderDescription('other', 'no')).rejects.toThrow('writes are limited');
    await expect(tools.setFolderDescription('', 'no')).rejects.toThrow('writes are limited');
    await expect(tools.setFolderDescription('kb/nope', 'no')).rejects.toThrow('no such folder');
  });

  it('refuses hidden folders and accepts the DocRoot with the whole DocRoot writable', async () => {
    const tools = new NotwikTools(new NodeStorage(root));
    await expect(tools.setFolderDescription('.notwik-trash/old', 'no')).rejects.toThrow('hidden folder');
    expect(await tools.setFolderDescription('.', 'Root text')).toEqual({ path: '', description: 'Root text' });
    expect(await readFile(join(root, '.notwik-folder.yaml'), 'utf8')).toBe('description: Root text\n');
  });
});

describe('NotwikTools with Markdown notes', () => {
  it('lists, reads and searches .md notes and refuses to change them', async () => {
    await writeFile(join(root, 'other', 'Readme.md'), '---\ntitle: Read me\ntags: [docs]\n---\n# Intro\n\nUnique walrus text.\n');
    const tools = new NotwikTools(new NodeStorage(root));
    expect((await tools.list('other')).map((n) => [n.path, n.title, n.tags])).toEqual([['other/Readme.md', 'Read me', ['docs']]]);
    expect((await tools.read('other/Readme.md')).content).toContain('Unique walrus text.');
    expect((await tools.search('walrus')).map((h) => h.path)).toEqual(['other/Readme.md']);
    await expect(tools.write('other/Readme.md', '<p>x</p>')).rejects.toThrow('read only');
    await expect(tools.setProperties('other/Readme.md', { status: 'x' })).rejects.toThrow('read only');
    await expect(tools.patch('other/Readme.md', 'walrus', 'seal')).rejects.toThrow('read only');
    await expect(tools.move('other/Readme.md', 'other/Moved.md')).rejects.toThrow('read only');
    await expect(tools.delete('other/Readme.md')).rejects.toThrow('read only');
    expect(await readFile(join(root, 'other', 'Readme.md'), 'utf8')).toContain('walrus');
  });
});
