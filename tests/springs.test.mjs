// Cloth spring bones (src/world/springs.js): a walker's hem must not trail out behind them, at any frame rate.
import * as THREE from 'three';
import { createSprings } from '../src/world/springs.js';
let failed = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) failed++; };

// a body with one hem chain hanging 0.5 m straight down from the hip
function rig() {
  const root = new THREE.Object3D(), hip = new THREE.Bone(); hip.name = 'Bip01_Pelvis'; hip.position.y = 1; root.add(hip);
  const s0 = new THREE.Bone(); s0.name = 'Spring_hem_0'; hip.add(s0);
  const s1 = new THREE.Bone(); s1.name = 'Spring_hem_1'; s1.position.y = -0.25; s0.add(s1);
  const tip = new THREE.Bone(); tip.name = 'Spring_hem_tip'; tip.position.y = -0.25; s1.add(tip);
  return { root, s0, tip, springs: createSprings(root) };
}
// how far the hem's tip has swung from hanging straight down (radians)
function swing(r) {
  r.root.updateMatrixWorld(true);
  const a = r.s0.getWorldPosition(new THREE.Vector3()), b = r.tip.getWorldPosition(new THREE.Vector3());
  return b.sub(a).normalize().angleTo(new THREE.Vector3(0, -1, 0));
}
for (const [fps, label] of [[60, '60 fps'], [20, '20 fps'], [4, 'a 0.25 s frame (headless capture)']]) {
  const r = rig(), dt = 1 / fps; let worst = 0;
  for (let t = 0; t < 4; t += dt) {
    r.root.position.x += 1.4 * dt;                // walking at 1.4 m/s
    r.root.updateMatrixWorld(true);
    r.springs.update(dt);
    if (t > 1) worst = Math.max(worst, swing(r));
  }
  ok(worst < 0.2, `walking steadily at ${label}, the hem hangs (worst swing ${(worst * 57.3).toFixed(1)} deg)`);
}
{
  // a sudden whip (the body turns half round in one frame): the hem swings, but never out flat
  const r = rig(); let worst = 0;
  for (let i = 0; i < 60; i++) { r.root.updateMatrixWorld(true); r.springs.update(1 / 60); }
  r.root.rotation.z = 1.2;                         // (the whole body tipped: the hem's rest direction moves 70 deg)
  for (let i = 0; i < 30; i++) { r.root.updateMatrixWorld(true); r.springs.update(1 / 60); worst = Math.max(worst, swing(r)); }
  ok(worst < 1.2 + 0.9 + 0.05, `a whip never swings the hem further than 50 deg from where the pose holds it`);
}
if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nsprings: all passed');
