import {
  BASE_SPEED,
  PLAYER_RADIUS,
  PULSE_RADIUS,
  activePlayers,
  clamp,
  intersects,
  obstaclesAt,
  seededUnit,
} from '@overload/shared';
import type { Ability, Rect, RoomState, SimOptions, SimPlayer, Vec2 } from '@overload/shared';

const REACTION_TICKS = 10;
const headings = Array.from({ length: 20 }, (_, i) => {
  const angle = (Math.PI * 2 * i) / 20;
  return { x: Math.cos(angle), y: Math.sin(angle) };
});
const distance = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);

function towards(origin: Vec2, target: Vec2): Vec2 {
  const range = distance(origin, target) || 1;
  return { x: (target.x - origin.x) / range, y: (target.y - origin.y) / range };
}

function blocked(a: Vec2, b: Vec2, walls: readonly Rect[]): boolean {
  return walls.some((wall) => intersects(a, b, wall, PLAYER_RADIUS - 1));
}

function inside(point: Vec2, bounds: Rect): Vec2 {
  const inset = PLAYER_RADIUS + 4;
  return {
    x: clamp(point.x, bounds.x + inset, bounds.x + bounds.w - inset),
    y: clamp(point.y, bounds.y + inset, bounds.y + bounds.h - inset),
  };
}

/** Look one or two corners ahead so a directly obscured target cannot pin the pursuer to a wall. */
function route(bot: SimPlayer, goal: Vec2, walls: readonly Rect[]): Vec2 {
  if (!blocked(bot, goal, walls)) return goal;
  const margin = PLAYER_RADIUS + 8;
  let best = Infinity;
  let waypoint = goal;
  for (const wall of walls) {
    if (!intersects(bot, goal, wall, PLAYER_RADIUS - 1)) continue;
    const corners = [
      { x: wall.x - margin, y: wall.y - margin },
      { x: wall.x + wall.w + margin, y: wall.y - margin },
      { x: wall.x - margin, y: wall.y + wall.h + margin },
      { x: wall.x + wall.w + margin, y: wall.y + wall.h + margin },
    ];
    for (const first of corners) {
      if (distance(bot, first) < 6 || blocked(bot, first, walls)) continue;
      for (const last of corners) {
        if (blocked(first, last, walls)) continue;
        const cost =
          distance(bot, first) +
          distance(first, last) +
          distance(last, goal) +
          (blocked(last, goal, walls) ? 200 : 0);
        if (cost < best) {
          best = cost;
          waypoint = first;
        }
      }
    }
  }
  return waypoint;
}

function intercept(
  bot: SimPlayer,
  players: SimPlayer[],
  state: RoomState,
  walls: readonly Rect[],
): { direction: Vec2; rush: boolean } {
  let nearest = Infinity;
  let target: SimPlayer | undefined;
  for (const player of players) {
    if (player === bot) continue;
    const lock = state.locks.find(
      ({ a, b }) => (a === bot.id && b === player.id) || (a === player.id && b === bot.id),
    );
    if (lock && !lock.separated) continue;
    // Prefer a fresh target while the return window is closed. Avoid long
    // exchanges between two pilots when someone else is within reach.
    const cost =
      distance(bot, player) + (player.shieldUntil > state.tick ? 200 : 0) + (lock ? 240 : 0);
    if (cost < nearest) {
      nearest = cost;
      target = player;
    }
  }
  if (!target) {
    // Break contact before trying to return the core in a duel.
    const other = players.find((p) => p !== bot)!;
    return { direction: towards(other, bot), rush: false };
  }
  const lead = Math.min(0.32, (nearest / BASE_SPEED) * 0.25) * BASE_SPEED;
  const goal = inside(
    {
      x: target.x + target.input.moveX * lead,
      y: target.y + target.input.moveY * lead,
    },
    state.bounds,
  );
  const waypoint = route(bot, goal, walls);
  return {
    direction: towards(bot, waypoint),
    rush: goal === waypoint && nearest > 80 && nearest < 310,
  };
}

