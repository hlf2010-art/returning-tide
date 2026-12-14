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

// The wrist can travel in a safe arc while the fingertips still cut through
// the thigh. Replay the approach, line and exit at two simulation rates.
{
  const { scene } = await load(manifest.cast.lin.file);
  const { animations } = await load(manifest.clips.m.file);
  mergeByMaterial(scene);
  const spec = npcs.list.find(n => n.id === 'lin');
  const yaw = Math.atan2(21.74 - spec.x, -15.19 - spec.z);
  const segment = new THREE.Line3(), sample = new THREE.Vector3(), nearest = new THREE.Vector3();
  let minimum = Infinity;
  for (const dt of [1/20, 1/60]) for (let seed = 0; seed < 5; seed++) {
    const random = Math.random;
    let state = seed + 1234, actor;
    try {
      Math.random = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296);
      actor = createPerson({ manifest, avatars: { lin: scene }, clips: { m: animations }, umbrellaHand: { m: 'L' } }, 'lin');
    } finally { Math.random = random; }
    const pose = conversationPose(actor);
    actor.root.rotation.y = spec.yaw;
    for (let t = 0; t < 4.6; t += dt) {
      const active = t >= .5 && t < 2.1;
      pose.prepare(dt, active ? yaw : spec.yaw, active, active, 0);
      actor.play(active ? 'talk2' : 'idle', .38);
      actor.update(dt, null, pose.apply);
      actor.root.updateMatrixWorld(true);
      for (const side of ['L', 'R']) {
        const at = (key, v) => actor.root.getObjectByName('Bip01_' + side + '_' + key).getWorldPosition(v);
        at('Thigh', segment.start);
        at('Calf', segment.end);
        for (let j = 0; j < 5; j++) for (const tip of ['', '2']) {
          at('Finger' + j + tip, sample);
          minimum = Math.min(minimum, segment.closestPointToPoint(sample, true, nearest).distanceTo(sample));
        }
      }
    }
    actor.dispose();
  }
  assert.ok(minimum > .109 && Number.isFinite(minimum));
  console.log('PASS  Lin finger clearance in the approach, speech and return', minimum);
}

// Probe the moving cloth in front of and behind the legs. Only count
// sections where both sides are present. Rays below an angled hem often
// hit only one side. These samples cannot certify an entire garment.
for (const role of ['c2', 'n1']) {
  const { scene } = await load(manifest.cast[role].file);
  mergeByMaterial(scene);
  peopleSurface(scene, role);
  const actor = createPerson({ manifest, avatars: { [role]: scene }, clips: { f: animations }, umbrellaHand: { f: 'L' } }, role);
  const mesh = actor.root.getObjectsByProperty('isSkinnedMesh', true).find(m => m.material.name.endsWith('_body'));
  const { position: p, uv, skinWeight: weights } = mesh.geometry.attributes;
  const ix = mesh.geometry.index.array, hem = role === 'c2' ? 59 : 49;
  const unique = new Map(), surface = [], vertices = [];
  for (let i = 0; i < ix.length; i += 3) {
    const tri = [ix[i], ix[i + 1], ix[i + 2]];
    if (!tri.some(j => p.getZ(j) > hem - 8 && p.getZ(j) < 76)) continue;
    for (const j of tri) {
      vertices[j] ||= new THREE.Vector3();
      const sum = weights.getX(j) + weights.getY(j) + weights.getZ(j) + weights.getW(j);
      assert.ok(Math.abs(sum - 1) < .005);
    }
    const isLeg = tri.every(j => role === 'c2'
      ? uv.getY(j) > .139 && uv.getY(j) < .37 && Math.abs(uv.getX(j) - .5) > .20
      : uv.getY(j) < .248 && Math.abs(uv.getX(j) - .5) > .21);
    if (!isLeg) surface.push(tri.map(j => vertices[j]));
    else for (const j of tri) {
      if (p.getZ(j) > hem + 1 && p.getZ(j) < (role === 'c2' ? 74 : 63)) {
        unique.set([p.getX(j), p.getY(j), p.getZ(j)].join(','), vertices[j]);
      }
    }
  }
  for (const a of [actor.actions.base.walk, actor.actions.arm.walk]) a.reset().setEffectiveWeight(1).play();
  actor.play('walk', 0);
  for (const dt of [1/20, 1/60]) {
    let outside = 0, samples = 0;
    for (let t = 0; t < 2; t += dt) {
      actor.update(dt);
      actor.root.updateMatrixWorld(true);
      vertices.forEach((v, j) => mesh.getVertexPosition(j, v).applyMatrix4(mesh.matrixWorld));
      for (const { x, y, z } of unique.values()) {
        let front = -Infinity, back = Infinity;
        for (const [a, b, c] of surface) {
          if (x > Math.max(a.x,b.x,c.x) || x < Math.min(a.x,b.x,c.x) ||
              y > Math.max(a.y,b.y,c.y) || y < Math.min(a.y,b.y,c.y)) continue;
          const det = (b.y-c.y)*(a.x-c.x) + (c.x-b.x)*(a.y-c.y);
          if (Math.abs(det) < 1e-12) continue;
          const h = ((b.y-c.y)*(x-c.x) + (c.x-b.x)*(y-c.y))/det;
          const k = ((c.y-a.y)*(x-c.x) + (a.x-c.x)*(y-c.y))/det;
          if (h < 0 || k < 0 || h+k > 1) continue;
          const depth = h*a.z + k*b.z + (1-h-k)*c.z;
          front = Math.max(front, depth);
          back = Math.min(back, depth);
        }
        if (front - back < .08) continue;
        samples++;
        if (z > front || z < back) outside++;
      }
    }
    console.log('Walking skirt', role, dt, 'outside', outside, 'of', samples);
    assert.ok(samples > 45 / dt);
    // n1 has a residual intersection at the centre pleat in long strides.
    if (role === 'c2') assert.equal(outside, 0);
    else assert.ok(outside / samples < .005);
  }
  actor.dispose();
}

