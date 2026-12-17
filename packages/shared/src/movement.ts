import {
  BASE_SPEED,
  DASH_COOLDOWN,
  DASH_SPEED,
  DASH_TICKS,
  PLAYER_RADIUS,
  PULSE_COOLDOWN,
  PULSE_DECAY,
  PULSE_RADIUS,
  PULSE_SPEED,
  SHIELD_COOLDOWN,
  SHIELD_TICKS,
  TICK_RATE,
} from './constants';
import { constrain, intersects, obstaclesAt } from './arena';
import type { Ability, PlayerInput, PlayerSnapshot, Rect, Vec2 } from './types';

export function clampMagnitude(x: number, y: number): Vec2 {
  const magnitude = Math.hypot(x, y);
  if (magnitude <= 1) return { x, y };
  return { x: x / magnitude, y: y / magnitude };
}

export function applyActions(
  body: PlayerSnapshot,
  input: PlayerInput,
  tick: number,
  onAction?: (ability: Ability, accepted: boolean) => void,
): void {
  body.lastSeq = Math.max(body.lastSeq, input.seq);

  // Keep a dash locked to the direction of the initial press for all nine steps.
  if (body.dashUntil <= tick && (input.moveX || input.moveY)) {
    const length = Math.hypot(input.moveX, input.moveY);
    body.facingX = input.moveX / length;
    body.facingY = input.moveY / length;
  }
  for (const { id, kind } of input.actions) {
    if (id <= body.lastAction) continue;
    // Rejections also acknowledge the action. A retry cannot fire on cooldown expiry.
    body.lastAction = id;
    const ready = tick >= body[`${kind}Ready`];
    if (ready) {
      switch (kind) {
        case 'dash':
          body.dashUntil = tick + DASH_TICKS;
          body.dashReady = tick + DASH_COOLDOWN;
          break;
        case 'shield':
          body.shieldUntil = tick + SHIELD_TICKS;
          body.shieldReady = tick + SHIELD_COOLDOWN;
          break;
        case 'pulse':
          body.pulseReady = tick + PULSE_COOLDOWN;
          break;
      }
    }
    onAction?.(kind, ready);
  }
}

export function pulse(
  source: PlayerSnapshot,
  players: readonly PlayerSnapshot[],
  walls: readonly Rect[],
): void {
  for (const target of players) {
    if (target === source) continue;
    const dx = target.x - source.x;
    const dy = target.y - source.y;
    const distance = Math.hypot(dx, dy);
    if (distance > PULSE_RADIUS || walls.some((wall) => intersects(source, target, wall))) continue;
    // At exact overlap, use the caster's facing so the impulse stays well defined.
    target.pushX += (distance ? dx / distance : source.facingX) * PULSE_SPEED;
    target.pushY += (distance ? dy / distance : source.facingY) * PULSE_SPEED;
  }
}

export function move(
  body: PlayerSnapshot,
  input: PlayerInput,
  tick: number,
  bounds: Rect,
  walls: readonly Rect[],
): void {
  const dashing = tick < body.dashUntil;
  const heading = dashing
    ? { x: body.facingX, y: body.facingY }
    : clampMagnitude(input.moveX, input.moveY);
  const speed = dashing ? DASH_SPEED : BASE_SPEED;
  // Combine simultaneous pulses before capping their total impulse.
  const force = Math.hypot(body.pushX, body.pushY);
  if (force > PULSE_SPEED) {
    body.pushX *= PULSE_SPEED / force;
    body.pushY *= PULSE_SPEED / force;
  }
  const dx = (heading.x * speed + body.pushX) / TICK_RATE;
  const dy = (heading.y * speed + body.pushY) / TICK_RATE;
  body.pushX = Math.abs(body.pushX) < 1 ? 0 : body.pushX * PULSE_DECAY;
  body.pushY = Math.abs(body.pushY) < 1 ? 0 : body.pushY * PULSE_DECAY;

  // Substeps also handle a dash and an incoming impulse in the same tick.
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / (PLAYER_RADIUS / 2)));
  for (let i = 0; i < steps; i++) {
    body.x += dx / steps;
    body.y += dy / steps;
    constrain(body, bounds, walls);
  }
}

/** Predict tick -> tick + 1. Never trigger sounds, effects or other pilots during replay. */
export function stepBody(
  body: PlayerSnapshot,
  input: PlayerInput,
  tick: number,
  bounds: Rect,
  walls = obstaclesAt(tick + 1, bounds),
): void {
  applyActions(body, input, tick);
  move(body, input, tick, bounds, walls);
}
