// Check the walking hoodie seen from the stairs at both levels of detail.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createPerson, mergeByMaterial } from '../src/world/people.js';
import { accessoriesFor, makeLook, markZones, patchLook, lookUniforms, wearAccessories } from '../src/world/crowdLooks.js';
import { createCrowdMid } from '../src/world/crowdMid.js';
import { stairGait } from '../src/world/stairGait.js';
import { L } from '../src/world/layout.js';
import { pedestrianHands } from '../src/world/pedestrianHands.js';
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

// A mask must be one continuous piece. Retaining whole cheek triangles
// used to leave isolated points on the neck on some faces.
const female = (await load(manifest.clips.f.file)).animations;
let fitted = 0;
for (const key of Object.keys(manifest.cast).filter(k => /^n\d+$/.test(k))) {
  const { scene } = await load(manifest.cast[key].file);
  mergeByMaterial(scene);
  const actor = createPerson({ manifest, avatars: { [key]: scene }, clips: { m: animations, f: female }, umbrellaHand: { m: 'R', f: 'L' } }, key);
  const kit = accessoriesFor(actor, scene);
  assert.ok(kit.mask, 'Missing mask on ' + key);
  const mask = kit.mask.obj, g = mask.geometry;
  assert.equal(mask.parent.name, 'Bip01_Head');
  const corners = g.attributes.position;
  assert.ok(corners.array.every(Number.isFinite));
  assert.ok(g.index);
  const graph = Array.from({ length: corners.count }, () => []);
  for (let i = 0; i < g.index.count; i += 3) {
    const a = g.index.getX(i), b = g.index.getX(i+1), c = g.index.getX(i+2);
    graph[a].push(b,c); graph[b].push(a,c); graph[c].push(a,b);
  }
  const connected = new Set([0]);
  for (const i of connected) for (const j of graph[i]) connected.add(j);
  assert.equal(connected.size, corners.count, key + ' mask has loose triangles');
  actor.withRestPose(() => {
    actor.root.updateMatrixWorld(true);
    box.setFromObject(mask,true);
    const lip = actor.root.getObjectByName('Bip01_MBottomLip');
    const eye = actor.root.getObjectByName('Bip01_LEye');
    const lipY = lip.getWorldPosition(point).y, eyeY = eye.getWorldPosition(point).y;
    assert.ok(box.min.y > lipY - .05 && box.min.y < lipY, key + ' hem misses the jaw');
    assert.ok(box.max.y < eyeY && box.max.y > lipY, key + ' upper seam misses the face');
  });
  const hands = pedestrianHands(actor);
  const joint = side => actor.root.getObjectByName('Bip01_' + side + '_Finger21').quaternion;
  const l = joint('L').clone(), r = joint('R').clone();
  for (let i = 0; i < 40; i++) {
    hands.apply(i*.24, .85, false, true);
    assert.ok(joint('R').equals(r), key + ' changed the phone hand');
    assert.ok(joint('L').angleTo(l) > .18 && joint('L').angleTo(l) < .4);
    hands.restore();
    assert.ok(joint('L').equals(l), key + ' accumulated finger curl');
  }
  hands.apply(1, 1, true, false);
  assert.ok(joint('L').equals(l) && joint('R').angleTo(r) > .18);
  hands.restore();
  assert.ok(joint('R').equals(r));
  const gait = stairGait(actor, scene);
  const legs = ['L','R'].map(side => ({
    foot: actor.root.getObjectByName('Bip01_' + side + '_Foot'),
    toe: actor.root.getObjectByName('Bip01_' + side + '_Toe0'),
  }));
  actor.play('walk',0);
  const { x0, x1, steps } = L.stair, rise = L.deckY / steps, run = (x1-x0) / steps;
  for (const sign of [-1,1]) {
    actor.root.rotation.y = sign * Math.PI/2;
    for (let frame = 0; frame < steps * 6; frame++) {
      const progress = (sign === 1 ? 0 : steps) + sign * (frame + .5) / 6;
      const k = Math.floor(progress);
      actor.root.position.set(x0 + progress*run, progress*rise, 0);
      actor.update(.05, null);
      actor.root.updateMatrixWorld(true);
      const {foot,toe} = legs[k & 1], rest = foot.quaternion.clone();
      gait.apply();
      const sole = toe.getWorldPosition(point);
      assert.ok(Math.abs(sole.x - (x0 + (k+.5)*run)) < .105, key + ' misses tread ' + k + ' x=' + sole.x);
      assert.ok(Math.abs(sole.y - (k+1)*rise) < .023, key + ' misses tread ' + k + ' y=' + sole.y);
      gait.restore();
      assert.ok(foot.quaternion.equals(rest));
    }
  }
  fitted++;
  actor.dispose();
}
assert.equal(fitted,10);
console.log('PASS  2400 stair support poses including first and last treads, both directions on 10 pedestrian rigs');
console.log('PASS  connected face coverings fitted to ' + fitted + ' pedestrian rigs');

