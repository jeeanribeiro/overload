import type { Snapshot } from '@overload/shared';
import type { RenderStats } from '../render/model';

/** A fixed pool of projected nameplates. Keep the local and carrier labels legible
 * when two pilots cross, and pin an arrow to the viewport for a distant threat. */
export class Markers {
  private readonly pool: HTMLDivElement[] = [];
  constructor(private readonly layer: HTMLElement) {}
  draw(s: Snapshot | null, self: string, labels: RenderStats['labels'], focus: string) {
    let i = 0;
    const w = innerWidth,
      h = innerHeight;
    const placed: { x: number; y: number }[] = [];
    if (s && s.phase !== 'waiting' && s.phase !== 'podium') {
      const outside = (p: { x: number; y: number }) =>
        p.x < 22 || p.x > w - 22 || p.y < 15 || p.y > h - 55;
      const origin = labels.find((p) => p.id === self);
      let target: string | undefined;
      if (s.carrierId === self && origin) {
        let distance = Infinity;
        for (const pos of labels) {
          const player = s.players.find((a) => a.id === pos.id);
          if (!player?.alive || pos.id === self || player.shieldUntil > s.tick || !player.connected)
            continue;
          const d = Math.hypot(pos.x - origin.x, pos.y - origin.y);
          if (d < distance) {
            target = pos.id;
            distance = d;
          }
        }
      }
      for (const priority of [0, 1, 2]) {
        for (const p of labels) {
          const mine = p.id === self,
            core = p.id === s.carrierId;
          if ((mine ? 0 : core ? 1 : 2) !== priority) continue;
          const player = s.players.find((a) => a.id === p.id);
          if (!player?.alive || player.spectator) continue;
          const off = outside(p);
          if (off && !core && !mine && p.id !== target) continue;
          const margin = mine || core ? 44 : 50;
          let x = Math.min(w - margin, Math.max(margin, p.x));
          let y = Math.min(h - (off ? Math.min(178, h * 0.24) : 38), Math.max(off ? 144 : 32, p.y));
          if (Math.abs(x - w / 2) < 132 && y < 148 && h > 540) {
            if (!mine && !core && !off) continue;
            if (!off) x = Math.max(margin, Math.min(w - margin, w / 2 + (x < w / 2 ? -136 : 136)));
            y = Math.max(123, y);
          }
          if (h <= 540 && Math.abs(x - w / 2) < 130 && y < 85) {
            if (!mine && !core && !off) continue;
            y = 88;
          }
          const overlaps = () =>
            placed.some((b) => Math.abs(b.x - x) < (w < 500 ? 70 : 93) && Math.abs(b.y - y) < 24);
          if (overlaps() && !core) continue;
          if (overlaps()) y -= 26;
          placed.push({ x, y });
          const el = this.pool[i] ?? document.createElement('div');
          if (!this.pool[i]) {
            this.pool[i] = el;
            this.layer.appendChild(el);
          }
          const text = off && core ? 'Core' : mine ? 'You' : off ? 'Target' : player.nickname;
          if (el.textContent !== text) el.textContent = text;
          const classes =
            'marker' +
            (focus === p.id && !mine ? ' following' : '') +
            (mine ? ' local' : '') +
            (core ? ' carrier' : '') +
            (off ? ' distant' : '');
          if (el.className !== classes) el.className = classes;
          if (el.dataset.id !== p.id) el.dataset.id = p.id;
          el.hidden = false;
          el.style.transform =
            'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px) translate(-50%,-100%)';
          if (off) el.style.setProperty('--angle', Math.atan2(p.y - y, p.x - x) + 'rad');
          i++;
        }
      }
    }
    for (; i < this.pool.length; i++) this.pool[i]!.hidden = true;
  }
  dispose() {
    this.layer.replaceChildren();
    this.pool.length = 0;
  }
}
