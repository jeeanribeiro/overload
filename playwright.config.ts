import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './e2e',
  timeout: process.env.CI ? 120000 : 60000,
  workers: 1,
  forbidOnly: true,
  reporter: 'list',
  expect: { timeout: 12000 },
  use: {
    baseURL: 'http://127.0.0.1:43219',
    viewport: { width: 1280, height: 720 },
    // Linux runners rasterize WebGL in software. Preserve CSS layout and real
    // input timings while reducing the framebuffer cost and trace screenshots.
    deviceScaleFactor: process.env.CI ? 0.3 : 1,
    trace: { mode: 'retain-on-failure', screenshots: !process.env.CI },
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
