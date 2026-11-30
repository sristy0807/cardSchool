// MCP adapter: exposes Card School to AI agents as MCP tools, resources and prompts.
// It only translates: MCP requests → table service / domain calls → JSON results.
// Rules are never decided here. Transport-independent (stdio, HTTP or in-memory for tests).
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { McpError } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { RuleError, CALL_RANGE } from '../../domain/games/game.js';
import { describeTrick } from '../../domain/trick.js';
import { callBridgeScore, madeBid, gamePoint29 } from '../../domain/scoring.js';
import { isInDeck, sameCard } from '../../domain/cards.js';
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
const COACH_INSTRUCTIONS = 'Card School coach: review_move reviews a decision the player already made, from the public position before it.';
const ANALYSIS_NOTE = '\nThis server runs in ANALYSIS mode: new_deal accepts and returns seeds, so deals can be repeated (not fair play).';
const RESOURCE_NOT_FOUND = -32002; // MCP error code for an unknown resource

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
const POSITION = z.object({
  mode: z.enum(['cb', '29', 'practice']),
  phase: z.enum(['bid', 'trump', 'play']),
  seat: z.number().int().min(0).max(3).default(0),
  hand: z.array(CARD).max(13),
  handSizes: z.array(z.number().int().min(0).max(13)).length(4).optional(),
  trick: z.array(z.object({ p: z.number().int().min(0).max(3), c: CARD })).max(3).optional(),
  played: z.array(CARD).max(52).optional().describe('cards already played this round (public)'),
  tricks: z.array(z.array(z.object({ p: z.number().int().min(0).max(3), c: CARD, revealed: z.boolean().optional() })).length(4)).max(12).optional(),
  trump: SUIT.nullable().optional(),
  trumpRevealed: z.boolean().optional(),
  trumpHidden: z.boolean().optional().describe('29: a trump was chosen but is not revealed (and you are not the bidder)'),
  mustTrump: z.boolean().optional().describe('29: you asked to reveal trump in this trick'),
  bidder: z.number().int().min(0).max(3).nullable().optional(),
  bidValue: z.number().int().nullable().optional(),
  tricksWon: z.array(z.number().int()).length(4).optional(),
  teamPoints: z.array(z.number().int()).length(2).optional(),
  auction: z.object({ high: z.number().int() }).passthrough().optional(),
}).passthrough();
const DECISION = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('call'), tricks: z.number().int() }),
  z.object({ kind: z.literal('bid'), bid: z.union([z.number().int(), z.literal('pass')]) }),
  z.object({ kind: z.literal('trump'), suit: SUIT }),
  z.object({ kind: z.literal('play'), card: CARD }),
]);

