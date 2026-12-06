import { describe, expect, it } from 'vitest';
import { chunkBody } from '../src/index';

describe('chunkBody', () => {
  it('splits at h1–h3 and keeps the heading with its paragraphs', () => {
    const chunks = chunkBody('<p>intro</p><h1>One</h1><p>a</p><p>b</p><h2>Two</h2><p>c</p><h4>Minor</h4><p>d</p>');
    expect(chunks).toEqual([
      { heading: '', text: 'intro' },
      { heading: 'One', text: 'a\nb' },
      { heading: 'Two', text: 'c\nMinor\nd' },
    ]);
  });

  it('treats list items, table cells and loose text as paragraphs and skips styles', () => {
    const chunks = chunkBody('<style>p{}</style>loose<ul><li>x</li><li>y <b>z</b></li></ul><table><tr><td>c1</td><td>c2</td></tr></table>');
    expect(chunks).toEqual([{ heading: '', text: 'loose\nx\ny z\nc1\nc2' }]);
  });

  it('splits a long section at paragraph and sentence boundaries', () => {
    const sentence = 'This is a sentence of some length. ';
    const long = sentence.repeat(10).trim();
    const chunks = chunkBody(`<h1>H</h1><p>${long}</p><p>${long}</p>`, 150);
    expect(chunks.length).toBeGreaterThan(3);
    for (const c of chunks) {
      expect(c.heading).toBe('H');
      expect(c.text.length).toBeLessThanOrEqual(150);
      expect(c.text.endsWith('.')).toBe(true);
    }
  });

  it('keeps a heading without text and returns nothing for an empty body', () => {
    expect(chunkBody('<h1>Only</h1>')).toEqual([{ heading: 'Only', text: 'Only' }]);
    expect(chunkBody('<p> </p>')).toEqual([]);
  });
});
