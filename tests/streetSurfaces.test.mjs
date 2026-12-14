import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { pillarFinish, cab, wagon, reshape, cabinMesh, wheelCovers } from '../src/world/fleetCabin.js';
import { vehicleContacts } from '../src/world/vehicleContacts.js';
import { tyreSeat, FLEET_MODELS } from '../src/world/fleet.js';
import { finishCoachwork } from '../src/world/vehicleGlass.js';
import { axleAt, rollingAxles } from '../src/world/fleetWheels.js';
import { streetLeaves, planterFinish } from '../src/world/streetPlanting.js';
import { streetFinishes } from '../src/world/streetFinishes.js';
import { weatherUniforms, trafficPaint } from '../src/world/materials.js';
import { TOD } from '../src/world/dayNight.js';
import { Batch } from '../src/world/geo.js';
import { L, deckLamps, CLUE_LAMP_Z, DECK_LAMP_X, colliders } from '../src/world/layout.js';
import { buildSteps, streetContacts, planterFootings } from '../src/world/streetSurfaces.js';

const { x0, x1, halfW, steps } = L.stair;
const deck = new Batch(), rail = new Batch();
deck.floor(x1, L.deckEdgeX, -halfW, halfW, L.deckY, 4.8);
buildSteps(deck, rail);
const g = deck.geometry(), { position, normal, color, uv } = g.attributes;
const near = (a, b) => Math.abs(a - b) < 1e-5;
assert.equal(color.count, position.count);
const chamfers = new Set(), height = new Set();
for (let i = 6; i < position.count; i++) {
  const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
  assert.ok(normal.getX(i) <= 0 && normal.getY(i) >= 0 && normal.getZ(i) === 0);
  assert.ok(near(Math.hypot(normal.getX(i), normal.getY(i)), 1));
  if (near(normal.getY(i), 1)) height.add(y);
  if (normal.getY(i) > .5 && normal.getY(i) < .9) chamfers.add(x.toFixed(2));
  // Both landings meet the stair. The upper landing shares its UV.
  if (near(x, x0)) assert.ok(near(y, L.curbH));
  if (near(x, x1)) assert.ok(near(y, L.deckY) && near(uv.getX(i), x1 / 4.8));
  assert.ok(near(uv.getY(i), -z / 4.8));
  if (near(Math.abs(z), halfW)) assert.ok(color.getX(i) < .5);
}
assert.equal(height.size, steps);
assert.equal(chamfers.size, 2 * (steps - 1));
assert.ok(!rail.empty);
assert.ok(position.count / 3 < 1100);
const contacts = streetContacts(), shadow = contacts.geometry.toNonIndexed();
assert.equal(contacts.material.depthWrite, false);
assert.equal(contacts.material.transparent, true);
assert.equal(shadow.attributes.color.itemSize, 4);
shadow.computeVertexNormals();
for (let i = 0; i < shadow.attributes.normal.count; i++) {
  assert.equal(shadow.attributes.normal.getY(i), 1);
  assert.ok(shadow.attributes.position.getX(i) <= L.deckEdgeX);
}
console.log('Street geometry OK', position.count / 3, 'deck sample triangles,', shadow.attributes.position.count / 3, 'contact triangles');

// A local road frame must not be applied twice. Retire inactive bodies from
// the packed instance list as soon as a simulation step hides a passenger.
const traffic = vehicleContacts([{ len: 12, width: 2.55 }, { len: 5, width: 1.91 }]);
const cars = [{ g: new THREE.Group() }, { g: new THREE.Group() }];
cars[0].g.visible = false;
cars[1].g.position.set(-12, 0, 8);
cars[1].g.rotation.y = Math.PI / 2;
cars[1].g.updateMatrix();
traffic.update(cars);
assert.equal(traffic.mesh.count, 1);
assert.equal(traffic.mesh.material.depthWrite, false);
assert.equal(traffic.mesh.material.transparent, true);
const world = new THREE.Matrix4();
traffic.mesh.getMatrixAt(0, world);
const centre = new THREE.Vector3().setFromMatrixPosition(world);
const nose = new THREE.Vector3(0, 0, .5).applyMatrix4(world);
assert.deepEqual(centre.toArray(), [-12, 0, 8]);
assert.ok(near(nose.z, centre.z) && nose.x > centre.x + 2.5 && nose.x < centre.x + 3.5);
cars[1].g.visible = false;
traffic.update(cars);
assert.equal(traffic.mesh.count, 0);

