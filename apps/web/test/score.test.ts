import { describe, expect, it } from 'vitest';
import { cues, playhead, spatial, warning } from '../src/lib/game/score';

describe('Adaptive score', () => {
  it('starts on the drum pickup and seeks past it on late joins and loops', () => {
    expect(playhead('relay-rush', -3).offset).toBe(0);
    expect(playhead('relay-rush', -2.25).offset).toBe(0.75);
    expect(playhead('relay-rush', 0)).toEqual({ start: 3, end: 93, offset: 3 });
    expect(playhead('relay-rush', 183.5).offset).toBe(6.5);
    expect(playhead('cloud-dock', 20.003).offset).toBe(0);
  });
  it('isolates every transient from its neighbours', () => {
    let end = -100;
    for (const [start, length] of Object.values(cues)) {
      expect(start - end).toBeGreaterThanOrEqual(99);
      expect(length).toBeGreaterThan(0);
      end = start + length;
    }
    expect(end).toBeLessThan(14750);
  });
  it('pans relative to the camera and reduces distant sounds', () => {
    const center = { x: 500, y: 200 };
    const left = spatial({ x: 400, y: 200 }, center),
      right = spatial({ x: 600, y: 200 }, center);
    expect(left.pan).toBeLessThan(0);
    expect(right.pan).toBe(-left.pan);
    expect(spatial({ x: 1180, y: 200 }, center).gain).toBeLessThan(left.gain);
    expect(spatial(center, center)).toEqual({ pan: 0, gain: 1 });
    expect(spatial(center).pan).toBe(0);
  });
  it('gives the carrier twice as many warning cues without playing after zero', () => {
    const marks = (local: boolean) => [
      ...new Set(Array.from({ length: 225 }, (_, n) => warning((225 - n) / 60, local))),
    ];
    expect(marks(true)).toEqual([0, 3, 2.5, 2, 1.5, 1, 0.5]);
    expect(marks(false)).toEqual([0, 3, 2, 1]);
    expect(warning(0, true)).toBe(0);
  });
});
