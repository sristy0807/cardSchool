// The computer players. A strategy turns (state, seat) into one action; randomness is injected.
// Same play as v1.0's bots (behaviour locked by test/parity.test.js).
import { power, pts } from '../cards.js';
import { beats, winnerIdx } from '../trick.js';
import { estimateTricks, maxBid29, bestSuit29 } from '../handEval.js';
import { legalMoves, effectiveTrump, rankMode, canReveal } from '../games/game.js';

/**
 * @typedef {object} Strategy
 * @property {(state: object, seat: number, kind: string, rand: () => number) => {type: string, [k: string]: any}} decide
 */

/** @type {Strategy} */
export const heuristicBot = {
  decide(s, seat, kind, rand) {
    switch (kind) {
      case 'call': return { type: 'CALL', seat, n: estimateTricks(s.hands[seat]) };
      case 'bid': {
        const nx = Math.max(16, s.auction.high + 1);
        return nx <= maxBid29(s.hands[seat]) && nx <= 28 ? { type: 'BID', seat, value: nx } : { type: 'PASS', seat };
      }
      case 'trump': return { type: 'CHOOSE_TRUMP', seat, suit: bestSuit29(s.hands[seat]) };
      case 'play':
        if (wantsReveal(s, seat)) return { type: 'REVEAL', seat };
        return { type: 'PLAY', seat, card: choosePlay(s, seat, rand) };
      default: throw new Error('bot cannot ' + kind);
    }
  },
};

/** 29: out of the led suit, trump hidden, partner not winning → ask to reveal. */
function wantsReveal(s, p) {
  if (!canReveal(s, p)) return false;
  const winP = s.trick[winnerIdx(s.trick.map((t) => t.c), null, '29')].p;
  return (winP + 2) % 4 !== p;
}

function choosePlay(s, p, rand) {
  const L = legalMoves(s, p), tr = effectiveTrump(s), mode = rankMode(s);
  const pv = (c) => power(c, mode), isT = (c) => tr && c.s === tr;
  const minBy = (a, f) => a.reduce((b, c) => (f(c) < f(b) ? c : b));
  const maxBy = (a, f) => a.reduce((b, c) => (f(c) > f(b) ? c : b));

  if (!s.trick.length) {
    // Lead: an Ace (J in 29) if we have one, else the lowest card of our longest suit.
    const pool = L.filter((c) => !isT(c)).length ? L.filter((c) => !isT(c)) : L;
    const top = pool.find((c) => (mode === 'std' ? c.r === 14 : c.r === 11));
    if (top) return top;
    const by = {};
    pool.forEach((c) => (by[c.s] = by[c.s] || []).push(c));
    const longest = Object.values(by).reduce((a, b) => (b.length > a.length ? b : a));
    return minBy(longest, (c) => pv(c) + pts(c) * 3 * (mode === '29'));
  }

  const cards = s.trick.map((t) => t.c), wi = winnerIdx(cards, tr, mode), winP = s.trick[wi].p, winC = cards[wi];
  const last = s.trick.length === 3;
  const partnerWin = s.mode === '29' && (winP + 2) % 4 === p;
  const strong = isT(winC) || (mode === '29' ? winC.r === 11 || winC.r === 9 : winC.r >= 13);
  const winners = L.filter((c) => beats(c, winC, tr, mode));

  // Partner is winning safely: feed points, don't overtake, keep trumps.
  if (partnerWin && (last || strong)) {
    const safe = L.filter((c) => !beats(c, winC, tr, mode));
    const pool = safe.length ? safe : L;
    return maxBy(pool, (c) => pts(c) * 10 - pv(c) - (isT(c) ? 40 : 0));
  }
  // Win as cheaply as possible (sometimes hold back when not last).
  if (winners.length && (last || rand() < 0.85)) return minBy(winners, (c) => pv(c) + (isT(c) ? 20 : 0) + pts(c) * 3);
  // Can't or won't win: throw the cheapest card.
  return minBy(L, (c) => pv(c) + (isT(c) ? 30 : 0) + pts(c) * 10);
}
