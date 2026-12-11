import { describe, expect, it } from 'vitest';
import { parseFolderMeta, readFolderMeta, semanticExcludedFolders, writeFolderMeta } from '../src';
import { MemoryStorage } from './memory-storage';

describe('folder settings (.notwik-folder.yaml)', () => {
  it('reads the defaults without a file and writes the description as YAML', async () => {
    const s = new MemoryStorage({ 'sub/a.html': '<p>x</p>' });
    expect(await readFolderMeta(s, 'sub')).toEqual({ description: '', semanticSearch: true });
    await writeFolderMeta(s, 'sub', { description: 'Notes about X\nand Y' });
    expect(s.files.get('sub/.notwik-folder.yaml')).toBe('description: |-\n  Notes about X\n  and Y\n');
    expect(await readFolderMeta(s, 'sub')).toEqual({ description: 'Notes about X\nand Y', semanticSearch: true });
    await writeFolderMeta(s, '', { description: 'root text' });
    expect(s.files.get('.notwik-folder.yaml')).toBe('description: root text\n');
  });

  it('turns semantic search off and on, keeps other keys and comments, removes an empty file', async () => {
    const s = new MemoryStorage({ 'logs/.notwik-folder.yaml': 'description: Logs\n# kept\nowner: me\n' });
    await writeFolderMeta(s, 'logs', { semanticSearch: false });
    expect(s.files.get('logs/.notwik-folder.yaml')).toBe('description: Logs\n# kept\nowner: me\nsemantic_search: false\n');
    expect(await readFolderMeta(s, 'logs')).toEqual({ description: 'Logs', semanticSearch: false });
    await writeFolderMeta(s, 'logs', { semanticSearch: true, description: ' ' });
    expect(s.files.get('logs/.notwik-folder.yaml')).toBe('# kept\nowner: me\n');
    const t = new MemoryStorage({ 'x/.notwik-folder.yaml': 'semantic_search: false\n' });
    await writeFolderMeta(t, 'x', { semanticSearch: true });
    expect(t.files.has('x/.notwik-folder.yaml')).toBe(false);
  });

  it('reads a damaged file as the defaults and refuses to overwrite it', async () => {
    expect(parseFolderMeta('description: [oops')).toEqual({ description: '', semanticSearch: true });
    expect(parseFolderMeta('- a list')).toEqual({ description: '', semanticSearch: true });
    expect(parseFolderMeta('semantic_search: "false"')).toEqual({ description: '', semanticSearch: true });
    const s = new MemoryStorage({ 'x/.notwik-folder.yaml': 'description: [oops' });
    await expect(writeFolderMeta(s, 'x', { description: 'new' })).rejects.toThrow('not a YAML mapping');
    expect(s.files.get('x/.notwik-folder.yaml')).toBe('description: [oops');
  });

  it('lists the folders with semantic search off', async () => {
    const s = new MemoryStorage({
      'logs/.notwik-folder.yaml': 'semantic_search: false\n', 'kb/.notwik-folder.yaml': 'description: KB\n',
      'a/b/.notwik-folder.yaml': 'description: deep\nsemantic_search: false\n', '.notwik-folder.yaml': 'semantic_search: false\n',
    });
    expect(await semanticExcludedFolders(s, await s.list())).toEqual(['a/b', 'logs']);
  });
});
