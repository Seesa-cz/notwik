// The UI language (D41): chosen before the app is mounted and applied after a restart, so `t` is set once at startup.
// Czech is the default fallback; the English dictionary is loaded on demand when selected (T184).
import { DocRootOpError, LinkUpdateError, MAX_ONEDRIVE_PATH } from '@notwik/core';
import { cs, type Strings } from './cs';

export type Language = 'cs' | 'en';
export const LANGUAGES: Language[] = ['cs', 'en'];
const DATE_LOCALES: Record<Language, string> = { cs: 'cs-CZ', en: 'en-GB' };
let enStrings: Strings | null = null;

/** All user-visible texts in the current language; a live binding, so modules importing it see the language set at startup. */
export let t: Strings = cs;
export let language: Language = 'cs';

export const isLanguage = (value: unknown): value is Language => LANGUAGES.includes(value as Language);

export function setLanguage(next: Language, loaded?: Strings): void {
  language = next;
  if (next === 'cs') t = cs;
  else if (loaded) { enStrings = loaded; t = loaded; }
  else if (enStrings) t = enStrings;
  document.documentElement.lang = next;
}

/** Loads the dictionary of `next` when needed and activates it before mounting the UI. */
export async function loadLanguage(next: Language): Promise<void> {
  if (next === 'en' && !enStrings) {
    enStrings = (await import('./en')).en;
  }
  setLanguage(next);
}

/** Locale for formatting dates in the current language. */
export const dateLocale = (): string => DATE_LOCALES[language];

export function errorText(e: unknown): string {
  if (e instanceof LinkUpdateError) return t.linkUpdateFailed(e.paths);
  if (e instanceof DocRootOpError) {
    switch (e.code) {
      case 'invalid-name': return t.nameReasons[e.detail] ?? e.detail;
      case 'hidden-name': return t.hiddenName;
      case 'exists': return t.alreadyExists(e.detail);
      case 'into-itself': return t.intoItself;
      case 'too-long': return t.pathTooLong(MAX_ONEDRIVE_PATH, e.detail);
    }
  }
  return e instanceof Error ? e.message : String(e);
}
