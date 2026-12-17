import { timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Server as HttpServer } from 'node:http';
import { resolve } from 'node:path';
import express from 'express';
import type { ErrorRequestHandler } from 'express';
import { Server } from 'socket.io';
import { Admissions } from './join';
import type { Verify } from './join';
import { attachGame, requestTicket } from './realtime';
import { RecordWriter, SessionRecords } from './records';
import type { Records } from './records';
import type { GameServer, RoomOptions } from './room';
import { RoomManager } from './roomManager';

export interface GameServerOptions extends RoomOptions {
  port: number;
  host?: string;
  webDistPath?: string | null;
  webOrigin?: string;
  gameOrigin?: string;
  edgeSecret?: string;
  verify?: Verify;
  records?: Records;
}

export interface RunningGameServer {
  port: number;
  httpServer: HttpServer;
  io: GameServer;
  manager: RoomManager;
  close: () => Promise<void>;
}

function validSecret(expected: string, given: string | undefined) {
  const buffer = Buffer.from(given ?? '');
  const key = Buffer.from(expected);
  return key.length === buffer.length && timingSafeEqual(buffer, key);
}

export async function createGameServer(options: GameServerOptions): Promise<RunningGameServer> {
  const app = express();
  app.disable('x-powered-by');
  const records = new RecordWriter(options.records ?? new SessionRecords());
  const manager = new RoomManager(records, options);
  const gate = new Admissions();
  const allowed = (origin?: string, host?: string) => {
    if (!origin) return true; // Native clients still require a single-use ticket.
    if (options.webOrigin) return origin === options.webOrigin;
    return !!host && (origin === `https://${host}` || origin === `http://${host}`);
  };
  app.get('/healthz', (_req, res) => {
    res.json({ ok: true });
  });
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (
      !allowed(req.headers.origin, req.headers.host) ||
      (options.edgeSecret && !validSecret(options.edgeSecret, req.get('x-overload-gateway')))
    ) {
      res.status(403).json({ ok: false, error: 'Access denied.' });
      return;
    }
    const address = (options.edgeSecret && req.get('x-overload-client')) || req.ip || 'unknown';
    if (!gate.allow(address)) {
      res.status(429).json({ ok: false, error: 'Too many requests. Please slow down.' });
      return;
    }
    next();
  });
  app.post('/api/match', express.json({ limit: '12kb', inflate: false }), async (req, res) => {
    const result = await requestTicket(req.body, gate, manager, options);
    res.status(result.status).json(result.body);
  });
  app.get('/api/ranking', async (_req, res) => {
    try {
      res.json(await records.ranking());
    } catch {
      res.status(503).json({ ok: false, error: 'Leaderboard unavailable.' });
    }
  });
  app.use('/api', (_req, res) => {
    res.status(404).json({ ok: false, error: 'Unknown endpoint.' });
  });
  const malformed: ErrorRequestHandler = (_err, _req, res, _next) => {
    res.status(400).json({ ok: false, error: 'Invalid request body.' });
  };
  app.use('/api', malformed);

  if (options.webDistPath && existsSync(options.webDistPath)) {
    const root = resolve(options.webDistPath);
    app.use(express.static(root));
    app.get(['/', '/room/:code', '/ranking'], (_req, res) => {
      res.sendFile(resolve(root, '200.html'));
    });
  }

  const httpServer = createServer(app);
  const io: GameServer = new Server(httpServer, {
    serveClient: false,
    maxHttpBufferSize: 8192,
    connectTimeout: 10000,
    allowRequest: (req, cb) => cb(null, allowed(req.headers.origin, req.headers.host)),
    cors: options.webOrigin ? { origin: options.webOrigin } : undefined,
  });

  attachGame(io, gate, manager);

  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(options.port, options.host ?? '0.0.0.0', () => {
      httpServer.removeListener('error', reject);
      resolve();
    });
  });
  const address = httpServer.address();
  if (!address || typeof address === 'string') throw new Error('No TCP listener.');
  return {
    port: address.port,
    httpServer,
    io,
    manager,
    close: async () => {
      manager.closeAll();
      io.disconnectSockets(true);
      await io.close();
      await records.close();
    },
  };
}
