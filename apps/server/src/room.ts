import { randomInt, randomUUID } from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import {
  MAX_PLAYERS_PER_ROOM,
  SNAPSHOT_EVERY,
  TICK_MS,
  TICK_RATE,
  addPlayer,
  createRoomState,
  createSnapshot,
  defaultSimOptions,
  disconnectPlayer,
  removePlayer,
  replaceBot,
  startMatch,
  stepRoom,
} from '@overload/shared';
import type {
  ClientToServerEvents,
  ServerToClientEvents,
  SimEvent,
  SimOptions,
  JoinResult,
  CommandResult,
  ProfileMessage,
  InputMessage,
} from '@overload/shared';
import { driveBots } from './bots';
import { Controls } from './controls';
import { makeSecret } from './join';
import type { Intent } from './join';
import type { RecordWriter } from './records';

export type GameServer = Server<ClientToServerEvents, ServerToClientEvents>;
export type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

const MAX_SPECTATORS = 8;
const PUBLIC_ROSTER = 6;
const ROBOTS = ['Pip', 'Watt', 'Rivet', 'Fuse', 'Volt', 'Bit', 'Joule'];

interface Session {
  socket: GameSocket | null;
  userId: string | null;
  token: string;
  expires: number;
  controls: Controls;
}

export interface RoomOptions {
  roomOptions?: Partial<SimOptions>;
  graceMs?: number;
  seed?: number;
}

/** The room owns a single clock. Accounts, socket connections and physical
 * contestants have separate lifetimes. No storage operation runs in stepRoom. */
export class Room {
  readonly state = createRoomState();
  private readonly sessions = new Map<string, Session>();
  private readonly participants = new Map<string, string | null>();
  private readonly rules: SimOptions;
  private interval: NodeJS.Timeout | null = null;
  private lastPumpAt = 0;
  private accumulator = 0;
  private steps = 0;
  private sampleAt = 0;
  private rate: number | null = null;
  private presenceAt = 0;
  private events: SimEvent[] = [];

  constructor(
    readonly code: string,
    readonly isPublic: boolean,
    private readonly records: RecordWriter,
    private readonly onEmpty: () => void,
    private readonly options: RoomOptions = {},
  ) {
    this.rules = { ...defaultSimOptions(), ...options.roomOptions };
  }

  get hostId() {
    for (const [id, session] of this.sessions) if (session.socket) return id;
    return '';
  }

  get canMatch() {
    return (
      this.isPublic &&
      !!this.hostId &&
      this.state.phase === 'countdown' &&
      this.state.deadline - this.state.tick > TICK_RATE / 2 &&
      Object.values(this.state.players).some((p) => p.bot && !p.spectator)
    );
  }

  private findToken(token: string | undefined) {
    return [...this.sessions.entries()].find(
      ([, s]) => s.token === token && s.expires > performance.now(),
    );
  }

  unavailable(intent: Intent): string | null {
    if (intent.mode === 'resume')
      return this.findToken(intent.resumeToken) ? null : 'Session expired. Join again.';
    if (
      intent.userId &&
      ([...this.sessions.values()].some((s) => s.userId === intent.userId) ||
        (this.state.phase !== 'podium' && [...this.participants.values()].includes(intent.userId)))
    ) {
      return 'This account is already in the room.';
    }
    if (this.state.phase === 'waiting') {
      if (this.sessions.size >= MAX_PLAYERS_PER_ROOM) return 'This room is full.';
    } else if (intent.mode !== 'play') {
      if (
        Object.values(this.state.players).filter((p) => p.spectator).length >= MAX_SPECTATORS ||
        this.sessions.size >= MAX_PLAYERS_PER_ROOM + MAX_SPECTATORS
      )
        return 'Spectator seats are full.';
    }
    return null;
  }

  join(socket: GameSocket, intent: Intent): JoinResult {
    const error = this.unavailable(intent);
    if (error) return { ok: false, error };
    const existing = intent.mode === 'resume' ? this.findToken(intent.resumeToken) : undefined;
    if (intent.mode === 'resume' && !existing)
      return { ok: false, error: 'Session expired. Join again.' };
    const id = existing?.[0] ?? randomUUID();
    const previous = existing?.[1];
    const token = makeSecret();
    const session: Session = {
      socket,
      userId: previous ? previous.userId : intent.userId,
      token,
      expires: Infinity,
      controls: new Controls(),
    };
    if (previous) {
      const player = this.state.players[id];
      if (!player) return { ok: false, error: 'Session expired. Join again.' };
      player.connected = true;
      this.sessions.set(id, session);
      // A reload may reconnect before the old TCP connection has timed out.
      previous.socket?.disconnect(true);
    } else {
      const bot =
        this.canMatch &&
        intent.mode === 'play' &&
        Object.values(this.state.players).find((p) => p.bot);
      if (bot) {
        replaceBot(this.state, bot.id, id, intent.nickname, intent.skin);
        this.participants.set(id, session.userId);
      } else {
        addPlayer(this.state, id, intent.nickname, this.rules, intent.skin);
      }
      this.sessions.set(id, session);
      if (this.isPublic && this.state.phase === 'waiting') this.start(id, 0);
    }
    if (this.state.phase === 'waiting') this.records.presence(id, session.userId, this.code);
    if (!this.interval) {
      this.presenceAt = this.sampleAt = this.lastPumpAt = performance.now();
      this.interval = setInterval(this.pump, TICK_MS / 2);
    }
    return { ok: true, selfId: id, roomCode: this.code, resumeToken: token };
  }

