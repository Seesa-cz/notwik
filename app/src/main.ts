// App entry: mount the UI, or run the native self-test when NOTWIK_SELFTEST is set.
import { invoke } from '@tauri-apps/api/core';
import { mount } from 'svelte';
import App from './App.svelte';
import { isLanguage, loadLanguage } from './i18n';
import type { LoadedNote } from './selftest';

const target = document.querySelector<HTMLElement>('#app')!;
// The language is read once; changing it in the settings applies after a restart.
const language = await invoke<string>('settings_language').catch(() => 'cs');
await loadLanguage(isLanguage(language) ? language : 'cs');
const note = await invoke<LoadedNote | null>('load_note');
if (note) {
  const { runSelfTest } = await import('./selftest');
  await runSelfTest(target, note);
} else {
  mount(App, { target });
}
