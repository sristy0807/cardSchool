// MCP server tests: a real MCP client talks to the server (in memory, and once over stdio)
// and plays whole levels using only the tools.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { fileURLToPath } from 'node:url';
import { createCardSchoolServer } from '../src/adapters/mcp/cardSchoolServer.js';
import { createTableService } from '../src/application/tableService.js';
import { heuristicBot } from '../src/domain/bots/heuristic.js';
import { GENERATORS } from '../src/application/quiz.js';
import { mulberry32 } from '../src/domain/random.js';
import { LEVELS } from '../src/content/levels.js';

/** analysis: true = seeded, repeatable deals (testing mode); false = normal play (no seeds). */
async function connect({ analysis = true } = {}) {
  const service = createTableService({ bot: heuristicBot, random: mulberry32(2026), now: () => 0, allowSeeds: analysis });
  const server = createCardSchoolServer({ service, levels: LEVELS });
  const client = new Client({ name: 'test', version: '0' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args });
    return { error: r.isError ? JSON.parse(r.content[0].text) : null, data: r.isError ? null : JSON.parse(r.content[0].text) };
  };
  return { client, call, service };
}

/** Play a whole level through the tools with a simple policy; returns the final table. */
async function playLevel(call, mode, seed) {
  const { data: start } = await call('new_deal', { mode, seed });
  const id = start.gameId;
  const seen = [];
  for (let n = 0; n < 500; n++) {
    const { data: t } = await call('get_state', { gameId: id });
    seen.push(t);
    const w = t.waitingFor;
    if (w.kind === 'summary') { if (t.round < t.maxRounds) { await call('next_round', { gameId: id }); continue; } return { id, final: t, seen }; }
    if (w.kind === 'call') { const { data } = await call('suggest_bid', { hand: t.hand.map(({ s, r }) => ({ s, r })), mode: 'cb' }); await call('make_call', { gameId: id, tricks: data.call }); continue; }
    if (w.kind === 'bid') { await call('make_bid', { gameId: id, bid: t.bidOptions[0] <= 18 ? t.bidOptions[0] : 'pass' }); continue; }
    if (w.kind === 'trump') { const { data } = await call('suggest_bid', { hand: t.hand.map(({ s, r }) => ({ s, r })), mode: '29' }); await call('choose_trump', { gameId: id, suit: data.trump }); continue; }
    if (w.kind === 'play') {
      if (t.canRevealTrump) { await call('reveal_trump', { gameId: id }); continue; }
      const c = t.legalMoves.at(-1);
      const { error } = await call('play_card', { gameId: id, card: `${{ 11: 'J', 12: 'Q', 13: 'K', 14: 'A' }[c.r] || c.r}${c.s}` });
      assert.equal(error, null);
      continue;
    }
    throw new Error('unexpected ' + JSON.stringify(w));
  }
  throw new Error('level did not finish');
}

test('lists the tools, resources and prompts', async () => {
  const { client } = await connect();
  const tools = (await client.listTools()).tools.map((t) => t.name).sort();
  assert.deepEqual(tools, ['choose_trump', 'evaluate_move', 'explain_trick', 'get_state', 'legal_moves', 'list_games', 'make_bid', 'make_call',
    'make_drill', 'new_deal', 'next_round', 'play_card', 'reveal_trump', 'review_move', 'score_round', 'suggest_bid']);
  const prompts = (await client.listPrompts()).prompts.map((p) => p.name).sort();
  assert.deepEqual(prompts, ['coach_review', 'play_a_hand']);
  const resources = (await client.listResources()).resources.map((r) => r.uri);
  assert.ok(resources.includes('cardschool://lessons') && resources.includes('cardschool://lessons/10'));
});

for (const mode of ['cb', '29', 'practice']) {
  test(`a client plays a whole ${mode} level using only the tools`, async () => {
    const { call } = await connect();
    for (const seed of [1, 2, 3]) {
      const { final } = await playLevel(call, mode, seed);
      assert.equal(final.phase, 'summary');
      assert.equal(final.round, final.maxRounds);
      assert.equal(final.tricksWon.reduce((a, b) => a + b), mode === '29' ? 8 : 13);
      if (mode === '29') assert.equal(final.teamPoints[0] + final.teamPoints[1], 28);
    }
  });
}

test('the same seed gives the same game (tools are reproducible)', async () => {
  const a = await connect(), b = await connect();
  const x = await playLevel(a.call, 'cb', 5), y = await playLevel(b.call, 'cb', 5);
  assert.deepEqual(y.final.totals, x.final.totals);
});

test('you never see other hands or a hidden trump', async () => {
  const { call } = await connect();
  for (const mode of ['cb', '29']) {
    const { id, seen } = await playLevel(call, mode, 4);
    for (const t of seen) {
      assert.equal('hands' in t, false);
      assert.equal('deck' in t, false);
      assert.equal(t.hand.length, t.handSizes[0]);
      if (mode === '29' && !t.trumpRevealed && t.bidder !== 0) assert.equal(t.trump, null);
    }
    assert.ok((await call('get_state', { gameId: id })).data, 'game still available after the level');
  }
});

