import assert from 'node:assert/strict';
import * as THREE from 'three';
import { noLongerThan, warmPasses, warmShaders, warmShadows, warmVisibleShaders } from '../src/engine/warmup.js';
import { regionalInterior } from '../src/world/regions.js';
import { splitActions } from '../src/world/people.js';

const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
const front = new THREE.Mesh(new THREE.BoxGeometry()), back = front.clone(), hidden = new THREE.Group();
front.position.z = -5;
back.position.z = 5;
hidden.visible = false;
hidden.add(front.clone());
scene.add(front, back, hidden);
// The scene is drawn into the composer's render target, so the warm-up builds its programs with a
// render target bound (no tone mapping or sRGB output), and puts the canvas back afterwards.
let bound = null, compiled = 0;
const renderer = {
  getRenderTarget: () => bound, setRenderTarget(t) { bound = t; },
  extensions: { get: () => null }, properties: { get: () => ({}) },
  compile(batch, cam, target) {
    compiled++;
    assert.equal(cam, camera);
    assert.equal(target, scene);
    assert.ok(bound && bound.isRenderTarget, 'warm-up compiles for a render target');
    const visits = [];
    batch.traverse(o => visits.push(o));
    assert.deepEqual(visits, [front]);
    assert.equal(front.parent, scene);
    return new Set();
  },
};
warmVisibleShaders(renderer, scene, camera);
assert.equal(bound, null);
await warmShaders(renderer, scene, camera);
assert.equal(bound, null);
assert.equal(compiled, 2);

// The boot's warm-ups: every direction (the environment capture), hidden things when asked, the programs
// finished once each (where the browser builds in the background, once it has), and progress to 1.
{
  const programs = new Map(), finished = [];
  const program = (m) => {
    if (!programs.has(m)) {
      let polls = 0;
      programs.set(m, { program: {}, isReady: () => ++polls > 2, getUniforms() { finished.push(m); } });
    }
    return programs.get(m);
  };
  const seen = [];
  const r = {
    getRenderTarget: () => bound, setRenderTarget(t) { bound = t; },
    extensions: { get: (name) => (name === 'KHR_parallel_shader_compile' ? {} : null) },
    properties: { get: (o) => (o.isMaterial ? { currentProgram: program(o) } : {}) },
    shadowMap: { enabled: true, type: THREE.PCFShadowMap },
    compile(batch, cam, target) {
      const mats = new Set();
      batch.traverse((o) => { seen.push(o); mats.add(o.material); });
      return mats;
    },
  };
  const progress = [];
  await warmShaders(r, scene, camera, { view: false, onProgress: (f) => progress.push(f) });
  assert.deepEqual(seen, [front, back]);
  assert.equal(finished.length, 1);                               // one material, one program, finished once
  assert.equal(progress.at(-1), 1);
  assert.ok(progress.every((f, i) => i === 0 || f >= progress[i - 1]), 'progress only moves forward');
  seen.length = 0;
  await warmShaders(r, scene, camera, { view: false, hidden: true });
  assert.equal(seen.length, 3);

  // The shadow maps' programs: each caster draws with a depth material shaped after its own (a front face
  // casts from its back), built in a scene whose only light has no type but casts a shadow; the casters
  // get their own materials back.
  const caster = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ alphaTest: 0.5 }));
  const custom = new THREE.MeshDepthMaterial();
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  caster.castShadow = leaf.castShadow = true;
  leaf.customDepthMaterial = custom;
  const shady = new THREE.Scene();
  shady.add(caster, leaf, new THREE.Mesh(new THREE.BoxGeometry()));   // (the last casts no shadow)
  const own = caster.material;
  const drawn = [];
  r.compile = (batch, cam, target) => {
    const lights = [];
    target.traverse((o) => { if (o.isLight) lights.push(o); });
    assert.equal(lights.length, 1);
    assert.ok(lights[0].castShadow && !lights[0].isDirectionalLight && !lights[0].isSpotLight && !lights[0].isPointLight);
    assert.ok(bound && bound.isRenderTarget);
    const mats = new Set();
    batch.traverse((o) => { drawn.push([o, o.material]); mats.add(o.material); });
    return mats;
  };
  await warmShadows(r, shady, camera);
  assert.equal(drawn.length, 2);
  const [[a, depth], [b, leafDepth]] = drawn;
  assert.equal(a, caster);
  assert.ok(depth.isMeshDepthMaterial);
  assert.equal(depth.side, THREE.BackSide);
  assert.equal(depth.alphaTest, 0.5);
  assert.equal(b, leaf);
  assert.equal(leafDepth, custom);
  assert.equal(caster.material, own);
  assert.ok(leaf.material.isMeshBasicMaterial);
  assert.equal(bound, null);

  // The post-processing: each pass's shader materials, one nested in a pass of its own, built on a
  // triangle like the passes' own (no normals); the last enabled pass for the canvas, the rest offscreen.
  const shader = () => new THREE.ShaderMaterial();
  const first = { isPass: true, enabled: true, material: shader(), copy: { isPass: true, material: shader() } };
  const off = { isPass: true, enabled: false, material: shader() };
  const last = { isPass: true, enabled: true, fsQuad: { material: shader() } };
  const built = [];
  r.compile = (mesh) => {
    assert.ok(mesh.geometry.attributes.position && mesh.geometry.attributes.uv && !mesh.geometry.attributes.normal);
    built.push([mesh.material, bound]);
    return new Set([mesh.material]);
  };
  await warmPasses(r, [first, off, last]);
  assert.deepEqual(built.map(([m]) => m), [first.material, first.copy.material, last.fsQuad.material]);
  assert.ok(built[0][1].isRenderTarget && built[1][1].isRenderTarget);
  assert.equal(built[2][1], null);
  assert.equal(bound, null);

  // The wait for the browser ends: a program deleted meanwhile (its material disposed) is passed over, and
  // one whose answer never comes (a deleted program's is null for good) is finished as it is.
  const stuck = { program: {}, isReady: () => null, getUniforms() { finished.push('stuck'); } };
  const gone = { program: undefined, isReady: () => null, getUniforms() { finished.push('gone'); } };
  const mats = [shader(), shader()];
  programs.set(mats[0], stuck); programs.set(mats[1], gone);
  r.compile = () => new Set(mats);
  finished.length = 0;
  const t0 = performance.now();
  await warmPasses(r, [first]);
  assert.deepEqual(finished, ['stuck']);
  assert.ok(performance.now() - t0 < 4000, 'a program that never answers holds the warm-up a moment, not for good');
}

// The boot waits for a warm-up no longer than its budget, and goes on if one fails.
{
  const warn = console.warn;
  const said = [];
  console.warn = (...a) => said.push(a[0]);
  try {
    let t0 = performance.now();
    await noLongerThan(50, 'stuck', new Promise(() => {}));
    assert.ok(performance.now() - t0 < 1000);
    await noLongerThan(1000, 'broken', Promise.reject(new Error('no context')));
    t0 = performance.now();
    assert.equal(await noLongerThan(1000, 'fine', Promise.resolve(7)).then(() => 'went on'), 'went on');
    assert.ok(performance.now() - t0 < 500);
  } finally { console.warn = warn; }
  assert.equal(said.length, 2);
  assert.match(said[0], /stuck/);
  assert.match(said[1], /broken/);
}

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
