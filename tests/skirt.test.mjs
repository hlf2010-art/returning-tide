// Regression for the two-step turn on the promenade. Use the actual skinned
// geometry. The test never needs texture pixels or a browser.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { npcs } from '../src/world/layout.js';
import { createPerson, fixHair, mergeByMaterial } from '../src/world/people.js';
import { peopleSurface } from '../src/world/peopleSurface.js';
import { conversationPose } from '../src/world/conversationPose.js';

globalThis.self = globalThis;
globalThis.createImageBitmap = async () => ({ width: 1, height: 1 });
const read = path => readFile(new URL('../public/people/' + path, import.meta.url));
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const load = async path => loader.parseAsync(Uint8Array.from(await read(path)).buffer, '');
const manifest = JSON.parse(await read('people.json'));
const { scene } = await load(manifest.cast.su.file);
const { animations } = await load(manifest.clips.f.file);
mergeByMaterial(scene);
fixHair(scene);
peopleSurface(scene, 'su');
const model = scene.getObjectByName('f016_body');
assert.ok(model?.isSkinnedMesh);
const { position, uv } = model.geometry.attributes;
const idx = model.geometry.index.array;

// Su's local up is Z and her hair cards share a position stream with
// the body. At the crown, outward normals must point mostly upwards.
let top = 0, total = 0;
scene.traverse(mesh => {
  if (!mesh.isSkinnedMesh || mesh.material.name !== 'f016_opacity') return;
  const { position, normal } = mesh.geometry.attributes;
  const v = new THREE.Vector3();
  for (const i of new Set(mesh.geometry.index.array)) {
    if (v.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld).y < 171) continue;
    top += v.fromBufferAttribute(normal, i).transformDirection(mesh.matrixWorld).y;
    total++;
  }
});
assert.ok(total > 50 && top / total > 0.75, 'Su’s crown follows head curvature');

