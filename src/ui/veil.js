// Travel runs only under an opaque veil. The CSS duration can change at runtime
// (reduced motion), and a slow frame can delay the start of a transition.
export function createVeil() {
  const el = document.createElement('div'); el.id = 'veil'; document.body.appendChild(el);
  let busy = false;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  async function fade(covered, ms) {
    el.style.transitionDuration = `${ms}ms`;
    el.classList.toggle('on', covered);
    if (!ms || getComputedStyle(el).transitionDuration === '0s') return;
    if (!el.getAnimations) return wait(ms + 30);
    const animation = el.getAnimations().find((a) => a.transitionProperty === 'opacity');
    if (animation) {
      // A background tab may stop ticking. Finish explicitly before moving.
      let timer;
      const limit = new Promise((resolve) => { timer = setTimeout(resolve, ms + 250); });
      try { await Promise.race([animation.finished, limit]); }
      catch { /* a preference change can cancel the animation */ }
      finally { clearTimeout(timer); }
      if (animation.playState === 'running') animation.finish();
    }
  }
  return {
    get busy() { return busy; },
    async cover(during, { down = 600, hold = 500, up = 700, line = '' } = {}) {
      if (busy) return false;
      busy = true;
      el.dataset.line = line;
      try {
        await fade(true, down);
        try { await during?.(); } catch (e) { console.error(e); }
        if (hold) await wait(hold);
        await fade(false, up);
        return true;
      } finally {
        el.classList.remove('on');
        busy = false;
      }
    },
  };
}
