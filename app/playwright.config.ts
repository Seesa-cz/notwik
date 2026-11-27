import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  reporter: 'list',
  use: { baseURL: 'http://localhost:5181' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    // Closest to WebKitGTK; needs `npx playwright install --with-deps webkit`.
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: { command: 'npx vite --port 5181 --strictPort --bypass-lock', url: 'http://localhost:5181/e2e/harness.html', reuseExistingServer: true },
});
