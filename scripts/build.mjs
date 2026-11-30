// Builds the single-file game: bundles src/main.js and src/ui/styles.css into src/index.html.
// Writes ./index.html (served by GitHub Pages and copied by the portfolio sync) and an archived
// copy releases/v<version>/index.html, so every released version stays playable and restorable.
//   node scripts/build.mjs          build
//   node scripts/build.mjs --check  fail if index.html or the current release archive is not up to date
//   CARDSCHOOL_DEBUG=1 node scripts/build.mjs   unminified build for debugging (not for commits)
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { bundleHtml, appVersion } from './bundle.mjs';

const root = new URL('../', import.meta.url);
const version = await appVersion();
const targets = [new URL('index.html', root), new URL(`releases/v${version}/index.html`, root)];
const html = await bundleHtml({ debug: !!process.env.CARDSCHOOL_DEBUG });

if (process.argv.includes('--check')) {
  const lf = (t) => t.replace(/\r\n/g, '\n'); // ignore Windows line endings from git autocrlf
  for (const t of targets) {
    const current = await readFile(t, 'utf8').catch(() => '');
    if (lf(current) !== lf(html)) {
      console.error(`${t.pathname.slice(root.pathname.length)} is out of date: run \`npm run build\` and commit it.`);
      process.exit(1);
    }
  }
  console.log(`index.html and releases/v${version}/ are up to date.`);
} else {
  await mkdir(new URL(`releases/v${version}/`, root), { recursive: true });
  for (const t of targets) await writeFile(t, html);
  console.log(`v${version}: index.html and releases/v${version}/index.html written (${(html.length / 1024).toFixed(1)} KB)`);
}
