import { io } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import type {
  ServerToClientEvents,
  ClientToServerEvents,
  JoinResult,
  MatchResult,
  MatchMessage,
  Snapshot,
  InputMessage,
  CommandResult,
} from '@overload/shared';

type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
export type Identity = Extract<JoinResult, { ok: true }>;
export const entry =
  (import.meta.env.VITE_MATCH_URL as string | undefined)?.replace(/\/$/, '') ?? '';
type Hooks = {
  joined: (identity: Identity) => void;
  snapshot: (snapshot: Snapshot) => void;
  rtt: (ms: number) => void;
  status: (state: 'connecting' | 'reconnecting' | 'online' | 'offline', error?: string) => void;
};

/** Reconnect through the entry service, always with a fresh one-use ticket. A
 * generation owns a single socket, an abortable fetch and at most one retry. */
export class Connection {
  private socket?: GameSocket;
  private request?: AbortController;
  private retry?: ReturnType<typeof setTimeout>;
  private ping?: ReturnType<typeof setInterval>;
  private generation = 0;
  private identity?: Identity;
  private disposed = false;
  private delayed = new Set<ReturnType<typeof setTimeout>>();
  latency = 0;
  constructor(private readonly hooks: Hooks) {}
  private later(ms: number, fn: () => void) {
    if (!ms) {
      fn();
      return;
    }
    if (this.delayed.size >= 64) return;
    const t = setTimeout(() => {
      this.delayed.delete(t);
      fn();
    }, ms);
    this.delayed.add(t);
  }
  private clear() {
    this.generation++;
    this.request?.abort();
    clearTimeout(this.retry);
    clearInterval(this.ping);
    for (const t of this.delayed) clearTimeout(t);
    this.delayed.clear();
    this.socket?.removeAllListeners();
    this.socket?.disconnect();
    this.socket = undefined;
  }
  async open(message: MatchMessage, attempt = 0): Promise<void> {
    if (this.disposed) return;
    this.clear();
    const generation = this.generation;
    const valid = () => this.generation === generation && !this.disposed;
    const controller = (this.request = new AbortController());
    const resume = message.mode === 'resume';
    this.hooks.status(resume ? 'reconnecting' : 'connecting');
    const failed = (description: string) => {
      if (!valid()) return;
      this.clear();
      if (resume && attempt < 4) {
        this.retry = setTimeout(
          () => {
            void this.open(message, attempt + 1);
          },
          300 * 2 ** attempt,
        );
      } else this.hooks.status('offline', description);
    };
    const timer = setTimeout(() => controller.abort(), resume ? 2500 : 8000);
    try {
      const response = await fetch(entry + '/api/match', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(message),
        signal: controller.signal,
      });
      const result = (await response.json()) as MatchResult;
      if (!valid()) return;
      if (!result.ok) {
        failed(result.error);
        return;
      }
      const socket: GameSocket = io(result.url || location.origin, {
        autoConnect: false,
        reconnection: false,
        forceNew: true,
        timeout: resume ? 2500 : 7000,
        transports: ['websocket'],
      });
      this.socket = socket;
      socket.once('connect_error', () =>
        failed('Could not reach the arena. Check your connection and try again.'),
      );
      let joined = false;
      let lastFrame = performance.now();
      socket.on('snapshot', (s) => {
        if (!valid() || !joined) return;
        if (s.v !== 1) {
          this.clear();
          this.hooks.status(
            'offline',
            'This arena uses a different game version. Reload to update.',
          );
          return;
        }
        lastFrame = performance.now();
        if (s.players.some((p) => !p.bot && p.id !== this.identity?.selfId)) this.latency = 0;
        this.later(this.latency / 2, () => this.hooks.snapshot(s));
      });
      socket.once('connect', () => {
        socket.timeout(4000).emit('join', { v: 1, ticket: result.ticket }, (err, reply) => {
          if (!valid()) return;
          if (err || !reply) {
            failed('The room did not respond in time.');
            return;
          }
          if (!reply.ok) {
            failed(reply.error);
            return;
          }
          joined = true;
          lastFrame = performance.now();
          this.identity = reply;
          this.hooks.joined(reply);
          this.hooks.status('online');
          const ping = () => {
            const start = performance.now();
            // Socket.IO may still be waiting for a transport heartbeat. Resume
            // while the seat is leased if the authoritative stream has stalled.
            if (start - lastFrame > 4500 && !document.hidden) {
              socket.disconnect();
              return;
            }
            this.later(this.latency / 2, () =>
              socket.timeout(3000).emit('ping', (err) => {
                if (valid() && !err)
                  this.later(this.latency / 2, () => this.hooks.rtt(performance.now() - start));
              }),
            );
          };
          ping();
          this.ping = setInterval(ping, 1000);
        });
      });
      socket.once('disconnect', () => {
        if (!valid()) return;
        const who = this.identity;
        if (!joined || !who) {
          failed('Connection lost while joining.');
          return;
        }
        void this.open({
          ...message,
          mode: 'resume',
          resumeToken: who.resumeToken,
          roomCode: who.roomCode,
        });
      });
      socket.connect();
    } catch {
      failed(
        controller.signal.aborted
          ? 'The arena took too long to respond.'
          : 'Matchmaking is unavailable. Check your connection.',
      );
    } finally {
      clearTimeout(timer);
    }
  }
  input(input: InputMessage) {
    this.later(this.latency / 2, () => this.socket?.volatile.emit('input', input));
  }
  async command(
    cmd: { bots: number } | { nickname: string; skin: number },
  ): Promise<CommandResult> {
    const socket = this.socket;
    if (socket?.connected) {
      try {
        if ('bots' in cmd)
          return (await socket
            .timeout(3500)
            .emitWithAck('start', { v: 1, ...cmd })) as CommandResult;
        return (await socket
          .timeout(3500)
          .emitWithAck('profile', { v: 1, ...cmd })) as CommandResult;
      } catch {
        return { ok: false, error: 'The room did not acknowledge your change.' };
      }
    }
    return { ok: false, error: 'Reconnect before trying again.' };
  }
  dispose(leave = true) {
    if (this.disposed) return;
    this.disposed = true;
    if (leave && this.socket?.connected) this.socket.emit('leave', () => {});
    this.clear();
  }
}
