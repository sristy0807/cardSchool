// Bundles the game into one self-contained HTML string (used by build.mjs and the tests).
import { build, transform } from 'esbuild';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const read = (p) => readFile(new URL(p, root), 'utf8');

/** The game's version (package.json); shown in the game and used for release archives and tags. */
export const appVersion = async () => JSON.parse(await read('package.json')).version;

/** @param {{debug?: boolean}} [o] debug: unminified JavaScript */
export async function bundleHtml({ debug = false } = {}) {
  const version = await appVersion();
  const js = (await build({
    entryPoints: [fileURLToPath(new URL('src/main.js', root))],
    bundle: true, format: 'iife', minify: !debug, write: false, legalComments: 'none', charset: 'utf8',
    target: ['es2020'], // same JavaScript level as v1.0 (?? and ?.), nothing newer
    define: { __APP_VERSION__: JSON.stringify(version) },
  })).outputFiles[0].text.trim();
  const css = (await transform(await read('src/ui/styles.css'), { loader: 'css', minify: true, charset: 'utf8' })).code.trim();
  if (/<\/script/i.test(js)) throw new Error('bundle contains </script');
  return (await read('src/index.html')).replace(/\r\n/g, '\n').split('__APP_VERSION__').join(version)
    .split('/*__CSS__*/').join(css).split('/*__JS__*/').join(js);
}
