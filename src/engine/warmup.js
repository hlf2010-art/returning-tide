import * as THREE from 'three';

// Shader warm-up. A program depends on where it draws: into a render target (the composer's HDR
// buffer, the environment capture's cube, the river mirror) it leaves out tone mapping and the sRGB
// conversion; to the canvas it has both. The game draws its scene into the composer's target, so
// programs built with the canvas bound are never used (at boot that was over a hundred extra builds).
// These are built with a small target bound instead.
let offscreen = null;
const target = () => (offscreen ||= new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false }));

// What a render would draw: visible, on the camera's layers and, with a frustum, in view.
// WebGLRenderer.compile traverses even hidden descendants, so it gets a filtered traversal without
// reparenting meshes; the real scene stays the target for lights and fog.
function drawable(scene, camera, frustum, hidden = false) {
  const list = [];
  scene[hidden ? 'traverse' : 'traverseVisible']((o) => {
    if (!o.material || !camera.layers.test(o.layers)) return;
    if (frustum && o.frustumCulled && !o.isSkinnedMesh && !o.isInstancedMesh &&
        (o.isSprite ? !frustum.intersectsSprite(o) : o.geometry && !frustum.intersectsObject(o))) return;
    list.push(o);
  });
  return list;
}
const batchOf = (objects) => {
  const batch = new THREE.Group();
  batch.traverse = (visit) => { for (const o of objects) visit(o); };
  return batch;
};
function compileOffscreen(renderer, batch, camera, scene) {
  const prev = renderer.getRenderTarget();
  renderer.setRenderTarget(target());
  try { return renderer.compile(batch, camera, scene); } finally { renderer.setRenderTarget(prev); }
}

// Synchronous: build the programs for what the camera sees now (tools; the boot uses warmShaders).
export function warmVisibleShaders(renderer, scene, camera) {
  scene.updateMatrixWorld();
  camera.updateWorldMatrix(true, false);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  );
  return compileOffscreen(renderer, batchOf(drawable(scene, camera, frustum)), camera, scene);
}

// Handing the main thread back between steps: a timer, so the title's frames, input and other timers get
// their turn (scheduler.yield() would put these steps ahead of them). In a hidden tab timers wait up to a
// second, so there a message stands in for the timer.
let channel = null;
const queued = [];
const later = (ms) => new Promise((resolve) => {
  if (!globalThis.document?.hidden) { setTimeout(resolve, ms); return; }
  if (!channel) { channel = new MessageChannel(); channel.port1.onmessage = () => queued.shift()?.(); }
  const until = performance.now() + ms;
  const tick = () => { if (performance.now() >= until) resolve(); else { queued.push(tick); channel.port2.postMessage(0); } };
  tick();
});
const nextTask = () => later(0);

// For the boot: a warm-up only takes work off the first frames, so one that fails, or runs past ms, must
// not hold the game back. Past ms it goes on in the background, and what it hasn't built yet the first
// frames build, as they did before there was a warm-up.
export function noLongerThan(ms, what, job) {
  let timer;
  const over = new Promise((resolve) => { timer = setTimeout(() => { console.warn(`shader warm-up (${what}): still going after ${ms / 1000} s; the boot goes on`); resolve(); }, ms); });
  return Promise.race([Promise.resolve(job).catch((error) => console.warn(`shader warm-up (${what}) failed; the boot goes on`, error)), over])
    .finally(() => clearTimeout(timer));
}
const programOf = (renderer, m) => renderer.properties.get(m).currentProgram;

// Finish the programs: a program's first use reads its uniforms, which waits for its link and, on ANGLE's
// Metal backend (Chrome on a Mac), does the link's last part on the main thread: 30-50 ms a program on an
// M4 even after a background build. Done here, a slice at a time, the title keeps drawing; left to the
// first frame (or the environment capture) it stalls them for seconds. Where the browser builds in the
// background (KHR_parallel_shader_compile), a program not built yet is left for a later round.
// The wait for the browser has an end. Its answer is not always true in the end: a program deleted
// meanwhile (its material disposed) answers null for good, and three's isReady() keeps that answer.
// So once no program has come in for PATIENCE ms, the rest are finished as they are, which waits for
// their builds as a first draw would. A program already deleted is passed over.
const PATIENCE = 1500;
async function settle(programs, onProgress = null) {
  const total = programs.size;
  let slice = performance.now(), last = slice;
  while (programs.size) {
    const late = performance.now() - last > PATIENCE;
    for (const p of programs) {
      if (p.program !== undefined) {    // (undefined: deleted)
        if (!late && p.isReady() !== true) continue;
        p.getUniforms();
      }
      programs.delete(p);
      last = performance.now();
      if (last - slice > 12) { onProgress?.(1 - programs.size / total); await nextTask(); slice = last = performance.now(); }
    }
    if (programs.size) { onProgress?.(1 - programs.size / total); await later(8); slice = performance.now(); }
  }
  onProgress?.(1);
}

