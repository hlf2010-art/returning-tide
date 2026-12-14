import assert from 'node:assert/strict';
import * as THREE from 'three';
import { visibleEmitter } from '../src/world/lobbyBounce.js';
import { dressTables } from '../src/world/loungeTables.js';
import { pillarSection } from '../src/world/lobbyColumns.js';
import { withLobbyCapture } from '../src/world/lobbyGlass.js';
import { floorReflection, lobbyMotion } from '../src/world/lobbyReflection.js';
import { beamSpans } from '../src/world/lobbyStone.js';

// Both sides of the open drum must terminate on the actual wall, including
// the non-quarter-metre east and south boundaries of the two arcades.
const flat = 6.8 * Math.cos(Math.PI / 8);
assert.deepEqual(beamSpans(-60, -35.4, -48, 0, 6.8), [[-60, -48 - flat], [-48 + flat, -35.4]]);
assert.deepEqual(beamSpans(-244, -212.6, -229, 8, 6.8), [[-244, -212.6]]);
for (const offset of [4, -4, 5.8, -5.8]) {
  const spans = beamSpans(-244, -212.6, -229, offset, 6.8);
  assert.equal(spans[0][0], -244);
  assert.equal(spans[1][1], -212.6);
  assert.ok(Math.abs(spans[1][0] + 229 + Math.abs(offset) - flat * Math.SQRT2) < 1e-9);
}
console.log('lobby stone and coffer spans ok');

// Material UVs vary from pier to pier. The second UV set always follows
// the light at the capital irrespective of the marble's cut direction.
const sections = new Set();
for (let i = 0; i < 8; i++) {
  const g = pillarSection(.408, .546, 4.7, i);
  const { position, normal, uv, uv1 } = g.attributes;
  sections.add([uv.getX(0), uv.getY(0)].join(','));
  assert.ok(g.index.array.every(k => k < position.count));
  assert.ok(uv.array.every(v => v > 0 && v < 1 / 3));
  for (let j = 0; j < uv.count; j++) {
    assert.equal(uv1.getY(j), j % 2);
    assert.ok(Math.abs(Math.hypot(normal.getX(j), normal.getZ(j)) - 1) < 1e-6);
  }
  assert.ok(Math.abs(position.getX(0) - position.getX(position.count - 2)) < 1e-6);
  assert.ok(Math.abs(position.getZ(0) - position.getZ(position.count - 2)) < 1e-6);
}
assert.equal(sections.size, 8);

// A skinned visitor in the scene must not make the walls, floor and light
// fixtures disappear during a cube capture. Also exercise error cleanup.
const scene = new THREE.Scene(), hall = new THREE.Group(), visitors = new THREE.Group();
const avatar = new THREE.SkinnedMesh(), glass = new THREE.MeshBasicMaterial();
hall.add(visitors, new THREE.Mesh()); visitors.add(new THREE.SkinnedMesh());
scene.add(hall, avatar);
const pianist = new THREE.Group(); pianist.add(new THREE.SkinnedMesh()); hall.add(pianist);
const room = { mats: [glass], visitors, pianist };
assert.throws(() => withLobbyCapture(scene, [room], () => {
  assert.ok(hall.visible);
  assert.ok(!visitors.visible && !pianist.visible && !avatar.visible && !glass.visible);
  throw new Error('interrupted');
}), /interrupted/);
assert.ok(hall.visible && visitors.visible && avatar.visible && glass.visible);
visitors.visible = false;
withLobbyCapture(scene, [room], () => assert.ok(hall.visible));
assert.equal(visitors.visible, false);
console.log('lobby geometry, UVs and probe visibility ok');

// A room reflection must neither recurse into a cube capture nor leave
// Three pointed at its own target if an exception interrupts a render.
const box = new THREE.Box3(new THREE.Vector3(-4, 0, -4), new THREE.Vector3(4, 6, 4));
const floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.MeshStandardMaterial());
floor.rotation.x = -Math.PI / 2;
const mirror = floorReflection({ box, inside: 1 });
const roomGroup = new THREE.Group();
roomGroup.add(floor);
const column = new THREE.Mesh(new THREE.CylinderGeometry(.5, .5, 6), new THREE.MeshBasicMaterial());
column.position.set(2, 3, -1); roomGroup.add(column);
mirror.attach(floor, roomGroup, new Set());
const eye = new THREE.PerspectiveCamera(68, 1.78, .05, 100);
eye.position.set(1, 1.7, 2); eye.updateMatrixWorld();
const main = {}, cube = { isWebGLCubeRenderTarget: true };
let target = cube, renders = 0;
const renderer = {
  xr: { isPresenting: false }, state: { buffers: { depth: { setMask() {} } } },
  getRenderTarget: () => target, setRenderTarget(t) { target = t; },
  getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0,
  render(reflected, camera) {
    renders++;
    assert.notEqual(target, main);
    assert.deepEqual(camera.position.toArray(), [1, -1.7, 2]);
    assert.equal(reflected.children.length, 1);
    // Off-axis mirror rays just below each skirting must not escape into
    // daylight, and the reflection-only backing must stop at the slab.
    const roomMesh = reflected.children[0];
    for (const [x, z] of [[1, .24], [-1, .62], [.19, 1], [-.51, -1]]) {
      const ray = new THREE.Raycaster(new THREE.Vector3(0, -.07, 0), new THREE.Vector3(x, 0, z).normalize());
      assert.ok(ray.intersectObject(roomMesh).length);
      ray.ray.origin.y = .08;
      assert.equal(ray.intersectObject(roomMesh).length, 0);
    }
    assert.equal(mirror.uniforms.stoneDepth.value, target.depthTexture);
    assert.ok(target.depthTexture?.isDepthTexture);
    assert.deepEqual(mirror.uniforms.mirrorClip.value.toArray(), [eye.near, eye.far]);
    if (renders === 1) throw new Error('capture failed');
  },
};
const draw = () => floor.onBeforeRender(renderer, scene, eye, floor.geometry, floor.material);
draw(); assert.equal(renders, 0);
target = main;
assert.throws(draw, /capture failed/);
assert.equal(target, main);
draw(); assert.equal(target, main); assert.equal(mirror.uniforms.stoneGain.value, 1);
eye.position.z = 8; eye.updateMatrixWorld();
draw(); assert.equal(renders, 2); assert.equal(mirror.uniforms.stoneGain.value, 0);
floor.material.dispose();
console.log('lobby planar reflection and target restoration ok');

