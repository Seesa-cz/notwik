import { describe, expect, it } from 'vitest';
import { canonical, diffHtml, diffLines } from '../src/index';

describe('canonical / diffHtml', () => {
  it('ignores attribute order, boolean attribute values and formatting whitespace', () => {
    const a = '<ul>\n  <li><input type="checkbox" checked> a</li>\n</ul>';
    const b = '<ul><li><input checked="checked" type="checkbox"> a</li></ul>';
    expect(diffHtml(a, b)).toEqual([]);
  });

  it('normalizes equivalent CSS colors', () => {
    expect(diffHtml('<p><span style="color: #c00000">x</span></p>', '<p><span style="color: rgb(192, 0, 0)">x</span></p>')).toEqual([]);
  });

  it('reports a changed text node', () => {
    expect(diffHtml('<p>one</p>', '<p>two</p>')).toEqual(['-   "one"', '+   "two"']);
  });

  it('keeps whitespace inside pre', () => {
    expect(canonical('<pre>a\n  b</pre>')).toEqual(['<pre>', '  "a\\n  b"']);
  });
});

describe('diffLines', () => {
  it('returns only changed lines', () => {
    expect(diffLines(['a', 'b', 'c'], ['a', 'x', 'c'])).toEqual(['- b', '+ x']);
  });
});