test('tool results never reveal a bot\'s secret trump choice', async () => {
  const { call } = await connect();
  let checked = 0;
  for (let seed = 1; seed <= 40 && checked < 5; seed++) {
    const { data } = await call('new_deal', { mode: '29', seed });
    let r = data;
    for (let n = 0; n < 10 && r.table.waitingFor.kind === 'bid'; n++) r = (await call('make_bid', { gameId: data.gameId, bid: 'pass' })).data;
    const chosen = r.events.filter((e) => e.type === 'trumpChosen' && e.seat !== 0);
    for (const e of chosen) { assert.equal(e.suit, 'hidden'); checked++; }
    if (chosen.length) assert.equal(r.table.trump, null);
  }
  assert.ok(checked >= 5, 'saw bots choose trump');
});

test('the game log resource hides the deck and bots\' secret trump', async () => {
  const { call, client } = await connect();
  const { data } = await call('new_deal', { mode: '29', seed: 12 });
  const r = await client.readResource({ uri: `cardschool://games/${data.gameId}/log` });
  const text = r.contents[0].text;
  assert.ok(!text.includes('"deck"'));
  for (const e of JSON.parse(text)) if (e.type === 'CHOOSE_TRUMP' && e.seat !== 0) assert.equal(e.suit, 'hidden');
});

test('rule errors come back as readable tool errors', async () => {
  const { call } = await connect();
  const { data } = await call('new_deal', { mode: 'cb', seed: 3 });
  const id = data.gameId;
  assert.equal((await call('play_card', { gameId: id, card: 'AS' })).error.error, 'not_your_turn');
  assert.equal((await call('get_state', { gameId: 'g999' })).error.error, 'unknown_game');
  await call('make_call', { gameId: id, tricks: 2 });
  const t = (await call('get_state', { gameId: id })).data;
  const bad = t.hand.find((c) => !t.legalMoves.some((m) => m.s === c.s && m.r === c.r));
  if (bad) {
    const e = (await call('play_card', { gameId: id, card: { s: bad.s, r: bad.r } })).error;
    assert.equal(e.error, 'illegal');
    assert.ok(['follow', 'trump'].includes(e.detail.code));
  }
});

test('evaluate_move: reproducible, ranks only your legal cards', async () => {
  const { call } = await connect();
  const { data } = await call('new_deal', { mode: 'practice', seed: 8 });
  const t = (await call('get_state', { gameId: data.gameId })).data;
  const a = (await call('evaluate_move', { gameId: data.gameId, samples: 30, seed: 2 })).data;
  const b = (await call('evaluate_move', { gameId: data.gameId, samples: 30, seed: 2 })).data;
  assert.deepEqual(a, b);
  assert.equal(a.metric, 'tricks');
  assert.equal(a.moves.length, t.legalMoves.length);
  for (let i = 1; i < a.moves.length; i++) assert.ok(a.moves[i - 1].expected >= a.moves[i].expected);
});

test('teaching tools follow the lessons', async () => {
  const { call } = await connect();
  // L5: hearts led, the tiny 2♠ wins (spades are trump in Call Bridge)
  const e = (await call('explain_trick', { cards: ['KH', 'AH', '2S', 'QH'], mode: 'cb' })).data;
  assert.equal(e.winnerIndex, 2);
  assert.match(e.reason, /trump/);
  // L4: no trump, highest of the led suit
  assert.equal((await call('explain_trick', { cards: ['7H', '2H', 'AC', '10H'], mode: 'none' })).data.winnerIndex, 3);
  // 29: J beats 9, trick worth J3 + 9:2 + A1 = 6
  const t29 = (await call('explain_trick', { cards: ['9H', 'JH', 'AH', 'KH'], mode: '29', trump: null })).data;
  assert.equal(t29.winnerIndex, 1);
  assert.equal(t29.points29, 6);
  // L7: call 4 win 6 → 4.2; call 4 win 3 → −4
  assert.equal((await call('score_round', { mode: 'cb', call: 4, won: 6 })).data.score, 4.2);
  assert.equal((await call('score_round', { mode: 'cb', call: 4, won: 3 })).data.score, -4);
  assert.equal((await call('score_round', { mode: '29', bid: 18, points: 17 })).data.gamePoint, -1);
  assert.equal((await call('score_round', { mode: 'cb', call: 4 })).error.error, 'missing');
  // drills are the game's own quiz generators
  const d = (await call('make_drill', { topic: 'callbridge', seed: 9 })).data;
  const q = GENERATORS.callbridge(mulberry32(9));
  assert.equal(d.choices.filter((c) => c.correct).length, q.choices.filter((c) => c.ok).length);
  assert.ok(!/<[a-z]/i.test(d.prompt));
});

