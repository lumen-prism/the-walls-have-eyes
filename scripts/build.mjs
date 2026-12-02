// Bundles the extension into dist/. Usage: node scripts/build.mjs
import { build } from 'esbuild';
import { cp, mkdir, rm, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');

const exists = async (p) => access(p).then(() => true, () => false);

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });

const common = {
  bundle: true,
  minify: true,
  target: 'chrome127',
  platform: 'browser',
  legalComments: 'none',
  logLevel: 'warning'
};

// The service worker is an ES module (manifest: background.type = module).
await build({
  ...common,
  entryPoints: [join(root, 'src/background/service-worker.js')],
  outfile: join(dist, 'background/service-worker.js'),
  format: 'esm'
});

// The overlay is injected with scripting.executeScript, so it must be a classic script.
await build({
  ...common,
  entryPoints: [join(root, 'src/content/overlay.js')],
  outfile: join(dist, 'content/overlay.js'),
  format: 'iife'
});

await build({
  ...common,
  entryPoints: [join(root, 'src/popup/popup.js')],
  outfile: join(dist, 'popup/popup.js'),
  format: 'iife'
});

await cp(join(root, 'manifest.json'), join(dist, 'manifest.json'));
await cp(join(root, 'src/popup/popup.html'), join(dist, 'popup/popup.html'));
await cp(join(root, 'src/popup/options.html'), join(dist, 'popup/options.html'));
await cp(join(root, 'src/popup/popup.css'), join(dist, 'popup/popup.css'));
if (await exists(join(root, 'icons'))) {
  await cp(join(root, 'icons'), join(dist, 'icons'), { recursive: true });
}

console.log('Built dist/');
