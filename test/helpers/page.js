// Loads a built single-file game (v1.0 fixture or the new index.html) in jsdom with seeded
// Math.random, reduced motion, and a manual timer queue that records every delay.
import { JSDOM } from 'jsdom';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mulberry32 } from '../../src/domain/random.js';
import { bundleHtml } from '../../scripts/bundle.mjs';

export const LEGACY_FILE = new URL('../fixtures/legacy-index.html', import.meta.url);

/** Builds src/ now (so tests never run a stale index.html) and returns the file's URL. */
export async function buildFromSource() {
  const f = join(mkdtempSync(join(tmpdir(), 'cardschool-')), 'index.html');
  writeFileSync(f, await bundleHtml());
  return pathToFileURL(f);
}

/**
 * @param {URL} file
 * @param {{seed: number, storage?: Record<string, any>, motion?: boolean, fetch?: Function}} opts
 *   motion: true = animations on (prefers-reduced-motion off), so animation-length pauses are compared too
 */
export function openPage(file, { seed, storage = {}, motion = false, fetch }) {
  const html = readFileSync(file, 'utf8');
  const q = [], delays = [], errors = [];
  const dom = new JSDOM(html, {
    url: 'http://localhost/', runScripts: 'dangerously', pretendToBeVisual: false,
    beforeParse(w) {
      w.Math.random = mulberry32(seed);
      w.setTimeout = (fn, ms) => { q.push(fn); if (ms) delays.push(ms); return q.length; };
      w.clearTimeout = () => {};
      w.setInterval = () => 0;
      w.matchMedia = () => ({ matches: !motion, addListener() {}, removeListener() {} });
      // jsdom has no Web Animations; a stub lets the animation code run (and report its durations)
      w.Element.prototype.animate = function () { return { onfinish: null, cancel() {}, finished: Promise.resolve() }; };
      w.scrollTo = () => {};
      // coach mode: real HTTP to a local coach server. The page's timers are a manual queue here,
      // so the client's abort timer would fire at once: leave the (jsdom) AbortSignal out.
      if (fetch) w.fetch = (url, { signal, ...init } = {}) => fetch(url, init);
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
    /** Screen HTML. Elements marked data-since (UI added after v1.0, e.g. the version label and
     *  the coach mode switch) are left out, so the rest can be compared with v1.0. */
    snapshot: () => {
      const app = doc.getElementById('app').cloneNode(true);
      app.querySelectorAll('[data-since]').forEach((e) => e.remove());
      return app.innerHTML.replace(/\s+/g, ' ');
    },
    /** Wait in real time (network) until a selector appears. */
    /** Waits (real time) until `selector` matches and, if given, `until(element)` is true. */
    async waitFor(selector, ms = 20000, until = () => true) {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        const el = doc.querySelector(selector);
        if (el && until(el)) return el;
        await new Promise((r) => setTimeout(r, 25)); // real timer (Node), not the page's queue
        await page.settle();
      }
      throw new Error('timed out waiting for ' + selector);
    },
    progress: () => w.localStorage.getItem('cardschool.v1'),
  };
  return page;
}
