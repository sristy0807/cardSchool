// CI guard: a released version is never changed. If tag v<version> (package.json) already exists
// and the game differs from it, the version must be bumped (and CHANGELOG updated).
// Needs the tags fetched (actions/checkout with fetch-tags / fetch-depth 0).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const version = JSON.parse(readFileSync('package.json', 'utf8')).version, tag = `v${version}`;
let released = null;
try { released = git('show', `${tag}:index.html`); } catch { /* not released yet */ }
if (released === null) { console.log(`${tag} is not released yet: OK.`); process.exit(0); }
const lf = (t) => t.replace(/\r\n/g, '\n');
if (lf(readFileSync('index.html', 'utf8')) !== lf(released)) {
  console.error(`${tag} is already released and index.html differs from it: bump "version" in package.json, add a CHANGELOG entry, run npm run build.`);
  process.exit(1);
}
console.log(`${tag}: index.html matches the released version.`);
