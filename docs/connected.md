# Connected mode

One Node process owns every live room. The Worker authenticates the HTTP route to that process. The browser opens its WebSocket directly to the same owner. Supabase handles optional identity, lobby presence and changes to the public leaderboard. An offline database cannot stall a simulation tick.

For a guest game, leave all service variables unset and use the [quickstart](../README.md). The in-memory board counts human players, including practice games, for the lifetime of this process. A new guest session receives a new identity.

## Configuration

Use exact origins without paths or trailing slashes. Production connections use HTTPS and WSS. The local example uses loopback addresses.

| Location         | Settings                                                                                                                                                                                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Static web build | `VITE_MATCH_URL` is the Worker origin. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` for Auth and Realtime.                                                                                                                                     |
| Worker           | Set `WEB_ORIGIN` to the web origin and `GAME_ORIGIN` to Node in [wrangler.toml](../apps/edge/wrangler.toml). Pick an unused rate limit namespace. Store `EDGE_SECRET` as a [Worker secret](https://developers.cloudflare.com/workers/configuration/secrets/). |
| Node             | Start from the [example](../apps/server/.env.example). Set `OVERLOAD_MODE=connected`, the same two origins and secret, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` and `DATABASE_URL`. Keep the database URL and gateway secret out of the web build.          |

Generate a random shared secret locally with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`. Rotate it on the Worker and Node together. Redact request bodies, secrets, login links and authorization headers from logs.

## Database and identity

1. Use a dedicated Supabase project with email sign-in enabled. Configure the Auth site URL and redirect allowlist for the web origin. Review the [local development guide](https://supabase.com/docs/guides/local-development/cli/getting-started) for a Docker-based test stack.
2. Apply the [versioned migration](../supabase/migrations/20261217000100_overload.sql) as the migration owner. It expects the Supabase Auth and Realtime schemas. Expose only `public` to the Data API. The standalone SQL fixture under `apps/server/test/fixtures` belongs exclusively to the embedded test database.
3. Create a dedicated PostgreSQL login and grant it membership in `overload_game`. Use a generated database password via an interactive administrative session, for example `\password overload_node` in psql.

```sql
create role overload_node login inherit;
grant overload_game to overload_node;
```

4. Give Node a [direct or session-pooled connection](https://supabase.com/docs/guides/database/connecting-to-postgres) for that login, using `sslmode=verify-full` and the provider's CA as needed. The pool holds at most four connections. The runtime role can read the board and call two stored functions. Keep schema privileges and the migration owner separate.
5. Check that `public.leaderboard` belongs to the `supabase_realtime` publication. Review existing policies for permissive grants. The leaderboard uses a public Postgres Changes subscription. The [private channel policies](https://supabase.com/docs/guides/realtime/authorization) allow Presence only for the authenticated user's active lobby lease.

## Run locally with services

- With Docker running, start a fresh stack from the repository root using `supabase start`. Check the local endpoints with `supabase status` and confirm the migration was applied. Use the local mail viewer for magic links.
- Build once with `pnpm build`. Set the Node variables in `apps/server/.env` using `WEB_ORIGIN=http://127.0.0.1:5173`, `GAME_ORIGIN=http://127.0.0.1:3000` and the local Supabase project. In a terminal at the repository root run `node --env-file=apps/server/.env apps/server/dist/index.js`.
- Create an ignored `apps/edge/.dev.vars` with the same `EDGE_SECRET`. From `apps/edge`, run the following command. Rebuild the edge bundle when editing the Worker source.

```bash
pnpm dlx wrangler@4.175.0 dev --local --ip 127.0.0.1 --port 8787 --var GAME_ORIGIN:http://127.0.0.1:3000 --var WEB_ORIGIN:http://127.0.0.1:5173
```

- In `apps/web/.env.local`, set `VITE_MATCH_URL=http://127.0.0.1:8787` and the two public Supabase values. From the root run `pnpm --filter @overload/web dev --host 127.0.0.1` and open `http://127.0.0.1:5173`.
- Sign in with distinct test accounts in isolated browser profiles. Invite the second account to a new room. Verify presence, play a duel without bots, compare both podiums, then check the board from a third profile. Confirm practice games cannot change those counters. Disconnect one tab during play and check that it resumes the same seat. Repeat with the presence service offline.

## Boundaries and recovery

- `POST /api/match` accepts version 1 of [the match schema](../packages/shared/src/protocol.ts). The [Worker](../apps/edge/src/index.ts) checks origin, size, rate and shape. Node verifies any supplied access token using the Supabase Auth user endpoint. It checks capacity twice, at ticket issuance and redemption. Each 256-bit ticket expires after 15 seconds and can be used once. The room code can be shared. The resume credential stays with its owner and rotates on reconnect.
- Node simulates each room for up to eight players and eight spectators. An explicit exit drops the seat. A broken connection starts a 12-second grace period. The core moves immediately on disconnect. A duel can finish by forfeit during that window. The last expired or vacated human seat releases the room timer, bots and input queues.
- Lobby membership renews every minute and expires after two minutes. Starting or leaving requests revocation. Realtime caches permissions for a connection, so use presence for an online count only. Socket.IO snapshots remain authoritative for membership, input, gameplay and results.
- After the podium, a bounded queue submits one transaction per match. The match UUID guards against duplicate scoring. Two retries cover brief outages. Prolonged outages, queue overflow or process termination can lose pending writes. Monitor server error logs. Durable match history and active rooms have different lifetimes.
- A match is ranked when every competitor is a verified human. A guest or bot makes the entire match practice. An abandoned seat records a loss. A canceled countdown produces no result. The public board exposes a generated pilot ID, nickname, skin and aggregate record. The `GET /api/ranking` endpoint returns the top 50 names with wins and matches. Account owners alone can read their private profile. Guests and bots have no account linkage.
- To roll back services, drain active rooms and restore the previous matching web, Worker and Node versions. A fresh guest-only build with the three Vite values removed and Node in simple mode can run without a database. Preserve stored results and review any schema downgrade separately.

## Local verification

```bash
pnpm exec vitest run apps/server/test/database.test.ts apps/server/test/gateway.test.ts apps/server/test/integration.test.ts
pnpm --filter @overload/server soak
```

The tests apply the real migration to embedded PostgreSQL via PGlite. They supply local stand-ins for Supabase's Auth and Realtime SQL interfaces, a local Auth HTTP endpoint and a test rate limiter. The room tests use real sockets on ephemeral ports. The soak runs five full eight-pilot matches on loopback. A hosted rollout still needs verification of email delivery, live Realtime authorization, actual database TLS, proxy routing, CORS and WebSocket upgrades.

### Eight-pilot soak

On Windows with Node 24.13.1 and an Intel Core i9-13900KS, the [driver](../apps/server/scripts/soak.ts) and server ran in one process. The first match used eight scripted WebSocket clients. Each subsequent match used one client and seven server bots. All five matches reached the podium in 76.20–76.21 seconds from the first countdown snapshot. Each host received 1,525 snapshots. Tick deltas over elapsed time measured 59.99–60.00 Hz. The 95th percentile of intervals between host snapshots ranged from 63.0 to 63.5 ms, with a 64.2 ms maximum across all five runs.

After each exit, the process had zero rooms, zero active sockets, zero timeout handles and one server connection listener. The heap after forced garbage collection measured 18.3 MiB at startup and 21.5, 22.2, 22.4, 22.4 and 22.4 MiB across the five exits. These measurements cover loopback transport and server simulation. Browser rendering and internet latency require separate measurements.