// Check both processed meshes directly. Measure ground clearance for
// each tyre separately, including the leading axle that used to float.
const han = FLEET_MODELS['byd-han'];
const { data, width, height: maskHeight } = traffic.mesh.material.map.image;
const alpha = (x, z) => {
  const u = Math.floor((.5 + x / (1.64 * han.width)) * width);
  const v = Math.floor((.5 - z / (1.28 * han.len)) * maskHeight);
  return data[4 * (v * width + u) + 3];
};
for (const [lod, file] of [han.file, han.far].entries()) {
  const bytes = readFileSync(new URL('../public/models/cars/' + file, import.meta.url));
  const end = 20 + bytes.readUInt32LE(12);
  const glb = JSON.parse(bytes.toString('utf8', 20, end));
  const parts = glb.meshes.flatMap(m => m.primitives);
  const geometry = kind => {
    const part = parts.find(p => glb.materials[p.material].name === kind);
    const pos = glb.accessors[part.attributes.POSITION], view = glb.bufferViews[pos.bufferView];
    assert.equal(pos.componentType, 5126);
    const start = end + 8 + (view.byteOffset || 0) + (pos.byteOffset || 0);
    const verts = Array.from({ length: pos.count }, (_, i) => {
      const off = start + i * (view.byteStride || 12);
      return new THREE.Vector3(bytes.readFloatLE(off), bytes.readFloatLE(off + 4), bytes.readFloatLE(off + 8));
    });
    const idx = glb.accessors[part.indices], iv = glb.bufferViews[idx.bufferView];
    assert.equal(idx.componentType, 5123);
    const first = end + 8 + (iv.byteOffset || 0) + (idx.byteOffset || 0);
    const axes = verts.map(v => axleAt(kind, v.x, v.y, v.z));
    // A face spanning two axles, or a rim and the body, would tear on rotation.
    for (let i = 0; i < idx.count; i += 3) {
      const offset = first + i * 2, a = axes[bytes.readUInt16LE(offset)];
      assert.equal(a, axes[bytes.readUInt16LE(offset + 2)]);
      assert.equal(a, axes[bytes.readUInt16LE(offset + 4)]);
    }
    // Front disc metal is included in the black primitive on this asset.
    assert.ok(axes.includes(-1) && (kind === 'disc' || axes.includes(1)), kind);
    if (kind === 'chrome') assert.ok(axes.includes(0));
    return verts;
  };
  geometry('chrome'); geometry('black'); geometry('disc');
  const tyre = geometry('tyre'), point = new THREE.Vector3();
  // Near tyres roll against the road. At a distance, the decimated
  // rubber retains its fixed silhouette and only the inner parts turn.
  for (let step = 0; step < (lod ? 1 : 72); step++) {
    const angle = Math.PI * step / 36, c = Math.cos(angle), s = Math.sin(angle);
    const lowest = Array(4).fill(Infinity);
    for (const vertex of tyre) {
      const cy = vertex.z > 0 ? .3884 : .3524, cz = vertex.z > 0 ? 1.568 : -1.446;
      const y = vertex.y - cy, z = vertex.z - cz;
      point.set(vertex.x, cy + c * y - s * z, cz + s * y + c * z).applyMatrix4(tyreSeat[lod]);
      const k = (point.x > 0 ? 1 : 0) + (point.z > 0 ? 2 : 0);
      lowest[k] = Math.min(lowest[k], point.y);
      if (point.y <= 0) assert.ok(alpha(point.x, point.z) > 200);
    }
    assert.ok(lowest.every(y => y <= 0 && y > -.012));
  }
}
const rolling = rollingAxles(2);
const piece = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
rolling.attach(piece, 'tyre');
rolling.set(0, 0); rolling.set(1, .345 * Math.PI / 2); rolling.sync();
const turn = piece.geometry.attributes.wheelTurn;
assert.ok(near(turn.getX(0), 1) && near(turn.getY(0), 0));
assert.ok(near(turn.getX(1), 0) && near(turn.getY(1), 1));
assert.ok(alpha(.83, .1) < 145);
const tint = new THREE.MeshStandardMaterial(), body = new THREE.MeshStandardMaterial();
finishCoachwork(tint, true);
finishCoachwork(body, false);
assert.notEqual(tint.customProgramCacheKey(), body.customProgramCacheKey());
for (const m of [tint, body]) {
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  m.onBeforeCompile(shader);
  assert.equal(shader.uniforms.coachDay, TOD.day);
  assert.match(shader.fragmentShader, /fromProbe/);
}
console.log('Near and far tyre clearance, four contact patches and coachwork shaders OK');

