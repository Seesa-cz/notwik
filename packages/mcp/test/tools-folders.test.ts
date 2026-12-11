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
  await writeFile(join(root, 'kb', 'projects', '.notwik-folder.txt'), 'Per-project notes.\n');
  await writeFile(join(root, '.notwik-folder.txt'), 'The DocRoot.');
});
afterAll(() => rm(root, { recursive: true, force: true }));

describe('NotwikTools folders', () => {
  it('lists folders with description and direct note count, without hidden folders', async () => {
    const tools = new NotwikTools(new NodeStorage(root));
    expect(await tools.folders()).toEqual([
      { path: '', description: 'The DocRoot.', notes: 1 },
      { path: 'kb', description: '', notes: 0 },
      { path: 'kb/projects', description: 'Per-project notes.', notes: 2 },
      { path: 'kb/projects/x', description: '', notes: 1 },
      { path: 'other', description: '', notes: 0 },
    ]);
  });

  it('marks folders left out of the semantic search, with their subfolders', async () => {
    const tools = new NotwikTools(new NodeStorage(root), undefined, { semanticExclude: ['KB/projects'] });
    expect((await tools.folders('kb')).map((f) => [f.path, f.semanticExcluded ?? false])).toEqual([['kb', false], ['kb/projects', true], ['kb/projects/x', true]]);
  });

  it('lists only the folder and those below it; a missing folder is an error', async () => {
    const tools = new NotwikTools(new NodeStorage(root));
    expect((await tools.folders('kb/projects')).map((f) => f.path)).toEqual(['kb/projects', 'kb/projects/x']);
    await expect(tools.folders('nope')).rejects.toThrow('no such folder');
  });

  it('sets and removes a description inside the write folder only', async () => {
    const tools = new NotwikTools(new NodeStorage(root), undefined, { writeDir: 'kb' });
    expect(await tools.setFolderDescription('kb/projects/x', '  Project x.  ')).toEqual({ path: 'kb/projects/x', description: 'Project x.' });
    expect(await readFile(join(root, 'kb', 'projects', 'x', '.notwik-folder.txt'), 'utf8')).toBe('Project x.');
    expect((await tools.folders('kb/projects/x'))[0].description).toBe('Project x.');
    await tools.setFolderDescription('kb/projects/x', ' ');
    expect(existsSync(join(root, 'kb', 'projects', 'x', '.notwik-folder.txt'))).toBe(false);
    await expect(tools.setFolderDescription('other', 'no')).rejects.toThrow('writes are limited');
    await expect(tools.setFolderDescription('', 'no')).rejects.toThrow('writes are limited');
    await expect(tools.setFolderDescription('kb/nope', 'no')).rejects.toThrow('no such folder');
  });

  it('refuses hidden folders and accepts the DocRoot with the whole DocRoot writable', async () => {
    const tools = new NotwikTools(new NodeStorage(root));
    await expect(tools.setFolderDescription('.notwik-trash/old', 'no')).rejects.toThrow('hidden folder');
    expect(await tools.setFolderDescription('.', 'Root text')).toEqual({ path: '', description: 'Root text' });
    expect(await readFile(join(root, '.notwik-folder.txt'), 'utf8')).toBe('Root text');
  });
});
