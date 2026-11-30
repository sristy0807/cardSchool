// The saved table game (resume where you left off). v2 format; v1.0 saves are migrated.
import { newGame } from '../domain/games/game.js';

const KEY = 'cardschool.game.v2';
const LEGACY_KEY = 'cardschool.game.v1';
const PHASES = ['bid', 'trump', 'play', 'summary'];

/**
 * @param {{storage: import('./ports.js').StoragePort, now: import('./ports.js').ClockPort, levelCount: number}} deps
 */
export function createSaves({ storage, now, levelCount }) {
  const valid = (v) =>
    v && v.state && Number.isInteger(v.lvl) && v.lvl >= 1 && v.lvl <= levelCount &&
    Array.isArray(v.state.hands) && v.state.hands.length === 4 && Array.isArray(v.state.trick) &&
    PHASES.includes(v.state.phase);

  return {
    save({ lvl, state, notes }) { storage.set(KEY, { v: 2, lvl, at: now(), state, notes }); },
    clear() { storage.remove(KEY); storage.remove(LEGACY_KEY); },
    /** @returns {{lvl: number, at: number, state: object, notes: {msg: string, explain: string}} | null} */
    load() {
      const v = storage.get(KEY);
      if (valid(v)) return v;
      const old = storage.get(LEGACY_KEY);
      if (old) {
        storage.remove(LEGACY_KEY);
        const m = migrateV1(old);
        if (valid(m)) { storage.set(KEY, m); return m; }
      }
      if (v) storage.remove(KEY);
      return null;
    },
  };
}

/** v1.0 saved the whole table object; keep the game fields, drop the screen flags. */
export function migrateV1(old) {
  if (!old || !old.g) return null;
  const g = old.g, base = newGame(g.mode, { dealer: g.dealer ?? 0 });
  const state = {};
  for (const k of Object.keys(base)) state[k] = k in g ? g[k] : base[k];
  state.won = null;
  return { v: 2, lvl: old.lvl, at: old.at, state, notes: { msg: g.msg || '', explain: g.explain || '' } };
}
