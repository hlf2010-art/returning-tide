import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createPerson, livePeople, cullPeople } from '../src/world/people.js';
import { colliders, acquireNpcBox, releaseNpcBox, crossing } from '../src/world/layout.js';
import { createTraffic } from '../src/engine/traffic.js';
import { avoid } from '../src/engine/social.js';

// A minimal skinned avatar exercises the real clone, mixer and culling registry.
const avatar = new THREE.Group(), bone = new THREE.Bone();
const mesh = new THREE.SkinnedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
mesh.add(bone);
mesh.bind(new THREE.Skeleton([bone]));
avatar.add(mesh);
const cast = {
  manifest: { cast: { guest: { sex: 'm' } }, clips: { m: { speeds: {} } } },
  avatars: { guest: avatar }, umbrellaHand: { m: 'R' },
  clips: { m: ['idle', 'umbrella'].map(name => new THREE.AnimationClip(name, 1, [])) },
};
let freed = 0;
for (const asset of [mesh.geometry, mesh.material]) {
  asset.addEventListener('dispose', () => assert.fail('Shared asset disposed'));
}
const scene = new THREE.Scene(), start = livePeople(), boxes = colliders.length;
for (let i = 0; i < 100; i++) {
  const frame = new THREE.Group(), p = createPerson(cast, 'guest');
  const actor = { box: acquireNpcBox() };
  assert.equal(actor.box.id, undefined);
  assert.equal(actor.box.y1, undefined);
  assert.equal(actor.box.minZ, 1e6);
  Object.assign(actor.box, { id: 'guest', y0: 1, y1: 3, minZ: 4 });
  const skel = p.root.children[0].skeleton;
  assert.notEqual(skel, mesh.skeleton);
  skel.computeBoneTexture();
  skel.boneTexture.addEventListener('dispose', () => freed++);
  scene.add(frame);
  frame.add(p.root);
  cullPeople(new THREE.Vector3());
  assert.equal(livePeople(), start + 1);
  scene.remove(frame); // a seated actor still has a parent after the frame leaves
  p.dispose();
  p.dispose();
  releaseNpcBox(actor);
  releaseNpcBox(actor);
  assert.equal(p.root.parent, null);
  assert.equal(livePeople(), start);
}
assert.equal(freed, 100);
assert.equal(colliders.length, boxes + 1);
const one = acquireNpcBox(), two = acquireNpcBox();
assert.notEqual(one, two);

// A shove after the snapshot shouldn't turn the walker's old position into an obstacle.
const walker = { x: 0, z: 0 };
assert.deepEqual(avoid(walker, [1, 0], [{ x: 0.2, z: 0, ref: walker }]), [1, 0]);
const traffic = createTraffic({ geom: crossing, vehicles: crossing.vehicles, peds: crossing.peds });
let queries = 0;
traffic.setExtraPeople(() => { queries++; return []; });
traffic.update(0.1);
assert.equal(queries, 2, 'Only one crowd lookup per 50 ms substep');
console.log('NPC cleanup, collider reuse and crossing snapshots passed');
