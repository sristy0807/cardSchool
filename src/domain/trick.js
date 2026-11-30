// Who wins a trick. Pure.
import { power, pts } from './cards.js';

/** Does card b beat card a? trump may be null (no trump, or 29 trump still hidden). */
export function beats(b, a, trump, mode) {
  if (trump && b.s === trump && a.s !== trump) return true;
  if (trump && a.s === trump && b.s !== trump) return false;
  if (b.s === a.s) return power(b, mode) > power(a, mode);
  return false;
}

/** Index of the winning card; cards[0] is the lead. */
export function winnerIdx(cards, trump, mode = 'std') {
  let w = 0;
  for (let i = 1; i < cards.length; i++) if (beats(cards[i], cards[w], trump, mode)) w = i;
  return w;
}

export const trickPoints = (cards) => cards.reduce((a, c) => a + pts(c), 0);

/**
 * Everything about a finished (or partial) trick: who wins and why.
 * @returns {{winnerIndex: number, winner: object, led: string, trumped: boolean, points: number}}
 */
export function describeTrick(cards, trump, mode = 'std') {
  const w = winnerIdx(cards, trump, mode), wc = cards[w];
  return { winnerIndex: w, winner: wc, led: cards[0].s, trumped: !!(trump && wc.s === trump && cards[0].s !== trump), points: trickPoints(cards) };
}
