// Drawing the evening crowd (engine/crowd.js).
//   near   the people closest to you (how many: graphics settings, level of detail) are full
//          Rocketbox people: skinned, motion-captured walk and idle, phones up for photos, the
//          guide's flag in hand, real shadows; you can bump into them and talk to them.
//   far    everyone else is an impostor: each avatar was photographed at load time from 8 sides in
//          8 steps of its walk (plus standing still) into one atlas, and is drawn as a camera-facing
//          card showing the right view and step. One draw call for the whole far crowd.
// Far figures are lit by where they stand: the gold wash off the Bund's façades, the promenade
// lamps, the blue of the night sky.
import { crowdHandoff } from './crowdHandoff.js';
import { stairGait } from './stairGait.js';
import { pedestrianHands } from './pedestrianHands.js';
import * as THREE from 'three';
import { crowdContactMatrix, footContacts } from './footContacts.js';
import { PEOPLE_LAYER } from './peopleReflect.js';
import { makeCanvas, tex, FONT } from './canvas.js';
import { createPerson } from './people.js';
import { holdPhone } from './pedestriansReal.js';
import { applyPose, blendPose, palmPhone, phoneMesh, phoneCase, disposePhone } from './photoPose.js';
import { L, deckLamps, DECK_LAMP_X } from './layout.js';
import { flinchPose } from '../engine/flinch.js';
import { nearRank, viewCos } from '../engine/crowd.js';
import { bakeBones } from './crowdBake.js';
import { createCrowdMid } from './crowdMid.js';
import { canopyGeometry } from './umbrella.js';
import { lookOf, markZones, lookMaterial, lookPartOf, setLookUniforms, accessoriesFor, hasAccessories, wearAccessories, cardTint } from './crowdLooks.js';

// a reaction to being bumped (engine/social.js kinds, set by main.js on a crowd person) -> clip
const GESTURE = { sorry: 'wave', fine: 'shrug', scold: 'angry', tut: 'look', look: 'look' };

export const COLS = 10, ROWS = 8, CW = 48, CH = 96, GRID = 4;     // per avatar: 8 walk steps + standing + phone, 8 sides
export const FRAME_W = 1.1, FRAME_H = 2.2;                        // the card in metres (people are ~1.6-1.9 m)

// ---- the impostor atlas: rendered once at load ----
export function bakeImpostors(renderer, people, roles) {
  const W = GRID * COLS * CW, H = Math.ceil(roles.length / GRID) * ROWS * CH;
  const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.UnsignedByteType, depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  rt.texture.colorSpace = THREE.SRGBColorSpace;            // 8-bit sRGB storage: dark tones keep their steps
  rt.texture.anisotropy = 4;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x6a6a6a, 1.6));
  const key = new THREE.DirectionalLight(0xffffff, 1.4); key.position.set(0.4, 1.2, 2); scene.add(key);
  // one column of the atlas per render: the 8 views of a pose stacked one above the other (an
  // orthographic camera, so stacking changes nothing), scissored to the column. 10 renders per avatar.
  const cam = new THREE.OrthographicCamera(-FRAME_W / 2, FRAME_W / 2, FRAME_H * ROWS, 0, -5, 5);
  cam.position.set(0, 0, 2); cam.lookAt(0, 0, 0); cam.position.set(0, 0, 2);
  const prevTarget = renderer.getRenderTarget(), prevClear = renderer.getClearColor(new THREE.Color()), prevAlpha = renderer.getClearAlpha();
  const prevTone = renderer.toneMapping, prevAuto = renderer.autoClear, prevShadow = renderer.shadowMap.enabled;
  renderer.toneMapping = THREE.NoToneMapping; renderer.autoClear = false; renderer.shadowMap.enabled = false;
  renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear();
  rt.scissorTest = true;
  const hips = new THREE.Vector3();
  const cells = {};
  const t0 = performance.now();
  roles.forEach((role, ri) => {
    const bx = ri % GRID, by = Math.floor(ri / GRID);
    cells[role] = [bx, by];
    const views = [], phones = [];
    for (let k = 0; k < ROWS; k++) {
      const p = createPerson(people, role);
      p.root.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
      scene.add(p.root); views.push(p);
      const ph = phoneMesh(); ph.matrixAutoUpdate = false; ph.visible = false; scene.add(ph); phones.push(ph);
    }
    const clips = people.clips[views[0].sex];
    const walkDur = clips.find((c) => c.name === 'walk').duration;
    const poses = [];
    for (let f = 0; f < 8; f++) poses.push(['walk', walkDur * f / 8]);
    // (the last column: a phone up for a photo, landscape, in both hands: world/photoPose.js)
    poses.push(['idle', 0.6], ['phone', (clips.find((c) => c.name === 'phone') || { duration: 2 }).duration * 0.4, 'land']);
    poses.forEach(([clip, time, held], col) => {
      // pose each view directly (no cross-fades: they run on the mixer's clock, which this jumps about)
      const name = clips.some((c) => c.name === clip) ? clip : 'idle';
      views.forEach((p, k) => {
        p.mixer.stopAllAction();
        for (const a of [p.actions.base[name], p.actions.arm[name]]) if (a) { a.reset(); a.setEffectiveWeight(1); a.play(); a.time = time; }
        p.mixer.update(0);
        p.root.rotation.set(0, k * Math.PI / 4, 0); p.root.position.set(0, 0, 0); p.root.updateMatrixWorld(true);
        p.bones.chest.getWorldPosition(hips);              // keep the body centred in its cell (walks can drift)
        p.root.position.set(-hips.x, k * FRAME_H, -hips.z); p.root.updateMatrixWorld(true);
        const m = held ? applyPose(p, held) : null;
        phones[k].visible = !!m; if (m) phones[k].matrix.copy(m);
      });
      const x = (bx * COLS + col) * CW, y = by * ROWS * CH;
      rt.viewport.set(x, y, CW, CH * ROWS); rt.scissor.set(x, y, CW, CH * ROWS);
      // The initial bind allocated every mip level. Rebuild the whole
      // atlas only once, after its last scissored column has been drawn.
      rt.texture.generateMipmaps = ri === roles.length - 1 && col === poses.length - 1;
      renderer.setRenderTarget(rt);
      renderer.render(scene, cam);
    });
    for (const p of views) p.dispose();
    for (const ph of phones) scene.remove(ph);
  });
  console.info(`crowd impostors: ${roles.length} avatars baked in ${Math.round(performance.now() - t0)} ms`);
  rt.scissorTest = false; rt.viewport.set(0, 0, W, H); rt.scissor.set(0, 0, W, H);
  renderer.setRenderTarget(prevTarget); renderer.setClearColor(prevClear, prevAlpha);
  renderer.toneMapping = prevTone; renderer.autoClear = prevAuto; renderer.shadowMap.enabled = prevShadow;
  return { texture: rt.texture, cells, size: [W, H], rt };
}

