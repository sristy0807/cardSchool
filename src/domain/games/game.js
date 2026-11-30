// The table game as a pure state machine: reduce(state, action) → { state, events }.
// Covers the practice hand, Call Bridge and 29. Field names match the saved games of v1.0,
// so old saves still load.
import { sortHand, sameCard } from '../cards.js';
import { describeTrick } from '../trick.js';
import { callBridgeRound10, madeBid29, gamePoint29 } from '../scoring.js';

/** @typedef {import('../cards.js').Card} Card */
/** @typedef {'practice'|'cb'|'29'} Mode */
/** @typedef {'deal'|'bid'|'trump'|'play'|'summary'} Phase */

export class RuleError extends Error {
  constructor(code, detail = {}) {
    super(code);
    this.code = code;
    this.detail = detail;
  }
}

export const DECK_SIZE = { practice: 52, cb: 52, '29': 32 };
/** Call Bridge calls allowed (as offered by the game). */
export const CALL_RANGE = Object.freeze({ min: 1, max: 8 });
/** 29 bids allowed right now: above the current high bid, from 16 up to 28. */
export const bidRange = (s) => ({ min: Math.max(16, s.auction.high + 1), max: 28 });
export const rankMode = (s) => (s.mode === '29' ? '29' : 'std');
/** Trump that counts right now: in 29 it only counts once revealed. */
export const effectiveTrump = (s) => (s.mode === '29' ? (s.trumpRevealed ? s.trump : null) : s.trump);
export const isTeamGame = (s) => s.mode === '29';
export const handsEmpty = (s) => s.hands.every((h) => h.length === 0);
export const isFinalRound = (s) => s.round >= s.maxRounds;
/** Is this seat on your side? (you are seat 0; in 29 North, seat 2, is your partner) */
export const onYourSide = (s, seat) => seat === 0 || (s.mode === '29' && seat === 2);

/** @param {Mode} mode */
export function newGame(mode, { dealer }) {
  return {
    mode, round: 1, maxRounds: mode === 'practice' ? 1 : 3, dealer,
    phase: 'deal', hands: [[], [], [], []], trick: [], won: null,
    tricksWon: [0, 0, 0, 0], teamPts: [0, 0], turn: 0,
    trump: null, trumpRevealed: true, mustTrump: -1,
    bids: [null, null, null, null], bidTurn: 0, bidCount: 0,
    auction: null, bidder: null, bidValue: null, deck: [],
    scores10: [0, 0, 0, 0], game: [0, 0],
  };
}

// ---------- queries ----------

/** What the game is waiting for. */
export function pending(s) {
  switch (s.phase) {
    case 'deal': return { kind: 'deal' };
    case 'bid': return s.mode === 'cb' ? { kind: 'call', seat: s.bidTurn } : { kind: 'bid', seat: s.auction.turn };
    case 'trump': return { kind: 'trump', seat: s.bidder };
    case 'play':
      if (s.trick.length === 4) return { kind: s.won === null ? 'resolve' : 'clear' };
      if (handsEmpty(s)) return { kind: 'endDeal' };
      return { kind: 'play', seat: s.turn };
    default: return { kind: 'summary' };
  }
}

/** Cards a seat may play now. */
export function legalMoves(s, p) {
  const h = s.hands[p];
  if (!s.trick.length) return h.slice();
  const ls = s.trick[0].c.s, f = h.filter((c) => c.s === ls);
  if (f.length) return f;
  if (s.mode !== '29' || s.mustTrump === p) {
    const t = h.filter((c) => c.s === s.trump);
    if (t.length) return t;
  }
  return h.slice();
}

export const isLegal = (s, p, card) => legalMoves(s, p).some((c) => sameCard(c, card));

/** Why a card is not allowed: must follow the led suit, or (void in it) must play trump. */
export function illegalReason(s, p) {
  const ls = s.trick[0].c.s;
  if (s.hands[p].some((x) => x.s === ls)) return { code: 'follow', suit: ls };
  return { code: 'trump', led: ls, suit: s.trump };
}

/** 29: a seat that can't follow suit may ask for the hidden trump. */
export function canReveal(s, p) {
  return s.mode === '29' && s.phase === 'play' && s.turn === p && s.trick.length > 0 && s.trick.length < 4 &&
    !s.trumpRevealed && !s.hands[p].some((c) => c.s === s.trick[0].c.s);
}

