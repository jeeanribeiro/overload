/**
 * Reproducible balance runs, independent of transport, rendering and wall time.
 * pnpm --filter @overload/server exec tsx test/balance.ts
 */
import {
  TICK_RATE,
  activePlayers,
  addPlayer,
  createRoomState,
  defaultSimOptions,
  startMatch,
  stepRoom,
} from '@overload/shared';
import type { RoomState, SimPlayer } from '@overload/shared';
import { driveBots } from '../src/bots';

type Profile = 'bots' | 'idle' | 'movement' | 'abilities';

/** A simple eight-direction player with a 200 ms reaction time and no obstacle avoidance. */
function steer(state: RoomState, pilot: SimPlayer, profile: Profile): void {
  if (
    profile === 'bots' ||
    profile === 'idle' ||
    !pilot.alive ||
    !state.carrierId ||
    state.tick % 12
  )
    return;
  const carrier = state.players[state.carrierId]!;
  const chasing = carrier === pilot;
  const distance = (other: SimPlayer) => Math.hypot(other.x - pilot.x, other.y - pilot.y);
  const target = chasing
    ? activePlayers(state)
        .filter((p) => p !== pilot)
        .sort((a, b) => distance(a) - distance(b))[0]!
    : carrier;
  const angle = Math.atan2(target.y - pilot.y, target.x - pilot.x);
  const snapped = (Math.round((angle * 4) / Math.PI) * Math.PI) / 4 + (chasing ? 0 : Math.PI);
  pilot.input = {
    seq: pilot.lastSeq + 1,
    moveX: Math.cos(snapped),
    moveY: Math.sin(snapped),
    actions: [],
  };
  if (profile !== 'abilities') return;
  const id = pilot.lastAction + 1;
  if (chasing && distance(target) < 220 && pilot.dashReady <= state.tick) {
    pilot.input.actions.push({ id, kind: 'dash' });
  } else if (!chasing && distance(target) < 160) {
    if (pilot.shieldReady <= state.tick) pilot.input.actions.push({ id, kind: 'shield' });
    else if (pilot.pulseReady <= state.tick) pilot.input.actions.push({ id, kind: 'pulse' });
  }
}

function measure(seats: number, profile: Profile, seeds: number) {
  const options = defaultSimOptions();
  let passes = 0;
  let total = 0;
  let opening = 0;
  let wins = 0;
  let survival = 0;
  let noPass = 0;
  for (let seed = 0; seed < seeds; seed++) {
    const state = createRoomState();
    for (let i = 0; i < seats; i++)
      addPlayer(state, String(i), 'Pilot ' + i, options, i % 3, profile === 'bots' || i !== 0);
    startMatch(state, 'balance', seed, options);
    const pilot = state.players['0']!;
    let first = 0;
    while (state.phase !== 'podium') {
      if (state.tick > 90 * TICK_RATE) throw Error('Match failed to settle at seed ' + seed);
      driveBots(state, options);
      steer(state, pilot, profile);
      for (const event of stepRoom(state, options)) {
        if (event.type !== 'transfer') continue;
        passes++;
        if (!first) first = state.tick;
      }
    }
    const result = state.podium.find((entry) => entry.id === pilot.id)!;
    if (result.place === 1) wins++;
    if (!first) noPass++;
    survival += result.survivalTicks;
    total += state.tick;
    opening += first;
  }
  const seconds = (ticks: number, count = seeds) => Number((ticks / count / TICK_RATE).toFixed(2));
  return {
    profile,
    seats,
    seeds,
    durationSec: seconds(total),
    firstPassSec: seeds === noPass ? null : seconds(opening, seeds - noPass),
    meanPasses: Number((passes / seeds).toFixed(2)),
    noPass,
    pilotWins: profile === 'bots' ? null : wins,
    pilotSurvivalSec: profile === 'bots' ? null : seconds(survival),
  };
}

console.table([
  ...[2, 4, 6, 8].map((n) => measure(n, 'bots', 32)),
  measure(6, 'idle', 32),
  measure(6, 'movement', 128),
  measure(6, 'abilities', 128),
]);
