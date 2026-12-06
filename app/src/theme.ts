// UI theme: every color of the app window is a CSS variable --nw-<key>; this module holds the defaults.
// Importing it applies the default theme to :root, so any entry point (app, tests) gets the colors.
import { colorIsDark, paletteNames, themeFileText, type PaletteColors, type PaletteName } from '@notwik/core';
import { setContentTheme } from './editor/content-theme';
import { setEditorSkin } from './editor/skin';

// Palette (D43): per name text `palette-<name>`, highlight `-bg` and the text on it `-on`. `black` and `white` swap in Dark.
// Contrast: text on the background and -on on -bg are at least 4.5 : 1 (the exception is `white` text in Light and Dark).
export const defaultTheme = {
  'background': '#ffffff',
  'text': '#000000',
  'panel-background': '#f7f8fa',
  'tab-background': '#eceef1',
  'header-background': '#e4e9f0',
  'muted-background': '#eef1f4',
  'track-background': '#e3e6ea',
  'warning-background': '#fff3cd',
  'success-background': '#dcead7',
  'hover': '#dbe7f5',
  'selected': '#cfe0f7',
  'accent': '#3b7dd8',
  'link': '#1f5fbf',
  'error': '#a4262c',
  'conflict': '#d02020',
  'text-muted': '#555555',
  'text-soft': '#666666',
  'text-subtle': '#6b7480',
  'text-hint': '#777777',
  'text-disabled': '#999999',
  'border': '#d0d4d9',
  'border-light': '#e3e6ea',
  'border-input': '#cccccc',
  'border-strong': '#bbbbbb',
  'drag-background': '#24364f',
  'drag-text': '#ffffff',
  'drag-refused-background': '#8a2c2c',
  'shadow': '#0000002e',
  'palette-black': '#1a1d21',
  'palette-black-bg': '#1a1d21',
  'palette-black-on': '#ffffff',
  'palette-white': '#ffffff',
  'palette-white-bg': '#ffffff',
  'palette-white-on': '#1a1d21',
  'palette-gray': '#676f79',
  'palette-gray-bg': '#e3e5e8',
  'palette-gray-on': '#363a3f',
  'palette-brown': '#946338',
  'palette-brown-bg': '#eedfd3',
  'palette-brown-on': '#4a311c',
  'palette-red': '#d42525',
  'palette-red-bg': '#f6cbcb',
  'palette-red-on': '#5f1111',
  'palette-orange': '#b84f0a',
  'palette-orange-bg': '#fcdbc5',
  'palette-orange-on': '#5c2805',
  'palette-amber': '#906604',
  'palette-amber-bg': '#fdecc3',
  'palette-amber-on': '#503802',
  'palette-yellow': '#796e06',
  'palette-yellow-bg': '#fcf6c5',
  'palette-yellow-on': '#494204',
  'palette-lime': '#517915',
  'palette-lime-bg': '#e5f6cb',
  'palette-lime-on': '#2f450c',
  'palette-green': '#207e37',
  'palette-green-bg': '#cef3d7',
  'palette-green-on': '#11451e',
  'palette-teal': '#15796f',
  'palette-teal-bg': '#cbf6f2',
  'palette-teal-on': '#0c4540',
  'palette-cyan': '#10798e',
  'palette-cyan-bg': '#c8f1f9',
  'palette-cyan-on': '#09424e',
  'palette-sky': '#0f72b8',
  'palette-sky-bg': '#c6e5fa',
  'palette-sky-on': '#07375a',
  'palette-blue': '#195ee6',
  'palette-blue-bg': '#c8d8f9',
  'palette-blue-on': '#0c2d6e',
  'palette-indigo': '#3333cc',
  'palette-indigo-bg': '#cecef3',
  'palette-indigo-on': '#1e1e76',
  'palette-purple': '#8c33cc',
  'palette-purple-bg': '#e3cef3',
  'palette-purple-on': '#431862',
  'palette-magenta': '#c229a8',
  'palette-magenta-bg': '#f4cdee',
  'palette-magenta-on': '#58134d',
  'palette-pink': '#d21e69',
  'palette-pink-bg': '#f7c9dd',
  'palette-pink-on': '#5e0d2f',
} as const;

export type ThemeKey = keyof typeof defaultTheme;

