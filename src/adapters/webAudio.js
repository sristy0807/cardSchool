// Sound effects synthesized with Web Audio (same sounds as v1.0).
// Music and effects have their own gain so each can be switched off.

/** @param {{prefs: () => {music: boolean, sfx: boolean}}} deps */
export function createWebAudio({ prefs }) {
  const AU = { ctx: null, master: null, mus: null, fx: null, echo: null, noise: null };

  function ensure() {
    if (!AU.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      try { AU.ctx = new AC(); } catch (e) { return false; }
      const c = AU.ctx;
      AU.master = c.createGain(); AU.master.gain.value = 0.8;
      const comp = c.createDynamicsCompressor(); AU.master.connect(comp); comp.connect(c.destination);
      AU.mus = c.createGain(); AU.mus.gain.value = prefs().music ? 0.55 : 0; AU.mus.connect(AU.master);
      AU.fx = c.createGain(); AU.fx.gain.value = prefs().sfx ? 0.9 : 0; AU.fx.connect(AU.master);
      const d = c.createDelay(1), fb = c.createGain(), wet = c.createGain();
      d.delayTime.value = 0.34; fb.gain.value = 0.28; wet.gain.value = 0.35;
      d.connect(fb); fb.connect(d); d.connect(wet); wet.connect(AU.mus); AU.echo = d;
      const len = c.sampleRate * 0.5, buf = c.createBuffer(1, len, c.sampleRate), ch = buf.getChannelData(0);
      for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
      AU.noise = buf;
    }
    if (AU.ctx.state === 'suspended') AU.ctx.resume().catch(() => {});
    return true;
  }

  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  function tone(f, t, dur, o = {}) {
    const c = AU.ctx, osc = c.createOscillator(), g = c.createGain();
    osc.type = o.type || 'sine'; osc.frequency.setValueAtTime(f, t);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + dur);
    const a = o.a ?? 0.005, v = o.v ?? 0.2;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = osc;
    if (o.lp) { const f2 = c.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = o.lp; osc.connect(f2); node = f2; }
    node.connect(g); g.connect(o.dest || AU.fx); if (o.send) g.connect(AU.echo);
    osc.start(t); osc.stop(t + dur + 0.05);
  }
  function noise(t, dur, o = {}) {
    const c = AU.ctx, src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = AU.noise; f.type = o.ft || 'bandpass'; f.frequency.setValueAtTime(o.f || 2000, t);
    if (o.fto) f.frequency.exponentialRampToValueAtTime(o.fto, t + dur);
    f.Q.value = o.q || 1;
    const v = o.v ?? 0.15;
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(o.dest || AU.fx); src.start(t); src.stop(t + dur + 0.02);
  }

  const SOUNDS = {
    tap(t) { tone(880, t, 0.06, { v: 0.06, type: 'triangle' }); },
    card(t) { noise(t, 0.09, { f: 3200, fto: 900, q: 0.8, v: 0.22 }); tone(170, t, 0.08, { type: 'triangle', v: 0.12 }); },
    deal(t, n) { for (let i = 0; i < Math.min(n, 26); i++) noise(t + i * 0.028, 0.035, { f: 4000, q: 1.5, v: 0.09 }); },
    right(t) { [72, 76, 79, 84].forEach((m, i) => tone(mtof(m), t + i * 0.07, 0.35, { type: 'triangle', v: 0.16 })); tone(mtof(96), t + 0.28, 0.4, { v: 0.05 }); },
    wrong(t) { tone(233, t, 0.18, { type: 'sawtooth', v: 0.1, lp: 900 }); tone(175, t + 0.16, 0.32, { type: 'sawtooth', v: 0.1, lp: 700, to: 150 }); },
    illegal(t) { tone(120, t, 0.14, { type: 'square', v: 0.1, lp: 500, to: 80 }); },
    trick(t, mine) {
      if (mine) [79, 84, 88].forEach((m, i) => tone(mtof(m), t + i * 0.06, 0.3, { type: 'triangle', v: 0.13 }));
      else { tone(mtof(67), t, 0.18, { v: 0.08 }); tone(mtof(64), t + 0.1, 0.25, { v: 0.07 }); }
    },
    collect(t) { noise(t, 0.35, { f: 600, fto: 3000, q: 0.7, v: 0.08 }); },
    reveal(t) { noise(t, 0.5, { f: 300, fto: 5000, q: 0.6, v: 0.12 }); [60, 64, 67, 72].forEach((m) => tone(mtof(m), t + 0.35, 0.7, { type: 'triangle', v: 0.06 })); },
    bid(t) { tone(mtof(74), t, 0.12, { type: 'triangle', v: 0.08 }); tone(mtof(79), t + 0.07, 0.15, { type: 'triangle', v: 0.07 }); },
    win(t) { [60, 64, 67, 72, 76, 79, 84].forEach((m, i) => tone(mtof(m), t + i * 0.08, 0.5, { type: 'triangle', v: 0.12 })); [72, 76, 79].forEach((m) => tone(mtof(m), t + 0.62, 1.1, { type: 'sine', v: 0.07 })); },
    lose(t) { [67, 64, 60].forEach((m, i) => tone(mtof(m), t + i * 0.16, 0.4, { type: 'triangle', v: 0.09 })); },
    round(t) { [67, 72].forEach((m, i) => tone(mtof(m), t + i * 0.1, 0.35, { type: 'triangle', v: 0.1 })); },
  };

  /** sfx.card(), sfx.trick(true)… silently does nothing when effects are off or audio is unavailable. */
  const sfx = new Proxy(SOUNDS, {
    get(o, k) {
      return (...a) => {
        if (!prefs().sfx || !ensure()) return;
        try { o[k](AU.ctx.currentTime + 0.01, ...a); } catch (e) { /* ignore */ }
      };
    },
  });

  return {
    ensure,
    sfx,
    /** Fade a channel to match its preference. */
    apply(k, on) {
      if (!AU.ctx) return;
      const g = k === 'music' ? AU.mus : AU.fx;
      g.gain.setTargetAtTime(on ? (k === 'music' ? 0.55 : 0.9) : 0, AU.ctx.currentTime, 0.08);
    },
  };
}
