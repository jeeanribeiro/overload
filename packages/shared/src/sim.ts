import {
  BREAK_TICKS,
  COUNTDOWN_TICKS,
  FULL_ARENA,
  MAX_PLAYERS_PER_ROOM,
  PASS_HOLD_TICKS,
  PLAYER_COLORS,
  PLAYER_RADIUS,
  RETURN_LOCK_TICKS,
  SPAWN_POINTS,
  TICK_RATE,
} from './constants';
import { boundsForRound, clamp, constrain, obstaclesAt } from './arena';
import { applyActions, move, pulse } from './movement';
import type {
  Phase,
  PlayerInput,
  PodiumEntry,
  RoomState,
  SimEvent,
  SimOptions,
  SimPlayer,
  Snapshot,
  Vec2,
} from './types';

export function defaultSimOptions(): SimOptions {
  return {
    countdownTicks: COUNTDOWN_TICKS,
    fuseTicks: 0,
    breakTicks: BREAK_TICKS,
    spawnPoints: SPAWN_POINTS,
  };
}

export function createRoomState(): RoomState {
  return {
    matchId: '',
    phase: 'waiting',
    players: {},
    tick: 0,
    startTick: 0,
    deadline: 0,
    seed: 0,
    roundNumber: 0,
    carrierId: null,
    passReady: 0,
    fuseTicks: 0,
    bounds: FULL_ARENA,
    nextBounds: FULL_ARENA,
    podium: [],
    nextJoinOrder: 0,
    nextEventId: 0,
    locks: [],
  };
}

export function idleInput(): PlayerInput {
  return { seq: 0, moveX: 0, moveY: 0, actions: [] };
}

/** Stable even for numeric IDs, which JS object keys would otherwise re-order. */
function roster(state: RoomState): SimPlayer[] {
  return Object.values(state.players).sort((a, b) => a.joinOrder - b.joinOrder);
}

export function activePlayers(state: RoomState): SimPlayer[] {
  return roster(state).filter((player) => player.alive && !player.spectator);
}

function initialBody(index: number, options: SimOptions) {
  const spawn = options.spawnPoints[index % options.spawnPoints.length] ?? { x: 100, y: 100 };
  return {
    x: spawn.x,
    y: spawn.y,
    facingX: 0,
    facingY: 1,
    pushX: 0,
    pushY: 0,
    dashUntil: 0,
    shieldUntil: 0,
    dashReady: 0,
    shieldReady: 0,
    pulseReady: 0,
    transfers: 0,
    lastSeq: 0,
    lastAction: 0,
    input: idleInput(),
    colorIndex: index % PLAYER_COLORS.length,
  };
}

/** A full seat is assigned only when the host starts or a public bot is replaced. */
export function addPlayer(
  state: RoomState,
  id: string,
  nickname: string,
  options: SimOptions,
  skin = 0,
  bot = false,
): SimPlayer {
  const joinOrder = state.nextJoinOrder++;
  const spectator = state.phase !== 'waiting';
  const player: SimPlayer = {
    id,
    nickname,
    skin,
    bot,
    joinOrder,
    spectator,
    alive: !spectator,
    connected: true,
    ...initialBody(joinOrder, options),
  };
  state.players[id] = player;
  return player;
}

export function replaceBot(
  state: RoomState,
  botId: string,
  id: string,
  nickname: string,
  skin: number,
): SimPlayer | null {
  const bot = state.players[botId];
  if (state.phase !== 'countdown' || !bot?.bot || !bot.alive || state.players[id]) return null;
  const pilot = { ...bot, id, nickname, skin, bot: false };
  delete state.players[botId];
  state.players[id] = pilot;
  return pilot;
}

function event(state: RoomState, type: SimEvent['type'], player?: SimPlayer): SimEvent {
  return {
    id: ++state.nextEventId,
    tick: state.tick,
    type,
    playerId: player?.id ?? '',
    x: player?.x ?? 0,
    y: player?.y ?? 0,
  };
}

function transition(state: RoomState, phase: Phase, ticks: number): SimEvent {
  state.phase = phase;
  state.deadline = state.tick + ticks;
  return { ...event(state, 'phase'), phase };
}

function resetPilots(state: RoomState, options: SimOptions): void {
  // Prefer humans on a rematch even if they arrived as spectators after the bots.
  const entrants = roster(state).sort((a, b) => Number(a.bot) - Number(b.bot));
  let slot = 0;
  for (const player of entrants) {
    player.alive = player.connected && slot < MAX_PLAYERS_PER_ROOM;
    player.spectator = !player.alive;
    Object.assign(player, initialBody(player.alive ? slot++ : 0, options));
  }
}

