import { describe, expect, it } from 'vitest';
import {
  BASE_SPEED,
  BREAK_TICKS,
  COUNTDOWN_TICKS,
  DASH_COOLDOWN,
  DASH_SPEED,
  DASH_TICKS,
  FULL_ARENA,
  PASS_HOLD_TICKS,
  PLAYER_RADIUS,
  PULSE_COOLDOWN,
  PULSE_RADIUS,
  RETURN_LOCK_TICKS,
  SHIELD_COOLDOWN,
  SHIELD_TICKS,
  SPAWN_POINTS,
  TICK_RATE,
  TILE_SIZE,
  activePlayers,
  addPlayer,
  boundsForRound,
  clampMagnitude,
  createRoomState,
  createSnapshot,
  defaultSimOptions,
  disconnectPlayer,
  idleInput,
  movingObstacle,
  obstaclesAt,
  removePlayer,
  replaceBot,
  resolveCircleRect,
  startMatch,
  stepBody,
  stepRoom,
} from '../src/index';
import type { Ability, PlayerInput, RoomState, SimEvent, SimOptions } from '../src/index';

const noWalls = { ...defaultSimOptions(), obstacles: [], countdownTicks: 1 };

function run(state: RoomState, ticks: number, options: SimOptions = noWalls): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) events.push(...stepRoom(state, options));
  return events;
}

function playing(count = 2, options: SimOptions = noWalls) {
  const state = createRoomState();
  const seats = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  for (const id of seats.slice(0, count)) addPlayer(state, id, id, options);
  startMatch(state, 'match', 0, options);
  run(state, options.countdownTicks, options);
  return { state, a: state.players.a!, b: state.players.b!, c: state.players.c! };
}

function press(kind: Ability, id = 1): PlayerInput {
  return { ...idleInput(), seq: id, actions: [{ id, kind }] };
}

const right = { ...idleInput(), seq: 1, moveX: 1 };
const dash = { ...press('dash'), moveX: 1 };

describe('clampMagnitude', () => {
  it('leaves unit and sub-unit vectors untouched', () => {
    expect(clampMagnitude(0.5, 0)).toEqual({ x: 0.5, y: 0 });
    expect(clampMagnitude(0, -1)).toEqual({ x: 0, y: -1 });
  });

  it('normalizes oversized vectors so diagonals are not faster', () => {
    const clamped = clampMagnitude(1, 1);
    expect(Math.hypot(clamped.x, clamped.y)).toBeCloseTo(1, 10);
  });
});

describe('shared movement', () => {
  it.each([
    [1, 0],
    [1, 1],
    [-1, 1],
  ])('moves at BASE_SPEED with input [%d,%d]', (moveX, moveY) => {
    const { a } = playing();
    const { x, y } = a;
    for (let i = 0; i < TICK_RATE; i++) stepBody(a, { ...right, moveX, moveY }, i, FULL_ARENA, []);
    expect(Math.hypot(a.x - x, a.y - y)).toBeCloseTo(BASE_SPEED, 6);
  });

  it('keeps a dash on its initial heading and falls back to the last heading at rest', () => {
    const { a } = playing();
    stepBody(a, right, 0, FULL_ARENA, []);
    const { x, y } = a;
    stepBody(a, press('dash'), 1, FULL_ARENA, []);
    for (let i = 2; i <= DASH_TICKS; i++)
      stepBody(a, { ...right, moveX: 0, moveY: 1 }, i, FULL_ARENA, []);
    expect(a.x).toBeCloseTo(x + (DASH_SPEED * DASH_TICKS) / TICK_RATE);
    expect(a.y).toBe(y);
    stepBody(a, right, DASH_TICKS + 1, FULL_ARENA, []);
    expect(a.x).toBeCloseTo(x + (DASH_SPEED * DASH_TICKS + BASE_SPEED) / TICK_RATE);
  });

  it('clamps at a safe distance from the arena edge, even during a dash', () => {
    const { a } = playing();
    a.x = FULL_ARENA.w - PLAYER_RADIUS - 1;
    for (let i = 0; i < 300; i++) stepBody(a, dash, i, FULL_ARENA, []);
    expect(a.x).toBe(FULL_ARENA.w - PLAYER_RADIUS);
  });

  it('predicts the exact same ticks through the moving rail and dash with no external forces', () => {
    const options = defaultSimOptions();
    const { a, state } = playing(2, options);
    a.x = 660;
    a.y = 220;
    const snapshot = createSnapshot(state, {
      hostId: 'a',
      public: false,
      tickRate: null,
      events: [],
    });
    const predicted = snapshot.players[0]!;
    expect(predicted).not.toHaveProperty('input');
    expect(predicted).not.toHaveProperty('joinOrder');
    for (let i = 0; i < 420; i++) {
      a.input = {
        ...right,
        seq: i + 1,
        moveX: i < 190 ? -1 : 1,
        actions: i % 200 === 0 ? [{ id: i + 1, kind: 'dash' }] : [],
      };
      stepBody(predicted, a.input, state.tick, state.bounds);
      stepRoom(state, options);
      expect(a).toMatchObject(predicted);
    }
    expect(snapshot.players[1]?.x).toBe(SPAWN_POINTS[1]?.x);
    expect(snapshot.tick).toBe(COUNTDOWN_TICKS);
  });
});