// Leaf cards in a single batch must remain face up on the pavement and
// retain their per-leaf colour and atlas cell through the batch merge.
const litter = new Batch(), leaves = streetLeaves(litter, 244);
for (let k = 0; k < 13; k++) leaves.fallen(-10, .015, k, .12);
leaves.finish();
const attributes = litter.geometry().attributes;
assert.equal(attributes.position.count, 13 * 6);
assert.equal(attributes.color.count, attributes.position.count);
for (let i = 0; i < attributes.normal.count; i++) assert.ok(near(attributes.normal.getY(i), 1));
for (const n of attributes.uv.array) assert.ok(n > 0 && n < 1);

// Both sections should share the scans, and the metal/glass response should
// follow the same shared uniforms as the weather and the night lighting.
const materials = {}, palette = streetFinishes(materials);
assert.equal(streetFinishes(materials), palette);
assert.equal(palette.granite.map.colorSpace, THREE.SRGBColorSpace);
assert.equal(palette.granite.normalMap.colorSpace, THREE.NoColorSpace);
assert.equal(palette.granite.roughnessMap.colorSpace, THREE.NoColorSpace);
function uniformsOf(material) {
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  material.onBeforeCompile(shader);
  return shader.uniforms;
}
assert.equal(uniformsOf(palette.granite).streetDamp, weatherUniforms.groundDamp);
assert.equal(uniformsOf(palette.lampGlass).streetLamps, TOD.lamps);
// The plinth meets the pavement and its iron top covers no more than
// the original foot height. A misplaced planter must not acquire a gap.
const stone = new Batch(), metal = new Batch();
planterFootings(stone, metal);
assert.ok(!stone.empty && !metal.empty);
const foot = metal.geometry();
foot.computeBoundingBox();
assert.ok(near(foot.boundingBox.min.y, L.curbH));
assert.ok(foot.boundingBox.max.y < L.curbH + .15);
console.log('Vehicle contact transforms, planter bases, street foliage, stone and lamp maps OK');

// The visible and shadow passes must apply the same per-instance variation
// to the flower heads, including across different street section batches.
const blooms = planterFinish();
const main = { ...THREE.ShaderLib.standard }, depth = { ...THREE.ShaderLib.depth };
blooms.material.onBeforeCompile(main);
blooms.depth.onBeforeCompile(depth);
const variation = shader => shader.vertexShader.split('#include <begin_vertex>')[1].split('#include <morphtarget_vertex>')[0];
assert.match(variation(main), /instanceMatrix/);
assert.equal(variation(main), variation(depth));

