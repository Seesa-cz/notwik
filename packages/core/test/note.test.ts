import { describe, expect, it } from 'vitest';
import { joinNote, splitNote } from '../src/index';
import sample from './fixtures/sample-note.html?raw';

describe('splitNote / joinNote', () => {
  it('round-trips a note byte-exact', () => {
    expect(joinNote(splitNote(sample))).toBe(sample);
  });

  it('separates head prefix, body and suffix', () => {
    const parts = splitNote(sample);
    expect(parts.prefix).toMatch(/<head>[\s\S]*<body>$/);
    expect(parts.body).toContain('<h1>Spike sample note</h1>');
    expect(parts.suffix).toMatch(/^<\/body>/);
  });

  it('treats a fragment without <body> as body only', () => {
    expect(splitNote('<p>x</p>')).toEqual({ prefix: '', body: '<p>x</p>', suffix: '' });
  });
});
