// Home menu and the level map.
import { isRed } from '../../domain/cards.js';
import { SYM } from '../../domain/notation.js';
import { cardHTML } from '../components/card.js';
import { GEAR, audioBtns, starChip, bindCommon, settingsHTML, bindSettings } from './common.js';
import { APP_VERSION, RELEASES_URL } from '../version.js';

const MODE_NAME = { cb: 'Call Bridge', '29': '29', practice: 'Practice hand' };
const CHAP_SUIT = { Basics: 'C', Tricks: 'D', 'Call Bridge': 'S', 'Twenty-Nine': 'H' };
const CLUB = '♣︎', HEART = '♥︎';

function saveLabel(ui, sv) {
  const g = sv.state, nm = MODE_NAME[g.mode] || ui.levels[sv.lvl - 1].title;
  return g.mode === 'practice' ? nm : `${nm}<br>${g.mode === '29' ? 'Deal' : 'Round'} ${g.round} of ${g.maxRounds}`;
}

function statLine(ui, mode, id) {
  const p = ui.progress.data, m = (p.stats || {})[mode];
  if (id > p.unlocked) return `🔒 Unlocks at level ${id}`;
  return m && m.played ? `Won ${m.won} of ${m.played}` : 'Quick game';
}

function welcomeHTML(ui) {
  const p = ui.progress.data;
  if (p.skill || Object.keys(p.stars).length) return '';
  return `<div class="overlay" id="welcome"><div class="modal welcome" role="dialog" aria-modal="true" aria-labelledby="wh">
    <h2 id="wh">Have you played cards before?</h2>
    <p class="hint">Your progress is saved on this device, so you can stop any time and carry on later.</p>
    <button class="mbtn" data-skill="new"><span>I'm new to cards<br><small>Learn step by step, from the suits up</small></span><span class="suitic">${CLUB}</span></button>
    <button class="mbtn" data-skill="pro"><span>I already play<br><small>Go straight to Call Bridge and 29. Every level stays open if you want a refresher.</small></span><span class="suitic redt">${HEART}</span></button>
  </div></div>`;
}

