import { describe, expect, it } from 'vitest';
import {
  BREAK_TICKS,
  COUNTDOWN_TICKS,
  PLAYER_RADIUS,
  TICK_RATE,
  activePlayers,
  addPlayer,
  createRoomState,
  defaultSimOptions,
  inputMessageSchema,
  obstaclesAt,
  resolveCircleRect,
  startMatch,
  stepRoom,
} from '@overload/shared';
import type { SimEvent } from '@overload/shared';
import { driveBots } from '../src/bots';

function play(seats: number, seed: number) {
  const state = createRoomState();
  const options = defaultSimOptions();
  for (let i = 0; i < seats; i++) addPlayer(state, 'p' + i, 'Pilot ' + i, options, i % 3, true);
  const events: SimEvent[] = startMatch(state, 'replay', seed, options);
  const matchTicks = COUNTDOWN_TICKS + (seats - 1) * state.fuseTicks + (seats - 2) * BREAK_TICKS;
  const invalidTicks: number[] = [];
  const invalidCommands: number[] = [];
  const stalled: number[] = [];
  const lastMovement = new Map<string, { x: number; y: number; tick: number }>();
  while (state.phase !== 'podium' && state.tick < matchTicks) {
    driveBots(state, options);
    const moves = activePlayers(state);
    for (const player of moves) {
      if (player.input.seq <= player.lastSeq) continue;
      const parsed = inputMessageSchema.safeParse({
        v: 1,
        matchId: state.matchId,
        ...player.input,
      });
      if (!parsed.success || Math.hypot(player.input.moveX, player.input.moveY) > 1 + 1e-8)
        invalidCommands.push(state.tick);
    }
    events.push(...stepRoom(state, options));
    const players = activePlayers(state);
    if (state.phase !== 'playing') {
      lastMovement.clear();
      if (state.carrierId !== null) invalidTicks.push(state.tick);
      continue;
    }
    if (players.filter((player) => player.id === state.carrierId).length !== 1)
      invalidTicks.push(state.tick);
    const walls = obstaclesAt(state.tick, state.bounds);
    const { x, y, w, h } = state.bounds;
    for (const player of players) {
      if (
        !Number.isFinite(player.x + player.y) ||
        player.x < x + PLAYER_RADIUS ||
        player.y < y + PLAYER_RADIUS ||
        player.x > x + w - PLAYER_RADIUS ||
        player.y > y + h - PLAYER_RADIUS ||
        walls.some((wall) => resolveCircleRect(player.x, player.y, PLAYER_RADIUS - 1e-6, wall))
      )
        invalidTicks.push(state.tick);
      const last = lastMovement.get(player.id);
      if (!last || Math.hypot(player.x - last.x, player.y - last.y) > 20)
        lastMovement.set(player.id, { x: player.x, y: player.y, tick: state.tick });
      else if (state.tick - last.tick > 2 * TICK_RATE) stalled.push(state.tick);
    }
  }
  expect(invalidCommands).toEqual([]);
  expect(invalidTicks).toEqual([]);
  expect(stalled).toEqual([]);
  expect(state.phase).toBe('podium');
  expect(state.tick).toBe(matchTicks);
  if (seats >= 4) {
    expect(matchTicks / TICK_RATE).toBeGreaterThanOrEqual(60);
    expect(matchTicks / TICK_RATE).toBeLessThanOrEqual(90);
  }
  const winner = activePlayers(state);
  const ejections = events.filter((e) => e.type === 'elimination').map((e) => e.playerId);
  const transfers = events.filter((e) => e.type === 'transfer');
  expect(winner).toHaveLength(1);
  expect(ejections).toHaveLength(seats - 1);
  expect(new Set(events.map((e) => e.id)).size).toBe(events.length);
  expect(new Set(transfers.map((e) => e.tick)).size).toBe(transfers.length);
  expect(state.podium.map((p) => p.id)).toEqual([winner[0]?.id, ...ejections.reverse()]);
  expect(state.podium.map((p) => p.place)).toEqual(Array.from({ length: seats }, (_, i) => i + 1));
  expect(state.podium.reduce((passes, p) => passes + p.transfers, 0)).toBe(transfers.length);
  return { events, podium: state.podium };
}

describe('server-driven pilots', () => {
  it.each([2, 4, 6, 8])(
    'finishes standard %d-seat matches for multiple seeds with legal commands',
    (n) => {
      const observed = new Set<string>();
      for (const seed of [0, 11, 71, 2026, 2147483647]) {
        const { events } = play(n, seed);
        for (const { type } of events) observed.add(type);
      }
      expect([...observed]).toEqual(
        expect.arrayContaining(['dash', 'shield', 'pulse', 'transfer']),
      );
      expect(observed.has('rejected')).toBe(false);
    },
  );
  it('replays the same seed and spawn order exactly in a fresh room', () => {
    expect(play(6, 913)).toEqual(play(6, 913));
  });
});