describe('resolveCircleRect', () => {
  const rect = { x: 100, y: 100, w: 200, h: 100 };

  it('returns null when there is no overlap', () => {
    expect(resolveCircleRect(50, 50, 10, rect)).toBeNull();
  });

  it('pushes a circle out of a rect edge', () => {
    const resolved = resolveCircleRect(95, 150, 10, rect);
    expect(resolved).not.toBeNull();
    expect(resolved!.x).toBeCloseTo(90, 5);
    expect(resolved!.y).toBe(150);
  });

  it('pushes a fully-contained circle out through the nearest face', () => {
    const resolved = resolveCircleRect(110, 150, 10, rect);
    expect(resolved).toEqual({ x: 90, y: 150 });
  });

  it.each([right, dash])('blocks walking and dashing through a thin wall', (input) => {
    const { a } = playing();
    a.x = 60;
    a.y = 150;
    for (let i = 0; i < 600; i++) stepBody(a, input, i, FULL_ARENA, [{ ...rect, w: 1 }]);
    expect(a.x).toBeCloseTo(rect.x - PLAYER_RADIUS, 6);
  });
});

describe('arena geometry', () => {
  it('keeps all eight initial spawns safe including at both rail extremes', () => {
    for (const tick of [0, 90, 270]) {
      const walls = obstaclesAt(tick, FULL_ARENA);
      for (const p of SPAWN_POINTS) {
        expect(walls.some((w) => resolveCircleRect(p.x, p.y, PLAYER_RADIUS, w))).toBe(false);
        for (const q of SPAWN_POINTS)
          if (p !== q) expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(2 * PLAYER_RADIUS);
      }
    }
  });

  it('the moving rail pushes an idle player, never trapping it in cover', () => {
    const { a } = playing();
    const rail = movingObstacle(0, FULL_ARENA)!;
    a.x = rail.x + rail.w + PLAYER_RADIUS;
    a.y = rail.y + rail.h / 2;
    for (let tick = 0; tick < 90; tick++) stepBody(a, idleInput(), tick, FULL_ARENA);
    expect(a.x).toBeCloseTo(rail.x + rail.w + PLAYER_RADIUS + 80);
  });

  it('preserves connected lanes around each piece at every stage, even at rail extremes', () => {
    for (let round = 1; round <= 7; round++) {
      const bounds = boundsForRound(round);
      for (const tick of [0, 90, 270]) {
        const walls = obstaclesAt(tick, bounds);
        for (const wall of walls) {
          const gap = Math.min(
            wall.x - bounds.x,
            wall.y - bounds.y,
            bounds.x + bounds.w - wall.x - wall.w,
            bounds.y + bounds.h - wall.y - wall.h,
          );
          expect(gap).toBeGreaterThan(2 * PLAYER_RADIUS);
          for (const other of walls)
            if (other !== wall) {
              const dx = Math.max(0, wall.x - other.x - other.w, other.x - wall.x - wall.w);
              const dy = Math.max(0, wall.y - other.y - other.h, other.y - wall.y - wall.h);
              expect(Math.hypot(dx, dy)).toBeGreaterThan(2 * PLAYER_RADIUS);
            }
        }
      }
    }
    expect(boundsForRound(8)).toEqual(boundsForRound(7));
    expect(boundsForRound(7)).toEqual({ x: 240, y: 240, w: 720, h: 320 });
  });

  it('announces and then safely applies each shrink after the break', () => {
    const options = { ...defaultSimOptions(), fuseTicks: 1, countdownTicks: 1 };
    const { state, b } = playing(3, options);
    b.x = PLAYER_RADIUS;
    b.y = PLAYER_RADIUS;
    const upcoming = state.nextBounds;
    stepRoom(state, options);
    expect(state.phase).toBe('break');
    expect(state.carrierId).toBeNull();
    run(state, BREAK_TICKS - 1, options);
    expect(state.bounds).toEqual(FULL_ARENA);
    expect(state.phase).toBe('break');
    stepRoom(state, options);
    expect(state.phase).toBe('playing');
    expect(state.roundNumber).toBe(2);
    expect(state.bounds).toEqual(upcoming);
    expect(state.nextBounds).toEqual(state.bounds);
    expect(b).toMatchObject({ x: TILE_SIZE + PLAYER_RADIUS, y: TILE_SIZE + PLAYER_RADIUS });
  });
});

