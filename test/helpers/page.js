// Loads a built single-file game (v1.0 fixture or the new index.html) in jsdom with seeded
// Math.random, reduced motion, and a manual timer queue that records every delay.
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import { mulberry32 } from '../../src/domain/random.js';

export const LEGACY_FILE = new URL('../fixtures/legacy-index.html', import.meta.url);
export const BUILD_FILE = new URL('../../index.html', import.meta.url);

/**
 * @param {URL} file
 * @param {{seed: number, storage?: Record<string, any>}} opts
 */
export function openPage(file, { seed, storage = {} }) {
  const html = readFileSync(file, 'utf8');
  const q = [], delays = [], errors = [];
  const dom = new JSDOM(html, {
    url: 'http://localhost/', runScripts: 'dangerously', pretendToBeVisual: false,
    beforeParse(w) {
      w.Math.random = mulberry32(seed);
      w.setTimeout = (fn, ms) => { q.push(fn); if (ms) delays.push(ms); return q.length; };
      w.clearTimeout = () => {};
      w.setInterval = () => 0;
      w.matchMedia = () => ({ matches: true, addListener() {}, removeListener() {} });
      w.scrollTo = () => {};
      for (const [k, v] of Object.entries(storage)) w.localStorage.setItem(k, JSON.stringify(v));
      w.addEventListener('error', (e) => errors.push(e.message));
      w.addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));
    },
  });
  const w = dom.window, doc = w.document;
  const page = {
    w, doc, delays, errors,
    $: (sel) => doc.querySelector(sel),
    /** Run queued timers (and pending promise jobs) until the game is idle. */
    async settle() {
      for (let n = 0; n < 1e5; n++) {
        await new Promise((r) => setImmediate(r));
        if (!q.length) { await new Promise((r) => setImmediate(r)); if (!q.length) return; }
        q.shift()();
      }
      throw new Error('runaway timers');
    },
    async click(target) {
      const el = typeof target === 'string' ? doc.querySelector(target) : target;
      if (!el) throw new Error('nothing to click: ' + target);
      el.click();
      await page.settle();
    },
    snapshot: () => doc.getElementById('app').innerHTML.replace(/\s+/g, ' '),
    progress: () => w.localStorage.getItem('cardschool.v1'),
  };
  return page;
}
