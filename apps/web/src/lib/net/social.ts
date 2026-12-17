import type { SupabaseClient } from '@supabase/supabase-js';
import type { Ranking } from '@overload/shared';
import { entry } from './connection';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
export const connected = !!(url && key);
let pending: Promise<SupabaseClient> | undefined;
function client() {
  if (!url || !key) throw Error('Accounts are unavailable on this server.');
  return (pending ??= import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(url, key),
  ));
}

export async function readProfile() {
  if (!connected) return null;
  const { data } = await (
    await client()
  )
    .from('profiles')
    .select('nickname,skin')
    .maybeSingle<{ nickname: string; skin: number }>();
  return data;
}

export async function signIn(email: string) {
  const { error } = await (
    await client()
  ).auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin } });
  if (error) throw error;
}
export async function signOut() {
  const { error } = await (await client()).auth.signOut({ scope: 'local' });
  if (error) throw error;
}
export function observeAccount(signal: AbortSignal, update: (token: string | undefined) => void) {
  if (connected)
    void client()
      .then((db) => {
        if (signal.aborted) return;
        const { data } = db.auth.onAuthStateChange((_, session) => update(session?.access_token));
        signal.addEventListener('abort', () => data.subscription.unsubscribe(), { once: true });
      })
      .catch(() => update(undefined));
}

export function observeRanking(signal: AbortSignal, update: (value: Ranking | null) => void) {
  let active = false;
  async function refresh() {
    if (active || signal.aborted) return;
    active = true;
    try {
      const response = await fetch(entry + '/api/ranking', {
        signal: AbortSignal.any([signal, AbortSignal.timeout(7000)]),
      });
      if (!response.ok) throw Error();
      const result = (await response.json()) as Ranking;
      if (!signal.aborted) update(result);
    } catch {
      if (!signal.aborted) update(null);
    } finally {
      active = false;
    }
  }
  void refresh();
  if (!connected) return;
  void client()
    .then((db) => {
      if (signal.aborted) return;
      const channel = db
        .channel('public-leaderboard')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'leaderboard' }, () => {
          void refresh();
        })
        .subscribe();
      signal.addEventListener(
        'abort',
        () => {
          void db.removeChannel(channel);
        },
        { once: true },
      );
    })
    .catch(() => {
      /* An HTTP snapshot is usable on its own. */
    });
}

export async function observeLobby(
  code: string,
  signal: AbortSignal,
  update: (count: number | null) => void,
) {
  if (!connected) return;
  try {
    const db = await client();
    await db.realtime.setAuth();
    for (const delay of [0, 1000, 2000, 4000]) {
      if (signal.aborted) return;
      if (delay)
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, delay);
          signal.addEventListener(
            'abort',
            () => {
              clearTimeout(timer);
              resolve();
            },
            { once: true },
          );
        });
      if (signal.aborted) return;
      const channel = db.channel('room:' + code, { config: { private: true } });
      const ready = await new Promise<boolean>((resolve) => {
        signal.addEventListener(
          'abort',
          () => {
            void db.removeChannel(channel);
            resolve(false);
          },
          { once: true },
        );
        channel
          .on('presence', { event: 'sync' }, () => {
            if (!signal.aborted) update(Object.keys(channel.presenceState()).length);
          })
          .subscribe((status) => {
            if (String(status) === 'SUBSCRIBED')
              void channel
                .track({ online: true })
                .then((status) => resolve(status === 'ok'))
                .catch(() => resolve(false));
            else if (!signal.aborted) {
              update(null);
              resolve(false);
            }
          });
      });
      if (ready || signal.aborted) return;
      await db.removeChannel(channel);
    }
  } catch {
    if (!signal.aborted) update(null);
  }
}
