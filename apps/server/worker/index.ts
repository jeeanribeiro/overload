import { DurableObject } from 'cloudflare:workers';
import { Server } from 'socket.io';
import { readBody } from '../../edge/src/body';
import { Admissions } from '../src/join';
import { attachGame, requestTicket } from '../src/realtime';
import { RecordWriter, SessionRecords } from '../src/records';
import type { GameServer } from '../src/room';
import { RoomManager } from '../src/roomManager';
import { createTransport } from './transport';

interface Env {
  ARENA: DurableObjectNamespace<Arena>;
  ASSETS: Fetcher;
}

function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
}
function error(status: number, message: string) {
  return json({ ok: false, error: message }, status);
}

// The live guest edition has a single owner for tickets, matches and session scores.
// A standard WebSocket keeps the clock alive until the last seat expires.
export class Arena extends DurableObject<Env> {
  private readonly gate = new Admissions();
  private readonly records = new RecordWriter(new SessionRecords());
  private readonly rooms = new RoomManager(this.records);
  private readonly upgrade: (req: Request) => Response;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const io: GameServer = new Server({
      serveClient: false,
      connectTimeout: 10000,
      maxHttpBufferSize: 8192,
    });
    attachGame(io, this.gate, this.rooms);
    this.upgrade = createTransport(io);
  }

  override async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path === '/healthz') return json({ ok: true });
    if (!this.gate.allow(request.headers.get('cf-connecting-ip') ?? 'unknown'))
      return error(429, 'Too many requests. Please slow down.');
    if (path.startsWith('/socket.io')) return this.upgrade(request);
    if (path === '/api/ranking' && request.method === 'GET')
      return json(await this.records.ranking());
    if (path === '/api/match' && request.method === 'POST') {
      if (
        request.headers.get('content-type')?.split(';')[0] !== 'application/json' ||
        request.headers.has('content-encoding')
      )
        return error(415, 'Expected JSON.');
      const payload = await readBody(request).catch(() => null);
      const result = await requestTicket(payload, this.gate, this.rooms);
      return json(result.body, result.status);
    }
    return error(404, 'Unknown endpoint.');
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { origin, pathname: path } = new URL(request.url);
    if (
      path === '/healthz' ||
      path === '/api/match' ||
      path === '/api/ranking' ||
      /^\/socket\.io\/?$/.test(path)
    ) {
      const from = request.headers.get('origin');
      if (from !== null && from !== origin) return error(403, 'Access denied.');
      const arena = env.ARENA.getByName('overload-v1', { locationHint: 'sam' });
      return arena.fetch(request);
    }
    if (path === '/api' || path.startsWith('/api/')) return error(404, 'Unknown endpoint.');
    // The prerendered index uses relative asset paths. The fallback has absolute
    // paths, so it also loads correctly when a friend opens a nested invitation.
    if (
      (request.method === 'GET' || request.method === 'HEAD') &&
      (path === '/' || path === '/ranking' || /^\/room\/[^/]+\/?$/.test(path))
    ) {
      const app = await env.ASSETS.fetch(new URL('/200.html', origin));
      if (!app.ok) return app;
      const page = new Response(request.method === 'HEAD' ? null : app.body, {
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-cache',
          'x-content-type-options': 'nosniff',
          'referrer-policy': 'same-origin',
        },
      });
      if (request.method === 'HEAD') return page;
      return new HTMLRewriter()
        .on('head', {
          element(el) {
            el.append('<meta property="og:image" content="' + origin + '/cover.png">', {
              html: true,
            });
          },
        })
        .transform(page);
    }
    return new Response('Not found', { status: 404 });
  },
} satisfies ExportedHandler<Env>;
