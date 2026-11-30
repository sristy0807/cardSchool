// Hand evaluation used for suggested calls/bids and by the bots. Pure.
import { SUITS } from './cards.js';

/** Call Bridge: estimated tricks (1..8). Aces, Kings with company, long spades. */
export function estimateTricks(h) {
  let t = 0;
  const by = {};
  for (const c of h) (by[c.s] = by[c.s] || []).push(c);
  const sp = (by.S || []).length;
  for (const s of SUITS) {
    const cs = by[s] || [], n = cs.length, has = (r) => cs.some((c) => c.r === r);
    if (has(14)) t += 1;
    if (has(13)) t += n >= 2 ? 0.85 : 0.3;
    if (has(12)) t += n >= 3 ? 0.45 : 0.1;
    if (s === 'S') t += Math.max(0, n - 3) * 0.8;
    else if (n <= 1 && sp >= 3) t += 0.5;
  }
  return Math.max(1, Math.min(8, Math.round(t)));
}

/** 29: strength of one suit among the first 4 cards. */
export function suitScore29(h, s) {
  const cs = h.filter((c) => c.s === s);
  return cs.length + (cs.some((c) => c.r === 11) ? 2 : 0) + (cs.some((c) => c.r === 9) ? 1.5 : 0) + (cs.some((c) => c.r === 14) ? 0.5 : 0);
}

/** 29: the highest bid this hand is worth (≤ 22). */
export function maxBid29(h) {
  const best = Math.max(...SUITS.map((s) => suitScore29(h, s)));
  const jacks = h.filter((c) => c.r === 11).length;
  return Math.min(22, 14 + Math.round(best) + Math.max(0, jacks - 1));
}

/** 29: the strongest suit to pick as trump. */
export function bestSuit29(h) {
  let b = SUITS[0];
  for (const s of SUITS) if (suitScore29(h, s) > suitScore29(h, b)) b = s;
  return b;
}