/** Score an arc of escape routes. Prefer free lanes and a little space between pilots. */
function evade(
  bot: SimPlayer,
  players: SimPlayer[],
  source: SimPlayer,
  walls: readonly Rect[],
  bounds: Rect,
  noise: number,
): Vec2 {
  let best = -Infinity;
  let direction = headings[0]!;
  const close = distance(source, bot) < 220;
  for (const heading of headings) {
    const end = { x: bot.x + heading.x * 126, y: bot.y + heading.y * 126 };
    const inBounds = inside(end, bounds);
    const blockedPath = blocked(bot, inBounds, walls);
    const continuity = heading.x * bot.input.moveX + heading.y * bot.input.moveY;
    const side = heading.x * bot.input.moveY - heading.y * bot.input.moveX;
    let score =
      Math.min(distance(inBounds, source), 400) -
      (blockedPath ? 205 : 0) -
      distance(end, inBounds) * 1.6 +
      continuity * (close ? 18 : 58) +
      side * noise * 40;
    for (const other of players) {
      if (other !== bot && other !== source)
        score -= Math.max(0, 110 - distance(other, inBounds)) * 0.55;
    }
    if (score > best) {
      best = score;
      direction = heading;
    }
  }
  return direction;
}

function steer(
  bot: SimPlayer,
  desired: Vec2,
  walls: readonly Rect[],
  bounds: Rect,
  noise: number,
): Vec2 {
  // Use a short-range feeler against the actual rounded collision boundary. A bot pressed
  // against a corner can sidestep even if every longer path starts inside expanded cover.
  const look = 52;
  let best = -Infinity;
  let result = desired;
  for (const heading of [desired, ...headings]) {
    const end = { x: bot.x + heading.x * look, y: bot.y + heading.y * look };
    const step = inside(end, bounds);
    let score = heading.x * desired.x + heading.y * desired.y - distance(step, end) / look;
    for (const wall of walls) {
      const dx = step.x - clamp(step.x, wall.x, wall.x + wall.w);
      const dy = step.y - clamp(step.y, wall.y, wall.y + wall.h);
      if (dx * dx + dy * dy < PLAYER_RADIUS ** 2) score -= 2;
    }
    score += (heading.x * desired.y - heading.y * desired.x) * noise * 0.08;
    if (score > best) {
      best = score;
      result = heading;
    }
  }
  return result;
}

/** Staggered 6 Hz decisions. Bots only write legal intent, and own no timers or sockets. */
export function driveBots(state: RoomState, options: SimOptions): void {
  if (state.phase !== 'playing' || !state.carrierId) return;
  const carrier = state.players[state.carrierId];
  if (!carrier) return;
  const players = activePlayers(state);
  const walls = options.obstacles ?? obstaclesAt(state.tick, state.bounds);
  for (const bot of players) {
    // colorIndex is the fixed spawn slot. Room history cannot change a rematch replay.
    const slot = bot.colorIndex;
    if (!bot.bot || (state.tick + slot * 3) % REACTION_TICKS) continue;
    const noise = seededUnit(state.seed ^ slot, state.tick);
    const roll = seededUnit(state.seed + slot + 1, state.tick);
    let action: Ability | undefined;
    let desired: Vec2;
    let speed = 1;
    if (bot === carrier) {
      const { direction, rush } = intercept(bot, players, state, walls);
      desired = direction;
      if (rush && bot.dashReady <= state.tick && roll < 0.28) action = 'dash';
    } else {
      desired = evade(bot, players, carrier, walls, state.bounds, noise * 2 - 1);
      const range = distance(carrier, bot);
      speed = range < 215 ? 0.68 + noise * 0.23 : 0.54 + noise * 0.22;
      if (range < 130 && bot.shieldReady <= state.tick && roll < 0.16) action = 'shield';
      else if (range < PULSE_RADIUS && bot.pulseReady <= state.tick && roll > 0.92)
        action = 'pulse';
      else if (range < 175 && bot.dashReady <= state.tick && roll < 0.09) action = 'dash';
    }
    const direction = steer(bot, desired, walls, state.bounds, noise * 2 - 1);
    bot.input = {
      seq: bot.lastSeq + 1,
      moveX: direction.x * speed,
      moveY: direction.y * speed,
      actions: action ? [{ kind: action, id: bot.lastAction + 1 }] : [],
    };
  }
}
