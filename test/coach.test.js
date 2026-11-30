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
import { reviewDecision, dealReview } from '../src/application/coach.js';
import { createGameSession } from '../src/application/gameSession.js';
import { createProgress } from '../src/application/progress.js';
import { createSaves } from '../src/application/saves.js';
import { createMemoryStore } from '../src/adapters/localStore.js';
import { instantScheduler } from '../src/adapters/system.js';
import { createMcpCoachClient, coachUrlFrom, checkReview } from '../src/adapters/mcpCoachClient.js';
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
    { round: 2, action: { type: 'RESOLVE_TRICK' } },
    { round: 2, action: { type: 'CLEAR_TRICK' } },
    { round: 2, action: play(0, 'D', 8) }, // next trick, not complete
  ];
  const t = roundTricks(log, 2);
  assert.equal(t.length, 1, 'only the completed trick of round 2');
  assert.deepEqual(t[0].map((x) => x.p), [1, 2, 3, 0]);
  assert.deepEqual(t[0].map((x) => x.revealed), [false, true, false, false]);
  assert.deepEqual(roundTricks(log.slice(3), 2), [], 'without the deal start (resumed game) no tricks are guessed');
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

// ---------- application: reviews ----------

const opts = { bot: heuristicBot, rand: mulberry32(1), samples: 30 };
const H = (...cs) => cs.map(([r, su]) => ({ r, s: su }));

test('call reviews: sensible, close, too high, too low', () => {
  const pos = { mode: 'cb', phase: 'bid', seat: 0, hand: deck52().filter((c) => c.s === 'S') };
  const est = reviewDecision(pos, { kind: 'call', tricks: 8 }, opts).better;
  assert.equal(reviewDecision(pos, { kind: 'call', tricks: est }, opts).verdict, 'good');
  assert.equal(reviewDecision(pos, { kind: 'call', tricks: est - 1 }, opts).verdict, 'ok');
  const low = reviewDecision(pos, { kind: 'call', tricks: Math.max(1, est - 3) }, opts);
  assert.equal(low.verdict, 'mistake');
  assert.match(low.text, /Too low/);
  const weak = { ...pos, hand: H([2, 'H'], [3, 'H'], [4, 'D'], [5, 'D'], [6, 'C'], [7, 'C'], [2, 'S'], [3, 'C'], [4, 'H'], [5, 'C'], [6, 'D'], [7, 'H'], [8, 'D']) };
  const high = reviewDecision(weak, { kind: 'call', tricks: 6 }, opts);
  assert.equal(high.verdict, 'mistake');
  assert.match(high.text, /Too high/);
});

test('29 bid and trump reviews', () => {
  const weak = { mode: '29', phase: 'bid', seat: 0, hand: H([7, 'H'], [8, 'C'], [7, 'D'], [8, 'S']), auction: { high: 15 } };
  assert.equal(reviewDecision(weak, { kind: 'bid', bid: 'pass' }, opts).verdict, 'good');
  assert.equal(reviewDecision(weak, { kind: 'bid', bid: 16 }, opts).verdict, 'mistake');
  const strong = { ...weak, hand: H([11, 'H'], [9, 'H'], [14, 'H'], [10, 'H']), auction: { high: 16 } };
  assert.equal(reviewDecision(strong, { kind: 'bid', bid: 17 }, opts).verdict, 'good');
  const pass = reviewDecision(strong, { kind: 'bid', bid: 'pass' }, opts);
  assert.equal(pass.verdict, 'mistake');
  assert.match(pass.text, /could have bid 17/);
  const partnerHolds = reviewDecision({ ...strong, auction: { high: 16, holder: 2 } }, { kind: 'bid', bid: 'pass' }, opts);
  assert.equal(partnerHolds.verdict, 'good', 'passing while your partner holds the bid is fine');
  assert.match(partnerHolds.text, /partner already holds the bid at 16/);
  assert.equal(reviewDecision({ ...strong, auction: { high: 16, holder: 1 } }, { kind: 'bid', bid: 'pass' }, opts).verdict, 'mistake', 'an opponent holds it');
  const t = { mode: '29', phase: 'trump', seat: 0, hand: H([11, 'D'], [9, 'D'], [7, 'C'], [8, 'S']) };
  assert.equal(reviewDecision(t, { kind: 'trump', suit: 'D' }, opts).verdict, 'good');
  const wrong = reviewDecision(t, { kind: 'trump', suit: 'C' }, opts);
  assert.equal(wrong.verdict, 'mistake');
  assert.equal(wrong.better, 'D');
});