/** 29 auction: the bids a seat may make now. */
export function bidOptions(s) {
  const { min, max } = bidRange(s), out = [];
  for (let v = min; v <= Math.min(max, min + 3); v++) out.push(v);
  return out;
}

/** Result of the deal just finished (derived, so it also works for restored saves). */
export function dealOutcome(s) {
  if (s.mode === 'practice') return { mode: s.mode, tricks: s.tricksWon.slice() };
  if (s.mode === 'cb') return { mode: s.mode, round10: s.bids.map((b, p) => callBridgeRound10(b, s.tricksWon[p])) };
  const bidTeam = s.bidder % 2;
  return { mode: s.mode, bidTeam, made: madeBid29(s.teamPts, s.bidder, s.bidValue) };
}

// ---------- reducer ----------

// State is plain JSON data, so a JSON round-trip is a full deep copy (and works in every browser).
const clone = (s) => JSON.parse(JSON.stringify(s));
const need = (ok, code, detail) => { if (!ok) throw new RuleError(code, detail); };

/**
 * @param {object} state
 * @param {{type: string, [k: string]: any}} action
 * @returns {{state: object, events: object[]}}
 */
export function reduce(state, action) {
  const s = clone(state), ev = [];
  const fn = HANDLERS[action.type];
  need(fn, 'unknown_action', { type: action.type });
  fn(s, action, ev);
  return { state: s, events: ev };
}

const HANDLERS = {
  START_DEAL(s, { deck }, ev) {
    need(s.phase === 'deal', 'wrong_phase');
    startDeal(s, deck, ev);
  },

  NEXT_ROUND(s, { deck }, ev) {
    need(s.phase === 'summary' && !isFinalRound(s), 'wrong_phase');
    s.round++;
    s.dealer = (s.dealer + 1) % 4;
    startDeal(s, deck, ev);
  },

  CALL(s, { seat, n }, ev) {
    need(s.phase === 'bid' && s.mode === 'cb' && s.bidTurn === seat && s.bids[seat] === null, 'not_your_call');
    need(Number.isInteger(n) && n >= CALL_RANGE.min && n <= CALL_RANGE.max, 'bad_call', { ...CALL_RANGE });
    s.bids[seat] = n;
    s.bidTurn = (seat + 1) % 4;
    s.bidCount++;
    ev.push({ type: 'called', seat, n });
    if (s.bidCount === 4) {
      s.phase = 'play';
      s.turn = (s.dealer + 1) % 4;
      ev.push({ type: 'callsDone' });
    }
  },

  BID(s, { seat, value }, ev) {
    const a = s.auction;
    need(s.phase === 'bid' && s.mode === '29' && a.turn === seat && !a.passed[seat] && a.holder !== seat, 'not_your_bid');
    const range = bidRange(s);
    need(Number.isInteger(value) && value >= range.min && value <= range.max, 'bad_bid', range);
    a.high = value;
    a.holder = seat;
    ev.push({ type: 'bid', seat, value });
    afterAuctionMove(s, seat, ev);
  },

  PASS(s, { seat }, ev) {
    const a = s.auction;
    need(s.phase === 'bid' && s.mode === '29' && a.turn === seat && !a.passed[seat] && a.holder !== seat, 'not_your_bid');
    a.passed[seat] = true;
    ev.push({ type: 'passed', seat });
    afterAuctionMove(s, seat, ev);
  },

  CHOOSE_TRUMP(s, { seat, suit }, ev) {
    need(s.phase === 'trump' && s.bidder === seat && !s.trump, 'not_your_trump');
    need(['S', 'H', 'D', 'C'].includes(suit), 'bad_suit');
    s.trump = suit;
    ev.push({ type: 'trumpChosen', seat, suit, value: s.bidValue });
    for (let p = 0; p < 4; p++) s.hands[p] = sortHand(s.hands[p].concat(s.deck.splice(0, 4)), '29');
    s.phase = 'play';
    s.turn = (s.dealer + 1) % 4;
    ev.push({ type: 'dealt', perSeat: 4 });
  },

  REVEAL(s, { seat }, ev) {
    need(canReveal(s, seat), 'cannot_reveal');
    s.trumpRevealed = true;
    s.mustTrump = seat;
    ev.push({ type: 'revealed', seat, suit: s.trump, led: s.trick[0].c.s, hasTrump: s.hands[seat].some((c) => c.s === s.trump) });
  },

  PLAY(s, { seat, card }, ev) {
    need(s.phase === 'play' && s.turn === seat && s.trick.length < 4, 'not_your_turn');
    const h = s.hands[seat], i = h.findIndex((c) => sameCard(c, card));
    need(i >= 0, 'not_in_hand');
    if (!isLegal(s, seat, card)) throw new RuleError('illegal', illegalReason(s, seat));
    const [c] = h.splice(i, 1);
    s.trick.push({ p: seat, c });
    s.turn = (seat + 1) % 4;
    ev.push({ type: 'played', seat, card: c });
  },

  RESOLVE_TRICK(s, _a, ev) {
    need(s.phase === 'play' && s.trick.length === 4 && s.won === null, 'trick_not_full');
    const d = describeTrick(s.trick.map((t) => t.c), effectiveTrump(s), rankMode(s)), w = s.trick[d.winnerIndex].p;
    s.tricksWon[w]++;
    const points = s.mode === '29' ? d.points : null;
    if (points !== null) s.teamPts[w % 2] += points;
    s.won = w;
    ev.push({ type: 'trickWon', winner: w, card: d.winner, led: d.led, trumped: d.trumped, points });
  },

  CLEAR_TRICK(s, _a, ev) {
    need(s.won !== null, 'trick_not_resolved');
    const w = s.won;
    s.trick = [];
    s.won = null;
    s.mustTrump = -1;
    s.turn = w;
    ev.push({ type: 'trickCleared', winner: w });
  },

  END_DEAL(s, _a, ev) {
    need(s.phase === 'play' && s.trick.length === 0 && handsEmpty(s), 'deal_not_over');
    const o = dealOutcome(s);
    if (o.mode === 'cb') o.round10.forEach((v, p) => (s.scores10[p] += v));
    if (o.mode === '29') s.game[o.bidTeam] += gamePoint29(o.made);
    s.phase = 'summary';
    ev.push({ type: 'dealEnded', final: isFinalRound(s) });
  },
};

