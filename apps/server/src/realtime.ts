import {
  inputMessageSchema,
  joinMessageSchema,
  matchMessageSchema,
  profileMessageSchema,
  startMessageSchema,
} from '@overload/shared';
import type { MatchResult } from '@overload/shared';
import { INPUT_BUCKET_CAPACITY, INPUT_BUCKET_REFILL_PER_S, TokenBucket } from './rateLimit';
import type { Admissions } from './join';
import type { Verify } from './join';
import type { GameServer, Room } from './room';
import type { RoomManager } from './roomManager';

// Both hosts use the same admission checks, one-use tickets and socket handlers.
export async function requestTicket(
  body: unknown,
  gate: Admissions,
  manager: RoomManager,
  options: { verify?: Verify; gameOrigin?: string } = {},
): Promise<{ status: number; body: MatchResult }> {
  const parsed = matchMessageSchema.safeParse(body);
  if (!parsed.success) {
    return { status: 400, body: { ok: false, error: 'Invalid pilot, room code or session.' } };
  }
  const { accessToken, ...intent } = parsed.data;
  let userId: string | null = null;
  if (accessToken && intent.mode !== 'resume') {
    try {
      userId = (await options.verify?.(accessToken)) ?? null;
    } catch {
      return {
        status: 503,
        body: { ok: false, error: 'Login unavailable. Sign out to play as a guest.' },
      };
    }
    if (!userId) {
      return { status: 401, body: { ok: false, error: 'Sign in again or play as a guest.' } };
    }
  }
  const admission = { ...intent, userId };
  const error = manager.unavailable(admission);
  if (error) {
    return { status: 409, body: { ok: false, error } };
  }
  const ticket = gate.issue(admission);
  if (!ticket) {
    return { status: 503, body: { ok: false, error: 'Please try again in a moment.' } };
  }
  return { status: 200, body: { ok: true, ticket, url: options.gameOrigin ?? '' } };
}

export function attachGame(io: GameServer, gate: Admissions, manager: RoomManager) {
  io.on('connection', (socket) => {
    let member: { room: Room; id: string } | null = null;
    const inputBucket = new TokenBucket(INPUT_BUCKET_CAPACITY, INPUT_BUCKET_REFILL_PER_S);
    const commands = new TokenBucket(12, 3);
    const joinBucket = new TokenBucket(3, 0.5);
    const timeout = setTimeout(() => socket.disconnect(true), 12000);
    socket.on('join', (raw, ack) => {
      if (typeof ack !== 'function') return;
      if (member) {
        ack({ ok: false, error: 'Already in a room.' });
        return;
      }
      if (!joinBucket.tryRemove()) {
        ack({ ok: false, error: 'Too many attempts.' });
        return;
      }
      const parsed = joinMessageSchema.safeParse(raw);
      const intent = parsed.success && gate.consume(parsed.data.ticket);
      if (!intent) {
        ack({ ok: false, error: 'Invalid or expired ticket.' });
        return;
      }
      const target = manager.acquire(intent);
      if (typeof target === 'string') {
        ack({ ok: false, error: target });
        return;
      }
      const result = target.join(socket, intent);
      if (result.ok) {
        member = { room: target, id: result.selfId };
        clearTimeout(timeout);
      }
      ack(result);
    });
    socket.on('input', (raw) => {
      if (!member || !inputBucket.tryRemove()) return;
      const parsed = inputMessageSchema.safeParse(raw);
      if (parsed.success) member.room.queueInput(member.id, parsed.data);
    });
    socket.on('start', (raw, ack) => {
      if (typeof ack !== 'function' || !commands.tryRemove()) return;
      const parsed = startMessageSchema.safeParse(raw);
      ack(
        member && parsed.success
          ? member.room.start(member.id, parsed.data.bots)
          : { ok: false, error: 'Invalid start request.' },
      );
    });
    socket.on('profile', (raw, ack) => {
      if (typeof ack !== 'function' || !commands.tryRemove()) return;
      const parsed = profileMessageSchema.safeParse(raw);
      ack(
        member && parsed.success
          ? member.room.profile(member.id, parsed.data)
          : { ok: false, error: 'Invalid pilot.' },
      );
    });
    socket.on('ping', (ack) => {
      if (member && commands.tryRemove() && typeof ack === 'function') ack();
    });
    socket.on('leave', (ack) => {
      if (member) member.room.leave(member.id, socket, true);
      member = null;
      if (typeof ack === 'function') ack();
      socket.disconnect(true);
    });
    socket.on('disconnect', () => {
      clearTimeout(timeout);
      if (member) member.room.leave(member.id, socket, false);
      member = null;
    });
  });
}
