// Coach mode: public positions (domain), advice (application), the game session in coach mode,
// and the MCP coach over HTTP (server + the browser's client adapter).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { newGame, reduce, pending } from '../src/domain/games/game.js';
import { deck52, deck32 } from '../src/domain/cards.js';
import { shuffle, mulberry32 } from '../src/domain/random.js';
import { heuristicBot } from '../src/domain/bots/heuristic.js';
import { evaluateMoves, inferVoids } from '../src/domain/analysis/evaluate.js';
import { publicPosition, stateFromPosition, roundTricks } from '../src/domain/analysis/position.js';
import { adviseFromPosition } from '../src/application/coach.js';
import { createGameSession } from '../src/application/gameSession.js';
import { createProgress } from '../src/application/progress.js';
import { createSaves } from '../src/application/saves.js';
import { createMemoryStore } from '../src/adapters/localStore.js';
import { instantScheduler } from '../src/adapters/system.js';
import { createMcpCoachClient } from '../src/adapters/mcpCoachClient.js';
import { narrator } from '../src/ui/narrator.js';
import { startCoachServer } from '../mcp/http.js';

/** Play with bots (logging actions) until seat 0 must act `skip` times. */
function playUntilYourTurn(mode, seed, skip = 0) {
  const r = mulberry32(seed), log = [];
  const apply = (s, a) => { const n = reduce(s, a).state; log.push({ round: n.round, action: a }); return n; };
  let s = apply(newGame(mode, { dealer: 3 }), { type: 'START_DEAL', deck: shuffle(r, mode === '29' ? deck32() : deck52()) });
  let seen = 0;
  for (let i = 0; i < 800; i++) {
    const p = pending(s);
    if (p.seat === 0 && seen++ >= skip) return { s, log };
    if (p.kind === 'resolve') s = apply(s, { type: 'RESOLVE_TRICK' });
    else if (p.kind === 'clear') s = apply(s, { type: 'CLEAR_TRICK' });
    else if (p.kind === 'endDeal' || p.kind === 'summary') throw new Error('deal over');
    else s = apply(s, heuristicBot.decide(s, p.seat, p.kind, r));
  }
  throw new Error('no turn');
}

// ---------- domain: public positions ----------

test('a public position holds no hidden information', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const { s, log } = playUntilYourTurn('29', seed, 3);
    const pos = publicPosition(s, 0, roundTricks(log, s.round));
    const text = JSON.stringify(pos);
    for (const p of [1, 2, 3]) for (const c of s.hands[p]) assert.ok(!pos.hand.some((x) => x.s === c.s && x.r === c.r));
    assert.equal(text.includes('"hands"'), false);
    if (!s.trumpRevealed && s.bidder !== 0) assert.equal(pos.trump, null);
    // played cards = exactly the public ones
    const all = [...s.hands.flat(), ...s.trick.map((t) => t.c), ...pos.played];
    assert.equal(new Set(all.map((c) => c.s + c.r)).size, 32);
  }
});

test('simulating from a public position gives the same evaluation as from the real table', () => {
  for (const mode of ['cb', '29']) {
    for (let seed = 1; seed <= 8; seed++) {
      const { s, log } = playUntilYourTurn(mode, seed, 4);
      if (s.phase !== 'play') continue;
      const tricks = roundTricks(log, s.round), pos = publicPosition(s, 0, tricks);
      const voids = inferVoids(tricks, { mode, trump: pos.trump });
      const a = evaluateMoves(s, 0, { rand: mulberry32(5), bot: heuristicBot, samples: 12, voids });
      const b = evaluateMoves(stateFromPosition(pos), 0, { rand: mulberry32(5), bot: heuristicBot, samples: 12, voids });
      assert.deepEqual(b, a, `${mode} seed ${seed}`);
    }
  }
});

test('roundTricks: this round only, completed tricks, with who asked to reveal trump', () => {
  const play = (seat, s, r) => ({ type: 'PLAY', seat, card: { s, r } });
  const log = [
    { round: 1, action: play(1, 'H', 7) },
    { round: 2, action: { type: 'NEXT_ROUND' } },
    { round: 2, action: play(1, 'C', 7) },
    { round: 2, action: { type: 'REVEAL', seat: 2 } },
    { round: 2, action: play(2, 'S', 11) },
    { round: 2, action: play(3, 'C', 9) },
    { round: 2, action: play(0, 'C', 10) },
    { round: 2, action: play(0, 'D', 8) }, // next trick, not complete
  ].map((e) => e);
  const t = roundTricks(log, 2);
  assert.equal(t.length, 1, 'only the completed trick of round 2');
  assert.deepEqual(t[0].map((x) => x.p), [1, 2, 3, 0]);
  assert.deepEqual(t[0].map((x) => x.revealed), [false, true, false, false]);
});

