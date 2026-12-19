import { describe, expect, it } from 'vitest';
import { NoteSession, isoTimestamp, newNoteDocument, type EditorPort } from '../src';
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

  it('writes nothing after the editor was detached (a removed editor reads as empty)', async () => {
    const { storage, editor, session } = await setup();
    session.detach();
    editor.body = '';
    expect(session.dirty).toBe(false);
    expect(await session.save()).toBe(true);
    expect(storage.writes).toBe(0);
    expect(await storage.readText('n.html')).toContain('<p>one</p>');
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

  it('a change that lands between the check and the write becomes a conflict and is not overwritten', async () => {
    const { storage, session, type } = await setup();
    const write = storage.writeText.bind(storage);
    storage.writeText = (path, content, expected) => {
      storage.put('n.html', doc('theirs'));
      return write(path, content, expected);
    };
    type('mine');
    expect(await session.save()).toBe(false);
    expect(session.conflict).toBe('modified');
    expect(await storage.readText('n.html')).toContain('theirs');
    storage.writeText = async () => { throw new Error('disk full'); };
    await session.discard();
    type('mine');
    await expect(session.save()).rejects.toThrow('disk full');
    expect(session.conflict).toBeNull();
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
    expect(head(after).replace('  <meta name="keywords" content="a, b">\n', '').replace(/  <meta name="modified"[^\n]*\n/, '')).toBe(head(before));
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

describe('NoteSession properties', () => {
  const clock = () => new Date(2026, 10, 28, 19, 5, 0);
  const stamp = isoTimestamp(clock());

  async function open(content = doc('one')) {
    const storage = new MemoryStorage({ 'n.html': content });
    const editor = new FakeEditor();
    const session = new NoteSession(storage, editor, clock);
    await session.open('n.html');
    return { storage, editor, session };
  }

  it('saves author and status together with the time of the change', async () => {
    const { storage, session } = await open();
    session.setProperty('author', 'A "B"');
    session.setProperty('status', 'active');
    expect(session.dirty).toBe(true);
    await session.save();
    expect(session.dirty).toBe(false);
    expect(session.properties).toEqual({ author: 'A "B"', status: 'active', created: '', modified: stamp });
    expect(await storage.readText('n.html')).toContain('<meta name="author" content="A &quot;B&quot;">');
  });

  it('stamps a body change but not opening, an unchanged save or an empty value', async () => {
    const { storage, editor, session } = await open();
    session.setProperty('author', '');
    await session.save();
    expect(storage.writes).toBe(0);
    editor.body = '<p>two</p>';
    await session.save();
    expect(await storage.readText('n.html')).toContain(`<meta name="modified" content="${stamp}">`);
  });

  it('keeps a property changed while writing pending', async () => {
    const { storage, session } = await open();
    const write = storage.writeText.bind(storage);
    storage.writeText = async (path, content) => { session.setProperty('status', 'later'); await write(path, content); };
    session.setProperty('author', 'me');
    await session.save();
    expect(session.dirty).toBe(true);
    expect(session.properties).toMatchObject({ author: 'me', status: 'later', modified: stamp });
  });

  it('keeps pending properties across a rename without changing the date', async () => {
    const { storage, session } = await open();
    session.setProperty('status', 'draft');
    await storage.rename('n.html', 'm.html');
    await session.renamed('n.html', 'm.html');
    expect(session.properties).toMatchObject({ status: 'draft', modified: '' });
    expect(session.dirty).toBe(true);
  });
});
