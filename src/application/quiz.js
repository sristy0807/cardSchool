// Use case: a quiz level. Question generators return data (cards, suits, text), never HTML
// widgets; the quiz screen draws them. Prompts may contain <b> for emphasis.
import { SUITS, deck52, deck32, sortHand, isRed, P29, pts } from '../domain/cards.js';
import { SYM, SNAME, BN, cname, longName, fmt } from '../domain/notation.js';
import { winnerIdx } from '../domain/trick.js';
import { callBridgeScore } from '../domain/scoring.js';
import { rnd, pick, shuffle } from '../domain/random.js';
import { quizStars } from './rewards.js';

/**
 * @typedef {{kind: 'card', card: object, label?: string, ok: boolean}
 *         | {kind: 'suit', suit: string, style: 'full'|'plain', ok: boolean}
 *         | {kind: 'text', text: string, ok: boolean}} Choice
 * @typedef {{prompt: string, show?: {cards: object[], label?: string, row?: boolean}, choices: Choice[], cards?: boolean, explain: string}} Question
 */

const SPADE = '♠︎';

function suitQ(rand) {
  if (rand() < 0.5) {
    const c = pick(rand, deck52());
    return {
      prompt: 'Which suit is this card?', show: { cards: [c] },
      choices: SUITS.map((s) => ({ kind: 'suit', suit: s, style: 'full', ok: s === c.s })),
      explain: `${SYM[c.s]} is ${SNAME[c.s]} (${BN[c.s]}). ${isRed(c.s) ? 'Hearts and Diamonds are red.' : 'Spades and Clubs are black.'}`,
    };
  }
  const t = pick(rand, deck52());
  const sameRank = { s: pick(rand, SUITS.filter((s) => s !== t.s)), r: t.r };
  let r2; do { r2 = 2 + rnd(rand, 13); } while (r2 === t.r);
  const sameSuit = { s: t.s, r: r2 };
  let x; do { x = pick(rand, deck52()); } while (x.s === t.s || x.r === t.r);
  const opts = shuffle(rand, [t, sameRank, sameSuit, x]);
  return { prompt: `Tap the <b>${longName(t)}</b>`, choices: opts.map((o) => ({ kind: 'card', card: o, ok: o === t })), cards: true, explain: `The ${longName(t)} is written ${cname(t)}.` };
}

function rankQ(rand) {
  const s = pick(rand, SUITS);
  let a, b;
  if (rand() < 0.6) { a = 9 + rnd(rand, 6); do { b = 9 + rnd(rand, 6); } while (b === a); }
  else { a = 2 + rnd(rand, 13); do { b = 2 + rnd(rand, 13); } while (b === a); }
  const A = { s, r: a }, B = { s, r: b }, hi = a > b ? A : B;
  return {
    prompt: 'Same suit — which card is <b>higher</b>?', choices: [A, B].map((c) => ({ kind: 'card', card: c, ok: c === hi })), cards: true,
    explain: `Low → high: 2 3 4 5 6 7 8 9 10 J Q K <b>A</b>. So ${cname(hi)} is higher.`,
  };
}

function followQ(rand) {
  const d = shuffle(rand, deck52()), led = d.pop();
  const same = d.filter((c) => c.s === led.s), diff = d.filter((c) => c.s !== led.s);
  const k = rand() < 0.75 ? 1 + rnd(rand, 2) : 0;
  const hand = sortHand([...same.slice(0, k), ...diff.slice(0, 6 - k)], 'std');
  return {
    prompt: k ? 'West led this card. Tap a card you are <b>allowed</b> to play.' : 'West led this card. You have none of that suit — tap <b>any</b> card.',
    show: { cards: [led], label: 'Led card' },
    choices: hand.map((c) => ({ kind: 'card', card: c, ok: k ? c.s === led.s : true })), cards: true,
    explain: k ? `You hold ${SNAME[led.s]}, so you must follow suit with a ${SYM[led.s]}.` : `No ${SNAME[led.s]} in your hand, so any card is legal.`,
  };
}

function trickQ(rand, trump) {
  const d = shuffle(rand, deck52());
  const take = (f) => { const i = d.findIndex(f); return i < 0 ? null : d.splice(i, 1)[0]; };
  const lead = trump ? (rand() < 0.15 ? 'S' : pick(rand, ['H', 'D', 'C'])) : pick(rand, SUITS);
  const cards = [take((c) => c.s === lead)];
  for (let i = 0; i < 3; i++) {
    const r = rand();
    let c = null;
    if (trump && lead !== 'S' && r < 0.35) c = take((x) => x.s === 'S');
    else if (r < 0.72) c = take((x) => x.s === lead);
    else c = take((x) => x.s !== lead && (!trump || x.s !== 'S') && x.r >= 12);
    cards.push(c || take((x) => x.s !== lead && (!trump || x.s !== 'S')) || take(() => true));
  }
  const tr = trump ? 'S' : null, w = winnerIdx(cards, tr), wc = cards[w];
  const labels = ['West · led', 'North', 'East', 'You'];
  const offHigh = cards.some((c) => c.s !== lead && c.s !== tr && c.r >= 12);
  const ex = tr && wc.s === 'S' && lead !== 'S'
    ? `${cname(wc)} wins: ${cards.filter((c) => c.s === 'S').length > 1 ? 'it is the highest trump.' : 'a trump beats every other suit.'}`
    : `${cname(wc)} wins: highest ${SNAME[lead]}, the suit that was led.${offHigh ? ' Other suits cannot win — even a King or Ace.' : ''}`;
  return {
    prompt: trump ? `Spades ${SPADE} are trump. Which card wins this trick?` : 'No trump. Which card wins this trick?',
    choices: cards.map((c, i) => ({ kind: 'card', card: c, label: labels[i], ok: i === w })), cards: true, explain: ex,
  };
}

