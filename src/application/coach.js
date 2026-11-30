// Use case: the coach. It never tells you what to do beforehand: after you make a decision
// (call, bid, trump or card) it reviews that decision from the position you were in (what you
// could see then), and at the end of a deal it sums up how you played.
// Rules and simulation come from the domain; randomness and the bot used in simulations are injected.
import { estimateTricks, maxBid29, bestSuit29, suitScore29 } from '../domain/handEval.js';
import { stateFromPosition } from '../domain/analysis/position.js';
import { evaluateMoves, inferVoids } from '../domain/analysis/evaluate.js';
import { RuleError, CALL_RANGE, rankMode, effectiveTrump } from '../domain/games/game.js';
import { describeTrick } from '../domain/trick.js';
import { power, sameCard } from '../domain/cards.js';
import { cname, SNAME, SYM } from '../domain/notation.js';

/** @typedef {'good'|'ok'|'mistake'} Verdict */
/**
 * @typedef {{kind: 'call', tricks: number} | {kind: 'bid', bid: number|'pass'} | {kind: 'trump', suit: string} | {kind: 'play', card: {s: string, r: number}}} Decision
 * @typedef {{kind: string, verdict: Verdict, text: string, better?: any, loss?: number, metric?: string}} Review
 */

const num = (x) => (Math.round(x * 10) / 10).toString();
const round2 = (x) => Math.round(x * 100) / 100;
/** How much worse than the best still counts as good / okay (tricks, or 29 team points). */
const LIMITS = { tricks: { good: 0.15, ok: 0.5 }, points: { good: 1, ok: 3 } };

/**
 * Review one decision you made.
 * @param {object} pos  public position just before the decision (domain/analysis/position.js)
 * @param {Decision} decision
 * @param {{bot: object, rand: () => number, samples?: number}} o
 * @returns {Review}
 */
export function reviewDecision(pos, decision, { bot, rand, samples = 120 }) {
  if (!pos || typeof pos !== 'object') throw new RuleError('bad_position', { why: 'missing position' });
  if (!decision || typeof decision !== 'object') throw new RuleError('bad_decision', { why: 'missing decision' });
  const hand = Array.isArray(pos.hand) ? pos.hand : [];
  const expect = (phase, mode) => {
    if (pos.phase !== phase || (mode && pos.mode !== mode)) {
      throw new RuleError('bad_decision', { why: `a ${decision.kind} decision needs a ${mode ? mode + ' ' : ''}${phase} position`, phase: pos.phase });
    }
  };

  switch (decision.kind) {
    case 'call': {
      expect('bid', 'cb');
      const est = Math.max(CALL_RANGE.min, Math.min(CALL_RANGE.max, estimateTricks(hand))), d = decision.tricks - est;
      if (d === 0) return { kind: 'call', verdict: 'good', better: est, text: `Your call matches your hand: about ${est} tricks.` };
      if (Math.abs(d) === 1) return { kind: 'call', verdict: 'ok', better: est, text: `Close. The coach counts about ${est} (Aces, Kings with company, spades beyond your third).` };
      return {
        kind: 'call', verdict: 'mistake', better: est,
        text: d > 0 ? `Too high: your hand looks worth about ${est} tricks. Missing your call costs the whole call.`
          : `Too low: your hand looks worth about ${est} tricks. Each extra trick only adds 0.1.`,
      };
    }

    case 'bid': {
      expect('bid', '29');
      const max = maxBid29(hand), min = Math.max(16, ((pos.auction && pos.auction.high) ?? 15) + 1), b = decision.bid;
      if (b === 'pass') {
        if (max < min) return { kind: 'bid', verdict: 'good', text: max < 16 ? 'Passing was right: your four cards are weak.' : `Passing was right: the bid was already above what your cards are worth (about ${max}).` };
        const holder = pos.auction ? pos.auction.holder : null;
        if (holder !== null && holder !== undefined && holder === (pos.seat + 2) % 4) {
          return { kind: 'bid', verdict: 'good', text: `Passing was fine: your partner already holds the bid at ${pos.auction.high}. Your four cards look worth up to about ${max}.` };
        }
        return { kind: 'bid', verdict: max - min >= 2 ? 'mistake' : 'ok', better: min, text: `You could have bid ${min}: your four cards look worth up to about ${max}.` };
      }
      if (max < 16) return { kind: 'bid', verdict: 'mistake', better: 'pass', text: 'Risky: these four cards are weak (strong hands hold the J or 9 with more of that suit). Passing was safer.' };
      if (b <= max) return { kind: 'bid', verdict: 'good', text: `Your four cards look worth up to about ${max}.` };
      return { kind: 'bid', verdict: b === max + 1 ? 'ok' : 'mistake', better: max >= min ? max : 'pass', text: `${b === max + 1 ? 'A little risky' : 'Too high'}: your four cards look worth about ${max}.` };
    }

    case 'trump': {
      expect('trump');
      const best = bestSuit29(hand), gap = suitScore29(hand, best) - suitScore29(hand, decision.suit);
      if (gap <= 0) return { kind: 'trump', verdict: 'good', text: `${SYM[decision.suit]} ${SNAME[decision.suit]} is your strongest suit.` };
      return { kind: 'trump', verdict: gap >= 1.5 ? 'mistake' : 'ok', better: best, text: `${SYM[best]} ${SNAME[best]} was stronger (the J and 9 count most, then length).` };
    }

    case 'play': {
      expect('play');
      const s = stateFromPosition(pos);
      const voids = inferVoids(pos.tricks || [], { mode: pos.mode, trump: pos.trump ?? null });
      const ev = evaluateMoves(s, pos.seat, { rand, bot, samples, voids });
      const mine = ev.moves.find((m) => sameCard(m.card, decision.card));
      if (!mine) throw new RuleError('bad_decision', { why: 'that card was not a legal play here', card: decision.card });
      const best = ev.moves[0], loss = Math.max(0, best.expected - mine.expected), lim = LIMITS[ev.metric];
      const one = num(loss) === '1', unit = ev.metric === 'points' ? (one ? 'point for your team' : 'points for your team') : one ? 'trick' : 'tricks';
      if (ev.moves.length === 1) return { kind: 'play', verdict: 'good', metric: ev.metric, loss: 0, text: `${cname(mine.card)} was your only legal card.` };
      if (loss <= lim.good) {
        return {
          kind: 'play', verdict: 'good', metric: ev.metric, loss: round2(loss),
          text: sameCard(best.card, mine.card) ? `${cname(mine.card)} was the best card here.` : `${cname(mine.card)} was as good as the best.`,
        };
      }
      return {
        kind: 'play', verdict: loss <= lim.ok ? 'ok' : 'mistake', metric: ev.metric, loss: round2(loss), better: best.card,
        text: `You played ${cname(mine.card)}; ${cname(best.card)} was better, about ${num(loss)} more ${unit}${reason(s, pos.seat, mine.card, best.card)}.`,
      };
    }

    default:
      throw new RuleError('bad_decision', { why: 'kind must be call, bid, trump or play', kind: decision.kind });
  }
}

