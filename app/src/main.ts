// App entry: mount the UI, or run the native self-test when NOTWIK_SELFTEST is set.
import { invoke } from '@tauri-apps/api/core';
import { mount } from 'svelte';
import App from './App.svelte';
import { runSelfTest, type LoadedNote } from './selftest';

const target = document.querySelector<HTMLElement>('#app')!;
const note = await invoke<LoadedNote | null>('load_note');
if (note) await runSelfTest(target, note);
else mount(App, { target });
