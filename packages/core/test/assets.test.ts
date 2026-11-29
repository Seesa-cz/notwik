import { describe, expect, it } from 'vitest';
import {
  NoteIndex, addAsset, imageTypeOfName, localizeImages, moveEntry, newNoteDocument, removeEntry, renameEntry, unlocalizeImages,
  updateLinksAfterMove,
} from '../src';
import { MemoryStorage } from './memory-storage';

const doc = (body: string) => newNoteDocument('T').replace('<p></p>', body);
const data = new Uint8Array([1, 2, 3]);
const ROOT = 'docroot://localhost/';

const docRoot = () => new MemoryStorage({
  'd/My note.html': doc('<img src="My%20note.assets/a.png"> <img src="../shared.png"> <img src="https://x.test/r.png">'),
  'd/My note.assets/a.png': 'a',
  'd/other.html': doc('<img src="My%20note.assets/a.png">'),
  'shared.png': 's',
});

describe('assets', () => {
  it('stores images under unique names', async () => {
    const s = new MemoryStorage({ 'n.html': '' });
    expect(await addAsset(s, 'n.html', 'image.PNG', 'image/png', data)).toBe('n.assets/image.png');
    expect(await addAsset(s, 'n.html', 'image.png', 'image/png', data)).toBe('n.assets/image 2.png');
    expect(await addAsset(s, 'n.html', '.a:b', 'image/jpeg', data)).toBe('n.assets/image.jpg');
    await expect(addAsset(s, 'n.html', 'x.bmp', 'image/bmp', data)).rejects.toThrow('unsupported');
  });

  it('moves the folder with a renamed note and rewrites every reference', async () => {
    const s = docRoot();
    const to = await renameEntry(s, 'd/My note.html', 'note', 'New');
    await updateLinksAfterMove(s, 'd/My note.html', to);
    expect(s.files.has('d/New.assets/a.png')).toBe(true);
    expect(await s.readText('d/New.html')).toContain('<img src="New.assets/a.png"> <img src="../shared.png"> <img src="https://x.test/r.png">');
    expect(await s.readText('d/other.html')).toContain('src="New.assets/a.png"');
  });

  it('moves the folder with a moved note and fixes its other image paths', async () => {
    const s = docRoot();
    const to = await moveEntry(s, 'd/My note.html', '');
    await updateLinksAfterMove(s, 'd/My note.html', to);
    expect(s.files.has('My note.assets/a.png')).toBe(true);
    expect(await s.readText(to)).toContain('<img src="My%20note.assets/a.png"> <img src="shared.png">');
    expect(await s.readText('d/other.html')).toContain('src="../My%20note.assets/a.png"');
  });

  it('refuses to rename over an existing assets folder before touching anything', async () => {
    const s = docRoot();
    s.put('d/New.assets/x.png', 'x');
    await expect(renameEntry(s, 'd/My note.html', 'note', 'New')).rejects.toMatchObject({ code: 'exists' });
    expect(s.files.has('d/My note.html')).toBe(true);
  });

  it('removes the folder with the note unless another note file shares it', async () => {
    const s = docRoot();
    s.put('d/My note.htm', doc(''));
    await removeEntry(s, 'd/My note.htm', 'note');
    expect(s.files.has('d/My note.assets/a.png')).toBe(true);
    await removeEntry(s, 'd/My note.html', 'note');
    expect(s.files.has('d/My note.assets/a.png')).toBe(false);
  });

  it('lists assets nothing references', async () => {
    const s = docRoot();
    s.put('d/My note.assets/unused.png', 'u');
    const index = new NoteIndex();
    await index.update(s, await s.list());
    expect(index.orphans('d/My note.html')).toEqual(['d/My note.assets/unused.png']);
  });

  it('localizes relative image sources for display and restores them exactly', () => {
    const html = '<p><img src="My%20note.assets/a b.png"><img src="../x.png"><img src="data:image/png;base64,AA=="><a href="n.html">n</a></p>';
    const shown = localizeImages(html, 'a dir/n.html', ROOT);
    expect(shown).toContain(`src="${ROOT}a%20dir/My%20note.assets/a b.png"`);
    expect(shown).toContain(`src="${ROOT}a%20dir/../x.png"`);
    expect(shown).toContain('<a href="n.html">');
    expect(unlocalizeImages(shown, 'a dir/n.html', ROOT)).toBe(html);
  });

  it('keeps pointing at the same file when an image is pasted into a note elsewhere', () => {
    const copied = `<img src="${ROOT}a%20dir/n.assets/p.png">`;
    expect(unlocalizeImages(copied, 'other/m.html', ROOT)).toBe('<img src="../a%20dir/n.assets/p.png">');
    expect(unlocalizeImages(copied, 'm.html', ROOT)).toBe('<img src="a%20dir/n.assets/p.png">');
  });
});

describe('image types', () => {
  it('knows the accepted image file names', () => {
    expect(imageTypeOfName('file:///home/u/My%20pic.JPG')).toBe('image/jpeg');
    expect(imageTypeOfName('a.svg')).toBe('image/svg+xml');
    expect(imageTypeOfName('a.png.txt')).toBeNull();
    expect(imageTypeOfName('dir.png/file')).toBeNull();
  });
});
