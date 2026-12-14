import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSky } from '../src/world/sky.js';
import { todState } from '../src/engine/timeOfDay.js';
import { bankBuildings, bankTrees, bankWall, createBankCladding } from '../src/world/bankDay.js';
import { crowdContactMatrix } from '../src/world/footContacts.js';
import { L } from '../src/world/layout.js';

const sky = createSky(), group = new THREE.Group();
const [front, roof] = bankBuildings([[610, 312, 44, 56, 170]]);
group.add(front, roof, bankWall(470), bankTrees(470));
const cladding = createBankCladding(group);
for (const m of group.children) {
  const g = m.geometry;
  for (const a of Object.values(g.attributes)) assert.ok(a.array.every(Number.isFinite));
  g.computeBoundingBox();
  assert.ok(g.boundingBox.min.x > 450, m.name + ' stays on the far shore');
}
const { position, cladding: uv, tileBounds: bounds } = front.geometry.attributes;
assert.equal(uv.count, position.count);
assert.equal(bounds.count, position.count);
for (let i = 0; i < position.count; i++) {
  assert.ok(bounds.getX(i) >= 0 && bounds.getX(i)+bounds.getZ(i)<=1);
  assert.ok(bounds.getY(i) >= .15 && bounds.getY(i)+bounds.getW(i)<1);
}

const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.basic.vertexShader, fragmentShader: THREE.ShaderLib.basic.fragmentShader };
front.material.onBeforeCompile(shader);
assert.match(shader.vertexShader, /atlasRect = tileBounds/);
assert.match(shader.fragmentShader, /textureGrad\(facadePhoto/);
const loads = new Map(), loader = THREE.TextureLoader.prototype.load;
try {
  THREE.TextureLoader.prototype.load = (url, callback) => {
    assert.ok(!loads.has(url), 'daylight assets requested once per city');
    loads.set(url, callback);
  };
  sky.setTime(todState(22*60)); cladding(0, false);
  assert.equal(loads.size, 0);
  sky.setTime(todState(12*60)); cladding(1, false);
  assert.equal(shader.uniforms.claddingMix.value, 0);
  // Player crossed the river or changed the hour while a texture was in flight.
  cladding(1, true); sky.setTime(todState(21*60));
  loads.get('/skyline/shanghai.jpg')(new THREE.Texture());
  loads.get('/skyline/day.webp')(new THREE.Texture());
  assert.equal(shader.uniforms.claddingMix.value, 0);
  assert.equal(sky.mesh.material.uniforms.day.value, 0);
  sky.setTime(todState(11*60)); cladding(1, false);
  assert.equal(shader.uniforms.claddingMix.value, 1);
  assert.equal(shader.uniforms.facadePhoto.value.colorSpace, THREE.SRGBColorSpace);
  assert.equal(sky.mesh.material.uniforms.skyMap.value.wrapS, THREE.RepeatWrapping);
  cladding(0, false);
  assert.equal(shader.uniforms.claddingMix.value, 0);
} finally {
  THREE.TextureLoader.prototype.load = loader;
}

const matrix = new THREE.Matrix4(), step = (L.stair.x1-L.stair.x0) / L.stair.steps;
for (let i=0; i<L.stair.steps; i++) {
  const x = L.stair.x0 + step*(i+.5);
  crowdContactMatrix(matrix, x, 0, 1);
  assert.ok(Math.abs(matrix.elements[13] - (i+1)*L.deckY/L.stair.steps) < .02);
}
console.log('Daylight materials, late texture completion, Pudong and stair contacts passed.');
