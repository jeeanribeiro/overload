export interface Vec2 {
  x: number;
  y: number;
}

export interface Rect extends Vec2 {
  w: number;
  h: number;
}

export type Phase = 'waiting' | 'countdown' | 'playing' | 'break' | 'podium';

export type Ability = 'dash' | 'shield' | 'pulse';

export interface Action {
  /** Strictly increasing per pilot within a match. Retries keep the same ID. */
  id: number;
  kind: Ability;
}

export interface PlayerInput {
  seq: number;
  moveX: number;
  moveY: number;
  actions: Action[];
}

interface Pilot {
  id: string;
  nickname: string;
  colorIndex: number;
  skin: number;
  bot: boolean;
  transfers: number;
}

/** Everything needed by stepBody, including the direction locked in by a dash. */
export interface PlayerSnapshot extends Pilot, Vec2 {
  connected: boolean;
  spectator: boolean;
  alive: boolean;
  lastSeq: number;
  lastAction: number;
  dashReady: number;
  shieldReady: number;
  pulseReady: number;
  dashUntil: number;
  shieldUntil: number;
  facingX: number;
  facingY: number;
  pushX: number;
  pushY: number;
}

export interface SimPlayer extends PlayerSnapshot {
  input: PlayerInput;
  joinOrder: number;
}

export interface PodiumEntry extends Pilot {
  place: number;
  survivalTicks: number;
  abandoned: boolean;
}

export interface SimEvent extends Vec2 {
  id: number;
  tick: number;
  type: 'transfer' | 'elimination' | 'rejected' | 'phase' | Ability;
  /** Source for transfers, otherwise the subject. Empty for phase transitions. */
  playerId: string;
  targetId?: string;
  ability?: Ability;
  phase?: Phase;
}

export interface SimOptions {
  countdownTicks: number;
  /** Zero selects the standard length based on initial player count. */
  fuseTicks: number;
  breakTicks: number;
  spawnPoints: readonly Vec2[];
  /** Override collision geometry in deterministic fixtures. */
  obstacles?: readonly Rect[];
}

interface World {
  matchId: string;
  tick: number;
  phase: Phase;
  deadline: number;
  roundNumber: number;
  carrierId: string | null;
  passReady: number;
  fuseTicks: number;
  bounds: Rect;
  nextBounds: Rect;
  podium: PodiumEntry[];
}

export interface RoomState extends World {
  players: Record<string, SimPlayer>;
  seed: number;
  startTick: number;
  nextJoinOrder: number;
  nextEventId: number;
  /** Transfer pairs stay locked until both a timeout and separation. */
  locks: { a: string; b: string; until: number; separated: boolean }[];
}

export interface Snapshot extends World {
  v: 1;
  players: PlayerSnapshot[];
  hostId: string;
  public: boolean;
  tickRate: number | null;
  events: SimEvent[];
}