describe('transfer and action order', () => {
  it('requires two connected players and an explicit start, with three seconds of countdown', () => {
    const options = defaultSimOptions();
    const state = createRoomState();
    addPlayer(state, 'a', 'Ada', options);
    expect(startMatch(state, 'm', 0, options)).toEqual([]);
    addPlayer(state, 'b', 'Bo', options);
    expect(stepRoom(state, options)).toEqual([]);
    expect(state.phase).toBe('waiting');
    expect(startMatch(state, 'm', 0, options)).toMatchObject([{ phase: 'countdown' }]);
    expect(state.deadline).toBe(3 * TICK_RATE);
    run(state, COUNTDOWN_TICKS - 1, options);
    expect(state.phase).toBe('countdown');
    expect(state.carrierId).toBeNull();
    stepRoom(state, options);
    expect(state.phase).toBe('playing');
    expect(state.carrierId).toBe('a');
  });

  it('transfers on contact, at most once per tick, with unchanged deadline', () => {
    const { state, a, b, c } = playing(3);
    b.x = a.x + 2 * PLAYER_RADIUS;
    c.x = b.x + PLAYER_RADIUS;
    c.y = a.y;
    const deadline = state.deadline;
    const events = stepRoom(state, noWalls);
    expect(events).toMatchObject([{ type: 'transfer', playerId: 'a', targetId: 'b' }]);
    expect(state.carrierId).toBe('b');
    expect(state.deadline).toBe(deadline);
    expect(a.transfers).toBe(1);
  });

  it('holds the core for 150 ms in a crowd, even when a third pilot is touching', () => {
    const { state, a, b, c } = playing(3);
    b.x = a.x + 50;
    c.x = b.x + 50;
    c.y = b.y;
    const firstTick = state.tick;
    stepRoom(state, noWalls);
    expect(state.passReady).toBe(firstTick + 9);
    expect(run(state, PASS_HOLD_TICKS - 1)).toEqual([]);
    expect(state.carrierId).toBe('b');
    stepRoom(state, noWalls);
    expect(state.carrierId).toBe('c');
  });

  it.each([
    [45, 22, 'c'],
    [28, 28, 'b'],
  ] as const)(
    'prefers the nearest of contacts at %d and %d, then join order',
    (first, second, expected) => {
      const { state, a, b, c } = playing(3);
      b.x = a.x + first;
      c.x = a.x - second;
      c.y = a.y;
      stepRoom(state, noWalls);
      expect(state.carrierId).toBe(expected);
    },
  );

  it('requires separation even after the lock expires', () => {
    const { state, a, b } = playing();
    b.x = a.x + 45;
    stepRoom(state, noWalls);
    expect(run(state, RETURN_LOCK_TICKS + 30)).toEqual([]);
    b.x += 100;
    stepRoom(state, noWalls);
    b.x -= 100;
    stepRoom(state, noWalls);
    expect(state.carrierId).toBe('a');
  });

  it('a quick separation is insufficient until the 39th tick', () => {
    const { state, a, b } = playing();
    b.x = a.x + 45;
    stepRoom(state, noWalls);
    b.x += 100;
    stepRoom(state, noWalls);
    b.x -= 100;
    expect(run(state, RETURN_LOCK_TICKS - 2)).toEqual([]);
    stepRoom(state, noWalls);
    expect(state.carrierId).toBe('a');
  });

  it('counts a grazing dash even when both endpoints are outside the hit radius', () => {
    const { state, a, b } = playing();
    b.x = a.x + 8;
    b.y = a.y + 2 * PLAYER_RADIUS - 0.1;
    a.input = dash;
    const events = stepRoom(state, noWalls);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(2 * PLAYER_RADIUS);
    expect(events.map((e) => e.type)).toEqual(['dash', 'transfer']);
    expect(state.carrierId).toBe('b');
  });

  it('shields for exactly one second before contact resolution, even on the first tick', () => {
    const { state, a, b } = playing();
    b.x = a.x + 30;
    b.input = press('shield');
    expect(run(state, SHIELD_TICKS).map((e) => e.type)).toEqual(['shield']);
    expect(state.carrierId).toBe('a');
    stepRoom(state, noWalls);
    expect(state.carrierId).toBe('b');
  });

  it('using a shield while carrying never removes the core', () => {
    const { state, a } = playing();
    a.input = press('shield');
    stepRoom(state, noWalls);
    expect(a.shieldUntil).toBeGreaterThan(state.tick);
    expect(state.carrierId).toBe('a');
  });

  it.each([
    ['dash', DASH_COOLDOWN],
    ['pulse', PULSE_COOLDOWN],
    ['shield', SHIELD_COOLDOWN],
  ] as const)(
    'deduplicates %s and remembers a rejected press across cooldown expiry',
    (ability, duration) => {
      const { state, a } = playing();
      a.input = press(ability);
      expect(run(state, duration - 1).map((e) => e.type)).toEqual([ability]);
      a.input = press(ability, 2);
      expect(stepRoom(state, noWalls)).toMatchObject([{ type: 'rejected', ability }]);
      expect(a.lastAction).toBe(2);
      expect(stepRoom(state, noWalls)).toEqual([]);
      a.input = press(ability, 3);
      expect(stepRoom(state, noWalls)).toMatchObject([{ type: ability }]);
    },
  );

  it('pulse affects only visible targets in range, even through a shield, and stops at walls', () => {
    const options = { ...noWalls, obstacles: [{ x: 300, y: 300, w: 3, h: 200 }] };
    const { state, a, b, c } = playing(4, options);
    a.x = 230;
    b.x = 268;
    b.input = press('shield');
    Object.assign(c, { x: a.x + 120, y: a.y });
    const d = state.players.d!;
    Object.assign(d, { x: a.x, y: a.y + PULSE_RADIUS + 1 });
    a.input = press('pulse');
    run(state, 15, options);
    expect(b.x).toBe(300 - PLAYER_RADIUS);
    expect(c.x).toBe(a.x + 120);
    expect(d.y).toBe(a.y + PULSE_RADIUS + 1);
    expect(state.carrierId).toBe('a');
  });

  it('pulse displacement can prevent a pass before contact is resolved', () => {
    const { state, a, b } = playing();
    b.x = a.x + 50;
    b.input = press('pulse');
    stepRoom(state, noWalls);
    expect(b.x - a.x).toBeGreaterThan(PLAYER_RADIUS * 2);
    expect(state.carrierId).toBe('a');
  });

  it('moves, passes, then ejects the new holder on the exact expiry tick', () => {
    const { state, a, b } = playing();
    run(state, state.fuseTicks - 1);
    b.x = a.x + 65;
    a.input = dash;
    const events = stepRoom(state, noWalls);
    expect(events.map((e) => e.type)).toEqual(['dash', 'transfer', 'elimination', 'phase']);
    expect(events.at(-1)?.phase).toBe('podium');
    expect(new Set(events.map((e) => e.id)).size).toBe(events.length);
    expect(state.podium).toMatchObject([
      { id: 'a', place: 1, transfers: 1, survivalTicks: state.fuseTicks },
      { id: 'b', place: 2, transfers: 0, survivalTicks: state.fuseTicks },
    ]);
    expect(activePlayers(state)).toEqual([a]);
  });
});

