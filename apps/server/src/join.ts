import { randomBytes } from 'node:crypto';
import type { MatchMessage } from '@overload/shared';
import { z } from 'zod';
import { TokenBucket } from './rateLimit';

export type Intent = Omit<MatchMessage, 'accessToken'> & { userId: string | null };
export type Verify = (token: string) => Promise<string | null>;

export const makeSecret = () => randomBytes(32).toString('base64url');

export function supabaseVerifier(url: string, key: string): Verify {
  return async (token) => {
    const response = await fetch(new URL('/auth/v1/user', url), {
      headers: { apikey: key, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(3500),
      redirect: 'error',
    });
    if (!response.ok) return null;
    const user = z
      .object({ id: z.uuid(), is_anonymous: z.boolean().optional() })
      .safeParse(await response.json());
    return user.success && !user.data.is_anonymous ? user.data.id : null;
  };
}

// Tickets live on the room owner. An opaque, single-use key is the only thing
// returned to the browser. Bearer credentials never travel in the Socket.IO URL.
export class Admissions {
  private readonly tickets = new Map<string, { intent: Intent; expires: number }>();
  private readonly limits = new Map<string, TokenBucket>();

  allow(address: string): boolean {
    let bucket = this.limits.get(address);
    if (!bucket) {
      if (this.limits.size >= 2048) this.limits.delete(this.limits.keys().next().value ?? '');
      bucket = new TokenBucket(48, 3);
      this.limits.set(address, bucket);
    }
    return bucket.tryRemove();
  }

  issue(intent: Intent, now = Date.now()): string | null {
    for (const [token, entry] of this.tickets) {
      if (entry.expires > now) break;
      this.tickets.delete(token);
    }
    if (this.tickets.size >= 4096) return null;
    const ticket = makeSecret();
    this.tickets.set(ticket, { intent, expires: now + 15000 });
    return ticket;
  }

  consume(ticket: string, now = Date.now()): Intent | null {
    const entry = this.tickets.get(ticket);
    this.tickets.delete(ticket);
    return entry && entry.expires > now ? entry.intent : null;
  }
}
