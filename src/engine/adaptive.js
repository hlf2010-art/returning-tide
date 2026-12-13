// Auto quality never changes saved settings. Only spend a step on a
// post-processing feature that was actually on in the selected preset.
export function qualityAt(g, drop) {
  const q = { msaa: g.msaa, scale: g.scale, ssr: g.ssr, shadows: g.shadows, ao: g.ao, bloom: g.bloom, refl: g.refl };
  const aa = g.msaa ? 1 : 0;
  if (drop >= 1) q.msaa = 0;
  if (drop > aa) q.ao = q.ssr = false;
  const steps = drop - aa - (g.ao || g.ssr ? 1 : 0);
  if (steps > 0) {
    q.refl = false;
    q.scale = Math.max(0.5, g.scale * 0.85 ** steps);
    q.shadows = Math.min(g.shadows, steps >= 3 ? 0 : 1);
  }
  return q;
}

export function maxDrop(g) {
  const effects = Number(!!g.msaa) + Number(!!(g.ao || g.ssr));
  const scales = Math.ceil(Math.log(0.5 / g.scale) / Math.log(0.85));
  return effects + Math.max(scales, g.shadows ? 3 : 0, 1);
}

// Limit the starting image before applying dynamic reductions. Otherwise a
// large screen can swallow the first several reductions without saving work.
export function renderRatio(w, h, dpr, scale, { mobile, auto, low, baseScale, maxWidth, maxHeight }) {
  let ratio = Math.min(dpr || 1, auto && mobile ? 1.25 : 1.5);
  if (auto && (mobile || low)) {
    const pixels = mobile ? 1280 * 720 : 1600 * 900;
    ratio = Math.min(ratio, Math.sqrt(pixels / (w * h)) / baseScale);
  }
  return Math.min(ratio * scale, maxWidth / w, maxHeight / h);
}

// A two-second sample includes display pacing. Require consecutive slow
// windows to drop, and a much longer stable interval to try moving back up.
// A failed upgrade doubles the wait for the next attempt.
export function createFrameMonitor() {
  let last, elapsed, frames, slow, fast, settle, recovery, trial;
  let ms = 1000 / 60;
  function reset() {
    last = null;
    elapsed = frames = slow = fast = trial = 0;
    settle = 3000;
    recovery = 6;
  }
  reset();
  return {
    reset,
    get frameMs() { return ms; },
    sample(now, paused, fps, level, limit) {
      const dt = last === null ? 0 : now - last;
      last = paused ? null : now;
      if (paused || dt <= 0 || dt > 1000) {
        elapsed = frames = slow = fast = 0;
        return level;
      }
      if (settle > 0) { settle -= dt; return level; }
      elapsed += dt;
      frames++;
      if (elapsed < 2000) return level;
      ms = elapsed / frames;
      elapsed = frames = 0;
      if (!limit) return level;
      const target = Math.max(1000 / 60, 1000 / (fps || 60));
      slow = ms > target * 1.35 ? slow + 1 : 0;
      fast = ms <= target * 1.08 ? fast + 1 : 0;
      if (slow >= 2 && level < limit) {
        if (trial) recovery = Math.min(30, recovery * 2);
        trial = slow = fast = 0;
        settle = 1500;
        return level + 1;
      }
      if (trial && --trial === 0) recovery = 6;
      if (level > 0 && fast >= recovery) {
        trial = 4;
        slow = fast = 0;
        settle = 1500;
        return level - 1;
      }
      return level;
    },
  };
}
