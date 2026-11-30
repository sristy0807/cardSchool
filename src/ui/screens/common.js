// Pieces shared by several screens: top bar, star chip, audio buttons, settings dialog.
import { APP_VERSION, RELEASES_URL } from '../version.js';

export const GEAR = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>';

const ICON = {
  music: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
  sfx: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/></svg>',
};

export const audioBtns = (ui) => {
  const a = ui.progress.audio();
  return ['music', 'sfx'].map((k) => `<button class="btn icon ${a[k] ? '' : 'off'}" data-audio="${k}" aria-pressed="${a[k]}" title="${k === 'music' ? 'Music' : 'Sound effects'} ${a[k] ? 'on' : 'off'}">${ICON[k]}</button>`).join('');
};

export const starChip = (ui) => `<span class="chip" title="Stars earned"><span class="st">★</span>${ui.progress.totalStars()} / ${ui.levels.length * 3}</span>`;

export const topbar = (ui, extra = '') =>
  `<div class="topbar"><button class="btn" data-act="home" aria-label="Back to levels">←<span class="backlbl"> Levels</span></button><span class="grow"><b>Level ${ui.cur.id}</b> · ${ui.cur.title}</span>${extra}${audioBtns(ui)}</div>`;

export function bindCommon(ui) {
  ui.el.querySelectorAll('[data-act=home]').forEach((b) => (b.onclick = () => ui.go('levels')));
  ui.el.querySelectorAll('[data-act=menu]').forEach((b) => (b.onclick = () => ui.go('home')));
}

export function settingsHTML(ui) {
  if (!ui.showSettings) return '';
  const p = ui.progress, a = p.audio(), th = p.data.theme || 'auto', music = ui.music;
  const tg = (k, label) => `<div class="setrow"><span>${label}</span><button class="toggle" data-set="${k}" aria-pressed="${a[k]}" aria-label="${label}"></button></div>`;
  return `<div class="overlay" id="setov"><div class="modal" role="dialog" aria-modal="true" aria-label="Settings"><h2>Settings</h2>
    <div class="setrow"><span>Music${music.playing && music.title ? `<br><small class="bn" style="font-family:inherit">♪ ${music.title}</small>` : ''}</span><span style="display:flex;gap:8px;align-items:center">${a.music ? '<button class="btn" id="nexttr">Next track</button>' : ''}<button class="toggle" data-set="music" aria-pressed="${a.music}" aria-label="Music"></button></span></div>${tg('sfx', 'Sound effects')}
    <div class="setrow"><span>Theme</span><div class="seg">${['auto', 'light', 'dark'].map((t) => `<button data-theme="${t}" aria-pressed="${th === t}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}</div></div>
    <div class="setrow"><span>Experience</span><div class="seg"><button data-skillset="new" aria-pressed="${p.data.skill !== 'pro'}">Learning</button><button data-skillset="pro" aria-pressed="${p.data.skill === 'pro'}">I already play</button></div></div>
    <div class="setrow" data-since="1.3"><span>Version</span><a href="${RELEASES_URL}" target="_blank" rel="noopener">${APP_VERSION}</a></div>
    <div class="setrow"><span>Progress<br><small class="bn" style="font-family:inherit">Saved in this browser</small></span><button class="btn danger" id="reset">${ui.resetArm ? 'Tap again to erase' : 'Reset progress'}</button></div>
    <div class="actions" style="margin-top:16px"><button class="primary" id="closeset">Done</button></div></div></div>`;
}

export function bindSettings(ui) {
  const dlg = document.querySelector('#setov .modal,#welcome .modal');
  if (dlg && !dlg.contains(document.activeElement)) { const f = dlg.querySelector('button'); if (f) f.focus({ preventScroll: true }); }
  const on = (id, f) => { const e = document.getElementById(id); if (e) e.onclick = f; };
  const close = () => { ui.showSettings = false; ui.resetArm = false; ui.render(); };
  on('settings', () => { ui.showSettings = true; ui.render(); });
  on('closeset', close);
  on('nexttr', () => { ui.music.next(); setTimeout(ui.render, 700); });
  const ov = document.getElementById('setov');
  if (ov) ov.onclick = (e) => { if (e.target === ov) close(); };
  ui.el.querySelectorAll('[data-set]').forEach((b) => (b.onclick = () => ui.setAudio(b.dataset.set)));
  ui.el.querySelectorAll('[data-skillset]').forEach((b) => (b.onclick = () => { ui.progress.setSkill(b.dataset.skillset); ui.render(); }));
  ui.el.querySelectorAll('[data-theme]').forEach((b) => (b.onclick = () => { ui.progress.setTheme(b.dataset.theme); ui.applyTheme(); ui.render(); }));
  on('reset', () => {
    if (ui.resetArm) { ui.progress.reset(); ui.saves.clear(); ui.resetArm = false; } else ui.resetArm = true;
    ui.render();
  });
}
