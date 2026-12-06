// UI theme: every color of the app window is a CSS variable --nw-<key>; this module holds the defaults.
// Importing it applies the default theme to :root, so any entry point (app, tests) gets the colors.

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

/** Set the given colors on :root; keys not given keep the default theme value. */
export function applyTheme(values: Partial<Record<ThemeKey, string>> = {}): void {
  const root = document.documentElement.style;
  for (const key of Object.keys(defaultTheme) as ThemeKey[]) {
    root.setProperty(`--nw-${key}`, values[key] ?? defaultTheme[key]);
  }
}

applyTheme();