/** Four answer options containing the correct one, shuffled. */
function numOpts(rand, correct, cands) {
  const set = [correct], has = (v) => set.some((x) => Math.abs(x - v) < 1e-9);
  for (const c of cands) { if (set.length >= 4) break; if (!has(c)) set.push(c); }
  let k = 1;
  while (set.length < 4) { if (!has(correct + k)) set.push(correct + k); k++; }
  return shuffle(rand, set);
}

function callBridgeQ(rand) {
  const t = rnd(rand, 5);
  if (t === 0) return {
    prompt: 'In Call Bridge, which suit is <b>always trump</b>?', choices: SUITS.map((s) => ({ kind: 'suit', suit: s, style: 'plain', ok: s === 'S' })),
    explain: `Spades ${SPADE} are always trump in Call Bridge.`,
  };
  const bid = 2 + rnd(rand, 5);
  const won = t <= 2 ? (t === 1 ? bid : bid + 1 + rnd(rand, 3)) : Math.max(0, bid - 1 - rnd(rand, 2));
  const correct = callBridgeScore(bid, won);
  const opts = numOpts(rand, correct, [won, -bid === correct ? bid : -bid, bid, -won, won + 0.1]);
  return {
    prompt: `You called <b>${bid}</b> and won <b>${won}</b> tricks. Your score this round?`,
    choices: opts.map((v) => ({ kind: 'text', text: fmt(v), ok: Math.abs(v - correct) < 1e-9 })),
    explain: won >= bid
      ? `You made your call: +${bid}${won > bid ? ` plus 0.1 for each of the ${won - bid} extra trick${won - bid > 1 ? 's' : ''}` : ''} = ${fmt(correct)}.`
      : `You missed your call, so you lose it: −${bid}. Tricks won don't help.`,
  };
}

function twentyNineQ(rand) {
  const t = rnd(rand, 3);
  if (t === 0) {
    const s = pick(rand, SUITS);
    const pairs = [[11, 14], [9, 14], [9, 13], [10, 13], [10, 12], [9, 10], [11, 9], [14, 10], [12, 8], [13, 9]];
    const [a, b] = shuffle(rand, pick(rand, pairs).slice());
    const A = { s, r: a }, B = { s, r: b }, hi = P29[a] > P29[b] ? A : B;
    return { prompt: 'In <b>29</b>, which card is higher?', choices: [A, B].map((c) => ({ kind: 'card', card: c, ok: c === hi })), cards: true, explain: '29 order, high → low: <b>J 9 A 10 K Q 8 7</b>. ' + cname(hi) + ' wins.' };
  }
  if (t === 1) {
    const c = rand() < 0.7 ? { s: pick(rand, SUITS), r: pick(rand, [11, 9, 14, 10]) } : pick(rand, deck32());
    return { prompt: 'How many points is this card worth in 29?', show: { cards: [c] }, choices: [0, 1, 2, 3].map((v) => ({ kind: 'text', text: String(v), ok: v === pts(c) })), explain: 'J = 3, 9 = 2, A = 1, 10 = 1. K, Q, 8 and 7 are worth 0.' };
  }
  const cards = shuffle(rand, deck32()).slice(0, 4), sum = cards.reduce((s, c) => s + pts(c), 0);
  const opts = numOpts(rand, sum, [sum + 1, Math.max(0, sum - 1), sum + 2, sum + 3].filter((v) => v >= 0));
  return {
    prompt: 'This trick was won. How many <b>points</b> are in it?', show: { cards, row: true },
    choices: opts.map((v) => ({ kind: 'text', text: String(v), ok: v === sum })), explain: cards.map((c) => `${cname(c)}=${pts(c)}`).join(', ') + ` → total ${sum}.`,
  };
}

/** Question generators by the level's `quiz` id. */
export const GENERATORS = {
  suit: suitQ, rank: rankQ, follow: followQ,
  trick: (r) => trickQ(r, false), trump: (r) => trickQ(r, true),
  callbridge: callBridgeQ, '29': twentyNineQ,
};

/** One run through a quiz level. */
export function createQuizRun(level, rand) {
  const gen = () => GENERATORS[level.quiz](rand);
  const run = { i: 0, n: level.n, correct: 0, hist: [], q: gen(), answered: false, done: false, pick: -1, lastOk: false };
  return {
    get state() { return run; },
    /** Answer the current question; returns whether it was right (null if already answered). */
    answer(i) {
      if (run.answered) return null;
      run.answered = true; run.pick = i; run.lastOk = !!run.q.choices[i].ok; run.hist.push(run.lastOk);
      if (run.lastOk) run.correct++;
      return run.lastOk;
    },
    next() { run.i++; if (run.i >= run.n) run.done = true; else { run.q = gen(); run.answered = false; } },
    result() { const pass = run.correct >= level.pass; return { pass, stars: quizStars(run.correct, run.n) }; },
  };
}
