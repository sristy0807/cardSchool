// Use case: play one table level (practice hand, Call Bridge or 29).
// Drives the turn loop: asks bots for moves, waits between steps, plays effects, saves when the
// game waits for you. All rules come from the domain; all output goes through ports.
import { newGame, reduce, pending, legalMoves, isLegal, illegalReason, canReveal, bidOptions, onYourSide } from '../domain/games/game.js';
import { deck52, deck32 } from '../domain/cards.js';
import { shuffle, rnd } from '../domain/random.js';
import { estimateTricks, maxBid29, bestSuit29 } from '../domain/handEval.js';
import { publicPosition, roundTricks } from '../domain/analysis/position.js';
import { isLevelDone, tableStars } from './rewards.js';
import { dealReview } from './coach.js';

/** Pauses (ms) between steps, as in v1.0. */
export const TIMING = Object.freeze({ call: 600, bid: 650, trump: 800, play: 700, resolve: 650, showWinner: 1000, endDeal: 700 });

const DEALS = new Set(['START_DEAL', 'NEXT_ROUND', 'CHOOSE_TRUMP']);
const HUMAN = 0;

/**
 * @param {object} deps
 * @param {{id: number, mode: 'practice'|'cb'|'29'}} deps.level
 * @param {import('./ports.js').RandPort} deps.rand
 * @param {import('./ports.js').SchedulerPort} deps.scheduler
 * @param {import('./ports.js').TablePresenter} deps.presenter
 * @param {import('./ports.js').Narrator} deps.narrator
 * @param {ReturnType<import('./saves.js').createSaves>} deps.saves
 * @param {ReturnType<import('./progress.js').createProgress>} deps.progress
 * @param {import('./ports.js').MoveLogPort} deps.moveLog
 * @param {import('./ports.js').ClockPort} deps.now
 * @param {import('../domain/bots/heuristic.js').Strategy[]} deps.bots  strategy per seat (seat 0 unused)
 * @param {{state: object, notes: object}} [deps.restore]  a saved game to continue
 * @param {import('./ports.js').CoachPort | null} [deps.coach]  coach mode: each of your decisions is reviewed after you make it
 */
