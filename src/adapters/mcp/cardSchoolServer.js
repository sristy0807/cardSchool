// MCP adapter: exposes Card School to AI agents as MCP tools, resources and prompts.
// It only translates: MCP requests → table service / domain calls → JSON results.
// Rules are never decided here. Transport-independent (stdio, HTTP or in-memory for tests).
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { RuleError } from '../../domain/games/game.js';
import { winnerIdx, trickPoints } from '../../domain/trick.js';
import { callBridgeScore, madeBid29 } from '../../domain/scoring.js';
import { estimateTricks, maxBid29, bestSuit29 } from '../../domain/handEval.js';
import { cname, SNAME } from '../../domain/notation.js';
import { GENERATORS } from '../../application/quiz.js';
import { mulberry32 } from '../../domain/random.js';

export const SERVER_INFO = { name: 'card-school', version: '1.2.0' };

const INSTRUCTIONS = `Card School: play and analyse Call Bridge and 29 against computer players.
You always sit in seat 0 ("You"); seats 1-3 are West, North, East (bots). In 29, North (seat 2) is your partner.
Flow: new_deal → get_state → on your turn: make_call (Call Bridge), make_bid / choose_trump (29), play_card → repeat;
after a deal ends use next_round until the level is done. Bots move automatically after each of your actions,
and every action returns the events that happened plus your updated table.
Cards are {"s":"S|H|D|C","r":2-14} (11 J, 12 Q, 13 K, 14 A) or short text like "QH", "10S", "AS".
You only ever see your own hand. Use evaluate_move to compare your legal cards by simulation.`;

const SUIT = z.enum(['S', 'H', 'D', 'C']).describe('S spades, H hearts, D diamonds, C clubs');
const RANKS = { J: 11, Q: 12, K: 13, A: 14 };
/** Accepts {s, r} or text like "QH", "10S", "a s". */
const CARD = z.union([
  z.object({ s: SUIT, r: z.number().int().min(2).max(14) }),
  z.string().regex(/^\s*(10|[2-9]|[JQKA])\s*([SHDC])\s*$/i, 'like "QH", "10S", "AS"'),
]).transform((c) => {
  if (typeof c !== 'string') return c;
  const [, r, s] = c.toUpperCase().match(/^\s*(10|[2-9]|[JQKA])\s*([SHDC])\s*$/);
  return { s, r: RANKS[r] || +r };
}).describe('a card: {"s":"H","r":12} or "QH"');
const GAME_ID = z.string().describe('id returned by new_deal, e.g. "g1"');

/** Add a readable label ("Q♥") to every card in a result. */
function label(x) {
  if (Array.isArray(x)) return x.map(label);
  if (x && typeof x === 'object') {
    const o = {};
    for (const [k, v] of Object.entries(x)) o[k] = label(v);
    if (typeof x.s === 'string' && typeof x.r === 'number' && Object.keys(x).length === 2) o.label = cname(x);
    return o;
  }
  return x;
}

const ok = (result) => ({ content: [{ type: 'text', text: JSON.stringify(label(result), null, 1) }], structuredContent: label(result) });
const fail = (e) => ({ isError: true, content: [{ type: 'text', text: JSON.stringify({ error: e.code || 'error', detail: e.detail ?? e.message }) }] });

/** Wrap a handler: rule errors become tool errors the agent can read and recover from. */
const safe = (fn) => async (args) => {
  try { return ok(await fn(args)); } catch (e) { if (e instanceof RuleError) return fail(e); throw e; }
};

/** Lesson HTML → plain text for agents. */
const lessonText = (level) => level.lesson({ C: (r, s) => cname({ r, s }), row: (...cs) => cs.join(' ') })
  .replace(/<br\s*\/?>|<\/p>|<\/tr>/gi, '\n').replace(/<\/td>/gi, '  ').replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();

/**
 * @param {{service: ReturnType<import('../../application/tableService.js').createTableService>, levels: object[]}} deps
 * @returns {McpServer}
 */
