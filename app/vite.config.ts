import { defineConfig } from 'vite';

// Top-level await in the app entry requires an ES2022 build target.
export default defineConfig({
  build: { target: 'es2022' },
  clearScreen: false,
});
