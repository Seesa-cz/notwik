// UI theme: every color of the app window is a CSS variable --nw-<key>; this module holds the defaults.
// Importing it applies the default theme to :root, so any entry point (app, tests) gets the colors.
import { themeFileText } from '@notwik/core';

export const defaultTheme = {
  'background': '#ffffff',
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
export const themeKeys = Object.keys(defaultTheme) as ThemeKey[];

/** One line of explanation per key, written above the key in a theme file. */
const themeDescriptions: Record<ThemeKey, string> = {
  'background': 'Dialogs, menus and the active tab',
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

/** Set the given colors on :root; keys not given keep the default theme value. */
export function applyTheme(values: Partial<Record<ThemeKey, string>> = {}): void {
  const root = document.documentElement.style;
  for (const key of themeKeys) {
    root.setProperty(`--nw-${key}`, values[key] ?? defaultTheme[key]);
  }
}

applyTheme();
