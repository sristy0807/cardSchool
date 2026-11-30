// Versions: shown in the game, archived for rollback, documented in the changelog.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { bundleHtml } from '../scripts/bundle.mjs';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const version = JSON.parse(read('package.json')).version;

test('the built game carries its version (meta tag and visible label)', async () => {
  const html = await bundleHtml();
  assert.ok(html.includes(`<meta name="app-version" content="${version}">`));
  assert.ok(html.includes(`"${version}"`), 'version inlined into the script for the label');
});

test('every changelog version has an archived build, and the current one is the live build', () => {
  const changelog = read('CHANGELOG.md');
  const listed = [...changelog.matchAll(/^## \[(\d+\.\d+\.\d+)\]/gm)].map((m) => m[1]);
  assert.equal(listed[0], version, 'CHANGELOG starts with the current version');
  for (const v of listed) assert.ok(existsSync(new URL(`releases/v${v}/index.html`, root)), `releases/v${v}/index.html`);
  const dirs = readdirSync(new URL('releases/', root)).filter((d) => d.startsWith('v'));
  assert.deepEqual(dirs.sort(), listed.map((v) => `v${v}`).sort(), 'no archive without a changelog entry');
});

test('old archives are the real old games', () => {
  assert.equal(read('releases/v1.0.0/index.html'), read('test/fixtures/legacy-index.html'));
  const pinned = JSON.parse(read('releases/commits.json'));
  for (const [tag, sha] of Object.entries(pinned)) assert.match(sha, /^[0-9a-f]{40}$/, tag);
});

test('the release script runs (dry run)', () => {
  const out = execFileSync(process.execPath, ['.github/scripts/release.mjs', '--dry-run'], { cwd: root, encoding: 'utf8' });
  assert.ok(typeof out === 'string');
});
