import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { io } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import type {
  ClientToServerEvents,
  JoinResult,
  MatchResult,
  ServerToClientEvents,
} from '@overload/shared';
import edge from '../../edge/src/index';
import { createGameServer } from '../src/server';
import { serverOptions } from '../src/config';
import type { RunningGameServer } from '../src/server';
import { makeSecret, supabaseVerifier } from '../src/join';
import { createServer } from 'node:http';
import { once } from 'node:events';

const www = 'https://frontend.example.com';
const entry = 'https://gateway.example.com/api/match';
const message = { v: 1, mode: 'play', nickname: 'Volt', skin: 1 };
const secret = makeSecret();
const env = {
  GAME_ORIGIN: '',
  WEB_ORIGIN: www,
  EDGE_SECRET: secret,
  MATCH_LIMITER: { limit: vi.fn(() => Promise.resolve({ success: true })) },
};
let game: RunningGameServer;

beforeAll(async () => {
  game = await createGameServer({
    port: 0,
    host: '127.0.0.1',
    gameOrigin: 'https://game.example.com',
    webOrigin: www,
    edgeSecret: secret,
  });
  env.GAME_ORIGIN = 'http://127.0.0.1:' + game.port;
});
afterAll(async () => {
  await game.close();
});

function post(payload: unknown, origin = www) {
  return new Request(entry, {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json', 'cf-connecting-ip': '127.0.0.1' },
    body: JSON.stringify(payload),
  });
}

it('requires an explicit connected mode and rejects incomplete or insecure settings', async () => {
  const settings = {
    OVERLOAD_MODE: 'connected',
    EDGE_SECRET: secret,
    GAME_ORIGIN: 'https://game.example.com',
    WEB_ORIGIN: www,
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'public',
    DATABASE_URL: 'postgresql://fixture@localhost:5432/postgres',
  };
  const simple = serverOptions({ DATABASE_URL: settings.DATABASE_URL }, 'build');
  expect(simple.records).toBeUndefined();
  expect(simple.port).toBe(3000);
  expect(() => serverOptions({ ...settings, EDGE_SECRET: '' }, 'build')).toThrow(/EDGE_SECRET/);
  expect(() => serverOptions({ ...settings, SUPABASE_URL: 'http://example.com' }, 'build')).toThrow(
    /SUPABASE_URL/,
  );
  const full = serverOptions(settings, 'build');
  expect(full.gameOrigin).toBe(settings.GAME_ORIGIN);
  await full.records?.close?.();
});

it('checks origin, paths, payload size, version, rate and service authentication', async () => {
  expect((await edge.fetch(post(message, 'https://untrusted.example'), env)).status).toBe(403);
  expect(
    (await edge.fetch(new Request(entry + '-other', { headers: { origin: www } }), env)).status,
  ).toBe(404);
  expect((await edge.fetch(post({ ...message, accessToken: 'x'.repeat(16000) }), env)).status).toBe(
    400,
  );
  expect((await edge.fetch(post({ ...message, v: 2 }), env)).status).toBe(400);
  env.MATCH_LIMITER.limit.mockResolvedValueOnce({ success: false });
  expect((await edge.fetch(post(message), env)).status).toBe(429);
  expect((await edge.fetch(post(message), { ...env, EDGE_SECRET: makeSecret() })).status).toBe(403);
  expect((await fetch(env.GAME_ORIGIN + '/api/ranking')).status).toBe(403);
  expect(
    (await edge.fetch(post(message), { ...env, GAME_ORIGIN: 'http://plain.example' })).status,
  ).toBe(503);
});

it('redeems a gateway ticket directly on the room owner and proxies a ranking snapshot', async () => {
  const preflight = await edge.fetch(
    new Request(entry, { method: 'OPTIONS', headers: { origin: www } }),
    env,
  );
  expect(preflight.headers.get('access-control-allow-origin')).toBe(www);
  expect(preflight.status).toBe(204);
  const response = await edge.fetch(post(message), env);
  expect(response.status).toBe(200);
  const payload = (await response.json()) as MatchResult;
  if (!payload.ok) throw Error(payload.error);
  expect(payload.url).toBe('https://game.example.com');
  const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io(env.GAME_ORIGIN, {
    transports: ['websocket'],
    extraHeaders: { origin: www },
    reconnection: false,
  });
  try {
    const joined = (await socket
      .timeout(3000)
      .emitWithAck('join', { v: 1, ticket: payload.ticket })) as JoinResult;
    if (!joined.ok) throw Error(joined.error);
    expect(game.manager.get(joined.roomCode)?.isPublic).toBe(true);
    const board = await edge.fetch(
      new Request('https://gateway.example.com/api/ranking', { headers: { origin: www } }),
      env,
    );
    expect(await board.json()).toEqual({ persistent: false, entries: [] });
  } finally {
    socket.disconnect();
  }
});

it('uses the Auth user endpoint, rejects failed and anonymous accounts, and discards email', async () => {
  const id = '10000000-0000-4000-8000-000000000001';
  const auth = createServer((req, res) => {
    const token = req.headers.authorization;
    if (
      req.url !== '/auth/v1/user' ||
      req.headers.apikey !== 'public-key' ||
      token === 'Bearer invalid'
    ) {
      res.writeHead(401).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' }).end(
      JSON.stringify({
        id,
        email: 'test@example.com',
        is_anonymous: token === 'Bearer guest',
      }),
    );
  });
  auth.listen(0, '127.0.0.1');
  await once(auth, 'listening');
  try {
    const address = auth.address();
    if (!address || typeof address === 'string') throw Error('No listener');
    const verify = supabaseVerifier('http://127.0.0.1:' + address.port, 'public-key');
    expect(await verify('valid')).toBe(id);
    expect(await verify('invalid')).toBeNull();
    expect(await verify('guest')).toBeNull();
  } finally {
    auth.close();
  }
});