test('lessons are readable plain text', async () => {
  const { client } = await connect();
  const r = await client.readResource({ uri: 'cardschool://lessons/5' });
  const text = r.contents[0].text;
  assert.match(text, /^Lesson 5: The power of trump/);
  assert.match(text, /Spades/);
  assert.ok(!/<[a-z/]/i.test(text), 'no HTML left');
});

test('normal play: no seeds in or out, so a running game cannot be cloned', async () => {
  const { call } = await connect({ analysis: false });
  const a = (await call('new_deal', { mode: '29' })).data;
  assert.equal('seed' in a, false, 'new_deal does not reveal a seed');
  assert.ok((await call('list_games')).data.games.every((g) => !('seed' in g)), 'list_games does not reveal seeds');
  assert.equal((await call('new_deal', { mode: '29', seed: 1 })).data.seed, undefined, 'a seed argument is ignored (not in the schema)');
  const hands = new Set();
  for (let i = 0; i < 5; i++) hands.add(JSON.stringify((await call('new_deal', { mode: 'cb' })).data.table.hand));
  assert.equal(hands.size, 5, 'every unseeded deal is different');
});

test('normal mode does not even offer a seed input; analysis mode does', async () => {
  const normal = await connect({ analysis: false }), analysis = await connect({ analysis: true });
  const seedIn = async (c) => 'seed' in (await c.client.listTools()).tools.find((t) => t.name === 'new_deal').inputSchema.properties;
  assert.equal(await seedIn(normal), false);
  assert.equal(await seedIn(analysis), true);
});

test('the service refuses to start without a random source', () => {
  assert.throws(() => createTableService({ bot: heuristicBot, now: () => 0 }), /random/);
});

test('the domain decides call and bid ranges (errors carry the allowed range)', async () => {
  const { call } = await connect();
  const cb = (await call('new_deal', { mode: 'cb', seed: 3 })).data;
  const e = (await call('make_call', { gameId: cb.gameId, tricks: 9 })).error;
  assert.equal(e.error, 'bad_call');
  assert.deepEqual(e.detail, { min: 1, max: 8 });
  for (let seed = 1; seed < 30; seed++) {
    const g = (await call('new_deal', { mode: '29', seed })).data;
    if (g.table.waitingFor.kind !== 'bid') continue;
    const b = (await call('make_bid', { gameId: g.gameId, bid: 15 })).error;
    assert.equal(b.error, 'bad_bid');
    assert.equal(b.detail.min, g.table.bidOptions[0]);
    assert.equal(b.detail.max, 28);
    return;
  }
  assert.fail('no bidding turn found');
});

test('analysis inputs are checked: real cards of the mode, no duplicates, 13 / 4 card hands', async () => {
  const { call } = await connect();
  assert.equal((await call('explain_trick', { cards: ['2H', '3H', 'JH'], mode: '29' })).error.error, 'bad_cards');
  assert.equal((await call('explain_trick', { cards: ['AH', 'AH'], mode: 'cb' })).error.error, 'bad_cards');
  assert.equal((await call('explain_trick', { cards: ['AH', 'KH'], mode: 'none', trump: 'S' })).error.error, 'bad_input');
  assert.equal((await call('suggest_bid', { hand: ['7H', '8C', '7D', '8S'], mode: '29' })).data.suggestion, 'pass');
  assert.equal((await call('suggest_bid', { hand: ['7H', '8C', '7D', '8S'], mode: '29' })).data.maxBid, null);
  assert.equal((await call('suggest_bid', { hand: ['JH', '9H', 'AH', '8C'], mode: '29' })).data.trump, 'H');
  assert.equal((await call('suggest_bid', { hand: ['AS', 'KS', 'QS', 'JS'], mode: 'cb' })).error.error, 'bad_input');
});

test('unknown lessons and games are "resource not found"', async () => {
  const { client } = await connect();
  for (const uri of ['cardschool://lessons/1.0', 'cardschool://lessons/99', 'cardschool://games/g42/log']) {
    await assert.rejects(client.readResource({ uri }), (e) => e.code === -32002, uri);
  }
});

test('the real server starts over stdio and answers', async () => {
  const client = new Client({ name: 'stdio-test', version: '0' });
  const transport = new StdioClientTransport({ command: process.execPath, args: [fileURLToPath(new URL('../mcp/server.js', import.meta.url))], stderr: 'pipe' });
  await client.connect(transport);
  try {
    const r = await client.callTool({ name: 'new_deal', arguments: { mode: '29' } });
    const t = JSON.parse(r.content[0].text);
    assert.equal(t.gameId, 'g1');
    assert.equal(t.table.hand.length, 4);
    assert.equal('seed' in t, false, 'normal mode by default');
  } finally {
    await client.close();
  }
});