// The textures a material draws with: its maps, and a shader's texture uniforms.
function texturesOf(material, into) {
  for (const v of Object.values(material)) if (v?.isTexture && !v.isRenderTargetTexture) into.add(v);
  if (material.uniforms) for (const u of Object.values(material.uniforms)) if (u?.value?.isTexture && !u.value.isRenderTargetTexture) into.add(u.value);
  return into;
}
// Upload textures ahead of their first draw, which would otherwise upload them all at once (for the
// environment capture, about 2 s of the main thread on an M4). One at a time: a large one takes a while.
async function upload(renderer, textures, slice) {
  for (const t of textures) {
    if (t.version === 0 || !t.image || t.image.complete === false || renderer.properties.get(t).__version === t.version) continue;   // (no image yet; up already)
    renderer.initTexture(t);
    if (performance.now() - slice.at > 12) { await nextTask(); slice.at = performance.now(); }
  }
}

// The boot's warm-up: build the programs a few materials at a time, handing the main thread back in
// between so the title keeps drawing, and where the browser compiles in the background
// (KHR_parallel_shader_compile) let it, then finish them all (settle). view: true limits it to what the
// camera sees; false takes everything drawable in any direction (the environment capture's six faces).
// root: what to build for (the scene, or one model in it; scene: the scene it is lit in); hidden: include
// what is hidden for now. The camera's layers choose the lights as well as the objects (a mirror's camera
// sees fewer lights, which makes other programs). textures: upload theirs too. onProgress(f): the fraction
// done, 0..1.
export async function warmShaders(renderer, root, camera, { scene = root, view = true, hidden = false, textures = true, perStep = 12, onProgress = null } = {}) {
  root.updateMatrixWorld();
  camera.updateWorldMatrix(true, false);
  const frustum = view ? new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)) : null;
  const objects = drawable(root, camera, frustum, hidden);
  // steps of a few distinct materials each (most objects share a material with others)
  const steps = [];
  let step = [], mats = new Set();
  for (const o of objects) {
    const list = Array.isArray(o.material) ? o.material : [o.material];
    if (list.some((m) => !mats.has(m)) && mats.size >= perStep) { steps.push(step); step = []; mats = new Set(); }
    step.push(o); for (const m of list) mats.add(m);
  }
  if (step.length) steps.push(step);
  const parallel = renderer.extensions.get('KHR_parallel_shader_compile') !== null;
  // with background builds, issuing them is the quick part; without, each step finishes its own
  const issued = parallel ? 0.25 : 1;
  const programs = new Set();
  const slice = { at: performance.now() };
  for (let i = 0; i < steps.length; i++) {
    const built = compileOffscreen(renderer, batchOf(steps[i]), camera, scene);
    for (const m of built) { const p = programOf(renderer, m); if (p) programs.add(p); }
    if (textures) await upload(renderer, [...built].reduce((all, m) => texturesOf(m, all), new Set()), slice);
    if (!parallel) await settle(programs);
    onProgress?.(issued * (i + 1) / steps.length);
    await nextTask();
  }
  await settle(programs, onProgress && ((f) => onProgress(issued + (1 - issued) * f)));
  return objects.length;
}

