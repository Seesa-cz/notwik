import { describe, expect, it } from 'vitest';
import { NoteSession, newNoteDocument, type EditorPort } from '../src';
import { MemoryStorage } from './memory-storage';

// Re-serializes like a real editor (adds a newline) so that the baseline differs from the file body.
class FakeEditor implements EditorPort {
  body = '';
  path = '';
  load(body: string, path: string) { this.body = body.trim(); this.path = path; }
  relocate(path: string) { this.path = path; }
  getBody() { return this.body; }
}

const doc = (text: string) => newNoteDocument('N').replace('<p></p>', `<p>${text}</p>`);

async function setup() {
  const storage = new MemoryStorage({ 'n.html': doc('one') });
  const editor = new FakeEditor();
  const session = new NoteSession(storage, editor);
  await session.open('n.html');
  const type = (text: string) => { editor.body = editor.body.replace(/<p>.*<\/p>/, `<p>${text}</p>`); };
  return { storage, editor, session, type };
}

describe('NoteSession', () => {
  it('does not write an unchanged note', async () => {
    const { storage, session } = await setup();
    expect(session.dirty).toBe(false);
    expect(await session.save()).toBe(true);
    expect(storage.writes).toBe(0);
  });

  it('saves changes, keeps the head and ignores its own write', async () => {
    const { storage, session, type } = await setup();
    type('mine');
    expect(await session.save()).toBe(true);
    const saved = await storage.readText('n.html');
    expect(saved).toContain('<title>N</title>');
    expect(saved).toContain('<p>mine</p>');
    type('more');
    await session.checkExternal();
    expect(session.conflict).toBeNull();
    expect(session.dirty).toBe(true);
  });

  it('reloads a clean note changed outside and closes a removed one', async () => {
    const { storage, editor, session } = await setup();
    storage.put('n.html', doc('theirs'));
    await session.checkExternal();
    expect(editor.body).toContain('theirs');
    await storage.remove('n.html');
    await session.checkExternal();
    expect(session.path).toBeNull();
  });

  it('flags a dirty note changed outside and never overwrites it silently', async () => {
    const { storage, editor, session, type } = await setup();
    type('mine');
    storage.put('n.html', doc('theirs'));
    expect(await session.save()).toBe(false);
    expect(session.conflict).toBe('modified');
    expect(await session.save()).toBe(false);
    expect(await storage.readText('n.html')).toContain('theirs');
    await session.saveAs('copy.html');
    expect(session.path).toBe('copy.html');
    expect(await storage.readText('copy.html')).toContain('mine');
    expect(await storage.readText('n.html')).toContain('theirs');
    expect(editor.body).toContain('mine');
  });

  it('resolves a conflict by discarding or overwriting', async () => {
    const { storage, editor, session, type } = await setup();
    type('mine');
    storage.put('n.html', doc('theirs'));
    await session.checkExternal();
    await session.discard();
    expect(editor.body).toContain('theirs');
    type('mine');
    await storage.remove('n.html');
    await session.checkExternal();
    expect(session.conflict).toBe('deleted');
    await session.overwrite();
    expect(await storage.readText('n.html')).toContain('mine');
    expect(session.conflict).toBeNull();
  });

  it('saves the current note before opening another one', async () => {
    const { storage, session, type } = await setup();
    storage.put('m.html', doc('two'));
    type('mine');
    expect(await session.open('m.html')).toBe(true);
    expect(await storage.readText('n.html')).toContain('mine');
    expect(session.path).toBe('m.html');
  });

  it('stays on a conflicting note instead of opening another one', async () => {
    const { storage, session, type } = await setup();
    storage.put('m.html', doc('two'));
    type('mine');
    storage.put('n.html', doc('theirs'));
    expect(await session.open('m.html')).toBe(false);
    expect(session.path).toBe('n.html');
  });

  it('saves a tag change without touching the rest of the head', async () => {
    const { storage, session } = await setup();
    const before = await storage.readText('n.html');
    expect(session.tags).toEqual([]);
    session.setTags(['a', 'b']);
    expect(session.dirty).toBe(true);
    await session.save();
    expect(session.dirty).toBe(false);
    const after = await storage.readText('n.html');
    const head = (s: string) => s.slice(0, s.indexOf('<body>'));
    expect(head(after).replace('  <meta name="keywords" content="a, b">\n', '')).toBe(head(before));
    expect(session.tags).toEqual(['a', 'b']);
  });

  it('reloads the body when the rename also rewrote it', async () => {
    const { storage, editor, session, type } = await setup();
    await storage.rename('n.html', 'd/n.html');
    storage.put('d/n.html', doc('rewritten'));
    await session.renamed('n.html', 'd/n.html');
    expect(editor.body).toContain('rewritten');
    type('mine');
    await session.save();
    await storage.rename('d/n.html', 'e/n.html');
    storage.put('e/n.html', doc('again'));
    type('typed during rename');
    await session.renamed('d/n.html', 'e/n.html');
    expect(session.conflict).toBe('modified');
    expect(editor.body).toContain('typed during rename');
  });

  it('follows a rename of a parent folder', async () => {
    const storage = new MemoryStorage({ 'd/n.html': doc('one') });
    const session = new NoteSession(storage, new FakeEditor());
    await session.open('d/n.html');
    await storage.rename('d', 'e');
    await session.renamed('d', 'e');
    expect(session.path).toBe('e/n.html');
  });
});
