import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

// Top-level await in the app entry requires an ES2022 build target.
// `--mode web` builds the web version (T126): entry web.html, output dist-web/, served by @notwik/web.
export default defineConfig(({ mode }) => ({
  plugins: [svelte()],
  build: {
    target: 'es2022',
    // The isolated `hugerte` vendor chunk is ~0.6–1.2 MB minified; every app chunk stays well under 300 kB.
    chunkSizeWarningLimit: 1250,
    ...(mode === 'web' ? { outDir: 'dist-web', rollupOptions: { input: 'web.html' } } : {}),
  },
  // Pre-scan lazy-loaded dialog and harness modules so Vite's dev server never triggers a mid-interaction page reload.
  optimizeDeps: { entries: ['index.html', 'web.html', 'e2e/*.html', 'src/**/*.{ts,svelte}'] },
  clearScreen: false,
  // The Rust side lives in src-tauri; watching its build output fails on Windows (EBUSY on locked binaries).
  server: { watch: { ignored: ['**/src-tauri/**'] } },
}));
