import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Batch } from '../src/world/geo.js';
import { createDressing } from '../src/world/dressing.js';
import { refreshInstanceBounds, scheduleSpotShadows, viewFrustum } from '../src/engine/renderBudget.js';
import { createPeopleReflection, peopleMirror } from '../src/world/peopleReflect.js';
import { updateTreeDetail } from '../src/world/trees.js';

const eye = new THREE.PerspectiveCamera(60, 1.6, 0.1, 4500);
eye.position.set(0, 2, 0);
eye.updateMatrixWorld();
const light = new THREE.SpotLight(0xffffff, 1, 5);
light.castShadow = true;
light.position.set(0, 2, 20);
function refresh() {
  scheduleSpotShadows([{ light }], viewFrustum(eye));
  return light.shadow.needsUpdate;
}
assert.ok(refresh(), 'Always initialize a new map');
light.shadow.map = new THREE.WebGLRenderTarget(32, 32);
assert.ok(!refresh(), 'Skip lamps entirely behind the eye');
light.position.z = 1;
assert.ok(refresh(), 'A lamp behind the eye can still illuminate the view');
light.intensity = 0;
assert.ok(!refresh());
light.position.z = -20;
light.intensity = 1;
assert.ok(refresh());

const card = new THREE.PlaneGeometry().translate(0, 0.5, 0);
const leaves = new THREE.InstancedMesh(card, new THREE.MeshBasicMaterial(), 100);
leaves.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 10);
leaves.userData.lod = { all: 100 };
const wood = new THREE.Mesh(new THREE.BoxGeometry());
wood.geometry.boundingSphere = leaves.boundingSphere;
wood.userData.lod = { trunkTris: 12, allTris: 36 };
function checkTrees(x, count, indices, level = 1) {
  for (const mesh of [wood, leaves]) updateTreeDetail(mesh, level, new THREE.Vector3(x, 0, 0));
  assert.equal(leaves.count, count);
  assert.equal(wood.geometry.drawRange.count, indices);
}
checkTrees(0, 100, 36);
checkTrees(160, 55, 12);
checkTrees(140, 55, 12);
checkTrees(110, 100, 36);
checkTrees(140, 100, 36);
checkTrees(0, 40, 12, 4);
assert.equal(card.attributes.position.getY(0), 1);

const scene = new THREE.Scene(), mirror = createPeopleReflection();
const bg = scene.background = new THREE.Color('blue');
let active = null, disposed = 0;
const renderer = {
  autoClear: true, getDrawingBufferSize: v => v.set(800, 500, 0),
  getRenderTarget: () => active, setRenderTarget: target => { active = target; },
  getClearAlpha: () => 1, getClearColor() {}, setClearColor() {}, render() {},
};
mirror.render(renderer, scene, eye, 0);
assert.equal(peopleMirror.peopleOn.value, 1);
mirror.target.addEventListener("dispose", () => disposed++);
const view = viewFrustum(mirror.camera);
assert.ok(view.containsPoint(new THREE.Vector3(0, -2, -10)));
assert.ok(!view.containsPoint(new THREE.Vector3(0, -2, -120)));
mirror.set(false);
mirror.set(false);
assert.equal(disposed, 1);
assert.equal(peopleMirror.tPeople.value, null);
mirror.set(true);
mirror.render(renderer, scene, eye, 0);
assert.equal(peopleMirror.tPeople.value, mirror.target.texture);
renderer.render = () => { throw new Error('interrupted'); };
assert.throws(() => mirror.render(renderer, scene, eye, 0), /interrupted/);
assert.equal(active, null);
assert.equal(scene.background, bg);
assert.equal(peopleMirror.peopleOn.value, 0);
// A long street section can extend into view even if its first vertex is
// outside the cell. Keep every vertex, and test a second camera independently.
const blocks = new THREE.Group(), stone = new Batch();
stone.box(0, 1, -12, 260, 3, 2).box(0, 1, 150, 2, 3, 2);
stone.addCells(blocks, new THREE.MeshBasicMaterial(), 'stone', 96);
assert.ok(stone.empty);
assert.equal(blocks.children.length, 2);
assert.equal(blocks.children.reduce((n, m) => n + m.geometry.attributes.position.count, 0), 72);
const [wide, behind] = blocks.children;
assert.ok(wide.intersectsFrustum(viewFrustum(eye)));
assert.ok(!behind.intersectsFrustum(viewFrustum(eye)));
const reverse = eye.clone();
reverse.rotateY(Math.PI);
reverse.updateMatrixWorld();
assert.ok(behind.intersectsFrustum(viewFrustum(reverse)));
blocks.position.x = 500;
blocks.updateMatrixWorld();
assert.ok(!wide.intersectsFrustum(viewFrustum(eye)));

const bikes = new THREE.InstancedMesh(card, leaves.material, 2);
bikes.setMatrixAt(0, new THREE.Matrix4().makeTranslation(-150, 1, -10));
bikes.setMatrixAt(1, new THREE.Matrix4().makeTranslation(150, 1, -10));
refreshInstanceBounds(bikes);
assert.ok(viewFrustum(eye).intersectsObject(bikes), 'combined sphere overlaps');
assert.ok(!bikes.intersectsFrustum(viewFrustum(eye)), 'neither bay visible');
bikes.setMatrixAt(1, new THREE.Matrix4().makeTranslation(0, 1, -10));
refreshInstanceBounds(bikes);
assert.ok(bikes.intersectsFrustum(viewFrustum(eye)), 'bike returned in view');
bikes.count = 0;
refreshInstanceBounds(bikes);
assert.ok(!bikes.intersectsFrustum(viewFrustum(eye)));

const props = createDressing({ scene: new THREE.Scene() });
assert.equal(props.group.children.reduce((n, m) => n + m.count, 0), props.count);
assert.ok(props.meshes.planter.length > 1);
for (const m of props.group.children) {
  assert.ok(!m.boundingBox.isEmpty());
  if (m.name === 'dressing-bike') assert.equal(m.instanceColor.count, m.count);
}
console.log('Shadow scheduling, tree LOD, mirror clipping and city culling passed');
