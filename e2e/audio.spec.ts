import { expect, test } from '@playwright/test';

declare global {
  interface Window {
    musicProbe: { active: number; tracks: number[]; cues: number[] };
  }
}

test('mixes a single score where supported and preserves controls in silent browsers', async ({
  page,
  browserName,
}) => {
  const errors: string[] = [];
  const requests: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (req) => {
    if (req.url().includes('/audio/')) requests.push(new URL(req.url()).pathname);
  });
  await page.addInitScript(() => {
    const probe = (window.musicProbe = { active: 0, tracks: [] as number[], cues: [] as number[] });
    if (typeof AudioContext === 'undefined') return;
    // eslint-disable-next-line @typescript-eslint/unbound-method -- Forwarded with the original source as its receiver via apply below.
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args: Parameters<typeof start>) {
      if (this.loop) {
        probe.active++;
        probe.tracks.push(this.loopStart);
        this.addEventListener('ended', () => probe.active--, { once: true });
      } else probe.cues.push(args[1] ?? 0);
      start.apply(this, args);
    };
  });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const slider = (name: string) => page.getByRole('slider', { name, exact: true });
  const probe = () => page.evaluate(() => window.musicProbe);
  await page.goto('/');
  await expect(button('Play now')).toBeEnabled();
  expect(requests).toHaveLength(0);
  await button('Settings').click();
  const supported = await page.evaluate(() => typeof AudioContext !== 'undefined');
  if (browserName === 'chromium') expect(supported).toBe(true);
  if (!supported) {
    // The Windows Playwright WebKit port can lack both Web Audio and a media backend.
    await expect(page.getByRole('status')).toContainText('run silently');
    await slider('Effects').press('Home');
    await button('Done').click();
    await button('Play now').click();
    await expect(page.locator('.possession')).toBeVisible();
    await page.keyboard.press('Space');
    await expect(button('Dash')).toHaveAttribute('aria-disabled', 'true');
    await button('Game menu').click();
    await expect(slider('Effects')).toHaveValue('0');
    expect(requests).toHaveLength(0);
    expect(errors).toHaveLength(0);
    return;
  }
  await expect.poll(async () => (await probe()).tracks).toEqual([0]);
  await slider('Music').press('Home');
  await expect.poll(async () => (await probe()).active).toBe(0);
  await slider('Effects').press('Home');
  const clicks = (await probe()).cues.length;
  await button('Done').click();
  await button('Settings').click();
  expect((await probe()).cues).toHaveLength(clicks);
  await slider('Music').press('End');
  await slider('Effects').press('End');
  await slider('Master volume').press('ArrowRight');
  await button('Done').click();
  await expect.poll(async () => (await probe()).active).toBe(1);
  await button('Play now').click();
  await expect(page.locator('.possession')).toBeVisible();
  await expect.poll(async () => (await probe()).tracks.at(-1)).toBe(3);
  await expect.poll(async () => (await probe()).active).toBe(1);
  await page.keyboard.press('Space');
  await expect
    .poll(async () => (await probe()).cues.some((offset) => Math.abs(offset - 0.89) < 0.005))
    .toBe(true);
  await button('Game menu').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Leave', exact: true }).click();
  await expect.poll(async () => (await probe()).tracks).toEqual([0, 0, 3, 0]);
  await expect.poll(async () => (await probe()).active).toBe(1);
  expect(requests.sort()).toEqual([
    '/audio/cloud-dock.mp3',
    '/audio/relay-rush.mp3',
    '/audio/workshop.mp3',
  ]);
  await button('Mute sound').click();
  await expect.poll(async () => (await probe()).active).toBe(0);
  await page.reload();
  await expect(button('Enable sound')).toBeVisible();
  await button('Settings').click();
  await expect(slider('Music')).toHaveValue('100');
  await expect(slider('Effects')).toHaveValue('100');
  await expect(slider('Master volume')).toHaveValue('46');
  expect((await probe()).tracks).toHaveLength(0);
  expect(errors).toEqual([]);
});
