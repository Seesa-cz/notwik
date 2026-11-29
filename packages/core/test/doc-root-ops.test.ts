import { describe, expect, it } from 'vitest';
import {
  addAsset, assertPathLength, buildTree, createFolder, copyNote, createNote, DocRootOpError, moveEntry, newNoteDocument, readTitle, remapPath,
  renameEntry, renameProblem, type TreeNode,
} from '../src';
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

describe('copyNote', () => {
  const head = '<head>\n  <meta name="author" content="a">\n  <meta name="created" content="2020-01-01">\n  <meta name="modified" content="2020-02-02">\n</head>';
  const note = `<html>${head}<body><a href="other.html">o</a> <a href="n.html#x">self</a> <img src="n.assets/p.png"></body></html>`;

  it('copies assets, keeps link targets and counts as newly created', async () => {
    const s = new MemoryStorage({ 'd/n.html': note, 'd/other.html': 'x', 'd/n.assets/p.png': 'img', 'e/keep.html': 'k' });
    const copy = await copyNote(s, 'd/n.html', 'e', new Date(2026, 0, 1));
    expect(copy).toBe('e/n.html');
    const text = await s.readText(copy);
    expect(text).toContain('href="../d/other.html"');
    expect(text).toContain('href="n.html#x"');
    expect(text).toContain('src="n.assets/p.png"');
    expect(await s.readText('e/n.assets/p.png')).toBe('img');
    expect(text).toContain('<meta name="created" content="2026-01-01T');
    expect(text).toContain('<meta name="modified" content="">');
    expect(text).toContain('<meta name="author" content="a">');
    expect(await s.readText('d/n.html')).toBe(note);
  });

  it('numbers a taken name and points to the new assets folder', async () => {
    const s = new MemoryStorage({ 'n.html': note, 'n.assets/p.png': 'img' });
    const copy = await copyNote(s, 'n.html', '');
    expect(copy).not.toBe('n.html');
    const dir = copy.replace(/\.html$/, '.assets');
    expect(await s.readText(`${dir}/p.png`)).toBe('img');
    expect(await s.readText(copy)).toContain(`src="${encodeURIComponent(dir)}/p.png"`);
    expect(await s.readText(copy)).toContain(`href="${encodeURIComponent(copy)}#x"`);
  });
});

describe('renameProblem', () => {
  const file = (path: string) => ({ path, kind: 'file' as const, size: 0, modified: 0 });
  const entries = [file('d/a.html'), file('d/b.html')];

  it('reports what renameEntry would refuse', () => {
    expect(renameProblem(entries, 'd/a.html', 'note', 'a:b')?.code).toBe('invalid-name');
    expect(renameProblem(entries, 'd/a.html', 'note', '.a')?.code).toBe('hidden-name');
    expect(renameProblem(entries, 'd/a.html', 'note', 'B')?.code).toBe('exists');
  });

  it('accepts a free name, the same name and a change of case', () => {
    for (const name of ['c', 'a', 'A']) expect(renameProblem(entries, 'd/a.html', 'note', name)).toBeNull();
  });
});

describe('OneDrive path length', () => {
  // With this root a DocRoot path may have 400 - 381 = 19 characters.
  const root = `/${'r'.repeat(379)}/`;
  const tooLong = async (op: Promise<unknown>) => {
    const e = await op.catch((err: unknown) => err);
    expect(e).toBeInstanceOf(DocRootOpError);
    expect((e as DocRootOpError).code).toBe('too-long');
  };
  const storage = (files: Record<string, string>) => Object.assign(new MemoryStorage(files), { root });

  it('counts the DocRoot location, without a Windows extended-length prefix', () => {
    expect(() => assertPathLength(root, 'x'.repeat(19))).not.toThrow();
    expect(() => assertPathLength(root, 'x'.repeat(20))).toThrow(DocRootOpError);
    expect(() => assertPathLength(`\\\\?\\C:\\${'r'.repeat(377)}`, 'x'.repeat(19))).not.toThrow();
    expect(() => assertPathLength(undefined, 'x'.repeat(400))).not.toThrow();
  });

  it('refuses new notes and folders and writes nothing', async () => {
    const s = storage({});
    await tooLong(createNote(s, '', 'A title that is long'));
    await tooLong(createFolder(s, 'dir', 'a much longer folder'));
    expect(s.files.size + s.dirs.size).toBe(0);
    expect(await createNote(s, '', 'Short')).toBe('Short.html');
  });

  it('checks the paths inside a moved or renamed folder', async () => {
    const s = storage({ 'a/note-long.html': '', 'b/c/d.html': '' });
    await tooLong(moveEntry(s, 'a', 'b/c'));
    await tooLong(renameEntry(s, 'b', 'dir', 'longernames'));
    expect(s.files.has('a/note-long.html') && s.files.has('b/c/d.html')).toBe(true);
    expect(renameProblem(await s.list(), 'b', 'dir', 'longernames', root)?.code).toBe('too-long');
    expect(renameProblem(await s.list(), 'b', 'dir', 'bb', root)).toBeNull();
  });

  it('checks the assets of a note and of its copy', async () => {
    const s = storage({ 'n.html': '', 'n.assets/i.png': '' });
    expect(renameProblem(await s.list(), 'n.html', 'note', 'nnnnnnn', root)?.code).toBe('too-long');
    expect(renameProblem(await s.list(), 'n.html', 'note', 'nnnnnn', root)).toBeNull();
    await tooLong(copyNote(s, 'n.html', 'dirdirdir'));
    await tooLong(addAsset(s, 'n.html', 'longest.png', 'image/png', new Uint8Array([1])));
  });
});