/** A short reason why the better card was better, from the trick on the table. */
function reason(s, seat, mine, better) {
  if (!s.trick.length) return '';
  const tr = effectiveTrump(s), mode = rankMode(s), cards = s.trick.map((t) => t.c), last = s.trick.length === 3;
  const leads = (c) => describeTrick([...cards, c], tr, mode).winnerIndex === cards.length;
  const winnerNow = s.trick[describeTrick(cards, tr, mode).winnerIndex].p;
  const wins = last ? 'it wins this trick' : 'it takes the lead in this trick';
  if (leads(better) && !leads(mine)) return ` (${wins})`;
  if (s.mode === '29' && (winnerNow + 2) % 4 === seat && leads(mine) && !leads(better)) return ' (your partner was already winning)';
  if (!leads(better) && !leads(mine) && power(mine, mode) > power(better, mode)) return ' (this trick was lost anyway, so keep your high card)';
  if (leads(better) && leads(mine) && better.s === mine.s && power(better, mode) < power(mine, mode)) return ` (${last ? 'it also wins this trick' : 'it also takes the lead'} with a lower card)`;
  return '';
}

/**
 * End-of-deal summary from the reviews of that deal and the finished table.
 * @param {{decision: Decision, review: Review}[]} reviewed  reviews that arrived, in order
 * @param {object} s  state at the summary
 * @returns {{counts: {good: number, ok: number, mistake: number}, lines: string[]}}
 */
export function dealReview(reviewed, s) {
  const counts = { good: 0, ok: 0, mistake: 0 };
  for (const r of reviewed) counts[r.review.verdict]++;
  const lines = [];
  if (s.mode === 'cb' && s.bids[0] !== null) {
    const b = s.bids[0], w = s.tricksWon[0];
    lines.push(`You called ${b} and won ${w}: ${w === b ? 'exactly right' : w > b ? `made it with ${w - b} extra` : `missed by ${b - w}`}.`);
  }
  if (s.mode === '29' && s.bidder !== null) {
    const ours = s.bidder % 2 === 0, made = s.teamPts[s.bidder % 2] >= s.bidValue;
    lines.push(`${ours ? (s.bidder === 0 ? 'Your' : 'Your partner’s') : 'The other team’s'} bid of ${s.bidValue} was ${made ? 'made' : 'not made'}.`);
  }
  const worst = reviewed.filter((r) => r.review.verdict === 'mistake').sort((a, b) => (b.review.loss || 0) - (a.review.loss || 0)).slice(0, 3);
  for (const r of worst) lines.push(r.review.text);
  if (!worst.length && reviewed.length) lines.push('No big mistakes this deal.');
  return { counts, lines };
}