function startDeal(s, deck, ev) {
  need(Array.isArray(deck) && deck.length === DECK_SIZE[s.mode], 'bad_deck');
  const d = deck.map((c) => ({ s: c.s, r: c.r }));
  Object.assign(s, {
    trick: [], won: null, tricksWon: [0, 0, 0, 0], teamPts: [0, 0],
    bids: [null, null, null, null], mustTrump: -1, bidder: null,
  });
  if (s.mode === '29') {
    for (let p = 0; p < 4; p++) s.hands[p] = sortHand(d.splice(0, 4), '29');
    s.deck = d;
    s.trump = null;
    s.trumpRevealed = false;
    s.auction = { high: 15, holder: null, passed: [false, false, false, false], turn: (s.dealer + 1) % 4 };
    s.phase = 'bid';
    ev.push({ type: 'dealStarted', mode: s.mode, perSeat: 4 });
    return;
  }
  for (let p = 0; p < 4; p++) s.hands[p] = sortHand(d.splice(0, 13), 'std');
  s.deck = [];
  s.trump = 'S';
  s.trumpRevealed = true;
  if (s.mode === 'practice') {
    s.phase = 'play';
    s.turn = (s.dealer + 1) % 4;
  } else {
    s.phase = 'bid';
    s.bidTurn = (s.dealer + 1) % 4;
    s.bidCount = 0;
  }
  ev.push({ type: 'dealStarted', mode: s.mode, perSeat: 13, turn: s.turn });
}

/** 29 auction bookkeeping after a bid or a pass. */
function afterAuctionMove(s, seat, ev) {
  const a = s.auction, active = () => [0, 1, 2, 3].filter((p) => !a.passed[p]);
  a.turn = (seat + 1) % 4;
  if (active().length > 1) {
    let k = 0;
    while ((a.passed[a.turn] || a.turn === a.holder) && k++ < 4) a.turn = (a.turn + 1) % 4;
  }
  const act = active();
  if (act.length === 1 && a.holder === null) {
    a.holder = act[0];
    a.high = 16;
    ev.push({ type: 'forcedBid', seat: a.holder });
    return endAuction(s, ev);
  }
  if (act.length <= 1) return endAuction(s, ev);
  while (a.passed[a.turn] || a.turn === a.holder) a.turn = (a.turn + 1) % 4;
}

function endAuction(s, ev) {
  s.bidder = s.auction.holder;
  s.bidValue = s.auction.high;
  s.phase = 'trump';
  ev.push({ type: 'auctionWon', seat: s.bidder, value: s.bidValue });
}
