// Loading themes from the app config folder (Rust: themes_*, settings_theme) and applying them.
import { invoke } from '@tauri-apps/api/core';
import { parseThemeFile, type ThemeFileWarning } from '@notwik/core';
import { applyTheme, darkTheme, defaultTheme, paperTheme, themeKeys, themeTemplate, type ThemeKey } from './theme';

/** The default theme: its file is written on first start and it is the fallback for a missing file. Dark and Paper are written next to it. */
export const BUILT_IN_THEME = 'Light';

export type ThemeWarning = ThemeFileWarning | { line: null; kind: 'missing-file'; key: string } | { line: null; kind: 'unreadable'; key: string };
export interface ThemeState { name: string; names: string[]; warnings: ThemeWarning[] }

/** Reads and applies one theme; whatever goes wrong becomes a warning and the missing colors stay default. */
async function load(name: string): Promise<{ name: string; warnings: ThemeWarning[] }> {
  let text: string;
  try {
    text = await invoke<string>('theme_read', { name });
  } catch {
    await applyTheme();
    // Light always exists as built-in values; any other missing file falls back to it.
    return { name: BUILT_IN_THEME, warnings: name === BUILT_IN_THEME ? [] : [{ line: null, kind: 'missing-file', key: name }] };
  }
  const { values, warnings } = parseThemeFile(text, themeKeys);
  await applyTheme(values as Partial<Record<ThemeKey, string>>);
  return { name, warnings };
}

async function names(): Promise<string[]> {
  try {
    const list = await invoke<string[]>('themes_list');
    return list.includes(BUILT_IN_THEME) ? list : [BUILT_IN_THEME, ...list];
  } catch {
    return [BUILT_IN_THEME];
  }
}

/** Runs at startup and must never fail: a broken theme only yields warnings. */
export async function startTheme(): Promise<ThemeState> {
  const [existing, chosen] = await Promise.all([
    invoke<string[]>('themes_list').catch(() => [] as string[]),
    invoke<string | null>('settings_theme').catch(() => null),
  ]);
  const present = new Set(existing);
  const missing = ([[BUILT_IN_THEME, defaultTheme], ['Dark', darkTheme], ['Paper', paperTheme]] as const)
    .filter(([name]) => !present.has(name));
  if (missing.length) {
    await Promise.all(missing.map(async ([name, values]) => {
      try {
        await invoke('theme_install', { name, text: themeTemplate(name, values) });
        present.add(name);
      } catch {
        // A read-only config folder only means there is no template to copy.
      }
    }));
  }
  const all = [...present].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
  const list = all.includes(BUILT_IN_THEME) ? all : [BUILT_IN_THEME, ...all];
  return { names: list, ...(await load(chosen ?? BUILT_IN_THEME)) };
}

/** Lists the themes again and re-reads the given one (after the user edited the files). */
export async function reloadTheme(name: string): Promise<ThemeState> {
  return { names: await names(), ...(await load(name)) };
}

/** Switches to another theme and remembers it. */
export async function chooseTheme(name: string): Promise<ThemeState> {
  await invoke('settings_set_theme', { name });
  return reloadTheme(name);
}

export const openThemesFolder = () => invoke<void>('themes_dir_open');