test('positions are validated: duplicates, sizes, turn, deck', () => {
  const { s } = playUntilYourTurn('cb', 3, 1);
  const pos = publicPosition(s, 0, []);
  const why = (p) => { try { stateFromPosition(p); return null; } catch (e) { assert.equal(e.code, 'bad_position'); return e.detail.why; } };
  assert.equal(why(pos), null);
  assert.match(why({ ...pos, hand: [...pos.hand, pos.hand[0]], handSizes: pos.handSizes.map((n, i) => (i ? n : n + 1)) }), /twice/);
  assert.match(why({ ...pos, handSizes: [pos.hand.length, 1, 1, 1] }), /add up/);
  assert.match(why({ ...pos, phase: 'bid' }), /only play/);
  const other = pos.played[0] || s.hands[1][0];
  const notYourTurn = { ...pos, trick: [{ p: 0, c: other }], played: pos.played.filter((c) => c !== other), handSizes: pos.handSizes };
  assert.match(why(notYourTurn), /not your turn/);
  assert.match(why({ ...pos, hand: [{ s: 'H', r: 2 }], handSizes: [1, 0, 0, 0], mode: '29' }), /not in this deck/);
});

// ---------- application: advice ----------

test('advice for every decision: call, bid or pass, trump, card', () => {
  const opts = { bot: heuristicBot, rand: mulberry32(1), samples: 20 };
  const call = adviseFromPosition({ mode: 'cb', phase: 'bid', seat: 0, hand: deck52().filter((c) => c.s === 'S') }, opts);
  assert.equal(call.kind, 'call');
  assert.ok(call.call >= 1 && call.call <= 8);
  const weak = adviseFromPosition({ mode: '29', phase: 'bid', seat: 0, hand: [{ s: 'H', r: 7 }, { s: 'C', r: 8 }, { s: 'D', r: 7 }, { s: 'S', r: 8 }], auction: { high: 15 } }, opts);
  assert.equal(weak.bid, 'pass');
  const strong = adviseFromPosition({ mode: '29', phase: 'bid', seat: 0, hand: [{ s: 'H', r: 11 }, { s: 'H', r: 9 }, { s: 'H', r: 14 }, { s: 'H', r: 10 }], auction: { high: 17 } }, opts);
  assert.equal(strong.bid, 18);
  assert.equal(adviseFromPosition({ mode: '29', phase: 'trump', seat: 0, hand: [{ s: 'D', r: 11 }, { s: 'D', r: 9 }, { s: 'C', r: 7 }, { s: 'S', r: 8 }] }, opts).suit, 'D');
  const { s, log } = playUntilYourTurn('cb', 6, 2);
  const play = adviseFromPosition(publicPosition(s, 0, roundTricks(log, s.round)), opts);
  assert.equal(play.kind, 'play');
  assert.ok(s.hands[0].some((c) => c.s === play.best.s && c.r === play.best.r));
  assert.match(play.text, /^Play /);
});

// ---------- session in coach mode ----------

function session(coach, seed = 11) {
  const storage = createMemoryStore();
  const renders = [];
  return {
    renders,
    s: createGameSession({
      level: { id: 8, mode: 'cb' }, rand: mulberry32(seed), scheduler: instantScheduler, narrator,
      presenter: { render: () => renders.push(1), events() {}, effect: () => 0 },
      saves: createSaves({ storage, now: () => 0, levelCount: 10 }), progress: createProgress({ storage, levelCount: 10 }),
      moveLog: { record() {} }, now: () => 0, bots: [null, heuristicBot, heuristicBot, heuristicBot], coach,
    }),
  };
}
const tick = () => new Promise((r) => setTimeout(r, 5));

test('without coach, the session is unchanged (no coach state)', async () => {
  const { s } = session(null);
  await s.start();
  assert.equal(s.view().coach, null);
});

