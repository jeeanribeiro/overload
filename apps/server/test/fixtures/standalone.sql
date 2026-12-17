-- Local stand-ins for Supabase interfaces in the embedded PostgreSQL tests.
-- Never load this file into a Supabase project.
create role anon nologin;
create role authenticated nologin;
create schema auth;
create schema realtime;
grant usage on schema realtime, auth to anon, authenticated;
create table auth.users (id uuid primary key);
create table realtime.messages (extension text);
alter table realtime.messages enable row level security;
grant select,insert on realtime.messages to authenticated;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid;
$$;
create function realtime.topic() returns text language sql stable as $$
  select current_setting('realtime.topic',true);
$$;
insert into auth.users values
  ('10000000-0000-4000-8000-000000000001'),
  ('10000000-0000-4000-8000-000000000002');
