// Lights. Buildings are self-lit (see materials.js), so real lights only have to
// serve the wet ground and props. Per-pixel point lights are the most expensive
// thing in the frame, so every lamp is a *source* but only the nearest few get a
// real PointLight; the rest keep their halo and a cheap pool of light on the ground.
import * as THREE from 'three';
import { L, deckLamps, DECK_LAMP_X, roadLamps, ROAD_LAMP_WEST_OFFSET } from './layout.js';
import { glowTexture } from './canvas.js';

const WARM = new THREE.Color(1.0, 0.72, 0.42);
const POOL = 6;
// Shadows: the nearest lamps (up to SHADOW_SLOTS) also get a downward SpotLight with a shadow map,
// crossfaded against their PointLight so handing a lamp's shadow to another lamp never pops.
// Night shadows come from the lamps, so they fan out from under each one, soft-edged.
export const SHADOW_SLOTS = 2;
const SUN_BOX = 110;

function releaseShadow(shadow) {
  shadow.dispose();
  shadow.map = shadow.mapPass = null;
  shadow.needsUpdate = true;
}

export function createLighting(scene, lanterns, extra = []) {
  const group = new THREE.Group(); group.name = 'lighting';
  const hemi = new THREE.HemisphereLight(0x5578c8, 0x2a221c, 0.55);
  group.add(hemi);
  const sky = new THREE.DirectionalLight(0x6f8fd8, 0.35);      // the last of the sky, from over the river; by day, the sun
  sky.position.set(0.6, 1, -0.2); group.add(sky, sky.target);
  // by day the sun casts the shadows (the lamps' shadow slots stand down): a box round the eye
  // (the buildings cast and take it too: world/materials.js shadeArch. The box reaches ~110 m and sits a little
  // ahead of the eye, so a street's façades are shaded as far down as you can make out their cornices.)
  sky.shadow.mapSize.set(4096, 4096); sky.shadow.bias = -0.0004; sky.shadow.normalBias = 0.05; sky.shadow.radius = 2.5;
  Object.assign(sky.shadow.camera, { left: -SUN_BOX, right: SUN_BOX, top: SUN_BOX, bottom: -SUN_BOX, near: 1, far: 700 });
  const NIGHT = { sky: new THREE.Color(0x5578c8), ground: new THREE.Color(0x2a221c), hemi: 0.55, dir: new THREE.Color(0x6f8fd8), dirI: 0.35 };
  const DEEP = { sky: new THREE.Color(0x34466e), ground: new THREE.Color(0x2a221c), hemi: 0.42 };
  const _grey = new THREE.Color(0xc4c8cc);
  const _shade = new THREE.Color(0xecdfd0);
  const _bounce = new THREE.Color(0xb39a80);   // and from below, the sunlit stone fronts and paving throwing warm light back   // a low sun's shade light (see below)
  // a clear, sunny day. The sun is what lights a sunny street; the sky only fills the shade. With the sky
  // too strong (it was 1.9 against the sun's 2.7) a shadow on the paving was a faint grey smudge and a
  // façade in shade looked as lit as one in the sun: the flat, everywhere-lit look of a render. On a real
  // clear day the sunlit side reads three or four times brighter than the shade.
  const DAY = { sky: new THREE.Color(0xa9c6ea), ground: new THREE.Color(0x857462), hemi: 1.0, sun: new THREE.Color(1.0, 0.95, 0.86), low: new THREE.Color(1.0, 0.66, 0.38), sunI: 4.2 };
  const T = { day: 0, lamps: 1, sun: { x: 0, y: -1, z: 0 }, inside: 0 };
  let sunShadow = false, cover = 0;   // cover: the day's cloud (engine/climate.js); overcast, the sun's light spreads into the sky's

  const inRange = (z) => z > L.zNorth - 30 && z < L.zSouth + 30;
  const sources = [], halos = [], pools = [];
  // out: a street / promenade lamp, which goes off by day (indoor lights stay on)
  // on: () => bool, a light that's switched off at times (a shop after closing)
  const source = (x, y, z, intensity, distance, color = WARM, angle = 1.15, out = true, on = null) => sources.push({ x, y, z, intensity, distance, color, angle, out, on, d: 0, sw: 0 });
  for (const z of deckLamps) {
    halos.push(DECK_LAMP_X, L.deckY + 4.3, z);
    if (inRange(z)) { source(DECK_LAMP_X - 0.3, L.deckY + 4.3, z, 17, 30); pools.push(DECK_LAMP_X - 1.2, L.deckY, z, 13); }
  }
  for (const z of roadLamps) {
    const zw = z + ROAD_LAMP_WEST_OFFSET;
    halos.push(L.eastCurbX + 0.5, 8.1, z, L.westCurbX - 0.5, 8.1, zw);
    if (inRange(z)) { source(L.eastCurbX - 1.0, 8.0, z, 150, 55); pools.push(L.eastCurbX - 1.5, 0, z, 26); }
    if (inRange(zw)) { source(L.westCurbX + 1.0, 8.0, zw, 150, 55); pools.push(L.westCurbX + 1.5, 0, zw, 26); }
  }
  for (const l of lanterns) { halos.push(l.x, l.y - 0.38, l.z + l.n * 0.4); source(l.x, l.y - 0.45, l.z + l.n * 0.55, 20, 20, WARM, 1.35); }
  source(-69.2, 2.1, -L.street.halfW + 1.3, 9, 13, new THREE.Color(1.0, 0.85, 0.62), 1.4, false);   // shop window spill
  function addLights(list) {
    for (const e of list) {
      source(e.x, e.y, e.z, e.intensity, e.distance, e.color || WARM, e.angle || 1.3, !!e.out, e.on || null);
      if (e.pool) pools.push(e.x, e.poolY || 0, e.z, e.pool);      // (only lights known when the street is built get a pool)
    }
  }
  addLights(extra);
  for (const x of [-112, -134, -156]) halos.push(x, 4, x % 4 ? 6 : -6);                // lamps beyond the hoarding

  const lights = [];
  for (let i = 0; i < POOL; i++) { const l = new THREE.PointLight(WARM, 0, 30, 2); group.add(l); lights.push(l); }
  const slots = [];
  for (let i = 0; i < SHADOW_SLOTS; i++) {
    const sp = new THREE.SpotLight(WARM, 0, 30, 1.15, 0.75, 2);
    sp.castShadow = false;
    sp.shadow.mapSize.set(1024, 1024); sp.shadow.camera.near = 0.3; sp.shadow.bias = -0.0004; sp.shadow.normalBias = 0.03; sp.shadow.radius = 3;
    group.add(sp, sp.target);
    slots.push({ light: sp, src: null, w: 0 });
  }
  let shadowCount = 0;

  const hg = new THREE.BufferGeometry();
  hg.setAttribute('position', new THREE.Float32BufferAttribute(halos, 3));
  const haloColor = new THREE.Color(1.0, 0.66, 0.36).multiplyScalar(0.26);    // a soft glow at the lamp, not a ball of light
  const hp = new THREE.Points(hg, new THREE.PointsMaterial({
    map: glowTexture(128), color: haloColor.clone(), size: 1.5, sizeAttenuation: true,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: true,
  }));
  hp.name = 'halos'; hp.frustumCulled = false; group.add(hp);

  // Soft pools under every lamp: what distant lamps contribute once they lose their real light.
  const poolColor = new THREE.Color(1.0, 0.68, 0.38).multiplyScalar(0.09);
  const poolMat = new THREE.MeshBasicMaterial({
    map: glowTexture(128, [[0, 0.5], [0.4, 0.2], [1, 0]]), color: poolColor.clone(),
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  });
  const pg = [], pu = [];
  for (let i = 0; i < pools.length; i += 4) {
    const [x, y, z, s] = pools.slice(i, i + 4), h = s / 2, yy = y + 0.17;
    pg.push(x - h, yy, z + h, x + h, yy, z + h, x + h, yy, z - h, x - h, yy, z + h, x + h, yy, z - h, x - h, yy, z - h);
    pu.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
  }
  const pgeo = new THREE.BufferGeometry();
  pgeo.setAttribute('position', new THREE.Float32BufferAttribute(pg, 3)); pgeo.setAttribute('uv', new THREE.Float32BufferAttribute(pu, 2));
  const poolMesh = new THREE.Mesh(pgeo, poolMat); poolMesh.name = 'light-pools'; group.add(poolMesh);
  scene.add(group);

  return {
    group, sources, addLights,
    // Hand the real lights to the lamps nearest the camera. Each light's strength also
    // falls to zero as it approaches the cut-off rank, so swaps never pop.
    update(cam, dt = 1 / 60, fwd = null) {
      // the sun's shadow box follows the eye (pushed ahead along the view), snapped to its texels so edges don't crawl
      if (sunShadow) {
        const ax = fwd ? cam.x + fwd.x * SUN_BOX * 0.55 : cam.x, az = fwd ? cam.z + fwd.z * SUN_BOX * 0.55 : cam.z;
        const step = (2 * SUN_BOX) / 4096, sx = Math.round(ax / step) * step, sz = Math.round(az / step) * step;
        sky.target.position.set(sx, 0, sz); sky.position.set(sx + T.sun.x * 350, Math.max(30, T.sun.y * 350), sz + T.sun.z * 350);
        sky.target.updateMatrixWorld();
      }
      // (lamps that are off by day give their real lights to the rooms)
      for (const s of sources) s.d = Math.hypot(s.x - cam.x, s.y - cam.y, s.z - cam.z) + (s.out && T.lamps < 0.02 ? 1e5 : 0);
      sources.sort((a, b) => a.d - b.d);
      // shadow slots: each wants one of the nearest lamps; a slot lets its lamp go (fading out)
      // before it takes another (fading in)
      const want = sources.slice(0, shadowCount);
      for (let i = 0; i < slots.length; i++) {
        const sl = slots[i];
        if (i >= shadowCount) { if (sl.src) { sl.src.sw = 0; sl.src = null; } sl.w = 0; continue; }
        if (!sl.src || (!want.includes(sl.src) && sl.w <= 0.001)) {
          if (sl.src) sl.src.sw = 0;
          sl.src = want.find((s) => !slots.some((o) => o.src === s)) || null; sl.w = 0;
        }
        if (!sl.src) continue;
        const target = want.includes(sl.src) ? 1 : 0;
        sl.w += Math.sign(target - sl.w) * Math.min(Math.abs(target - sl.w), dt / 0.6);
        sl.src.sw = sl.w;
      }
      const edge = sources.length > POOL ? sources[POOL].d : Infinity;
      for (let i = 0; i < POOL; i++) {
        const s = sources[i], l = lights[i];
        if (!s) { l.intensity = 0; continue; }
        const k = Math.min(1, Math.max(0, (edge - s.d) / (edge * 0.3)));
        l.position.set(s.x, s.y, s.z); l.color.copy(s.color); l.distance = s.distance; l.intensity = s.intensity * k * (1 - s.sw) * (s.out ? T.lamps : 1) * (s.on && !s.on() ? 0 : 1);
      }
      for (const sl of slots) {
        const l = sl.light, s = sl.src;
        if (!s || !l.castShadow) { l.intensity = 0; continue; }
        l.position.set(s.x, s.y, s.z); l.target.position.set(s.x, s.y - 10, s.z); l.target.updateMatrixWorld();
        l.color.copy(s.color); l.distance = s.distance; l.angle = s.angle; l.intensity = s.intensity * sl.w * (s.out ? T.lamps : 1) * (s.on && !s.on() ? 0 : 1);
        l.shadow.camera.far = s.distance;
      }
    },
    // how many lamps cast shadows (quality); changing it recompiles the lit materials once.
    // By day the sun takes over: one shadow map, the lamps' slots off.
    setShadowCount(n) {
      n = Math.max(0, Math.min(SHADOW_SLOTS, n));
      const sun = n > 0 && T.day > 0.35 && T.sun.y > 0.05 && T.inside < 0.5;
      if (n === shadowCount && sun === sunShadow) return;
      // Release maps removed by a quality change. Keep them through ordinary
      // day/night transitions so entering a building doesn't churn allocations.
      if (n < shadowCount) {
        if (!n) releaseShadow(sky.shadow);
        for (let i = n; i < shadowCount; i++) releaseShadow(slots[i].light.shadow);
      }
      shadowCount = n; sunShadow = sun;
      sky.castShadow = sun;
      slots.forEach((sl, i) => { sl.light.castShadow = !sun && i < n; });
    },
    get sunShadow() { return sunShadow; },
    // the hour (engine/timeOfDay.js todState); inside: 0..1 how far indoors the player is (rooms keep
    // their own light, not the sky's)
    // dim: how much the sky's light itself is turned down for where you are (rooms whose surfaces take only their
    // share of it themselves, world/indoor.js, leave it at full so the street outside their windows stays bright)
    setTime(st, inside = 0, under = 0, dim = inside) {
      T.day = st.daylight; T.lamps = st.lamps; T.sun = st.sun; T.inside = inside;
      const d = st.daylight * (1 - 0.75 * dim), up = Math.max(0, Math.min(1, st.sun.y / 0.25));
      hemi.color.copy(NIGHT.sky).lerp(DEEP.sky, st.night).lerp(DAY.sky, d);
      hemi.groundColor.copy(NIGHT.ground).lerp(DAY.ground, d);
      hemi.intensity = THREE.MathUtils.lerp(THREE.MathUtils.lerp(NIGHT.hemi, DEEP.hemi, st.night), DAY.hemi, d);
      // with the sun low the shade is lit by the whole bright sky, not just its blue: paler, a touch brighter
      { const low = d * (1 - Math.max(0, Math.min(1, (st.sun.y - 0.05) / 0.38))); hemi.color.lerp(_shade, Math.min(1, 1.5 * low)); hemi.intensity *= 1 + 0.45 * low; hemi.groundColor.lerp(_bounce, 0.6 * low); }
      if (d > 0.001 && st.sun.y > -0.02) {
        // (colour: gold until the sun is well up, about 25 degrees: a late-November afternoon stays warm from 3 pm)
        sky.color.copy(DAY.low).lerp(DAY.sun, Math.max(0, Math.min(1, (st.sun.y - 0.05) / 0.38))).lerp(NIGHT.dir, 1 - d);
        sky.intensity = THREE.MathUtils.lerp(NIGHT.dirI, DAY.sunI * (0.25 + 0.75 * up), d);
        if (!sunShadow) sky.position.set(st.sun.x, Math.max(0.05, st.sun.y), st.sun.z);
        if (!sunShadow) sky.target.position.set(0, 0, 0);
      } else { sky.color.copy(NIGHT.dir); sky.intensity = NIGHT.dirI * (1 - 0.4 * st.night); sky.position.set(0.6, 1, -0.2); sky.target.position.set(0, 0, 0); }
      // the captured surroundings are mostly blue sky: by day they'd tint every shadow blue, so they give way to the hemisphere's paler light
      scene.environmentIntensity = THREE.MathUtils.lerp(0.9, 0.3, d);
      if (cover > 0 && d > 0.001) { sky.intensity *= 1 - 0.82 * cover; hemi.intensity *= 1 + 0.9 * cover; hemi.color.lerp(_grey, cover * 0.6 * d); }   // overcast: hardly a shadow, a flat bright sky
      if (under > 0) { hemi.intensity *= 1 - under; sky.intensity *= 1 - under; }   // underground (the metro): none of the sky's light
      sky.target.updateMatrixWorld();
      hp.material.color.copy(haloColor).multiplyScalar(st.lamps); hp.visible = st.lamps > 0.01;
      poolMat.color.copy(poolColor).multiplyScalar(st.lamps); poolMesh.visible = st.lamps > 0.01;
    },
    setCover(c) { cover = c; },
    DAY,                       // (tools: the day's light, to tune live)
    get shadowCount() { return shadowCount; },
    slots,
  };
}