export function renderHome(ui) {
  const p = ui.progress, data = p.data, levels = ui.levels;
  const sv = ui.saves.load(), pro = data.skill === 'pro', nx = p.nextLevel(levels), started = p.totalStars() > 0, done = Object.keys(data.stars).length;
  const q = (id, mode, name, s) => {
    const locked = id > data.unlocked;
    return `<button class="mbtn" data-q="${id}" ${locked ? 'disabled' : ''}><span><span class="suitic ${isRed(s) ? 'redt' : ''}">${SYM[s]}</span> ${name}</span><small>${statLine(ui, mode, id)}</small></button>`;
  };
  let primary;
  if (sv) primary = `<button class="mbtn play" id="resume">Resume<small>${saveLabel(ui, sv)}</small></button>`;
  else if (pro) primary = `<button class="mbtn play" data-q="8">Play<small>Call Bridge<br>3 rounds vs 3 bots</small></button>`;
  else primary = `<button class="mbtn play" id="play">${started ? 'Continue' : 'Play'}<small>Level ${nx.id}<br>${nx.title}</small></button>`;
  ui.el.innerHTML = `<div class="menu">
    <div class="menubar">${starChip(ui)}<span class="grow"></span>${audioBtns(ui)}<button class="btn icon" id="settings" aria-label="Settings">${GEAR}</button></div>
    <div class="menumain">
      <div class="brand">
        <div class="fan">${[{ r: 11, s: 'S' }, { r: 9, s: 'H' }, { r: 14, s: 'D' }, { r: 13, s: 'C' }, { r: 2, s: 'S' }].map((c, i) => cardHTML(c, { attr: `style="transform:rotate(${(i - 2) * 13}deg) translateY(${Math.abs(i - 2) * 6}px)"` })).join('')}</div>
        <h1 class="logo">Card <span>School</span></h1>
        <p class="tag"><span class="bn">তাসের পাঠশালা</span>From your first card to Call Bridge and 29</p>
      </div>
      <div class="menubtns">
        <div class="seg modes" data-since="1.3" role="group" aria-label="Game mode"><button data-gmode="solo" aria-pressed="${!data.coach}">Without coach</button><button data-gmode="coach" aria-pressed="${!!data.coach}">With coach</button></div>
        ${data.coach ? '<p class="modenote" data-since="1.3">The coach runs on your computer (<code>npm run coach</code>). You play; after each call, bid or card it tells you how good it was and what would have been better.</p>' : ''}
        ${primary}
        <div class="quick">${q(8, 'cb', 'Call Bridge', 'S')}${q(10, '29', '29', 'H')}</div>
        <button class="mbtn" id="levels">${pro ? 'Lessons' : 'Levels'}<small>${done} of ${levels.length} cleared</small></button>
      </div>
      <p class="ver" data-since="1.3">Version ${APP_VERSION} · <a href="${RELEASES_URL}" target="_blank" rel="noopener">all versions</a></p>
    </div></div>${welcomeHTML(ui)}${settingsHTML(ui)}`;
  const on = (id, f) => { const e = document.getElementById(id); if (e) e.onclick = f; };
  on('play', () => ui.openLevel(nx.id));
  on('resume', ui.resumeGame);
  on('levels', () => ui.go('levels'));
  ui.el.querySelectorAll('[data-q]').forEach((b) => (b.onclick = () => ui.quickPlay(+b.dataset.q)));
  ui.el.querySelectorAll('[data-gmode]').forEach((b) => (b.onclick = () => { p.setCoach(b.dataset.gmode === 'coach'); ui.render(); }));
  ui.el.querySelectorAll('[data-skill]').forEach((b) => (b.onclick = () => {
    p.setSkill(b.dataset.skill);
    if (b.dataset.skill === 'new') ui.openLevel(1); else ui.render();
  }));
  bindSettings(ui);
}

export function renderLevels(ui) {
  const p = ui.progress, data = p.data, levels = ui.levels;
  const groups = [...new Set(levels.map((l) => l.group))], nx = p.nextLevel(levels);
  ui.el.innerHTML = `<div class="topbar"><button class="btn" data-act="menu" aria-label="Back to menu">←<span class="backlbl"> Menu</span></button><span class="grow"><b style="font:700 22px Outfit,sans-serif">Levels</b></span>${starChip(ui)}<button class="btn icon" id="settings" aria-label="Settings">${GEAR}</button></div>
    ${groups.map((g) => {
      const ls = levels.filter((l) => l.group === g), s = CHAP_SUIT[g] || 'S', got = ls.reduce((a, l) => a + (data.stars[l.id] || 0), 0);
      return `<section class="chapter"><h2 class="chap"><span class="suitic ${isRed(s) ? 'red' : ''}">${SYM[s]}</span>${g}<small>★ ${got} / ${ls.length * 3}</small></h2>
      <div class="track" style="--k:${ls.length}">${ls.map((L) => {
        const locked = L.id > data.unlocked, st = data.stars[L.id] || 0, state = locked ? 'locked' : L.id === nx.id && !st ? 'now' : st ? 'done' : 'open';
        return `<button class="node ${state}" ${locked ? 'disabled' : ''} data-lvl="${L.id}" aria-label="Level ${L.id}: ${L.title}${locked ? ', locked' : ''}"><span class="disc">${locked ? '🔒' : L.id}</span><span class="nt">${L.title}</span><span class="stars">${'★'.repeat(st)}${'☆'.repeat(3 - st)}</span></button>`;
      }).join('')}</div></section>`;
    }).join('')}
    ${settingsHTML(ui)}`;
  bindCommon(ui);
  bindSettings(ui);
  ui.el.querySelectorAll('[data-lvl]').forEach((b) => (b.onclick = () => ui.openLevel(+b.dataset.lvl)));
}
