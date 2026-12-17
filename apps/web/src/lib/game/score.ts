import type { Vec2 } from '@overload/shared';
import { CAMERA_YAW } from '../render/model';

// Milliseconds in the padded mono sound bank. Each clip ends before the next guard band.
export const cues = {
  click: [0, 172],
  bootA: [272, 226],
  bootB: [598, 192],
  dash: [890, 542],
  shield: [1531, 834],
  pulse: [2465, 1205],
  pass: [3769, 564],
  catch: [4433, 595],
  eject: [5128, 1120],
  retract: [6348, 1218],
  count: [7666, 282],
  go: [8048, 574],
  fuse: [8721, 190],
  reject: [9011, 235],
  win: [9346, 2726],
  out: [12172, 2482],
} as const;
export type Cue = keyof typeof cues;
export type Track = 'cloud-dock' | 'relay-rush';
export const pickup = 3;

// Relay Rush has a one-time drum pickup followed by 48 bars. Seeking after a
// delayed decode or a background tab must not repeat the countdown.
export function playhead(track: Track, secondsFromGo: number) {
  const start = track === 'relay-rush' ? pickup : 0;
  const period = track === 'relay-rush' ? 90 : 20.003;
  return { start, end: start + period, offset: Math.max(0, start + (secondsFromGo % period)) };
}

export function spatial(source: Vec2, listener?: Vec2) {
  if (!listener) return { pan: 0, gain: 0.45 };
  const dx = source.x - listener.x,
    dy = source.y - listener.y;
  const right = dx * Math.cos(CAMERA_YAW) - dy * Math.sin(CAMERA_YAW);
  const distance = Math.hypot(dx, dy);
  return {
    pan: Math.max(-0.83, Math.min(0.83, right / 490)),
    gain: 1 / (1 + (distance / 295) ** 2),
  };
}

// Faster local warning near zero. A delayed snapshot emits only the current cue.
export function warning(seconds: number, carrier: boolean) {
  const stride = carrier ? 0.5 : 1;
  return seconds > 0 && seconds <= 3 ? Math.ceil(seconds / stride) * stride : 0;
}
