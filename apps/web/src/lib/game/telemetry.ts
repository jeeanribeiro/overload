import type { RenderStats } from '../render/model';
import type { LocalPredictor } from './prediction';

export class Metrics {
  private frames: number[] = [];
  private packets: number[] = [];
  private samples: number[] = [];
  private started = 0;
  private lastFrame: number | null = null;
  private lastReport = 0;
  reset(now: number) {
    this.frames = [];
    this.packets = [];
    this.samples = [];
    this.started = this.lastReport = now;
    this.lastFrame = null;
  }
  packet(now: number) {
    this.packets.push(now);
    if (this.packets.length > 120) this.packets.shift();
  }
  ping(ms: number) {
    this.samples.push(ms);
    if (this.samples.length > 10) this.samples.shift();
  }
  report(
    now: number,
    stats: RenderStats,
    predictor: LocalPredictor | null,
    tickRate: number | null,
    size: number,
  ) {
    if (this.lastFrame !== null) this.frames.push(now - this.lastFrame);
    this.lastFrame = now;
    if (now - this.lastReport < 1000) return;
    const elapsed = now - this.lastReport;
    this.lastReport = now;
    const frames = this.frames.sort((a, b) => a - b);
    const duration = frames.reduce((a, b) => a + b, 0);
    this.frames = [];
    this.packets = this.packets.filter((t) => t > now - 1000);
    const jitter = this.samples.slice(1).map((v, i) => Math.abs(v - (this.samples[i] ?? v)));
    return {
      rtt: this.samples.at(-1),
      jitter: jitter.length ? jitter.reduce((a, b) => a + b, 0) / jitter.length : undefined,
      tickRate,
      snapshots: predictor && now - this.started >= 1000 ? this.packets.length : null,
      buffer: size,
      error: predictor?.error,
      latest: predictor?.lastCorrection,
      pending: predictor?.count,
      corrections: predictor?.correctionTimes.filter((t) => now - t < 5000).length,
      fps: duration ? (frames.length * 1000) / duration : undefined,
      average: frames.length ? duration / frames.length : undefined,
      p95: frames[Math.ceil(frames.length * 0.95) - 1],
      window: elapsed,
      calls: stats.calls,
      triangles: stats.triangles,
      width: stats.width,
      height: stats.height,
      dpr: stats.dpr,
      objects: stats.objects,
      geometries: stats.geometries,
      textures: stats.textures,
    };
  }
}
export type Reading = NonNullable<ReturnType<Metrics['report']>>;
