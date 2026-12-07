import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

// Top-level await in the app entry requires an ES2022 build target.
export default defineConfig({
  plugins: [svelte()],
  build: { target: 'es2022' },
  clearScreen: false,
  // The Rust side lives in src-tauri; watching its build output fails on Windows (EBUSY on locked binaries).
  server: { watch: { ignored: ['**/src-tauri/**'] } },
});