test('card reviews: the best card is "good", a clearly worse one is a mistake with a reason', () => {
  // you play last; West led K♥, North 2♥, East 3♥; you hold A♥ (wins) and 4♥ (loses)
  const pos = { mode: 'cb', phase: 'play', seat: 0, hand: H([14, 'H'], [4, 'H']), handSizes: [2, 1, 1, 1],
    trick: [{ p: 1, c: { s: 'H', r: 13 } }, { p: 2, c: { s: 'H', r: 2 } }, { p: 3, c: { s: 'H', r: 3 } }],
    played: deck52().filter((c) => !['H14', 'H4', 'H13', 'H2', 'H3', 'C2', 'C3', 'C5'].includes(c.s + c.r)), tricks: [], tricksWon: [0, 0, 0, 0] };
  const good = reviewDecision(pos, { kind: 'play', card: { s: 'H', r: 14 } }, opts);
  assert.equal(good.verdict, 'good');
  const bad = reviewDecision(pos, { kind: 'play', card: { s: 'H', r: 4 } }, opts);
  assert.equal(bad.verdict, 'mistake');
  assert.deepEqual(bad.better, { s: 'H', r: 14 });
  assert.match(bad.text, /wins this trick/);
  assert.throws(() => reviewDecision(pos, { kind: 'play', card: { s: 'S', r: 2 } }, opts), /bad_decision/);
  assert.throws(() => reviewDecision(pos, { kind: 'call', tricks: 3 }, opts), /bad_decision/);
});

