// Builds the single-file game: bundles src/main.js and src/ui/styles.css into src/index.html
// and writes ./index.html (served by GitHub Pages and copied by the portfolio sync).
//   node scripts/build.mjs          build
//   node scripts/build.mjs --check  fail if ./index.html is not up to date with src/
//   CARDSCHOOL_DEBUG=1 node scripts/build.mjs   unminified build for debugging
import { build, transform } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const read = (p) => readFile(new URL(p, root), 'utf8');

const js = (await build({
  entryPoints: [fileURLToPath(new URL('src/main.js', root))],
  bundle: true, format: 'iife', minify: !process.env.CARDSCHOOL_DEBUG, write: false, legalComments: 'none', charset: 'utf8',
  target: ['es2020'], // same JavaScript level as v1.0 (?? and ?.), nothing newer
})).outputFiles[0].text.trim();
const css = (await transform(await read('src/ui/styles.css'), { loader: 'css', minify: true, charset: 'utf8' })).code.trim();

if (/<\/script/i.test(js)) throw new Error('bundle contains </script');
const html = (await read('src/index.html')).replace(/\r\n/g, '\n').split('/*__CSS__*/').join(css).split('/*__JS__*/').join(js);

if (process.argv.includes('--check')) {
  const lf = (t) => t.replace(/\r\n/g, '\n'); // ignore Windows line endings from git autocrlf
  const current = await read('index.html').catch(() => '');
  if (lf(current) !== lf(html)) {
    console.error('index.html is out of date: run `npm run build` and commit it.');
    process.exit(1);
  }
  console.log('index.html is up to date.');
} else {
  await writeFile(new URL('index.html', root), html);
  console.log(`index.html written (${(html.length / 1024).toFixed(1)} KB)`);
}
