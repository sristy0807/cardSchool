// Information hiding: what one seat is allowed to know about the table.
// Used by AI tools (MCP) so an agent can never peek at other players' cards or the hidden trump.
import { pending, legalMoves, canReveal, bidOptions } from './game.js';

/** Trump as this seat knows it (29: hidden until revealed, except for the bidder). */
export function knownTrump(s, seat) {
  if (s.mode !== '29') return s.trump;
  return s.trumpRevealed || s.bidder === seat ? s.trump : null;
}

/**
 * The table from one seat's point of view.
 * @param {object} s  full game state
 * @param {number} seat  0..3
 */
export function visibleState(s, seat) {
  const p = pending(s);
  const yourTurn = p.seat === seat;
  const v = {
    mode: s.mode, round: s.round, maxRounds: s.maxRounds, phase: s.phase, seat, dealer: s.dealer,
    waitingFor: p.kind === 'call' || p.kind === 'bid' || p.kind === 'trump' || p.kind === 'play' ? { kind: p.kind, seat: p.seat } : { kind: p.kind },
    yourTurn,
    hand: s.hands[seat].map((c) => ({ ...c })),
    handSizes: s.hands.map((h) => h.length),
    trick: s.trick.map((t) => ({ seat: t.p, card: { ...t.c } })),
    trickWinner: s.won,
    tricksWon: s.tricksWon.slice(),
    trump: knownTrump(s, seat),
    trumpRevealed: s.trumpRevealed,
  };
  if (s.mode === 'cb') {
    v.calls = s.bids.slice();
    v.totals = s.scores10.map((x) => x / 10);
  }
  if (s.mode === '29') {
    v.teamPoints = s.teamPts.slice();
    v.gamePoints = s.game.slice();
    v.bidder = s.bidder;
    v.bidValue = s.bidValue;
    if (s.phase === 'bid') v.auction = { high: s.auction.high, holder: s.auction.holder, passed: s.auction.passed.slice(), turn: s.auction.turn };
  }
  if (yourTurn && p.kind === 'play') {
    v.legalMoves = legalMoves(s, seat).map((c) => ({ ...c }));
    v.canRevealTrump = canReveal(s, seat);
  }
  if (yourTurn && p.kind === 'bid') v.bidOptions = bidOptions(s);
  return v;
}
