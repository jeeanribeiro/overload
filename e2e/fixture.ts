import { createGameServer } from '../apps/server/src/server';
import { resolve } from 'node:path';

// Only the Playwright process imports this file. The production entry point
// has no timing, seed, match-state or admin endpoints.
const server = await createGameServer({
  host: '127.0.0.1',
  port: 43219,
  webDistPath: resolve('apps/web/build'),
  seed: 0,
  // Keep production round lengths on software graphics runners. An accelerated
  // 4.5-second round can end while two browsers are compiling their shaders.
  roomOptions: process.env.CI ? {} : { countdownTicks: 60, fuseTicks: 270, breakTicks: 25 },
});
const stop = () => {
  void server.close().then(() => process.exit(0));
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
