// Nobody in the crowd may be drawn in no tier at all (world/crowdView.js). Mars, 14 Dec 2026: "NPCs suddenly
// disappear". Once the full-person pool (`cap` bodies) was spent on other avatars, someone ranked near who was
// already wholly in the middle tier was turned away: dropped from the near set and from the middle tier, while
// their card stayed hidden behind a middle-tier figure no longer drawn. Only their contact shadow was left.
// Here: three avatars, five full people at a time (cap 13), the crowd moved about so the pool fills with two
// avatars and the third walks up. Every frame, everyone within the card range must be a visible full person, a
// middle-tier instance, or a card; and the newcomers must get full bodies (a retired idle body of another avatar).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

// ---- just enough of a browser: 2D canvases that draw nothing ----
globalThis.self = globalThis;
globalThis.createImageBitmap = async () => ({ width: 1, height: 1 });
const ctx2d = (c) => new Proxy({}, {
  get(t, k) {
    if (k in t) return t[k];
    if (k === 'canvas') return c;
    if (k === 'getImageData' || k === 'createImageData') return (...a) => { const w = a.length > 2 ? a[2] : (a[0].width ?? a[0]), h = a.length > 2 ? a[3] : (a[0].height ?? a[1]); return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; };
    if (k === 'measureText') return () => ({ width: 10 });
    if (/^create(Radial|Linear|Conic)Gradient$|^createPattern$/.test(k)) return () => ({ addColorStop() {} });
    return () => {};
  },
  set(t, k, v) { t[k] = v; return true; },
});
globalThis.document = { createElement: () => { const c = { width: 1, height: 1, style: {} }; c.getContext = () => ctx2d(c); return c; } };
const { mergeByMaterial, livePeople } = await import('../src/world/people.js');   // (after the shims: some modules draw at load)
const { createCrowdView } = await import('../src/world/crowdView.js');

const read = (path) => readFile(new URL('../public/people/' + path, import.meta.url));
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const load = async (path) => loader.parseAsync(Uint8Array.from(await read(path)).buffer, '');
const manifest = JSON.parse(await read('people.json'));
const roles = ['n8', 'n9', 'n10'];
const avatars = {};
for (const r of roles) { const { scene } = await load(manifest.cast[r].file); mergeByMaterial(scene); avatars[r] = scene; }
const { animations } = await load(manifest.clips.m.file);
const people = { manifest, avatars, clips: { m: animations }, umbrellaHand: { m: 'R' } };

const renderer = {
  toneMapping: THREE.NoToneMapping, autoClear: true, shadowMap: { enabled: false },
  getRenderTarget: () => null, setRenderTarget() {}, getClearColor: (c) => c, getClearAlpha: () => 1, setClearColor() {}, clear() {}, render() {},
};
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 600);
camera.position.set(0, 1.6, 0); camera.lookAt(0, 1.6, -10); camera.updateMatrixWorld();

// five of each avatar, standing about; `at` puts a group somewhere in front of you (z < 0) or far away
const agents = [];
for (const role of roles) for (let k = 0; k < 5; k++) agents.push({ id: agents.length, role, x: 0, y: 0, z: -200, heading: 0, v: 0, phase: 0, state: 'act', act: 'look', kind: 'local', scale: 1, gone: false });
const crowd = { agents, tours: [] };
const at = (role, z) => agents.filter((a) => a.role === role).forEach((a, k) => { a.x = (k - 2) * 1.6; a.z = z - (k % 2) * 0.8; a.heading = 0; });
const view = createCrowdView({ scene, renderer, people, crowd, roles, nearCount: 5, midCount: 40, camera, lod: false });
const cap = Math.max(5 * 2, 5 + 8);

