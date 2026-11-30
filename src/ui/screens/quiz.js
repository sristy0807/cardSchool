// Lesson page, quiz questions and the quiz result.
import { isRed } from '../../domain/cards.js';
import { SYM, SNAME, BN } from '../../domain/notation.js';
import { cardHTML, C, row, starsHTML } from '../components/card.js';
import { burst, floatText, cssv } from '../components/effects.js';
import { topbar, bindCommon } from './common.js';

export const lessonHTML = (level) => level.lesson({ C, row });

export function renderLesson(ui) {
  ui.el.innerHTML = `${topbar(ui)}<div class="panel lesson"><h2>${ui.cur.title}</h2>${lessonHTML(ui.cur)}</div>
    <button class="primary" id="start">${ui.cur.type === 'quiz' ? 'Start practice' : 'Deal the cards'} →</button>`;
  bindCommon(ui);
  document.getElementById('start').onclick = ui.startLevel;
}

export const choiceHTML = (c) => {
  if (c.kind === 'card') return cardHTML(c.card) + (c.label ? `<div class="clabel">${c.label}</div>` : '');
  if (c.kind === 'suit') return c.style === 'full'
    ? `<span class="${isRed(c.suit) ? 'redt' : ''}">${SYM[c.suit]}</span> ${SNAME[c.suit]} <span class="bn">${BN[c.suit]}</span>`
    : `${SYM[c.suit]} ${SNAME[c.suit]}`;
  return c.text;
};

export const showHTML = (sh) => {
  if (!sh) return '';
  const cards = sh.cards.map((c) => cardHTML(c)).join('');
  if (sh.label) return `<div><div class="lbl">${sh.label}</div>${cards}</div>`;
  if (sh.row) return `<div class="crow">${cards}</div>`;
  return cards;
};

const PRAISE = ['Correct!', 'Nice one!', 'Spot on!', 'Well done!'];

export function renderQuiz(ui) {
  ui.quizRenderedAt = Date.now();
  const run = ui.quiz, Q = run.state;
  if (Q.done) return renderResult(ui);
  const q = Q.q;
  const dots = Array.from({ length: Q.n }, (_, i) => `<span class="dot ${i < Q.i ? (Q.hist[i] ? 'g' : 'r') : i === Q.i ? 'now' : ''}"></span>`).join('');
  ui.el.innerHTML = `${topbar(ui, `<div class="dots">${dots}</div>`)}<div class="panel ${ui.quizAnim ? (Q.lastOk ? 'flash-good' : 'flash-bad') : ''}" style="${Q.answered ? 'animation-name:' + (ui.quizAnim ? '' : 'none') : ''}">
    <p class="prompt">${q.prompt}</p>${q.show ? `<div class="show">${showHTML(q.show)}</div>` : ''}
    <div class="choices ${q.cards ? 'cardrow' : ''}">${q.choices.map((c, i) => `<button class="choice ${Q.answered ? (c.ok ? 'right' : Q.pick === i ? 'wrong' : 'dim') : ''} ${ui.quizAnim && Q.pick === i ? (Q.lastOk ? 'pop' : 'shake') : ''}" ${Q.answered ? 'disabled' : ''} data-i="${i}">${choiceHTML(c)}</button>`).join('')}</div>
    ${Q.answered ? `<div class="explain ${Q.lastOk ? 'ok' : 'no'}"><span class="ic">${Q.lastOk ? '✓' : '✕'}</span><div><b>${Q.lastOk ? PRAISE[Math.floor(Math.random() * PRAISE.length)] : 'Not quite.'}</b> ${q.explain}</div></div><button class="primary" id="next">${Q.i + 1 < Q.n ? 'Next' : 'See result'} →</button>` : ''}
    <button class="link" data-act="lesson">Read the lesson again</button></div>`;
  bindCommon(ui);
  ui.el.querySelectorAll('.choice').forEach((b) => (b.onclick = () => {
    const i = +b.dataset.i, ok = run.answer(i);
    if (ok === null) return;
    ok ? ui.sfx.right() : ui.sfx.wrong();
    ui.quizAnim = true; ui.render(); ui.quizAnim = false;
    const el = ui.el.querySelector(`.choice[data-i="${i}"]`);
    if (ok) { burst(el, null, 26); floatText(el, '+1', cssv('--good')); } else floatText(el, '✕', cssv('--bad'));
  }));
  const n = document.getElementById('next');
  if (n) n.onclick = () => { run.next(); ui.render(); };
  ui.el.querySelector('[data-act=lesson]').onclick = () => ui.go('lesson');
}

function renderResult(ui) {
  const run = ui.quiz, Q = run.state, cur = ui.cur, { pass, stars } = run.result();
  if (pass) ui.progress.complete(cur.id, stars);
  if (!Q.sounded) { Q.sounded = true; pass ? ui.sfx.win() : ui.sfx.lose(); }
  const hasNext = cur.id < ui.levels.length;
  ui.el.innerHTML = `${topbar(ui)}<div class="panel" style="text-align:center"><h2>${pass ? 'Level passed!' : 'Almost there'}</h2>
    <p>You got <b>${Q.correct}</b> of ${Q.n} right.${pass ? '' : ` You need ${cur.pass} to pass.`}</p>
    ${pass ? starsHTML(stars) : ''}
    <div class="actions">${pass && hasNext ? `<button class="primary" id="nx">Next level →</button>` : ''}<button class="btn" id="again">Try again</button><button class="btn" data-act="home">All levels</button></div></div>`;
  bindCommon(ui);
  const nx = document.getElementById('nx');
  if (nx) nx.onclick = () => ui.openLevel(cur.id + 1);
  document.getElementById('again').onclick = ui.startLevel;
  if (pass) { const st = ui.el.querySelector('.bigstars'); setTimeout(() => burst(st, null, 40), 250); }
}