test('coach mode: advice arrives on your turn, only public info is sent, stale advice is dropped', async () => {
  const asked = [];
  const coach = { available: true, ask: async (pos) => { asked.push(pos); await tick(); return adviseFromPosition(pos, { bot: heuristicBot, rand: mulberry32(1), samples: 10 }); } };
  const { s } = session(coach);
  await s.start();
  assert.equal(s.view().coach.status, 'loading');
  await tick(); await tick();
  assert.equal(s.view().coach.status, 'ready');
  assert.equal(s.view().coach.advice.kind, 'call');
  assert.equal('hands' in asked[0], false);
  // act before the next advice arrives: the old request must not overwrite the new turn
  await s.call(s.view().coach.advice.call);
  const pendingTurn = s.view().coach.status;
  assert.ok(['loading', 'idle'].includes(pendingTurn));
  await tick(); await tick(); await tick();
  const v = s.view();
  if (v.myTurn) { assert.equal(v.coach.status, 'ready'); assert.equal(v.coach.advice.kind, 'play'); }
  for (const pos of asked) assert.equal(JSON.stringify(pos).includes('"hands"'), false);
});

test('coach offline: status says so, the game goes on, retry works', async () => {
  let up = false;
  const coach = { available: true, ask: async (pos) => { if (!up) throw new Error('fetch failed'); return adviseFromPosition(pos, { bot: heuristicBot, rand: mulberry32(1), samples: 10 }); } };
  const { s } = session(coach);
  await s.start(); await tick();
  assert.equal(s.view().coach.status, 'offline');
  assert.equal(s.view().humanKind, 'call', 'you can still play');
  up = true;
  s.retryCoach(); await tick();
  assert.equal(s.view().coach.status, 'ready');
});

// ---------- MCP over HTTP ----------

test('browser client ↔ coach server over HTTP: advice for a real position', async () => {
  const http = await startCoachServer({ port: 0 });
  try {
    const client = createMcpCoachClient({ url: `http://127.0.0.1:${http.address().port}/mcp` });
    const { s, log } = playUntilYourTurn('29', 4, 2);
    const advice = await client.ask(publicPosition(s, 0, roundTricks(log, s.round)));
    assert.ok(['bid', 'trump', 'play'].includes(advice.kind));
    assert.ok(advice.text.length > 5);
  } finally { http.close(); }
});

test('coach server security: origins, preflight with private network access, host check, methods', async () => {
  const http = await startCoachServer({ port: 0 });
  const port = http.address().port, url = `http://127.0.0.1:${port}/mcp`;
  try {
    const pre = await fetch(url, { method: 'OPTIONS', headers: { origin: 'https://sristy0807.github.io', 'access-control-request-method': 'POST', 'access-control-request-private-network': 'true' } });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get('access-control-allow-origin'), 'https://sristy0807.github.io');
    assert.equal(pre.headers.get('access-control-allow-private-network'), 'true');
    for (const origin of ['null', 'http://localhost:8000', 'http://127.0.0.1:5500']) {
      assert.equal((await fetch(url, { method: 'OPTIONS', headers: { origin } })).status, 204, origin);
    }
    assert.equal((await fetch(url, { method: 'POST', headers: { origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{}' })).status, 403);
    assert.equal((await fetch(url, { method: 'GET' })).status, 405);
    assert.equal((await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'not json' })).status, 400);
    assert.equal((await fetch(`http://127.0.0.1:${port}/other`)).status, 404);
    const rebinding = await new Promise((ok) => {
      const r = request({ host: '127.0.0.1', port, path: '/mcp', method: 'POST', headers: { host: 'attacker.example', 'content-type': 'application/json', accept: 'application/json, text/event-stream' } }, (res) => { res.resume(); ok(res.statusCode); });
      r.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }));
    });
    assert.equal(rebinding, 403);
  } finally { http.close(); }
});

test('client: reads event-stream replies and recovers after the server comes back', async () => {
  let n = 0;
  const sse = (obj) => new Response(`event: message\ndata: ${JSON.stringify(obj)}\n\n`, { headers: { 'content-type': 'text/event-stream' } });
  const fakeFetch = async (url, { body }) => {
    n++;
    if (n === 1) throw new TypeError('fetch failed'); // server down
    const m = JSON.parse(body);
    if (m.method === 'initialize') return sse({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: '2025-06-18', capabilities: {}, serverInfo: { name: 'x', version: '1' } } });
    if (!m.id) return new Response(null, { status: 202 });
    return sse({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: '{"kind":"call","call":3,"text":"Call 3."}' }] } });
  };
  const c = createMcpCoachClient({ url: 'http://x/mcp', fetch: fakeFetch });
  await assert.rejects(c.ask({}), /fetch failed/);
  assert.deepEqual(await c.ask({}), { kind: 'call', call: 3, text: 'Call 3.' });
});