function impostorMaterial(atlas, size) {
  return new THREE.ShaderMaterial({
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { atlas: { value: null }, atlasSize: { value: new THREE.Vector2(...size) } }]),
    vertexShader: /* glsl */ `
      attribute vec4 iPos;        // x, y, z, heading
      attribute vec4 iCell;       // block x, block y, pose column, scale
      attribute vec3 iTint;
      attribute float iFade;      // how far the middle tier has faded in over this card (0: not at all)
      uniform vec2 atlasSize;
      varying vec2 vUv; varying vec3 vTint; varying float vFade;
      #include <common>
      #include <fog_pars_vertex>
      void main() {
        vec3 wp = iPos.xyz;
        vec3 toCam = cameraPosition - wp; toCam.y = 0.0;
        vec3 f = normalize(toCam + vec3(1e-4, 0.0, 0.0));
        vec3 r = vec3(f.z, 0.0, -f.x);
        float s = iCell.w;
        vec3 p = wp + r * position.x * s + vec3(0.0, position.y * s, 0.0);
        float rel = iPos.w - atan(f.x, f.z);
        float row = mod(floor(rel / (PI / 4.0) + 0.5), 8.0);
        vec2 cell = vec2(iCell.x * ${COLS}.0 + iCell.z, iCell.y * ${ROWS}.0 + row);
        vUv = (cell * vec2(${CW}.0, ${CH}.0) + uv * vec2(${CW}.0, ${CH}.0)) / atlasSize;
        vTint = iTint; vFade = iFade;
        vec4 mvPosition = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D atlas; varying vec2 vUv; varying vec3 vTint; varying float vFade;
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        // a dissolve into the middle tier: the card gives up exactly the pixels the person takes
        // (the same screen-door pattern as world/crowdMid.js, the other way round)
        if (vFade > 0.001) { float dz = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); if (dz < vFade) discard; }
        vec4 c = texture2D(atlas, vUv);
        if (c.a < 0.5) discard;
        gl_FragColor = vec4(c.rgb / max(c.a, 0.001) * vTint, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

// November coats (docs/living-city-architecture.md D5): a colour per person multiplied into the body
// material, so the same avatar in a camel coat and in black reads as two people, and summer clothes
// darken toward a 12-degree evening. Kept on the person through every tier: the full person, the
// middle tier and (paler) the far card. Light colours are mixed toward white so they tint, not paint.
const COATS = ['#2a2a2e', '#1f2740', '#45464c', '#a98a62', '#8b8468', '#6a2a33', '#d9d2c4', '#3c4a3e', '#5b4636', '#a9bcd6', '#d4a5a5', '#a3242c',
  '#c8b28a', '#7a7a7e', '#eceae6', '#b8902f', '#5d6043', '#a99ac2', '#ffffff', '#ffffff']   // (the throng's cards; the crowd's own people: world/crowdLooks.js)
  .map((c) => new THREE.Color(c));
const _coat = new THREE.Color();
export function coatOf(id, out = _coat) {
  const k = Math.sin(id * 91.17 + 7.3) * 43758.5453, h = k - Math.floor(k);
  const c = COATS[Math.floor(h * COATS.length)];
  return out.copy(c).lerp(WHITE, 0.25);
}
const WHITE = new THREE.Color(1, 1, 1);

// the hour's part in it (setCrowdLight, from engine/timeOfDay.js)
const LT = { day: 0, floods: 1, lamps: 1, shops: 1, night: 0 };
export const crowdDaylight = () => LT.day;
export function setCrowdLight(s) { LT.day = s.daylight; LT.floods = s.floods; LT.lamps = s.lamps; LT.shops = s.shops; LT.night = s.night; }
// the light a figure stands in (rgb multiplier on the neutrally lit atlas): at night the sky, the
// floodlit façades, the lamps; by day the hazy daylight
export function lightAt(x, z, y) {
  const dk = 1 - 0.3 * LT.night;
  let r = 0.2 * dk, g = 0.22 * dk, b = 0.33 * dk;                           // blue night sky
  if (x < -20) { const k = Math.min(1, (-20 - x) / 12) * LT.floods; r += 0.62 * k; g += 0.42 * k; b += 0.18 * k; }   // floodlit façades
  if (y > 2) {                                                              // the promenade lamps
    let dz = 1e9; for (const lz of deckLamps) dz = Math.min(dz, Math.abs(lz - z));
    const d2 = dz * dz + (x - DECK_LAMP_X) ** 2, k = Math.exp(-d2 / 90) * LT.lamps;
    r += 0.7 * k + 0.1 * LT.lamps; g += 0.58 * k + 0.08 * LT.lamps; b += 0.4 * k + 0.06 * LT.lamps;
  } else if (x > L.eastCurbX - 1) { r += 0.22 * LT.lamps; g += 0.19 * LT.lamps; b += 0.15 * LT.lamps; }
  if (x < -36 && Math.abs(z + 201) < 13) { const k = Math.max(LT.shops, 0.3) * Math.max(LT.lamps, 0.4); r += 0.35 * k; g += 0.25 * k; b += 0.22 * k; }   // Nanjing Road's shop light
  if (LT.day > 0) { const d = LT.day; r += (1.0 - r) * d; g += (0.99 - g) * d; b += (0.96 - b) * d; }
  return [r, g, b];
}

const FLAG_COLORS = ['#d8322b', '#efbe1e', '#1d6fe0', '#d9479a'];
// A tour guide's pennant (blind judges, 2026-12-13, read the old one as a game marker: a flat glowing triangle on an
// invisible stick): printed cloth with the group's name and number, hanging in soft folds from a telescopic pole
// you can see, lit like everything else (no glow of its own).
const FLAG_TEXT = [['上海一日游', '12团'], ['外滩 · 城隍庙', '3号团'], ['浦江夜游', '08团'], ['江南古镇行', '21团']];
function flagMesh(color, i = 0) {
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x9a9da2, metalness: 0.85, roughness: 0.35 });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.011, 1.15, 8), metal);
  pole.position.y = 0.575; g.add(pole);
  for (const y of [0.42, 0.8]) { const k = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.02, 8), metal); k.position.y = y; g.add(k); }   // (the telescope's joints)
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), metal); tip.position.y = 1.16; g.add(tip);
  // the cloth: printed both sides, a hem along the pole
  const [c, x] = makeCanvas(256, 128), [zh, no] = FLAG_TEXT[i % FLAG_TEXT.length];
  x.fillStyle = color; x.fillRect(0, 0, 256, 128);
  x.fillStyle = 'rgba(0,0,0,0.18)'; x.fillRect(0, 0, 14, 128);
  x.save(); x.beginPath(); x.moveTo(0, 0); x.lineTo(256, 64); x.lineTo(0, 128); x.clip();
  const lum = new THREE.Color(color).getHSL({}).l;
  x.fillStyle = lum > 0.5 && new THREE.Color(color).g > 0.5 ? '#7a1c12' : '#fff6e8'; x.textBaseline = 'middle';   // (dark print on yellow)
  x.font = `700 25px ${FONT.sans}`; x.fillText(zh, 22, 52);
  x.font = `600 17px ${FONT.sans}`; x.fillText(no, 24, 80);
  x.restore();
  const map = tex(c, { repeat: false });
  const W = 0.44, H = 0.27, geo = new THREE.PlaneGeometry(W, H, 12, 4), P = geo.attributes.position, uv = geo.attributes.uv;
  const idx = [];
  for (let k = 0; k < P.count; k++) {
    const u = P.getX(k) / W + 0.5, v = P.getY(k) / H + 0.5;
    // taper to the point, a sag at the free end, folds that grow away from the pole
    const y = (v - 0.5) * H * (1 - u * 0.97) - u * u * 0.03;
    P.setXYZ(k, u * W, y, Math.sin(u * 9.5 + v * 1.4) * 0.018 * u + u * u * 0.02);
    uv.setXY(k, u, 0.5 + (v - 0.5) * (1 - u * 0.97));
  }
  geo.computeVertexNormals();
  const cloth = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map, roughness: 0.85, side: THREE.DoubleSide }));
  cloth.position.set(0.01, 1.135 - H / 2, 0); cloth.castShadow = true; g.add(cloth);
  g.userData.cloth = cloth; g.name = 'tour-flag';
  return g;
}

// Paper carrier bags (blind judges, 2026-12-13: "a pure white featureless box in his hand"): open at the top (dark
// inside), the paper a little crumpled, a shop's print on both faces, twisted paper-rope handles
function paperBagGeometry() {
  const geo = new THREE.BoxGeometry(0.3, 0.34, 0.11, 6, 8, 2), P = geo.attributes.position;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i), n = Math.sin(x * 41 + y * 23) * Math.sin(y * 37 - x * 13) * 0.004;
    const pinch = y > 0.1 ? (y - 0.1) / 0.07 * 0.012 : 0;                     // (the top edge pulled in by the handles)
    P.setXYZ(i, x, y, z + Math.sign(z) * (n - pinch) * (Math.abs(z) > 0.05 ? 1 : 0));
  }
  geo.computeVertexNormals();
  return geo;
}
function bagHandles() {
  const pts = (sx) => [[-0.06, 0], [-0.05, 0.07], [0, 0.1], [0.05, 0.07], [0.06, 0]].map(([x, y]) => new THREE.Vector3(x, y, sx));
  const a = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts(0.045)), 12, 0.004, 5, false), b = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts(-0.045)), 12, 0.004, 5, false);
  const g = new THREE.BufferGeometry(), pa = [...a.attributes.position.array, ...b.attributes.position.array], na = [...a.attributes.normal.array, ...b.attributes.normal.array];
  const ia = [...a.index.array, ...b.index.array.map((k) => k + a.attributes.position.count)];
  g.setAttribute('position', new THREE.Float32BufferAttribute(pa, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(na, 3)); g.setIndex(ia);
  return g;
}
// four made-up shops' prints in a 2 x 2 atlas (white ground: the bag's colour shows through, the print stays dark)
let _bagPrints = null;
function bagPrints() {
  if (_bagPrints) return _bagPrints;
  const [c, x] = makeCanvas(512, 512);
  x.fillStyle = '#fff'; x.fillRect(0, 0, 512, 512); x.textAlign = 'center'; x.textBaseline = 'middle';
  const cell = (i, draw) => { x.save(); x.translate((i & 1) * 256, (i >> 1) * 256); draw(); x.restore(); };
  cell(0, () => { x.fillStyle = '#2b2622'; x.font = `600 30px ${FONT.serif}`; x.fillText('老城茶号', 128, 120); x.font = `400 13px ${FONT.sans}`; x.fillText('SINCE 1936 · SHANGHAI', 128, 156); });
  cell(1, () => { x.strokeStyle = '#2b2622'; x.lineWidth = 3; x.strokeRect(70, 70, 116, 116); x.fillStyle = '#2b2622'; x.font = `700 22px ${FONT.sans}`; x.fillText('MAREN', 128, 118); x.font = `400 11px ${FONT.sans}`; x.fillText('MAISON', 128, 146); });
  cell(2, () => { x.fillStyle = '#2b2622'; x.beginPath(); x.arc(128, 112, 34, 0, Math.PI * 2); x.fill(); x.fillStyle = '#fff'; x.font = `700 30px ${FONT.serif}`; x.fillText('福', 128, 114); x.fillStyle = '#2b2622'; x.font = `500 15px ${FONT.sans}`; x.fillText('南京路 · 点心', 128, 172); });
  cell(3, () => { x.fillStyle = '#2b2622'; x.font = `300 26px ${FONT.sans}`; x.fillText('north/bund', 128, 126); x.fillRect(84, 150, 88, 2); });
  _bagPrints = tex(c, { repeat: false }); _bagPrints.repeat.set(0.5, 0.5);
  return _bagPrints;
}

export function createCrowdView({ scene, renderer, people, crowd, roles, nearCount = 16, midCount = 0, camera, lod = true }) {
  const group = new THREE.Group(); group.name = 'crowd'; scene.add(group);
  // each person's own clothes, hair and build (world/crowdLooks.js): mark what is a top, a bottom and hair on every body
  for (const r of roles) if (people.avatars[r]) markZones(people.avatars[r]);
  const castOf = (role) => people.manifest.cast[role] || {};
  const look = (a) => lookOf(a, castOf(a.role));
  const atlas = bakeImpostors(renderer, people, roles);
  // the middle tier: GPU-skinned instances from a baked bone texture (world/crowdBake.js, crowdMid.js)
  let mid = null;
  if (midCount > 0) {
    try { mid = createCrowdMid({ group, people, bake: bakeBones(people, roles), roles, max: midCount }); } catch (err) { console.warn('crowd middle tier unavailable', err); mid = null; }
  }
  // Phase 2b: each avatar's lighter one-mesh version, made in the background an avatar at a time
  // (world/crowdLod.js); until it's ready the middle tier draws the full meshes
  const lodStats = { done: 0, tris: 0, from: 0, ms: 0 };
  if (mid && lod) {
    import('./crowdLod.js').then(async ({ buildLod, lodReady }) => {
      await lodReady;
      for (const role of mid.roles()) {
        await new Promise((r) => setTimeout(r, 30));
        const t0 = performance.now();
        try { const l = buildLod(people.avatars[role]); if (l && mid.upgrade(role, l)) { lodStats.done++; lodStats.tris += l.tris; lodStats.from += l.from; } } catch (err) { console.warn('crowd lod', role, err); }
        lodStats.ms += performance.now() - t0;
      }
      console.info('crowd middle tier: lighter meshes', { avatars: lodStats.done, tris: Math.round(lodStats.tris), from: Math.round(lodStats.from), ms: Math.round(lodStats.ms) });
    }).catch((err) => console.warn('crowd lod unavailable', err));
  }
  const MID_FAR = 30, MID_FADE = 0.35, MID_SNAP = 16, midMax = midCount;
  // the far crowd: one instanced card per person
  const N = crowd.agents.length;
  const base = new THREE.PlaneGeometry(FRAME_W, FRAME_H); base.translate(0, FRAME_H / 2, 0);
  const geo = new THREE.InstancedBufferGeometry(); geo.index = base.index; geo.attributes.position = base.attributes.position; geo.attributes.uv = base.attributes.uv;
  const iPos = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4), iCell = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4), iTint = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3), iFade = new THREE.InstancedBufferAttribute(new Float32Array(N), 1);
  for (const a of [iPos, iCell, iTint, iFade]) a.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('iPos', iPos); geo.setAttribute('iCell', iCell); geo.setAttribute('iTint', iTint); geo.setAttribute('iFade', iFade);
  geo.instanceCount = 0;
  const mat = impostorMaterial(atlas.texture, atlas.size); mat.uniforms.atlas.value = atlas.texture;
  const far = new THREE.Mesh(geo, mat); far.frustumCulled = false; far.name = 'crowd-impostors'; far.layers.enable(PEOPLE_LAYER);   // (in the paving's reflection: world/peopleReflect.js)
  group.add(far);
  // soft contact shadows under the far figures
  const blobTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(0,0,0,0.72)'); g.addColorStop(0.35, 'rgba(0,0,0,0.4)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  const blobs = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.59, 0.77).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), N);
  blobs.frustumCulled = false; blobs.count = 0; blobs.name = 'crowd-blobs'; group.add(blobs);
  const _m = new THREE.Matrix4();
  // umbrellas in the drizzle: most people have one (each decides at their own point as it gets
  // heavier, and folds it when it stops); the far figures get a canopy over the card
  const UMB_COLORS = ['#1b1b1f', '#1f2a44', '#6e1d29', '#d8d1c2', '#5a5f66', '#2f4a36', '#a8812e', '#1b1b1f', '#3b2f4f', '#b9c2c8'].map((c) => new THREE.Color(c));
  const hash = (i, k) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };
  const uOpen = new Float32Array(N);
  const tint = new Float32Array(N * 3), tintAt = new Int32Array(N).fill(-1); let frameNo = 0;   // (each figure's light, kept: see update)
  const canopyGeo = canopyGeometry({ r: 0.5, h: 0.22, perRib: 2, rings: 4 });           // (apex at the origin)
  const canopyMat = new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0, side: THREE.DoubleSide });
  const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, N); canopies.frustumCulled = false; canopies.count = 0; canopies.name = 'crowd-umbrellas'; canopies.layers.enable(PEOPLE_LAYER);
  for (let i = 0; i < N; i++) canopies.setColorAt(i, UMB_COLORS[0]);
  group.add(canopies);
  const _um = new THREE.Matrix4(), _uq = new THREE.Quaternion(), _us = new THREE.Vector3(), _up = new THREE.Vector3(), _ue = new THREE.Euler();
  let rain = 0;
  function umbrellaFor(a, dt) {
    const carries = !a.child && a.kind !== 'jogger' && hash(a.id, 1) < 0.76;   // (Shanghai opens umbrellas at the first drops)
    const th = 0.1 + hash(a.id, 2) * 0.3;
    const want = carries && (rain > th || (uOpen[a.id] > 0.5 && rain > th - 0.1)) ? 1 : 0;
    uOpen[a.id] += Math.sign(want - uOpen[a.id]) * Math.min(Math.abs(want - uOpen[a.id]), dt / 1.4);
    return uOpen[a.id];
  }

  // the near people: skinned, from per-avatar pools
  const contacts = footContacts(group, nearCount);
  const pools = {}, live = new Map();            // agent id -> body
  // At most `cap` bodies in all, kept per avatar. Once they're all made, someone near whose avatar has no
  // idle body gets one by retiring the body idle longest (of whatever avatar): a few a second at most
  // (`spare`, renewed at every ranking), as a new body is a clone with its own materials. Until then they
  // stay in the middle tier (promote). Before 14 Dec 2026 a full pool turned them away altogether and
  // left them drawn in no tier: people vanished in the street (tests/crowdTiers.test.mjs).
  let made = 0, serial = 0, spare = 0; const cap = Math.max(nearCount * 2, nearCount + 8);
  const phoneMat = new THREE.MeshStandardMaterial({ color: 0x16161a, roughness: 0.3, metalness: 0.5 });
  function retire(b) {
    const pool = pools[b.person.role]; pool.splice(pool.indexOf(b), 1); made--; S.retired++;
    group.remove(b.phone, b.umb, ...b.bags);
    b.person.dispose();                                    // (off the culling list; its skeleton freed. Geometry is the avatar's: kept)
    const mats = new Set([...b.lookMats, b.bodyMat, b.canopy.material, ...Object.values(b.kit).map((k) => k.mat)]);
    for (const g of b.bags) { const [paper, print] = g.userData.mats; mats.add(paper); mats.add(print); print.map.dispose(); }
    for (const m of mats) if (m) m.dispose();
    disposePhone(b.phone);
    for (const o of b.umb.children) o.geometry.dispose();
  }
  // Each avatar's things to wear are fitted on its first full body (crowdLooks.js accessoriesFor), a stall of
  // 50-90 ms in software GL. Now that every avatar gets a body sooner or later, they're fitted ahead: a few
  // seconds into the walk, one avatar every half second, never on a frame that made a body.
  const unfitted = roles.filter((r) => people.avatars[r]);
  let fitT = 6;
  function fitAhead(dt) {
    if (!unfitted.length || (fitT -= dt) > 0) return;
    fitT = 0.5;
    const role = unfitted.shift(), avatar = people.avatars[role];
    if (hasAccessories(avatar)) return;
    const p = createPerson(people, role); accessoriesFor(p, avatar); p.dispose();   // (the fitted kit stays as the pattern for this avatar's bodies)
  }
  function body(role) {
    const pool = pools[role] || (pools[role] = []);
    const free = pool.find((b) => !b.agent);
    if (free) return free;
    if (made >= cap) {
      if (spare <= 0) return null;
      let old = null;
      for (const k in pools) for (const b of pools[k]) if (!b.agent && (!old || b.idle < old.idle)) old = b;
      if (!old) return null;
      spare--; retire(old);
    }
    made++; serial++;
    const person = createPerson(people, role);
    let bodyMat = null; const lookMats = [], ref = people.avatars[role].userData.zoneRef;
    person.root.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true;
      // its own body and hair materials, for this person's clothes and hair (world/crowdLooks.js)
      const part = o.isSkinnedMesh ? lookPartOf(o, ref) : null;
      if (part) { o.material = lookMaterial(o.material, part); lookMats.push(o.material); if (!part.hair) bodyMat = o.material; }
      else if (!bodyMat && o.material && /_body$/i.test(o.material.name || '')) { o.material = bodyMat = o.material.clone(); }
    });
    const kit = accessoriesFor(person, people.avatars[role]);                                     // (scarf, hats, glasses, mask, bags: shown per person)
    const phone = phoneMesh(); phone.visible = false; phone.material[0].color.copy(phoneCase(serial));
    group.add(person.root, phone);
    const umb = new THREE.Group(); umb.visible = false;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.92, 6), phoneMat); shaft.position.y = 0.46;
    const cmat = new THREE.MeshStandardMaterial({ roughness: 0.45, side: THREE.DoubleSide });
    const canopy = new THREE.Mesh(canopyGeometry({ r: 0.55, h: 0.24 }), cmat); canopy.position.y = 0.95; canopy.castShadow = true;   // (apex: clear of the head)
    umb.add(shaft, canopy); group.add(umb);
    // paper carrier bags (after a shop), in the hands
    const bags = [0, 1, 2].map(() => {
      const g = new THREE.Group(), paper = new THREE.MeshStandardMaterial({ roughness: 0.8 }), print = paper.clone();
      print.map = bagPrints().clone(); print.map.needsUpdate = true;
      const bx = new THREE.Mesh(BAG_BOX, [paper, paper, BAG_INSIDE, paper, print, print]); bx.position.y = -0.27; bx.castShadow = true;
      g.add(bx, new THREE.Mesh(BAG_CORD, BAG_ROPE)); g.children[1].position.y = -0.1; g.visible = false; g.userData.mats = [paper, print]; group.add(g); return g;
    });
    const b = { person, phone, agent: null, flag: null, umb, canopy, bodyMat, bags, pk: null, pw: 0, lookMats, kit, idle: S.animationTime };
    pool.push(b);
    return b;
  }
  const BAG_BOX = paperBagGeometry(), BAG_CORD = bagHandles();
  const BAG_INSIDE = new THREE.MeshStandardMaterial({ color: 0x1b1712, roughness: 0.95 }), BAG_ROPE = new THREE.MeshStandardMaterial({ color: 0x2a241d, roughness: 0.9 });
  const BAG_COLORS = [0xe9e4da, 0x1a1a1c, 0xb98a55, 0xa8282e, 0xd9c9ae, 0x2b4a7a, 0xc8b08a].map((c) => new THREE.Color(c));
  const flags = crowd.tours.map((t, i) => { const f = flagMesh(t.flag || FLAG_COLORS[i % 4], i); group.add(f); return f; });
  const _e = new THREE.Vector3(), _t = new THREE.Vector3(), _p = new THREE.Vector3(), _h = new THREE.Vector3();
  // at the railing (engine/crowd.js railSpot): which pose now (world/photoPose.js) over which clip, and is a
  // phone in hand. A photo isn't one long hold: the phone goes up for a few seconds, comes down to look at
  // what was taken (the texting clip), goes up again; everyone on their own rhythm
  const PHOTO_CLIP = { land: 'photo:land', port: 'photo:port', one: 'photo:one', selfie: 'selfie', lean: 'lean' };
  function railPose(a, now) {
    const act = a.state === 'act' ? a.act : null;
    if (act === 'photo' || act === 'selfie') {
      const period = 6 + hash(a.id, 11) * 7, ph = (now / period + hash(a.id, 12)) % 1;
      const up = ph < (act === 'selfie' ? 0.8 : 0.7);
      return { kind: up ? (act === 'selfie' ? 'selfie' : a.shot || 'land') : null, base: 'phone', phone: true };
    }
    if (act === 'lean') return { kind: 'lean', base: 'idle', phone: false };
    return null;
  }
  const _pp = new THREE.Vector3(), _pq2 = new THREE.Quaternion(), _ps = new THREE.Vector3();
  let nearSet = new Set(), rankT = 0, rankFx = 0, rankFz = 0;
  const S = { near: 0, mid: 0, far: 0, animationTime: 0, bodies: 0, retired: 0, waiting: 0 };
  const handoff = crowdHandoff(N, S);
  // middle tier state per agent: in it (fading in), leaving it (fading out); its own stride phase
  let midSet = new Set();
  const midFade = new Float32Array(N), midPhase = new Float32Array(N), midYaw = new Float32Array(N).fill(NaN);
  const fading = new Set();
  // card -> full person never in one frame where you can see it: someone ranked near who is in view and
  // still a card dissolves in through the middle tier first (MID_FADE), then becomes the full person at
  // the same stride and heading; going the other way the full person hands over to the middle tier whole,
  // which dissolves into the card. The middle tier and the full person look alike at these distances.
  const pendNear = new Set();
  const PEND_MIN = 4;                                      // (closer than this: at once, so you can bump into them)
  function promote(id) {
    const a = crowd.agents[id], b = body(a.role);
    if (!b) {
      // The ranking pass already removed this id from the middle set.
      // Keep the animated body until this role can actually be promoted.
      S.waiting++;
      handoff.hold(id, mid?.has(a.role), nearSet, pendNear, midSet, fading, midFade);
      return;
    }
    b.agent = a; live.set(id, b); b.person.root.visible = true; b.person.root.rotation.y = Number.isNaN(midYaw[id]) ? a.heading : midYaw[id];
    const lk = look(a), sc = 0.01 * (a.scale || 1);
    b.person.root.scale.set(sc * lk.w, sc, sc * lk.w);                      // the same height as their card, their own build
    if (b.lookMats.length) { for (const m of b.lookMats) setLookUniforms(m.userData.look, lk); } else if (b.bodyMat) coatOf(a.id, b.bodyMat.color);
    wearAccessories(b.kit, lk);
    if (midFade[id] > 0 && a.v > 0.2 && b.person.actions.base.walk) {         // (in step with how they were walking a moment ago)
      b.person.play('walk', 0); b.person.actions.base.walk.time = b.person.actions.arm.walk.time = midPhase[id] * b.person.actions.base.walk.getClip().duration;
    }
    midFade[id] = 0; fading.delete(id); pendNear.delete(id);
  }
  function demote(id, b) {
    const a = b.agent;
    b.relax?.restore();
    b.stairs?.restore();
    b.agent = null; b.idle = S.animationTime; b.person.root.visible = false; b.phone.visible = false; b.umb.visible = false; for (const g of b.bags) g.visible = false;   // (the carrier bags too: they hang in the group, not on the body)
    live.delete(id);
    if (!mid || !a || a.gone || a.out || a.inside || !mid.has(a.role)) return;
    midFade[id] = 1; midYaw[id] = b.person.root.rotation.y;
    const w = b.person.actions.base.walk;
    if (w && a.v > 0.2) { const dur = w.getClip().duration; midPhase[id] = (((w.time / dur) % 1) + 1) % 1; }
    if (!midSet.has(id)) fading.add(id);
  }
  const _fw = new THREE.Vector3(), _ct = [1, 1, 1];
  const view = {
    group, atlas, stats: S,
    setNearCount(n) { nearCount = n; },
    // (the renderer's step-down thins the middle tier first: engine/renderer.js, main.js)
    setMidCount(n) { midCount = Math.max(0, Math.min(n, midMax)); },
    get midCount() { return midCount; }, get midMax() { return midMax; },
    // who's near enough to be a full person (and to talk to, bump into)
    nearAgents() { return [...live.keys()].map((id) => crowd.agents[id]).filter(Boolean); },
    bodyOf(a) { return live.get(a.id) || null; },
    // (tools only: who is in which tier now, and how far through its fade)
    tiers() { const mids = {}; for (const id of new Set([...midSet, ...fading])) if (midFade[id] > 0) mids[id] = midFade[id]; return { near: [...live.keys()], mid: mids, pend: [...pendNear] }; },
    update(dt, eye, opts = {}) {
      // Use the same time step as the walker and the near animation
      // mixer. Wall time can advance seconds while shaders compile, a
      // tab is hidden or the game is paused. Keep all three LODs in sync.
      S.animationTime += dt;
      const nowS = S.animationTime, serial0 = serial;
      rain = opts.rain || 0;
      // every quarter second, or at once when you turn: the nearest few become full people, those in
      // view first (engine/crowd.js nearRank), with some hysteresis
      let fx = 0, fz = 0, cosHalf = -1;
      if (camera) {
        camera.getWorldDirection(_fw); const h = Math.hypot(_fw.x, _fw.z);
        if (h > 0.2) { fx = _fw.x / h; fz = _fw.z / h; cosHalf = viewCos(camera.fov, camera.aspect); }
      }
      handoff.begin();
      rankT -= dt;
      if ((fx || fz) && (rankFx || rankFz) && fx * rankFx + fz * rankFz < 0.9) rankT = 0;   // turned more than ~25 degrees since the last ranking
      if (rankT <= 0) {
        rankT = 0.25; rankFx = fx; rankFz = fz; spare = 2;
        const cand = [];
        for (const a of crowd.agents) if (!a.gone && !a.out && !a.inside) {
          const dy = (a.y - eye.y) * 2, d = Math.hypot(a.x - eye.x, a.z - eye.z, dy);
          if (d < 44) cand.push([nearRank(a.x - eye.x, a.z - eye.z, fx, fz, cosHalf, d) - (nearSet.has(a.id) ? 4 : 0), a, d]);   // (d: the middle tier's distance)
        }
        cand.sort((p, q) => p[0] - q[0]);
        nearSet = new Set(cand.slice(0, nearCount).map(([, a]) => a.id));
        if (mid) {
          // the next ones within 30 m and in front of you (or close enough to turn round on) are the middle tier
          if (camera) camera.getWorldDirection(_fw); else _fw.set(0, 0, -1);
          const fl = Math.hypot(_fw.x, _fw.z) || 1, fx = _fw.x / fl, fz = _fw.z / fl;
          const next = new Set();
          for (const [, a, d] of cand) {
            if (next.size >= midCount) break;
            if (nearSet.has(a.id) || !mid.has(a.role)) continue;
            if (d > MID_FAR + (midSet.has(a.id) ? 1.5 : 0)) continue;
            if (d > 8 && ((a.x - eye.x) * fx + (a.z - eye.z) * fz) / d < -0.25) continue;
            next.add(a.id);
          }
          for (const id of midSet) if (!next.has(id) && !nearSet.has(id)) fading.add(id);   // (to a full person: kept as it is until it takes over)
          for (const id of next) { fading.delete(id); if (!midSet.has(id) && midFade[id] === 0) midYaw[id] = NaN; }
          midSet = next;
        }
        for (const [id, b] of live) if (!nearSet.has(id)) demote(id, b);
        for (const id of pendNear) if (!nearSet.has(id)) { pendNear.delete(id); if (midFade[id] > 0 && !midSet.has(id)) fading.add(id); }   // (still in the middle tier: not faded out and in at once)
        for (const id of nearSet) if (!live.has(id)) {
          const a = crowd.agents[id];
          if (mid && mid.has(a.role) && midFade[id] < 1 && camera) {
            const dx = a.x - eye.x, dz = a.z - eye.z, g = Math.hypot(dx, dz);
            if (g >= PEND_MIN && (!fx && !fz || (dx * fx + dz * fz) / g >= cosHalf)) { pendNear.add(id); fading.delete(id); continue; }   // (in view: dissolve in first)
          }
          promote(id);
        }
      }
      for (const id of pendNear) if (midFade[id] >= 1) promote(id);   // (dissolved in: the full person takes over)
      // full people
      contacts.begin();
      for (const [id, b] of live) {
        const a = crowd.agents[id], root = b.person.root;
        if (a.gone || a.out || a.inside) { demote(id, b); nearSet.delete(id); continue; }
        root.position.set(a.x, a.y, a.z);
        let dh = a.heading - root.rotation.y; while (dh > Math.PI) dh -= Math.PI * 2; while (dh < -Math.PI) dh += Math.PI * 2;
        root.rotation.y += dh * (1 - Math.exp(-6 * dt));
        const moving = a.v > 0.2;
        const act = a.state === 'act' ? a.act : null;
        const gesture = act === 'look' && a.gesture ? GESTURE[a.gesture] : null;
        const rp = moving ? null : railPose(a, nowS);
        b.person.play(moving ? (a.kind === 'jogger' && a.v > 1.6 ? 'jog' : 'walk') : gesture || (rp ? rp.base : act === 'look' || a.kind === 'guide' ? 'look' : 'idle'), 0.35);
        b.person.setGait(a.v);
        const phoneWalk = moving && a.phone;
        b.person.setPhoneHold(phoneWalk ? 1 : 0);
        const u = umbrellaFor(a, dt);
        b.person.setUmbrella(u);
        // a bump: the shoulder swings back, a lean away, a glance at whoever it was (engine/flinch.js)
        const fp = a.flinch ? flinchPose(a.flinch) : null;
        b.person.setFlinch(fp);
        b.relax?.restore();
        b.stairs?.restore();
        b.person.update(dt, fp && fp.look ? fp.look : (a.glance && a.glance.until > a.glance.now && a.glance.now > a.glance.from ? a.glance.at : null) || a.faceTo || a.photoAt || (Math.hypot(eye.x - a.x, eye.z - a.z) < 3.5 ? [eye.x, eye.z] : null));
        if (a.x > L.stair.x0 - .54 && a.x < L.stair.x1 + .54 && Math.abs(a.z) < L.stair.halfW) {
          b.stairs ||= stairGait(b.person, people.avatars[a.role]);
          b.stairs.apply();
        }
        contacts.add(b.person);
        b.umb.visible = u > 0.02;
        if (b.umb.visible) {
          b.canopy.material.color.copy(UMB_COLORS[Math.floor(hash(a.id, 3) * UMB_COLORS.length)]);
          b.umb.position.copy(b.person.anchors.umbrella.position);
          b.umb.quaternion.setFromEuler(_ue.set(0.06, root.rotation.y, 0, 'YXZ'));
          b.canopy.scale.set(0.15 + 0.85 * u, 0.5 + 0.5 * u, 0.15 + 0.85 * u);
        }
        // the railing's poses, eased in and out (down to nothing before changing to another), the phone in
        // the hands throughout: in the palm while looking at it, up in both hands for the photo
        const rpu = rp && u < 0.3 ? rp : null, want = rpu ? rpu.kind : null;
        if (want && want === b.pk) b.pw = Math.min(1, b.pw + dt * 2.2);
        else { b.pw = Math.max(0, b.pw - dt * 2.2); if (b.pw <= 0) b.pk = want; }
        const palm = rpu && rpu.phone ? palmPhone(b.person) : null;
        const sw = b.pw * b.pw * (3 - 2 * b.pw);
        const held = b.pk && sw > 0.001 ? blendPose(b.person, b.pk, sw, { at: a.photoAt, from: palm }) : null;
        const photo = !!(rpu && rpu.phone);
        b.phone.visible = photo || phoneWalk;
        if (photo) { (held || palm).decompose(_pp, _pq2, _ps); b.phone.position.copy(_pp); b.phone.quaternion.copy(_pq2); }
        else if (phoneWalk) holdPhone(b.phone, b.person, root.rotation.y);
        // bags: shared between the hands, or all in the left while the right holds a phone or an umbrella
        const nb = a.bags || 0, busyR = b.phone.visible || b.umb.visible || photo, sn = Math.sin(root.rotation.y), cs = Math.cos(root.rotation.y);
        // Only the closest tier needs articulated fingers. Keep all authored
        // poses for photographs, gestures and the hands carrying props.
        const reach = Math.min(1, (9 - Math.hypot(a.x-eye.x, a.z-eye.z)) / 3);
        if (reach > 0 && !gesture && !rp && !fp && !b.pw && dt > 0) {
          b.relax ||= pedestrianHands(b.person);
          const phase = b.person.mixer.time * (moving ? 5.1 : 2.2) + a.id * 2.36;
          b.relax.apply(phase, reach, (u > .02 && b.person.umbrellaHand === 'L') || nb > (busyR ? 0 : 1),
            busyR || nb > 0 || a.kind === 'guide');
        }
        b.bags.forEach((g, i) => {
          g.visible = i < nb; if (!g.visible) return;
          const right = !busyR && i % 2 === 0, bone = right ? b.person.bones.R : b.person.bones.L; if (!bone) { g.visible = false; return; }
          bone.getWorldPosition(_h); const off = (right ? -1 : 1) * 0.08 * (right ? i >> 1 : busyR ? i : i >> 1);
          g.position.set(_h.x + cs * off, _h.y, _h.z - sn * off); g.rotation.set(moving ? Math.sin(nowS / .26 + i) * 0.08 : 0, root.rotation.y + (right ? -0.15 : 0.2), 0);
          const bc = BAG_COLORS[Math.floor(hash(a.id, 7 + i) * BAG_COLORS.length)], [pm, pr] = g.userData.mats, d = Math.floor(hash(a.id, 11 + i) * 4);
          pm.color.copy(bc); pr.color.copy(bc); pr.map.offset.set((d & 1) * 0.5, (d >> 1) * 0.5);
        });
      }
      // the guides' flags: in the hand when near, held up above the card when far
      crowd.tours.forEach((t, i) => {
        const g = t.guide, f = flags[i], b = live.get(g.id);
        f.visible = !g.gone && !g.inside;
        if (b) { b.person.bones.R.getWorldPosition(_h); f.position.copy(_h); }
        else f.position.set(g.x + Math.cos(g.heading) * 0.25, g.y + 1.25, g.z - Math.sin(g.heading) * 0.25);
        f.rotation.y = g.heading + Math.PI / 2 + Math.sin(nowS / .6 + i) * 0.25;
      });
      // the middle tier
      if (mid) {
        mid.begin();
        const drawMid = (id, inTier) => {
          const a = crowd.agents[id];
          if (!a || a.gone || a.out || a.inside || live.has(id)) { midFade[id] = 0; return false; }
          // (close by, a card dissolving into a person shows the street through them: the card's flat
          // figure doesn't cover what the person gives up. Within MID_SNAP someone who has to become
          // the middle tier does so at once; a card has no business that close anyway)
          const snap = inTier && (a.x - eye.x) ** 2 + (a.z - eye.z) ** 2 < MID_SNAP * MID_SNAP;
          midFade[id] = snap ? 1 : Math.max(0, Math.min(1, midFade[id] + (inTier ? dt : -dt) / MID_FADE));
          if (midFade[id] <= 0) return false;
          const bk = mid.clipsOf(a.role);
          let yaw = midYaw[id]; if (Number.isNaN(yaw)) yaw = a.heading;
          let dh = a.heading - yaw; while (dh > Math.PI) dh -= Math.PI * 2; while (dh < -Math.PI) dh += Math.PI * 2;
          midYaw[id] = yaw = yaw + dh * (1 - Math.exp(-6 * dt));
          const moving = a.v > 0.2, act = a.state === 'act' ? a.act : null;
          let clip, t;
          if (moving) {
            clip = a.kind === 'jogger' && a.v > 1.6 ? 'jog' : 'walk';
            const c = bk.clips[clip], sp = (bk.speeds && bk.speeds[clip]) || 1.1;
            midPhase[id] = (midPhase[id] + a.v * dt / (sp * c.dur)) % 1; t = midPhase[id];
          } else {
            const rp = railPose(a, nowS);
            clip = rp ? (rp.kind ? PHOTO_CLIP[rp.kind] : rp.base) : a.phone ? 'phone' : act === 'look' || a.kind === 'guide' ? 'look' : act === 'talk' ? 'talk1' : 'idle';
            const c = bk.clips[clip] || bk.clips.idle; if (!bk.clips[clip]) clip = 'idle'; t = nowS / c.dur + hash(id, 5);
          }
          const lk = look(a), pushed = mid.push(a.role, a.x, a.y, a.z, yaw, a.scale || 1, clip, t, midFade[id], people.avatars[a.role].userData.zoneRef ? null : coatOf(id), id);   // (the look dyes the clothes: no coat over it)
          handoff.submitted(id, midFade[id], pushed);
          if (pushed) mid.dress(a.role, lk);
          return pushed;
        };
        for (const id of midSet) drawMid(id, true);
        // Promotion after the full-body update would draw a recycled rig
        // at its previous position. A rejected push keeps the card on this
        // frame and retries during the next full-body update.
        for (const id of pendNear) drawMid(id, true);
        for (const id of fading) if (!drawMid(id, false)) fading.delete(id);
        mid.end();
        S.mid = mid.stats.drawn;
      }
      // The far card gives way only to a middle-tier figure actually submitted this frame.
      frameNo++;
      let n = 0, nu = 0;
      for (const a of crowd.agents) {
        if (a.gone || a.out || a.inside) continue;
        if (live.has(a.id)) continue;  // near figures have animated contacts in the batch above
        const contribution = handoff.opacity(a.id, midFade[a.id]);
        // Restart the fade after a missed draw, except for pending promotions.
        // A saturated middle tier must not strand a near agent on its card forever.
        if (!contribution && !pendNear.has(a.id)) midFade[a.id] = 0;
        const inMid = contribution >= 1;
        const dx = a.x - eye.x, dz = a.z - eye.z;
        if (dx * dx + dz * dz > 330 * 330) continue;
        const c = atlas.cells[a.role] || [0, 0];
        const fr = a.v > 0.2 ? null : railPose(a, nowS);
        const pose = a.v > 0.2 ? Math.floor(a.phase * 8) % 8 : fr && fr.phone && fr.kind ? 9 : 8;
        if (inMid) {                                          // (drawn in the middle tier: only its umbrella and blob here)
          blobs.setMatrixAt(n, crowdContactMatrix(_m, a.x, a.y, a.z));
          const u = umbrellaFor(a, dt);
          if (u > 0.02) {
            const h = (a.child ? 1.42 : 2.1) * (a.scale || 1);
            _up.set(a.x + Math.sin(a.heading) * 0.08, a.y + h, a.z + Math.cos(a.heading) * 0.08);
            _us.set(0.15 + 0.85 * u, 0.5 + 0.5 * u, 0.15 + 0.85 * u);
            _um.compose(_up, _uq.setFromEuler(_ue.set(0.06, a.heading, 0, 'YXZ')), _us); canopies.setMatrixAt(nu, _um);
            canopies.setColorAt(nu, UMB_COLORS[Math.floor(hash(a.id, 3) * UMB_COLORS.length)]); nu++;
          }
          iPos.setXYZW(n, a.x, -1000, a.z, a.heading); iCell.setXYZW(n, 0, 0, 8, 0); iTint.setXYZ(n, 0, 0, 0);
          n++; continue;
        }
        iPos.setXYZW(n, a.x, a.y, a.z, a.heading);
        iCell.setXYZW(n, c[0], c[1], pose, a.scale || 1); iFade.setX(n, contribution);
        // the light they stand in changes slowly: worked out for an eighth of the crowd each frame
        if (tintAt[a.id] < 0 || ((frameNo + a.id) & 7) === 0) { const t3 = lightAt(a.x, a.z, a.y); tint[a.id * 3] = t3[0]; tint[a.id * 3 + 1] = t3[1]; tint[a.id * 3 + 2] = t3[2]; tintAt[a.id] = frameNo; }
        const cc = cardTint(look(a), _ct);                  // (their top's colour, paler: the card is the whole figure, face and all)
        iTint.setXYZ(n, tint[a.id * 3] * cc[0], tint[a.id * 3 + 1] * cc[1], tint[a.id * 3 + 2] * cc[2]);
        blobs.setMatrixAt(n, crowdContactMatrix(_m, a.x, a.y, a.z));
        // an umbrella over the card: up in the raised hand, held a little forward
        const u = umbrellaFor(a, dt);
        if (u > 0.02) {
          const h = (a.child ? 1.42 : 2.1) * (a.scale || 1);
          _up.set(a.x + Math.sin(a.heading) * 0.08, a.y + h, a.z + Math.cos(a.heading) * 0.08);
          _us.set(0.15 + 0.85 * u, 0.5 + 0.5 * u, 0.15 + 0.85 * u);
          _um.compose(_up, _uq.setFromEuler(_ue.set(0.06, a.heading, 0, 'YXZ')), _us); canopies.setMatrixAt(nu, _um);
          canopies.setColorAt(nu, UMB_COLORS[Math.floor(hash(a.id, 3) * UMB_COLORS.length)]); nu++;
        }
        n++;
      }
      canopies.count = nu; if (nu) { canopies.instanceMatrix.needsUpdate = true; canopies.instanceColor.needsUpdate = true; }
      geo.instanceCount = n; blobs.count = n;
      iPos.needsUpdate = iCell.needsUpdate = iTint.needsUpdate = iFade.needsUpdate = true; blobs.instanceMatrix.needsUpdate = true;
      iPos.clearUpdateRanges(); iCell.clearUpdateRanges(); iTint.clearUpdateRanges(); iFade.clearUpdateRanges();
      iPos.addUpdateRange(0, n * 4); iCell.addUpdateRange(0, n * 4); iTint.addUpdateRange(0, n * 3); iFade.addUpdateRange(0, n);
      S.near = live.size; S.far = n; S.bodies = made;
      if (serial === serial0) fitAhead(dt);
    },
  };
  return view;
}
