import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './e2e',
  timeout: 60000,
  workers: 1,
  forbidOnly: true,
  reporter: 'list',
  expect: { timeout: 12000 },
  use: {
    baseURL: 'http://127.0.0.1:43219',
    viewport: { width: 1280, height: 720 },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'pnpm exec tsx e2e/fixture.ts',
    url: 'http://127.0.0.1:43219/healthz',
    timeout: 40000,
  },
  projects: [
    {
      name: 'chromium',
      use: {
        browserName: 'chromium',
        channel: 'chromium',
        launchOptions: { args: ['--enable-unsafe-swiftshader'] },
      },
    },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
});
