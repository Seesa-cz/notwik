import { describe, expect, it } from 'vitest';
import { inlinePaletteColors, normalizeColors, nearestPaletteName, parseCssColor, type PaletteColors } from '../src/index';

// The Light theme palette of the app (app/src/theme.ts).
const palette: PaletteColors = {
  text: { black: '#1a1d21', white: '#ffffff', gray: '#676f79', brown: '#946338', red: '#d42525', orange: '#b84f0a', amber: '#906604', yellow: '#796e06', lime: '#517915', green: '#207e37', teal: '#15796f', cyan: '#10798e', sky: '#0f72b8', blue: '#195ee6', indigo: '#3333cc', purple: '#8c33cc', magenta: '#c229a8', pink: '#d21e69' },
  bg: { black: '#1a1d21', white: '#ffffff', gray: '#e3e5e8', brown: '#eedfd3', red: '#f6cbcb', orange: '#fcdbc5', amber: '#fdecc3', yellow: '#fcf6c5', lime: '#e5f6cb', green: '#cef3d7', teal: '#cbf6f2', cyan: '#c8f1f9', sky: '#c6e5fa', blue: '#c8d8f9', indigo: '#cecef3', purple: '#e3cef3', magenta: '#f4cdee', pink: '#f7c9dd' },
  on: { black: '#ffffff', white: '#1a1d21', gray: '#363a3f', brown: '#4a311c', red: '#5f1111', orange: '#5c2805', amber: '#503802', yellow: '#494204', lime: '#2f450c', green: '#11451e', teal: '#0c4540', cyan: '#09424e', sky: '#07375a', blue: '#0c2d6e', indigo: '#1e1e76', purple: '#431862', magenta: '#58134d', pink: '#5e0d2f' },
};

const run = (html: string) => normalizeColors(html, palette);

describe('parseCssColor', () => {
  it('reads hex and rgb forms and rejects the rest', () => {
    expect(parseCssColor('#f00')).toEqual([255, 0, 0]);
    expect(parseCssColor('#00ff80')).toEqual([0, 255, 128]);
    expect(parseCssColor('rgb(1, 2, 3)')).toEqual([1, 2, 3]);
    expect(parseCssColor('rgba(1,2,3,0.5)')).toEqual([1, 2, 3]);
    expect(parseCssColor('rgba(1,2,3,0)')).toBeNull();
    expect(parseCssColor('red')).toBeNull();
  });
});

describe('nearestPaletteName', () => {
  it('maps neutral colors by lightness and chromatic ones by hue', () => {
    expect(nearestPaletteName([0, 0, 0], palette.text)).toBe('black');
    expect(nearestPaletteName([255, 255, 255], palette.text)).toBe('white');
    expect(nearestPaletteName([128, 128, 128], palette.text)).toBe('gray');
    expect(nearestPaletteName([255, 0, 0], palette.text)).toBe('red');
    expect(nearestPaletteName([0, 0, 255], palette.text)).toBe('blue');
    expect(nearestPaletteName([0, 128, 0], palette.text)).toBe('green');
    expect(nearestPaletteName([255, 255, 0], palette.bg)).toBe('yellow');
  });
});

describe('normalizeColors', () => {
  it('turns a text color into a class and drops the empty style', () => {
    const r = run('<p>a <span style="color: #ff0000">b</span></p>');
    expect(r.html).toBe('<p>a <span class="nw-red">b</span></p>');
    expect(r.changes).toEqual([{ from: 'color: rgb(255, 0, 0)', to: 'nw-red' }]);
  });

  it('turns a background into nw-bg-* and keeps other style properties', () => {
    expect(run('<table><tbody><tr><td style="background-color: rgb(255, 255, 0); width: 50%">x</td></tr></tbody></table>').html).toContain('<td style="width: 50%;" class="nw-bg-yellow">');
  });

  it('maps text and background of one element separately', () => {
    expect(run('<span style="color:#000;background-color:#ffff00">x</span>').html).toBe('<span class="nw-black nw-bg-yellow">x</span>');
  });

  it('does not turn the text color of a highlight into an own text class', () => {
    const copied = inlinePaletteColors('<span class="nw-bg-green">x</span>', palette);
    expect(run(copied).html).toBe('<span class="nw-bg-green">x</span>');
  });

  it('keeps an existing palette class and only removes the inline color', () => {
    expect(run('<span class="nw-green" style="color:#ff0000">x</span>').html).toBe('<span class="nw-green">x</span>');
  });

  it('drops body colors and the text color of a block without background', () => {
    const r = run('<html><body style="color:#333;background-color:#fff"><p style="color:#333">a</p><div style="color:#333;background-color:#ffff00">b</div></body></html>');
    expect(r.html).toBe('<p>a</p><div class="nw-black nw-bg-yellow">b</div>');
  });

  it('leaves colors it cannot read and drops transparent backgrounds', () => {
    expect(run('<span style="color: red">x</span>').html).toBe('<span style="color: red">x</span>');
    expect(run('<span style="background-color: transparent">x</span>').html).toBe('<span>x</span>');
  });

  it('keeps a leading style element', () => {
    expect(run('<style>p{margin:0}</style><p>a</p>').html).toBe('<style>p{margin:0}</style><p>a</p>');
  });

  it('does not touch notes without inline colors', () => {
    const html = '<p class="x" style="text-align: center">a</p><svg viewBox="0 0 1 1"><rect fill="#ff0000"/></svg>';
    expect(run(html).changes).toEqual([]);
  });
});

describe('inlinePaletteColors', () => {
  it('resolves text, highlight and fill classes to inline styles and keeps other classes', () => {
    expect(inlinePaletteColors('<p><span class="nw-red x">a</span></p>', palette)).toBe('<p><span class="x" style="color: #d42525;">a</span></p>');
    expect(inlinePaletteColors('<table><tbody><tr><td class="nw-bg-green">ok</td></tr></tbody></table>', palette))
      .toContain('<td style="background-color: #cef3d7; color: #11451e;">ok</td>');
    expect(inlinePaletteColors('<svg viewBox="0 0 1 1"><rect class="nw-fill-blue"></rect></svg>', palette)).toContain('style="fill: #195ee6;"');
  });

  it('lets an own text class win over the text color of the highlight', () => {
    expect(inlinePaletteColors('<span class="nw-bg-green nw-red">x</span>', palette)).toBe('<span style="background-color: #cef3d7; color: #d42525;">x</span>');
  });

  it('turns block aliases into a highlight with a left border', () => {
    expect(inlinePaletteColors('<div class="nw-warn">w</div>', palette)).toBe('<div style="background-color: #fdecc3; color: #503802; border-left: 4px solid #906604;">w</div>');
  });

  it('leaves text without palette classes uncolored', () => {
    expect(inlinePaletteColors('<p class="note">a</p>', palette)).toBe('<p class="note">a</p>');
  });
});
