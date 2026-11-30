// Game session: saving, resuming, old-save migration, progress safety, illegal plays.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGameSession } from '../src/application/gameSession.js';
import { createProgress } from '../src/application/progress.js';
import { createSaves, migrateV1 } from '../src/application/saves.js';
import { heuristicBot } from '../src/domain/bots/heuristic.js';
import { mulberry32 } from '../src/domain/random.js';
import { createMemoryStore } from '../src/adapters/localStore.js';
import { instantScheduler, createMemoryMoveLog } from '../src/adapters/system.js';
import { narrator } from '../src/ui/narrator.js';
import { yourMove } from './helpers/policy.js';
import { loadLegacy } from './helpers/legacy.js';

function setup(storage = createMemoryStore()) {
  const progress = createProgress({ storage, levelCount: 10 });
  const saves = createSaves({ storage, now: () => 123, levelCount: 10 });
  const effects = [];
  const presenter = { render() {}, events() {}, effect: (n, d) => { effects.push([n, d]); return 0; } };
  const make = (mode, id, seed, restore) => createGameSession({
    level: { id, mode }, rand: mulberry32(seed), scheduler: instantScheduler, presenter, narrator, saves, progress,
    moveLog: createMemoryMoveLog(), now: () => 0, bots: [null, heuristicBot, heuristicBot, heuristicBot], restore,
  });
  return { storage, progress, saves, effects, make };
}

async function step(session) {
  const v = session.view(), m = yourMove(v.state, { canReveal: v.canReveal, legal: () => v.legal });
  if (!m) return false;
  if (m.type === 'next') await session.nextRound();
  else if (m.type === 'call') await session.call(m.n);
  else if (m.type === 'bid') await session.bid(m.value);
  else if (m.type === 'pass') await session.pass();
  else if (m.type === 'trump') await session.chooseTrump(m.suit);
  else if (m.type === 'reveal') session.reveal();
  else await session.play(m.index);
  return true;
}

test('progress under the v1 key survives: stars, unlocks, stats, audio, theme', () => {
  const v1 = { unlocked: 9, stars: { 1: 3, 2: 2, 8: 3 }, stats: { cb: { played: 4, won: 2 } }, audio: { music: false, sfx: true }, theme: 'dark', skill: 'new' };
  const { progress } = setup(createMemoryStore({ 'cardschool.v1': v1 }));
  assert.deepEqual(progress.data, v1);
  assert.equal(progress.totalStars(), 8);
});

test('a v1.0 saved game is migrated and resumes exactly where it was', async () => {
  // make a real v1.0 save: play a Call Bridge game in the old code until it waits for you
  const { L, flush, window } = loadLegacy(5);
  L.cur = L.LEVELS[7]; L.screen = 'table'; L.G = L.baseG('cb'); L.beginDeal(); flush();
  L.humanBidCB(3); flush();
  window.document.getElementById('app').innerHTML = '';
  L.G.trick.length; // waiting for you to play
  const raw = JSON.parse(window.localStorage.getItem('cardschool.game.v1'));
  assert.ok(raw && raw.g, 'legacy wrote a save');

  const storage = createMemoryStore({ 'cardschool.game.v1': raw });
  const { saves, make } = setup(storage);
  const sv = saves.load();
  assert.ok(sv, 'migrated');
  assert.equal(storage.get('cardschool.game.v1'), null, 'old key removed');
  assert.equal(storage.get('cardschool.game.v2').lvl, 8);
  assert.deepEqual(sv.state.hands, raw.g.hands);
  assert.deepEqual(sv.state.bids, raw.g.bids);
  assert.equal(sv.notes.msg, raw.g.msg);
  const s = make('cb', 8, 1, sv);
  await s.resume();
  assert.equal(s.view().humanKind, 'play');
});

test('broken or foreign saves are dropped without crashing', () => {
  for (const bad of [{ lvl: 99, state: {} }, 'nonsense', { v: 2, lvl: 8, state: { hands: [], trick: [], phase: 'play' } }]) {
    const { saves, storage } = setup(createMemoryStore({ 'cardschool.game.v2': bad }));
    assert.equal(saves.load(), null);
    assert.equal(storage.get('cardschool.game.v2'), null);
  }
  assert.equal(migrateV1(null), null);
});

test('the game saves whenever it waits for you, and clears the save when the level ends', async () => {
  const { make, storage, progress } = setup();
  const s = make('cb', 8, 11);
  await s.start();
  assert.equal(s.view().humanKind, 'call');
  assert.equal(storage.get('cardschool.game.v2').state.phase, 'bid');
  while (await step(s));
  assert.equal(s.view().done, true);
  assert.equal(storage.get('cardschool.game.v2'), null, 'finished game leaves no save');
  assert.ok(progress.data.stars[8] >= 1);
  assert.equal(progress.data.stats.cb.played, 1);
});

test('an illegal card is refused with the follow-suit reason and nothing changes', async () => {
  const { make, effects } = setup();
  for (let seed = 1; seed < 200; seed++) {
    const s = make('cb', 8, seed);
    await s.start();
    await s.call(3);
    const v = s.view(), g = v.state;
    if (!g.trick.length) continue;
    const i = g.hands[0].findIndex((c) => !v.legal.some((x) => x.s === c.s && x.r === c.r));
    if (i < 0) continue;
    const before = JSON.stringify(g);
    assert.equal(await s.play(i), false);
    assert.equal(JSON.stringify(s.view().state), before);
    assert.match(s.view().notes.msg, /^You (must follow suit|have no)/);
    assert.deepEqual(effects.at(-1), ['illegal', { index: i }]);
    return;
  }
  assert.fail('no illegal situation found');
});

test('leaving the table stops the bots (dispose)', async () => {
  const { make } = setup();
  const s = make('practice', 6, 2);
  const p = s.start();
  s.dispose();
  await p;
  assert.equal(await s.play(0), false);
});

test('works in browsers without structuredClone (e.g. Safari before 15.4)', async () => {
  const saved = globalThis.structuredClone;
  delete globalThis.structuredClone;
  try {
    const { make } = setup();
    const s = make('29', 10, 4);
    await s.start();
    let n = 0;
    while (n++ < 300 && (await step(s)));
    assert.equal(s.view().done, true);
  } finally {
    globalThis.structuredClone = saved;
  }
});
