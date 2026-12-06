// Color palette of the HTML note profile (D43, spec T79): names of the classes nw-<name>, nw-bg-<name>, nw-fill-<name>, nw-stroke-<name>.

export const paletteNames = ['black', 'white', 'gray', 'brown', 'red', 'orange', 'amber', 'yellow', 'lime', 'green', 'teal', 'cyan', 'sky', 'blue', 'indigo', 'purple', 'magenta', 'pink'] as const;
export type PaletteName = (typeof paletteNames)[number];

/** Block classes: an alias for a palette name (highlight with a left border). */
export const blockAliases: Readonly<Record<string, PaletteName>> = { 'nw-note': 'blue', 'nw-warn': 'amber', 'nw-ok': 'green', 'nw-bad': 'red' };
