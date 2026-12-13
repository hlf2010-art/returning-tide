// Run with node tools/sim-perf.mjs. Fixed input, no rendering or frame pacing.
import { createCrowd } from '../src/engine/crowd.js';
import { createTraffic } from '../src/engine/traffic.js';
import { crossing } from '../src/world/layout.js';
import { trafficSpecs } from '../src/world/trafficMix.js';
import { createHash } from 'node:crypto';

const seeded = (s) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
const crowd = createCrowd({ density: 1, rnd: seeded(23), roles: ['p1', 'p2', 'p3', 'p4', 'p5'] });
const traffic = createTraffic({ geom: crossing, vehicles: trafficSpecs(1, seeded(59)), peds: crossing.peds, rng: seeded(11) });
traffic.setExtraPeople(() => crowd.onCarriageway());
const dt = 1 / 30, input = { player: { x: 17, z: -10 } };
const hash = createHash('sha256');
function measure(label, step, actors) {
  const times = [];
  for (let batch = 0; batch < 13; batch++) {
    const start = performance.now();
    for (let i = 0; i < 300; i++) step(batch * 300 + i);
    if (batch) times.push(performance.now() - start);
    hash.update(JSON.stringify(actors.map(a => [a.x, a.z, a.s, a.vx, a.vz, a.state, a.gone])));
  }
  times.sort((a, b) => a - b);
  console.log(label, actors.length, 'actors, median ms per 300 steps', ((times[5] + times[6]) / 2).toFixed(2));
}
measure('Crowd', f => {
  crowd.setSignal(f % 1800 < 600 ? 'walk' : 'dont', dt);
  crowd.setSignal(f % 1500 < 540 ? 'walk' : 'dont', dt, 'henan');
  crowd.update(dt, input);
}, crowd.agents);
measure('Traffic', () => traffic.update(dt, input), [...traffic.peds, ...traffic.vehicles]);
console.log('Sampled state SHA-256', hash.digest('hex'));
