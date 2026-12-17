import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
const errors = new WeakMap<Page, string[]>();
function listen(p: Page) {
  const list: string[] = [];
  errors.set(p, list);
  p.on('pageerror', (e) => list.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') list.push(m.text());
  });
  p.on('response', (r) => {
    if (r.status() >= 400) list.push(r.status() + ' ' + r.url());
  });
  p.on('requestfailed', (r) => {
    if (!/cancelled|abort/i.test(r.failure()?.errorText ?? '')) list.push(r.url());
  });
}
test.beforeEach(({ page }) => {
  listen(page);
});
test.afterEach(({ page }) => {
  expect(errors.get(page)).toEqual([]);
});
async function load(page: Page) {
  await page.goto('/');
  await expect(button(page, 'Play now')).toBeEnabled();
  await expect(page.locator('canvas')).toBeVisible();
  const a = await page.locator('canvas').screenshot();
  expect(a.byteLength).toBeGreaterThan(15000);
}
async function exitMatch(page: Page) {
  await button(page, 'Game menu').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Leave' }).click();
  await expect(button(page, 'Play now')).toBeVisible();
}
test('one click, live movement and abilities, controls, telemetry and rematch', async ({
  page,
}) => {
  await load(page);
  await button(page, 'Mute sound').click();
  await page.reload();
  await expect(button(page, 'Enable sound')).toBeVisible();
  await button(page, 'Enable sound').click();
  await button(page, 'Play now').click();
  await expect(page.locator('.live')).toContainText('6');
  await expect(page.locator('.possession')).toBeVisible();
  const local = page.locator('.marker.local:visible');
  const origin = await local.boundingBox();
  await page.keyboard.down('d');
  await expect
    .poll(async () => (await local.boundingBox())?.x ?? 0)
    .toBeGreaterThan((origin?.x ?? 0) + 15);
  await page.keyboard.press('Space');
  await expect(button(page, 'Dash')).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.up('d');
  await page.keyboard.press('q');
  await page.keyboard.press('e');
  await expect(button(page, 'Shield')).toHaveAttribute('aria-disabled', 'true');
  await expect(button(page, 'Pulse')).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Shift+i');
  const panel = page.getByRole('complementary');
  await expect(panel).toContainText('Frame avg');
  await page.getByLabel('Predicted', { exact: true }).check();
  await button(page, 'Close Engineering view').click();
  await expect(page.getByRole('table')).toBeVisible({ timeout: process.env.CI ? 95000 : 36000 });
  await expect(page.locator('tbody tr')).toHaveCount(6);
  await expect(page.locator('tbody')).toContainText('BOT');
  await button(page, 'Play again').click();
  await expect(page.locator('.live')).toContainText('6');
  await exitMatch(page);
  await button(page, 'Ranking').click();
  await expect(page.locator('tbody tr')).not.toHaveCount(0);
});
test('invite, refresh, common winner, reconnect and leave', async ({ page, browser, baseURL }) => {
  await load(page);
  await button(page, 'Create room').click();
  const code = await page.getByTestId('room-code').innerText();
  await expect(page).toHaveURL(baseURL + '/room/' + code);
  await page.locator('select#bot-count').selectOption('0');
  await button(page, 'Next appearance').click();
  await expect(page.locator('.switcher')).toContainText('Echo');
  const guest = await browser.newPage();
  listen(guest);
  try {
    await guest.goto(page.url());
    await expect(guest.locator('.pilots li')).toHaveCount(2);
    await guest.reload();
    await expect(guest.locator('.pilots li')).toHaveCount(2);
    await expect(page.locator('.pilots li')).toHaveCount(2);
    await button(page, 'Start match').click();
    await expect(guest.locator('.live')).toContainText('2');
    await expect(page.locator('.possession')).toBeVisible();
    await page.keyboard.down('d');
    await guest.keyboard.down('a');
    await expect(page.locator('.winner')).toBeVisible({ timeout: process.env.CI ? 45000 : 12000 });
    await expect(guest.locator('.winner')).toHaveText(await page.locator('.winner').innerText());
    await expect(guest.locator('tbody')).toContainText('YOU');
    await button(page, 'Play again').click();
    await expect(guest.locator('.live')).toContainText('2');
    await expect(guest.locator('.possession')).toBeVisible();
    await exitMatch(guest);
    await expect(button(page, 'Play again')).toBeVisible();
    await button(page, 'Leave').click();
    expect(errors.get(guest)).toEqual([]);
  } finally {
    await guest.close();
  }
});
test('a broken WebSocket resumes with the same identity', async ({ page }) => {
  let drop: (() => Promise<void>) | undefined;
  let connections = 0;
  await page.routeWebSocket('**/socket.io/**', (ws) => {
    const server = ws.connectToServer();
    connections++;
    drop = async () => {
      // Notify the browser before closing the upstream route so Playwright
      // cannot forward a final movement frame to an already closed socket.
      await ws.close();
      await server.close();
    };
  });
  await load(page);
  await button(page, 'Play now').click();
  const local = page.locator('.marker.local:visible');
  await expect(local).toBeVisible();
  const old = await local.getAttribute('data-id');
  await drop?.();
  await expect.poll(() => connections).toBe(2);
  await expect(local).toHaveAttribute('data-id', old!);
  await expect(page.getByText('Reconnecting…')).toBeHidden();
  await exitMatch(page);
});
test('a late spectator can cycle targets and leave', async ({ page, browser }) => {
  await load(page);
  await button(page, 'Create room').click();
  await expect(page.getByTestId('room-code')).toBeVisible();
  const url = page.url();
  await button(page, 'Start match').click();
  await expect(page.locator('.possession')).toBeVisible();
  const spectator = await browser.newPage({ viewport: { width: 390, height: 844 } });
  listen(spectator);
  try {
    await spectator.goto(url);
    const next = button(spectator, 'Next pilot');
    await expect(next).toBeVisible();
    expect(await next.evaluate((button) => getComputedStyle(button).color)).toBe('rgb(18, 57, 68)');
    const name = await next.innerText();
    await next.click();
    await expect(next).not.toHaveText(name);
    await expect(button(spectator, 'Dash')).toHaveCount(0);
    await button(spectator, 'Leave').click();
    await expect(button(spectator, 'Play now')).toBeVisible();
    expect(errors.get(spectator)).toEqual([]);
  } finally {
    await spectator.close();
  }
});
test.describe('touch controls', () => {
  test.use({ hasTouch: true });
  test('phone rotation, dash and concurrent stick where supported', async ({
    page,
    browserName,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await load(page);
    await button(page, 'Play now').tap();
    await expect(page.locator('.possession')).toBeVisible();
    if (browserName === 'chromium') {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
      const rect = await button(page, 'Dash').boundingBox();
      const finger = { x: 70, y: 715, id: 0 };
      const press = {
        x: Math.round(rect!.x + rect!.width / 2),
        y: Math.round(rect!.y + rect!.height / 2),
        id: 1,
      };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [finger] });
      finger.x += 50;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [finger] });
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [finger, press],
      });
      await expect(page.locator('.stick')).toBeVisible();
      await expect(button(page, 'Dash')).toHaveAttribute('aria-disabled', 'true');
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
      await expect(page.locator('.stick')).toBeHidden();
    } else {
      await button(page, 'Dash').tap();
      await expect(button(page, 'Dash')).toHaveAttribute('aria-disabled', 'true');
    }
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(button(page, 'Game menu')).toBeInViewport();
    await exitMatch(page);
  });
});
test('keyboard navigation, manual room code, legacy invite and reduced motion', async ({
  page,
  browser,
  baseURL,
}) => {
  await load(page);
  await button(page, 'Settings').focus();
  await page.keyboard.press('Enter');
  await page.getByLabel('Reduce motion').check();
  await button(page, 'Done').click();
  await page.reload();
  await expect(page.locator('main')).toHaveClass(/reduced/);
  await button(page, 'Create room').click();
  const code = await page.getByTestId('room-code').innerText();
  const other = await browser.newPage();
  listen(other);
  try {
    await other.goto(baseURL + '/');
    await button(other, 'Join room').click();
    await other.getByLabel('Room code').fill(code.toLowerCase());
    await other.getByRole('dialog').getByRole('button', { name: 'Join room' }).click();
    await expect(other.getByTestId('room-code')).toHaveText(code);
    await button(other, 'Leave').click();
    await other.goto(baseURL + '/#' + code);
    await other.reload();
    await expect(other.getByTestId('room-code')).toHaveText(code);
    await expect(page.locator('.pilots li')).toHaveCount(2);
    expect(errors.get(other)).toEqual([]);
  } finally {
    await other.close();
  }
});
test('a cancelled matchmaking request cannot steal the next room', async ({ page }) => {
  await load(page);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    '**/api/match',
    async (route) => {
      await gate;
      await route.continue();
    },
    { times: 1 },
  );
  await button(page, 'Play now').click();
  await button(page, 'Cancel').click();
  release();
  await button(page, 'Create room').click();
  await expect(page.getByTestId('room-code')).toBeVisible();
  await button(page, 'Leave').click();
  await expect(button(page, 'Play now')).toBeVisible();
});
test('graphics failure leads to a recovery action', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { value: () => null });
  });
  await page.goto('/');
  await expect(button(page, 'Reload')).toBeVisible();
});
