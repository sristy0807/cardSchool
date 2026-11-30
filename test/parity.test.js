// Parity: the new code plays exactly like v1.0. Same seed → same deals, same calls and bids,
// same trump, every trick card for card, same messages, explanations and pauses, same scores
// and stars, in all three table modes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadLegacy } from './helpers/legacy.js';
import { yourMove } from './helpers/policy.js';
import { createGameSession } from '../src/application/gameSession.js';
import { createProgress } from '../src/application/progress.js';
import { createSaves } from '../src/application/saves.js';
import { heuristicBot } from '../src/domain/bots/heuristic.js';
import { mulberry32 } from '../src/domain/random.js';
import { createMemoryStore } from '../src/adapters/localStore.js';
import { createMemoryMoveLog } from '../src/adapters/system.js';
import { narrator } from '../src/ui/narrator.js';

const LEVEL = { practice: 6, cb: 8, '29': 10 };
const LEGACY_MODE = { practice: 'practice', cb: 'cb', '29': '29' };
const deal = (g) => ({ round: g.round, bids: g.bids, tricksWon: g.tricksWon, teamPts: g.teamPts, trump: g.trump, bidder: g.bidder, bidValue: g.bidValue ?? null, scores10: g.scores10, game: g.game });
const json = (x) => JSON.parse(JSON.stringify(x));

function playLegacy(mode, seed) {
  const { L, flush } = loadLegacy(seed);
  const tricks = [], deals = [], msgs = [];
  let last = '';
  const watch = () => {
    const g = L.G;
    if (g && g.trick.length === 4) { const k = JSON.stringify(g.trick); if (k !== last) { last = k; tricks.push(json(g.trick)); } }
  };
  L.cur = L.LEVELS[LEVEL[mode] - 1];
  L.screen = 'table';
  L.G = L.baseG(LEGACY_MODE[mode]);
  L.beginDeal();
  flush(watch);
  for (let guard = 0; guard < 500; guard++) {
    const g = L.G;
    msgs.push([g.msg, g.explain]);
    const m = yourMove(g, { canReveal: L.canReveal(), legal: () => L.legal(0) });
    if (!m) break;
    if (m.type === 'next') { deals.push(json(deal(g))); L.nextRound(); }
    else if (m.type === 'call') L.humanBidCB(m.n);
    else if (m.type === 'bid') L.humanBid29(m.value);
    else if (m.type === 'pass') L.humanBid29('pass');
    else if (m.type === 'trump') L.humanTrump(m.suit);
    else if (m.type === 'reveal') L.humanReveal();
    else if (m.type === 'play') L.humanPlay(m.index);
    flush(watch);
  }
  deals.push(json(deal(L.G)));
  return { tricks, deals, msgs, pauses: Array.from(L.pauses()).filter(Boolean), stars: json(L.progress().stars), stats: json(L.progress().stats || {}) };
}

async function playNew(mode, seed) {
  const storage = createMemoryStore();
  const progress = createProgress({ storage, levelCount: 10 });
  const saves = createSaves({ storage, now: () => 0, levelCount: 10 });
  const tricks = [], deals = [], msgs = [], pauses = [];
  const scheduler = { wait: (ms) => { if (ms) pauses.push(ms); return Promise.resolve(); } };
  const presenter = {
    render() {}, effect: () => 0,
    events(evts, s) { if (evts.some((e) => e.type === 'trickWon')) tricks.push(json(s.trick)); },
  };
  const bots = [null, heuristicBot, heuristicBot, heuristicBot];
  const session = createGameSession({
    level: { id: LEVEL[mode], mode }, rand: mulberry32(seed), scheduler, presenter, narrator,
    saves, progress, moveLog: createMemoryMoveLog(), now: () => 0, bots,
  });
  await session.start();
  for (let guard = 0; guard < 500; guard++) {
    const v = session.view(), g = v.state;
    msgs.push([v.notes.msg, v.notes.explain]);
    const m = yourMove(g, { canReveal: v.canReveal, legal: () => v.legal });
    if (!m) break;
    if (m.type === 'next') { deals.push(json(deal(g))); await session.nextRound(); }
    else if (m.type === 'call') await session.call(m.n);
    else if (m.type === 'bid') await session.bid(m.value);
    else if (m.type === 'pass') await session.pass();
    else if (m.type === 'trump') await session.chooseTrump(m.suit);
    else if (m.type === 'reveal') session.reveal();
    else if (m.type === 'play') await session.play(m.index);
  }
  deals.push(json(deal(session.view().state)));
  return { tricks, deals, msgs, pauses, stars: json(progress.data.stars), stats: json(progress.data.stats || {}) };
}

for (const mode of ['practice', 'cb', '29']) {
  test(`parity with v1.0: ${mode} (40 seeded games)`, async () => {
    for (let seed = 1; seed <= 40; seed++) {
      const a = playLegacy(mode, seed), b = await playNew(mode, seed);
      assert.ok(a.tricks.length >= 8, `seed ${seed}: legacy game did not run`);
      assert.deepEqual(b.tricks, a.tricks, `seed ${seed}: tricks differ`);
      assert.deepEqual(b.deals, a.deals, `seed ${seed}: deal results differ`);
      assert.deepEqual(b.msgs, a.msgs, `seed ${seed}: table messages or explanations differ`);
      assert.deepEqual(b.pauses, a.pauses, `seed ${seed}: pauses between steps differ`);
      assert.deepEqual(b.stars, a.stars, `seed ${seed}: stars differ`);
      assert.deepEqual(b.stats, a.stats, `seed ${seed}: stats differ`);
    }
  });
}
