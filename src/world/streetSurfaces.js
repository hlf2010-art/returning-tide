// Small, fixed features of the Bund. All dimensions in metres.
import * as THREE from 'three';
import { L, roadLamps, ROAD_LAMP_WEST_OFFSET, crossing, deckLamps, DECK_LAMP_X, planterIslands, benches, PIER, telescope, stall, streetTrees, bundTrees, taxi, sedan } from './layout.js';
import { dressingProps, FOOT } from './dressingData.js';

// Fold a continuous stone strip up the flight. A recessed foot, a worn chamfer
// and a sheltered back edge still read when the camera is below the top steps.
// The profile and the return shadows are baked into the existing deck mesh.
export function buildSteps(deck, steel) {
  const { x0, x1, halfW, steps } = L.stair;
  const run = (x1 - x0) / steps, rise = L.deckY / steps;
  const pos = [], uv = [], shade = [];
  const widths = [-halfW, -halfW + .3, -halfW + 1.1, halfW - 1.1, halfW - .3, halfW];
  const side = [.38, .82, 1, 1, .82, .38];
  // Unroll the surface backwards from the upper landing so the slab joints meet.
  let u = x1 - steps * (rise + run);
  for (let i = 0; i < steps; i++) {
    const x = x0 + i * run, y = i * rise;
    const profile = [[0, 0, .44], [0, .042, .87], [0, rise - .018, 1.06],
      [i ? .018 : 0, rise, 1.12], [run - .10, rise, .97], [run, rise, i === steps - 1 ? 1 : .44]];
    // First tread is flush with the east pavement. Do not add a buried riser.
    for (let j = i ? 0 : 3; j < profile.length - 1; j++) {
      const emit = (k, col) => {
        const [dx, dy, light] = profile[k], z = widths[col];
        pos.push(x + dx, y + dy, z);
        uv.push((u + dx + dy) / 4.8, -z / 4.8);
        shade.push(light * side[col]);
      };
      for (let k = 1; k < widths.length; k++) {
        emit(j, k); emit(j + 1, k); emit(j + 1, k - 1);
        emit(j, k); emit(j + 1, k - 1); emit(j, k - 1);
      }
    }
    u += rise + run;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  deck.push(g);
  for (const part of deck.list) {
    const rgb = new Float32Array(part.attributes.position.count * 3).fill(1);
    if (part.attributes.position === g.attributes.position) {
      for (let i = 0; i < shade.length; i++) rgb.fill(shade[i], 3 * i, 3 * i + 3);
    }
    part.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
  }

  // Round stainless rails on short brackets anchored into each cheek.
  const length = Math.hypot(x1 - x0, L.deckY);
  const tube = new THREE.CylinderGeometry(.038, .038, length, 10);
  tube.rotateZ(-Math.atan2(x1 - x0, L.deckY));
  for (const s of [-1, 1]) {
    const z = s * (halfW - .135);
    steel.add(tube, { x: (x0 + x1) / 2, y: .97 + L.deckY / 2, z });
    for (let k = 0; k <= 5; k++) {
      const t = k / 5, x = x0 + (x1 - x0) * t, y = .85 + L.deckY * t;
      steel.cyl(x, y, z, .018, .018, .12, 6);
      steel.box(x, y, z + s * .07, .036, .035, .14);
    }
  }
}

// The planter wings are 43 cm above ground, with a central tapered foot.
// Seat it in a low stone plinth with a recessed metal skirt. Keep both
// within the planter's existing collision footprint, including its ends.
const planter = kind => kind === 'planter' || kind === 'planterEnd';
export function planterFootings(stone, metal) {
  for (const p of dressingProps()) {
    if (!planter(p.kind)) continue;
    const [w, d] = FOOT[p.kind];
    metal.box(p.x, L.curbH, p.z, 2 * w - .042, .041, 2 * d - .125);
    stone.box(p.x, L.curbH + .041, p.z, 2 * w, .062, 2 * d - .055);
    metal.box(p.x, L.curbH + .103, p.z, 2 * w - .072, .016, 2 * d - .136);
  }
}

// Static contact darkening, one transparent batch. No textures, shadow passes
// or per-frame updates. Rings follow the footprints instead of round blobs.
export function streetContacts() {
  const pos = [], rgba = [], indices = [];
  const ring = (x, y, z, w, d, a) => {
    for (const [sx, sz] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) {
      pos.push(Math.min(L.deckEdgeX, x + sx * w), y + .007, z + sz * d);
      rgba.push(0, 0, 0, a);
    }
  };
  function base(x, y, z, w, d, spread = .38, strength = 1) {
    if (z < L.zNorth - 15 || z > L.zSouth + 15) return;
    const n = pos.length / 3;
    ring(x, y, z, w, d, .53 * strength);
    ring(x, y, z, w + spread * .26, d + spread * .26, .19 * strength);
    ring(x, y, z, w + spread, d + spread, 0);
    indices.push(n, n + 1, n + 2, n, n + 2, n + 3);
    for (let j = n; j < n + 8; j++) {
      if (x === L.deckEdgeX && (j - n) % 4 === 1) continue; // outer side clipped at the river
      const k = (j - n) % 4 === 3 ? j - 3 : j + 1;
      indices.push(j, j + 4, k + 4, j, k + 4, k);
    }
  }
  const ch = L.curbH, Y = L.deckY;
  for (const z of roadLamps) {
    base(L.eastCurbX + .5, ch, z, .25, .25, .24);
    base(L.westCurbX - .5, ch, z + ROAD_LAMP_WEST_OFFSET, .25, .25, .24);
  }
  for (const p of [...crossing.vehPoles, ...crossing.pedPoles]) base(p.x, ch, p.z, .11, .11, .26);
  for (const p of dressingProps()) {
    if (p.x < L.street.xEnd || p.x >= L.deckEdgeX || !FOOT[p.kind] || p.kind === 'stakes') continue;
    const [w, d] = FOOT[p.kind], y = p.x > L.wallX ? Y : ch;
    if (planter(p.kind)) {
      base(p.x, y, p.z, w, d - .035, .56, 1.33);
      base(p.x, y + .119, p.z, .222, .242, .14, .94);
    } else if (p.kind === 'bike') base(p.x, y, p.z, w * .85, d * .4, .28, .56);
    else base(p.x, y, p.z, w, d, .3);
  }
  for (const t of [...streetTrees, ...bundTrees]) {
    base(t.x, ch + .01, t.z, .15, .15, .46);
  }
  for (const car of [taxi, sedan]) {
    base(car.x, 0, car.z, .74, 2.09, .66, 1.18);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      base(car.x + sx * .81, 0, car.z + sz * 1.46, .105, .09, .18);
    }
  }
  base(stall.x, ch, stall.z, .75, .31);
  for (const z of deckLamps) base(DECK_LAMP_X, Y, z, .28, .28);
  for (const p of planterIslands) base((p.x0 + p.x1) / 2, Y, (p.z0 + p.z1) / 2, (p.x1 - p.x0) / 2, (p.z1 - p.z0) / 2, .6);
  for (const b of benches) {
    base(b.x, Y, b.z, .17, .94, .53, .47);
    for (const s of [-1, 1]) base(b.x - .02, Y, b.z + s * .95, .25, .03, .22);
  }
  for (const s of [-1, 1]) {
    base(L.wallX - .05, ch, s * (L.stair.halfW + .18), .35, .35);
    // Only the visible east edge needs the trough shadow. Keep its whole
    // penumbra on the landing, including the corners over the flight.
    const end = s < 0 ? -L.zNorth : L.zSouth, start = L.stair.halfW + .55;
    base(3.5, Y, s * (start + end) * .5, .5, (end - start) * .5, .49);
    base(L.stair.x1 + .4, Y, s * (L.stair.halfW + .18), .1, .3, .26);
  }
  base(telescope.x, Y, telescope.z, .16, .16);
  for (const s of [-1, 1]) base(L.stair.x1 + 1.4, Y, s * (L.stair.halfW + 1.2), .21, .45);
  for (const [a, b] of [[L.zNorth - 15, PIER.z0], [PIER.z1, L.zSouth + 15]]) {
    base(L.deckEdgeX, Y, (a + b) / 2, .05, (b - a) / 2, .33);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(rgba, 4));
  g.setIndex(indices);
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true,
    polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
  mesh.name = 'street-contacts';
  return mesh;
}
