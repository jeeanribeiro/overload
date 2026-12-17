// Capture real matches from the built app with standard controls and timings.
// Set CAPTURE_DIR to keep an alternate take outside the repository.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium } from 'playwright';
const out = resolve(process.env.CAPTURE_DIR ?? 'docs/assets');
const base = 'http://127.0.0.1:43155';
mkdirSync(out, { recursive: true });
const server = spawn(process.execPath, ['apps/server/dist/index.js'], {
  env: {
    ...process.env,
    PORT: '43155',
    HOST: '127.0.0.1',
    OVERLOAD_MODE: 'simple',
    WEB_ORIGIN: base,
  },
  stdio: 'inherit',
});
let browser;
try {
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error('Could not start local game');
    if (
      await fetch(base + '/healthz')
        .then((r) => r.ok)
        .catch(() => false)
    )
      break;
    await wait(100);
  }
  browser = await chromium.launch({ channel: 'chromium', args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', (e) => {
    console.error(e);
    process.exitCode = 1;
  });
  const button = (name) => page.getByRole('button', { name, exact: true });
  const capture = (name) => page.screenshot({ path: resolve(out, name + '.png') });
  await page.goto(base);
  await button('Play now').waitFor();
  await wait(450);
  await capture('menu');
  await button('Play now').click();
  await page.locator('.possession').waitFor();
  await page.keyboard.down('d');
  await wait(540);
  await page.keyboard.press('Space');
  await wait(410);
  await page.keyboard.up('d');
  await page.keyboard.down('s');
  await wait(190);
  await page.keyboard.press('q');
  await wait(220);
  await capture('gameplay');
  await page.keyboard.up('s');
  await button('Engineering view').click();
  await page.getByLabel('Bounds & walls').check();
  await page.getByLabel('Last received').check();
  await page.getByLabel('Predicted', { exact: true }).check();
  await page.keyboard.down('a');
  await wait(600);
  await capture('engineering');
  await page.keyboard.up('a');
  await button('Close Engineering view').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await wait(450);
  await capture('mobile');
  console.log('Saved four live screenshots to', out);
} finally {
  await browser?.close();
  server.kill();
}
