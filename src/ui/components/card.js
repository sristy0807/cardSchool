// Card drawing. Suits are SVG so iOS/Android never swap in emoji.
import { isRed } from '../../domain/cards.js';
import { rl, longName } from '../../domain/notation.js';

const SUITSVG = {
  S: '<path d="M50 4C38 22 8 38 8 60c0 14 11 23 23 23 7 0 13-3 16-8-1 9-5 15-12 21h30c-7-6-11-12-12-21 3 5 9 8 16 8 12 0 23-9 23-23C92 38 62 22 50 4z"/>',
  H: '<path d="M50 92C20 68 4 52 4 32 4 17 15 6 29 6c9 0 17 5 21 13 4-8 12-13 21-13 14 0 25 11 25 26 0 20-16 36-46 60z"/>',
  D: '<path d="M50 2 88 50 50 98 12 50z"/>',
  C: '<circle cx="50" cy="27" r="21"/><circle cx="26" cy="58" r="21"/><circle cx="74" cy="58" r="21"/><path d="M44 52h12c0 20 4 30 14 44H30c10-14 14-24 14-44z"/>',
};
const sv = (s) => `<svg class="sv" viewBox="0 0 100 100" aria-hidden="true">${SUITSVG[s]}</svg>`;

/** @param {{s: string, r: number}} c @param {{cls?: string, attr?: string}} [o] */
export function cardHTML(c, o = {}) {
  return `<div class="card ${isRed(c.s) ? 'red' : ''} ${o.cls || ''}" ${o.attr || ''} role="img" aria-label="${longName(c)}"><span class="tl">${rl(c.r)}${sv(c.s)}</span><span class="mid">${sv(c.s)}</span><span class="br">${rl(c.r)}${sv(c.s)}</span></div>`;
}

/** Small card for lessons. */
export const C = (r, s) => cardHTML({ r, s }, { cls: 'sm' });
export const row = (...cs) => `<div class="crow">${cs.join('')}</div>`;
export const starsHTML = (n) => `<div class="bigstars">${[0, 1, 2].map((i) => `<span>${i < n ? '★' : '☆'}</span>`).join('')}</div>`;
