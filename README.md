# OVERLOAD

**[Play OVERLOAD](https://overload-wfeo.onrender.com/) · [Ranking](https://overload-wfeo.onrender.com/ranking) · [CI](https://github.com/jeeanribeiro/overload/actions/workflows/ci.yml)**

Pass the core before it blows. Dodge your friends, dash through a gap and make the last pass on a shrinking power station. Play in your browser with up to eight pilots. No account required.

Choose **Create room** and **Copy link** to invite friends. Set bots to zero for a human-only match. The free host can take about a minute to wake up after inactivity. Scores last until the server restarts.

![A pilot receives the orange core between two pursuers with eight seconds left](docs/assets/gameplay.png)

## Run locally

Use Node.js 24 or later, pnpm 10.29.3 and a browser with WebGL 2 and WebSockets. Run these commands from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open [localhost:5173](http://localhost:5173) and hit **Play now**. You get a callsign and a spot in a six-pilot public match. Players can join a compatible countdown and bots fill the remaining seats. You can play the whole game without an account, database or cloud service.

For the production build, stop the dev processes, run `pnpm build` and then `pnpm start`. Open [localhost:3000](http://localhost:3000). This runs the game server and static site on one port.

### Bring a friend

1. Choose **Create room**. Pick your pilot and change your name if you like.
2. Use **Copy link** and open it in a second tab, or choose **Join room** there and type the four letters. Invites use `/room/ABCD`. Older `/#ABCD` links also work while the room exists.
3. Choose zero bots for a duel, or add bots for up to eight pilots. The host selects **Start match**. Late arrivals can watch and switch targets.
4. After the final ejection, compare survival times and passes. The host can start a rematch. **Invite friends** opens a private room after public play.

Loopback links work on the computer running the game. To play on another device, both players need a reachable address for the same server. See the [hosting guide](docs/deployment.md).

<img src="docs/assets/menu.png" width="660" alt="Bolt cradling the unstable core above the floating power station"> <img src="docs/assets/mobile.png" width="190" alt="Touch controls during a shield and pulse in an eight-pilot match">

## How to survive

Follow the turquoise ring under **You**. If you see orange rings, a triangle and **You have the core!**, chase another pilot and touch them. The clock keeps running through every pass. Whoever holds the core at zero gets ejected. The floor retracts, the survivors get a fresh fuse and the last pilot standing wins.

| Action    | Keyboard       | Touch            | Effect                                                     |
| --------- | -------------- | ---------------- | ---------------------------------------------------------- |
| Move      | WASD or arrows | Drag on the left | Steer relative to the camera.                              |
| Dash      | Space          | Double arrow     | Burst for 150 ms along the last heading. Recharges in 3 s. |
| Shield    | Q              | Shield           | Block incoming passes for 1 s. Recharges in 8 s.           |
| Pulse     | E              | Wave             | Push nearby pilots away. Recharges in 6 s.                 |
| Game menu | Escape         | Menu icon        | Change sound and motion settings or leave. Play continues. |

A shield cannot drop a core you already carry. Cover stops a pulse. After a pass the same pair must separate and wait 650 ms to swap again. A short 150 ms hold keeps handoffs readable in a crowd. A last-tick pass can still save you. [Read the exact order of play and bot balance results](docs/simulation.md).

## Soundtrack

Your first click, tap or key press enables audio. **Cloud Dock** plays in the menu and lobby. **Relay Rush** uses the countdown as its drum pickup. When a round ends, the music briefly softens as the floor drops away. Listen for the upward zip when you pass the core and a descending magnetic snap when you catch it.

Set **Master volume**, **Music** and **Effects** independently in Settings or the in-game menu. Mute leaves your mix intact. A hidden tab stops playing. The [audio engine](apps/web/src/lib/game/audio.ts) schedules local MP3s through Web Audio, with no external service at runtime. The game remains playable without sound.

## See the network at work

Open **Engineering view** from the title screen or the pulse-trace button during play. F3 and Shift+I also toggle it. Move, enable **Predicted**, **Last received** and **Corrections**, then dash around the moving barrier. The two rings can differ even when prediction is accurate. The server sample is older. The error reading compares positions for the same acknowledged input.

![Engineering view displaying measured rates, collider outlines, predicted and confirmed positions](docs/assets/engineering.png)

The panel separates target rates from observations. Missing samples show a dash. The frame figures describe scene intervals. In a solo development match, add 80 or 160 ms of round-trip latency to see how pending input changes. The delay is local and switches off when another human joins.

## How a frame reaches the screen

```mermaid
flowchart LR
  UI["Keyboard or touch"] --> I["Sequence + direction + action IDs"]
  I --> P["Predict locally at 60 Hz"]
  I -->|Socket.IO| S["Node room at 60 Hz"]
  B["Bot decisions at 6 Hz"] --> S
  S -->|Every third tick| N["20 Hz snapshot + acknowledgements"]
  N --> R["Restore confirmed pilot"]
  P --> Q["Pending inputs"]
  Q -->|Discard acknowledged inputs| R
  R --> J["Replay with shared movement"]
  N --> H["Remote samples buffered by 100 ms"]
  J --> F["RenderView at display cadence"]
  H --> F
  F --> T["Three.js scene"]
  N --> U["Small Svelte HUD model"]
```

- **Rules.** The [shared TypeScript simulation](packages/shared/src/sim.ts) uses integer ticks. At 60 Hz a dash spans nine steps, enough to resolve fast movement against a moving barrier. [Server rooms](apps/server/src/room.ts) broadcast every third tick to reduce traffic. A 100 ms interpolation delay leaves two snapshot intervals for uneven arrivals.
- **Transport.** A validated `POST /api/match` returns a single-use ticket and destination. The browser connects directly to Node. Movement can expire. Button presses have IDs, bounded retries and server deduplication. Only Node decides possession, cooldowns and results. [Prediction](apps/web/src/lib/game/prediction.ts) reuses the movement integrator and never replays sound or particles.
- **Presentation.** [Svelte 5 and SvelteKit](apps/web/src/lib/ui/Game.svelte) own navigation, dialogs and accessible controls. A browser-only [session](apps/web/src/lib/game/session.ts) owns input, buffers, audio, animation frames and the renderer. It passes a small HUD model to Svelte. The [Three.js scene](apps/web/src/lib/render/) projects the same 2D collision map onto XZ. Height, joints and ejection arcs use Y. [Art and performance notes](docs/art.md) explain the cameras and shared geometry.
- **Lifetime.** Seats and sockets are separate. A broken connection gets a rotating resume credential and a 12-second grace window. The core is reassigned immediately. An explicit exit releases the seat. Once the last human leaves or expires, the server drops the room, timer, bots and queues. The browser reuses the scene across rounds and disposes resources when the session ends.

### From Tag Game to OVERLOAD

[Tag Game](https://github.com/jeeanribeiro/overload/tree/1b53bb9f994d1ea2d9a85715890bdf3d4e1478e4) scored time spent avoiding the tagger on a 2D canvas. OVERLOAD keeps the authoritative room loop, shared movement, input history and remote interpolation. A timed core, shrinking arena, server bots and elimination rounds replace the old score race. The interface now uses SvelteKit with original articulated robots, a modular station and a two-track score with spatial effects.

## Development and deployment

| Command                                              | Purpose                                                                                      |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `pnpm lint` · `pnpm format:check` · `pnpm typecheck` | Check source, Svelte components and workspace types.                                         |
| `pnpm test`                                          | Run deterministic rules, scene, real socket and embedded PostgreSQL tests.                   |
| `pnpm exec playwright install chromium webkit`       | Install browsers for local testing.                                                          |
| `pnpm test:e2e`                                      | Exercise the built app with the test-only server on port 43219. Run `pnpm build` first.      |
| `pnpm screenshot`                                    | Capture four live views of the build. Set `CAPTURE_DIR` to keep the published images intact. |
| `pnpm measure`                                       | Measure five cycles against a running local production build. Set `REPORT` to save JSON.     |
| `pnpm --filter @overload/server soak`                | Play five full eight-seat matches over local sockets.                                        |

The default mode keeps rooms and guest standings in one process. A restart clears them. The [deployment guide](docs/deployment.md) covers the live Render service, a single-container Fly deployment, a Workers alternative and the distributed frontend. [Connected mode](docs/connected.md) adds a Cloudflare Worker, optional Supabase sign-in, Realtime presence and PostgreSQL results. Only verified, human-only games count toward competitive standings. Each deployment still has a single game owner. Read the [measurements and validation limits](docs/verification.md) before sizing a host.

## Credits

Code under [MIT](LICENSE) © Jean Ribeiro. The station, robots, SVG mark, icons and audio were made for OVERLOAD. The music and effects in `apps/web/static/audio` are separate game assets. The code license does not grant standalone redistribution rights for those recordings. [Lilita One](apps/web/static/lilita-one-license.txt) and [Nunito](apps/web/static/nunito-license.txt) are served locally through Fontsource under the SIL Open Font License. The web build includes third-party dependency notices in `third-party-licenses.txt`.
