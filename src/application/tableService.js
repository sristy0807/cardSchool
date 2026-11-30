// Use case for AI agents (used by the MCP adapter): run several table games at once, with you
// (the agent) in seat 0 and bots in seats 1-3. It reuses GameSession unchanged by plugging in
// "headless" ports: no waiting, no screen, no saving, no stars. Every action returns the
// structured events that happened (your move and the bots' replies) and your visible table.
import { createGameSession } from './gameSession.js';
import { pending, isLegal, illegalReason, RuleError } from '../domain/games/game.js';
import { visibleState, knownTrump } from '../domain/games/visible.js';
import { evaluateMoves, inferVoids } from '../domain/analysis/evaluate.js';
import { mulberry32 } from '../domain/random.js';

const SEAT = 0;
const LEVEL_FOR_MODE = { practice: 6, cb: 8, '29': 10 };
const instant = { wait: () => Promise.resolve() };
const noSaves = { save() {}, clear() {}, load: () => null };
const noProgress = { complete() {}, recordResult() {} };
const silentNarrator = { narrate: () => null, illegal: (r) => r.code };

/** Events as seat 0 may see them: a bot's secret 29 trump choice keeps its suit hidden. */
export const publicEvent = (e) => (e.type === 'trumpChosen' && e.seat !== SEAT ? { ...e, suit: 'hidden' } : e);

/**
 * @param {object} deps
 * @param {import('../domain/bots/heuristic.js').Strategy} deps.bot  strategy for seats 1-3 (and simulations)
 * @param {() => number} deps.random  unpredictable random source in [0, 1) (crypto in production),
 *        used for normal games so there is no seed anyone could search for
 * @param {import('./ports.js').ClockPort} deps.now
 * @param {number} [deps.maxGames]  oldest games are dropped beyond this
 * @param {boolean} [deps.allowSeeds]  analysis mode: accept and return deal seeds. Off by default,
 *        because a known seed lets anyone rebuild the deal (all hidden cards and the hidden trump).
 */
