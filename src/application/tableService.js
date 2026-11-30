// Use case for AI agents (used by the MCP adapter): run several table games at once, with you
// (the agent) in seat 0 and bots in seats 1-3. It reuses GameSession unchanged by plugging in
// "headless" ports: no waiting, no screen, no saving, no stars. Every action returns the
// structured events that happened (your move and the bots' replies) and your visible table.
import { createGameSession } from './gameSession.js';
import { pending, isLegal, illegalReason, RuleError } from '../domain/games/game.js';
import { visibleState } from '../domain/games/visible.js';
import { evaluateMoves } from '../domain/analysis/evaluate.js';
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
 * @param {() => number} deps.newSeed  source of seeds when the caller gives none
 * @param {import('./ports.js').ClockPort} deps.now
 * @param {number} [deps.maxGames]  oldest games are dropped beyond this
 */
export function createTableService({ bot, newSeed, now, maxGames = 20 }) {
  const games = new Map();
  let counter = 0;

  function get(gameId) {
    const g = games.get(gameId);
    if (!g) throw new RuleError('unknown_game', { gameId, known: [...games.keys()] });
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
      const s0 = Number.isInteger(seed) ? seed : newSeed();
      const gameId = 'g' + ++counter;
      const moveLog = { entries: [], record(e) { this.entries.push(e); } };
      const g = { gameId, mode, seed: s0, moveLog, buffer: null };
      const presenter = { render() {}, effect: () => 0, events: (evts) => { if (g.buffer) g.buffer.push(...evts); } };
      g.session = createGameSession({
        level: { id: LEVEL_FOR_MODE[mode], mode }, rand: mulberry32(s0), scheduler: instant, presenter,
        narrator: silentNarrator, saves: noSaves, progress: noProgress, moveLog, now, bots: [null, bot, bot, bot],
      });
      games.set(gameId, g);
      while (games.size > maxGames) games.delete(games.keys().next().value);
      return { gameId, seed: s0, ...(await step(g, () => g.session.start())) };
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
        case 'bid': {
          const s = expect(g, 'bid'), min = Math.max(16, s.auction.high + 1);
          if (!(a.value >= min && a.value <= 28)) throw new RuleError('bad_bid', { min, max: 28 });
          return step(g, () => session.bid(a.value));
        }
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

    /** Compare your legal cards by simulation (only your own knowledge is used). */
    evaluate(gameId, { samples = 200, seed = 1 } = {}) {
      const s = get(gameId).session.view().state;
      return evaluateMoves(s, SEAT, { rand: mulberry32(seed), bot, samples });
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

    list() { return [...games.values()].map((g) => ({ gameId: g.gameId, mode: g.mode, seed: g.seed, phase: g.session.view().state.phase })); },
  };
}