for (const profile of [cab, wagon]) {
  // The same deformation is used for both resolution tiers.
  const sample = new THREE.BufferGeometry();
  sample.setAttribute('position', new THREE.Float32BufferAttribute([
    0, .4, 1.7, .37, 1.48, -1.2, .82, 1.1, -.5, .25, .82, 1.5,
  ], 3));
  sample.setAttribute('normal', new THREE.Float32BufferAttribute([
    1, 0, 0, 0, 1, 0, .8, .6, 0, 0, 0, 1,
  ], 3));
  const { position, normal } = sample.attributes;
  const seat = position.array.slice(0, 3);
  reshape(sample, profile);
  assert.deepEqual(position.array.slice(0, 3), seat);
  assert.ok(Math.abs(position.getY(1) - 1.48 - profile.rise) < 1e-5);
  assert.ok(Math.abs(position.getZ(1) + 1.2 + profile.rake) < 1e-5);
  for (let i = 0; i < normal.count; i++)
    assert.ok(Math.abs(new THREE.Vector3().fromBufferAttribute(normal, i).length() - 1) < 1e-5);
}
for (const profile of [null, cab, wagon]) {
  const mesh = cabinMesh(profile);
  const { position, color } = mesh.geometry.attributes;
  assert.equal(color.count, position.count);
  assert.ok(position.array.every(Number.isFinite));
  mesh.geometry.computeBoundingBox();
  assert.ok(mesh.geometry.boundingBox.max.y < 1.55 + (profile?.rise || 0));
  mesh.geometry.dispose();
  mesh.material.dispose();
}
console.log('PASS  fleet profiles retain axle alignment, cabin clearance and normal lengths');
{
  const road = trafficPaint({ map: new THREE.Texture(), alphaTest: .5 });
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  road.onBeforeCompile(shader);
  assert.match(shader.fragmentShader, /tyreBand\(vPaintXZ\)/);
  assert.match(shader.fragmentShader, /texture2D\(map, qa\)/);
  assert.match(shader.fragmentShader, /texture2D\(map, qb\)/);
  assert.doesNotMatch(shader.fragmentShader, /texture2D\( map, vMapUv \)/);
  for (const profile of [cab, wagon]) {
    const cover = wheelCovers(profile);
    const p = cover.geometry.attributes.position;
    const axles = new Set();
    for (let i = 0; i < p.count; i++) {
      const side = Math.sign(p.getX(i));
      const axle = axleAt(cover.material.name, p.getX(i), p.getY(i), p.getZ(i));
      assert.equal(axle, Math.sign(p.getZ(i)));
      axles.add([side, axle].join(','));
    }
    assert.equal(axles.size, 4);
    cover.geometry.dispose();
    cover.material.dispose();
  }
}
console.log('PASS  two world-space paint samples, tyre film and four rolling hub covers');

{
  const trim = [];
  for (const profile of [null, cab, wagon]) {
    const sample = new THREE.BufferGeometry();
    sample.setAttribute('position', new THREE.Float32BufferAttribute([
      .65,1.1,-1.2, -.65,1.1,-1.2, .71,.76,2.35, .69,.83,-2.24,
    ],3));
    pillarFinish(sample, profile);
    const color = sample.attributes.color;
    assert.equal(color.getX(0), color.getX(1));
    assert.equal(color.getX(2), 1);
    assert.equal(color.getX(3), 1);
    trim.push(color.getX(0));
  }
  assert.ok(trim[0] > trim[1] && trim[1] > trim[2]);
}
console.log('PASS  C-pillar finishes independent of head and tail lamps');

assert.equal(deckLamps.filter(z => z === CLUE_LAMP_Z).length, 1);
assert.ok(colliders.some(c => c.minX < DECK_LAMP_X && c.maxX > DECK_LAMP_X &&
  c.minZ < CLUE_LAMP_Z && c.maxZ > CLUE_LAMP_Z && c.tag === 'lamp'));
console.log('PASS  exactly one lamp at the notice, including its collision footprint');

// The planted bed has foliage on top, on the two long sides and at both
// ends. The original atlas and the same two draw batches serve all five.
const inner = new Batch(), shoots = new Batch(), bed = streetLeaves(shoots, 333);
bed.bed(inner, 0, 0, 0, 2.5, 11.3);
bed.finish();
assert.equal(inner.list.length, 1);
assert.equal(shoots.list.length, 1);
const foliage = shoots.geometry();
foliage.computeBoundingBox();
assert.ok(foliage.boundingBox.min.x < -1.25 && foliage.boundingBox.max.x > 1.25);
assert.ok(foliage.boundingBox.min.z < -5.65 && foliage.boundingBox.max.z > 5.65);
assert.ok(foliage.boundingBox.max.y > .38);
assert.equal(palette.hedge.map, palette.topiary.map);
assert.equal(palette.hedge.transparent, false);
console.log('PASS  rounded planted beds share the original scanned leaf atlas');
