// The inner layers stay pure: no browser or environment globals in domain/ and application/.
// (dependency-cruiser checks imports; this checks globals, e.g. Math.random or structuredClone.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const FORBIDDEN = ['Math.random', 'Date.now', 'new Date', 'structuredClone', 'window', 'document', 'localStorage', 'sessionStorage',
  'setTimeout', 'setInterval', 'requestAnimationFrame', 'matchMedia', 'navigator', 'fetch', 'AudioContext', 'console',
  'globalThis', 'self', 'global', 'process'];

const files = (dir) => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : p.endsWith('.js') ? [p] : []; });
// strip comments and string/template literals so words in text don't count
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '').replace(/(['"`])(?:\\.|(?!\1)[^\\])*\1/g, "''");

for (const layer of ['src/domain', 'src/application']) {
  test(`${layer} uses no browser or environment globals`, () => {
    for (const f of files(layer)) {
      const c = code(readFileSync(f, 'utf8'));
      for (const g of FORBIDDEN) {
        const re = new RegExp(`(^|[^.\\w$])${g.replace('.', '\\.')}(?![\\w$])`);
        assert.ok(!re.test(c), `${f} uses ${g}`);
      }
      assert.ok(!/Math\s*\[/.test(c), `${f} uses Math[...]`);
    }
  });
}