export function createGameSession({ level, rand, scheduler, presenter, narrator, saves, progress, moveLog, now, bots, restore, coach = null }) {
  let state = restore ? restore.state : newGame(level.mode, { dealer: rnd(rand, 4) });
  const notes = restore ? { msg: '', explain: '', ...restore.notes } : { msg: '', explain: '' };
  let dealing = false, alive = true, running = false;
  const wait = (ms) => scheduler.wait(ms);
  // coach mode: public history of this session (for this round's tricks) and the reviews of this deal
  const history = [];
  let reviews = [], dealNo = 0, reviewId = 0;

  function dispatch(action, { render = true } = {}) {
    const r = reduce(state, action);
    state = r.state;
    moveLog.record({ at: now(), level: level.id, round: state.round, action });
    if (coach) { const { deck, ...publicAction } = action; history.push({ round: state.round, action: publicAction }); }
    for (const e of r.events) { const n = narrator.narrate(e, state); if (n) Object.assign(notes, n); }
    presenter.events(r.events, JSON.parse(JSON.stringify(state)));
    if (render) presenter.render();
    return r.events;
  }

  /** Apply an action; when it deals cards, play the deal and wait for it. */
  async function act(action) {
    const deals = DEALS.has(action.type);
    if (deals) dealing = true;
    if (action.type === 'START_DEAL' || action.type === 'NEXT_ROUND') { dealNo++; reviews = []; }
    const events = dispatch(action);
    if (deals) {
      const d = events.find((e) => e.type === 'dealStarted' || e.type === 'dealt');
      await wait(presenter.effect('deal', { perSeat: d.perSeat }));
      dealing = false;
    }
  }

  /** Coach mode: what you can see right now (call before your decision). */
  const positionNow = () => publicPosition(state, HUMAN, roundTricks(history, state.round));

  /** Coach mode: send a decision you just made for review (from the position before it).
   *  When a review arrives, earlier failed ones of this deal are sent again (the coach is back). */
  function review(entry) {
    const deal = dealNo;
    entry.status = 'loading';
    entry.busy = false;
    coach.review(entry.position, entry.decision).then(
      (r) => {
        if (!alive || deal !== dealNo) return;
        entry.status = 'ready'; entry.review = r; entry.error = undefined;
        for (const e of reviews) if (e.status === 'offline') review(e);
        presenter.render();
      },
      (e) => {
        if (!alive || deal !== dealNo) return;
        entry.status = 'offline'; entry.busy = !!(e && e.busy); entry.error = String((e && e.message) || e);
        presenter.render();
      },
    );
  }

  /** Coach mode: run a decision, then have it reviewed. */
  async function decide(decision, run) {
    const entry = coach ? { id: ++reviewId, decision, position: positionNow() } : null;
    await run(() => { if (entry) { reviews.push(entry); review(entry); } });
  }

  function persist() {
    if (isLevelDone(state)) saves.clear();
    else saves.save({ lvl: level.id, state, notes });
  }

  function dealEnded() {
    const done = isLevelDone(state), stars = tableStars(state);
    if (done) {
      progress.complete(level.id, stars);
      if (state.mode !== 'practice') progress.recordResult(state.mode, stars === 3);
    }
    persist();
    presenter.effect('dealEnded', { done, stars });
  }

  /** Run bots and table steps until the game waits for you (or the deal ends). */
  async function run() {
    if (running) return;
    running = true;
    try {
      while (alive) {
        const p = pending(state);
        if (p.kind === 'resolve') {
          await wait(TIMING.resolve); if (!alive) return;
          dispatch({ type: 'RESOLVE_TRICK' });
          const w = state.won;
          presenter.effect('trickWon', { winner: w, mine: onYourSide(state, w) });
          await wait(TIMING.showWinner); if (!alive) return;
          await wait(presenter.effect('collect', { winner: w })); if (!alive) return;
          dispatch({ type: 'CLEAR_TRICK' }, { render: false });
          presenter.effect('trickCleared', { winner: w });
          continue;
        }
        if (p.kind === 'clear') { dispatch({ type: 'CLEAR_TRICK' }); continue; }
        if (p.kind === 'endDeal') {
          await wait(TIMING.endDeal); if (!alive) return;
          dispatch({ type: 'END_DEAL' });
          dealEnded();
          return;
        }
        if (p.kind === 'summary' || p.kind === 'deal') { presenter.render(); persist(); return; }
        if (p.seat === HUMAN) { presenter.render(); persist(); return; }
        await wait(TIMING[p.kind]); if (!alive) return;
        let a;
        do { a = bots[p.seat].decide(state, p.seat, p.kind, rand); await act(a); } while (alive && a.type === 'REVEAL');
      }
    } finally {
      running = false;
    }
  }

  const idle = () => alive && !running && !dealing;
  const yourTurn = (kind) => { const p = pending(state); return idle() && p.kind === kind && p.seat === HUMAN; };
  /** Your decision: apply it, have it reviewed (coach mode), then let the bots play on. */
  const human = async (kind, action, decision) => {
    if (!yourTurn(kind)) return false;
    await decide(decision, async (reviewIt) => { await act(action); reviewIt(); await run(); });
    return true;
  };

  return {
    /** Start the level: clears any old save, deals, runs. */
    async start() { saves.clear(); await act({ type: 'START_DEAL', deck: newDeck() }); await run(); },
    /** Continue a restored game. */
    resume: () => run(),
    dispose() { alive = false; },

    call: (n) => human('call', { type: 'CALL', seat: HUMAN, n }, { kind: 'call', tricks: n }),
    bid: (value) => human('bid', { type: 'BID', seat: HUMAN, value }, { kind: 'bid', bid: value }),
    pass: () => human('bid', { type: 'PASS', seat: HUMAN }, { kind: 'bid', bid: 'pass' }),
    chooseTrump: (suit) => human('trump', { type: 'CHOOSE_TRUMP', seat: HUMAN, suit }, { kind: 'trump', suit }),
    /** Play the card at this index of your hand. Illegal cards are refused with a reason. */
    async play(i) {
      if (!yourTurn('play') || state.trick.length >= 4) return false;
      const c = state.hands[HUMAN][i];
      if (!c) return false;
      if (!isLegal(state, HUMAN, c)) {
        notes.msg = narrator.illegal(illegalReason(state, HUMAN));
        presenter.effect('illegal', { index: i });
        persist(); // the save keeps the latest message, as v1.0 did
        return false;
      }
      await decide({ kind: 'play', card: { s: c.s, r: c.r } }, async (reviewIt) => { await act({ type: 'PLAY', seat: HUMAN, card: c }); reviewIt(); await run(); });
      return true;
    },
    reveal() {
      if (!idle() || !canReveal(state, HUMAN)) return false;
      dispatch({ type: 'REVEAL', seat: HUMAN });
      persist();
      return true;
    },
    /** Coach mode: send failed reviews again (e.g. after starting the coach server). */
    retryCoach() { for (const e of reviews) if (e.status === 'offline') review(e); presenter.render(); },
    async nextRound() {
      if (!idle() || state.phase !== 'summary' || isLevelDone(state)) return false;
      await act({ type: 'NEXT_ROUND', deck: newDeck() });
      await run();
      return true;
    },

    /** Read model for the table screen: a copy, so the screen cannot change the game. */
    view() {
      const p = pending(state), h = state.hands[HUMAN];
      const myTurn = !dealing && state.phase === 'play' && state.turn === HUMAN && state.trick.length < 4;
      return {
        state: JSON.parse(JSON.stringify(state)), notes: { ...notes }, dealing, myTurn,
        humanKind: !dealing && p.seat === HUMAN ? p.kind : null,
        /** Seat whose call, bid or card the table is waiting for (highlighted). */
        turnSeat: ['call', 'bid', 'play'].includes(p.kind) ? p.seat : null,
        /** Seats on your side (you; plus North in 29), for winner highlights. */
        mySide: [0, 1, 2, 3].map((seat) => onYourSide(state, seat)),
        legal: myTurn ? legalMoves(state, HUMAN).map((c) => ({ ...c })) : [],
        canReveal: canReveal(state, HUMAN),
        bidOptions: state.phase === 'bid' && state.mode === '29' ? bidOptions(state) : [],
        hints: { call: estimateTricks(h), maxBid: maxBid29(h), bestSuit: bestSuit29(h) },
        done: isLevelDone(state),
        stars: tableStars(state),
        /** Coach mode only: the review of your last decision, how many are still coming, whether
         *  the last one failed (offline or busy), how many failed, and at the end of a deal the
         *  coach's summary of it. */
        coach: coach ? coachView() : null,
      };
    },
  };

  function coachView() {
    const pub = (e) => ({ id: e.id, decision: e.decision, status: e.status, review: e.review, error: e.error });
    const last = reviews.length ? pub(reviews[reviews.length - 1]) : null;
    const done = reviews.filter((e) => e.status === 'ready');
    const lastEntry = reviews[reviews.length - 1];
    return {
      last,
      pending: reviews.filter((e) => e.status === 'loading').length,
      offline: !!lastEntry && lastEntry.status === 'offline',
      busy: !!lastEntry && lastEntry.status === 'offline' && lastEntry.busy,
      failed: reviews.filter((e) => e.status === 'offline').length,
      summary: state.phase === 'summary' ? dealReview(done.map((e) => ({ decision: e.decision, review: e.review })), state) : null,
    };
  }

  function newDeck() { return shuffle(rand, level.mode === '29' ? deck32() : deck52()); }
}
