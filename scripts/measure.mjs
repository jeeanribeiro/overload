// Run against a local production server. No changes to match rules or time.
import { chromium } from 'playwright';
import { cpus, platform, release } from 'node:os';
import { writeFileSync } from 'node:fs';
const url = process.env.GAME_URL ?? 'http://127.0.0.1:3000';
if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname))
  throw Error('Measure a local server only.');
const browser = await chromium.launch({
  channel: 'chromium',
  args: ['--enable-unsafe-swiftshader'],
});
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('Performance.enable');
  const sockets = new Set();
  p.on('websocket', (s) => {
    sockets.add(s);
    s.on('close', () => sockets.delete(s));
  });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(() => {
    // Count outstanding interval registrations, including the connection ping.
    const set = window.setInterval.bind(window),
      clear = window.clearInterval.bind(window);
    const intervals = new Set();
    window.setInterval = (...args) => {
      const id = set(...args);
      intervals.add(id);
      return id;
    };
    window.clearInterval = (id) => {
      intervals.delete(id);
      clear(id);
    };
    window.activeIntervals = () => intervals.size;
    const frames = [];
    function sample(now) {
      if (window.sampleFrames) frames.push(now);
      requestAnimationFrame(sample);
    }
    window.frameTimes = frames;
    requestAnimationFrame(sample);
  });
  await p.goto(url);
  const btn = (name) => p.getByRole('button', { name, exact: true });
  const report = {
    cpu: cpus()[0].model,
    os: platform() + ' ' + release(),
    browser: browser.version(),
    gpu: null,
    cycles: [],
    errors,
  };
  async function resources() {
    await cdp.send('HeapProfiler.collectGarbage');
    const { metrics } = await cdp.send('Performance.getMetrics');
    const values = Object.fromEntries(metrics.map((m) => [m.name, m.value]));
    return {
      listeners: values.JSEventListeners,
      nodes: values.Nodes,
      heap: values.JSHeapUsedSize,
      sockets: sockets.size,
      intervals: await p.evaluate(() => window.activeIntervals()),
      metrics: await p.locator('aside dd').allTextContents(),
    };
  }
  await btn('Play now').waitFor();
  report.gpu = await p.evaluate(() => {
    const gl = document.querySelector('canvas').getContext('webgl2');
    return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
  });
  for (let i = 0; i < 5; i++) {
    const cycle = { index: i + 1 };
    await btn('Create room').click();
    await p.getByLabel('Bots', { exact: true }).selectOption('7');
    await btn('Start match').click();
    await p.locator('.live').filter({ hasText: '8' }).waitFor();
    await btn('Engineering view').click();
    await btn('Close Engineering view').waitFor();
    await p.evaluate(() => {
      window.frameTimes.length = 0;
      window.sampleFrames = true;
    });
    const start = Date.now();
    await p.locator('.possession').waitFor();
    await p.keyboard.down('d');
    await p.waitForTimeout(420);
    await p.keyboard.press('Space');
    await p.waitForTimeout(360);
    await p.keyboard.up('d');
    await p.keyboard.press('q');
    await p.keyboard.press('e');
    await p.waitForTimeout(1100);
    cycle.active = await resources();
    console.log('Eight pilots', cycle.active);
    if (!cycle.active.metrics.length) throw Error('Engineering view closed during play');
    if (i === 0) await p.locator('.winner').waitFor({ timeout: 100000 });
    cycle.seconds = (Date.now() - start) / 1000;
    const times = await p.evaluate(() => {
      window.sampleFrames = false;
      return window.frameTimes;
    });
    const intervals = times
      .slice(1)
      .map((t, j) => t - times[j])
      .sort((a, b) => a - b);
    cycle.raf = {
      frames: times.length,
      fps: (intervals.length * 1000) / (times.at(-1) - times[0]),
      p95: intervals[Math.ceil(intervals.length * 0.95) - 1],
      max: intervals.at(-1),
    };
    await btn('Close Engineering view').click();
    if (i === 0) {
      await btn('Play again').click();
      await p.locator('.possession').waitFor();
    }
    await btn('Game menu').click();
    await p.locator('dialog').getByRole('button', { name: 'Leave' }).click();
    await btn('Engineering view').click();
    await p.waitForTimeout(1550);
    cycle.after = await resources();
    await btn('Close Engineering view').click();
    report.cycles.push(cycle);
    console.log(JSON.stringify(cycle));
    if (process.env.REPORT) writeFileSync(process.env.REPORT, JSON.stringify(report, null, 2));
  }
  console.log(report.gpu, report.errors);
} finally {
  await browser.close();
}
