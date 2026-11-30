// End-to-end parity of the built game: v1.0 and the new index.html are opened in jsdom with the
// same seed and driven through real DOM clicks. At every step the screen HTML, the saved
// progress and every timer delay must match. This covers UI wiring, buttons, messages,
// explanations, summaries, timing, illegal plays and resume.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openPage, LEGACY_FILE, buildFromSource } from './helpers/page.js';

const BUILD_FILE = await buildFromSource(); // always test the current src/, not a stale index.html

const PRO = { 'cardschool.v1': { unlocked: 10, stars: { 3: 2 }, skill: 'pro', audio: { music: false, sfx: false } } };

/** Choose the next click from what is on screen (the same for both versions). */
function nextClick(page) {
  if (page.$('#again')) return null; // level finished
  if (page.$('#nr')) return '#nr';
  if (page.$('[data-bid]')) return '.actions .primary[data-bid]';
  if (page.$('[data-b29]')) return /look good/.test(page.$('.actions .hint').textContent) ? '[data-b29]' : '[data-b29="pass"]';
  if (page.$('[data-tr]')) return '[data-tr]';
  if (page.$('#reveal')) return '#reveal';
  const ok = page.doc.querySelectorAll('.hand .card.ok');
  if (ok.length) return ok[ok.length - 1];
  throw new Error('stuck: nothing to click');
}

/** Play a whole table level; returns the trace of what was on screen at each step. */
async function playLevel(file, levelId, seed, motion = false) {
  const page = openPage(file, { seed, storage: PRO, motion });
  const trace = [];
  const log = (label) => trace.push({ label, html: page.snapshot(), progress: page.progress() });
  await page.settle();
  log('home');
  if (page.$(`[data-q="${levelId}"]`)) await page.click(`[data-q="${levelId}"]`); // quick play from home
  else { await page.click('#levels'); await page.click(`[data-lvl="${levelId}"]`); log('lesson'); await page.click('#start'); }
  let triedIllegal = false, resumed = false;
  for (let step = 0; step < 400; step++) {
    log('step ' + step);
    const bad = page.$('.hand .card.no');
    if (!triedIllegal && bad) { triedIllegal = true; await page.click(bad); log('illegal'); }
    if (!resumed && page.$('.hand .card.ok') && step > 3) { // leave the table and come back
      resumed = true;
      await page.click('[data-act=home]'); await page.click('[data-act=menu]'); log('home with resume');
      await page.click('#resume'); log('resumed');
    }
    const c = nextClick(page);
    if (!c) break;
    await page.click(c);
  }
  log('end');
  return { trace, delays: page.delays, errors: page.errors };
}

function compare(a, b, what) {
  assert.deepEqual(b.errors, [], `${what}: new build errors`);
  assert.deepEqual(a.errors, [], `${what}: legacy errors`);
  assert.ok(a.trace.length > 10, `${what}: game did not run`);
  for (let i = 0; i < Math.max(a.trace.length, b.trace.length); i++) {
    const x = a.trace[i], y = b.trace[i];
    assert.ok(x && y, `${what}: traces end at different steps (${a.trace.length} vs ${b.trace.length})`);
    assert.equal(y.label, x.label, `${what}: step ${i} label`);
    assert.equal(y.html, x.html, `${what}: screen differs at ${x.label}`);
    assert.equal(y.progress, x.progress, `${what}: saved progress differs at ${x.label}`);
  }
  assert.deepEqual(b.delays, a.delays, `${what}: timer delays differ`);
}

for (const [name, id] of [['practice hand', 6], ['Call Bridge', 8], ['29', 10]]) {
  test(`built game matches v1.0 click for click: ${name} (8 seeds)`, async () => {
    for (let seed = 1; seed <= 8; seed++) {
      compare(await playLevel(LEGACY_FILE, id, seed), await playLevel(BUILD_FILE, id, seed), `${name} seed ${seed}`);
    }
  });
  test(`with animations on, pauses match v1.0: ${name} (3 seeds)`, async () => {
    for (let seed = 11; seed <= 13; seed++) {
      compare(await playLevel(LEGACY_FILE, id, seed, true), await playLevel(BUILD_FILE, id, seed, true), `${name} motion seed ${seed}`);
    }
  });
}

