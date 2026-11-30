// Visual effects: confetti, floating text, card deal and trick collection.
// Each animation returns how long it takes (ms) so the game can wait for it.

export const noMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const cssv = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const rnd = (n) => Math.floor(Math.random() * n);

export function burst(el, color, n = 22) {
  if (!el || noMotion()) return;
  const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  const cols = color ? [color] : ['#4f8cff', '#22d3ee', '#34d399', '#f472b6', '#a5b4fc'];
  for (let i = 0; i < n; i++) {
    const d = document.createElement('span');
    d.className = 'burst';
    const a = Math.random() * Math.PI * 2, v = 50 + Math.random() * 90;
    d.style.cssText = `left:${x}px;top:${y}px;background:${cols[i % cols.length]};--dx:${Math.cos(a) * v}px;--dy:${Math.sin(a) * v}px;--rot:${rnd(540)}deg`;
    document.body.appendChild(d);
    setTimeout(() => d.remove(), 950);
  }
}

export function floatText(el, txt, color) {
  if (!el) return;
  const r = el.getBoundingClientRect(), d = document.createElement('span');
  d.className = 'floatxt';
  d.textContent = txt;
  d.style.cssText = `left:${r.left + r.width / 2}px;top:${r.top - 6}px;color:${color}`;
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 1000);
}

function centerOf(el) { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }

/** Trick cards fly to the winner's seat. */
export function collectAnim(app, seatEl, w) {
  const target = seatEl(w), cards = [...app.querySelectorAll('.center .slot .card')];
  if (!target || !cards.length || noMotion()) return 0;
  const t = centerOf(target);
  cards.forEach((c, i) => {
    const r = c.getBoundingClientRect(), dx = t.x - (r.left + r.width / 2), dy = t.y - (r.top + r.height / 2);
    c.animate([
      { transform: 'translate(0,0) scale(1) rotate(0)', opacity: 1 },
      { transform: `translate(${dx * 0.15}px,${dy * 0.15}px) scale(1.05) rotate(${(i - 1.5) * 6}deg)`, opacity: 1, offset: 0.25 },
      { transform: `translate(${dx}px,${dy}px) scale(.3) rotate(${(i - 1.5) * 20}deg)`, opacity: 0.15 },
    ], { duration: 650, delay: i * 70, easing: 'cubic-bezier(.55,0,.35,1)', fill: 'forwards' });
  });
  return 650 + cards.length * 70;
}

/** Card backs fly from the middle to every seat. */
export function dealAnim(app, seatEl, perSeat) {
  if (noMotion()) return 0;
  const ctr = app.querySelector('.center');
  if (!ctr) return dealDelay(perSeat);
  const o = centerOf(ctr);
  const cw = parseFloat(getComputedStyle(app.querySelector('.card') || document.body).width) || 50;
  let k = 0;
  for (let n = 0; n < perSeat; n++) for (const p of [1, 2, 3, 0]) {
    const el = seatEl(p);
    if (!el) continue;
    const t = p === 0 ? centerOf(app.querySelector('.hand')) : centerOf(el);
    const f = document.createElement('div');
    f.className = 'card back flyer';
    f.style.left = o.x - cw / 2 + 'px';
    f.style.top = o.y - cw * 0.7 + 'px';
    document.body.appendChild(f);
    const a = f.animate([
      { transform: 'translate(0,0) scale(.9) rotate(0)', opacity: 0 },
      { opacity: 1, offset: 0.15 },
      { transform: `translate(${t.x - o.x}px,${t.y - o.y}px) scale(${p === 0 ? 1 : 0.45}) rotate(${p % 2 ? 90 : 0}deg)`, opacity: p === 0 ? 0 : 0.2 },
    ], { duration: 420, delay: k * 28, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'forwards' });
    a.onfinish = () => f.remove();
    k++;
  }
  app.querySelectorAll('.hand .card').forEach((c, i) => c.animate(
    [{ opacity: 0, transform: 'translateY(40px) scale(.8)' }, { opacity: 1, transform: '' }],
    { duration: 300, delay: perSeat * 4 * 28 * 0.6 + i * 35, easing: 'cubic-bezier(.2,.9,.3,1.2)', fill: 'backwards' },
  ));
  return dealDelay(perSeat);
}

export const dealDelay = (n) => (noMotion() ? 0 : n * 4 * 28 + 500);
