// Move evaluation by Monte Carlo simulation (determinization).
//
// The evaluating seat cannot see the other hands, so we:
//   1. build many "possible worlds": deal the unseen cards randomly to the other seats, keeping
//      each hand size and the known voids (see inferVoids: from this round's tricks, a seat that
//      did not follow suit has none of that suit, etc.); in 29 an unknown hidden trump is guessed
//      uniformly per world (approximation: the auction is not used to weight the guess);
//   2. in every world, try each legal card and let the bots play the rest of the deal;
//   3. average the result per card. All cards are tried in the SAME worlds with the SAME bot
//      randomness ("common random numbers"), so the comparison is fair and less noisy.
// Pure: randomness comes from the injected rand.
import { SUITS, deck52, deck32, sameCard } from '../cards.js';
import { reduce, pending, legalMoves, RuleError } from '../games/game.js';
import { knownTrump } from '../games/visible.js';
import { shuffle, rnd, mulberry32 } from '../random.js';

/**
 * Voids every player can deduce from the tricks played so far in this round.
 *   - did not follow the led suit → has none of the led suit;
 *   - Call Bridge: did not follow and did not play a spade → has no spades either (must trump);
 *   - 29: asked to reveal trump in that trick and then did not play trump → has no trump.
 * @param {{p: number, c: object, revealed?: boolean}[][]} tricks  in play order; `revealed`: the
 *        player asked to reveal trump just before this card
 * @param {{mode: string, trump: string|null}} o  trump as the evaluating seat knows it
 * @returns {Record<number, string[]>} suits each seat is known to lack
 */
export function inferVoids(tricks, { mode, trump }) {
  const v = { 0: new Set(), 1: new Set(), 2: new Set(), 3: new Set() };
  for (const t of tricks) {
    if (!t.length) continue;
    const led = t[0].c.s;
    for (const { p, c, revealed } of t.slice(1)) {
      if (c.s === led) continue;
      v[p].add(led);
      if (mode !== '29' && c.s !== 'S') v[p].add('S');
      if (mode === '29' && revealed && trump && c.s !== trump) v[p].add(trump);
    }
  }
  return Object.fromEntries(Object.entries(v).map(([k, set]) => [k, [...set]]));
}

/**
 * @param {object} s  full game state (only what `seat` may know is used to build the worlds)
 * @param {number} seat  the seat to play
 * @param {{rand: () => number, bot: {decide: Function}, samples?: number, voids?: Record<number, string[]>}} o
 *        voids: known voids from earlier tricks (see inferVoids); the current trick is always used
 * @returns {{metric: 'tricks'|'points', samples: number, moves: {card: object, expected: number, stderr: number}[], best: object}}
 */
export function evaluateMoves(s, seat, { rand, bot, samples = 200, voids = {} }) {
  const p = pending(s);
  if (p.kind !== 'play' || p.seat !== seat) throw new RuleError('not_your_turn');
  const metric = s.mode === '29' ? 'points' : 'tricks';
  const score = (st) => (metric === 'points' ? st.teamPts[seat % 2] : st.tricksWon[seat]);
  const base = score(s);
  const moves = legalMoves(s, seat);
  const results = moves.map(() => []);

  for (let i = 0; i < samples; i++) {
    const world = sampleWorld(s, seat, rand, voids);
    const botSeed = Math.floor(rand() * 2 ** 31);
    moves.forEach((card, m) => {
      const end = playOut(reduce(world, { type: 'PLAY', seat, card }).state, bot, mulberry32(botSeed));
      results[m].push(score(end) - base);
    });
  }

  const out = moves.map((card, m) => {
    const xs = results[m], n = xs.length, mean = xs.reduce((a, b) => a + b, 0) / n;
    const sd = Math.sqrt(xs.reduce((a, x) => a + (x - mean) ** 2, 0) / Math.max(1, n - 1));
    return { card: { ...card }, expected: round2(mean), stderr: round2(sd / Math.sqrt(n)) };
  }).sort((a, b) => b.expected - a.expected);
  return { metric, samples, moves: out, best: out[0].card };
}

const round2 = (x) => Math.round(x * 100) / 100;

/** One possible world consistent with what `seat` knows (plus known voids from earlier tricks). */
export function sampleWorld(s, seat, rand, knownVoids = {}) {
  const w = JSON.parse(JSON.stringify(s));
  const others = [0, 1, 2, 3].filter((p) => p !== seat);
  const seen = [...s.hands[seat], ...s.trick.map((t) => t.c)];
  const played = (s.mode === '29' ? deck32() : deck52()).filter((c) =>
    !seen.some((x) => sameCard(x, c)) && !others.some((p) => s.hands[p].some((x) => sameCard(x, c))));
  const unseen = (s.mode === '29' ? deck32() : deck52()).filter((c) =>
    !seen.some((x) => sameCard(x, c)) && !played.some((x) => sameCard(x, c)));

  // known voids: earlier tricks (given) + the current trick
  const current = inferVoids([s.trick.map((t) => ({ p: t.p, c: t.c, revealed: s.mustTrump === t.p }))], { mode: s.mode, trump: knownTrump(s, seat) });
  const voids = {};
  for (const p of [0, 1, 2, 3]) voids[p] = new Set([...(knownVoids[p] || []), ...current[p]]);

  // deal: most constrained seats first; retry, then relax step by step:
  // attempts 0-39 use all voids, 40-48 only the current trick's (certain), the last one none
  const currentOnly = {};
  for (const p of [0, 1, 2, 3]) currentOnly[p] = new Set(current[p]);
  for (let attempt = 0; attempt < 50; attempt++) {
    const pool = shuffle(rand, unseen.slice());
    const hands = {};
    const use = attempt < 40 ? voids : attempt < 49 ? currentOnly : null;
    let ok = true;
    for (const p of [...others].sort((a, b) => voids[b].size - voids[a].size)) {
      const need = s.hands[p].length, hand = [];
      for (let i = 0; i < pool.length && hand.length < need; ) {
        if (use && use[p].has(pool[i].s)) { i++; continue; }
        hand.push(pool.splice(i, 1)[0]);
      }
      if (hand.length < need) { ok = false; break; }
      hands[p] = hand;
    }
    if (ok) { for (const p of others) w.hands[p] = hands[p]; break; }
  }

  // 29: a hidden trump the seat does not know is guessed for this world
  if (s.mode === '29' && knownTrump(s, seat) === null && s.trump) w.trump = SUITS[rnd(rand, 4)];
  return w;
}

/** Let the bots finish the deal (no pauses, no UI). */
export function playOut(state, bot, rand) {
  let s = state;
  for (let guard = 0; guard < 400; guard++) {
    const p = pending(s);
    if (p.kind === 'resolve') s = reduce(s, { type: 'RESOLVE_TRICK' }).state;
    else if (p.kind === 'clear') s = reduce(s, { type: 'CLEAR_TRICK' }).state;
    else if (p.kind === 'play') s = reduce(s, bot.decide(s, p.seat, 'play', rand)).state;
    else return s; // endDeal: hands are empty
  }
  throw new Error('playOut did not finish');
}