// everyone the view drew this frame, tier by tier
const far = view.group.getObjectByName('crowd-impostors');
function drawn() {
  const out = new Map();
  for (const a of view.nearAgents()) {
    const root = view.bodyOf(a).person.root;
    if (root.visible && root.parent) out.set(a.id, 'near');
  }
  const m = new THREE.Matrix4(), p = new THREE.Vector3();
  view.group.traverse((o) => {
    if (!o.isInstancedMesh || o.name !== 'crowd-mid' || !o.visible) return;
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m); p.setFromMatrixPosition(m);
      const a = agents.find((q) => Math.abs(q.x - p.x) < 1e-3 && Math.abs(q.z - p.z) < 1e-3);
      if (a && !out.has(a.id)) out.set(a.id, 'mid');
    }
  });
  const ip = far.geometry.attributes.iPos.array, fade = far.geometry.attributes.iFade.array;
  for (let i = 0; i < far.geometry.instanceCount; i++) {
    if (ip[i * 4 + 1] === -1000 || fade[i] >= 1) continue;
    const a = agents.find((q) => Math.abs(q.x - ip[i * 4]) < 1e-3 && Math.abs(q.z - ip[i * 4 + 2]) < 1e-3);
    if (a && !out.has(a.id)) out.set(a.id, 'card');
  }
  return out;
}
let frames = 0, missing = 0;
function run(secs) {
  for (let t = 0; t < secs; t += 1 / 30) {
    view.update(1 / 30, camera.position, {});
    frames++;
    const d = drawn();
    for (const a of agents) if (!d.has(a.id)) { missing++; if (missing < 6) console.log('drawn in no tier:', a.role, a.id, `z ${a.z.toFixed(1)}`); }
  }
}
const tierOf = (role) => { const d = drawn(); return agents.filter((a) => a.role === role).map((a) => d.get(a.id)); };

at('n8', -7); at('n9', -60); at('n10', -90);
run(1.5);
assert.deepEqual(tierOf('n8'), Array(5).fill('near'), 'the five nearest are full people');
at('n8', -90); at('n9', -7); at('n10', -60);
run(1.5);
assert.deepEqual(tierOf('n9'), Array(5).fill('near'));
// n10 comes up to 20 m while n9 still fills the near set: n10 is the middle tier, wholly
at('n10', -20);
run(1.5);
assert.deepEqual(tierOf('n10'), Array(5).fill('mid'), 'next nearest: the middle tier');
// n9 walks off: n10, already in the middle tier, becomes the near set, with only cap - 10 bodies left to make
assert.equal(view.stats.bodies, 10);
at('n9', -95);
run(0.1);
assert.equal(missing, 0, 'everyone is drawn in some tier, every frame');
run(1.5);
assert.deepEqual(tierOf('n10'), Array(5).fill('near'), 'idle bodies of other avatars are retired to make room');
assert.equal(view.stats.bodies, cap, 'never more than the cap');
assert.ok(view.stats.retired >= 2, `retired ${view.stats.retired}`);
// and back: the first avatar again, over and over; nothing builds up
for (let k = 0; k < 6; k++) {
  const [near, away] = k % 2 ? ['n10', 'n8'] : ['n8', 'n10'];
  at(near, -6); at(away, -25); at('n9', -95);
  run(1.2);
}
assert.equal(missing, 0, `drawn in no tier: ${missing} person-frames`);
const roots = view.group.children.filter((c) => c.getObjectByProperty('isSkinnedMesh', true)).length;
assert.equal(roots, view.stats.bodies, 'retired bodies leave the scene');
assert.equal(livePeople(), view.stats.bodies, 'and the culling list');
console.log(`PASS  everyone drawn in some tier for ${frames} frames; ${view.stats.retired} bodies retired, ${view.stats.bodies}/${cap} kept`);

// Every middle-tier slot of a single role is taken before pending near
// figures submit their draws. Keep the latter on cards until the full-body
// pass can place them at the correct coordinates, without starving them.
{
  const line = Array.from({length: 13}, (_, i) => ({
    ...agents[0], id: i, x: 0, z: -18 - i * 0.7, role: 'n8',
  }));
  const test = createCrowdView({
    scene: new THREE.Scene(), renderer, people, camera, lod: false, roles: ['n8'],
    crowd: {agents: line, tours: []}, nearCount: 5, midCount: 8,
  });
  const cards = test.group.getObjectByName('crowd-impostors').geometry;
  test.update(1 / 30, camera.position);
  assert.equal(test.stats.mid, 8);
  assert.equal(test.stats.overflow, 5);
  assert.equal(test.stats.recovered, 5);
  assert.equal(test.stats.near, 0, 'no late promotion of unpositioned bodies');
  for (let i = 0; i < 5; i++) {
    assert.equal(cards.attributes.iPos.getY(i), line[i].y);
    assert.equal(cards.attributes.iFade.getX(i), 0, 'full card after a rejected push');
  }
  for (let i = 0; i < 20; i++) test.update(1 / 30, camera.position);
  for (const a of line.slice(0, 5)) {
    const b = test.bodyOf(a);
    assert.ok(b?.person.root.visible, 'a rejected middle-tier draw must not stall promotion');
    assert.equal(b.person.root.position.z, a.z, 'promoted bodies are placed on their own marks');
  }
  console.log('PASS  five pending bodies keep cards through a full middle tier and reach the near tier');
}