// Hold the head still and inspect local motion separately from the walk.
// The two speakers use different skin weights. Both must articulate more
// than just the lower jaw, without stretching the face or accumulating drift.
{
  const { createFace } = await import('../src/world/face.js');
  for (const role of ['lin', 'su']) {
    const { scene: root } = await load(manifest.cast[role].file);
    mergeByMaterial(root);
    root.scale.setScalar(.01);
    root.updateMatrixWorld(true);
    const face = createFace({ root, role }, () => .42);
    const skin = root.getObjectsByProperty('isSkinnedMesh', true).find(m => m.material.name.endsWith('_head'));
    const { skinIndex, skinWeight } = skin.geometry.attributes;
    const groups = { Cheek: [], Upperlip: [], Eyebrow: [] };
    const point = new THREE.Vector3();
    for (const j of new Set(skin.geometry.index.array)) {
      for (const name of Object.keys(groups)) {
        for (let k = 0; k < 4; k++) {
          const bone = skin.skeleton.bones[skinIndex.getComponent(j,k)];
          if (skinWeight.getComponent(j,k) > .15 && bone.name.toLowerCase().includes(name.toLowerCase())) {
            groups[name].push({ j, low: Infinity, high: -Infinity });
            break;
          }
        }
      }
    }
    const cheek = root.getObjectByName('Bip01_LCheek'), rest = cheek.position.clone();
    for (let frame = 0; frame < 120; frame++) {
      face.update(.05, { speaking: true, engaged: true });
      for (const list of Object.values(groups)) for (const slot of list) {
        const y = skin.getVertexPosition(slot.j, point).applyMatrix4(skin.matrixWorld).y;
        slot.low = Math.min(slot.low, y);
        slot.high = Math.max(slot.high, y);
      }
    }
    for (const [name, list] of Object.entries(groups)) {
      const range = list.map(s => s.high - s.low).sort((a,b) => a-b);
      assert.ok(range.length > 10 && range.at(-1) < .006);
      assert.ok(range[Math.floor(range.length/2)] > .00085, role + ' ' + name);
    }
    for (let frame = 0; frame < 60; frame++) face.update(.05, {});
    // The scheduled blink has completed by 9 s with the deterministic seed.
    assert.ok(cheek.position.distanceTo(rest) < .001);
  }
  console.log('PASS  dialogue eyebrow, cheek and lip motion on the two skinned heads');
}
