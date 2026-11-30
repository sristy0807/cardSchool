// Builds the single-file game: bundles src/main.js and src/ui/styles.css into src/index.html
// and writes ./index.html (served by GitHub Pages and copied by the portfolio sync).
//   node scripts/build.mjs          build
//   node scripts/build.mjs --check  fail if ./index.html is not up to date with src/
//   CARDSCHOOL_DEBUG=1 node scripts/build.mjs   unminified build for debugging
import { readFile, writeFile } from 'node:fs/promises';
import { bundleHtml } from './bundle.mjs';

const target = new URL('../index.html', import.meta.url);
const html = await bundleHtml({ debug: !!process.env.CARDSCHOOL_DEBUG });

if (process.argv.includes('--check')) {
  const lf = (t) => t.replace(/\r\n/g, '\n'); // ignore Windows line endings from git autocrlf
  const current = await readFile(target, 'utf8').catch(() => '');
  if (lf(current) !== lf(html)) {
    console.error('index.html is out of date: run `npm run build` and commit it.');
    process.exit(1);
  }
  console.log('index.html is up to date.');
} else {
  await writeFile(target, html);
  console.log(`index.html written (${(html.length / 1024).toFixed(1)} KB)`);
}
