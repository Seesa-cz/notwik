import { describe, expect, it } from 'vitest';
import { buildTree, createFolder, createNote, moveEntry, newNoteDocument, readTitle, remapPath, renameEntry, type TreeNode } from '../src';
import { MemoryStorage } from './memory-storage';

const flat = (nodes: TreeNode[]): string[] => nodes.flatMap((n) => [`${n.kind}:${n.path}`, ...flat(n.children)]);

describe('buildTree', () => {
  it('shows folders first and notes only; hides assets and dot entries', async () => {
    const s = new MemoryStorage({
      'b.html': '', 'a.htm': '', 'x.png': '', 'a.assets/p.png': '', '.trash/old.html': '', 'Z/n 10.html': '', 'Z/n 2.html': '',
    });
    expect(flat(buildTree(await s.list()))).toEqual(['dir:Z', 'note:Z/n 2.html', 'note:Z/n 10.html', 'note:a.htm', 'note:b.html']);
  });
});

describe('DocRoot operations', () => {
  it('creates notes with a free file name and the given title', async () => {
    const s = new MemoryStorage({ 'd/Plan.html': 'x' });
    const path = await createNote(s, 'd', 'plan');
    expect(path).toBe('d/plan 2.html');
    expect(readTitle(await s.readText(path))).toBe('plan');
    expect(await createNote(s, '', '.hidden: a/b')).toBe('hidden- a-b.html');
  });

  it('rejects invalid, hidden and taken folder names', async () => {
    const s = new MemoryStorage({ 'Dir/n.html': 'x' });
    await expect(createFolder(s, '', 'a/b')).rejects.toMatchObject({ code: 'invalid-name' });
    await expect(createFolder(s, '', 'a.assets')).rejects.toMatchObject({ code: 'hidden-name' });
    await expect(createFolder(s, '', 'dir')).rejects.toMatchObject({ code: 'exists' });
  });

  it('renames a note and updates only a title that matched the file name', async () => {
    const own = newNoteDocument('Own title');
    const s = new MemoryStorage({ 'd/Old.html': newNoteDocument('Old'), 'd/Other.html': own });
    expect(await renameEntry(s, 'd/Old.html', 'note', 'New')).toBe('d/New.html');
    expect(readTitle(await s.readText('d/New.html'))).toBe('New');
    await renameEntry(s, 'd/Other.html', 'note', 'Else');
    expect(await s.readText('d/Else.html')).toBe(own);
    await expect(renameEntry(s, 'd/Else.html', 'note', 'new')).rejects.toMatchObject({ code: 'exists' });
    expect(await renameEntry(s, 'd/Else.html', 'note', 'ELSE')).toBe('d/ELSE.html');
  });

  it('moves entries but never a folder into itself or over another', async () => {
    const s = new MemoryStorage({ 'a/n.html': '1', 'b/n.html': '2', 'a/sub/m.html': '3' });
    await expect(moveEntry(s, 'a', 'a/sub')).rejects.toMatchObject({ code: 'into-itself' });
    await expect(moveEntry(s, 'a/n.html', 'b')).rejects.toMatchObject({ code: 'exists' });
    expect(await moveEntry(s, 'a/sub', '')).toBe('sub');
    expect(await s.readText('sub/m.html')).toBe('3');
    expect(remapPath('a/b/c.html', 'a/b', 'x')).toBe('x/c.html');
    expect(remapPath('a/bc.html', 'a/b', 'x')).toBe('a/bc.html');
  });
});
