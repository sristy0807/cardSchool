// The card table: seats, trick, your hand, call/bid/trump buttons, round summary.
// Also the TablePresenter the game session talks to (render, sounds, effects).
import { SUITS, isRed, sameCard } from '../../domain/cards.js';
import { SYM, SNAME, SEATN, fmt } from '../../domain/notation.js';
import { callBridgeRank } from '../../application/rewards.js';
import { dealOutcome, CALL_RANGE } from '../../domain/games/game.js';
import { cardHTML, starsHTML } from '../components/card.js';
import { esc } from '../components/escape.js';
import { burst, floatText, cssv, collectAnim, dealAnim } from '../components/effects.js';
import { topbar, bindCommon } from './common.js';
import { lessonHTML } from './quiz.js';

const SPADE = '♠︎';
const seatEl = (ui) => (p) => ui.el.querySelector(p === 0 ? '.youbar .seat' : '.board .s' + p);

/** Screen-only state of the table (not part of the game). */
export const newTableView = () => ({ gotSeat: -1, warn: false, shakeIdx: -1, showRules: false, focus: null, rulesScroll: 0 });

/** @returns {import('../../application/ports.js').TablePresenter} */
export function createTablePresenter(ui) {
  const tv = () => ui.tv, onTable = () => ui.screen === 'table';
  return {
    render() { if (onTable()) ui.render(); },
    events(events) {
      for (const e of events) {
        if (e.type === 'played') ui.sfx.card();
        else if ((e.type === 'called' || e.type === 'bid' || e.type === 'passed') && e.seat === 0) ui.sfx.bid();
        else if (e.type === 'trumpChosen' && e.seat === 0) ui.sfx.reveal();
        else if (e.type === 'revealed') ui.sfx.reveal();
      }
    },
    effect(name, d = {}) {
      if (!onTable()) return 0;
      switch (name) {
        case 'deal': ui.sfx.deal(d.perSeat * 4); return dealAnim(ui.el, seatEl(ui), d.perSeat);
        case 'trickWon': {
          ui.sfx.trick(d.mine);
          if (d.mine) { const el = ui.el.querySelector('.slot.win'); burst(el, null, 18); floatText(el, d.winner === 0 ? '+1 trick' : 'Team +1', cssv('--good')); }
          return 0;
        }
        case 'collect': ui.sfx.collect(); return collectAnim(ui.el, seatEl(ui), d.winner);
        case 'trickCleared': tv().gotSeat = d.winner; ui.render(); tv().gotSeat = -1; return 0;
        case 'illegal': ui.sfx.illegal(); tv().warn = true; tv().shakeIdx = d.index; ui.render(); tv().warn = false; tv().shakeIdx = -1; return 0;
        case 'dealEnded':
          d.done ? (d.stars >= 2 ? ui.sfx.win() : ui.sfx.lose()) : ui.sfx.round();
          if (d.done && d.stars >= 2) setTimeout(() => burst(ui.el.querySelector('.bigstars'), null, 40), 300);
          return 0;
        default: return 0;
      }
    },
  };
}

const VERDICT = { good: 'Good', ok: 'Okay', mistake: 'Mistake' };
const decisionText = (d) => (d.kind === 'call' ? `your call of ${d.tricks}` : d.kind === 'bid' ? (d.bid === 'pass' ? 'your pass' : `your bid of ${d.bid}`)
  : d.kind === 'trump' ? 'your trump choice' : 'your last card');

/** Coach mode panel: the review of your last decision (the coach never advises beforehand). */
function coachHTML(c) {
  const tag = '<span class="coachtag">Coach</span>';
  if (c.busy) {
    return `<div class="coachbar off" data-since="1.3" role="status">${tag}<span>The coach is busy with other reviews.</span><button class="btn" id="coachretry">Retry</button></div>`;
  }
  if (c.offline) {
    return `<div class="coachbar off" data-since="1.3" role="status">${tag}<span>Coach is offline. Start it on this computer with <code>npm run coach</code> (if the browser asks to access this device, choose Allow), then</span><button class="btn" id="coachretry">Retry</button></div>`;
  }
  const e = c.last;
  if (!e) return `<div class="coachbar" data-since="1.3">${tag}<span>Make your move: the coach reviews it afterwards.</span></div>`;
  if (e.status !== 'ready') return `<div class="coachbar" data-since="1.3" role="status">${tag}<span>Reviewing ${esc(decisionText(e.decision))}…</span></div>`;
  const r = e.review;
  return `<div class="coachbar ready v-${esc(r.verdict)}" data-since="1.3" role="status">${tag}<span class="verdict">${VERDICT[r.verdict] || ''}</span><span>${esc(r.text)}</span></div>`;
}

