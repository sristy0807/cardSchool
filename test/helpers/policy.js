// A simple, deterministic "you" player used by tests on both the old and the new game.
import { estimateTricks, maxBid29, bestSuit29 } from '../../src/domain/handEval.js';
import { winnerIdx } from '../../src/domain/trick.js';

/** Decide your move from a table state (both versions share the field names). */
export function yourMove(g, { canReveal, legal }) {
  const h = g.hands[0];
  if (g.phase === 'bid' && g.mode === 'cb' && g.bidTurn === 0 && g.bids[0] === null) return { type: 'call', n: estimateTricks(h) };
  if (g.phase === 'bid' && g.mode === '29' && g.auction.turn === 0 && !g.auction.passed[0] && g.auction.holder !== 0) {
    const nx = Math.max(16, g.auction.high + 1);
    return nx <= maxBid29(h) ? { type: 'bid', value: nx } : { type: 'pass' };
  }
  if (g.phase === 'trump' && g.bidder === 0 && !g.trump) return { type: 'trump', suit: bestSuit29(h) };
  if (g.phase === 'play' && g.turn === 0 && g.trick.length < 4) {
    if (canReveal) {
      const winP = g.trick[winnerIdx(g.trick.map((t) => t.c), null, '29')].p;
      if (winP !== 2) return { type: 'reveal' };
    }
    const L = legal();
    // play the last legal card (a mix of high and low plays across hands)
    const c = L[L.length - 1];
    return { type: 'play', index: h.findIndex((x) => x.s === c.s && x.r === c.r) };
  }
  if (g.phase === 'summary') return g.round < g.maxRounds ? { type: 'next' } : null;
  return null;
}
