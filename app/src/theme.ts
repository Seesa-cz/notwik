// UI theme: every color of the app window is a CSS variable --nw-<key>; this module holds the defaults.
// Importing it applies the default theme to :root, so any entry point (app, tests) gets the colors.
import { colorIsDark, themeFileText } from '@notwik/core';
import { setEditorSkin } from './editor/skin';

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
};

export const themeKeys = Object.keys(defaultTheme) as ThemeKey[];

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
};

/** The text of a built-in theme file, installed as a template for the user to copy. */
export function themeTemplate(name: string, values: Readonly<Record<ThemeKey, string>>): string {
  return themeFileText(
    [`notwik - ${name}`, 'Lines starting with # are comments. Keys that are missing use the default theme.', 'Values: #rgb, #rrggbb or #rrggbbaa.'],
    themeKeys.map((key) => ({ key, value: values[key], comment: themeDescriptions[key] })),
  );
}

/** Set the given colors on :root; keys not given keep the default theme value. A dark background also switches form controls and the editor toolbar to dark. */
export function applyTheme(values: Partial<Record<ThemeKey, string>> = {}): void {
  const root = document.documentElement.style;
  for (const key of themeKeys) {
    root.setProperty(`--nw-${key}`, values[key] ?? defaultTheme[key]);
  }
  const dark = colorIsDark(values.background ?? defaultTheme.background);
  root.colorScheme = dark ? 'dark' : 'light';
  setEditorSkin(dark);
}

applyTheme();
