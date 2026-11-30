// "Now playing" banner, like a sports game's soundtrack.

export function nowPlaying(title, onSkip) {
  let el = document.getElementById('np');
  if (!el) { el = document.createElement('div'); el.id = 'np'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.innerHTML = `<span class="np-ic" aria-hidden="true">♪</span><span class="np-t"><small>Now playing</small>${title}</span><button type="button" class="np-skip" aria-label="Next track">Skip ⏭︎</button>`;
  el.querySelector('.np-skip').onclick = (e) => { e.stopPropagation(); onSkip(); };
  el.classList.remove('np-hide');
  el.classList.add('np-show');
  clearTimeout(el._t);
  el._t = setTimeout(() => { el.classList.remove('np-show'); el.classList.add('np-hide'); }, 3800);
}
