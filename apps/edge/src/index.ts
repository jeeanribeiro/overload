import { matchMessageSchema } from '@overload/shared';
import { readBody } from './body';

export interface Env {
  WEB_ORIGIN: string;
  GAME_ORIGIN: string;
  EDGE_SECRET: string;
  MATCH_LIMITER: { limit: (options: { key: string }) => Promise<{ success: boolean }> };
}

// One destination is deliberate. The same process checks availability,
// creates a ticket and later consumes it on the direct Socket.IO connection.
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get('origin');
    if (!origin || origin !== env.WEB_ORIGIN) return new Response(null, { status: 403 });
    const headers = {
      'access-control-allow-origin': origin,
      'access-control-allow-methods': 'POST, GET, OPTIONS',
      'access-control-allow-headers': 'content-type',
      vary: 'Origin',
      'cache-control': 'no-store',
      'content-type': 'application/json',
    };
    const error = (status: number, message: string) =>
      new Response(JSON.stringify({ ok: false, error: message }), { status, headers });
    const path = new URL(request.url).pathname;
    if (path !== '/api/match' && path !== '/api/ranking') return error(404, 'Unknown endpoint.');
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method !== (path === '/api/match' ? 'POST' : 'GET'))
      return error(405, 'Unsupported method.');
    try {
      const destination = new URL(env.GAME_ORIGIN);
      if (
        !env.EDGE_SECRET ||
        env.EDGE_SECRET.length < 32 ||
        destination.origin !== env.GAME_ORIGIN ||
        (destination.protocol !== 'https:' && destination.hostname !== '127.0.0.1')
      ) {
        return error(503, 'Gateway not configured.');
      }
      const key = request.headers.get('cf-connecting-ip') ?? 'unknown';
      if (!(await env.MATCH_LIMITER.limit({ key })).success)
        return error(429, 'Too many requests. Please slow down.');
      let body: string | undefined;
      if (path === '/api/match') {
        if (request.headers.get('content-type')?.split(';')[0] !== 'application/json')
          return error(415, 'Expected JSON.');
        const payload = matchMessageSchema.safeParse(await readBody(request));
        if (!payload.success) return error(400, 'Invalid pilot, room code or session.');
        body = JSON.stringify(payload.data);
      }
      const response = await fetch(new URL(path, destination), {
        method: request.method,
        headers: {
          'x-overload-gateway': env.EDGE_SECRET,
          'x-overload-client': key,
          'content-type': 'application/json',
        },
        redirect: 'manual',
        body,
        signal: AbortSignal.timeout(6000),
      });
      if (
        (response.status >= 300 && response.status < 400) ||
        !response.headers.get('content-type')?.includes('application/json')
      )
        return error(502, 'Unexpected server response.');
      return new Response(response.body, { status: response.status, headers });
    } catch {
      return error(503, 'The game server is unavailable. Please try again.');
    }
  },
};
