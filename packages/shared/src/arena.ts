import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  MAX_PLAYERS_PER_ROOM,
  OBSTACLES,
  PLAYER_RADIUS,
  TILE_SIZE,
} from './constants';
import type { Rect, Vec2 } from './types';

export function boundsForRound(round: number): Rect {
  const edge = TILE_SIZE * clamp(round - 1, 0, MAX_PLAYERS_PER_ROOM - 2);
  return { x: edge, y: edge, w: ARENA_WIDTH - edge * 2, h: ARENA_HEIGHT - edge * 2 };
}

/** Seconds of travel and the rail's endpoints are shared by prediction and presentation. */
export function movingObstacle(tick: number, bounds: Rect): Rect | null {
  if (bounds.y >= TILE_SIZE * 4) return null;
  return { x: 560 + 80 * Math.sin((tick * Math.PI) / 180), y: 192, w: 80, h: 56 };
}

// Retract each pair before either of its outside lanes would become impassable.
const innerCover = OBSTACLES.slice(0, 2);
const clear: readonly Rect[] = [];
export function obstaclesAt(tick: number, bounds: Rect): readonly Rect[] {
  const walls =
    bounds.y >= TILE_SIZE * 5 ? clear : bounds.y >= TILE_SIZE * 3 ? innerCover : OBSTACLES;
  const rail = movingObstacle(tick, bounds);
  return rail ? [...walls, rail] : walls;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Push a circle out of a rectangle, or return null when already outside. */
export function resolveCircleRect(x: number, y: number, radius: number, rect: Rect): Vec2 | null {
  const closestX = clamp(x, rect.x, rect.x + rect.w);
  const closestY = clamp(y, rect.y, rect.y + rect.h);
  const dx = x - closestX;
  const dy = y - closestY;
  const d2 = dx * dx + dy * dy;
  if (d2 >= radius * radius) return null;
  if (d2 > 0) {
    const distance = Math.sqrt(d2);
    const push = (radius - distance) / distance;
    return { x: x + dx * push, y: y + dy * push };
  }
  // Center is inside the rect: exit through the face with the least penetration.
  const left = x - rect.x;
  const right = rect.x + rect.w - x;
  const top = y - rect.y;
  const bottom = rect.y + rect.h - y;
  const least = Math.min(left, right, top, bottom);
  if (least === left) return { x: rect.x - radius, y };
  if (least === right) return { x: rect.x + rect.w + radius, y };
  if (least === top) return { x, y: rect.y - radius };
  return { x, y: rect.y + rect.h + radius };
}

export function constrain(body: Vec2, bounds: Rect, walls: readonly Rect[]): void {
  body.x = clamp(body.x, bounds.x + PLAYER_RADIUS, bounds.x + bounds.w - PLAYER_RADIUS);
  body.y = clamp(body.y, bounds.y + PLAYER_RADIUS, bounds.y + bounds.h - PLAYER_RADIUS);
  // All map lanes leave more than two radii between walls, including the rail.
  for (const wall of walls) {
    const result = resolveCircleRect(body.x, body.y, PLAYER_RADIUS, wall);
    if (result) {
      body.x = result.x;
      body.y = result.y;
    }
  }
}

/** Segment vs rectangle using overlapping time intervals. Optional padding for path planning. */
export function intersects(a: Vec2, b: Vec2, wall: Rect, padding = 0): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const left = wall.x - padding - a.x;
  const right = wall.x + wall.w + padding - a.x;
  const top = wall.y - padding - a.y;
  const bottom = wall.y + wall.h + padding - a.y;
  if ((!dx && (left > 0 || right < 0)) || (!dy && (top > 0 || bottom < 0))) return false;
  const enterX = !dx ? 0 : dx > 0 ? left / dx : right / dx;
  const exitX = !dx ? 1 : dx > 0 ? right / dx : left / dx;
  const enterY = !dy ? 0 : dy > 0 ? top / dy : bottom / dy;
  const exitY = !dy ? 1 : dy > 0 ? bottom / dy : top / dy;
  return Math.max(0, enterX, enterY) <= Math.min(1, exitX, exitY);
}
