import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, afterAll, describe, it, expect } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import type { Outcome } from '../src/records';

const a = '10000000-0000-4000-8000-000000000001';
const b = '10000000-0000-4000-8000-000000000002';
const sid = randomUUID();
const roster: Outcome['results'] = [a, b].map((userId, i) => ({
  id: randomUUID(),
  userId,
  nickname: i ? 'Bob' : 'Ada',
  skin: i,
  bot: false,
  abandoned: false,
  place: i + 1,
  survivalTicks: 1250,
  transfers: 3,
  colorIndex: i,
}));

const db = new PGlite();
const read = (file: string) => readFile(new URL(file, import.meta.url), 'utf8');
const record = (game: string, results = roster) =>
  db.query<{ saved: boolean }>('select overload.finish_match($1::uuid,0,false,$2::jsonb) saved', [
    game,
    JSON.stringify(results),
  ]);
const membership = (room: string | null) =>
  db.query('select overload.set_membership($1,$2,$3)', [sid, a, room]);

async function role(
  name: 'authenticated' | 'anon' | 'overload_game',
  userId = a,
  topic = 'room:ABCD',
) {
  await db.exec('reset role; set role ' + name);
  await db.query(
    "select set_config('request.jwt.claim.sub',$1,false),set_config('realtime.topic',$2,false)",
    [userId, topic],
  );
}

beforeAll(async () => {
  await db.exec(await read('./fixtures/standalone.sql'));
  await db.exec(await read('../../../supabase/migrations/20261217000100_overload.sql'));
});
beforeEach(async () => {
  await db.exec(
    'reset role; truncate overload.matches, overload.memberships, public.profiles, realtime.messages cascade',
  );
});
afterAll(async () => {
  await db.close();
});

describe('PostgreSQL migration and RLS', () => {
  it('applies a result exactly once, rolls back broken podiums and excludes bots and guests', async () => {
    await role('overload_game');
    const id = randomUUID();
    const invalid = roster.map((row) => ({ ...row, place: 1 }));
    await expect(record(id, invalid)).rejects.toThrow();
    expect((await record(id)).rows).toEqual([{ saved: true }]);
    expect((await record(id)).rows).toEqual([{ saved: false }]);
    for (const bot of [true, false]) {
      await record(randomUUID(), [roster[0]!, { ...roster[1]!, userId: null, bot }]);
    }
    await expect(db.query('select * from overload.results')).rejects.toThrow(/permission denied/);
    expect(
      (await db.query('select nickname, wins, matches from public.leaderboard order by wins desc'))
        .rows,
    ).toEqual([
      { nickname: 'Ada', wins: 1, matches: 1 },
      { nickname: 'Bob', wins: 0, matches: 1 },
    ]);
    await db.exec('reset role');
    expect((await db.query('select count(*)::integer total from overload.results')).rows).toEqual([
      { total: 6 },
    ]);
  });

  it('lets two different users see only their own private profile and prevents score forgery', async () => {
    await role('overload_game');
    await record(randomUUID());
    for (const user of [a, b]) {
      await role('authenticated', user);
      expect((await db.query('select user_id from public.profiles')).rows).toEqual([
        { user_id: user },
      ]);
      await expect(db.query('update public.leaderboard set wins=99')).rejects.toThrow(
        /permission denied/,
      );
      await expect(db.query('select * from overload.results')).rejects.toThrow(/permission denied/);
      await expect(db.query('update overload.results set place=2')).rejects.toThrow(
        /permission denied/,
      );
      await expect(record(randomUUID())).rejects.toThrow(/permission denied/);
      await expect(membership('ABCD')).rejects.toThrow(/permission denied/);
    }
    await role('anon');
    expect((await db.query('select * from public.leaderboard')).rows).toHaveLength(2);
    await expect(db.query('select user_id from public.profiles')).rejects.toThrow(
      /permission denied/,
    );
    await expect(record(randomUUID())).rejects.toThrow(/permission denied/);
  });

  it('restricts Realtime to signed-in room members and presence messages', async () => {
    const publish = () => db.query("insert into realtime.messages values ('presence')");
    await role('overload_game');
    await membership('ABCD');
    await role('authenticated', a);
    await publish();
    await expect(db.query("insert into realtime.messages values ('broadcast')")).rejects.toThrow(
      /row.level security/,
    );
    expect((await db.query('select * from realtime.messages')).rows).toHaveLength(1);
    await role('authenticated', b);
    await expect(publish()).rejects.toThrow(/row.level security/);
    expect((await db.query('select * from realtime.messages')).rows).toHaveLength(0);
    await role('authenticated', a, 'room:OTHER');
    await expect(publish()).rejects.toThrow(/row.level security/);
    await role('overload_game');
    await membership(null);
    await role('authenticated', a);
    await expect(publish()).rejects.toThrow(/row.level security/);
  });
});
