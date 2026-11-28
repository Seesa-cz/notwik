import { describe, expect, it } from 'vitest';
import { NoteFormatError, isoTimestamp, joinNote, newNoteDocument, readProperties, setMeta, readTags, readTitle, setTags, setTitle, splitNote } from '../src/index';
import sample from './fixtures/sample-note.html?raw';

const { prefix } = splitNote(sample);

/** Asserts that `after` equals `before` except for the replaced region. */
function onlyChanged(before: string, after: string, oldPart: string, newPart: string): void {
  expect(after).toBe(before.replace(oldPart, newPart));
}

describe('title', () => {
  it('reads and decodes the title', () => {
    expect(readTitle(prefix)).toBe('Spike sample note');
    expect(readTitle('<head><title>A &amp; B</title></head>')).toBe('A & B');
  });

  it('rewrites only the title text', () => {
    onlyChanged(prefix, setTitle(prefix, 'New <title> & more'), '<title>Spike sample note</title>', '<title>New &lt;title&gt; &amp; more</title>');
  });

  it('inserts a missing title before </head> with matching indentation', () => {
    expect(setTitle('<head>\n  <meta charset="utf-8">\n</head>', 'X')).toBe('<head>\n  <meta charset="utf-8">\n  <title>X</title>\n</head>');
  });

  it('throws on a note without head', () => {
    expect(() => setTitle('', 'X')).toThrow(NoteFormatError);
  });
});

describe('tags', () => {
  it('reads tags from meta keywords, trimmed and de-duplicated', () => {
    expect(readTags(prefix)).toEqual(['spike', 'editor', 'round-trip']);
    expect(readTags('<meta content=" a ,b,, A " name="Keywords">')).toEqual(['a', 'b']);
    expect(readTags('<head></head>')).toEqual([]);
  });

  it('rewrites only the content attribute value', () => {
    onlyChanged(prefix, setTags(prefix, ['x', 'y "z"']), 'content="spike, editor, round-trip"', 'content="x, y &quot;z&quot;"');
  });

  it('handles single-quoted and unquoted content', () => {
    expect(setTags("<meta name='keywords' content='a'>", ["it's"])).toBe("<meta name='keywords' content='it&#39;s'>");
    expect(setTags('<meta name=keywords content=a>', ['b', 'c'])).toBe('<meta name=keywords content="b, c">');
  });

  it('adds content to meta without it and inserts a missing meta element', () => {
    expect(setTags('<meta name="keywords">', ['a'])).toBe('<meta name="keywords" content="a">');
    expect(setTags('<head>\n  <title>T</title>\n</head>', ['a'])).toBe('<head>\n  <title>T</title>\n  <meta name="keywords" content="a">\n</head>');
    expect(setTags('<head>\n</head>', [])).toBe('<head>\n</head>');
  });

  it('keeps the rest of the note byte-exact', () => {
    const parts = splitNote(sample);
    const edited = joinNote({ ...parts, prefix: setTitle(setTags(parts.prefix, ['a']), 'T') });
    expect(edited.replace('<title>T</title>', '<title>Spike sample note</title>').replace('content="a"', 'content="spike, editor, round-trip"')).toBe(sample);
  });
});

describe('newNoteDocument', () => {
  it('creates a skeleton whose metadata reads back', () => {
    const doc = newNoteDocument('Plán <V1>', ['work', 'notwik']);
    const parts = splitNote(doc);
    expect(readTitle(parts.prefix)).toBe('Plán <V1>');
    expect(readTags(parts.prefix)).toEqual(['work', 'notwik']);
    expect(doc).toContain('<meta name="generator" content="notwik">');
    expect(parts.body).toContain('<h1>Plán &lt;V1&gt;</h1>');
  });
});

describe('properties', () => {
  it('reads and writes meta elements without touching others', () => {
    const head = '<head>\n  <meta name="Author" content="X">\n</head>';
    expect(readProperties(head)).toEqual({ author: 'X', status: '', created: '', modified: '' });
    expect(setMeta(head, 'status', 'active')).toBe('<head>\n  <meta name="Author" content="X">\n  <meta name="status" content="active">\n</head>');
    expect(setMeta(head, 'author', '')).toBe('<head>\n  <meta name="Author" content="">\n</head>');
  });

  it('puts author and creation time into a new note', () => {
    const created = isoTimestamp(new Date(2026, 0, 5, 7, 8, 9));
    expect(created).toMatch(/^2026-01-05T07:08:09[+-]\d\d:\d\d$/);
    const doc = newNoteDocument('N', [], 'cs', { author: 'me', created });
    expect(readProperties(splitNote(doc).prefix)).toEqual({ author: 'me', status: '', created, modified: '' });
    expect(newNoteDocument('N', [], 'cs', { author: '' })).not.toContain('name="author"');
  });
});
