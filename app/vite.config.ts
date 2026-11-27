import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

// Top-level await in the app entry requires an ES2022 build target.
export default defineConfig({
  plugins: [svelte()],
  build: { target: 'es2022' },
  clearScreen: false,
});