// The glass and rails of a revolving door follow the real transform.
// Nearby visitors share the live skinned geometry without sharing ownership.
const door = new THREE.Group(), stage = new THREE.Scene();
door.position.set(1, 0, 1);
door.add(new THREE.Mesh(new THREE.BoxGeometry(.08, 2.6, .08), new THREE.MeshBasicMaterial()));
door.add(new THREE.Mesh(new THREE.PlaneGeometry(1.2, 2.6), new THREE.MeshBasicMaterial({ transparent: true })));
const actor = new THREE.Group(), skin = new THREE.SkinnedMesh(
  new THREE.SphereGeometry(.5, 16, 10), new THREE.MeshStandardMaterial());
const bone = new THREE.Bone(); skin.add(bone); skin.bind(new THREE.Skeleton([bone]));
actor.add(skin); actor.position.set(-.55, 0, 0);
const crowd = new THREE.Group(); crowd.add(actor); crowd.updateMatrixWorld(true);
const movement = lobbyMotion(stage, { mechanisms: [door], visitors: crowd, box });
const vp = new THREE.Matrix4().multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse);
movement.sync(eye, vp);
assert.equal(stage.children.length, 3);
const silhouette = stage.children.find(child => child.isSkinnedMesh);
assert.equal(silhouette.skeleton, skin.skeleton);
assert.equal(silhouette.geometry, skin.geometry);
assert.notEqual(silhouette.material, skin.material);
let sourceDisposed = false;
skin.geometry.addEventListener('dispose', () => { sourceDisposed = true; });
actor.position.x = .7; door.rotation.y = .71;
door.updateMatrixWorld(true); crowd.updateMatrixWorld(true); movement.sync(eye, vp);
assert.ok(silhouette.matrix.equals(skin.matrixWorld));
for (const item of stage.children) if (!item.isSkinnedMesh) assert.ok(item.matrix.equals(door.matrixWorld));
actor.visible = false; movement.sync(eye, vp); assert.equal(stage.children.length, 2);
actor.visible = true; actor.position.x = 40; crowd.updateMatrixWorld(true);
movement.sync(eye, vp); assert.equal(stage.children.length, 2);
// A seat can switch occupants after an overnight stay.
actor.position.x = .7;
const nextSkin = new THREE.SkinnedMesh(skin.geometry, skin.material);
nextSkin.bind(new THREE.Skeleton([new THREE.Bone()]));
actor.remove(skin); actor.add(nextSkin); crowd.updateMatrixWorld(true);
movement.sync(eye, vp);
assert.equal(stage.children.find(child => child.isSkinnedMesh).skeleton, nextSkin.skeleton);
movement.dispose();
assert.equal(stage.children.length, 0); assert.equal(sourceDisposed, false);
console.log('lobby moving reflections and ownership ok');

{
  const lamp = { x: 4, z: 0, h: 3, radius: .44 };
  const visibility = (z, h, x = 2) => visibleEmitter(0, 0, lamp, [{ x, z, h, r: .31 }]);
  assert.equal(visibility(0, .4), 1);
  assert.equal(visibility(0, 3.5, 6), 1);
  assert.equal(visibility(0, 3.5, -1), 1);
  assert.equal(visibility(.65, 2), 1);
  assert.ok(visibility(0, 2) < .12);
  assert.ok(visibility(.3, 2) > .4 && visibility(.3, 2) < .7);
}
console.log('PASS  lobby penumbra respects finite height, light direction and emitter width');
{
  const table = dressTables([[0,0]], .15), { position, color } = table.geometry.attributes;
  assert.equal(position.count, color.count);
  let low = Infinity;
  for (let i = 0; i < position.count; i++) {
    low = Math.min(low, position.getY(i));
    assert.ok(Math.hypot(position.getX(i), position.getZ(i)) < .45);
  }
  assert.ok(Math.abs(low - .91) < 1e-5);
  table.geometry.dispose();
  table.material.dispose();
}
console.log('PASS  no floating table dressing or overhang');
