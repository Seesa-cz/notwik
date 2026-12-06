import { describe, expect, it } from 'vitest';
import { colorIsDark, parseThemeFile, themeFileText } from '../src/theme-file';

const keys = ['background', 'accent', 'shadow'];

describe('parseThemeFile', () => {
  it('reads colors and ignores comments, empty lines, spaces and a BOM', () => {
    const text = '﻿# a theme\n\n  background =  #fff \naccent=#3b7dd8\r\nshadow = #0000002e\n';
    expect(parseThemeFile(text, keys)).toEqual({ values: { background: '#fff', accent: '#3b7dd8', shadow: '#0000002e' }, warnings: [] });
  });

  it('warns with the line number and ignores a bad line', () => {
    const { values, warnings } = parseThemeFile('background = red\nnonsense\nfoo = #fff\naccent = #12345\nshadow = #abc', keys);
    expect(values).toEqual({ shadow: '#abc' });
    expect(warnings).toEqual([
      { line: 1, kind: 'invalid-value', key: 'background' },
      { line: 2, kind: 'no-equals', key: '' },
      { line: 3, kind: 'unknown-key', key: 'foo' },
      { line: 4, kind: 'invalid-value', key: 'accent' },
    ]);
  });

  it('drops a repeated key and warns', () => {
    const { values, warnings } = parseThemeFile('accent = #111\naccent = #222\naccent = #333', keys);
    expect(values).toEqual({});
    expect(warnings).toEqual([{ line: 2, kind: 'duplicate-key', key: 'accent' }, { line: 3, kind: 'duplicate-key', key: 'accent' }]);
  });

  it('reads back what themeFileText writes', () => {
    const items = [{ key: 'background', value: '#ffffff', comment: 'Window' }, { key: 'accent', value: '#3b7dd8', comment: 'Focus' }];
    const text = themeFileText(['notwik - Test'], items);
    expect(text).toBe('# notwik - Test\n\n# Window\nbackground = #ffffff\n\n# Focus\naccent = #3b7dd8\n');
    expect(parseThemeFile(text, keys)).toEqual({ values: { background: '#ffffff', accent: '#3b7dd8' }, warnings: [] });
  });
});

describe('colorIsDark', () => {
  it('tells dark from light backgrounds, ignoring alpha', () => {
    expect(colorIsDark('#000')).toBe(true);
    expect(colorIsDark('#262a31')).toBe(true);
    expect(colorIsDark('#7f7f7f')).toBe(true);
    expect(colorIsDark('#808080')).toBe(false);
    expect(colorIsDark('#ffffff')).toBe(false);
    expect(colorIsDark('#fff3cd')).toBe(false);
    expect(colorIsDark('#00000080')).toBe(true);
  });

  it('treats anything that is not a color as light', () => {
    expect(colorIsDark('red')).toBe(false);
    expect(colorIsDark('')).toBe(false);
  });
});
