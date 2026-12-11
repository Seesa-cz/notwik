import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

// Top-level await in the app entry requires an ES2022 build target.
// `--mode web` builds the web version (T126): entry web.html, output dist-web/, served by @notwik/web.
export default defineConfig(({ mode }) => ({
  plugins: [svelte()],
  build: mode === 'web'
    ? { target: 'es2022', outDir: 'dist-web', rollupOptions: { input: 'web.html' } }
    : { target: 'es2022' },
  clearScreen: false,
  // The Rust side lives in src-tauri; watching its build output fails on Windows (EBUSY on locked binaries).
  server: { watch: { ignored: ['**/src-tauri/**'] } },
}));
