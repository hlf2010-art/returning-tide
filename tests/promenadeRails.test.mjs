// The close-up profile and anti-aliasing must survive the same build of the actual waterfront.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createPromenade } from '../src/world/promenade.js';
import { L, PIER } from '../src/world/layout.js';

const { group } = createPromenade({ deck: new THREE.MeshStandardMaterial(), wood: new THREE.MeshStandardMaterial() });
const x = L.deckEdgeX + .08, y = L.deckY + 1.17, near = (a, b) => Math.abs(a - b) < 1e-5;
const sections = new Map(), ring = new Set();
const onRail = (dx, dy) => near(Math.hypot(dx, dy / .73), .054);
for (const name of ['prom-river-crown', 'prom-river-rail']) {
  const [solid, faint] = group.getObjectByName(name).children;
  assert.equal(solid.geometry, faint.geometry);
  assert.ok(solid.material.depthWrite && !faint.material.depthWrite);
  assert.equal(solid.material.bumpMap, faint.material.bumpMap);
  assert.ok(solid.material.bumpScale > 0 && solid.material.bumpMap);
  const { position: p, thinAxis: a, thinAlong: d } = solid.geometry.attributes;
  for (let i = 0; i < p.count; i += 3) {
    const z = [p.getZ(i), p.getZ(i + 1), p.getZ(i + 2)];
    assert.ok(Math.max(...z) <= PIER.z0 + .05 || Math.min(...z) >= PIER.z1 - .05, 'the pier gate stays open');
    if (!near(a.getY(i), y) || !near(d.getZ(i), 1)) continue;
    for (let j = i; j < i + 3; j++) {
      assert.ok(near(a.getX(j), x) && near(a.getY(j), y) && near(a.getZ(j), p.getZ(j)));
      assert.ok(near(a.getW(j), .054 * (1 + .73) / 2), 'common widening radius');
      const dx = p.getX(j) - x, dy = p.getY(j) - y;
      assert.ok(onRail(dx, dy), 'both arcs follow the same oval');
      ring.add(Math.round(Math.atan2(dy / .73, dx) * 12 / Math.PI + 24) % 24);
    }
    const lo = Math.min(...z), hi = Math.max(...z);
    assert.ok(hi > lo && hi - lo <= 2.0001);
    const key = lo + '/' + hi;
    sections.set(key, (sections.get(key) || 0) + 1);
  }
}
assert.equal(ring.size, 24, '24-sided close-up profile');
assert.ok(sections.size > 0);
for (const count of sections.values()) assert.equal(count, 24 * 2, 'one joined profile per section');
// Only hardware stays in the ordinary opaque batches. Accidentally retaining
// the old shell here would occlude the anti-aliased surface and write depth twice.
let sockets = 0, caps = 0;
for (const name of ['prom-iron', 'prom-steel']) {
  const p = group.getObjectByName(name).geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const dx = p.getX(i) - x;
    if (Math.abs(dx) > .08) continue;
    assert.ok(!onRail(dx, p.getY(i) - y), 'no duplicate handrail in opaque batches');
    if (near(dx, .068) && near(p.getY(i), y)) sockets++;
    if (near(dx, 0) && near(p.getY(i), L.deckY + 1.298)) caps++;
  }
}
assert.ok(sockets && caps, 'retained close-up cast sockets and finials');
console.log('PASS  promenade: shared 24-sided handrail, matching short sections, open pier gate and retained fittings');
