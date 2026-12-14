// Real car models in the traffic (tools/cars/process.mjs, public/models/cars/, credits in
// public/models/cars/CREDITS.md). Every car of a model is drawn together: one InstancedMesh per part
// (paint, glass, tyres, chrome, lamps...) whatever the number of cars, so a dozen BYD Hans cost about
// what one does. Each car has its own paint (instance colour), brake lights and green new-energy plate.
// Two versions of each model: the full one within NEAR m of you, a lighter one beyond.
// The wheels roll in the same instanced batches as the rest of the trim.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { fitText, makeCanvas, tex, FONT } from './canvas.js';
import { T } from './text.js';
import { finishCoachwork } from './vehicleGlass.js';
import { pillarFinish, reshape, cab, wagon, cabinMesh, wheelCovers } from './fleetCabin.js';
import { rollingAxles } from './fleetWheels.js';

const NEAR = 38, MAX = 64;            // m to the lighter version; cars of one model at most
const TAIL_RUN = new THREE.Color(0.55, 0.02, 0.015), TAIL_BRAKE = new THREE.Color(4.2, 0.12, 0.06);
// taxi: the same car with a lit roof sign (and a taxi's paint, chosen by the caller); one file, one load
const HAN = { file: 'byd-han.glb', far: 'byd-han-far.glb', len: 4.995, width: 1.91, height: 1.495, wheelbase: 2.92 };
// The imported tyres' lowest points are 41 mm and 2 mm above the road,
// and the simplified mesh has another 9 mm of clearance. Seat both axles
// with a few mm of tread compression. Leave simulation transforms level.
export const tyreSeat = [0, .009].map(drop =>
  new THREE.Matrix4().makeRotationX(.01299).setPosition(0, -.027 - drop, 0));
export const FLEET_MODELS = {
  'byd-han': HAN,
  'taxi-han': { ...HAN, taxi: true, profile: cab, height: HAN.height + cab.rise },
  'touring': { ...HAN, profile: wagon, height: HAN.height + wagon.rise },
};
// the roof sign of a Shanghai taxi: a lit box reading 出租 TAXI both ways, on the roof a little behind its middle
function taxiRoof(M) {
  const g = new THREE.Group();
  const [c, x] = makeCanvas(400, 128);
  x.fillStyle = '#fff6d8'; x.fillRect(0, 0, 400, 128); x.fillStyle = '#0c5c5c';
  x.font = `700 78px ${FONT.sans}`; x.textAlign = 'center'; x.textBaseline = 'middle'; fitText(x, `${T.taxi} TAXI`, 200, 68, 370);
  const map = tex(c, { repeat: false });
  const face = new THREE.MeshStandardMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: .65, roughness: 0.6 }); face.name = 'taxi-sign';
  const y = M.height + 0.13, z = -0.12 * M.len / 4.6;
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.22, 0.12), new THREE.MeshStandardMaterial({ color: 0x1d1f21, roughness: 0.5 })); box.position.set(0, y, z);
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.03, 0.2), box.material); base.position.set(0, M.height + 0.01, z);
  for (const [dz, ry] of [[0.062, 0], [-0.062, Math.PI]]) { const f = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.2), face); f.position.set(0, y, z + dz); f.rotation.y = ry; g.add(f); }
  g.add(box, base);
  return g;
}
// fictional Shanghai new-energy plates (green), a few of them, front and back
const PLATES = ['沪A·D52817', '沪A·F09M33', '沪A·D7K160', '沪A·DF3389'];
function plateTexture() {
  const W = 256, H = 80 * PLATES.length, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  PLATES.forEach((t, i) => {
    const y = i * 80, g = x.createLinearGradient(0, y, 0, y + 80); g.addColorStop(0, '#f4f7f2'); g.addColorStop(0.45, '#9fd9a8'); g.addColorStop(1, '#2f9e55');
    x.fillStyle = g; x.fillRect(0, y, W, 80); x.strokeStyle = '#1a1a1a'; x.lineWidth = 4; x.strokeRect(3, y + 3, W - 6, 74);
    x.fillStyle = '#111'; x.font = '700 46px "Noto Sans SC", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; fitText(x, t, W / 2, y + 42, W - 22);
  });
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; return tex;
}