export function createTableService({ bot, random, now, maxGames = 20, allowSeeds = false }) {
  if (typeof random !== 'function') throw new TypeError('createTableService: `random` (a function returning [0, 1)) is required');
  const games = new Map();
  let counter = 0;

  function get(gameId) {
    const g = games.get(gameId);
    if (!g) throw new RuleError('unknown_game', { gameId });
    return g;
  }

  /** Run one session call and collect the events it produced (hidden information removed). */
  async function step(g, fn) {
    g.buffer = [];
    await fn();
    const events = g.buffer.map(publicEvent);
    g.buffer = null;
    return { events, table: visibleState(g.session.view().state, SEAT) };
  }

  function expect(g, kind) {
    const s = g.session.view().state, p = pending(s);
    if (p.kind !== kind || p.seat !== SEAT) throw new RuleError('not_your_turn', { expected: kind, waitingFor: p });
    return s;
  }

  return {
    /** Start a new game; bots act until it is your turn. */
    async newGame({ mode, seed }) {
      if (!(mode in LEVEL_FOR_MODE)) throw new RuleError('bad_mode', { mode, modes: Object.keys(LEVEL_FOR_MODE) });
      if (seed !== undefined && !allowSeeds) throw new RuleError('seeds_disabled', { why: 'seeds are only accepted in analysis mode; a known seed reveals the whole deal' });
      // analysis mode: a seeded, repeatable deal; normal mode: unpredictable randomness, no seed at all
      const s0 = allowSeeds ? (Number.isInteger(seed) ? seed : Math.floor(random() * 2 ** 31)) : undefined;
      const rand = allowSeeds ? mulberry32(s0) : random;
      const gameId = 'g' + ++counter;
      const moveLog = { entries: [], record(e) { this.entries.push(e); } };
      const g = { gameId, mode, seed: s0, moveLog, buffer: null };
      const presenter = { render() {}, effect: () => 0, events: (evts) => { if (g.buffer) g.buffer.push(...evts); } };
      g.session = createGameSession({
        level: { id: LEVEL_FOR_MODE[mode], mode }, rand, scheduler: instant, presenter,
        narrator: silentNarrator, saves: noSaves, progress: noProgress, moveLog, now, bots: [null, bot, bot, bot],
      });
      games.set(gameId, g);
      while (games.size > maxGames) games.delete(games.keys().next().value);
      const result = await step(g, () => g.session.start());
      return allowSeeds ? { gameId, seed: s0, ...result } : { gameId, ...result };
    },

    /** Your view of the table. */
    table(gameId) { return visibleState(get(gameId).session.view().state, SEAT); },

    /**
     * Make your move.
     * @param {string} gameId
     * @param {{type: 'call', n: number} | {type: 'bid', value: number} | {type: 'pass'} | {type: 'trump', suit: string}
     *        | {type: 'reveal'} | {type: 'play', card: {s: string, r: number}} | {type: 'nextRound'}} a
     */
    async act(gameId, a) {
      const g = get(gameId), session = g.session;
      switch (a.type) {
        case 'call': expect(g, 'call'); return step(g, () => session.call(a.n));
        case 'bid': expect(g, 'bid'); return step(g, () => session.bid(a.value)); // range checked by the domain
        case 'pass': expect(g, 'bid'); return step(g, () => session.pass());
        case 'trump': expect(g, 'trump'); return step(g, () => session.chooseTrump(a.suit));
        case 'reveal': {
          const v = session.view();
          if (!v.canReveal) throw new RuleError('cannot_reveal', { why: 'only in 29, on your turn, when you cannot follow suit and trump is still hidden' });
          return step(g, () => session.reveal());
        }
        case 'play': {
          const s = expect(g, 'play'), i = s.hands[SEAT].findIndex((c) => c.s === a.card.s && c.r === a.card.r);
          if (i < 0) throw new RuleError('not_in_hand', { card: a.card });
          if (!isLegal(s, SEAT, a.card)) throw new RuleError('illegal', illegalReason(s, SEAT));
          return step(g, () => session.play(i));
        }
        case 'nextRound': {
          const v = session.view();
          if (v.state.phase !== 'summary' || v.done) throw new RuleError('no_next_round', { phase: v.state.phase, levelDone: v.done });
          return step(g, () => session.nextRound());
        }
        default: throw new RuleError('unknown_action', { type: a.type });
      }
    },

    /** Compare your legal cards by simulation (only your own knowledge is used: your hand, the
     *  public plays, and voids deduced from this round's earlier tricks). */
    evaluate(gameId, { samples = 200, seed = 1 } = {}) {
      const g = get(gameId), s = g.session.view().state;
      const voids = inferVoids(roundTricks(g.moveLog.entries, s.round), { mode: s.mode, trump: knownTrump(s, SEAT) });
      return evaluateMoves(s, SEAT, { rand: mulberry32(seed), bot, samples, voids });
    },

    /** Every public action so far (yours and the bots'). Hidden information is removed:
     *  the shuffled deck, and a bot's secret trump choice in 29. */
    log(gameId) {
      return get(gameId).moveLog.entries.map(({ round, action }) => {
        const { deck, ...a } = action;
        if (a.type === 'CHOOSE_TRUMP' && a.seat !== SEAT) a.suit = 'hidden';
        return { round, ...a };
      });
    },

    list() {
      return [...games.values()].map((g) => ({ gameId: g.gameId, mode: g.mode, phase: g.session.view().state.phase, ...(allowSeeds ? { seed: g.seed } : {}) }));
    },

    /** True in analysis mode (seeds accepted and returned). */
    allowSeeds,
  };
}

/** Completed tricks of one round from the move log, with who asked to reveal trump before playing. */
function roundTricks(entries, round) {
  const tricks = [], askedReveal = new Set();
  let cur = [];
  for (const { round: r, action: a } of entries) {
    if (r !== round) continue;
    if (a.type === 'START_DEAL' || a.type === 'NEXT_ROUND') { cur = []; tricks.length = 0; askedReveal.clear(); }
    if (a.type === 'REVEAL') askedReveal.add(a.seat);
    if (a.type === 'PLAY') {
      cur.push({ p: a.seat, c: a.card, revealed: askedReveal.delete(a.seat) });
      if (cur.length === 4) { tricks.push(cur); cur = []; }
    }
  }
  return tricks;
}
