import { copyFileSync, existsSync } from 'node:fs';

// Share the real title screen when a player posts a room link.
if (!existsSync('apps/web/build/200.html')) throw Error('Run pnpm build before deploying.');
copyFileSync('docs/assets/menu.png', 'apps/web/build/cover.png');