describe('roster and room lifecycle', () => {
  it('replays a seed and timed moves identically on the same room after a rematch', () => {
    const options = { ...noWalls, fuseTicks: 50, breakTicks: 3 };
    const state = createRoomState();
    const a = addPlayer(state, 'a', 'Ada', options);
    const b = addPlayer(state, 'b', 'Bo', options);
    addPlayer(state, 'c', 'Cy', options);
    const replay = (match: string) => {
      const events = startMatch(state, match, 12345, options);
      for (let i = 0; i < 110; i++) {
        a.input = i === 4 ? dash : right;
        b.input = i === 24 ? press('shield') : { ...right, moveX: -1 };
        events.push(...stepRoom(state, options));
      }
      return { events, podium: state.podium };
    };
    expect(replay('first')).toEqual(replay('second'));
    expect(state.phase).toBe('podium');
  });

  it('clears an aborted countdown and restores waiting pilots without a prize', () => {
    const state = createRoomState();
    addPlayer(state, 'a', 'Ada', noWalls);
    addPlayer(state, 'b', 'Bo', noWalls);
    startMatch(state, 'aborted', 1, noWalls);
    const late = addPlayer(state, 'c', 'Cy', noWalls);
    expect(late.spectator).toBe(true);
    removePlayer(state, 'a');
    stepRoom(state, noWalls);
    expect(state).toMatchObject({
      phase: 'waiting',
      matchId: '',
      roundNumber: 0,
      podium: [],
      fuseTicks: 0,
    });
    expect(late.spectator).toBe(false);
    expect(activePlayers(state)).toHaveLength(2);
  });

  it('prevents an emergency reassignment from bouncing back to a disconnected pilot', () => {
    const { state, a, b } = playing(3);
    b.x = a.x + 50;
    disconnectPlayer(state, a.id);
    expect(state.carrierId).toBe(b.id);
    expect(run(state, RETURN_LOCK_TICKS + 1)).toEqual([]);
    expect(state.carrierId).toBe(b.id);
  });

  it('keeps spectators out until a rematch resets all mechanics', () => {
    const { state, a } = playing();
    const visitor = addPlayer(state, 'c', 'Cy', noWalls);
    Object.assign(visitor, { x: a.x, y: a.y, input: dash });
    a.input = press('shield');
    expect(run(state, state.fuseTicks).map((e) => e.type)).toEqual([
      'shield',
      'elimination',
      'phase',
    ]);
    expect(state.phase).toBe('podium');
    expect(visitor).toMatchObject({ spectator: true, alive: false, lastAction: 0 });
    expect(state.podium.map((p) => p.id)).toEqual(['b', 'a']);
    run(state, 20);
    expect(state.phase).toBe('podium');
    startMatch(state, 'm2', 0, noWalls);
    expect(state).toMatchObject({
      matchId: 'm2',
      phase: 'countdown',
      tick: 0,
      carrierId: null,
      podium: [],
      roundNumber: 1,
      locks: [],
    });
    expect(visitor).toMatchObject({ spectator: false, alive: true });
    expect(a).toMatchObject({
      ...SPAWN_POINTS[0],
      shieldUntil: 0,
      shieldReady: 0,
      lastSeq: 0,
      lastAction: 0,
      alive: true,
      input: idleInput(),
      transfers: 0,
    });
  });

  it('preserves bot position on countdown replacement and refuses mid-game replacements', () => {
    const state = createRoomState();
    addPlayer(state, 'a', 'Ada', noWalls);
    const bot = addPlayer(state, 'b', 'Bo', noWalls, 1, true);
    addPlayer(state, 'c', 'Cy', noWalls, 2, true);
    startMatch(state, 'm', 0, noWalls);
    const replacement = replaceBot(state, bot.id, 'd', 'Dee', 2);
    expect(replacement).toMatchObject({
      bot: false,
      x: bot.x,
      y: bot.y,
      colorIndex: bot.colorIndex,
      skin: 2,
    });
    expect(state.players.b).toBeUndefined();
    stepRoom(state, noWalls);
    expect(replaceBot(state, 'c', 'e', 'E', 0)).toBeNull();
    expect(activePlayers(state)).toHaveLength(3);
  });

  it('caps competitors at eight and favors humans over bots on rematch', () => {
    const state = createRoomState();
    const bot = addPlayer(state, 'bot', 'Bot', noWalls, 0, true);
    for (let i = 0; i < 9; i++) addPlayer(state, 'p' + i, 'P', noWalls);
    startMatch(state, 'm', 0, noWalls);
    expect(activePlayers(state)).toHaveLength(8);
    expect(bot.spectator).toBe(true);
    expect(state.players.p8?.spectator).toBe(true);
  });

  it('transfers to the nearest connected pilot deterministically on interruption and keeps the fuse', () => {
    const { state, a, b, c } = playing(3);
    c.x = a.x + 120;
    c.y = a.y;
    const deadline = state.deadline;
    expect(disconnectPlayer(state, 'a')).toMatchObject([{ type: 'transfer', targetId: 'c' }]);
    expect(state.carrierId).toBe('c');
    expect(state.deadline).toBe(deadline);
    expect(a.transfers).toBe(0);
    a.connected = true;
    removePlayer(state, 'c');
    expect(state.carrierId).toBe('a');
    removePlayer(state, 'a');
    stepRoom(state, noWalls);
    expect(state.podium).toMatchObject([
      { id: b.id, place: 1 },
      { id: a.id, place: 2, abandoned: true },
      { id: c.id, place: 3, abandoned: true },
    ]);
    removePlayer(state, 'b');
    expect(run(state, 10)).toEqual([]);
    expect(state.podium).toHaveLength(3);
  });

  it('does not declare a winner if every contestant leaves in the same step', () => {
    const { state } = playing();
    removePlayer(state, 'a');
    removePlayer(state, 'b');
    stepRoom(state, noWalls);
    expect(state.phase).toBe('waiting');
    expect(state.podium).toEqual([]);
    expect(state.carrierId).toBeNull();
  });

  it('can restore the entire room between the last two ticks without losing the core', () => {
    const { state, a, b } = playing();
    run(state, state.fuseTicks - 1);
    disconnectPlayer(state, 'a');
    disconnectPlayer(state, 'b');
    a.connected = b.connected = true;
    stepRoom(state, noWalls);
    expect(state.podium).toHaveLength(2);
    expect(state.phase).toBe('podium');
  });
});