export function createCardSchoolServer({ service, levels }) {
  const server = new McpServer(SERVER_INFO, { instructions: INSTRUCTIONS });
  const tool = (name, description, inputSchema, fn, annotations = {}) =>
    server.registerTool(name, { description, inputSchema, annotations }, safe(fn));
  const readOnly = { readOnlyHint: true };

  // ---------- playing ----------
  tool('new_deal', 'Start a new game (Call Bridge "cb", "29", or the 13-trick "practice" hand). You are seat 0. Same seed → same deal.',
    { mode: z.enum(['cb', '29', 'practice']), seed: z.number().int().optional().describe('repeat a deal exactly') },
    ({ mode, seed }) => service.newGame({ mode, seed }));
  tool('get_state', 'Your view of the table: your hand, the trick, scores, whose turn, and your legal moves when it is your turn.',
    { gameId: GAME_ID }, ({ gameId }) => service.table(gameId), readOnly);
  tool('legal_moves', 'The cards you may play right now (follow suit; in Call Bridge a spade when void; in 29 trump after you reveal it).',
    { gameId: GAME_ID }, ({ gameId }) => {
      const t = service.table(gameId);
      if (!t.legalMoves) throw new RuleError('not_your_turn', { waitingFor: t.waitingFor });
      return { legalMoves: t.legalMoves, canRevealTrump: t.canRevealTrump, trick: t.trick };
    }, readOnly);
  tool('play_card', 'Play a card from your hand. Bots then play until it is your turn again.',
    { gameId: GAME_ID, card: CARD }, ({ gameId, card }) => service.act(gameId, { type: 'play', card }));
  tool('make_call', 'Call Bridge: say how many tricks you will win (1-8).',
    { gameId: GAME_ID, tricks: z.number().int().min(1).max(8) }, ({ gameId, tricks }) => service.act(gameId, { type: 'call', n: tricks }));
  tool('make_bid', '29 auction: bid a number (16-28, above the current high bid) or pass.',
    { gameId: GAME_ID, bid: z.union([z.number().int().min(16).max(28), z.literal('pass')]) },
    ({ gameId, bid }) => service.act(gameId, bid === 'pass' ? { type: 'pass' } : { type: 'bid', value: bid }));
  tool('choose_trump', '29: after winning the auction, pick the secret trump suit.',
    { gameId: GAME_ID, suit: SUIT }, ({ gameId, suit }) => service.act(gameId, { type: 'trump', suit }));
  tool('reveal_trump', '29: when you cannot follow suit and trump is hidden, ask to reveal it (then you must play trump if you have one).',
    { gameId: GAME_ID }, ({ gameId }) => service.act(gameId, { type: 'reveal' }));
  tool('next_round', 'After a deal ends (phase "summary"), deal the next round of the level.',
    { gameId: GAME_ID }, ({ gameId }) => service.act(gameId, { type: 'nextRound' }));
  tool('list_games', 'Games running on this server.', {}, () => ({ games: service.list() }), readOnly);

  // ---------- analysis and teaching ----------
  tool('evaluate_move', 'Compare your legal cards by Monte Carlo simulation over possible hidden hands (uses only what you can know). ' +
    'Result per card: expected tricks (Call Bridge/practice) or team points (29) from now to the end of the deal. About 2 s for 200 samples.',
    { gameId: GAME_ID, samples: z.number().int().min(10).max(1000).optional(), seed: z.number().int().optional() },
    ({ gameId, samples, seed }) => service.evaluate(gameId, { samples, seed }), readOnly);
  tool('explain_trick', 'Who wins a trick and why. Cards in play order (first = lead).',
    { cards: z.array(CARD).min(2).max(4), mode: z.enum(['cb', '29', 'none']).describe('"none": no trump, standard order'), trump: SUIT.nullable().optional().describe('default: spades in cb, none otherwise') },
    ({ cards, mode, trump }) => {
      const tr = trump !== undefined ? trump : mode === 'cb' ? 'S' : null, rank = mode === '29' ? '29' : 'std';
      const w = winnerIdx(cards, tr, rank), wc = cards[w], trumped = !!(tr && wc.s === tr && cards[0].s !== tr);
      return {
        winnerIndex: w, winner: wc,
        reason: trumped ? `${cname(wc)} is a trump, and a trump beats the other suits.` : `${cname(wc)} is the highest ${SNAME[cards[0].s]}, the suit that was led.`,
        points29: mode === '29' ? trickPoints(cards) : undefined,
      };
    }, readOnly);
  tool('suggest_bid', 'Suggested call (Call Bridge, 13 cards) or bid and trump (29, first 4 cards) for a hand, with the reasoning rule.',
    { hand: z.array(CARD).min(1).max(13), mode: z.enum(['cb', '29']) },
    ({ hand, mode }) => (mode === 'cb'
      ? { call: estimateTricks(hand), rule: 'Count each Ace as 1 trick, a King with another card of its suit as about 1, and each spade beyond your third as about 1.' }
      : { maxBid: maxBid29(hand), trump: bestSuit29(hand), rule: 'Strong 29 hands hold the J or 9 with other cards of the same suit; pick that suit as trump.' }), readOnly);
  tool('score_round', 'Score one round: Call Bridge (call, tricks won) or 29 (bid, team points).',
    { mode: z.enum(['cb', '29']), call: z.number().int().min(1).max(13).optional(), won: z.number().int().min(0).max(13).optional(),
      bid: z.number().int().min(16).max(28).optional(), points: z.number().int().min(0).max(28).optional() },
    ({ mode, call, won, bid, points }) => {
      if (mode === 'cb') {
        if (call === undefined || won === undefined) throw new RuleError('missing', { need: ['call', 'won'] });
        return { score: callBridgeScore(call, won), made: won >= call };
      }
      if (bid === undefined || points === undefined) throw new RuleError('missing', { need: ['bid', 'points'] });
      const made = madeBid29([points, 0], 0, bid);
      return { made, gamePoint: made ? 1 : -1 };
    }, readOnly);
  tool('make_drill', 'A practice question with the answer marked (ok: true), for teaching. Same seed → same question.',
    { topic: z.enum(Object.keys(GENERATORS)).describe('suit, rank, follow, trick, trump, callbridge, 29'), seed: z.number().int().optional() },
    ({ topic, seed }) => {
      const q = GENERATORS[topic](mulberry32(seed ?? 1));
      const plain = (t) => t.replace(/<[^>]+>/g, '');
      return { prompt: plain(q.prompt), show: q.show ? q.show.cards : undefined, choices: q.choices.map(({ ok: right, ...c }) => ({ ...c, correct: right })), explain: plain(q.explain) };
    }, readOnly);

  // ---------- resources ----------
  server.registerResource('lessons', 'cardschool://lessons', { description: 'All Card School lessons (index).', mimeType: 'application/json' },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(levels.map((l) => ({ id: l.id, group: l.group, title: l.title, uri: `cardschool://lessons/${l.id}` }))) }] }));
  server.registerResource('lesson', new ResourceTemplate('cardschool://lessons/{id}', {
    list: async () => ({ resources: levels.map((l) => ({ uri: `cardschool://lessons/${l.id}`, name: `Lesson ${l.id}: ${l.title}`, mimeType: 'text/plain' })) }),
  }), { description: 'One lesson as plain text (rules and tips).', mimeType: 'text/plain' },
  async (uri, { id }) => {
    const l = levels[Number(id) - 1];
    if (!l) throw new Error(`no lesson ${id}`);
    return { contents: [{ uri: uri.href, mimeType: 'text/plain', text: `Lesson ${l.id}: ${l.title}\n${lessonText(l)}` }] };
  });
  server.registerResource('game-log', new ResourceTemplate('cardschool://games/{gameId}/log', { list: undefined }),
    { description: 'Public move history of a game (no hidden cards).', mimeType: 'application/json' },
    async (uri, { gameId }) => ({ contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(service.log(gameId)) }] }));

  // ---------- prompts ----------
  server.registerPrompt('play_a_hand', { description: 'Play a full level with the Card School tools.', argsSchema: { mode: z.enum(['cb', '29', 'practice']) } },
    ({ mode }) => ({ messages: [{ role: 'user', content: { type: 'text', text:
      `Play a full ${mode} level of Card School. Call new_deal with mode "${mode}". On each turn read get_state, decide, and use the matching tool ` +
      '(make_call / make_bid / choose_trump / play_card). Explain each decision in one short sentence. When the phase is "summary", use next_round until the level is done, then report the final score.' } }] }));
  server.registerPrompt('coach_review', { description: 'Coach the player on their current decision.', argsSchema: { gameId: z.string() } },
    ({ gameId }) => ({ messages: [{ role: 'user', content: { type: 'text', text:
      `You are a friendly card coach for a beginner. For game ${gameId}: call get_state, then evaluate_move. ` +
      'Say which card is best and why in simple words, mention the rule involved (follow suit, trump, points), and keep it under 80 words. ' +
      'Only state facts the tools returned; never guess hidden cards.' } }] }));

  return server;
}

