// Public positions: everything one seat knows at its turn, as plain JSON.
// The game (or any client) sends a public position to the coach; the coach rebuilds a full
// table from it for simulation, filling the unknown hands arbitrarily (evaluateMoves re-deals
// them at random in every simulated world, so the filler never matters).
import { deck52, deck32, sameCard, isInDeck } from '../cards.js';
import { RuleError, newGame } from '../games/game.js';
import { knownTrump } from '../games/visible.js';

/**
 * Completed tricks of one round, from a list of {round, action} entries (a move log), with who
 * asked to reveal trump just before playing. Tricks are split where the game cleared them
 * (CLEAR_TRICK). If the list does not start at the deal (e.g. a game resumed from a save), the
 * tricks of that round are unknown and none are returned, rather than wrongly grouped ones.
 * @returns {{p: number, c: object, revealed: boolean}[][]}
 */
export function roundTricks(entries, round) {
  let tricks = null, cur = [];
  const askedReveal = new Set();
  for (const { round: r, action: a } of entries) {
    if (r !== round) continue;
    if (a.type === 'START_DEAL' || a.type === 'NEXT_ROUND') { tricks = []; cur = []; askedReveal.clear(); continue; }
    if (!tricks) continue; // round seen from the middle: unreliable
    if (a.type === 'REVEAL') askedReveal.add(a.seat);
    else if (a.type === 'PLAY') cur.push({ p: a.seat, c: { s: a.card.s, r: a.card.r }, revealed: askedReveal.delete(a.seat) });
    else if (a.type === 'CLEAR_TRICK') { if (cur.length === 4) tricks.push(cur); cur = []; }
  }
  return tricks || [];
}

/**
 * What `seat` knows right now. Contains no hidden information.
 * `played` (cards already played this round) is always complete; `tricks` (who played what, used
 * to deduce voids) is empty when unknown, e.g. after resuming a saved game in the middle of a deal.
 * @param {object} s  full state
 * @param {number} seat
 * @param {{p: number, c: object, revealed?: boolean}[][]} tricks  this round's completed tricks (public)
 */
export function publicPosition(s, seat, tricks) {
  // cards already played this round (public): everything that is in no hand and not in the trick
  const inPlay = [...s.hands.flat(), ...s.trick.map((t) => t.c)];
  const deck = s.mode === '29' ? deck32() : deck52();
  const pos = {
    mode: s.mode, phase: s.phase, seat, round: s.round,
    hand: s.hands[seat].map((c) => ({ ...c })),
    handSizes: s.hands.map((h) => h.length),
    trick: s.trick.map((t) => ({ p: t.p, c: { ...t.c } })),
    played: s.phase === 'play' ? deck.filter((c) => !inPlay.some((x) => sameCard(x, c))) : [],
    tricks: tricks.map((t) => t.map(({ p, c, revealed }) => ({ p, c: { ...c }, revealed: !!revealed }))),
    trump: knownTrump(s, seat),
    trumpRevealed: s.trumpRevealed,
    mustTrump: s.mustTrump === seat,
    tricksWon: s.tricksWon.slice(),
  };
  if (s.mode === 'cb') pos.calls = s.bids.slice();
  if (s.mode === '29') {
    pos.teamPoints = s.teamPts.slice();
    pos.bidder = s.bidder;
    pos.bidValue = s.bidValue;
    pos.trumpHidden = !!s.trump && !s.trumpRevealed; // a trump exists but is not public
    if (s.phase === 'bid') pos.auction = { high: s.auction.high, holder: s.auction.holder, passed: s.auction.passed.slice() };
  }
  return pos;
}

const bad = (why, detail = {}) => new RuleError('bad_position', { why, ...detail });

/**
 * A full table consistent with a public position (phase "play", the seat to move).
 * Unknown cards are dealt to the other seats in a fixed order; a hidden 29 trump gets a placeholder.
 */
export function stateFromPosition(pos) {
  const { mode, seat } = pos;
  if (!['practice', 'cb', '29'].includes(mode)) throw bad('unknown mode', { mode });
  if (!Number.isInteger(seat) || seat < 0 || seat > 3) throw bad('seat must be 0-3');
  if (pos.phase !== 'play') throw bad('only play positions can be simulated', { phase: pos.phase });
  const rank = mode === '29' ? '29' : 'std';
  const trick = pos.trick || [], tricks = pos.tricks || [], hand = pos.hand || [];
  const trickCards = tricks.flat().map((t) => t.c);
  const played = Array.isArray(pos.played) ? pos.played : trickCards; // older clients: only tricks
  if (!trickCards.every((c) => played.some((x) => sameCard(x, c)))) throw bad('a card in tricks is missing from played');
  for (const t of tricks) if (t.length !== 4 || new Set(t.map((x) => x.p)).size !== 4) throw bad('each completed trick has one card from each of the 4 seats');
  const seen = [...hand, ...trick.map((t) => t.c), ...played];
  for (const c of seen) if (!isInDeck(c, rank)) throw bad('card not in this deck', { card: c });
  if (new Set(seen.map((c) => c.s + c.r)).size !== seen.length) throw bad('a card appears twice');
  if (trick.length > 3) throw bad('the trick is already full');
  if (trick.length && trick[trick.length - 1].p === seat) throw bad('it is not your turn');
  const sizes = pos.handSizes;
  if (!Array.isArray(sizes) || sizes.length !== 4 || sizes[seat] !== hand.length) throw bad('handSizes must list 4 seats and match your hand');

  const unseen = (mode === '29' ? deck32() : deck52()).filter((c) => !seen.some((x) => sameCard(x, c)));
  const others = [0, 1, 2, 3].filter((p) => p !== seat);
  if (others.reduce((a, p) => a + sizes[p], 0) !== unseen.length) throw bad('hand sizes do not add up to the unseen cards', { unseen: unseen.length });

  const s = newGame(mode, { dealer: 0 });
  s.phase = 'play';
  s.hands[seat] = hand.map((c) => ({ ...c }));
  let k = 0;
  for (const p of others) { s.hands[p] = unseen.slice(k, k + sizes[p]); k += sizes[p]; }
  s.trick = trick.map((t) => ({ p: t.p, c: { ...t.c } }));
  s.turn = seat;
  s.tricksWon = (pos.tricksWon || [0, 0, 0, 0]).slice();
  if (mode === '29') {
    s.teamPts = (pos.teamPoints || [0, 0]).slice();
    s.bidder = pos.bidder ?? null;
    s.bidValue = pos.bidValue ?? null;
    s.trumpRevealed = !!pos.trumpRevealed;
    // known trump as given; a hidden one gets a placeholder (re-guessed per simulated world)
    s.trump = pos.trump || (pos.trumpHidden ? 'S' : null);
    if (pos.trumpHidden && s.bidder === seat && !pos.trump) throw bad('the bidder knows the trump: send it');
    if (!pos.trump && !pos.trumpHidden) s.trumpRevealed = false;
    s.mustTrump = pos.mustTrump ? seat : -1;
  } else {
    s.trump = 'S';
    s.trumpRevealed = true;
  }
  return s;
}