test('deal review: call result, tally, worst mistakes', () => {
  const s = { mode: 'cb', bids: [4, 2, 3, 3], tricksWon: [3, 3, 4, 3] };
  const r = (verdict, loss, text) => ({ decision: { kind: 'play' }, review: { verdict, loss, text } });
  const d = dealReview([r('good', 0, 'a'), r('mistake', 0.9, 'big'), r('mistake', 1.4, 'bigger'), r('ok', 0.3, 'c')], s);
  assert.deepEqual(d.counts, { good: 1, ok: 1, mistake: 2 });
  assert.equal(d.lines[0], 'You called 4 and won 3: missed by 1.');
  assert.deepEqual(d.lines.slice(1), ['bigger', 'big']);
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

const reviewer = (log = []) => ({ available: true, review: async (pos, d) => { log.push({ pos, d }); await tick(); return reviewDecision(pos, d, { bot: heuristicBot, rand: mulberry32(1), samples: 10 }); } });

test('coach mode: no advice before you act; your decision is reviewed afterwards from the position before it', async () => {
  const log = [];
  const { s } = session(reviewer(log));
  await s.start();
  assert.equal(s.view().coach.last, null, 'nothing before your first decision');
  const handBefore = s.view().state.hands[0].length;
  await s.call(3);
  assert.equal(log[0].d.kind, 'call');
  assert.equal(log[0].pos.phase, 'bid', 'reviewed from the position before the call');
  assert.equal(log[0].pos.hand.length, handBefore);
  await tick(); await tick();
  assert.equal(s.view().coach.last.status, 'ready');
  assert.ok(['good', 'ok', 'mistake'].includes(s.view().coach.last.review.verdict));
  const v = s.view();
  if (v.myTurn) {
    const i = v.state.hands[0].findIndex((c) => v.legal.some((x) => x.s === c.s && x.r === c.r));
    await s.play(i);
    assert.equal(log.at(-1).d.kind, 'play');
    assert.equal(log.at(-1).pos.hand.length, v.state.hands[0].length, 'card still in hand in the reviewed position');
  }
  for (const { pos } of log) assert.equal(JSON.stringify(pos).includes('"hands"'), false);
});

test('coach mode: a whole deal ends with the coach\'s review in the summary', async () => {
  const { s } = session(reviewer(), 21);
  await s.start();
  for (let n = 0; n < 40 && s.view().state.phase !== 'summary'; n++) {
    const v = s.view();
    if (v.humanKind === 'call') await s.call(2);
    else if (v.myTurn) await s.play(v.state.hands[0].findIndex((c) => v.legal.some((x) => x.s === c.s && x.r === c.r)));
    await tick();
  }
  for (let k = 0; k < 20 && s.view().coach.pending; k++) await tick();
  const sum = s.view().coach.summary;
  assert.ok(sum, 'summary present');
  assert.match(sum.lines[0], /^You called 2 and won \d+/);
  assert.equal(sum.counts.good + sum.counts.ok + sum.counts.mistake, 14, '1 call + 13 cards reviewed');
});

test('coach offline: status says so, the game goes on, retry works', async () => {
  let up = false;
  const coach = { available: true, review: async (pos, d) => { if (!up) throw new Error('fetch failed'); return reviewDecision(pos, d, { bot: heuristicBot, rand: mulberry32(1), samples: 10 }); } };
  const { s } = session(coach);
  await s.start();
  await s.call(3); await tick();
  assert.equal(s.view().coach.offline, true);
  up = true;
  s.retryCoach(); await tick(); await tick();
  assert.equal(s.view().coach.offline, false);
  assert.equal(s.view().coach.last.status === 'ready' || s.view().coach.last.status === 'loading', true);
});

test('coach: one failed review does not hide later ones; it is sent again once the coach answers; busy is shown as busy', async () => {
  let calls = 0;
  const coach = { available: true, review: async (pos, d) => {
    calls++;
    if (calls === 1) { const e = new Error('the coach is busy'); e.busy = true; throw e; }
    return reviewDecision(pos, d, { bot: heuristicBot, rand: mulberry32(1), samples: 10 });
  } };
  const { s } = session(coach, 21);
  await s.start();
  await s.call(2); await tick();
  assert.equal(s.view().coach.offline, true);
  assert.equal(s.view().coach.busy, true, 'a 503 is shown as busy, not as "start the coach"');
  for (let n = 0; n < 10 && !s.view().myTurn; n++) await tick();
  const v = s.view();
  await s.play(v.state.hands[0].findIndex((c) => v.legal.some((x) => x.s === c.s && x.r === c.r)));
  for (let k = 0; k < 10 && s.view().coach.pending; k++) await tick();
  const c = s.view().coach;
  assert.equal(c.offline, false, 'the banner follows the latest review');
  assert.equal(c.last.status, 'ready');
  assert.equal(c.failed, 0, 'the failed call review was sent again and arrived');
  assert.equal(calls, 3);
});

test('resumed mid-trick: no wrongly grouped tricks are sent (no false voids)', async () => {
  const storage = createMemoryStore();
  const saves = createSaves({ storage, now: () => 0, levelCount: 10 });
  const mk = (restore, coach) => createGameSession({
    level: { id: 8, mode: 'cb' }, rand: mulberry32(5), scheduler: instantScheduler, narrator,
    presenter: { render() {}, events() {}, effect: () => 0 }, saves, progress: createProgress({ storage, levelCount: 10 }),
    moveLog: { record() {} }, now: () => 0, bots: [null, heuristicBot, heuristicBot, heuristicBot], restore, coach,
  });
  let first = null;
  for (let seed = 1; seed < 40 && !first; seed++) {
    const a = mk(undefined, null);
    await a.start(); await a.call(2);
    for (let n = 0; n < 4; n++) {
      const v = a.view();
      if (v.state.trick.length > 0 && v.myTurn) { first = saves.load(); break; }
      if (v.myTurn) await a.play(v.state.hands[0].findIndex((c) => v.legal.some((x) => x.s === c.s && x.r === c.r)));
    }
  }
  assert.ok(first, 'found a save in the middle of a trick');
  const log = [];
  const b = mk(first, reviewer(log));
  await b.resume();
  for (let n = 0; n < 6; n++) {
    const v = b.view();
    if (!v.myTurn) break;
    await b.play(v.state.hands[0].findIndex((c) => v.legal.some((x) => x.s === c.s && x.r === c.r)));
  }
  assert.ok(log.length >= 2);
  for (const { pos } of log) assert.deepEqual(pos.tricks, [], 'round started before the resume: tricks unknown, none sent');
  for (const { pos } of log) assert.doesNotThrow(() => stateFromPosition(pos));
});

// ---------- MCP over HTTP ----------

test('browser client ↔ coach server over HTTP: review of a real decision', async () => {
  const http = await startCoachServer({ port: 0 });
  try {
    const client = createMcpCoachClient({ url: `http://127.0.0.1:${http.address().port}/mcp` });
    const { s, log } = playUntilYourTurn('29', 4, 2);
    const pos = publicPosition(s, 0, roundTricks(log, s.round));
    const decision = s.phase === 'bid' ? { kind: 'bid', bid: 'pass' } : s.phase === 'trump' ? { kind: 'trump', suit: 'H' } : { kind: 'play', card: s.hands[0][0] };
    let review;
    try { review = await client.review(pos, decision); } catch (e) { if (decision.kind !== 'play') throw e; }
    if (review) { assert.ok(['good', 'ok', 'mistake'].includes(review.verdict)); assert.ok(review.text.length > 5); }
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
    return sse({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: '{"kind":"call","verdict":"good","text":"Sensible call."}' }] } });
  };
  const c = createMcpCoachClient({ url: 'http://x/mcp', fetch: fakeFetch });
  await assert.rejects(c.review({}, {}), /fetch failed/);
  assert.deepEqual(await c.review({}, {}), { kind: 'call', verdict: 'good', text: 'Sensible call.', loss: undefined });
});

