import { describe, expect, it } from 'vitest';
import { bodyText, chunkBody, findAnchors, findImages, readProperties, readTitle, rewriteLinks, splitNote } from '../src';

const SIZE = 200_000;
const fill = (unit: string) => unit.repeat(SIZE / unit.length);

describe('crafted HTML', () => {
  // With backtracking expressions '<a' and 5 000 spaces took 20 s (T190); 200 kB of any of these must stay far below the limit.
  const inputs = [`<a${fill(' ')}`, ...['<a', '<a ', '<a "', '<a "\'', '<!--', '<style', '<style>', '</style ', '<title>', '<meta ', '<body ', '&#'].map(fill)];
  it.each(inputs.map((s) => [s.slice(0, 12), s]))('%j repeated is scanned in linear time', (_name, html) => {
    const started = performance.now();
    for (const scan of [bodyText, chunkBody, findAnchors, findImages, splitNote, readTitle, readProperties]) scan(html);
    rewriteLinks(html, 'a.html', 'b/a.html', []);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe('tag ends', () => {
  it('a quoted ">" does not end a tag and an unfinished tag is text', () => {
    expect(bodyText('<p title="a > b">x</p> 1 <a 2')).toBe('x 1 <a 2');
    expect(findAnchors('<a title=">" href="x.html">').map((a) => a.href)).toEqual(['x.html']);
    // The quote opened in the first tag is never closed, the next tag still counts.
    expect(findAnchors('<b " <a href=x.html>').map((a) => a.href)).toEqual(['x.html']);
  });

  it('links in comments and raw text are ignored, behind an unclosed comment they are not', () => {
    expect(findAnchors('<!-- <a href=1.html> --><title><a href=2.html></title><a href=3.html>').map((a) => a.href)).toEqual(['3.html']);
    expect(findAnchors('<!-- <a href=1.html>').map((a) => a.href)).toEqual(['1.html']);
    expect(bodyText('a<!-- b')).toBe('a');
  });
});
