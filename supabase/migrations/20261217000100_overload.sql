-- Run with the migration owner on a Supabase database. Keep overload outside
-- the PostgREST exposed schemas. The Node login only inherits overload_game.
begin;
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'overload_game') then
    create role overload_game nologin;
  end if;
end;
$$;

create schema overload;
revoke all on schema overload from public, anon, authenticated;
grant usage on schema overload to overload_game, authenticated;
grant usage on schema public to overload_game;

-- Owners can retrieve their last pilot. The public board receives a separate
-- random profile ID and never exposes the Auth UUID or connection identifier.
create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  public_id uuid not null unique default gen_random_uuid(),
  nickname text not null check (char_length(trim(nickname)) between 1 and 16),
  skin smallint not null check (skin between 0 and 2)
);

create table public.leaderboard (
  id uuid primary key references public.profiles(public_id) on delete cascade,
  nickname text not null check (char_length(trim(nickname)) between 1 and 16),
  skin smallint not null check (skin between 0 and 2),
  wins integer not null check (wins >= 0),
  matches integer not null check (matches > 0 and wins <= matches)
);
create index leaderboard_top on public.leaderboard (wins desc, matches desc, id);

create table overload.matches (
  id uuid primary key,
  seed integer not null,
  is_public boolean not null,
  competitive boolean not null,
  finished_at timestamptz not null default now()
);
create index recent_matches on overload.matches (finished_at desc);

create table overload.results (
  match_id uuid references overload.matches(id) on delete cascade,
  seat text check (char_length(seat) between 1 and 64),
  user_id uuid references auth.users(id) on delete set null,
  bot boolean not null,
  abandoned boolean not null,
  place smallint not null check (place between 1 and 8),
  survived_ticks integer not null check (survived_ticks >= 0),
  transfers integer not null check (transfers >= 0),
  primary key (match_id, seat),
  unique (match_id, place),
  unique (match_id, user_id),
  check (not bot or user_id is null),
  check (place <> 1 or not abandoned)
);
create index results_by_player on overload.results (user_id, match_id) where user_id is not null;

create table overload.memberships (
  session_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  room text not null check (room ~ '^[A-Z]{4}$'),
  expires timestamptz not null
);
create index membership_access on overload.memberships (user_id, room);
create index membership_expiry on overload.memberships (expires);

alter table public.profiles enable row level security;
alter table public.leaderboard enable row level security;
alter table overload.matches enable row level security;
alter table overload.results enable row level security;
alter table overload.memberships enable row level security;
revoke all on public.profiles, public.leaderboard from public, anon, authenticated;
revoke all on all tables in schema overload from public, anon, authenticated, overload_game;
grant select on public.leaderboard to anon, authenticated, overload_game;
grant select on public.profiles to authenticated;
create policy read_board on public.leaderboard for select to anon, authenticated, overload_game using (true);
create policy read_own_pilot on public.profiles for select to authenticated using (user_id = (select auth.uid()));

-- The primary key is the idempotency gate. A failed row or invalid placement
-- rolls back the entire statement, including the gate and any prior increments.
create function overload.finish_match(game uuid, game_seed integer, is_open boolean, roster jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  total integer := jsonb_array_length(roster);
  ranked boolean;
  player record;
  profile_key uuid;
begin
  if total is null or total not between 2 and 8 then
    raise exception 'Invalid roster size';
  end if;
  select bool_and(r."userId" is not null and not r.bot)
    into ranked
    from jsonb_to_recordset(roster) as r("userId" uuid, bot boolean);
  insert into overload.matches (id, seed, is_public, competitive)
    values (game, game_seed, is_open, ranked)
    on conflict (id) do nothing;
  if not found then return false; end if;

  for player in
    select * from jsonb_to_recordset(roster) as r(
      id text, "userId" uuid, nickname text, skin smallint, bot boolean,
      abandoned boolean, place smallint, "survivalTicks" integer, transfers integer
    ) order by "userId", place
  loop
    if player.place > total then raise exception 'Invalid placement'; end if;
    insert into overload.results (match_id, seat, user_id, bot, abandoned, place, survived_ticks, transfers)
      values (game, player.id, player."userId", player.bot, player.abandoned, player.place,
              player."survivalTicks", player.transfers);

    if player."userId" is not null then
      insert into public.profiles (user_id, nickname, skin)
        values (player."userId", player.nickname, player.skin)
        on conflict (user_id) do update set nickname = excluded.nickname, skin = excluded.skin
        returning public_id into profile_key;

      if ranked then
        insert into public.leaderboard as board (id, nickname, skin, wins, matches)
          values (profile_key, player.nickname, player.skin, (player.place = 1)::integer, 1)
          on conflict (id) do update set
            nickname = excluded.nickname, skin = excluded.skin,
            wins = board.wins + excluded.wins, matches = board.matches + 1;
      end if;
    end if;
  end loop;
  return true;
end;
$$;

create function overload.set_membership(sid uuid, member_id uuid, code text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from overload.memberships where expires <= now() or session_id = sid;
  if code is not null then
    insert into overload.memberships values (sid, member_id, code, now() + interval '2 minutes');
  end if;
end;
$$;

create function overload.in_lobby()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from overload.memberships
    where user_id = (select auth.uid()) and 'room:' || room = (select realtime.topic()) and expires > now()
  );
$$;

revoke all on all functions in schema overload from public, anon, authenticated;
grant execute on function overload.finish_match(uuid,integer,boolean,jsonb) to overload_game;
grant execute on function overload.set_membership(uuid,uuid,text) to overload_game;
grant execute on function overload.in_lobby() to authenticated;
create policy read_room_presence on realtime.messages for select to authenticated
  using (extension = 'presence' and (select overload.in_lobby()));
create policy share_room_presence on realtime.messages for insert to authenticated
  with check (extension = 'presence' and (select overload.in_lobby()));

-- Self-hosted PostgreSQL tests can run without a logical replication slot.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'leaderboard'
     ) then
    alter publication supabase_realtime add table public.leaderboard;
  end if;
end;
$$;
commit;
