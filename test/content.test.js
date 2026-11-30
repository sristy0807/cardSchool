// Content parity: lessons and quiz questions are word-for-word and pixel-markup identical to v1.0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadLegacy } from './helpers/legacy.js';
import { LEVELS } from '../src/content/levels.js';
import { GENERATORS } from '../src/application/quiz.js';
import { mulberry32 } from '../src/domain/random.js';
import { lessonHTML, choiceHTML, showHTML } from '../src/ui/screens/quiz.js';

test('every lesson renders the same HTML as v1.0', () => {
  const { L } = loadLegacy(1);
  assert.equal(LEVELS.length, L.LEVELS.length);
  for (let i = 0; i < LEVELS.length; i++) {
    const a = L.LEVELS[i], b = LEVELS[i];
    for (const k of ['id', 'group', 'title', 'type', 'n', 'pass']) assert.equal(b[k], a[k], `level ${i + 1} ${k}`);
    assert.equal(lessonHTML(b), a.lesson(), `level ${i + 1} lesson`);
  }
});

const LEGACY_GEN = { suit: 'genSuitQ', rank: 'genRankQ', follow: 'genFollowQ', trick: ['genTrickQ', false], trump: ['genTrickQ', true], callbridge: 'genCBQ', '29': 'gen29Q' };

for (const [id, ref] of Object.entries(LEGACY_GEN)) {
  test(`quiz "${id}": 200 seeded questions identical to v1.0`, () => {
    const { L, reseed } = loadLegacy(1);
    for (let seed = 1; seed <= 200; seed++) {
      reseed(seed);
      const a = Array.isArray(ref) ? L[ref[0]](ref[1]) : L[ref]();
      const b = GENERATORS[id](mulberry32(seed));
      assert.equal(b.prompt, a.prompt, `seed ${seed} prompt`);
      assert.equal(b.explain, a.explain, `seed ${seed} explain`);
      assert.equal(!!b.cards, !!a.cards, `seed ${seed} cards flag`);
      assert.equal(showHTML(b.show), a.show || '', `seed ${seed} show`);
      assert.deepEqual(b.choices.map(choiceHTML), Array.from(a.choices, (c) => c.html), `seed ${seed} choices`);
      assert.deepEqual(b.choices.map((c) => c.ok), Array.from(a.choices, (c) => c.ok), `seed ${seed} answers`);
      assert.ok(b.choices.some((c) => c.ok), `seed ${seed} has a right answer`);
    }
  });
}
