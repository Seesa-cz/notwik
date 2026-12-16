import type { PaletteColors } from './color-classes';

// Color palette of the HTML note profile (D43, spec T79): names of the classes nw-<name>, nw-bg-<name>, nw-fill-<name>, nw-stroke-<name>.

export const paletteNames = ['black', 'white', 'gray', 'brown', 'red', 'orange', 'amber', 'yellow', 'lime', 'green', 'teal', 'cyan', 'sky', 'blue', 'indigo', 'purple', 'magenta', 'pink'] as const;
export type PaletteName = (typeof paletteNames)[number];
export const paletteNameSet: ReadonlySet<string> = new Set(paletteNames);

/** Block classes: an alias for a palette name (highlight with a left border). */
export const blockAliases: Readonly<Record<string, PaletteName>> = { 'nw-note': 'blue', 'nw-warn': 'amber', 'nw-ok': 'green', 'nw-bad': 'red' };

/** The palette of the Light theme: the default for new notes, and what pasted or written colors are matched against. */
export const lightPaletteColors: PaletteColors = {
  text: {
    black: '#1a1d21',
    white: '#ffffff',
    gray: '#676f79',
    brown: '#946338',
    red: '#d42525',
    orange: '#b84f0a',
    amber: '#906604',
    yellow: '#796e06',
    lime: '#517915',
    green: '#207e37',
    teal: '#15796f',
    cyan: '#10798e',
    sky: '#0f72b8',
    blue: '#195ee6',
    indigo: '#3333cc',
    purple: '#8c33cc',
    magenta: '#c229a8',
    pink: '#d21e69',
  },
  bg: {
    black: '#1a1d21',
    white: '#ffffff',
    gray: '#e3e5e8',
    brown: '#eedfd3',
    red: '#f6cbcb',
    orange: '#fcdbc5',
    amber: '#fdecc3',
    yellow: '#fcf6c5',
    lime: '#e5f6cb',
    green: '#cef3d7',
    teal: '#cbf6f2',
    cyan: '#c8f1f9',
    sky: '#c6e5fa',
    blue: '#c8d8f9',
    indigo: '#cecef3',
    purple: '#e3cef3',
    magenta: '#f4cdee',
    pink: '#f7c9dd',
  },
  on: {
    black: '#ffffff',
    white: '#1a1d21',
    gray: '#363a3f',
    brown: '#4a311c',
    red: '#5f1111',
    orange: '#5c2805',
    amber: '#503802',
    yellow: '#494204',
    lime: '#2f450c',
    green: '#11451e',
    teal: '#0c4540',
    cyan: '#09424e',
    sky: '#07375a',
    blue: '#0c2d6e',
    indigo: '#1e1e76',
    purple: '#431862',
    magenta: '#58134d',
    pink: '#5e0d2f',
  },
};

export type PaletteThemeKey = `palette-${PaletteName}` | `palette-${PaletteName}-bg` | `palette-${PaletteName}-on`;

/** The palette as theme file entries: `palette-<name>`, `-bg`, `-on`. */
export function paletteThemeEntries(colors: PaletteColors): Record<PaletteThemeKey, string> {
  const out: Record<string, string> = {};
  for (const name of paletteNames) {
    out[`palette-${name}`] = colors.text[name];
    out[`palette-${name}-bg`] = colors.bg[name];
    out[`palette-${name}-on`] = colors.on[name];
  }
  return out;
}