export function startMatch(
  state: RoomState,
  matchId: string,
  seed: number,
  options: SimOptions,
): SimEvent[] {
  const count = Math.min(
    Object.values(state.players).filter((p) => p.connected).length,
    MAX_PLAYERS_PER_ROOM,
  );
  if (count < 2 || (state.phase !== 'waiting' && state.phase !== 'podium')) return [];

  state.matchId = matchId;
  state.nextEventId = 0;
  state.seed = seed;
  state.tick = 0;
  state.startTick = options.countdownTicks;
  state.podium = [];
  state.locks = [];
  state.carrierId = null;
  state.passReady = 0;
  state.roundNumber = 1;
  state.bounds = FULL_ARENA;
  state.nextBounds = count > 2 ? boundsForRound(2) : FULL_ARENA;
  state.fuseTicks = options.fuseTicks || Math.round(clamp(66 / (count - 1), 9, 22) * TICK_RATE);
  resetPilots(state, options);
  return [transition(state, 'countdown', options.countdownTicks)];
}

/** Small integer mixer. No mutable global RNG shared by independent rooms or bots. */
export function seededUnit(seed: number, index: number): number {
  let h = (seed + Math.imul(index, 0x9e3779b9)) | 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function beginRound(state: RoomState, players: SimPlayer[], options: SimOptions): SimEvent {
  const connected = players.filter((player) => player.connected);
  const index = Math.floor(seededUnit(state.seed, state.roundNumber - 1) * connected.length);
  state.carrierId = connected[index]!.id;
  state.passReady = state.tick;
  state.bounds = boundsForRound(state.roundNumber);
  state.nextBounds = players.length > 2 ? boundsForRound(state.roundNumber + 1) : state.bounds;
  state.locks = [];
  const walls = options.obstacles ?? obstaclesAt(state.tick, state.bounds);
  for (const player of players) {
    constrain(player, state.bounds, walls);
    player.input = idleInput();
    player.pushX = player.pushY = 0;
  }
  return transition(state, 'playing', state.fuseTicks);
}

function result(
  state: RoomState,
  player: SimPlayer,
  place: number,
  abandoned: boolean,
): PodiumEntry {
  const { id, nickname, skin, colorIndex, bot, transfers } = player;
  return {
    id,
    nickname,
    skin,
    colorIndex,
    bot,
    transfers,
    place,
    abandoned,
    survivalTicks: Math.max(0, state.tick - state.startTick),
  };
}

function eliminate(state: RoomState, player: SimPlayer, abandoned: boolean): SimEvent {
  state.podium.unshift(result(state, player, activePlayers(state).length, abandoned));
  player.alive = false;
  if (state.carrierId === player.id) state.carrierId = null;
  return event(state, 'elimination', player);
}

function distanceSq(a: Vec2, b: Vec2): number {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
}

const reachSq = (2 * PLAYER_RADIUS) ** 2;

function lockPair(state: RoomState, source: SimPlayer, target: SimPlayer): void {
  state.passReady = state.tick + PASS_HOLD_TICKS;
  state.locks = state.locks.filter(
    ({ a, b }) => !((a === source.id && b === target.id) || (a === target.id && b === source.id)),
  );
  state.locks.push({
    a: source.id,
    b: target.id,
    until: state.tick + RETURN_LOCK_TICKS,
    separated: distanceSq(source, target) > reachSq,
  });
}

/** A connection interruption releases the core without resetting the fuse or scoring a pass. */
export function disconnectPlayer(state: RoomState, id: string): SimEvent[] {
  const player = state.players[id];
  if (!player || !player.connected) return [];
  player.connected = false;
  player.input = idleInput();
  if (state.carrierId !== id) return [];
  const connected = activePlayers(state).filter((other) => other.connected);
  const candidates = connected.filter((other) => other.shieldUntil <= state.tick);
  const replacement = (candidates.length ? candidates : connected).sort(
    (a, b) => distanceSq(a, player) - distanceSq(b, player),
  )[0];
  state.carrierId = replacement?.id ?? null;
  if (replacement) lockPair(state, player, replacement);
  return replacement ? [{ ...event(state, 'transfer', player), targetId: replacement.id }] : [];
}

export function removePlayer(state: RoomState, id: string): SimEvent[] {
  const player = state.players[id];
  if (!player) return [];
  const events = disconnectPlayer(state, id);
  if (player.alive && state.phase !== 'waiting' && state.phase !== 'podium') {
    events.push(eliminate(state, player, true));
  }
  delete state.players[id];
  return events;
}

/** Settle once, after all departures for this step have been applied. */
function settle(
  state: RoomState,
  players: SimPlayer[],
  events: SimEvent[],
  options: SimOptions,
): boolean {
  const connected = players.filter((player) => player.connected);
  if (connected.length > 1) return false;
  state.carrierId = null;
  const winner = connected[0];
  if (!winner || state.phase === 'countdown') {
    state.matchId = '';
    state.podium = [];
    state.locks = [];
    state.startTick = 0;
    state.passReady = 0;
    state.fuseTicks = 0;
    state.roundNumber = 0;
    state.bounds = FULL_ARENA;
    state.nextBounds = FULL_ARENA;
    resetPilots(state, options);
    events.push(transition(state, 'waiting', 0));
    return true;
  }
  for (const player of players) {
    if (!player.connected) events.push(eliminate(state, player, true));
  }
  state.podium.unshift(result(state, winner, 1, false));
  events.push(transition(state, 'podium', 0));
  return true;
}

/** Minimize squared relative distance over the tick to catch grazing dash contacts. */
function sweptContact(a: SimPlayer, b: SimPlayer, a0: Vec2, b0: Vec2): boolean {
  const x = a0.x - b0.x;
  const y = a0.y - b0.y;
  const dx = a.x - b.x - x;
  const dy = a.y - b.y - y;
  const speedSq = dx * dx + dy * dy;
  if (!speedSq) return false;
  const t = clamp(-(x * dx + y * dy) / speedSq, 0, 1);
  return (x + t * dx) ** 2 + (y + t * dy) ** 2 <= reachSq;
}

function transfer(
  state: RoomState,
  players: SimPlayer[],
  prior: Vec2[] | null,
  events: SimEvent[],
): void {
  state.locks = state.locks.filter((lock) => {
    const a = state.players[lock.a];
    const b = state.players[lock.b];
    if (!a?.alive || !b?.alive) return false;
    if (distanceSq(a, b) > reachSq) lock.separated = true;
    return !lock.separated || state.tick < lock.until;
  });
  const source = state.carrierId && state.players[state.carrierId];
  if (!source || state.tick < state.passReady) return;

  const start = prior?.[players.indexOf(source)];
  let target: SimPlayer | undefined;
  let best = Infinity;
  for (let i = 0; i < players.length; i++) {
    const candidate = players[i]!;
    if (candidate === source || candidate.shieldUntil > state.tick) continue;
    const d2 = distanceSq(source, candidate);
    // Keep the first joiner at equal distance.
    if (d2 >= best) continue;
    const fast = source.dashUntil > state.tick || candidate.dashUntil > state.tick;
    if (
      d2 > reachSq &&
      !(fast && prior && start && sweptContact(source, candidate, start, prior[i]!))
    )
      continue;
    if (
      state.locks.some(
        ({ a, b }) =>
          (source.id === a && candidate.id === b) || (source.id === b && candidate.id === a),
      )
    )
      continue;
    target = candidate;
    best = d2;
  }
  if (!target) return;
  lockPair(state, source, target);
  source.transfers++;
  state.carrierId = target.id;
  events.push({ ...event(state, 'transfer', source), targetId: target.id });
}

/**
 * One authoritative step. Actions, then movement against the next rail position,
 * then one transfer, then the clock. A last-tick pass ejects the recipient.
 */
export function stepRoom(state: RoomState, options: SimOptions): SimEvent[] {
  const events: SimEvent[] = [];
  if (state.phase === 'waiting' || state.phase === 'podium') {
    state.tick++;
    return events;
  }
  const players = activePlayers(state);
  if (settle(state, players, events, options)) {
    state.tick++;
    return events;
  }
  const walls = options.obstacles ?? obstaclesAt(state.tick + 1, state.bounds);
  if (state.phase !== 'playing') {
    state.tick++;
    for (const player of players) constrain(player, state.bounds, walls);
    if (state.tick >= state.deadline) {
      if (state.phase === 'break') state.roundNumber++;
      events.push(beginRound(state, players, options));
    }
    return events;
  }

  // A whole group may disappear and resume between two ticks. Preserve the fuse.
  if (!state.carrierId) state.carrierId = players.find((player) => player.connected)!.id;
  for (const player of players) {
    applyActions(player, player.input, state.tick, (ability, accepted) => {
      if (accepted && ability === 'pulse') {
        pulse(player, players, options.obstacles ?? obstaclesAt(state.tick, state.bounds));
      }
      events.push({ ...event(state, accepted ? ability : 'rejected', player), ability });
    });
  }
  const prior = players.some((player) => player.dashUntil > state.tick)
    ? players.map(({ x, y }) => ({ x, y }))
    : null;
  for (const player of players) move(player, player.input, state.tick, state.bounds, walls);
  transfer(state, players, prior, events);
  state.tick++;
  if (state.tick >= state.deadline) {
    const carrier = state.players[state.carrierId]!;
    events.push(eliminate(state, carrier, !carrier.connected));
    if (!settle(state, activePlayers(state), events, options)) {
      events.push(transition(state, 'break', options.breakTicks));
    }
  }
  return events;
}

export function createSnapshot(
  state: RoomState,
  context: Pick<Snapshot, 'hostId' | 'public' | 'tickRate' | 'events'>,
): Snapshot {
  const {
    matchId,
    tick,
    phase,
    deadline,
    roundNumber,
    carrierId,
    passReady,
    fuseTicks,
    bounds,
    nextBounds,
    podium,
  } = state;
  return {
    ...context,
    v: 1,
    matchId,
    tick,
    phase,
    deadline,
    roundNumber,
    carrierId,
    passReady,
    fuseTicks,
    bounds,
    nextBounds,
    podium: [...podium],
    events: [...context.events],
    players: roster(state).map(({ input: _input, joinOrder: _order, ...fields }) => fields),
  };
}
