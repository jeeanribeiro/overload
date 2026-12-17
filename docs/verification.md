# Verification notes

## Reproduce the checks

The starting point was `1b53bb9`. Its 37 tests and production build passed before the game changed. On Windows 11 build 22631, separate clean copies passed frozen installation, lint, formatting, type checks, all 91 tests and production builds with Node 24.13.1 and 26.15.0. Both used pnpm 10.29.3. The Node 24 run also included an audit.

```sh
pnpm install --frozen-lockfile
pnpm audit
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm build
```

The audit reported zero known vulnerabilities at the time of the run. Vitest passed 91 tests before the soundtrack update in 10 files. Type checking included Svelte diagnostics with zero warnings. The Vite build reports a large lazy-loaded JavaScript chunk for the 3D engine (616 kB minified, about 160 kB gzip). Check a cold load on the intended network.

The initial local Playwright run passed 16 tests across Chromium and WebKit with no skips. Run `pnpm exec playwright install chromium webkit` followed by `pnpm test:e2e` after building. The [browser fixture](../e2e/fixture.ts) injects a fixed seed and short round deadlines. The normal server has no test controls.

- Checked the menu, lobby, chase, handoff, final seconds, elimination, win, loss, rematch and diagnostics at desktop and touch sizes. Inspected 1440 × 900, 1280 × 720, 390 × 844, 360 × 800 and 844 × 390 layouts. The touch checks include concurrent stick and Dash in Chromium and a tap plus rotation in WebKit. All phone dimensions are emulated.
- Direct room links, lowercase room codes, legacy links, socket interruption, seat recovery, late spectators and matching winners were exercised with separate browser contexts. A regression test covers the HTML pattern that once rejected valid manual codes.
- Both `pnpm dev` and `pnpm start` were exercised locally. In a solo development session, a 160 ms added-delay setting produced an observed 166.5 ms ping sample. This illustrates the diagnostic control on loopback.
- The pruned production server from `pnpm --filter @overload/server deploy --legacy --prod` served the clean static build. Health, home, a direct invitation, ranking and third-party notices returned HTTP 200. An unknown API returned JSON with HTTP 404.

## Soundtrack verification

After the sound update, 95 Vitest tests across 11 files and 18 Playwright tests passed. Chromium decoded both tracks and the effects bank, played a single match loop, triggered Dash, stopped the music when muted and kept volume settings across reloads. Chrome displayed the mixer on desktop and at 320 x 568, 360 x 800 and 844 x 390 CSS pixels.

The Windows WebKit test browser lacked `AudioContext`. That run verified the silent mode notice, saved levels and working controls during a match. Audio playback on a physical iOS device remains unverified.

## Real-time measurement

Start the built game and run `pnpm measure` from a second terminal. Set `GAME_URL` for an alternative loopback port and `REPORT` to save [the same JSON format as this run](assets/measurement.json). The [driver](../scripts/measure.mjs) uses normal inputs and deadlines.

The production package ran on an Intel Core i9-13900KS with an NVIDIA GeForce RTX 4060 via ANGLE Direct3D 11. Playwright 1.61.1 launched full headless Chromium 149.0.7827.55. The foreground page drew at 1440 × 900, DPR 1.0, with diagnostics open. One browser pilot and seven server bots filled the arena.

| Observation                          | Value                                                                     |
| ------------------------------------ | ------------------------------------------------------------------------- |
| Start through first podium           | 76.30 s                                                                   |
| Animation callbacks                  | 4,578 at 60.00 per second                                                 |
| Callback intervals                   | p95 16.9 ms, maximum 17.4 ms                                              |
| One-second scene sample in round one | 60.0 FPS, p95 16.8 ms, 148 draw calls and 130,145 triangles               |
| After every exit                     | Zero open WebSockets and zero tracked JS intervals                        |
| Menu across all five returns         | 69 listeners, 842 DOM nodes, 826 scene objects, 73 geometries, 4 textures |

The first cycle included a rematch. Four additional cycles exercised entry, movement, abilities and exit. After forced garbage collection the JS heap grew from 8.87 to 9.27 MB. A separate 20-cycle test repeatedly entered and left eight-seat countdowns at 960 × 600 with diagnostics closed. Listeners stayed at 52, DOM nodes at 531 and open sockets at zero after each exit. Heap growth slowed from 7.55 MB on the first return to 8.56 MB on the tenth and 8.67 MB on the twentieth. This is a short observation window. It cannot rule out a slow leak.

Callback intervals describe browser scheduling. The scene counter records rendered frames. Neither measures GPU execution time. In an earlier software-only SwiftShader development sample, the renderer managed about 14.5 FPS over one second at 1036 × 648. Hardware acceleration matters. No physical phone or wide-area network benchmark was performed.

See [bot balance across 416 seeded games](simulation.md) and [five full eight-seat server matches](connected.md#eight-pilot-soak) for separate checks of game duration, tick rate, delivery intervals and cleanup.

## Connected path

A separate static build with the three public variables ran against a local Wrangler 4.175.0 Worker using its rate-limit binding. Two isolated Chromium profiles used the Supabase client with local HTTP identity fixtures. The Worker admitted them to the same private room and both connected directly to Node over WebSockets. They completed a shortened duel and saw the same winner. The server used the PostgreSQL wire protocol to write the result through the migration in PGlite. The browser saw a competitive board with a 1–0 win split and one game per player. The Realtime endpoint was deliberately unavailable. Play continued and the HTTP ranking still worked. Guest entry also worked in this build.

The SQL tests exercise separate identities, denied reads and writes, duplicate results and excluded practice games. The local Auth fixture never delivers mail. Live Auth callbacks, private Realtime authorization, TLS to a hosted database and cross-origin routing still require a connected staging environment.

## Public guest release

Render built the Alpine container from `71eb68f` and served both the site and Socket.IO over HTTPS. Two independent Chrome profiles completed a private duel with zero bots on the public service. They opened the invitation directly, reloaded the guest, recovered the same seats after a WebSocket interruption and saw identical podiums. Dash, Shield, Pulse and transfers appeared in server events. A rematch started and both players left cleanly. The client recorded 60 Hz, 141.7 ms round-trip time and 1.23 s to recover in this run. These observations describe one connection to Virginia.

The same duel and recovery checks passed on [overload.jeanribeiro.dev](https://overload.jeanribeiro.dev/) over HTTPS and secure WebSockets. The isolated Chrome profiles used a public DNS answer while a local resolver still cached an earlier lookup. With touch emulation, one pilot and seven bots filled a room. Copying the invitation preserved the custom hostname and room code. The game continued through rotation, and quick play worked after leaving the room.

The alternative all-in-one Worker passed the same two-player test in local workerd. Its public deployment returned Cloudflare error 1027 on a day when the account's request quota was exhausted. The live link uses Render.
