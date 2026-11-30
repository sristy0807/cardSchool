// The UI shell: which screen is showing, navigation, and page-wide listeners.
import { createQuizRun } from '../application/quiz.js';
import { renderHome, renderLevels } from './screens/home.js';
import { renderLesson, renderQuiz } from './screens/quiz.js';
import { renderTable, newTableView } from './screens/table.js';

const SCREENS = { home: renderHome, levels: renderLevels, lesson: renderLesson, quiz: renderQuiz, table: renderTable };

/**
 * @param {object} deps
 * @param {HTMLElement} deps.el
 * @param {object[]} deps.levels
 * @param {Record<string, string>} deps.tableMode  level type → table mode
 * @param {ReturnType<import('../application/progress.js').createProgress>} deps.progress
 * @param {ReturnType<import('../application/saves.js').createSaves>} deps.saves
 * @param {ReturnType<import('../adapters/webAudio.js').createWebAudio>} deps.audio
 * @param {object} deps.music  Jukebox
 * @param {() => number} deps.rand
 * @param {(ui: object, level: object, restore?: object) => object} deps.newSession  game session factory
 */
export function createUI({ el, levels, tableMode, progress, saves, audio, music, rand, newSession }) {
  const ui = {
    el, levels, progress, saves, music, sfx: audio.sfx,
    screen: 'home', cur: null, quiz: null, session: null, tv: newTableView(),
    showSettings: false, resetArm: false, quizAnim: false, quizRenderedAt: 0,
  };

  const endSession = () => { if (ui.session) { ui.session.dispose(); ui.session = null; } };
  /** If a game ever fails, don't leave a frozen table: drop the save and go home.
   *  Only reacts if the failed session is still the current one. */
  const guard = (session, p) => p.catch((e) => {
    console.error('Card School: game stopped', e);
    if (ui.session !== session) return;
    saves.clear();
    endSession();
    ui.go('home');
  });

  ui.render = () => {
    if (ui.screen !== 'table') endSession();
    document.body.className = 'scr-' + ui.screen;
    SCREENS[ui.screen](ui);
  };
  ui.go = (s) => { ui.screen = s; ui.render(); window.scrollTo(0, 0); };
  ui.openLevel = (id) => { ui.cur = levels[id - 1]; endSession(); ui.go('lesson'); };
  ui.quickPlay = (id) => { ui.cur = levels[id - 1]; ui.startLevel(); };
  ui.startLevel = () => {
    const cur = ui.cur;
    if (cur.type === 'quiz') { ui.quiz = createQuizRun(cur, rand); ui.go('quiz'); return; }
    endSession();
    ui.tv = newTableView();
    ui.session = newSession(ui, cur);
    ui.screen = 'table';
    guard(ui.session, ui.session.start());
  };
  ui.resumeGame = () => {
    const sv = saves.load();
    if (!sv) return;
    try {
      const cur = levels[sv.lvl - 1];
      if (tableMode[cur.type] !== sv.state.mode) throw new Error('save does not match level');
      endSession();
      ui.cur = cur;
      ui.tv = newTableView();
      ui.session = newSession(ui, cur, sv);
      ui.go('table');
      guard(ui.session, ui.session.resume());
    } catch (e) {
      saves.clear();
      endSession();
      ui.go('home');
    }
  };
  ui.setAudio = (k) => {
    const on = progress.toggleAudio(k);
    audio.ensure();
    audio.apply(k, on);
    if (k === 'music') on ? music.start() : music.stop();
    ui.render();
  };
  ui.applyTheme = () => {
    const t = progress.data.theme;
    if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
    else delete document.documentElement.dataset.theme;
  };

  /** Card size from the real viewport, so cards fit in portrait and landscape. */
  function sizeCards() {
    const w = innerWidth, h = innerHeight, land = w > h;
    const cw = land ? Math.min(h / (h < 560 ? 7.6 : 8.6), w / 12.5, 88) : Math.min(w / 6.4, h / 11.5, 84);
    document.documentElement.style.setProperty('--cw', Math.max(36, Math.round(cw)) + 'px');
  }

  function listen() {
    addEventListener('resize', sizeCards);
    addEventListener('orientationchange', () => setTimeout(() => { sizeCards(); ui.render(); }, 250));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && ui.showSettings) { ui.showSettings = false; ui.resetArm = false; ui.render(); }
      if (e.key === 'Tab') { // keep focus inside an open dialog
        const dlg = document.querySelector('#setov .modal,#welcome .modal');
        if (!dlg) return;
        const fs = [...dlg.querySelectorAll('button')];
        if (fs.length && !dlg.contains(document.activeElement)) { e.preventDefault(); fs[0].focus(); }
        else if (fs.length) {
          const i = fs.indexOf(document.activeElement);
          if (e.shiftKey && i === 0) { e.preventDefault(); fs[fs.length - 1].focus(); }
          else if (!e.shiftKey && i === fs.length - 1) { e.preventDefault(); fs[0].focus(); }
        }
      }
    });
    // Ignore a ghost tap right after a quiz question appears.
    document.addEventListener('click', (e) => {
      if (e.isTrusted && ui.screen === 'quiz' && ui.quizRenderedAt && Date.now() - ui.quizRenderedAt < 350 && e.target.closest('button,a')) { e.stopPropagation(); e.preventDefault(); }
    }, true);
    // Browsers only allow audio after a user gesture.
    document.addEventListener('pointerdown', (e) => {
      if (audio.ensure() && progress.audio().music && !music.playing) music.start();
      const b = e.target.closest('button');
      if (b && !b.classList.contains('choice') && !b.dataset.audio && !b.dataset.bid && !b.dataset.b29 && !b.dataset.tr) audio.sfx.tap();
    }, true);
    document.addEventListener('click', (e) => { const b = e.target.closest('[data-audio]'); if (b) ui.setAudio(b.dataset.audio); });
  }

  ui.start = () => { listen(); ui.applyTheme(); sizeCards(); ui.render(); };
  return ui;
}