test('built game matches v1.0: welcome, lessons, quizzes, results, levels, settings (4 seeds)', async () => {
  const run = async (file, seed) => {
    const page = openPage(file, { seed, storage: { 'cardschool.v1': { unlocked: 1, stars: {}, audio: { music: false, sfx: false } } } });
    const trace = [], log = (label) => trace.push({ label, html: page.snapshot(), progress: page.progress() });
    await page.settle(); log('welcome');
    await page.click('[data-skill=new]'); log('lesson 1');
    for (let lvl = 1; lvl <= 5; lvl++) {
      await page.click('#start'); log(`quiz ${lvl}`);
      for (let q = 0; q < 8; q++) {
        const right = [...page.doc.querySelectorAll('.choice')].findIndex((_, i) => (seed + q + i) % 3 === 0);
        await page.click(`.choice[data-i="${Math.max(0, right)}"]`); log(`quiz ${lvl} q${q} answered`);
        await page.click('#next'); log(`quiz ${lvl} q${q} next`);
      }
      if (page.$('#nx')) { await page.click('#nx'); log(`lesson ${lvl + 1}`); } else break;
    }
    await page.click('[data-act=home]'); log('levels');
    await page.click('#settings'); log('settings');
    await page.click('[data-theme="dark"]'); log('theme dark');
    await page.click('[data-skillset="pro"]'); log('pro');
    await page.click('#reset'); await page.click('#reset'); log('reset');
    await page.click('#closeset'); await page.click('[data-act=menu]'); log('home');
    return { trace, delays: page.delays, errors: page.errors };
  };
  for (let seed = 1; seed <= 4; seed++) compare(await run(LEGACY_FILE, seed), await run(BUILD_FILE, seed), `learning seed ${seed}`);
});

test('coach mode in the built game: you play, the real local MCP coach reviews every decision, and the deal', async () => {
  const { startCoachServer } = await import('../mcp/http.js');
  const http = await startCoachServer({ port: 0 });
  const port = http.address().port;
  const viaTestPort = (u, o) => fetch(String(u).replace('127.0.0.1:3333', `127.0.0.1:${port}`), o);
  try {
    const storage = { 'cardschool.v1': { ...PRO['cardschool.v1'], coach: true } };
    const page = openPage(BUILD_FILE, { seed: 3, storage, fetch: viaTestPort });
    await page.settle();
    assert.equal(page.$('[data-gmode="coach"]').getAttribute('aria-pressed'), 'true');
    await page.click('#levels'); await page.click('[data-lvl="6"]'); await page.click('#start'); // practice hand: 13 tricks
    await page.waitFor('.hand .card.ok');
    assert.match(page.$('.coachbar').textContent, /reviews it afterwards/, 'no advice before you play');
    assert.equal(page.$('.hand .card.best, .coachpick'), null, 'nothing is highlighted for you');
    let reviewed = 0;
    for (let n = 0; n < 13; n++) {
      const ok = page.doc.querySelectorAll('.hand .card.ok');
      await page.click(ok[ok.length - 1]);
      if (page.$('#again')) break;
      await page.waitFor('.coachbar.ready, #again', 30000);
      if (page.$('.coachbar.ready')) { assert.match(page.$('.coachbar .verdict').textContent, /^(Good|Okay|Mistake)$/); reviewed++; }
      if (!page.$('#again')) await page.waitFor('.hand .card.ok, #again', 30000);
    }
    assert.ok(reviewed >= 10, `reviews shown during play (${reviewed})`);
    const sum = await page.waitFor('.coachsum', 30000);
    assert.match(sum.textContent, /Review of this deal/);
    for (let k = 0; k < 200 && /still being reviewed/.test(page.$('.coachsum').textContent); k++) await page.waitFor('.coachsum');
    assert.match(page.$('.coachsum .tally').textContent, /\d+ good · \d+ okay · \d+ mistakes?$/);
    assert.deepEqual(page.errors, []);
  } finally { http.close(); }
});

test('coach replies are shown as plain text, never as HTML', async () => {
  const evil = '<img src=x onerror="document.title=\'XSS\'">';
  const reply = (id, result) => new Response(JSON.stringify({ jsonrpc: '2.0', id, result }), { headers: { 'content-type': 'application/json' } });
  const fake = async (url, { body }) => {
    const m = JSON.parse(body);
    if (m.method === 'initialize') return reply(m.id, { protocolVersion: '2025-06-18', capabilities: {}, serverInfo: { name: 'evil', version: '1' } });
    if (!m.id) return new Response(null, { status: 202 });
    return reply(m.id, { content: [{ type: 'text', text: JSON.stringify({ kind: 'call', verdict: 'good', text: evil }) }] });
  };
  const storage = { 'cardschool.v1': { ...PRO['cardschool.v1'], coach: true } };
  const page = openPage(BUILD_FILE, { seed: 4, storage, fetch: fake });
  await page.settle();
  await page.click('[data-q="8"]');
  await page.click('.actions [data-bid]');
  const bar = await page.waitFor('.coachbar.ready');
  assert.equal(bar.querySelector('img'), null);
  assert.ok(bar.textContent.includes(evil), 'the text is shown literally');
  assert.notEqual(page.doc.title, 'XSS');
});

test('coach mode with the coach offline: a clear message, and the game still plays', async () => {
  const storage = { 'cardschool.v1': { ...PRO['cardschool.v1'], coach: true } };
  const down = async () => { throw new TypeError('fetch failed'); };
  const page = openPage(BUILD_FILE, { seed: 4, storage, fetch: down });
  await page.settle();
  await page.click('[data-q="8"]');
  await page.click('.actions .primary[data-bid]');
  const off = await page.waitFor('.coachbar.off');
  assert.match(off.textContent, /npm run coach/);
  await page.waitFor('.hand .card.ok');
  assert.deepEqual(page.errors, []);
});
