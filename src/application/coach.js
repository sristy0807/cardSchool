// Use case: the coach. Given a public position (what you can see at your turn), recommend a
// move and say why in one or two short sentences. Rules and simulation come from the domain;
// randomness and the bot used in simulations are injected.
import { estimateTricks, maxBid29, bestSuit29 } from '../domain/handEval.js';
import { stateFromPosition } from '../domain/analysis/position.js';
import { evaluateMoves, inferVoids } from '../domain/analysis/evaluate.js';
import { legalMoves, RuleError, CALL_RANGE } from '../domain/games/game.js';
import { cname, SNAME, SYM } from '../domain/notation.js';

const num = (x) => (Math.round(x * 10) / 10).toString();

/**
 * @param {object} pos  public position (see domain/analysis/position.js publicPosition)
 * @param {{bot: object, rand: () => number, samples?: number}} o
 * @returns {{kind: 'call'|'bid'|'trump'|'play', text: string, [k: string]: any}}
 */
export function adviseFromPosition(pos, { bot, rand, samples = 200 }) {
  if (!pos || typeof pos !== 'object') throw new RuleError('bad_position', { why: 'missing position' });
  const hand = Array.isArray(pos.hand) ? pos.hand : [];

  if (pos.phase === 'bid' && pos.mode === 'cb') {
    const n = Math.max(CALL_RANGE.min, Math.min(CALL_RANGE.max, estimateTricks(hand)));
    return { kind: 'call', call: n, text: `Call ${n}. Count your likely tricks: Aces, Kings with company, and spades beyond your third.` };
  }

  if (pos.phase === 'bid' && pos.mode === '29') {
    const max = maxBid29(hand), min = Math.max(16, ((pos.auction && pos.auction.high) ?? 15) + 1), trump = bestSuit29(hand);
    if (max >= min && min <= 28) {
      return { kind: 'bid', bid: min, maxBid: max, trump, text: `Bid ${min}. Your four cards are worth up to about ${max}, with ${SYM[trump]} ${SNAME[trump]} as trump.` };
    }
    return {
      kind: 'bid', bid: 'pass', maxBid: max,
      text: max >= 16 ? `Pass. The bid is already above what your cards are worth (about ${max}).` : 'Pass. Your four cards are weak: strong hands hold the J or 9 with more cards of that suit.',
    };
  }

  if (pos.phase === 'trump') {
    const suit = bestSuit29(hand);
    return { kind: 'trump', suit, text: `Choose ${SYM[suit]} ${SNAME[suit]}: your strongest suit (the J and 9 count most).` };
  }

  if (pos.phase === 'play') {
    const s = stateFromPosition(pos);
    const voids = inferVoids(pos.tricks || [], { mode: pos.mode, trump: pos.trump ?? null });
    const ev = evaluateMoves(s, pos.seat, { rand, bot, samples, voids });
    const [b, next] = ev.moves, unit = ev.metric === 'points' ? 'points for your team' : 'tricks';
    let rule = '';
    const legal = legalMoves(s, pos.seat);
    if (s.trick.length && legal.length < s.hands[pos.seat].length) {
      const led = s.trick[0].c.s;
      rule = legal.every((c) => c.s === led) ? ` You must follow ${SNAME[led]}.` : ` You have no ${SNAME[led]}, so you must play a trump.`;
    }
    let text;
    if (!next) text = `Play ${cname(b.card)}: it is your only legal card.`;
    else if (num(b.expected) === num(next.expected)) text = `Play ${cname(b.card)} or ${cname(next.card)}: both give about ${num(b.expected)} ${unit} from here.`;
    else text = `Play ${cname(b.card)}: about ${num(b.expected)} ${unit} from here, vs ${num(next.expected)} for ${cname(next.card)}.`;
    return { kind: 'play', best: b.card, metric: ev.metric, moves: ev.moves, samples: ev.samples, text: text + rule };
  }

  throw new RuleError('bad_position', { why: 'nothing to advise in this phase', phase: pos.phase });
}
