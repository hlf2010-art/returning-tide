import assert from 'node:assert/strict';
import { createFrameMonitor, qualityAt, maxDrop, renderRatio } from '../src/engine/adaptive.js';
import { PRESETS, createFramePacer, loadGfx, loadCrowd, mobileDevice } from '../src/engine/gfx.js';

const tablet = { platform: 'MacIntel', maxTouchPoints: 5 };
const phone = { userAgent: 'Mozilla/5.0 (Linux; Android 15)' };
assert.ok(mobileDevice(tablet) && mobileDevice(phone));
assert.ok(!mobileDevice({ platform: 'Win32', maxTouchPoints: 10 }));
assert.equal(loadGfx('Apple GPU', null, tablet).preset, 'low');
assert.equal(loadGfx('Apple GPU', null, {}).preset, 'mac');
assert.equal(loadGfx('WebGL Renderer', null, { deviceMemory: 4 }).preset, 'low');
assert.equal(loadCrowd(null, phone), 'low');
assert.equal(loadGfx('Mali', { getItem: () => '{"preset":"high"}' }, phone).preset, 'high');
assert.equal(loadCrowd({ getItem: () => 'high' }, tablet), 'high');

const limits = { mobile: true, low: true, auto: true, baseScale: 0.7, maxWidth: 8192, maxHeight: 8192 };
const ratio = renderRatio(1366, 1024, 3, 0.7, limits);
assert.ok(1366 * 1024 * ratio ** 2 <= 1280 * 720 + 1);
assert.equal(renderRatio(1024, 1366, 3, 0.7, limits), ratio);
assert.ok(renderRatio(1366, 1024, 3, 0.595, limits) < ratio);
assert.equal(renderRatio(1366, 1024, 3, 1, { ...limits, auto: false }), 1.5);
assert.equal(renderRatio(4096, 2048, 3, 1.5, { ...limits, auto: false, maxWidth: 2048 }), 0.5);
assert.equal(qualityAt(PRESETS.low, 1).scale, 0.595);
assert.equal(qualityAt(PRESETS.high, 1).msaa, 0);
assert.equal(qualityAt(PRESETS.high, 2).ssr, false);
for (const preset of Object.values(PRESETS)) {
  const g = Object.freeze({ ...preset });
  let prev = g.scale;
  for (let i = 0; i <= maxDrop(g); i++) {
    const q = qualityAt(g, i);
    assert.ok(q.scale <= prev && q.scale >= 0.5 && q.shadows <= g.shadows);
    prev = q.scale;
  }
  assert.equal(prev, 0.5);
}

for (const hz of [30, 60, 90, 120, 144, 165, 240]) {
  for (const cap of [0, 30, 60, 120]) {
    const due = createFramePacer();
    let count = 0;
    for (let i = 0; i < hz * 10; i++) if (due(i * 1000 / hz, cap)) count++;
    assert.ok(Math.abs(count - Math.min(cap || hz, hz) * 10) <= 1, [hz, cap, count].join('/'));
  }
}
const due = createFramePacer();
assert.ok(due(0, 30) && due(1000, 30));
assert.ok(!due(1016, 30), 'No catch-up burst');
assert.ok(due(1017, 60), 'New cap takes effect immediately');

const monitor = createFrameMonitor();
let now = 0, level = 0;
function run(seconds, gap, { paused = false, fps = 60, limit = 3 } = {}) {
  for (let i = 0; i < seconds * 1000 / gap; i++) {
    now += gap;
    level = monitor.sample(now, paused, fps, level, limit);
  }
  return level;
}
assert.equal(run(10, 1000 / 30, { fps: 30 }), 0);
assert.equal(run(10, 125, { paused: true }), 0);
assert.equal(run(10, 50, { limit: 0 }), 0);
monitor.reset(); // Re-enabling auto quality starts a fresh warm-up.
assert.equal(run(3.1, 40), 0);
assert.equal(run(2.2, 40), 0);
now += 10000;
assert.equal(run(2.2, 40), 0, 'Background gap separates samples');
assert.equal(run(2, 40), 1);
assert.equal(run(10, 16), 1, 'No early recovery');
assert.equal(run(4, 16), 0);
assert.equal(run(6, 40), 1);
assert.equal(run(16, 16), 1, 'Repeated overload increases the wait');
assert.equal(run(11, 16), 0);
assert.equal(run(40, 50), 3);
assert.equal(run(100, 16), 0);
console.log('Adaptive quality, device defaults, pixel limits and frame pacing passed');
