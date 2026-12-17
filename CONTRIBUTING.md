# Contributing to OVERLOAD

Use Node.js 24+ and the pnpm version pinned in the root manifest. Run `pnpm install --frozen-lockfile` and `pnpm dev` from the workspace root. The [README](README.md) explains solo play, room invites and diagnostics.

## Before opening a pull request

```sh
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm build
pnpm exec playwright install chromium webkit
pnpm test:e2e
```

CI checks Node 24 and 26 and runs Chromium on Node 24. For visual changes, include a real desktop and touch capture. Use `CAPTURE_DIR` with `pnpm screenshot` to avoid replacing the README images.

## Design boundaries

- Keep deterministic rules and collision geometry in `packages/shared`. Add a regression test with a stable seed. Only the room owner decides positions, deadlines and results.
- Update versioned schemas in `packages/shared/src/protocol.ts` with their tests and consumers. Keep queues bounded. Use the test fixture for accelerated clocks.
- Separate display effects from prediction. Check a rematch, a reconnect and a return to the menu for stale listeners or duplicated effects.
- Keep secrets out of client builds, logs, links and fixtures. Test changes to the database with multiple identities and a repeated result.
- Use conventional commit messages such as `feat: add a pilot skin` or `fix: reset interpolation on rematch`.
