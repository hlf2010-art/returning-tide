// Check the walking hoodie seen from the stairs at both levels of detail.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createPerson, mergeByMaterial } from '../src/world/people.js';
import { accessoriesFor, makeLook, markZones, wearAccessories } from '../src/world/crowdLooks.js';
import { createCrowdMid } from '../src/world/crowdMid.js';
import { bakeBones } from '../src/world/crowdBake.js';

globalThis.self = globalThis;
globalThis.createImageBitmap = async () => ({ width: 1, height: 1 });
const read = (path) => readFile(new URL('../public/people/' + path, import.meta.url));
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const load = async (path) => loader.parseAsync(Uint8Array.from(await read(path)).buffer, '');
const manifest = JSON.parse(await read('people.json'));
const { scene } = await load(manifest.cast.n10.file);
const { animations } = await load(manifest.clips.m.file);
mergeByMaterial(scene);
markZones(scene);
const body = scene.getObjectByName('m027_body');
const { uv, zone, skinIndex } = body.geometry.attributes;
let bare = 0,
  sleeve = 0;
for (const i of body.geometry.index.array) {
  const bone = body.skeleton.bones[skinIndex.getX(i)];
  if (!/Forearm/.test(bone.name) || Math.abs(uv.getX(i) - 0.5) < 0.21) continue;
  if (uv.getY(i) < 0.3) {
    assert.equal(zone.getX(i) + zone.getY(i), 0);
    bare++;
  } else if (zone.getX(i) > 0.9) sleeve++;
}
assert.ok(bare > 20 && sleeve > 20, 'the sleeve keeps its own dye, down to the cuff');

const group = new THREE.Group(),
  roles = ['n10'];
const people = { manifest, avatars: { n10: scene }, clips: { m: animations }, umbrellaHand: { m: 'R' } };
const bake = bakeBones(people, roles);
const mid = createCrowdMid({ group, people, roles, bake, max: 100 });
const p = createPerson(people, 'n10');
const kit = accessoriesFor(p, scene);
const look = makeLook({ id: 12 }, manifest.cast.n10);
look.acc = { scarf: [0.6, 0.5, 0.3], bag: 'backpack', bagColor: [0.1, 0.1, 0.12] };
const lip = p.root.getObjectByName('Bip01_MBottomLip');
const matrix = new THREE.Matrix4(),
  point = new THREE.Vector3(),
  box = new THREE.Box3();
const frames = bake.n10.clips.walk.frames;
for (let f = 0; f < frames; f++) {
  const t = f / frames,
    yaw = Math.sin(t * 6.28),
    size = 0.96;
  p.mixer.stopAllAction();
  for (const a of [p.actions.base.walk, p.actions.arm.walk]) {
    a.reset().setEffectiveWeight(1).play();
    a.time = a.getClip().duration * t;
  }
  p.mixer.update(0);
  p.root.scale.set(size * look.w, size, size * look.w).multiplyScalar(0.01);
  p.root.position.set(3 + t, 0.15, 2);
  p.root.rotation.y = yaw;
  look.acc.bag = f % 2 ? 'cross' : 'backpack';
  wearAccessories(kit, look);
  p.root.updateMatrixWorld(true);
  mid.begin();
  mid.push('n10', 3 + t, 0.15, 2, yaw, size, 'walk', t, 1, null);
  mid.dress('n10', look);
  mid.end();
  for (const piece of ['scarf', 'backpack', 'cross']) {
    const near = kit[piece].obj,
      batch = group.getObjectByName('crowd-mid-' + piece);
    assert.equal(batch.count, near.visible ? 1 : 0);
    if (!near.visible) continue;
    assert.equal(near.geometry.attributes.position, batch.geometry.attributes.position);
    batch.getMatrixAt(0, matrix);
    assert.ok(
      matrix.elements.every((v, i) => Math.abs(near.matrixWorld.elements[i] - v) < 1e-5),
      piece + ' moves with the same bone in both tiers',
    );
  }
  box.setFromObject(kit.scarf.obj, true);
  assert.ok(box.max.y < lip.getWorldPosition(point).y - 0.01, 'scarf stays below the mouth');
}
mid.begin();
for (let i = 0; i < 80; i++) {
  look.acc.bag = i % 2 ? 'cross' : 'backpack';
  mid.push('n10', i, 0, 0, 0, 1, 'walk', i / 80, 0.8, null);
  mid.dress('n10', look);
}
mid.end();
const batches = group.children.filter((m) => /^crowd-mid-(backpack|cross|scarf)$/.test(m.name));
assert.equal(batches.length, 3);
assert.equal(
  batches.reduce((sum, m) => sum + m.count, 0),
  160,
);
assert.ok(batches.every((m) => m.geometry.index.count <= 3000));
mid.begin();
mid.end();
assert.ok(batches.every((m) => !m.visible && m.count === 0));
p.dispose();
console.log('PASS  uncovered forearms, scarf and bag continuity on a full gait, 160 items in 3 batches');