/** Coach mode: the coach's review of the deal, shown in the summary. */
function coachSummaryHTML(c) {
  if (!c || !c.summary) return '';
  const { counts, lines } = c.summary;
  const tally = `${counts.good} good · ${counts.ok} okay · ${counts.mistake} mistake${counts.mistake === 1 ? '' : 's'}${c.pending ? ` · ${c.pending} still being reviewed` : ''}${c.failed ? ` · ${c.failed} not reviewed (coach offline)` : ''}`;
  return `<div class="coachsum" data-since="1.3"><h3><span class="coachtag">Coach</span> Review of this deal</h3><p class="tally">${tally}</p>${lines.length ? `<ul>${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}</div>`;
}

function summaryHTML(v) {
  const g = v.state;
  if (g.mode === 'practice') {
    const t = g.tricksWon[0];
    return `<h2>Hand complete!</h2><p>You won <b>${t}</b> of 13 tricks.</p><table><tr><th>Player</th><th>Tricks</th></tr>${[0, 1, 2, 3].map((p) => `<tr><td>${SEATN[p]}</td><td>${g.tricksWon[p]}</td></tr>`).join('')}</table>`;
  }
  if (g.mode === 'cb') {
    const rs = dealOutcome(g).round10;
    let html = `<h2>Round ${g.round} of ${g.maxRounds}</h2><table><tr><th>Player</th><th>Call</th><th>Won</th><th>Round</th><th>Total</th></tr>${[0, 1, 2, 3].map((p) => `<tr><td>${SEATN[p]}</td><td>${g.bids[p]}</td><td>${g.tricksWon[p]}</td><td>${fmt(rs[p] / 10)}</td><td><b>${fmt(g.scores10[p] / 10)}</b></td></tr>`).join('')}</table>
      <p>${g.tricksWon[0] >= g.bids[0] ? `You made your call of ${g.bids[0]}. ` : `You called ${g.bids[0]} but won ${g.tricksWon[0]}, so you lose ${g.bids[0]}. `}</p>`;
    if (v.done) { const rank = callBridgeRank(g); html += `<p><b>${rank === 1 ? 'You win the game!' : `You finished #${rank}.`}</b></p>`; }
    return html;
  }
  const { bidTeam: bt, made } = dealOutcome(g), team = (t) => (t === 0 ? 'You + North' : 'West + East');
  let html = `<h2>Deal ${g.round} of ${g.maxRounds}</h2><p>${SEATN[g.bidder]} bid <b>${g.bidValue}</b> with trump ${SYM[g.trump]} ${SNAME[g.trump]}.</p>
      <table><tr><th>Team</th><th>Points</th><th>Game score</th></tr><tr><td>${team(0)}</td><td>${g.teamPts[0]}</td><td><b>${fmt(g.game[0])}</b></td></tr><tr><td>${team(1)}</td><td>${g.teamPts[1]}</td><td><b>${fmt(g.game[1])}</b></td></tr></table>
      <p>${team(bt)} ${made ? `collected ${g.teamPts[bt]} ≥ ${g.bidValue}: <b>+1</b> game point.` : `needed ${g.bidValue} but got ${g.teamPts[bt]}: <b>−1</b> game point.`}</p>`;
  if (v.done) { const d = g.game[0] - g.game[1]; html += `<p><b>${d > 0 ? 'Your team wins!' : d === 0 ? 'It’s a draw.' : 'West + East win this time.'}</b></p>`; }
  return html;
}

export function renderTable(ui) {
  const session = ui.session;
  if (!session) return;
  const v = session.view(), g = v.state, tv = ui.tv, cur = ui.cur, app = ui.el;
  { const rm = app.querySelector('.modal.lesson'); tv.rulesScroll = rm ? rm.scrollTop : 0; }
  const { myTurn, legal: L } = v;
  const turnOf = (p) => v.turnSeat === p;
  const sub = (p) => (g.mode === 'cb' ? `Call ${g.bids[p] ?? '–'} · Won ${g.tricksWon[p]}`
    : g.mode === '29' && g.phase === 'bid' ? (g.auction.passed[p] ? 'passed' : g.auction.holder === p ? `bid ${g.auction.high}` : '&nbsp;')
    : `Tricks ${g.tricksWon[p]}`);
  const seat = (p) => `<div class="seat s${p} ${turnOf(p) ? 'turn' : ''} ${tv.gotSeat === p ? 'got' : ''}"><div class="sname">${SEATN[p]}${g.mode === '29' && p === 2 ? ' <span class="pt">partner</span>' : ''}${g.mode === '29' && g.bidder === p ? ` <span class="pt bidtag">bid ${g.bidValue}</span>` : ''}</div>${p ? `<div class="sub2">🂠 ${g.hands[p].length}</div>` : ''}<div>${sub(p)}</div></div>`;

  let trumpTxt;
  if (g.mode !== '29') trumpTxt = `<span class="trumpchip">${SPADE}</span> always`;
  else if (g.trumpRevealed && g.trump) trumpTxt = `<span class="trumpchip ${isRed(g.trump) ? 'red' : ''}">${SYM[g.trump]}</span> revealed`;
  else if (g.trump && g.bidder === 0) trumpTxt = `<span class="trumpchip ${isRed(g.trump) ? 'red' : ''}">${SYM[g.trump]}</span> secret — only you know`;
  else trumpTxt = g.phase === 'bid' ? 'not chosen yet' : 'hidden';
  let info = `<span>Trump: <b>${trumpTxt}</b></span>`;
  if (g.mode === 'cb') info += `<span>Round <b>${g.round}/${g.maxRounds}</b></span><span>Totals: ${[0, 1, 2, 3].map((p) => `${SEATN[p]} <b>${fmt(g.scores10[p] / 10)}</b>`).join(' · ')}</span>`;
  if (g.mode === '29') info += `<span>Deal <b>${g.round}/${g.maxRounds}</b></span><span>Points — You+North <b>${g.teamPts[0]}</b> · West+East <b>${g.teamPts[1]}</b></span><span>Game <b>${fmt(g.game[0])} : ${fmt(g.game[1])}</b></span>`;

  let actions = '';
  if (v.humanKind === 'call') {
    const est = v.hints.call;
    const calls = Array.from({ length: CALL_RANGE.max - CALL_RANGE.min + 1 }, (_, i) => CALL_RANGE.min + i);
    actions = `${calls.map((n) => `<button class="${n === est ? 'primary' : 'btn'}" data-bid="${n}">${n}</button>`).join('')}<div class="hint">Your call: how many tricks will you win? Suggested: <b>${est}</b> (Aces, Kings with company, extra spades).</div>`;
  }
  if (v.humanKind === 'bid') {
    const a = g.auction, nx = v.bidOptions[0], mx = v.hints.maxBid;
    actions = `${v.bidOptions.map((b) => `<button class="btn" data-b29="${b}">Bid ${b}</button>`).join('')}<button class="btn" data-b29="pass">Pass</button>
      <div class="hint">${a.holder !== null ? `Highest bid: ${a.high} by ${SEATN[a.holder]}. ` : ''}${mx >= nx ? `Your 4 cards look good for up to about <b>${mx}</b>.` : 'Your 4 cards look weak — passing is sensible.'} Strong hands have the J or 9 with other cards of the same suit.</div>`;
  }
  if (v.humanKind === 'trump') {
    actions = `${SUITS.map((s) => `<button class="btn" data-tr="${s}"><span class="${isRed(s) ? 'redt' : ''}">${SYM[s]}</span> ${SNAME[s]}</button>`).join('')}<div class="hint">Suggested: ${SYM[v.hints.bestSuit]} — your strongest suit among these 4 cards.</div>`;
  }
  if (v.canReveal) actions = `<button class="primary" id="reveal">Reveal trump</button><div class="hint">You have no ${SNAME[g.trick[0].c.s]}. Reveal trump (then you must play one if you have it), or just discard any card.</div>`;

  const trick = g.trick.map((t, i) => `<div class="slot slot${t.p} ${g.won === t.p ? 'win' + (v.mySide[t.p] ? ' mine' : '') : ''} ${i === 0 ? 'lead' : ''}">${cardHTML(t.c)}</div>`).join('');
  const hand = g.hands[0].map((c, i) => cardHTML(c, { attr: `data-c="${i}"`, cls: (myTurn ? (L.some((x) => sameCard(x, c)) ? 'ok' : 'no') : '') + (tv.shakeIdx === i ? ' shake' : '') })).join('');
  const msg = v.notes.msg || (myTurn ? (g.trick.length ? 'Your turn — play a glowing card.' : 'Your lead — play any card.') : '&nbsp;');
  const summary = g.phase === 'summary'
    ? `<div class="overlay"><div class="modal">${summaryHTML(v)}${v.done ? starsHTML(v.stars) : ''}${coachSummaryHTML(v.coach)}<div class="actions">${v.done ? `${cur.id < ui.levels.length ? '<button class="primary" id="nxl">Next level →</button>' : ''}<button class="btn" id="again">Play again</button><button class="btn" data-act="home">All levels</button>` : `<button class="primary" id="nr">Next ${g.mode === '29' ? 'deal' : 'round'} →</button>`}</div></div></div>`
    : '';

  app.innerHTML = `<div class="tbl">${topbar(ui, `<button class="btn" id="rules">Rules</button>`)}<div class="info">${info}</div>
    <div class="board">${seat(2)}${seat(1)}<div class="center">${trick}</div>${seat(3)}</div>
    <div class="status"><div class="msg ${tv.warn ? 'warn' : ''}">${msg}</div>
    <div class="explainbar">${v.notes.explain}</div>${v.coach ? coachHTML(v.coach) : ''}</div>
    <div class="actions ${g.phase === 'play' ? 'inplay' : ''}">${actions}</div>
    <div class="mine"><div class="youbar">${seat(0)}</div>
    <div class="hand" style="--n:${g.hands[0].length}">${hand}</div></div></div>
    ${summary}
    ${tv.showRules ? `<div class="overlay"><div class="modal lesson"><h2>${cur.title}</h2>${lessonHTML(cur)}<button class="primary" id="closer">Back to the table</button></div></div>` : ''}`;

  { const rm = app.querySelector('.modal.lesson'); if (rm && tv.rulesScroll) rm.scrollTop = tv.rulesScroll; }
  bindCommon(ui);
  app.querySelectorAll('[data-c]').forEach((e) => {
    e.onclick = () => session.play(+e.dataset.c);
    if (e.classList.contains('ok')) {
      e.tabIndex = 0;
      e.setAttribute('role', 'button');
      e.onkeydown = (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); tv.focus = +e.dataset.c; session.play(+e.dataset.c); } };
    }
  });
  if (tv.focus != null) { const f = app.querySelector('.hand [tabindex="0"]'); if (f) f.focus({ preventScroll: true }); tv.focus = null; }
  app.querySelectorAll('[data-bid]').forEach((e) => (e.onclick = () => session.call(+e.dataset.bid)));
  app.querySelectorAll('[data-b29]').forEach((e) => (e.onclick = () => (e.dataset.b29 === 'pass' ? session.pass() : session.bid(+e.dataset.b29))));
  app.querySelectorAll('[data-tr]').forEach((e) => (e.onclick = () => session.chooseTrump(e.dataset.tr)));
  const on = (id, f) => { const e = document.getElementById(id); if (e) e.onclick = f; };
  on('reveal', () => session.reveal());
  on('coachretry', () => session.retryCoach());
  on('nr', () => session.nextRound());
  on('again', ui.startLevel);
  on('nxl', () => ui.openLevel(cur.id + 1));
  on('rules', () => { tv.showRules = true; ui.render(); });
  on('closer', () => { tv.showRules = false; ui.render(); });
}