// One fleet for the whole city: the Bund road's traffic and Henan Road's share its models and its
// instanced parts (one load, one draw call per part for every car of a model on both roads).
let shared = null;
export function sharedFleet() { return shared || (shared = createFleet()); }

export function createFleet({ base = './models/cars/' } = {}) {
  const group = new THREE.Group(); group.name = 'fleet';
  const models = {};                 // id -> { near: [InstancedMesh], far: [...], plates: [InstancedMesh x PLATES], cars: [] }
  const plateTex = typeof document !== 'undefined' ? plateTexture() : null;
  const plateGeo = (() => {
    // one quad per plate variant (its strip of the texture), front and rear
    const geos = PLATES.map((_, i) => {
      const g = new THREE.PlaneGeometry(0.44, 0.14), uv = g.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setY(k, 1 - (i + 1 - uv.getY(k)) / PLATES.length);
      return g;
    });
    return geos;
  })();
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _up = new THREE.Vector3(0, 1, 0);
  const plateMats = [];

  function parts(scene, castShadow, wheels = null, profile = null) {
    // each mesh of the processed model becomes an InstancedMesh; paint takes instance colours,
    // the tail lamps become unlit so braking can brighten them per car
    const out = [];
    scene.updateMatrixWorld(true);
    scene.traverse((o) => {
      if (!o.isMesh) return;
      let mat = o.material, kind = mat.name || '';
      if (kind === 'logo5') return;   // the maker's badges: left off (the car runs under an invented name)
      if (kind === 'tail') mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      else if (kind === 'paint' || kind === 'glass') {
        mat = mat.clone();
        finishCoachwork(mat, kind === 'glass', castShadow, profile);
      }
      const geo = o.geometry.clone().applyMatrix4(o.matrixWorld);
      if (kind === 'lamp') {
        mat = mat.clone();
        mat.vertexColors = true;
        pillarFinish(geo, profile);
      }
      reshape(geo, profile);
      const im = new THREE.InstancedMesh(geo, mat, MAX); im.count = 0; im.frustumCulled = false; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.castShadow = castShadow && kind !== 'glass'; im.receiveShadow = true; im.name = `fleet-${kind || 'part'}`;
      im.userData.kind = kind;
      // The far tyre's low-poly outline would move vertically by up to
      // 28 mm as it turns. Preserve its contact silhouette past 38 m.
      // Spokes, hubs and discs continue to rotate at both distances.
      if (castShadow || kind !== 'tyre') wheels?.attach(im, kind);
      if (kind === 'paint' || kind === 'tail') { for (let i = 0; i < MAX; i++) im.setColorAt(i, new THREE.Color(1, 1, 1)); }
      out.push(im); group.add(im);
    });
    return out;
  }
  const files = {};                  // one download per file, whichever models share it
  const fetchFile = (f) => files[f] || (files[f] = new GLTFLoader().loadAsync(base + f));
  async function load(id) {
    const M = FLEET_MODELS[id];
    const [near, far] = await Promise.all([fetchFile(M.file), fetchFile(M.far)]);
    const rec = models[id];
    rec.nearWheels = rollingAxles(MAX); rec.farWheels = rollingAxles(MAX);
    rec.near = parts(near.scene, true, rec.nearWheels, M.profile);
    rec.far = parts(far.scene, false, rec.farWheels, M.profile);
    rec.near.push(...parts(cabinMesh(M.profile), false));
    if (M.profile) rec.near.push(...parts(wheelCovers(M.profile), false, rec.nearWheels));
    if (M.taxi && typeof document !== 'undefined') { const roof = taxiRoof(M); rec.near.push(...parts(roof, true)); rec.far.push(...parts(roof, false)); }
    rec.plates = plateGeo.map((g, i) => {
      if (!plateMats[i]) plateMats[i] = new THREE.MeshBasicMaterial({ map: plateTex, toneMapped: true });
      const im = new THREE.InstancedMesh(g, plateMats[i], MAX * 2); im.count = 0; im.frustumCulled = false; im.name = `fleet-plate-${i}`; group.add(im); return im;
    });
    rec.ready = true;
  }
  return {
    group,
    models: FLEET_MODELS,
    // a model built in code (the street's generic sedan and the taxi, world/vehicles.js): its meshes
    // become instanced parts at once; no lighter version, no plates (it carries its own)
    addTemplate(id, scene) {
      if (models[id]) return;
      const rec = models[id] = { cars: [], ready: true, loading: Promise.resolve(), template: true };
      rec.near = parts(scene, true); rec.far = rec.near; rec.plates = [];
    },
    // a car of this model: returns its handle (the vehicle's group still carries position and children)
    add(id, { paint = 0xeeeeee } = {}) {
      const rec = models[id] || (models[id] = { cars: [], ready: false, loading: null });
      if (!rec.loading) rec.loading = load(id).catch((e) => { console.warn('fleet model', id, e); rec.failed = true; });
      const car = { id, n: rec.cars.length, paint: new THREE.Color(paint), braking: false, wheelDist: 0, plate: rec.cars.length % PLATES.length };
      rec.cars.push(car);
      return car;
    },
    ready: (id) => !!(models[id] && models[id].ready),
    // per frame, after the vehicles are placed: cars = [{ car, obj (its group), visible }]
    sync(eye) {
      for (const rec of Object.values(models)) {
        if (!rec.ready) continue;
        let nNear = 0, nFar = 0;
        const counts = rec.plates.map(() => 0);
        for (const car of rec.cars) {
          const o = car.obj; if (!o || !car.visible) continue;
          o.updateMatrixWorld(); _m.copy(o.matrixWorld);
          const near = rec.template || !eye || Math.hypot(_m.elements[12] - eye.x, _m.elements[14] - eye.z) < NEAR;   // (eye in world coordinates)
          if (!rec.template) _m.multiply(tyreSeat[near ? 0 : 1]);
          const set = near ? rec.near : rec.far, k = near ? nNear++ : nFar++;
          (near ? rec.nearWheels : rec.farWheels)?.set(k, car.wheelDist);
          for (const im of set) {
            im.setMatrixAt(k, _m);
            if (im.userData.kind === 'paint') im.setColorAt(k, car.paint);
            else if (im.userData.kind === 'tail') im.setColorAt(k, car.braking ? TAIL_BRAKE : TAIL_RUN);
          }
          if (near && !rec.template) {
            // plates: front and rear, on the bumpers
            const M = FLEET_MODELS[car.id], pi = car.plate, pm = rec.plates[pi];
            for (const [z, ry] of [[M.len / 2 + 0.01, 0], [-M.len / 2 - 0.01, Math.PI]]) {
              _p.set(0, 0.45, z); _q.setFromAxisAngle(_up, ry);
              const local = new THREE.Matrix4().compose(_p, _q, _s);
              pm.setMatrixAt(counts[pi]++, local.premultiply(_m));
            }
          }
        }
        if (nNear) rec.nearWheels?.sync();
        if (nFar) rec.farWheels?.sync();
        for (const im of rec.near) { im.count = nNear; im.visible = nNear > 0; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; }
        if (rec.far !== rec.near) for (const im of rec.far) { im.count = nFar; im.visible = nFar > 0; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; }
        rec.plates.forEach((im, i) => { im.count = counts[i]; im.visible = counts[i] > 0; im.instanceMatrix.needsUpdate = true; });
      }
    },
  };
}
