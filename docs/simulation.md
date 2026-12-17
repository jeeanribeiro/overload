# The last tick counts

A pass on the last tick ejects the recipient. [The room step](../packages/shared/src/sim.ts) decides this in four stages.

1. Consume actions in stable pilot order. Each pilot acknowledges action IDs even when a cooldown blocks the request. Resending a rejected press cannot fire an ability later.
2. Apply impulses, then move all pilots against the arena at the next tick. Dash locks the current or last heading for nine ticks. A swept contact check catches glancing hits between endpoints.
3. Give the core to the nearest eligible pilot in contact. Join order breaks ties. A new holder keeps the core for at least nine ticks before another pass, enough for three snapshot intervals. The same pair must separate and wait at least 39 ticks (650 ms) after their pass.
4. Advance the clock once. When it reaches the deadline, eject the current holder. A pass never extends the fuse. Record the finishing place and survival time, including intermissions and excluding the initial countdown.

Shield blocks contact passes for one second. A carrier can raise a shield and still has to pass the core. Pulse pushes visible opponents within 165 world units, including shielded pilots. Cover blocks a pulse. Simultaneous impulses combine before the speed cap and decay through the same [movement integrator](../packages/shared/src/movement.ts) used by client prediction.

## Arena and rounds

The server draws a carrier from the connected survivors using the match seed and round number. The first round follows a three-second countdown. Each fuse lasts 66 seconds divided by the initial number of eliminations, clamped to 9–22 seconds and rounded to whole ticks. An intermission lasts 72 ticks. The next round starts with one fewer 40-unit tile on each side, down to 720 × 320 units in an eight-player final.

[The map](../packages/shared/src/arena.ts) supplies the same rail trajectory, bounds and cover rectangles to the server, client and renderer. Cover retracts before a lane gets narrower than a pilot. The server moves stranded pilots inside the new bounds before play resumes.

If the carrier disconnects, the nearest connected survivor without a shield receives the core. If everyone is shielded, the nearest survivor takes it. Emergency reassignment preserves the deadline and awards no pass. A disconnected pilot stays on the floor during the reconnect window and can be tagged. A single remaining connected competitor wins by forfeit. If everyone leaves together or the countdown loses its second competitor, the room returns to waiting without a winner.

## Reproduce the balance check

```sh
pnpm exec vitest run packages/shared/test apps/server/test/bots.test.ts
pnpm --filter @overload/server exec tsx test/balance.ts
```

[Bots](../apps/server/src/bots.ts) steer six times per second, staggered by seat. They lead moving targets, route around cover and prefer a fresh target while a return pass is locked. Their commands use the same movement, abilities and cooldowns as human players.

[The balance script](../apps/server/test/balance.ts) ran 416 matches on Node 24.13.1. All times below measure simulated play, including the opening countdown. Each all-bot row uses seeds 0–31.

| Pilots | Match length | Mean time to first pass | Mean passes |
| -----: | -----------: | ----------------------: | ----------: |
|      2 |      25.00 s |                  7.26 s |       14.38 |
|      4 |      71.40 s |                  6.08 s |       42.63 |
|      6 |      73.80 s |                  5.58 s |       36.59 |
|      8 |      76.23 s |                  6.03 s |       37.06 |

In the six-seat scenario, an idle pilot won 0 of 32 trials. An eight-direction script that steered every 200 ms won 19 of 128 matches with movement alone and 34 of 128 when it also used abilities. These are repeatable balance checks. Human win rates, rendering speed and network latency require separate playtests.