/** Add a readable label ("Q♥") to every card in a result (one text-style selector). */
function label(x) {
  if (Array.isArray(x)) return x.map(label);
  if (x && typeof x === 'object') {
    const o = {};
    for (const [k, v] of Object.entries(x)) o[k] = label(v);
    if (typeof x.s === 'string' && typeof x.r === 'number' && Object.keys(x).length === 2) o.label = cname(x).replace(/\uFE0E+/g, '\uFE0E');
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

/** Rule check for hands and tricks given directly to a tool. */
function checkCards(cards, mode, what) {
  const bad = cards.filter((c) => !isInDeck(c, mode));
  if (bad.length) throw new RuleError('bad_cards', { what, notInDeck: bad, deck: mode === '29' ? '7 to A (32 cards)' : '2 to A (52 cards)' });
  const dup = cards.filter((c, i) => cards.findIndex((x) => sameCard(x, c)) !== i);
  if (dup.length) throw new RuleError('bad_cards', { what, duplicates: dup });
}

/**
 * @param {object} deps
 * @param {ReturnType<import('../../application/tableService.js').createTableService>} deps.service
 * @param {object[]} [deps.levels]  lesson resources (full toolset)
 * @param {'all'|'coach'} [deps.toolset]  'coach': only review_move (what the website needs; used over HTTP)
 * @param {number} [deps.maxSamples]  cap for simulation samples (keeps the server responsive)
 * @returns {McpServer}
 */
export function createCardSchoolServer({ service, levels = [], toolset = 'all', maxSamples = 500 }) {
  const server = new McpServer(SERVER_INFO, { instructions: toolset === 'coach' ? COACH_INSTRUCTIONS : INSTRUCTIONS + (service.allowSeeds ? ANALYSIS_NOTE : '') });
  const readOnly = { readOnlyHint: true };
  // the coach: reviews a decision after it was made (used by the website in coach mode)
  server.registerTool('review_move', {
    description: 'Coach review of a decision the player already made: a Call Bridge call, a 29 bid or pass, a trump choice, or a card. ' +
      'Send the public position from just before the decision (only what the player could see: hand, current trick, cards played this round, ' +
      'this round\'s tricks, hand sizes, trump if known) and the decision. Returns a verdict (good / ok / mistake), a short reason, and what was better.',
    inputSchema: { position: POSITION, decision: DECISION, samples: z.number().int().min(10).max(maxSamples).optional(), seed: z.number().int().optional().describe('seed of the simulation only') },
    annotations: readOnly,
  }, safe(({ position, decision, samples, seed }) => service.review(position, decision, { samples, seed })));

  if (toolset === 'coach') return server;

  const tool = (name, description, inputSchema, fn, annotations = {}) =>
    server.registerTool(name, { description, inputSchema, annotations }, safe(fn));

  // ---------- playing ----------
  tool('new_deal', 'Start a new game (Call Bridge "cb", "29", or the 13-trick "practice" hand). You are seat 0.',
    service.allowSeeds // the seed input exists only in analysis mode
      ? { mode: z.enum(['cb', '29', 'practice']), seed: z.number().int().optional().describe('repeat a deal exactly (analysis mode)') }
      : { mode: z.enum(['cb', '29', 'practice']) },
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
  tool('make_call', `Call Bridge: say how many tricks you will win (${CALL_RANGE.min}-${CALL_RANGE.max}).`,
    { gameId: GAME_ID, tricks: z.number().int() }, ({ gameId, tricks }) => service.act(gameId, { type: 'call', n: tricks }));
  tool('make_bid', '29 auction: bid a number (16-28, above the current high bid) or pass.',
    { gameId: GAME_ID, bid: z.union([z.number().int(), z.literal('pass')]).describe('see table.bidOptions; the game checks the range') },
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
    { gameId: GAME_ID, samples: z.number().int().min(10).max(maxSamples).optional(), seed: z.number().int().optional().describe('seed of the simulation only (not of the deal)') },
    ({ gameId, samples, seed }) => service.evaluate(gameId, { samples, seed }), readOnly);
  tool('explain_trick', 'Who wins a trick and why. Cards in play order (first = lead).',
    { cards: z.array(CARD).min(2).max(4), mode: z.enum(['cb', '29', 'none']).describe('"none": no trump, standard order'),
      trump: SUIT.nullable().optional().describe('cb: default spades; 29: the trump if it is known/revealed; not allowed with "none"') },
    ({ cards, mode, trump }) => {
      if (mode === 'none' && trump) throw new RuleError('bad_input', { why: 'mode "none" means no trump' });
      checkCards(cards, mode === '29' ? '29' : 'std', 'cards');
      const tr = mode === 'none' ? null : trump !== undefined ? trump : mode === 'cb' ? 'S' : null;
      const d = describeTrick(cards, tr, mode === '29' ? '29' : 'std');
      return {
        winnerIndex: d.winnerIndex, winner: d.winner,
        reason: d.trumped ? `${cname(d.winner)} is a trump, and a trump beats the other suits.` : `${cname(d.winner)} is the highest ${SNAME[d.led]}, the suit that was led.`,
        points29: mode === '29' ? d.points : undefined,
      };
    }, readOnly);
  tool('suggest_bid', 'Suggested call for a Call Bridge hand (all 13 cards) or bid and trump for a 29 hand (the first 4 cards, as dealt before bidding).',
    { hand: z.array(CARD).min(4).max(13), mode: z.enum(['cb', '29']) },
    ({ hand, mode }) => {
      if (hand.length !== (mode === 'cb' ? 13 : 4)) throw new RuleError('bad_input', { why: mode === 'cb' ? 'a Call Bridge hand has 13 cards' : '29 bids are made on the first 4 cards' });
      checkCards(hand, mode === '29' ? '29' : 'std', 'hand');
      if (mode === 'cb') return { call: estimateTricks(hand), rule:
        'Ace 1 trick. King 0.85 with another card of its suit, else 0.3. Queen 0.45 with two or more others of its suit, else 0.1. ' +
        'Each spade beyond your third 0.8. With 3+ spades, a side suit of 0-1 cards adds 0.5. Rounded, kept between 1 and 8.' };
      const max = maxBid29(hand), trump = bestSuit29(hand);
      return { suggestion: max >= 16 ? `bid up to ${max}` : 'pass', maxBid: max >= 16 ? max : null, trump, rule:
        'Score each suit: number of cards, +2 for the J, +1.5 for the 9, +0.5 for the A. Max bid = 14 + best suit score (rounded) ' +
        '+ 1 per Jack beyond the first, at most 22. Below 16 (the lowest bid): pass. Trump: the best-scoring suit.' };
    }, readOnly);
  tool('score_round', 'Score one round: Call Bridge (call, tricks won) or 29 (bid, team points).',
    { mode: z.enum(['cb', '29']), call: z.number().int().min(CALL_RANGE.min).max(CALL_RANGE.max).optional(), won: z.number().int().min(0).max(13).optional(),
      bid: z.number().int().min(16).max(28).optional(), points: z.number().int().min(0).max(28).optional() },
    ({ mode, call, won, bid, points }) => {
      if (mode === 'cb') {
        if (call === undefined || won === undefined) throw new RuleError('missing', { need: ['call', 'won'] });
        return { score: callBridgeScore(call, won), made: won >= call };
      }
      if (bid === undefined || points === undefined) throw new RuleError('missing', { need: ['bid', 'points'] });
      const made = madeBid(points, bid);
      return { made, gamePoint: gamePoint29(made) };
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
    const l = /^\d+$/.test(id) ? levels.find((x) => x.id === Number(id)) : undefined;
    if (!l) throw new McpError(RESOURCE_NOT_FOUND, `Resource not found: ${uri.href}`);
    return { contents: [{ uri: uri.href, mimeType: 'text/plain', text: `Lesson ${l.id}: ${l.title}\n${lessonText(l)}` }] };
  });
  server.registerResource('game-log', new ResourceTemplate('cardschool://games/{gameId}/log', { list: undefined }),
    { description: 'Public move history of a game (no hidden cards).', mimeType: 'application/json' },
    async (uri, { gameId }) => {
      let log;
      try { log = service.log(gameId); } catch (e) { if (e instanceof RuleError) throw new McpError(RESOURCE_NOT_FOUND, `Resource not found: ${uri.href}`); throw e; }
      return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(log) }] };
    });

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

