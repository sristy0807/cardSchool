// Publishes a GitHub Release (and its tag) for every version in releases/ that has none yet.
// The tag goes on the commit listed in releases/commits.json (versions from before this
// automation), else on the newest commit of this branch (first parent) whose package.json has
// that version, so it marks exactly what was live. The archived game file is attached.
// Run by .github/workflows/release.yml; `node .github/scripts/release.mjs --dry-run` to preview.
// Lives in .github/ so it survives rollbacks (the Roll back workflow keeps .github/ as it is).
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dry = process.argv.includes('--dry-run');
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

if (!existsSync('releases')) { console.log('No releases/ folder at this commit: nothing to publish.'); process.exit(0); }

const semver = (a, b) => a.slice(1).split('.').map(Number).reduce((r, x, i) => r || x - b.slice(1).split('.').map(Number)[i], 0);
const versions = readdirSync('releases').filter((d) => /^v\d+\.\d+\.\d+$/.test(d)).sort(semver);
const tags = new Set(git('tag', '-l', 'v*').split('\n').filter(Boolean));
const history = git('rev-list', '--first-parent', 'HEAD').split('\n');
const cache = new Map();
const versionAt = (c) => {
  if (!cache.has(c)) { let v = null; try { v = JSON.parse(git('show', `${c}:package.json`)).version; } catch { /* no package.json */ } cache.set(c, v); }
  return cache.get(c);
};
const pinned = existsSync('releases/commits.json') ? JSON.parse(readFileSync('releases/commits.json', 'utf8')) : {};
const hasRelease = (tag) => { try { execFileSync('gh', ['release', 'view', tag], { stdio: 'ignore' }); return true; } catch { return false; } };
const notesFor = (ver) => {
  if (!existsSync('CHANGELOG.md')) return '';
  const m = readFileSync('CHANGELOG.md', 'utf8').split(/^## /m).find((s) => s.startsWith(`[${ver}]`));
  return m ? m.split('\n').slice(1).join('\n').trim() : '';
};

for (const tag of versions) {
  const ver = tag.slice(1);
  if (tags.has(tag) && (dry || hasRelease(tag))) continue;
  const commit = tags.has(tag) ? git('rev-list', '-n', '1', tag) : pinned[tag] || history.find((c) => versionAt(c) === ver);
  if (!commit) { console.log(`${tag}: no commit on this branch has version ${ver}, skipped.`); continue; }
  const notes = notesFor(ver) || `Card School ${tag}`;
  if (dry) { console.log(`would release ${tag} at ${commit.slice(0, 7)}`); continue; }
  // attach the game exactly as it was at that commit (its archive, else its index.html)
  let html;
  try { html = git('show', `${commit}:releases/${tag}/index.html`); } catch { html = git('show', `${commit}:index.html`); }
  const file = join(mkdtempSync(join(tmpdir(), 'cs-')), `card-school-${tag}.html`);
  writeFileSync(file, html + '\n');
  execFileSync('gh', ['release', 'create', tag, file, '--target', commit, '--title', `Card School ${tag}`, '--notes', notes], { stdio: 'inherit' });
  console.log(`released ${tag} at ${commit.slice(0, 7)}`);
}