test('client: the coach address must be on this computer; replies must look like reviews', () => {
  assert.equal(coachUrlFrom('?coach=http://127.0.0.1:4000/mcp'), 'http://127.0.0.1:4000/mcp');
  assert.equal(coachUrlFrom('?coach=http://localhost:5000/mcp'), 'http://localhost:5000/mcp');
  for (const bad of ['?coach=https://evil.example/mcp', '?coach=http://127.0.0.1.evil.example/mcp', '?coach=http://user:pw@127.0.0.1/mcp', '?coach=javascript:alert(1)', '?coach=//evil.example']) {
    assert.equal(coachUrlFrom(bad), 'http://127.0.0.1:3333/mcp', bad);
  }
  assert.equal(coachUrlFrom(''), 'http://127.0.0.1:3333/mcp');
  assert.throws(() => checkReview({ kind: 'play', verdict: 'great', text: 'x' }));
  assert.throws(() => checkReview({ kind: 'play', verdict: 'good', text: 'x'.repeat(401) }));
  assert.throws(() => checkReview({ kind: 'play', verdict: 'good', text: 42 }));
  assert.deepEqual(checkReview({ kind: 'play', verdict: 'ok', text: '<b>x</b>', extra: 'dropped' }), { kind: 'play', verdict: 'ok', text: '<b>x</b>', loss: undefined });
});

test('coach server over HTTP offers only review_move, caps samples, limits load, answers 413', async () => {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
  const { StreamableHTTPClientTransport } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js');
  const http = await startCoachServer({ port: 0 });
  const url = `http://127.0.0.1:${http.address().port}/mcp`;
  try {
    const client = new Client({ name: 't', version: '0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(url)));
    const tools = (await client.listTools()).tools;
    assert.deepEqual(tools.map((t) => t.name), ['review_move']);
    assert.equal(tools[0].inputSchema.properties.samples.maximum, 200);
    await client.close();
    const big = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ x: 'y'.repeat(300 * 1024) }) });
    assert.equal(big.status, 413);
    // many slow requests at once: the extras are refused (503), the server stays up
    const slow = (i) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: i, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'x', version: '0' } } }) }).then((r) => r.status);
    const statuses = await Promise.all(Array.from({ length: 12 }, (_, i) => slow(i)));
    assert.ok(statuses.every((st) => st === 200 || st === 503), statuses.join(','));
    assert.equal((await fetch(url, { method: 'OPTIONS', headers: { origin: 'null' } })).status, 204, 'still answering');
  } finally { http.close(); }
});

test('coach server: reviews run in a worker, so extra requests are refused (503) and the server stays responsive', async () => {
  const http = await startCoachServer({ port: 0 });
  const url = `http://127.0.0.1:${http.address().port}/mcp`;
  try {
    const { s, log } = playUntilYourTurn('cb', 7, 1); // a card play: 13 cards × 200 samples, about 1-2 s
    const position = publicPosition(s, 0, roundTricks(log, s.round));
    const hdr = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
    const call = (i) => fetch(url, { method: 'POST', headers: hdr, body: JSON.stringify({ jsonrpc: '2.0', id: i, method: 'tools/call',
      params: { name: 'review_move', arguments: { position, decision: { kind: 'play', card: s.hands[0][0] }, samples: 200 } } }) }).then((r) => r.status);
    const all = Array.from({ length: 8 }, (_, i) => call(i));
    await new Promise((r) => setTimeout(r, 100));
    const t0 = Date.now();
    assert.equal((await fetch(url, { method: 'OPTIONS', headers: { origin: 'null' } })).status, 204);
    assert.ok(Date.now() - t0 < 500, `server answered while reviewing (${Date.now() - t0} ms)`);
    const statuses = await Promise.all(all);
    assert.equal(statuses.filter((x) => x === 200).length, 4, statuses.join(','));
    assert.equal(statuses.filter((x) => x === 503).length, 4, statuses.join(','));
  } finally { http.close(); }
});
