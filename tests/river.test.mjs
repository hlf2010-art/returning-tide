import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createRiver } from '../src/world/river.js';
import { createPulse } from '../src/world/pulse.js';
import { L } from '../src/world/layout.js';
import { REFLECT_LAYER, SKY } from '../src/world/sky.js';
import { TOD } from '../src/world/dayNight.js';

const river = createRiver();
const water = river.group.getObjectByName('water');
const uniforms = water.material.uniforms;
assert.equal(uniforms.traffic.value.length, river.boats.length);
assert.equal(uniforms.sunDir, SKY.sunDir);
assert.equal(uniforms.cover, SKY.cover);
assert.equal(uniforms.haze, SKY.haze);
assert.equal(uniforms.tReflect.value, river.target.texture);
assert.ok(!water.layers.isEnabled(REFLECT_LAYER));
assert.equal(new Set(river.boats.map(b => b.g.material)).size, 1);

for (const { g, speed, wake } of river.boats) {
  assert.ok(g.layers.isEnabled(REFLECT_LAYER));
  assert.equal(g.material.uniforms.lamps, TOD.lamps);
  assert.ok(g.isMesh && !g.children.length, 'one batch per vessel');
  assert.ok(g.geometry.attributes.position.array.every(Number.isFinite));
  assert.equal(wake.x, g.position.x);
  assert.ok(wake.x - wake.w >= 200, 'clear the playable cruise and its turns');
  assert.equal(wake.y, g.position.z);
  assert.equal(Math.sign(wake.z), Math.sign(speed));
  g.geometry.computeBoundingBox();
  const { min, max } = g.geometry.boundingBox;
  assert.ok(min.y < -0.6 && max.y > 2, 'hull crosses the waterline');
  assert.ok(Math.abs(max.z - min.z - 2 * Math.abs(wake.z)) < 2);
}

const first = river.boats[0], oldZ = first.g.position.z;
river.setTime({ daylight: 0.37 });
river.update(4, 0.25, 7);
assert.equal(uniforms.day.value, 0.37);
assert.equal(uniforms.time.value, 4);
assert.equal(first.g.position.z, oldZ + first.speed * 0.25);
assert.equal(first.wake.y, first.g.position.z);
const led = first.g.material.uniforms.showA.value.clone();
first.g.position.z = -699.99;
river.update(6, 0.2, 7);
assert.ok(first.g.position.z > 699);
assert.equal(first.wake.y, first.g.position.z, 'wake wraps with vessel');
assert.ok(led.equals(first.g.material.uniforms.showA.value), 'light-show clock can pause independently');
assert.ok(Math.abs(first.g.position.y - L.waterY) < 0.1);

// A turned-away camera does no reflection work. A failed reflection restores
// the composer's previous target, including after changing quality settings.
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(54, 16 / 9, 0.1, 1600);
scene.add(river.group);
camera.position.set(20, 4, 0);
camera.lookAt(-10, 3, 0);
camera.updateMatrixWorld();
let active = null, draws = 0;
const renderer = {
  getRenderTarget: () => active, setRenderTarget(t) { active = t; }, autoClear: true,
  render(scene, mirror) {
    draws++;
    assert.equal(active, river.target);
    assert.ok(mirror.layers.isEnabled(REFLECT_LAYER));
    assert.equal(mirror.position.y, 2 * L.waterY - camera.position.y);
    throw new Error('interrupted');
  },
};
river.renderReflection(renderer, scene, camera);
assert.equal(draws, 0);
river.setMirrorSize(512);
assert.deepEqual([river.target.width, river.target.height], [512, 256]);
camera.lookAt(130, 2, 0);
camera.updateMatrixWorld();
assert.throws(() => river.renderReflection(renderer, scene, camera), /interrupted/);
assert.equal(draws, 1);
assert.equal(active, null);
let released = false;
uniforms.ripples.value.addEventListener('dispose', () => { released = true; });
water.material.dispose();
assert.ok(released);
// The active city has one fleet, shared with the pulse's navigation lights.
const live = createRiver({ pulse: true });
assert.equal(live.barges.length, 8);
assert.equal(live.boats.length, 11);
for (const { wake } of live.boats) {
  assert.ok(wake.x - wake.w >= 200 && wake.x + wake.w < 450, 'clear cruise turns and quays');
  for (const { wake: other } of live.boats) {
    if (other !== wake) assert.ok(Math.abs(other.x - wake.x) > other.w + wake.w + 3, 'separate lanes');
  }
}
const pulse = createPulse({ scene, barges: live.barges });
assert.equal(pulse.group.getObjectByName('pulse-barges'), undefined);
live.update(5, 0.25);
pulse.update(0.25, camera.position, { daylight: 0, lamps: 1 });
assert.equal(pulse.stats.glows, 40);
const lights = pulse.group.getObjectByName('pulse-glows').geometry.attributes.iPos;
const mast = live.barges[0];
assert.equal(lights.getX(0), mast.g.position.x);
assert.ok(Math.abs(lights.getZ(0) - (mast.g.position.z - 0.68 * mast.wake.z)) < 0.001);
pulse.update(0.25, camera.position, { daylight: 1, lamps: 0 });
assert.equal(pulse.stats.glows, 0);
console.log('river: water, live lighting, traffic and reflection checks passed');
