// Run against an ephemeral, isolated process. No admin hooks or production
// credentials. The same process hosts the room and drives the WebSocket peers.
import { cpus, platform } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import type {
  ClientToServerEvents,
  JoinResult,
  MatchResult,
  ServerToClientEvents,
  Snapshot,
} from '@overload/shared';
import { TICK_MS } from '@overload/shared';
import { createGameServer } from '../src/server';

type Peer = Socket<ServerToClientEvents, ClientToServerEvents>;
const game = await createGameServer({ host: '127.0.0.1', port: 0, seed: 274 });
const address = 'http://127.0.0.1:' + game.port;

async function join(index: number, roomCode?: string) {
  const response = await fetch(address + '/api/match', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      v: 1,
      mode: roomCode ? 'join' : 'create',
      roomCode,
      nickname: 'Peer ' + (index + 1),
      skin: index % 3,
    }),
  });
  const route = (await response.json()) as MatchResult;
  if (!route.ok) throw Error(route.error);
  const peer: Peer = io(address, {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
  });
  const result = (await peer
    .timeout(4000)
    .emitWithAck('join', { v: 1, ticket: route.ticket })) as JoinResult;
  if (!result.ok) throw Error(result.error);
  return { peer, id: result.selfId, code: result.roomCode, seq: 0 };
}

function resources() {
  global.gc?.();
  const active = process.getActiveResourcesInfo();
  return {
    rooms: game.manager.size,
    sockets: game.io.sockets.sockets.size,
    connectionListeners: game.io.listeners('connection').length,
    timers: active.filter((type) => type === 'Timeout').length,
    heapMiB: Math.round(process.memoryUsage().heapUsed / 104857.6) / 10,
  };
}

async function play(cycle: number, humanCount: number) {
  const host = await join(0);
  const peers = [host];
  for (let i = 1; i < humanCount; i++) peers.push(await join(i, host.code));
  let current: Snapshot | undefined;
  let first: Snapshot | undefined;
  let started = 0;
  let snapshots = 0;
  const intervals: number[] = [];
  let received = 0;
  host.peer.on('snapshot', (s) => {
    if (!s.matchId || current?.phase === 'podium') return;
    const now = performance.now();
    if (!first) {
      first = s;
      started = now;
    } else intervals.push(now - received);
    received = now;
    snapshots++;
    current = s;
  });

  const start = (await host.peer
    .timeout(4000)
    .emitWithAck('start', { v: 1, bots: 8 - humanCount })) as { ok: boolean };
  assert.ok(start.ok);
  const begun = performance.now();
  const timer = setInterval(() => {
    if (!current || current.phase !== 'playing') return;
    const snapshot = current;
    for (const [i, player] of peers.entries()) {
      if (!snapshot.players.some((p) => p.id === player.id && p.alive)) continue;
      const angle = (i * Math.PI) / 4 + snapshot.tick / 47;
      const seq = ++player.seq;
      player.peer.volatile.emit('input', {
        v: 1,
        matchId: snapshot.matchId,
        seq,
        moveX: Math.cos(angle),
        moveY: Math.sin(angle),
        actions: seq % 241 === 0 ? [{ kind: 'dash', id: seq }] : [],
      });
    }
  }, TICK_MS);
  try {
    while (current?.phase !== 'podium') {
      assert.ok(performance.now() - begun < 105000, 'Match stalled');
      await sleep(20);
    }
    const seconds = (received - started) / 1000;
    assert.ok(first);
    assert.equal(current.podium.length, 8);
    intervals.sort((a, b) => a - b);
    const result = {
      cycle,
      peers: humanCount,
      bots: 8 - humanCount,
      seconds: seconds.toFixed(2),
      snapshots,
      snapshotHz: ((snapshots - 1) / seconds).toFixed(2),
      tickHz: ((current.tick - first.tick) / seconds).toFixed(2),
      p95GapMs: intervals[Math.floor(intervals.length * 0.95)]?.toFixed(1),
      maxGapMs: intervals.at(-1)?.toFixed(1),
      passes: current.podium.reduce((sum, player) => sum + player.transfers, 0),
    };
    console.log(JSON.stringify(result));
  } finally {
    clearInterval(timer);
    await Promise.all(
      peers.map(async ({ peer }) => {
        await peer.timeout(2000).emitWithAck('leave');
        peer.disconnect();
      }),
    );
  }
}

try {
  console.log(
    JSON.stringify({
      platform: platform(),
      node: process.version,
      cpu: cpus()[0]?.model,
      gc: !!global.gc,
      initial: resources(),
    }),
  );
  for (let cycle = 1; cycle <= 5; cycle++) {
    await play(cycle, cycle === 1 ? 8 : 1);
    await sleep(400);
    const idle = resources();
    console.log(JSON.stringify(idle));
    assert.equal(idle.rooms, 0);
    assert.equal(idle.sockets, 0);
    assert.equal(idle.connectionListeners, 1);
  }
} finally {
  await game.close();
}
