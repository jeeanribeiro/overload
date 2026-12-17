import { afterEach, describe, expect, it, vi } from 'vitest';
import { io as connect } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import { INPUT_QUEUE_MAX } from '@overload/shared';
import type {
  ClientToServerEvents,
  InputMessage,
  JoinResult,
  MatchMessage,
  MatchResult,
  ServerToClientEvents,
  Snapshot,
} from '@overload/shared';
import { createGameServer } from '../src/server';
import type { GameServerOptions, RunningGameServer } from '../src/server';
import { Admissions } from '../src/join';
import { Controls } from '../src/controls';

type TestClient = Socket<ServerToClientEvents, ClientToServerEvents>;
let server: RunningGameServer;
let url: string;
const clients: TestClient[] = [];
const pilot = { v: 1, nickname: 'Ada', skin: 0 } as const;

async function boot(options: Partial<GameServerOptions> = {}) {
  server = await createGameServer({
    host: '127.0.0.1',
    port: 0,
    seed: 0,
    roomOptions: {
      countdownTicks: 6,
      fuseTicks: 120,
      spawnPoints: [
        { x: 500, y: 400 },
        { x: 590, y: 400 },
      ],
      obstacles: [],
    },
    ...options,
  });
  url = `http://127.0.0.1:${server.port}`;
}

afterEach(async () => {
  for (const client of clients.splice(0)) client.disconnect();
  if (server?.httpServer.listening) await server.close();
  vi.restoreAllMocks();
});

function newClient(): TestClient {
  const socket: TestClient = connect(url, {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
  });
  clients.push(socket);
  return socket;
}

async function match(message: Partial<MatchMessage> = {}) {
  const response = await fetch(url + '/api/match', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...pilot, mode: 'create', ...message }),
  });
  return (await response.json()) as MatchResult;
}

async function enter(message: Partial<MatchMessage> = {}) {
  const handoff = await match(message);
  if (!handoff.ok) throw Error(handoff.error);
  const socket = newClient();
  const result = (await socket
    .timeout(2500)
    .emitWithAck('join', { v: 1, ticket: handoff.ticket })) as JoinResult;
  if (!result.ok) throw Error(result.error);
  return { ...result, ticket: handoff.ticket, socket };
}

function waitFor(
  socket: TestClient,
  predicate: (snapshot: Snapshot) => boolean = () => true,
): Promise<Snapshot> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.off('snapshot', observe);
      reject(new Error('No matching snapshot for ' + predicate.toString()));
    }, 5000);
    function observe(s: Snapshot) {
      if (!predicate(s)) return;
      clearTimeout(timeout);
      socket.off('snapshot', observe);
      resolve(s);
    }
    socket.on('snapshot', observe);
  });
}

const move = (matchId: string, seq = 1, moveX = 1): InputMessage => ({
  v: 1,
  matchId,
  seq,
  moveX,
  moveY: 0,
  actions: [],
});

