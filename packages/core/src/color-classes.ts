// Converts inline colors of pasted or imported HTML into palette classes (spec T79, "Normalization"); a DOM is needed (browser or jsdom).
import { paletteNames, type PaletteName } from './palette';

/** The palette as `#rrggbb` values (the Light theme): text colors and highlight backgrounds per name. */
export interface PaletteColors {
  text: Readonly<Record<PaletteName, string>>;
  bg: Readonly<Record<PaletteName, string>>;
}

export interface ColorChange { from: string; to: string }
export interface ColorNormalization { html: string; changes: ColorChange[] }

type Oklch = { L: number; C: number; h: number };

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

function toOklch(r: number, g: number, b: number): Oklch {
  const [lr, lg, lb] = [r, g, b].map((v) => toLinear(v / 255));
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { L, C: Math.hypot(a, bb), h: ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360 };
}

/** `#rgb`, `#rrggbb` or `rgb()`/`rgba()` → [r, g, b]; null for anything else, and for a transparent color. */
export function parseCssColor(value: string): [number, number, number] | null {
  const v = value.trim().toLowerCase();
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(v);
  if (m) {
    const hex = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
    return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
  }
  m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)\s*(?:[,/]\s*([\d.]+%?)\s*)?\)$/.exec(v);
  if (!m) return null;
  const alpha = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
  return alpha === 0 ? null : [+m[1], +m[2], +m[3]];
}

const NEUTRAL: PaletteName[] = ['black', 'gray', 'white'];
const LOW_CHROMA = 0.035;

/** Nearest palette name to a color: very low chroma → black / gray / white by lightness, otherwise hue first, then lightness and chroma. */
export function nearestPaletteName(rgb: [number, number, number], values: Readonly<Record<PaletteName, string>>): PaletteName {
  const c = toOklch(...rgb);
  const lch = (name: PaletteName) => toOklch(...(parseCssColor(values[name]) ?? [128, 128, 128]));
  let best: PaletteName = 'gray';
  let bestCost = Infinity;
  for (const name of paletteNames) {
    const p = lch(name);
    const neutral = NEUTRAL.includes(name);
    if (neutral !== (c.C < LOW_CHROMA)) continue;
    const dh = Math.min(Math.abs(c.h - p.h), 360 - Math.abs(c.h - p.h));
    const cost = neutral ? Math.abs(c.L - p.L) : 6 * (dh / 180) + Math.abs(c.L - p.L) + 0.5 * (Math.abs(c.C - p.C) / 0.3);
    if (cost < bestCost) { bestCost = cost; best = name; }
  }
  return best;
}

const INLINE = new Set(['span', 'font', 'a', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'mark', 'code', 'sub', 'sup', 'small', 'big', 'label', 'abbr', 'cite', 'q', 'kbd', 'samp', 'var', 'tt']);

const hasClass = (el: Element, prefix: string) => Array.from(el.classList).some((c) => c.startsWith(prefix) && paletteNames.includes(c.slice(prefix.length) as PaletteName));

/**
 * Inline `color` / `background-color` → classes `nw-<name>` / `nw-bg-<name>` (the nearest palette color). Colors on body/html and a text color
 * on a block element without a background are dropped; colors that cannot be read (named, hsl) stay as they are. Each change is reported.
 */
export function normalizeColors(html: string, palette: PaletteColors): ColorNormalization {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const changes: ColorChange[] = [];
  const drop = (el: Element, ...props: string[]) => {
    const style = (el as HTMLElement).style;
    for (const p of props) style.removeProperty(p);
    if (!el.getAttribute('style')?.trim()) el.removeAttribute('style');
  };
  for (const el of [doc.documentElement, doc.body]) drop(el, 'color', 'background-color', 'background');
  for (const el of Array.from(doc.body.querySelectorAll<HTMLElement>('[style]'))) {
    const color = el.style.getPropertyValue('color');
    const background = el.style.getPropertyValue('background-color');
    const block = !INLINE.has(el.localName);
    const rgbBg = background ? parseCssColor(background) : null;
    if (color && block && !background) {
      drop(el, 'color');
      changes.push({ from: `color: ${color}`, to: '' });
    } else if (color) {
      const rgb = parseCssColor(color);
      if (rgb) {
        const name = nearestPaletteName(rgb, palette.text);
        if (!hasClass(el, 'nw-')) el.classList.add(`nw-${name}`);
        drop(el, 'color');
        changes.push({ from: `color: ${color}`, to: `nw-${name}` });
      }
    }
    if (background && rgbBg) {
      const name = nearestPaletteName(rgbBg, palette.bg);
      if (!hasClass(el, 'nw-bg-')) el.classList.add(`nw-bg-${name}`);
      drop(el, 'background-color', 'background');
      changes.push({ from: `background-color: ${background}`, to: `nw-bg-${name}` });
    } else if (background && /^(transparent|rgba\(.*,\s*0\s*\))$/i.test(background.trim())) {
      drop(el, 'background-color');
    }
  }
  return { html: doc.body.innerHTML, changes };
}