// The shadow maps' programs. The shadow map draws each caster with a depth material it shapes after the
// caster's own (side, alpha test, maps, displacement, clipping: getDepthMaterial in three's
// renderers/webgl/WebGLShadowMap.js), or the caster's customDepthMaterial. It draws them before the render
// that holds it has set up its lights (WebGLRenderer.render: shadowMap.render, then setupLights), so on the
// first frame their programs are built with no lights counted but shadows on. A stand-in light that has no
// type but casts a shadow gives the same, so the programs built here are the ones it will look for.
const SHADOW_SIDE = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide };
const shadowLit = new THREE.Scene();
{ const stand = new THREE.Object3D(); stand.isLight = stand.castShadow = true; stand.layers.enableAll(); shadowLit.add(stand); }
const depths = new WeakMap();     // a caster's material -> the depth material standing in for the shadow map's
function depthFor(m, vsm) {
  let d = depths.get(m);
  if (!d) depths.set(m, d = new THREE.MeshDepthMaterial());
  d.side = m.shadowSide ?? (vsm ? m.side : SHADOW_SIDE[m.side]);
  d.alphaMap = m.alphaMap; d.alphaTest = m.alphaToCoverage ? 0.5 : m.alphaTest; d.map = m.map;
  d.clipShadows = m.clipShadows; d.clippingPlanes = m.clippingPlanes; d.clipIntersection = m.clipIntersection;
  d.displacementMap = m.displacementMap; d.displacementScale = m.displacementScale; d.displacementBias = m.displacementBias;
  return d;
}
export async function warmShadows(renderer, scene, camera, { perStep = 64, onProgress = null } = {}) {
  if (!renderer.shadowMap.enabled) return;
  const vsm = renderer.shadowMap.type === THREE.VSMShadowMap;
  // hidden ones too: what is hidden now (a tree's other level of detail, a culled block) may cast on the
  // first frame
  const casters = [];
  scene.traverse((o) => { if ((o.isMesh || o.isLine || o.isPoints) && o.castShadow && o.material) casters.push(o); });
  const parallel = renderer.extensions.get('KHR_parallel_shader_compile') !== null;
  const programs = new Set();
  for (let i = 0; i < casters.length; i += perStep) {
    const step = casters.slice(i, i + perStep), own = step.map((o) => o.material);
    // each caster draws with its depth material for the moment of the build
    step.forEach((o) => {
      o.material = o.customDepthMaterial ?? (Array.isArray(o.material) ? o.material.map((m) => depthFor(m, vsm)) : depthFor(o.material, vsm));
    });
    try {
      for (const m of compileOffscreen(renderer, batchOf(step), camera, shadowLit)) { const p = programOf(renderer, m); if (p) programs.add(p); }
    } finally { step.forEach((o, j) => { o.material = own[j]; }); }
    if (!parallel) await settle(programs);
    onProgress?.(0.25 * Math.min(1, (i + perStep) / casters.length));
    await nextTask();
  }
  await settle(programs, onProgress && ((f) => onProgress(0.25 + 0.75 * f)));
}

// The post-processing passes' shaders (the bloom's blurs, the ambient occlusion's, the grade...). A pass
// keeps its materials as its own properties, often several, some in a pass of its own (the temporal
// pass's history copy), swapped onto one full-screen triangle as it draws. The last enabled pass draws
// to the canvas; the rest draw into render targets.
const fullScreen = () => {
  // the passes' own triangle has a position and a uv and nothing else (three/addons/postprocessing/Pass.js):
  // a normal would make another program
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 3, 0, -1, -1, 0, 3, -1, 0], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 2, 0, 0, 2, 0], 2));
  return g;
};
export async function warmPasses(renderer, passes, { onProgress = null } = {}) {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), tri = fullScreen();
  const active = passes.filter((p) => p.enabled !== false);
  const screen = active[active.length - 1];
  const programs = new Set();
  for (let i = 0; i < active.length; i++) {
    const pass = active[i], prev = renderer.getRenderTarget();
    // the output pass writes its colour space and tone mapping into its shader as it first draws: rehearse
    // that without drawing
    if (pass.isOutputPass && pass._fsQuad) {
      const quad = pass._fsQuad, draw = quad.render;
      quad.render = () => {};
      try { pass.render(renderer, target(), target()); } finally { quad.render = draw; renderer.setRenderTarget(prev); }
    }
    const found = new Set(), seen = new Set();
    const take = (v) => {
      if (!v || typeof v !== 'object' || seen.has(v)) return;
      seen.add(v);
      if (v.isShaderMaterial) found.add(v);
      else if (Array.isArray(v)) v.forEach(take);
      else if (v.isPass) for (const w of Object.values(v)) take(w);
      else if (v.material) take(v.material);    // a full-screen quad
    };
    take(pass);
    renderer.setRenderTarget(pass === screen ? null : target());
    try {
      for (const m of found) for (const built of renderer.compile(new THREE.Mesh(tri, m), camera)) {
        const p = programOf(renderer, built); if (p) programs.add(p);
      }
    } finally { renderer.setRenderTarget(prev); }
    onProgress?.(0.25 * (i + 1) / active.length);
    await nextTask();
  }
  tri.dispose();
  await settle(programs, onProgress && ((f) => onProgress(0.25 + 0.75 * f)));
}
