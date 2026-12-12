import assert from 'node:assert/strict';
import * as THREE from 'three';
import { warmVisibleShaders } from '../src/engine/warmup.js';
import { regionalInterior } from '../src/world/regions.js';
import { splitActions } from '../src/world/people.js';

const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
const front = new THREE.Mesh(new THREE.BoxGeometry()), back = front.clone(), hidden = new THREE.Group();
front.position.z = -5;
back.position.z = 5;
hidden.visible = false;
hidden.add(front.clone());
scene.add(front, back, hidden);
warmVisibleShaders({ compile(batch, cam, target) {
  assert.equal(cam, camera);
  assert.equal(target, scene);
  const visits = [];
  batch.traverse(o => visits.push(o));
  assert.deepEqual(visits, [front]);
  assert.equal(front.parent, scene);
} }, scene, camera);

let builds = 0, lights = 0;
const build = () => {
  builds++;
  return { lights: [1], arrive: () => true, update() {}, here: true };
};
const register = list => { lights += list.length; };
const room = regionalInterior(build, register, { destination: 'yangpu' });
assert.equal(room.arrive('elsewhere'), false);
assert.deepEqual(room.candidates(), []);
assert.equal(room.here, false);
assert.equal(builds, 0);
assert.ok(room.arrive('yangpu'));
assert.ok(room.arrive('yangpu'));
assert.equal(builds, 1);
assert.equal(lights, 1);
const floor = regionalInterior(build, register, { near: p => p.y > 10 });
for (const y of [0, 11, 12]) floor.update(0, { y });
assert.ok(floor.here);
assert.equal(builds, 2);
assert.equal(lights, 2);

let bindings = 0;
const mixer = { clipAction(clip) { bindings++; return { clip }; } };
const tracks = [{ name: 'Spine.position' }, { name: 'Bip01_R_Hand.position' }];
const clips = [{ name: 'walk', duration: 1, tracks }];
const a = splitActions(clips, 'R', mixer), b = splitActions(clips, 'R', mixer);
assert.equal(bindings, 0);
assert.equal(a.base.walk, a.base.walk);
assert.equal(bindings, 1);
assert.notEqual(a.base.walk, b.base.walk);
assert.equal(a.base.walk.clip, b.base.walk.clip);
assert.deepEqual(a.base.walk.clip.tracks, [tracks[0]]);
assert.deepEqual(a.arm.walk.clip.tracks, [tracks[1]]);
console.log('Startup visibility, regions and animation bindings passed');