  profile(id: string, message: ProfileMessage): CommandResult {
    const player = this.state.players[id];
    if (!player || (this.state.phase !== 'waiting' && this.state.phase !== 'podium')) {
      return { ok: false, error: 'Change your pilot between matches.' };
    }
    player.nickname = message.nickname;
    player.skin = message.skin;
    return { ok: true };
  }

  start(id: string, bots: number): CommandResult {
    if (this.hostId !== id) return { ok: false, error: 'Only the host can start a match.' };
    if (this.state.phase !== 'waiting' && this.state.phase !== 'podium')
      return { ok: false, error: 'Match already started.' };
    const humans = [...this.sessions.values()].filter((s) => s.socket).length;
    const minimum = this.state.phase === 'podium' && humans === 1 ? 1 : 0;
    const count = this.isPublic
      ? Math.max(0, PUBLIC_ROSTER - humans)
      : Math.min(Math.max(bots, minimum), Math.max(0, MAX_PLAYERS_PER_ROOM - humans));
    if (humans + count < 2) return { ok: false, error: 'Invite a friend or add a bot first.' };
    for (const player of Object.values(this.state.players))
      if (player.bot) removePlayer(this.state, player.id);
    for (let i = 0; i < count; i++)
      addPlayer(this.state, `bot-${i}`, ROBOTS[i] ?? 'Bot', this.rules, (i + 1) % 3, true);
    this.participants.clear();
    this.events = startMatch(
      this.state,
      randomUUID(),
      this.options.seed ?? randomInt(1, 2 ** 31),
      this.rules,
    );
    for (const [key, session] of this.sessions) {
      session.controls = new Controls();
      if (this.state.players[key]?.alive) this.participants.set(key, session.userId);
      this.records.presence(key, session.userId, null);
    }
    return { ok: true };
  }

  queueInput(id: string, input: InputMessage) {
    const player = this.state.players[id];
    if (
      this.state.phase === 'playing' &&
      this.state.matchId === input.matchId &&
      player?.alive &&
      player.connected &&
      !player.spectator &&
      input.seq > player.lastSeq
    )
      this.sessions.get(id)?.controls.push(input);
  }

  leave(id: string, socket: GameSocket, permanent: boolean) {
    const session = this.sessions.get(id);
    if (!session || session.socket !== socket) return;
    session.socket = null;
    this.records.presence(id, session.userId, null);
    if (permanent) {
      this.remove(id);
    } else {
      session.expires = performance.now() + (this.options.graceMs ?? 12000);
      session.controls = new Controls();
      this.events.push(...disconnectPlayer(this.state, id));
    }
  }

  private remove(id: string) {
    this.sessions.delete(id);
    this.events.push(...removePlayer(this.state, id));
    if (!this.sessions.size) {
      this.stop();
      this.onEmpty();
    }
  }

  stop() {
    if (this.interval) clearInterval(this.interval);
    this.interval = null;
    for (const [id, s] of this.sessions) this.records.presence(id, s.userId, null);
    this.sessions.clear();
  }

  private readonly pump = () => {
    const now = performance.now();
    for (const [id, s] of this.sessions) if (s.expires <= now) this.remove(id);
    if (!this.interval) return;
    if (now - this.presenceAt >= 60000 && this.state.phase === 'waiting') {
      this.presenceAt = now;
      for (const [id, s] of this.sessions)
        if (s.socket) this.records.presence(id, s.userId, this.code);
    }
    this.accumulator += Math.min(250, now - this.lastPumpAt);
    this.lastPumpAt = now;
    while (this.accumulator >= TICK_MS) {
      this.accumulator -= TICK_MS;
      this.tick();
      this.steps++;
    }
    if (now - this.sampleAt >= 1000) {
      this.rate = Math.round((10000 * this.steps) / (now - this.sampleAt)) / 10;
      this.steps = 0;
      this.sampleAt = now;
    }
  };

  private tick() {
    const before = this.state.phase;
    if (before === 'playing') {
      for (const [id, session] of this.sessions) {
        const p = this.state.players[id];
        if (p?.alive && session.socket) p.input = session.controls.next();
      }
      driveBots(this.state, this.rules);
    }
    this.events.push(...stepRoom(this.state, this.rules));
    if (before !== 'waiting' && this.state.phase === 'waiting') {
      this.events = [];
      this.participants.clear();
      for (const player of Object.values(this.state.players)) {
        if (player.bot) removePlayer(this.state, player.id);
      }
      for (const [id, s] of this.sessions)
        if (s.socket) this.records.presence(id, s.userId, this.code);
    }
    if (before === 'playing' && this.state.phase !== 'playing') {
      for (const session of this.sessions.values()) session.controls = new Controls();
    }
    if (before !== 'podium' && this.state.phase === 'podium') {
      this.records.finish({
        matchId: this.state.matchId,
        seed: this.state.seed,
        public: this.isPublic,
        results: this.state.podium.map((entry) => ({
          ...entry,
          userId: this.participants.get(entry.id) ?? null,
        })),
      });
    }
    if (this.state.tick % SNAPSHOT_EVERY !== 0 || !this.hostId) return;
    // Carry a short event tail. Slow sockets skip frames instead of backlogging.
    // Coalesce rejected repeats so spamming a cooling ability cannot evict passes.
    const rejected = new Set<string>();
    this.events = this.events
      .filter((e) => {
        if (this.state.tick - e.tick > 24) return false;
        if (e.type !== 'rejected') return true;
        if (rejected.has(e.playerId)) return false;
        rejected.add(e.playerId);
        return true;
      })
      .slice(-64);
    const snapshot = createSnapshot(this.state, {
      hostId: this.hostId,
      public: this.isPublic,
      tickRate: this.rate,
      events: this.events,
    });
    for (const session of this.sessions.values())
      session.socket?.volatile.emit('snapshot', snapshot);
  }
}
