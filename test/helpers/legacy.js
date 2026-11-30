// Runs the frozen v1.0 game (test/fixtures/legacy-index.html) in jsdom with seeded randomness
// and instant timers, so its behaviour can be compared with the new code.
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import { mulberry32 } from '../../src/domain/random.js';

const HTML = readFileSync(new URL('../fixtures/legacy-index.html', import.meta.url), 'utf8');
const SCRIPT = (() => {
  let s = HTML.slice(HTML.indexOf('<script>') + 8, HTML.lastIndexOf('</script>'));
  // record every game pause (v1.0 schedules all game steps through later(fn, ms))
  if (!s.includes('function later(fn,ms){')) throw new Error('legacy later() not found');
  s = s.replace('function later(fn,ms){', 'function later(fn,ms){(globalThis.__pauses||(globalThis.__pauses=[])).push(ms);');
  const tail = 'applyTheme();sizeCards();render();';
  if (!s.includes(tail)) throw new Error('legacy script tail not found');
  return s.replace(tail, `globalThis.__L={
    get G(){return G}, set G(v){G=v}, get cur(){return cur}, set cur(v){cur=v}, set screen(v){screen=v},
    LEVELS, baseG, beginDeal, nextRound, humanBidCB, humanBid29, humanTrump, humanPlay, humanReveal, canReveal, legal,
    genSuitQ, genRankQ, genFollowQ, genTrickQ, genCBQ, gen29Q, estimateTricks, botMax29, bestSuit29, winnerIdx, beats, sortHand,
    progress: () => progress, pauses: () => globalThis.__pauses || [] };`);
})();

/** @returns {{L: object, flush: (onStep?: Function) => void, window: object, reseed: (seed: number) => void}} */
export function loadLegacy(seed) {
  const dom = new JSDOM('<!DOCTYPE html><body><div id="app"></div></body>', { url: 'http://localhost/', runScripts: 'outside-only' });
  const w = dom.window;
  const q = [];
  w.Math.random = mulberry32(seed);
  w.setTimeout = (fn) => { q.push(fn); return q.length; };
  w.clearTimeout = () => {};
  w.matchMedia = () => ({ matches: true, addListener() {}, removeListener() {} });
  w.scrollTo = () => {};
  w.eval(SCRIPT);
  const L = w.__L;
  return {
    L, window: w,
    reseed(n) { w.Math.random = mulberry32(n); },
    flush(onStep) { let n = 0; while (q.length) { if (++n > 1e6) throw new Error('runaway timers'); q.shift()(); if (onStep) onStep(); } },
  };
}
