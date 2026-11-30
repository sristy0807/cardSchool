// Information hiding and move evaluation (domain).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newGame, reduce, pending } from '../src/domain/games/game.js';
import { deck52, deck32, sameCard } from '../src/domain/cards.js';
import { shuffle, mulberry32 } from '../src/domain/random.js';
import { heuristicBot } from '../src/domain/bots/heuristic.js';
import { visibleState, knownTrump } from '../src/domain/games/visible.js';
import { evaluateMoves, sampleWorld, playOut } from '../src/domain/analysis/evaluate.js';

/** Deal and let bots play until seat 0 must play (optionally after some tricks). */
function tableAtYourTurn(mode, seed, skipTurns = 0) {
  const r = mulberry32(seed);
  let s = reduce(newGame(mode, { dealer: 3 }), { type: 'START_DEAL', deck: shuffle(r, mode === '29' ? deck32() : deck52()) }).state;
  let skipped = 0;
  for (let i = 0; i < 500; i++) {
    const p = pending(s);
    if (p.kind === 'play' && p.seat === 0 && skipped++ >= skipTurns) return s;
    if (p.kind === 'resolve') s = reduce(s, { type: 'RESOLVE_TRICK' }).state;
    else if (p.kind === 'clear') s = reduce(s, { type: 'CLEAR_TRICK' }).state;
    else s = reduce(s, heuristicBot.decide(s, p.seat, p.kind, r)).state;
  }
  throw new Error('no turn');
}

test('visibleState shows only your hand, sizes of the others, and the trump you know', () => {
  const s = tableAtYourTurn('29', 3);
  const v = visibleState(s, 0);
  assert.deepEqual(v.hand, s.hands[0]);
  assert.deepEqual(v.handSizes, s.hands.map((h) => h.length));
  assert.equal(JSON.stringify(v).includes('"hands"'), false);
  assert.equal(v.trump, knownTrump(s, 0));
  if (!s.trumpRevealed && s.bidder !== 0) assert.equal(v.trump, null);
  assert.ok(v.legalMoves.length >= 1);
});

test('sampled worlds keep your hand, the trick, hand sizes and known voids', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const s = tableAtYourTurn('cb', seed, 2);
    const w = sampleWorld(s, 0, mulberry32(seed));
    assert.deepEqual(w.hands[0], s.hands[0]);
    assert.deepEqual(w.trick, s.trick);
    assert.deepEqual(w.hands.map((h) => h.length), s.hands.map((h) => h.length));
    const all = [...w.hands.flat(), ...w.trick.map((t) => t.c)];
    assert.equal(new Set(all.map((c) => c.s + c.r)).size, all.length, 'no duplicate cards');
    const original = [...s.hands.flat(), ...s.trick.map((t) => t.c)];
    assert.ok(all.every((c) => original.some((x) => sameCard(x, c))), 'only cards still in play');
    if (s.trick.length) {
      const led = s.trick[0].c.s;
      for (const t of s.trick.slice(1)) if (t.c.s !== led) assert.ok(!w.hands[t.p].some((c) => c.s === led), `seat ${t.p} is void in ${led}`);
    }
  }
});

test('a bot playout finishes the deal with every trick counted', () => {
  const s = tableAtYourTurn('cb', 9);
  const end = playOut(s, heuristicBot, mulberry32(1));
  assert.equal(end.tricksWon.reduce((a, b) => a + b), 13);
  assert.ok(end.hands.every((h) => h.length === 0));
});

test('evaluateMoves: deterministic, covers every legal card, sorted best first', () => {
  const s = tableAtYourTurn('29', 5, 1);
  const a = evaluateMoves(s, 0, { rand: mulberry32(4), bot: heuristicBot, samples: 25 });
  const b = evaluateMoves(s, 0, { rand: mulberry32(4), bot: heuristicBot, samples: 25 });
  assert.deepEqual(a, b);
  assert.equal(a.metric, 'points');
  assert.equal(a.moves.length, visibleState(s, 0).legalMoves.length);
  assert.deepEqual(a.best, a.moves[0].card);
  assert.throws(() => evaluateMoves({ ...s, turn: 1 }, 0, { rand: mulberry32(1), bot: heuristicBot }), /not_your_turn/);
});

test('evaluateMoves finds the obvious winner: last to play, holding the only winning card', () => {
  // You play last; West led K♥, North 2♥, East 3♥. You hold A♥ (wins) and 4♥ (loses).
  const base = newGame('cb', { dealer: 0 });
  const s = { ...base, phase: 'play', trump: 'S', trumpRevealed: true, turn: 0,
    hands: [[{ s: 'H', r: 14 }, { s: 'H', r: 4 }], [{ s: 'C', r: 2 }], [{ s: 'C', r: 3 }], [{ s: 'C', r: 4 }]],
    trick: [{ p: 1, c: { s: 'H', r: 13 } }, { p: 2, c: { s: 'H', r: 2 } }, { p: 3, c: { s: 'H', r: 3 } }] };
  const ev = evaluateMoves(s, 0, { rand: mulberry32(1), bot: heuristicBot, samples: 20 });
  assert.deepEqual(ev.best, { s: 'H', r: 14 });
  assert.ok(ev.moves[0].expected >= 1);
});
