// UI theme: every color of the app window is a CSS variable --nw-<key>; this module holds the defaults.
// Importing it applies the default theme to :root, so any entry point (app, tests) gets the colors.
import { colorIsDark, lightPaletteColors, paletteNames, paletteThemeEntries, themeFileText, type PaletteColors } from '@notwik/core';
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
  'tree-excluded': '#00000080',
  'tree-line': '#b4bac2',
  'border': '#d0d4d9',
  'border-light': '#e3e6ea',
  'border-input': '#cccccc',
  'border-strong': '#bbbbbb',
  'drag-background': '#24364f',
  'drag-text': '#ffffff',
  'drag-refused-background': '#8a2c2c',
  'shadow': '#0000002e',
  ...paletteThemeEntries(lightPaletteColors),
};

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
  'tree-excluded': '#d7dae080',
  'tree-line': '#555c68',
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
  return lightPaletteColors;
}

/** The built-in Paper theme: a warm light theme on a paper-colored canvas. */
export const paperTheme: Readonly<Record<ThemeKey, string>> = {
  'background': '#e4dcc8',
  'text': '#2b2620',
  'panel-background': '#d9d0ba',
  'tab-background': '#d0c7b0',
  'header-background': '#cdc3ab',
  'muted-background': '#dcd3be',
  'track-background': '#c9bfa8',
  'warning-background': '#f0dca0',
  'success-background': '#c8d8b0',
  'hover': '#d3c8ae',
  'selected': '#c5b891',
  'accent': '#7f5218',
  'link': '#7a4210',
  'error': '#9e2a22',
  'conflict': '#c0281c',
  'text-muted': '#55493a',
  'text-soft': '#5e5243',
  'text-subtle': '#5f5343',
  'text-hint': '#5f5343',
  'text-disabled': '#8c7f6b',
  'tree-excluded': '#2b262080',
  'tree-line': '#a3967b',
  'border': '#b8ad94',
  'border-light': '#cfc5ad',
  'border-input': '#a89d84',
  'border-strong': '#9c917a',
  'drag-background': '#4a3b26',
  'drag-text': '#ffffff',
  'drag-refused-background': '#8a2c2c',
  'shadow': '#0000002e',
  'palette-black': '#2b2620',
  'palette-black-bg': '#2b2620',
  'palette-black-on': '#f4efe3',
  'palette-white': '#f8f4ea',
  'palette-white-bg': '#f8f4ea',
  'palette-white-on': '#2b2620',
  'palette-gray': '#545b63',
  'palette-gray-bg': '#c8cbd0',
  'palette-gray-on': '#2d3034',
  'palette-brown': '#7a522e',
  'palette-brown-bg': '#dec5b0',
  'palette-brown-on': '#3f2a18',
  'palette-red': '#ad1f1f',
  'palette-red-bg': '#eaa4a4',
  'palette-red-on': '#410b0b',
  'palette-orange': '#964108',
  'palette-orange-bg': '#f4be99',
  'palette-orange-on': '#4e2104',
  'palette-amber': '#775403',
  'palette-amber-bg': '#f7da97',
  'palette-amber-on': '#503802',
  'palette-yellow': '#615805',
  'palette-yellow-bg': '#f4eb99',
  'palette-yellow-on': '#494204',
  'palette-lime': '#436412',
  'palette-lime-bg': '#ceeaa4',
  'palette-lime-on': '#2f450c',
  'palette-green': '#1a662d',
  'palette-green-bg': '#a9e5b8',
  'palette-green-on': '#10411d',
  'palette-teal': '#12645b',
  'palette-teal-bg': '#a4eae3',
  'palette-teal-on': '#0b413c',
  'palette-cyan': '#0d6273',
  'palette-cyan-bg': '#9fe2ef',
  'palette-cyan-on': '#083f49',
  'palette-sky': '#0c5d97',
  'palette-sky-bg': '#9ccef2',
  'palette-sky-on': '#073150',
  'palette-blue': '#1650c5',
  'palette-blue-bg': '#9fb9ef',
  'palette-blue-on': '#09204e',
  'palette-indigo': '#2e2eb8',
  'palette-indigo-bg': '#a9a9e5',
  'palette-indigo-on': '#101041',
  'palette-purple': '#7e2eb8',
  'palette-purple-bg': '#cca9e5',
  'palette-purple-on': '#301145',
  'palette-magenta': '#9c2187',
  'palette-magenta-bg': '#e8a6dd',
  'palette-magenta-on': '#430e3a',
  'palette-pink': '#aa1855',
  'palette-pink-bg': '#eda1c1',
  'palette-pink-on': '#430a21',
};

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
  'tree-excluded': 'Tree entries left out of the semantic search (the text color at 50 % by alpha 80; hover shows the normal text)',
  'tree-line': 'Guide lines of the tree levels',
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

/**
 * Keys newer than a theme file follow its own colors, so a dark theme stays readable: a missing `tree-excluded` (before T141) is its text
 * color at 50 %, a missing `tree-line` (before T148) its border color.
 */
function fallback(key: ThemeKey, values: Partial<Record<ThemeKey, string>>): string | undefined {
  if (key === 'tree-line') return values.border;
  if (key !== 'tree-excluded' || !values.text) return undefined;
  const hex = values.text.slice(1);
  const rgb = hex.length === 3 || hex.length === 4 ? [...hex.slice(0, 3)].map((c) => c + c).join('') : hex.slice(0, 6);
  return `#${rgb}80`;
}

/** Set the given colors on :root and in the note content of every editor; keys not given keep the default theme value. A dark background also switches form controls and the editor toolbar to dark. */
export function applyTheme(values: Partial<Record<ThemeKey, string>> = {}, loadSkin = true): Promise<void> {
  const root = document.documentElement.style;
  const merged: Record<string, string> = {};
  for (const key of themeKeys) {
    merged[key] = values[key] ?? fallback(key, values) ?? defaultTheme[key];
    root.setProperty(`--nw-${key}`, merged[key]);
  }
  setContentTheme(merged);
  const dark = colorIsDark(values.background ?? defaultTheme.background);
  root.colorScheme = dark ? 'dark' : 'light';
  return setEditorSkin(dark, loadSkin);
}

void applyTheme({}, false);