// One-off capture of the surroundings from above the deck -> prefiltered environment.
// The first capture, at boot, is where most of the world's shaders are first built. Rendered with no
// environment at all, every lit material would get a shader without the environment map, then a second
// one for the game's own frames once the capture is in place: twice the shader builds. So the capture
// renders with a stand-in environment of the same size whose strength is zero: the picture is the same
// (zero adds nothing) and its shaders are the very ones the game's frames then use. The boot puts the
// stand-in in place first (useStandInEnvironment) so those shaders can be built ahead of the capture,
// in the background where the browser can (engine/warmup.js).
const ENV_SIZE = 256;
const standIns = new WeakMap();   // stand-in texture -> its render target
export function useStandInEnvironment(renderer, scene) {
  if (scene.environment) return;
  // Filtering black gives black. Allocate zeroed storage with Three r187's
  // PMREM layout (down to 8 px) instead of rendering 42 empty cube faces.
  const standIn = new THREE.WebGLCubeRenderTarget(ENV_SIZE, { depthBuffer: false });
  for (let size = ENV_SIZE; size >= 8; size /= 2) {
    standIn.texture.mipmaps.push({ width: size, height: size });
  }
  standIn.texture.isPMREMTexture = true;
  renderer.initRenderTarget(standIn);
  scene.environment = standIn.texture;
  scene.environmentIntensity = 0;
  standIns.set(standIn.texture, standIn);
}
export function captureEnvironment(renderer, scene, traffic = []) {
  const rt = new THREE.WebGLCubeRenderTarget(ENV_SIZE, { type: THREE.HalfFloatType });
  const cam = new THREE.CubeCamera(0.5, 4000, rt);
  cam.position.set(13, L.deckY + 5.5, 14);
  const pmrem = new THREE.PMREMGenerator(renderer);
  useStandInEnvironment(renderer, scene);
  const standIn = standIns.get(scene.environment) || null;
  // Do not bake moving traffic into the reflection. During boot unplaced
  // buses overlap at the origin and can poison the entire filtered cube.
  const visible = traffic.filter(group => group.visible);
  for (const group of visible) group.visible = false;
  try {
    cam.update(renderer, scene);
  } finally {
    for (const group of visible) group.visible = true;
  }
  const env = pmrem.fromCubemap(rt.texture).texture;
  scene.environment = env; scene.environmentIntensity = 0.9;
  rt.dispose(); pmrem.dispose(); if (standIn) standIn.dispose();
  return env;
}