/** The built-in Dark theme. */
export const darkTheme: Readonly<Record<ThemeKey, string>> = {
  'background': '#2a2e35',
  'text': '#d7dae0',
  'panel-background': '#1a1d21',
  'tab-background': '#20242a',
  'header-background': '#343a45',
  'muted-background': '#30353d',
  'track-background': '#3a404a',
  'warning-background': '#5c4a14',
  'success-background': '#2f4a2c',
  'hover': '#33445c',
  'selected': '#2f4d7a',
  'accent': '#5c9cf5',
  'link': '#7ab0ff',
  'error': '#ff7b72',
  'conflict': '#ff5c5c',
  'text-muted': '#aab0ba',
  'text-soft': '#9aa1ac',
  'text-subtle': '#8b93a0',
  'text-hint': '#7f8794',
  'text-disabled': '#666d78',
  'border': '#3a3f48',
  'border-light': '#32373f',
  'border-input': '#4b525d',
  'border-strong': '#555c68',
  'drag-background': '#3d6fb6',
  'drag-text': '#ffffff',
  'drag-refused-background': '#a83a3a',
  'shadow': '#00000080',
  'palette-black': '#e8eaee',
  'palette-black-bg': '#e8eaee',
  'palette-black-on': '#1a1d21',
  'palette-white': '#1a1d21',
  'palette-white-bg': '#1a1d21',
  'palette-white-on': '#e8eaee',
  'palette-gray': '#a1a7af',
  'palette-gray-bg': '#383c42',
  'palette-gray-on': '#e6e8ea',
  'palette-brown': '#cb9e76',
  'palette-brown-bg': '#593b22',
  'palette-brown-on': '#f8f2ed',
  'palette-red': '#ea8a8a',
  'palette-red-bg': '#681212',
  'palette-red-on': '#f7d4d4',
  'palette-orange': '#f58a42',
  'palette-orange-bg': '#743206',
  'palette-orange-on': '#fef9f5',
  'palette-amber': '#f9b81f',
  'palette-amber-bg': '#775403',
  'palette-amber-on': '#fffdfa',
  'palette-yellow': '#f4df25',
  'palette-yellow-bg': '#746906',
  'palette-yellow-on': '#fffefa',
  'palette-lime': '#9cdd3c',
  'palette-lime-bg': '#466812',
  'palette-lime-on': '#fdfefb',
  'palette-green': '#47d16a',
  'palette-green-bg': '#18622b',
  'palette-green-on': '#fbfefc',
  'palette-teal': '#3cddcd',
  'palette-teal-bg': '#12685f',
  'palette-teal-on': '#fbfefe',
  'palette-cyan': '#30c9e8',
  'palette-cyan-bg': '#0c5e6e',
  'palette-cyan-on': '#fafefe',
  'palette-sky': '#50aef1',
  'palette-sky-bg': '#094671',
  'palette-sky-on': '#ecf6fd',
  'palette-blue': '#7ea5f1',
  'palette-blue-bg': '#0c2d6e',
  'palette-blue-on': '#c8d8f9',
  'palette-indigo': '#a1a1e8',
  'palette-indigo-bg': '#181862',
  'palette-indigo-on': '#c2c2f0',
  'palette-purple': '#c395e4',
  'palette-purple-bg': '#431862',
  'palette-purple-on': '#e1caf2',
  'palette-magenta': '#e585d5',
  'palette-magenta-bg': '#651558',
  'palette-magenta-on': '#f8ddf3',
  'palette-pink': '#ee87b2',
  'palette-pink-bg': '#6b0f36',
  'palette-pink-on': '#f9d7e5',
};

/** The palette of the default (Light) theme; pasted colors are matched against it. */
export function lightPalette(): PaletteColors {
  const pick = (suffix: string) => Object.fromEntries(paletteNames.map((n) => [n, defaultTheme[`palette-${n}${suffix}` as ThemeKey]])) as Record<PaletteName, string>;
  return { text: pick(''), bg: pick('-bg'), on: pick('-on') };
}

export const themeKeys = Object.keys(defaultTheme) as ThemeKey[];

type PaletteKey = Extract<ThemeKey, `palette-${string}`>;

function paletteDescriptions(): Record<PaletteKey, string> {
  const out: Record<string, string> = {};
  for (const name of paletteNames) {
    out[`palette-${name}`] = `Note text class nw-${name}`;
    out[`palette-${name}-bg`] = `Note highlight class nw-bg-${name}: background`;
    out[`palette-${name}-on`] = `Note highlight class nw-bg-${name}: text on that background`;
  }
  return out as Record<PaletteKey, string>;
}

/** One line of explanation per key, written above the key in a theme file. */
const themeDescriptions: Record<ThemeKey, string> = {
  'background': 'Window, dialogs, menus and the active tab; its brightness picks the dark or light editor toolbar',
  'text': 'Default text',
  'panel-background': 'Navigation panel and the tab strip',
  'tab-background': 'Inactive tabs',
  'header-background': 'Properties panel and tag chips',
  'muted-background': 'Hover on tree and search results',
  'track-background': 'Progress bar track',
  'warning-background': 'Banners and tabs with a conflict',
  'success-background': 'Note status chip',
  'hover': 'Hovered or open items in lists and menus',
  'selected': 'Selected item in the tree',
  'accent': 'Focus, dividers while dragged, progress bar, tab drop marker',
  'link': 'Links in the links panel',
  'error': 'Error text and broken links',
  'conflict': 'Underline of a tab with unsaved changes',
  'text-muted': 'Secondary text',
  'text-soft': 'Tab close button',
  'text-subtle': 'Small hints and indexing text',
  'text-hint': 'Empty-state texts',
  'text-disabled': 'Disabled menu items',
  'border': 'Panel borders and dividers',
  'border-light': 'Separators between search results',
  'border-input': 'Underline of input fields',
  'border-strong': 'Dialog and menu borders',
  'drag-background': 'Label shown while dragging in the tree',
  'drag-text': 'Text of that label',
  'drag-refused-background': 'That label over a forbidden target',
  'shadow': 'Shadow of menus',
  ...paletteDescriptions(),
};

/** The text of a built-in theme file, installed as a template for the user to copy. */
export function themeTemplate(name: string, values: Readonly<Record<ThemeKey, string>>): string {
  return themeFileText(
    [`notwik - ${name}`, 'Lines starting with # are comments. Keys that are missing use the default theme.', 'Values: #rgb, #rrggbb or #rrggbbaa.'],
    themeKeys.map((key) => ({ key, value: values[key], comment: themeDescriptions[key] })),
  );
}

/** Set the given colors on :root and in the note content of every editor; keys not given keep the default theme value. A dark background also switches form controls and the editor toolbar to dark. */
export function applyTheme(values: Partial<Record<ThemeKey, string>> = {}): void {
  const root = document.documentElement.style;
  const merged: Record<string, string> = {};
  for (const key of themeKeys) {
    merged[key] = values[key] ?? defaultTheme[key];
    root.setProperty(`--nw-${key}`, merged[key]);
  }
  setContentTheme(merged);
  const dark = colorIsDark(values.background ?? defaultTheme.background);
  root.colorScheme = dark ? 'dark' : 'light';
  setEditorSkin(dark);
}

applyTheme();
