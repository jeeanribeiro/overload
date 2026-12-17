import { fileURLToPath } from 'node:url';
import { createGameServer } from './server';
import { serverOptions } from './config';

const webDistPath = fileURLToPath(new URL('../../web/build', import.meta.url));
const running = await createGameServer(serverOptions(process.env, webDistPath));
console.log(`OVERLOAD listening on http://localhost:${running.port}`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    // A failed database must not hold the process open indefinitely on deploy.
    setTimeout(() => process.exit(1), 10000).unref();
    void running.close().then(() => process.exit(0));
  });
}
