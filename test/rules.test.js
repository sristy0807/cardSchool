// The rules as taught in the lessons. These read as the game's specification.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deck52, deck32, pts, sortHand } from '../src/domain/cards.js';
import { beats, winnerIdx, trickPoints } from '../src/domain/trick.js';
import { callBridgeScore, callBridgeRound10 } from '../src/domain/scoring.js';
import { newGame, reduce, legalMoves, canReveal, pending, RuleError } from '../src/domain/games/game.js';
import { mulberry32, shuffle } from '../src/domain/random.js';

const c = (r, s) => ({ r, s });

test('a deck has 52 cards; 29 uses 32 cards (7 to Ace)', () => {
  assert.equal(deck52().length, 52);
  assert.equal(deck32().length, 32);
  assert.ok(deck32().every((x) => x.r >= 7));
});

test('L4: highest card of the led suit wins; other suits cannot win', () => {
  // 7♥ led, 2♥, A♣, 10♥ → 10♥ wins
  assert.equal(winnerIdx([c(7, 'H'), c(2, 'H'), c(14, 'C'), c(10, 'H')], null), 3);
});

test('L5: any trump beats any other suit; tiny 2♠ beats hearts', () => {
  assert.equal(winnerIdx([c(13, 'H'), c(14, 'H'), c(2, 'S'), c(12, 'H')], 'S'), 2);
  assert.ok(beats(c(3, 'S'), c(2, 'S'), 'S', 'std'), 'higher trump beats lower trump');
});

test('L7: Call Bridge scoring — call 4 win 6 → 4.2; call 4 win 3 → −4; exact → +call', () => {
  assert.equal(callBridgeScore(4, 6), 4.2);
  assert.equal(callBridgeScore(4, 3), -4);
  assert.equal(callBridgeScore(3, 3), 3);
  assert.equal(callBridgeRound10(4, 6), 42);
});

test('L9: 29 order J 9 A 10 K Q 8 7 and points J3 9:2 A1 10:1 = 28 in the deck', () => {
  const order = [11, 9, 14, 10, 13, 12, 8, 7];
  for (let i = 0; i + 1 < order.length; i++) assert.ok(beats(c(order[i], 'S'), c(order[i + 1], 'S'), null, '29'));
  assert.equal(deck32().reduce((a, x) => a + pts(x), 0), 28);
  assert.equal(trickPoints([c(11, 'H'), c(9, 'H'), c(14, 'S'), c(13, 'D')]), 6);
});

test('hands are sorted ♠ ♥ ♣ ♦, high to low', () => {
  const h = sortHand([c(2, 'D'), c(14, 'S'), c(9, 'C'), c(13, 'H'), c(3, 'S')], 'std');
  assert.deepEqual(h, [c(14, 'S'), c(3, 'S'), c(13, 'H'), c(9, 'C'), c(2, 'D')]);
});

function tableWith(mode, hands, extra = {}) {
  return { ...newGame(mode, { dealer: 3 }), phase: 'play', hands, trump: mode === '29' ? 'H' : 'S', trumpRevealed: mode !== '29', ...extra };
}

test('L3: must follow suit when you can', () => {
  const s = tableWith('cb', [[c(13, 'H'), c(3, 'H'), c(14, 'S'), c(9, 'C')], [], [], []], { trick: [{ p: 3, c: c(7, 'H') }], turn: 0 });
  assert.deepEqual(legalMoves(s, 0), [c(13, 'H'), c(3, 'H')]);
  assert.throws(() => reduce(s, { type: 'PLAY', seat: 0, card: c(14, 'S') }), (e) => e instanceof RuleError && e.code === 'illegal' && e.detail.code === 'follow');
});

test('Call Bridge: out of the led suit and holding a spade, you must play a spade', () => {
  const s = tableWith('cb', [[c(14, 'D'), c(2, 'S'), c(9, 'C')], [], [], []], { trick: [{ p: 3, c: c(7, 'H') }], turn: 0 });
  assert.deepEqual(legalMoves(s, 0), [c(2, 'S')]);
});

test('29: out of the led suit you may discard; after asking to reveal you must trump', () => {
  let s = tableWith('29', [[c(14, 'D'), c(9, 'H'), c(8, 'C')], [], [], []], { trick: [{ p: 3, c: c(7, 'S') }], turn: 0 });
  assert.equal(legalMoves(s, 0).length, 3, 'trump hidden: any card');
  assert.ok(canReveal(s, 0));
  ({ state: s } = reduce(s, { type: 'REVEAL', seat: 0 }));
  assert.equal(s.trumpRevealed, true);
  assert.deepEqual(legalMoves(s, 0), [c(9, 'H')], 'must play trump now');
});

test('29: hidden trump does not win tricks until revealed', () => {
  const four = [{ p: 1, c: c(7, 'S') }, { p: 2, c: c(8, 'S') }, { p: 3, c: c(11, 'H') }, { p: 0, c: c(9, 'S') }];
  const hidden = tableWith('29', [[], [], [], []], { trick: four, trumpRevealed: false });
  assert.equal(reduce(hidden, { type: 'RESOLVE_TRICK' }).state.won, 0, '9♠ wins, J♥ is just a discard');
  const shown = { ...hidden, trumpRevealed: true };
  assert.equal(reduce(shown, { type: 'RESOLVE_TRICK' }).state.won, 3, 'J♥ trumps once revealed');
});

test('29 auction: if everyone else passes, the last player must take the bid at 16', () => {
  const deck = shuffle(mulberry32(7), deck32());
  let { state: s } = reduce(newGame('29', { dealer: 0 }), { type: 'START_DEAL', deck });
  for (let i = 0; i < 3; i++) ({ state: s } = reduce(s, { type: 'PASS', seat: pending(s).seat }));
  assert.equal(s.phase, 'trump');
  assert.equal(s.bidValue, 16);
  assert.equal(s.bidder, 0, 'dealer is last to speak');
});

test('the reducer is pure: it never changes the state it is given', () => {
  const s0 = newGame('cb', { dealer: 1 });
  const snap = JSON.stringify(s0);
  reduce(s0, { type: 'START_DEAL', deck: shuffle(mulberry32(3), deck52()) });
  assert.equal(JSON.stringify(s0), snap);
});
