import type { Rect, Vec2 } from './types';

export const TICK_RATE = 60;
export const TICK_MS = 1000 / TICK_RATE;
export const SNAPSHOT_RATE = 20;
export const SNAPSHOT_EVERY = TICK_RATE / SNAPSHOT_RATE;
export const INTERP_DELAY_MS = 100;

export const MAX_PLAYERS_PER_ROOM = 8;
export const MAX_NICKNAME_LENGTH = 16;
export const ROOM_CODE_LENGTH = 4;
export const INPUT_QUEUE_MAX = 8;

export const COUNTDOWN_TICKS = 3 * TICK_RATE;
export const BREAK_TICKS = 72;
export const RETURN_LOCK_TICKS = 39;
/** Three snapshot intervals of visible possession, even in a crowd. */
export const PASS_HOLD_TICKS = 9;
export const DASH_TICKS = 9;
export const SHIELD_TICKS = TICK_RATE;
export const DASH_COOLDOWN = 3 * TICK_RATE;
export const SHIELD_COOLDOWN = 8 * TICK_RATE;
export const PULSE_COOLDOWN = 6 * TICK_RATE;
export const PULSE_RADIUS = 165;
export const PULSE_SPEED = 820;
export const PULSE_DECAY = 0.86;

export const PLAYER_RADIUS = 28;
export const BASE_SPEED = 240;
export const DASH_SPEED = 960;

export const PLAYER_COLORS = [
  '#42D6CA',
  '#FFCF48',
  '#A48AFF',
  '#FF89AC',
  '#7ED85D',
  '#57A7FF',
  '#F1E4BB',
  '#287F95',
] as const;

export const TILE_SIZE = 40;
export const ARENA_WIDTH = 1200;
export const ARENA_HEIGHT = 800;
export const FULL_ARENA: Rect = { x: 0, y: 0, w: ARENA_WIDTH, h: ARENA_HEIGHT };

// Left/right center, then corners and short sides. Opposing pairs first for duels.
export const SPAWN_POINTS: readonly Vec2[] = [
  { x: 220, y: 400 },
  { x: 980, y: 400 },
  { x: 940, y: 120 },
  { x: 260, y: 680 },
  { x: 260, y: 120 },
  { x: 940, y: 680 },
  { x: 600, y: 100 },
  { x: 600, y: 700 },
];

export const OBSTACLES: readonly Rect[] = [
  { x: 280, y: 240, w: 120, h: 80 },
  { x: 800, y: 480, w: 120, h: 80 },
  { x: 840, y: 200, w: 80, h: 120 },
  { x: 280, y: 480, w: 80, h: 120 },
];