describe('real Socket.IO rooms', () => {
  it('agrees on two passes, the winner and a fresh match across independent connections', async () => {
    await boot();
    const a = await enter();
    const b = await enter({ mode: 'join', roomCode: a.roomCode, nickname: 'Bo' });
    expect(await b.socket.emitWithAck('start', { v: 1, bots: 1 })).toMatchObject({ ok: false });
    expect(await a.socket.emitWithAck('start', { v: 1, bots: 0 })).toEqual({ ok: true });
    const playing = await waitFor(a.socket, (s) => s.phase === 'playing');
    expect(playing.carrierId).toBe(a.selfId);
    const { matchId } = playing;
    const tag = (socket: TestClient, id: string) => waitFor(socket, (s) => s.carrierId === id);
    a.socket.emit('input', { ...move(matchId), actions: [{ id: 1, kind: 'dash' }] });
    const first = await Promise.all([tag(a.socket, b.selfId), tag(b.socket, b.selfId)]);
    const event = first[0].events.find((e) => e.type === 'transfer');
    expect(event).toMatchObject({ playerId: a.selfId, targetId: b.selfId });
    expect(first[1].events).toContainEqual(event);
    // Dash separates the pair. Hold both pilots still until the return lock expires.
    await waitFor(b.socket, (s) => s.tick > first[0].tick + 40);
    b.socket.emit('input', move(matchId));
    const second = await Promise.all([tag(a.socket, a.selfId), tag(b.socket, a.selfId)]);
    for (const snapshot of second) {
      expect(snapshot.deadline).toBe(playing.deadline);
      expect(snapshot.events).toContainEqual(
        expect.objectContaining({ type: 'transfer', playerId: b.selfId, targetId: a.selfId }),
      );
    }
    const [one, two] = await Promise.all(
      [a, b].map(({ socket }) => waitFor(socket, (s) => s.phase === 'podium')),
    );
    expect(one!.podium).toEqual(two!.podium);
    expect(one!.podium[0]).toMatchObject({ id: b.selfId, transfers: 1, place: 1 });
    expect(one!.tickRate).toBeGreaterThan(0);
    expect(await (await fetch(url + '/api/ranking')).json()).toMatchObject({
      persistent: false,
      entries: [
        { nickname: 'Bo', wins: 1, matches: 1 },
        { nickname: 'Ada', wins: 0, matches: 1 },
      ],
    });
    expect(await a.socket.emitWithAck('start', { v: 1, bots: 2 })).toEqual({ ok: true });
    a.socket.emit('input', move(matchId, 100));
    const rematch = await waitFor(b.socket, (s) => s.matchId !== matchId && s.phase === 'playing');
    expect(rematch.players).toHaveLength(4);
    expect(rematch.players.every((p) => p.lastSeq === 0 && p.alive)).toBe(true);
    expect(rematch.podium).toEqual([]);
    expect(a.socket.listeners('snapshot')).toHaveLength(0);
  });

  it('rejects forged messages and stale sequences, stops stale movement and deduplicates resent actions', async () => {
    await boot();
    const a = await enter();
    await enter({ mode: 'join', roomCode: a.roomCode });
    await a.socket.emitWithAck('start', { v: 1, bots: 0 });
    const { matchId, tick } = await waitFor(a.socket, (s) => s.phase === 'playing');
    const command = move(matchId);
    for (const fields of [
      { moveX: 9000 },
      { moveY: 'abc' },
      { teleport: true, x: 2000 },
      { moveX: NaN },
      { seq: 0 },
    ]) {
      a.socket.emit('input', { ...command, ...fields } as InputMessage);
    }
    const idle = await waitFor(a.socket, (s) => s.tick > tick + 5);
    expect(idle.players[0]).toMatchObject({ x: 500, lastSeq: 0 });
    // seq 1 was lost. Repeat the same action until the ack arrives.
    for (const seq of [2, 2, 1, 3]) {
      a.socket.emit('input', { ...move(matchId, seq, -1), actions: [{ kind: 'shield', id: 1 }] });
    }
    const shield = await waitFor(a.socket, (s) => s.players[0]?.lastSeq === 3);
    expect(shield.players[0]?.lastAction).toBe(1);
    expect(shield.events.filter((e) => e.type === 'shield')).toHaveLength(1);
    expect(shield.events.some((e) => e.type === 'rejected')).toBe(false);
    const stopped = await waitFor(a.socket, (s) => s.tick > shield.tick + 15);
    expect(stopped.players[0]!.x).toBeLessThan(500);
    const later = await waitFor(a.socket, (s) => s.tick > stopped.tick + 12);
    expect(later.players[0]!.x).toBe(stopped.players[0]!.x);
    expect(later.players[0]!.lastSeq).toBe(3);
  });

  it('keeps private lobbies out of quick play and replaces a bot for compatible clients', async () => {
    await boot({ roomOptions: { countdownTicks: 180 } });
    const host = await enter();
    const a = await enter({ mode: 'play' });
    const b = await enter({ mode: 'play' });
    expect(a.roomCode).not.toBe(host.roomCode);
    expect(b.roomCode).toBe(a.roomCode);
    const roster = await waitFor(a.socket, (s) => s.players.some((p) => p.id === b.selfId));
    expect(roster.public).toBe(true);
    expect(roster.players).toHaveLength(6);
    expect(roster.players.filter((p) => p.bot)).toHaveLength(4);
    expect(
      await host.socket.emitWithAck('profile', { ...pilot, nickname: 'Coil', skin: 2 }),
    ).toEqual({ ok: true });
    const lobby = await waitFor(host.socket, (s) => s.players[0]?.nickname === 'Coil');
    expect(lobby.public).toBe(false);
    expect(lobby.players).toHaveLength(1);
    expect(lobby.players[0]?.skin).toBe(2);
    expect(await host.socket.emitWithAck('start', { v: 1, bots: 0 })).toMatchObject({ ok: false });
  });

  it('limits seats separately for participants and spectators and transfers hosting', async () => {
    await boot({ roomOptions: { countdownTicks: 30 } });
    const host = await enter();
    const join = { mode: 'join', roomCode: host.roomCode } as const;
    const guests = await Promise.all(Array.from({ length: 7 }, () => enter(join)));
    expect(await match(join)).toMatchObject({ ok: false });
    await host.socket.emitWithAck('start', { v: 1, bots: 7 });
    const watchers = await Promise.all(Array.from({ length: 8 }, () => enter(join)));
    expect(await match(join)).toMatchObject({ ok: false });
    const spectator = watchers[0]!;
    const snapshot = await waitFor(spectator.socket, (s) => s.phase === 'playing');
    expect(snapshot.players.filter((p) => p.alive)).toHaveLength(8);
    spectator.socket.emit('input', move(snapshot.matchId));
    await host.socket.emitWithAck('leave');
    const after = await waitFor(spectator.socket, (s) => s.hostId !== host.selfId);
    expect(guests.some((g) => g.selfId === after.hostId)).toBe(true);
    expect(after.players.find((p) => p.id === spectator.selfId)).toMatchObject({
      spectator: true,
      alive: false,
      lastSeq: 0,
    });
    expect(after.carrierId).not.toBe(spectator.selfId);
  });

  it('redistributes a disconnected carrier immediately, preserving time and rotating the credential', async () => {
    await boot({ roomOptions: { countdownTicks: 3 } });
    const a = await enter();
    const join = { mode: 'join', roomCode: a.roomCode } as const;
    const b = await enter(join);
    await enter(join);
    await a.socket.emitWithAck('start', { v: 1, bots: 0 });
    const initial = await waitFor(b.socket, (s) => s.phase === 'playing');
    expect(initial.carrierId).toBe(a.selfId);
    a.socket.disconnect();
    const released = await waitFor(b.socket, (s) => s.carrierId !== a.selfId);
    expect(released.deadline).toBe(initial.deadline);
    expect(released.carrierId).toBeTruthy();
    expect(released.players[0]?.connected).toBe(false);
    const resume = { mode: 'resume', roomCode: a.roomCode, resumeToken: a.resumeToken } as const;
    expect(await match({ ...resume, resumeToken: 'x'.repeat(43) })).toMatchObject({ ok: false });
    const restored = await enter(resume);
    expect(restored.selfId).toBe(a.selfId);
    expect(restored.resumeToken).not.toBe(a.resumeToken);
    expect(await match(resume)).toMatchObject({ ok: false });
    const roster = await waitFor(restored.socket);
    expect(roster.players).toHaveLength(3);
    expect(roster.players[0]?.connected).toBe(true);
  });

  it('rejects unknown codes, malformed claims, reused tickets and unauthorized origins', async () => {
    await boot();
    expect(await match({ roomCode: 'ZZZ2', mode: 'join' })).toMatchObject({ ok: false });
    expect(await match({ accessToken: 'fiction' })).toMatchObject({ ok: false });
    const a = await enter();
    expect(await newClient().emitWithAck('join', { v: 1, ticket: a.ticket })).toMatchObject({
      ok: false,
    });
    const response = await fetch(url + '/api/match', {
      method: 'POST',
      headers: { origin: 'https://other.example' },
    });
    expect(response.status).toBe(403);
    const api = await fetch(url + '/api/nonexistent');
    expect(api.status).toBe(404);
    expect(api.headers.get('content-type')).toContain('application/json');
    expect(await (await fetch(url + '/healthz')).json()).toEqual({ ok: true });
  });

  it('destroys abandoned bot rooms after grace and immediately on explicit leave', async () => {
    await boot({ graceMs: 120 });
    const a = await enter({ mode: 'play' });
    a.socket.disconnect();
    await vi.waitFor(() => expect(server.manager.size).toBe(0), { timeout: 2000 });
    const b = await enter({ mode: 'play' });
    await b.socket.emitWithAck('leave');
    expect(server.manager.size).toBe(0);
  });

  it('resumes a public invite on refresh and retires the previous socket', async () => {
    await boot({ roomOptions: { countdownTicks: 30 } });
    const host = await enter({ mode: 'play' });
    const roomCode = host.roomCode;
    const reload = await enter({ mode: 'resume', roomCode, resumeToken: host.resumeToken });
    expect(reload.selfId).toBe(host.selfId);
    const watcher = await enter({ mode: 'join', roomCode });
    const roster = await waitFor(watcher.socket, (s) => s.phase === 'playing');
    expect(roster.players.filter((p) => p.alive)).toHaveLength(6);
    expect(roster.players.find((p) => p.id === watcher.selfId)?.spectator).toBe(true);
    expect(roster.hostId).toBe(reload.selfId);
    expect(host.socket.connected).toBe(false);
    expect(server.io.sockets.sockets.size).toBe(2);
  });

  it('allows a private rematch after the last opponent leaves and counts just one win', async () => {
    await boot();
    const host = await enter();
    const guest = await enter({ mode: 'join', roomCode: host.roomCode });
    await host.socket.emitWithAck('start', { v: 1, bots: 0 });
    await waitFor(host.socket, (s) => s.phase === 'playing');
    await guest.socket.emitWithAck('leave');
    const final = await waitFor(host.socket, (s) => s.phase === 'podium');
    expect(final.podium[1]).toMatchObject({ id: guest.selfId, abandoned: true });
    await host.socket.emitWithAck('start', { v: 1, bots: 0 });
    const next = await waitFor(host.socket, (s) => s.phase === 'playing');
    expect(next.players.filter((p) => p.bot)).toHaveLength(1);
    expect(await (await fetch(url + '/api/ranking')).json()).toMatchObject({
      entries: [
        { wins: 1, matches: 1 },
        { wins: 0, matches: 1 },
      ],
    });
  });

  it('restores lobby membership after an aborted countdown and revokes it on exit', async () => {
    const presence = vi
      .fn<(id: string, account: string, room: string | null) => Promise<void>>()
      .mockResolvedValue(undefined);
    const finish = vi.fn().mockResolvedValue(undefined);
    await boot({
      roomOptions: { countdownTicks: 120 },
      verify: (token) => Promise.resolve(token),
      records: {
        finish,
        presence,
        ranking: () => Promise.resolve({ persistent: false, entries: [] }),
      },
    });
    const host = await enter({ accessToken: 'pilot' });
    const guest = await enter({ mode: 'join', roomCode: host.roomCode, accessToken: 'guest' });
    await host.socket.emitWithAck('start', { v: 1, bots: 0 });
    await waitFor(host.socket, (s) => s.phase === 'countdown');
    await guest.socket.emitWithAck('leave');
    const lobby = await waitFor(host.socket, (s) => s.phase === 'waiting');
    expect(lobby.players).toHaveLength(1);
    expect(finish).not.toHaveBeenCalled();
    await host.socket.emitWithAck('leave');
    expect(
      presence.mock.calls.filter((call) => call[0] === host.selfId).map((call) => call[2]),
    ).toEqual([host.roomCode, null, host.roomCode, null]);
  });

  it('does not block play on failed presence or result storage', async () => {
    const finish = vi.fn().mockRejectedValue(new Error('unavailable'));
    const presence = vi.fn().mockRejectedValue(new Error('unavailable'));
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    await boot({
      roomOptions: { countdownTicks: 2, fuseTicks: 6 },
      verify: () => Promise.resolve('verified-id'),
      records: { finish, presence, ranking: () => Promise.reject(new Error('offline')) },
    });
    const a = await enter({ accessToken: 'token' });
    expect(await match({ mode: 'join', roomCode: a.roomCode, accessToken: 'token' })).toMatchObject(
      { ok: false },
    );
    await a.socket.emitWithAck('start', { v: 1, bots: 1 });
    const result = await waitFor(a.socket, (s) => s.phase === 'podium');
    expect(result.podium).toHaveLength(2);
    expect((await fetch(url + '/api/ranking')).status).toBe(503);
    expect(presence).toHaveBeenCalledWith(a.selfId, 'verified-id', a.roomCode);
    await vi.waitFor(() => expect(finish).toHaveBeenCalledTimes(3), { timeout: 3000 });
    expect(logged).toHaveBeenCalled();
    expect(await a.socket.emitWithAck('start', { v: 1, bots: 1 })).toEqual({ ok: true });
  });
});

it('expires unused tickets and enforces an admission request budget', () => {
  const gate = new Admissions();
  const ticket = gate.issue({ ...pilot, mode: 'play', userId: null }, 0)!;
  expect(gate.consume(ticket, 15001)).toBeNull();
  expect(Array.from({ length: 60 }, () => gate.allow('client')).includes(false)).toBe(true);
});

it('bounds the input backlog and clears action edges on held inputs', () => {
  const controls = new Controls();
  for (let seq = 1; seq <= 50; seq++)
    controls.push({ ...move('m', seq), actions: [{ kind: 'dash', id: 1 }] });
  expect(controls.next().seq).toBe(51 - INPUT_QUEUE_MAX);
  for (let i = 1; i < INPUT_QUEUE_MAX; i++) controls.next();
  expect(controls.next()).toMatchObject({ seq: 50, actions: [] });
});
