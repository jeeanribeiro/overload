# Hosting OVERLOAD

Start with one game process. It owns admission tickets, rooms, bot decisions and resume tokens in memory. A load balancer cannot send the HTTP ticket request and the WebSocket to different owners. Multiple regions need a room directory and explicit routing before they can share a deployment.

## Live guest game on Render

[Play OVERLOAD](https://overload.jeanribeiro.dev/) or [check the running server](https://overload.jeanribeiro.dev/healthz). This is one free Docker web service in Virginia. It serves the game and Socket.IO on one origin. There is no account or database requirement. A new process starts with empty rooms and standings.

The [Render URL](https://overload-wfeo.onrender.com/) remains available as a fallback. Both addresses reach the same game process. Open the game on the domain you want to share before copying an invitation. The room link uses the current browser origin.

To reproduce this deployment, choose **New Web Service** and **Public Git Repository** in Render. Use `https://github.com/jeeanribeiro/overload`, branch `main`, the repository root, Docker, one Free instance and `/healthz` as the health check. Leave the build and start command overrides empty. The container reads the port from the host and the server checks browser origins against the request host. If the proxy rewrites Host, set `WEB_ORIGIN` to the exact public HTTPS origin.

For a custom hostname, register it on the web service first. Add one DNS-only CNAME for the game subdomain pointing to the service hostname. Wait for Render to verify the domain and issue its certificate. Check `/healthz` and open a room invitation in a second browser before sharing the address. See [Render’s Cloudflare DNS guide](https://render.com/docs/configure-cloudflare-dns).

With the public Git URL, verify the live commit in the Render dashboard after pushing. Use **Manual Deploy** to deploy a new revision. Allow existing matches to finish before replacing the process. Follow [Render’s free service limits](https://render.com/docs/free) when planning a session. Open the link before your friends arrive so the service can wake up.

## Optional single-origin Workers deployment

The root [Wrangler configuration](../wrangler.toml) packages the static client and a single SQLite-backed Durable Object. It uses the shared room manager, Socket.IO and a [WebSocketPair transport](../apps/server/worker/transport.ts). The SQLite storage class supports the free plan. The session board remains in memory. South America is a placement hint.

Run `pnpm build` and `pnpm dlx wrangler@4.175.0 dev --local` from the repository root. Test a room and a reconnect on the address Wrangler prints. For a separate deployment, choose an unused name in the target account, check the account-wide [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) and [Durable Objects quotas](https://developers.cloudflare.com/durable-objects/platform/pricing/) and run `pnpm dlx wrangler@4.175.0 deploy --name YOUR_NAME`. A successful upload is insufficient to verify availability. Check the health endpoint and complete a duel. Error 1027 can affect the whole account when its daily request allowance is exhausted.

## One origin on Fly.io

Choose an available app name and an HTTPS origin under your control. The [Dockerfile](../Dockerfile) builds the workspace, [packages the production server](https://pnpm.io/10.x/cli/deploy) and copies the [static SvelteKit output](https://svelte.dev/docs/kit/adapter-static) into `/app/web`. The container runs as the Node user. There are no service credentials to inject for guest play.

1. Test locally from the repository root with a running Docker engine.

```sh
docker build -t overload:local .
docker run --rm -p 127.0.0.1:8080:8080 -e WEB_ORIGIN=http://127.0.0.1:8080 overload:local
```

2. Open [127.0.0.1:8080](http://127.0.0.1:8080) and run the checks below. Without Docker, use `pnpm install --frozen-lockfile`, `pnpm build` and `pnpm start`. The default Node port outside Docker is 3000.
3. For an approved rollout, select a Fly app with no other workload. Supply its name through `--app`. Set `WEB_ORIGIN` to the browser origin including the scheme and excluding a trailing slash. Use the exact address people will open. The [Fly configuration](../fly.toml) selects São Paulo, forces HTTPS and probes `/healthz`. Check capacity, pricing and the nearest region before provisioning.

```sh
fly deploy --app YOUR_APP --ha=false --env WEB_ORIGIN=https://YOUR_APP.fly.dev
fly status --app YOUR_APP
fly checks list --app YOUR_APP
```

4. Verify that exactly one machine serves traffic. The [auto-stop policy](https://fly.io/docs/launch/autostop-autostart/) allows zero warm machines. A cold start can exceed the browser's admission timeout. Retry after the health check turns green. For a scheduled demo, consider a warm machine after reviewing cost. A restart clears rooms and the session board.
5. Keep `PORT` aligned with `internal_port` (8080). The proxy must preserve WebSocket upgrades on `/socket.io/` and the host header. Serve the page over HTTPS and the socket over WSS. Cache fingerprinted assets only. Leave API responses, HTML and the version file uncached or revalidated. If a proxy shares a single source IP across visitors, check the admission rate limit under load before launch.

For a trusted LAN test, run the simple production build with `WEB_ORIGIN` unset and use the host's LAN address on both devices. Node listens on all interfaces by default. Bind `HOST=127.0.0.1` for a private preview. LAN access depends on the firewall. Clipboard APIs can be unavailable on plain HTTP, so a manual code and selectable link are provided.

## Static web, Worker, Node and Supabase

Use separate HTTPS origins such as `play.example.com`, `entry.example.com` and `game.example.com`. The names here are placeholders. Use isolated staging credentials and origins before promoting a release.

1. Back up the target database. Follow [Connected mode](connected.md) to configure Auth redirects, apply the versioned migration, grant the runtime role, enable leaderboard changes and verify lobby policies with two accounts.
2. Deploy one long-running Node instance using the same container. Set `OVERLOAD_MODE=connected` and the [server environment](../apps/server/.env.example) in its secret store. Keep `WEB_ORIGIN` pointed at the browser site. Set `GAME_ORIGIN` to the public Node origin. Both the Worker and browsers need network access to Node. Probe its public `/healthz`. Route visitors to the static web origin.
3. Run `pnpm --filter @overload/edge build`. Review [wrangler.toml](../apps/edge/wrangler.toml), choose a unique rate limit namespace and set the same two origins. In `apps/edge`, run `pnpm dlx wrangler@4.175.0 deploy --dry-run`. For an approved deployment, configure the matching `EDGE_SECRET` with Wrangler's secret store and deploy the Worker. Expose `POST /api/match`, `GET /api/ranking` and their preflight requests. CORS allows only the configured web origin.
4. For [Vercel](https://vercel.com/docs/monorepos), choose `apps/web` as root, include files outside the root, use Node 24 and the pinned pnpm, and use the **Other** static preset. Set the install command to `pnpm install --frozen-lockfile`, build command to `pnpm build` and output directory to `build`. Set [the three public Vite values](../apps/web/.env.example) before building. `VITE_MATCH_URL` is the Worker origin without a path. The [rewrites](../apps/web/vercel.json) serve `200.html` for direct room and ranking links.
5. The Worker checks the request and asks Node to issue a short-lived ticket. The browser presents it directly to the Socket.IO endpoint at `GAME_ORIGIN`. Only the static site belongs on Vercel. Neither the Worker nor a serverless function runs matches. Never expose database credentials, service role keys or the gateway secret to the browser.

## Release checks and rollback

- Expect JSON `{"ok":true}` at Node's `/healthz`. An unknown API path should fail without HTML. Health checks cover the HTTP process. Test sign-in, database writes and Realtime separately.
- Open a fresh profile. Play against bots, create a room, paste its link into a second profile and refresh it. Check the WebSocket upgrade, matching winner and rematch. Interrupt the network briefly to test seat recovery. Verify direct access to `/ranking`.
- In connected mode check a signed-in human duel, a practice match and an interrupted Realtime session. Only the duel should count. Verify that another origin cannot obtain a ticket through the Worker. Keep credentials and request bodies out of logs.
- Keep the previous image and matching web and Worker releases. Before replacing a process, pause new admissions at the gateway or reverse proxy and allow matches to finish. A restart invalidates live seats and tickets. Restore the previous compatible release set and repeat the checks. Review schema compatibility before changing the database. Preserve results and backups.
- For an emergency guest-only release, rebuild the web client without service variables and serve it from Node in simple mode. Make the change in persistence visible to players.
