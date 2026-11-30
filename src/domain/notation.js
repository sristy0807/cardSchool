// Card vocabulary (the game's ubiquitous language): suit symbols, names, Bangla names, rank labels.
// U+FE0E asks for text glyphs so phones never show emoji suits.
const VS = '︎';

export const SYM = { S: '♠' + VS + VS, H: '♥' + VS + VS, D: '♦' + VS + VS, C: '♣' + VS + VS };
export const SNAME = { S: 'Spades', H: 'Hearts', D: 'Diamonds', C: 'Clubs' };
export const BN = { S: 'ইস্কাপন', H: 'হরতন', D: 'রুইতন', C: 'চিড়িতন' };
export const SEATN = ['You', 'West', 'North', 'East'];

export const rl = (r) => ({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A' }[r] || String(r));
export const cname = (c) => rl(c.r) + SYM[c.s];
export const longName = (c) => ({ 11: 'Jack', 12: 'Queen', 13: 'King', 14: 'Ace' }[c.r] || c.r) + ' of ' + SNAME[c.s];

/** Number as shown in scores: real minus sign, one decimal when needed. */
export const fmt = (v) => (v < 0 ? '−' : '') + (Number.isInteger(v) ? Math.abs(v) : Math.abs(v).toFixed(1));
