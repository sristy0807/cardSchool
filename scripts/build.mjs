// Builds the single-file game: bundles src/main.js and src/ui/styles.css into src/index.html
// and writes ./index.html (served by GitHub Pages and copied by the portfolio sync).
//   node scripts/build.mjs          build
//   node scripts/build.mjs --check  fail if ./index.html is not up to date with src/
import { build, transform } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const read = (p) => readFile(new URL(p, root), 'utf8');

const js = (await build({
  entryPoints: [new URL('src/main.js', root).pathname],
  bundle: true, format: 'iife', minify: !process.env.DEBUG, write: false, legalComments: 'none', charset: 'utf8',
})).outputFiles[0].text.trim();
const css = (await transform(await read('src/ui/styles.css'), { loader: 'css', minify: true, charset: 'utf8' })).code.trim();

if (/<\/script/i.test(js)) throw new Error('bundle contains </script');
const html = (await read('src/index.html')).split('/*__CSS__*/').join(css).split('/*__JS__*/').join(js);

if (process.argv.includes('--check')) {
  const current = await read('index.html').catch(() => '');
  if (current !== html) {
    console.error('index.html is out of date: run `npm run build` and commit it.');
    process.exit(1);
  }
  console.log('index.html is up to date.');
} else {
  await writeFile(new URL('index.html', root), html);
  console.log(`index.html written (${(html.length / 1024).toFixed(1)} KB)`);
}
