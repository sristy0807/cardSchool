// Player progress: stars, unlocked levels, stats, settings. Stored under the v1.0 key.

const KEY = 'cardschool.v1';

/**
 * @param {{storage: import('./ports.js').StoragePort, levelCount: number}} deps
 */
export function createProgress({ storage, levelCount }) {
  let data = load();

  function load() {
    const d = { unlocked: 1, stars: {} };
    const v = storage.get(KEY);
    if (!v || typeof v !== 'object' || Array.isArray(v)) return d;
    const o = { ...d, ...v };
    if (!o.stars || typeof o.stars !== 'object') o.stars = {};
    o.unlocked = Math.max(1, Math.min(levelCount, +o.unlocked || 1));
    return o;
  }
  const save = () => storage.set(KEY, data);

  return {
    get data() { return data; },
    audio() { data.audio = data.audio || { music: true, sfx: true }; return data.audio; },
    /** Flip music or sfx; returns the new value. */
    toggleAudio(k) { const a = this.audio(); a[k] = !a[k]; save(); return a[k]; },
    setTheme(t) { data.theme = t; save(); },
    /** Game mode: with coach (true) or without (false). */
    setCoach(on) { data.coach = !!on; save(); },
    setSkill(k) { data.skill = k; if (k === 'pro') data.unlocked = levelCount; save(); },
    complete(id, stars) {
      data.stars[id] = Math.max(data.stars[id] || 0, stars);
      data.unlocked = Math.max(data.unlocked, Math.min(levelCount, id + 1));
      save();
    },
    recordResult(mode, won) {
      const st = (data.stats = data.stats || {});
      const m = (st[mode] = st[mode] || { played: 0, won: 0 });
      m.played++;
      if (won) m.won++;
      save();
    },
    /** Erase stars, unlocks, stats and experience; keep audio, theme and game mode. */
    reset() { data = { unlocked: 1, stars: {}, audio: data.audio, theme: data.theme, coach: data.coach }; save(); },
    totalStars: () => Object.values(data.stars).reduce((a, b) => a + b, 0),
    /** First open level without stars, else the last open one. */
    nextLevel(levels) {
      const open = levels.filter((l) => l.id <= data.unlocked);
      return open.find((l) => !data.stars[l.id]) || open[open.length - 1];
    },
  };
}
