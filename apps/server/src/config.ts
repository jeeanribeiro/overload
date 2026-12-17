import { z } from 'zod';
import { supabaseVerifier } from './join';
import { PostgresRecords } from './postgres';
import type { GameServerOptions } from './server';

const origin = z.url().refine((value) => {
  const url = new URL(value);
  return (
    value === url.origin &&
    (url.protocol === 'https:' ||
      (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
  );
});

const shared = z.object({
  PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  HOST: z.string().optional(),
  WEB_DIST: z.string().optional(),
  WEB_ORIGIN: origin.optional(),
  OVERLOAD_MODE: z.enum(['simple', 'connected']).default('simple'),
});

const connected = z.object({
  WEB_ORIGIN: origin,
  GAME_ORIGIN: origin,
  SUPABASE_URL: origin,
  SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
  EDGE_SECRET: z.string().min(32),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
});

// Environment variables from an unrelated app must never silently enable writes.
export function serverOptions(env: NodeJS.ProcessEnv, webDistPath: string): GameServerOptions {
  const parsed = shared.safeParse(env);
  if (!parsed.success)
    throw Error('Check PORT, OVERLOAD_MODE and WEB_ORIGIN. Origins must exclude trailing slashes.');
  const local: GameServerOptions = {
    port: parsed.data.PORT,
    host: parsed.data.HOST,
    webDistPath: parsed.data.WEB_DIST ?? webDistPath,
    webOrigin: parsed.data.WEB_ORIGIN,
  };
  if (parsed.data.OVERLOAD_MODE === 'simple') return local;
  const service = connected.safeParse(env);
  if (!service.success) {
    const fields = service.error.issues.map((issue) => issue.path.join('.')).join(', ');
    throw Error('Invalid connected configuration. Check ' + fields);
  }
  const settings = service.data;
  return {
    ...local,
    gameOrigin: settings.GAME_ORIGIN,
    edgeSecret: settings.EDGE_SECRET,
    verify: supabaseVerifier(settings.SUPABASE_URL, settings.SUPABASE_PUBLISHABLE_KEY),
    records: new PostgresRecords(settings.DATABASE_URL),
  };
}