// In this band the legs and skirt occupy separate islands on her body
// atlas. Check the knee vertices at 48–55 cm in the original bind pose.
const knees = new Set(), cloth = [];
for (let i = 0; i < idx.length; i += 3) {
  const tri = [idx[i], idx[i + 1], idx[i + 2]];
  if (!tri.some(k => position.getZ(k) > 35 && position.getZ(k) < 72)) continue;
  if (tri.every(k => uv.getY(k) < 0.28)) {
    for (const k of tri) if (position.getZ(k) >= 48 && position.getZ(k) <= 55) knees.add(k);
  } else cloth.push(tri);
}
assert.ok(knees.size > 50 && cloth.length > 50);
const points = new Map([...knees, ...cloth.flat()].map(k => [k, new THREE.Vector3()]));
const skirt = cloth.map(tri => tri.map(k => points.get(k)));
const hit = new THREE.Vector3(), ray = new THREE.Ray();
const spec = npcs.list.find(c => c.id === 'su');
// Approach angle at the start of the dialogue in gameplay route D.
const yaw = Math.atan2(21.74 - spec.x, -15.19 - spec.z);
ray.direction.set(Math.sin(yaw), 0, Math.cos(yaw));
for (const dt of [1 / 20, 1 / 60]) {
  const actor = createPerson({ manifest, avatars: { su: scene }, clips: { f: animations }, umbrellaHand: { f: 'L' } }, 'su');
  actor.mixer.setTime(5); // consistent initial idle phase
  actor.root.rotation.y = spec.yaw;
  const pose = conversationPose(actor), mesh = actor.root.getObjectByName(model.name);
  assert.notEqual(mesh.geometry, model.geometry);
  assert.equal(mesh.geometry.morphAttributes.position.length, 5);
  for (const i of [3, 4]) {
    const fold = mesh.geometry.morphAttributes.position[i];
    assert.ok(fold.array.every(Number.isFinite) && fold.array.some(d => Math.abs(d) > .1));
    for (const k of knees) assert.equal(fold.getX(k) || fold.getY(k) || fold.getZ(k), 0);
  }
  const hem = mesh.geometry.morphAttributes.position[2];
  assert.ok(hem.array.some(x => Math.abs(x) > .45));
  for (const k of knees) assert.equal(hem.getX(k) || hem.getY(k) || hem.getZ(k), 0);
  const hair = actor.root.getObjectsByProperty('isSkinnedMesh', true)
    .find(o => o.material.name === 'f016_opacity');
  assert.ok(hair);
  const response = { hair: 0, fabric: 0, hem: 0 };
  for (let frame = -35; frame < Math.ceil(1.8 / dt); frame++) {
    pose.prepare(dt, frame < 0 ? spec.yaw : yaw, false, frame >= 0, 0);
    actor.play('idle', 0.5);
    actor.update(dt, null, pose.apply);
    response.hair = Math.max(response.hair, Math.abs(hair.morphTargetInfluences[0]));
    response.fabric = Math.max(response.fabric, Math.abs(mesh.morphTargetInfluences[0]));
    response.hem = Math.max(response.hem, Math.abs(mesh.morphTargetInfluences[2]));
    if (frame < 0) continue;
    assert.ok(mesh.morphTargetInfluences.slice(3).every(w => w > .21 && w <= 1));
    actor.root.updateMatrixWorld(true);
    const waist = actor.root.getObjectByName('Bip01_Spine1').getWorldPosition(new THREE.Vector3());
    const lateral = new THREE.Vector3(1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), actor.root.rotation.y + pose.twist);
    for (const side of ['L', 'R']) {
      const wrist = actor.root.getObjectByName('Bip01_' + side + '_Hand').getWorldPosition(new THREE.Vector3());
      const clearance = (side === 'L' ? 1 : -1) * wrist.sub(waist).dot(lateral);
      assert.ok(clearance > .158, side + ' wrist enters jacket: ' + clearance);
    }
    mesh.skeleton.update();
    for (const [k, p] of points) mesh.getVertexPosition(k, p).applyMatrix4(mesh.matrixWorld);
    let checked = 0;
    for (const k of knees) {
      ray.origin.copy(points.get(k));
      if (ray.origin.y < 0.46) continue; // allow for the hem rising
      checked++;
      assert.ok(skirt.some(([a, b, c]) => ray.intersectTriangle(a, b, c, false, hit)),
        `Su's knee vertex ${k} outside skirt at ${1 / dt} Hz, frame ${frame}`);
    }
    assert.ok(checked > 50);
  }
  assert.ok(response.hair > .12 && response.fabric > .12 && response.hem > .25);
  actor.dispose();
}
console.log('PASS  fitted skirt covers the knees through a two-step turn at 20 and 60 Hz');

// Test the other actor on the measured, unmodified male armature. The
// speaking clip must drive the left and right sleeve independently.
{
  const { scene } = await load(manifest.cast.lin.file);
  const { animations } = await load(manifest.clips.m.file);
  mergeByMaterial(scene);
  fixHair(scene);
  peopleSurface(scene, 'lin');
  const actor = createPerson({ manifest, avatars: { lin: scene }, clips: { m: animations }, umbrellaHand: { m: 'L' } }, 'lin');
  const pose = conversationPose(actor);
  const mesh = actor.root.getObjectsByProperty('isSkinnedMesh', true).find(o => o.material.name === 'm008_body');
  assert.equal(mesh.geometry.morphAttributes.position.length, 4);
  for (const i of [2, 3]) {
    const normal = mesh.geometry.morphAttributes.normal[i];
    assert.ok(normal.array.every(Number.isFinite) && normal.array.some(n => Math.abs(n) > .1));
  }
  let asymmetric = 0, high = 0, low = 1;
  for (let i = 0; i < 84; i++) {
    pose.prepare(.05, 0, i >= 10, true, 0);
    actor.play(i < 10 ? 'idle' : 'talk2', .38);
    actor.update(.05, null, pose.apply);
    actor.root.updateMatrixWorld(true);
    const [, , left, right] = mesh.morphTargetInfluences;
    asymmetric = Math.max(asymmetric, Math.abs(left - right));
    high = Math.max(high, left, right);
    low = Math.min(low, left, right);
  }
  assert.ok(asymmetric > .1 && high - low > .2);
  actor.dispose();
}
console.log('PASS  articulated sleeves with independent, animated folds');
