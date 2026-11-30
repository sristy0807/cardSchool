// Cards, decks and card order. Pure: no DOM, no timers, no randomness.

/** @typedef {'S'|'H'|'D'|'C'} Suit */
/** @typedef {{s: Suit, r: number}} Card  r: 2..14 (11 J, 12 Q, 13 K, 14 A) */
/** @typedef {'std'|'29'} RankMode */

export const SUITS = /** @type {Suit[]} */ (['S', 'H', 'D', 'C']);

/** 29 card power: J 9 A 10 K Q 8 7 */
export const P29 = Object.freeze({ 11: 8, 9: 7, 14: 6, 10: 5, 13: 4, 12: 3, 8: 2, 7: 1 });
/** 29 card points: J 3, 9 2, A 1, 10 1 (28 in the deck) */
export const PTS29 = Object.freeze({ 11: 3, 9: 2, 14: 1, 10: 1 });

export const isRed = (s) => s === 'H' || s === 'D';
export const pts = (c) => PTS29[c.r] || 0;
/** @param {Card} c @param {RankMode} mode */
export const power = (c, mode) => (mode === '29' ? P29[c.r] : c.r);
export const sameCard = (a, b) => a.s === b.s && a.r === b.r;

/** @returns {Card[]} 52 cards, suit by suit, 2..A */
export function deck52() {
  const d = [];
  for (const s of SUITS) for (let r = 2; r <= 14; r++) d.push({ s, r });
  return d;
}

/** @returns {Card[]} 32 cards (7..A), used in 29 */
export function deck32() {
  const d = [];
  for (const s of SUITS) for (const r of [7, 8, 9, 10, 11, 12, 13, 14]) d.push({ s, r });
  return d;
}

/** Is this a real card of the deck used in this mode? (29 uses 7..A only) */
export const isInDeck = (c, mode) =>
  !!c && SUITS.includes(c.s) && Number.isInteger(c.r) && c.r >= (mode === '29' ? 7 : 2) && c.r <= 14;

const SUIT_ORDER = { S: 0, H: 1, C: 2, D: 3 };
/** Sorts a hand in place (spades, hearts, clubs, diamonds; high to low) and returns it. */
export function sortHand(h, mode) {
  return h.sort((a, b) => SUIT_ORDER[a.s] - SUIT_ORDER[b.s] || power(b, mode) - power(a, mode));
}