// Rerank a real gait from mid to near at a deliberately saturated pool.
// Stub just the atlas render target and the contact-shadow canvas. Check
// the same frame's skinned draw counts and actual billboard attributes.
{
  const noop = () => {};
  const renderer = {
    getRenderTarget: () => null, getClearColor: c => c, getClearAlpha: () => 1,
    clear: noop, setClearColor: noop, setRenderTarget: noop, render: noop, shadowMap: {},
  };
  const agents = Array.from({ length: 18 }, (_, id) => ({
    id, x: 0, y: 3, z: -4 - id * .52, heading: 0, v: 1.2, phase: .2, role: 'n10',
  }));
  const ctx = { createRadialGradient: () => ({ addColorStop: noop }), fillRect: noop, save: noop, restore: noop, translate: noop, fillText: noop, strokeRect: noop, beginPath: noop, arc: noop, fill: noop };
  const saved = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  try {
    const { createCrowdView } = await import('../src/world/crowdView.js');
    const view = createCrowdView({
      renderer, people, roles, crowd: { agents, tours: [] }, scene: new THREE.Scene(),
      nearCount: 1, midCount: 8, lod: false,
    });
    const cards = view.group.getObjectByName('crowd-impostors').geometry;
    const eye = new THREE.Vector3(0, 4.68, 0);
    let overflow = false, held = false;
    for (const limit of [1, 18, 1, 12, 18, 1]) {
      view.setNearCount(limit);
      for (let i = 0; i < 8; i++) {
        view.update(.05, eye, {});
        const { near, mid, held: wait, overflow: rejected } = view.stats;
        overflow ||= rejected > 0;
        held ||= wait > 0;
        let count = 0;
        for (let j = 0; j < cards.instanceCount; j++) {
          if (cards.attributes.iPos.getY(j) >= 0 && cards.attributes.iFade.getX(j) < 1) count++;
        }
        // Some fading bodies can also have a card, so count those once.
        let solid = 0;
        const m = view.group.getObjectByName('crowd-mid');
        assert.equal(m.count, mid);
        for (let j = 0; j < m.count; j++) if (m.geometry.attributes.iAnim.getW(j) === 1) solid++;
        assert.equal(near + solid + count, agents.length, 'unrepresented pedestrian after reranking');
      }
    }
    assert.ok(held && overflow);
    // A stalled browser may spend several seconds presenting one frame.
    // Pausing a photo pose must stop both the clip and its rail state.
    for (const a of agents) { a.state = 'act'; a.act = 'photo'; a.v = 0; }
    view.setNearCount(0);
    for (let i = 0; i < 12; i++) view.update(.05, eye, {});
    const stream = view.group.getObjectByName('crowd-mid').geometry.attributes.iAnim;
    const snapshot = stream.array.slice();
    const clock = view.stats.animationTime;
    const now = Object.getOwnPropertyDescriptor(performance,'now');
    try {
      Object.defineProperty(performance,'now',{ configurable:true, value: () => 702746.27 });
      view.update(0,eye,{});
      assert.equal(view.stats.animationTime,clock);
      assert.deepEqual(stream.array,snapshot);
      view.update(.05,eye,{});
      assert.equal(view.stats.animationTime,clock+.05);
    } finally {
      if (now) Object.defineProperty(performance,'now',now);
      else delete performance.now;
    }
    console.log('PASS  a paused photo pose ignores wall clock jumps');
  } finally {
    if (saved === undefined) delete globalThis.document;
    else globalThis.document = saved;
  }
  console.log('PASS  no missing bodies when the near pool and skinned batch both fill');
}

{
  for (const [instanced,hair] of [[false,false],[true,false],[false,true]]) {
    const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
    patchLook(shader, { instanced, hair, uniforms: lookUniforms(), ref: { lum: [1,1,1] } });
    assert.equal(shader.vertexShader.includes('float strain'), !instanced && !hair);
  }
  console.log('PASS  strain creases confined to the close skinned clothing shader');
}
