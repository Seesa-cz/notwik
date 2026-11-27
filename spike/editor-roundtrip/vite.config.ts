import { defineConfig } from 'vite';

// Dev server serves all pages; production build (Tauri) bundles only the app page.
export default defineConfig({
  build: { target: 'es2022', rollupOptions: { input: { app: 'app.html' } } },
  clearScreen: false,
});
