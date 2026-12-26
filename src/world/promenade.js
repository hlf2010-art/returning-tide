// The raised waterfront promenade: granite deck, the broad stair up from the road,
// river railing, lamps, benches, planters.
import * as THREE from 'three';
import { L, deckLamps, DECK_LAMP_X, benches, planterIslands, telescope, PIER } from './layout.js';
import { batchSet, flush } from './geo.js';
import { buildSteps } from './streetSurfaces.js';
import { streetLeaves } from './streetPlanting.js';
import { streetFinishes } from './streetFinishes.js';
import { ARCADE } from './floodWall.js';
import { ThinBatch, thinMesh } from './thinMembers.js';

const Y = L.deckY, FAR = 430;

export function lampGeometry(B, x, y, z) {
  B.granite.box(x, y, z, 0.56, 0.5, 0.56);
  B.granite.box(x, y + 0.5, z, 0.42, 0.14, 0.42);
  if (z < L.zNorth - 60 || z > L.zSouth + 60) {
    // Outside the playable ends only the silhouette of the fixture survives.
    B.iron.cyl(x, y + .64, z, .063, .161, 3.72, 7);
    B.iron.box(x, y + 3.86, z, .07, .07, 1.5);
    for (const s of [-1, 1]) {
      B.iron.cyl(x, y + 3.66, z + s * .68, .024, .124, .22, 6);
      B.lampGlass.add(new THREE.SphereGeometry(.19, 6, 4), { x, y: y + 3.52, z: z + s * .68 });
    }
    B.lampGlass.add(new THREE.SphereGeometry(.24, 7, 5), { x, y: y + 4.52, z });
    return;
  }
  // The lower shaft must stay just inside the clue poster at radius .162 m.
  B.iron.cyl(x, y + .64, z, .20, .204, .042, 24);
  B.iron.cyl(x, y + .682, z, .161, .198, .134, 24);
  B.iron.cyl(x, y + .816, z, .148, .161, 1.724, 32, { open: true, tileV: 2.8 });
  B.iron.cyl(x, y + 2.54, z, .14, .157, .056, 24);
  B.steel.cyl(x, y + 2.56, z, .157, .157, .017, 24);
  B.iron.cyl(x, y + 2.596, z, .093, .136, .122, 24);
  B.iron.cyl(x, y + 2.64, z, 0.06, 0.1, 1.6, 32, { tileV: 3.4 });
  B.iron.box(x, y + 3.86, z, 0.07, 0.07, 1.5);              // cross arm, along the river
  B.iron.cyl(x, y + 3.829, z, .091, .082, .13, 24);
  for (const s of [-1, 1]) {
    // Socket, retaining lip and the rain cap over each arm fitting.
    B.iron.cyl(x, y + 3.831, z + s * .68, .049, .047, .12, 16);
    B.iron.cyl(x, y + 3.951, z + s * .68, .011, .048, .026, 16);
    B.steel.cyl(x, y + 3.644, z + s * .68, .166, .169, .012, 28);
    // A curved forged brace between the arm and the shaft.
    const brace = new THREE.TorusGeometry(.40, .017, 8, 32, Math.PI / 2);
    B.iron.add(brace, { x, y: y + 3.46, z: z + s * .46, ry: s * Math.PI / 2 });
    B.iron.cyl(x, y + 3.66, z + s * 0.68, 0.024, 0.024, 0.22, 16);
    B.lampGlass.add(new THREE.SphereGeometry(.19, 44, 24, 0, 2 * Math.PI, .77, 2.17), { x, y: y + 3.52, z: z + s * 0.68 });
    B.iron.cyl(x, y + 3.647, z + s * .68, .105, .164, .083, 24);
    B.iron.cyl(x, y + 3.73, z + s * .68, .039, .105, .05, 20);
    for (let k = 0; k < 6; k++) {
      const angle = k * Math.PI / 3;
      B.steel.cyl(x + .166 * Math.cos(angle), y + 3.641, z + s * .68 + .166 * Math.sin(angle), .009, .009, .021, 6);
    }
    B.iron.cyl(x, y + 3.324, z + s * .68, .058, .019, .023, 8);
  }
  B.iron.cyl(x, y + 4.24, z, .133, .056, .088, 24);
  B.iron.cyl(x, y + 4.328, z, .166, .155, .034, 24);
  B.lampGlass.add(new THREE.SphereGeometry(.24, 44, 24, 0, 2 * Math.PI, .31, 2.14), { x, y: y + 4.52, z });
  B.iron.cyl(x, y + 4.74, z, 0.02, 0.12, 0.14, 20);
}

function tree(B, x, y, z, seed, { h = 3.4, spread = 2.1, leaf = 'leaf' } = {}) {
  let a = seed * 12.9898;
  const rnd = () => { a = Math.sin(a * 43758.5453 + 1.3) * 10000; return a - Math.floor(a); };
  B.bark.cyl(x, y, z, 0.12, 0.2, h * 0.7, 8);
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * 6.283 + rnd(), len = h * 0.6, g = new THREE.CylinderGeometry(0.04, 0.1, len, 6);
    g.translate(0, len / 2, 0); g.rotateZ(0.5 + rnd() * 0.3); g.rotateY(ang);
    B.bark.add(g, { x, y: y + h * 0.62, z });
  }
  // canopy: a loose umbrella of soft clumps (sphere normals kept, so it shades smoothly)
  for (let i = 0; i < 13; i++) {
    const ang = rnd() * 6.283, rad = i < 2 ? 0.2 : spread * (0.3 + rnd() * 0.65);
    const r = spread * (0.3 + rnd() * 0.2);
    const g = new THREE.IcosahedronGeometry(r, 1), p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const j = 1 + Math.sin(p.getX(k) * 7.1 + p.getY(k) * 9.3 + p.getZ(k) * 5.7 + i * 2.0) * 0.14;
      p.setXYZ(k, p.getX(k) * j, p.getY(k) * j * 0.62, p.getZ(k) * j);
    }
    const lift = (1 - rad / (spread * 0.95)) * 0.9;
    B[leaf].add(g, { x: x + Math.cos(ang) * rad, y: y + h + 0.2 + lift + (rnd() - 0.5) * 0.5, z: z + Math.sin(ang) * rad });
  }
}
export { tree };

// All pickets have the same section and both ends are hidden in the rails.
// Write just the exposed sides into one buffer instead of merging thousands
// of small BoxGeometries and processing invisible caps in every shadow pass.
// Each picket also carries its centre line, so far off it thins into a steady line (world/thinMembers.js).
function railingPickets(iron, x, centres) {
  const section = new THREE.CylinderGeometry(.0163, .0163, .66, 4, 1, true);
  section.rotateY(Math.PI / 4 + .34);
  section.translate(x, Y + .76, 0);
  const picket = section.toNonIndexed();
  picket.computeVertexNormals();
  const n = picket.attributes.position.count, axis = new Float32Array(n * 4), along = new Float32Array(n * 3);
  const half = 2 * .0163 * Math.SQRT2 / Math.PI;      // a square's mean half-width: twice its side over pi
  for (let i = 0; i < n; i++) { axis.set([x, picket.attributes.position.getY(i), 0, half], i * 4); along[i * 3 + 1] = 1; }
  picket.setAttribute('thinAxis', new THREE.BufferAttribute(axis, 4));
  picket.setAttribute('thinAlong', new THREE.BufferAttribute(along, 3));
  const g = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(picket.attributes)) {
    const src = attr.array, data = new Float32Array(src.length * centres.length), size = attr.itemSize;
    for (let i = 0; i < centres.length; i++) {
      const offset = i * src.length;
      data.set(src, offset);
      if (name === 'position' || name === 'thinAxis') {
        for (let k = 2; k < src.length; k += size) data[offset + k] += centres[i];
      }
    }
    g.setAttribute(name, new THREE.BufferAttribute(data, attr.itemSize));
  }
  iron.push(g);
}

export function createPromenade(M) {
  const group = new THREE.Group(); group.name = 'promenade';
  const st = L.stair, hw = st.halfW;
  const B = batchSet(['deck', 'granite', 'iron', 'lampGlass', 'hedge', 'topiary', 'wood', 'steel', 'bark', 'leaf', 'binBlue', 'binGrey']);
  // the railings' rails, posts and pickets: thin members, steady lines from afar (world/thinMembers.js)
  const roadRail = new ThinBatch(), riverSteel = new ThinBatch(), riverIron = new ThinBatch();

  const greenery = streetLeaves(B.topiary, 8744);

  // deck surface (three slabs around the stair recess) and its granite body
  B.deck.floor(L.wallX, L.deckEdgeX, -FAR, -hw, Y, 4.8);
  B.deck.floor(L.wallX, L.deckEdgeX, hw, FAR, Y, 4.8);
  B.deck.floor(st.x1, L.deckEdgeX, -hw, hw, Y, 4.8);
  const depth = Y - L.waterY + 1.5;
  B.granite.box(14, Y - depth, -(FAR + hw) / 2, 24, depth - 0.01, FAR - hw);
  B.granite.box(14, Y - depth, (FAR + hw) / 2, 24, depth - 0.01, FAR - hw);
  B.granite.box((st.x1 + L.deckEdgeX) / 2, Y - depth, 0, L.deckEdgeX - st.x1, depth - 0.01, hw * 2);

  // the stair: 20 risers of 15 cm
  buildSteps(B.deck, B.steel);
  // parapets: along the road edge and down both sides of the stair
  for (const s of [-1, 1]) {
    const zc = s * (FAR + hw + 0.35) / 2, len = FAR - hw - 0.35;
    // over the road: a stainless railing on a low granite kerb (posts every 1.8 m, four rails and a flat
    // top rail), as the flood wall has, so from the street you see the promenade's people through it
    B.granite.box(L.wallX + 0.06, Y, zc, 0.4, 0.24, len);
    B.granite.box(L.wallX + 0.06, Y + 0.24, zc, 0.44, 0.04, len);
    roadRail.member(L.wallX + 0.06, Y + 1.1, zc, 0.09, 0.035, len);
    for (const hy of [0.46, 0.66, 0.86]) roadRail.member(L.wallX + 0.06, Y + hy, zc, 0.035, 0.035, len);
    for (let z = hw + 0.6; z < FAR; z += 1.8) roadRail.box(L.wallX + 0.06, Y + 0.28, s * z, 0.05, 0.82, 0.05);
    B.granite.box(3.1, Y, zc, 1.8, 0.42, len);                   // hedge trough behind it
    B.hedge.box(3.1, Y + 0.42, zc, 1.5, 0.3, len - 0.3);
    greenery.edge(3.85, Y + .72, zc - len / 2, zc + len / 2);
    // and clipped balls of box along it, one every 3 m
    for (let z = hw + 1.5; z < FAR - 1; z += 3) {
      greenery.shrub(B.hedge, 3.1, Y + .9, s * z);
    }
    // The newel's cap and projecting nosing break up the stair silhouette.
    B.granite.box(L.wallX - .05, 1.25, s * (hw + .18), .758, .072, .758);
    B.granite.box(L.wallX - .05, 1.322, s * (hw + .18), .68, .036, .68);
    B.granite.box((st.x0 + st.x1) / 2 + 0.1, Y, s * (hw + 0.18), st.x1 - st.x0 + 0.2, 1.05, 0.36);
    B.granite.box((st.x0 + st.x1) / 2 + 0.1, Y + 1.05, s * (hw + 0.18), st.x1 - st.x0 + 0.3, 0.1, 0.5);
    B.granite.box(st.x1 + 0.2, Y, s * (hw + 0.18), 0.6, 1.3, 0.6);  // newel at the head of the stair
    B.granite.box(L.wallX - 0.05, 0, s * (hw + 0.18), 0.7, 1.25, 0.7); // and at its foot
  }

  // the road-side face of the retaining wall: plinth, piers, coping
  // (north of the Customs House the wall's lower level is a row of shops instead: world/floodWall.js)
  const runs = (a, b) => (b <= ARCADE.zN || a >= ARCADE.zS ? [[a, b]] : [[a, ARCADE.zN], [ARCADE.zS, b]].filter(([p, q]) => q - p > 0.1));
  for (const s of [-1, 1]) {
    const [a, b] = s < 0 ? [-FAR, -hw - 0.7] : [hw + 0.7, FAR];
    for (const [p, q] of runs(a, b)) {
      B.granite.box(L.wallX - 0.1, 0, (p + q) / 2, 0.2, 0.6, q - p);
      B.granite.box(L.wallX - .08, Y - .3, (p + q) / 2, .30, .30, q - p);
      B.granite.box(L.wallX - .107, Y - .12, (p + q) / 2, .36, .084, q - p);
      B.granite.box(L.wallX - .11, .554, (p + q) / 2, .282, .064, q - p);
    }
    for (let z = hw + 3.4; z < FAR; z += 6) if (s * z < ARCADE.zN - 0.5 || s * z > ARCADE.zS + 0.5) B.granite.box(L.wallX - 0.12, 0.6, s * z, 0.24, Y - 0.9, 0.8);
  }

  // A continuous oval handrail, cast pickets and wider shoe plates.
  // Repeat whole bays up to the pier. The old run lost its pickets north
  // of the arcade and had a post hanging in mid-air at the pier opening.
  const rx = L.deckEdgeX + .08, pickets = [];
  const finial = new THREE.LatheGeometry([
    [.078,0], [.079,.008], [.076,.014], [.065,.018],
    ...Array.from({length: 9}, (_,i) => {
      const a = (i + 1) * Math.PI / 18;
      return [.065*Math.cos(a), .018 + .047*Math.sin(a)];
    }),
  ].map(([r,h]) => new THREE.Vector2(r,h)), 26);
  // A cast socket sleeves the intersection of the post and handrail.
  // Its stepped lips overlap the rail at both ends, with a recessed joint.
  const socket = new THREE.LatheGeometry([
    [.055,-.104], [.061,-.101], [.061,-.089], [.057,-.086],
    [.06,-.076], [.066,-.068], [.068,0], [.066,.068], [.06,.076],
    [.057,.086], [.061,.089], [.061,.101], [.055,.104],
  ].map(v => new THREE.Vector2(...v)), 16).rotateX(Math.PI / 2);
  for (const [a, b] of [[-FAR, PIER.z0], [PIER.z1, FAR]]) {
    const zc = (a + b) / 2, len = b - a;
    B.granite.box(rx + .12, Y, zc, .50, .225, len);
    B.granite.box(rx + .12, Y + .225, zc, .533, .035, len);
    // Hands wear the crown smoother than the dark enamel below. Join
    // the two arcs at common vertices to keep a single continuous profile.
    // Keep the 24-sided oval in close-up. Both arcs share an axis and
    // matching lengthwise cuts for distance-dependent widening.
    const line = { p: new THREE.Vector3(rx, Y + 1.17, zc), dir: new THREE.Vector3(0, 0, 1), half: .054 * (1 + .73) / 2 };
    for (const [batch, start, segments] of [[riverSteel, 5, 2], [riverIron, 7, 10]]) {
      const rail = new THREE.CylinderGeometry(.054, .054, len, 2 * segments, Math.ceil(len / 2), true,
        start * Math.PI / 6, segments * Math.PI / 6);
      const uv = rail.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * len);
      rail.rotateX(Math.PI / 2);
      batch.add(rail, { x: rx, y: Y + 1.17, z: zc, sy: .73, line });
    }
    riverIron.member(rx, Y + 1.09, zc, .042, .045, len);
    riverIron.member(rx, Y + .39, zc, .045, .04, len);
    const count = Math.round(len / 2.4), bay = len / count;
    for (let i = 0; i <= count; i++) {
      const z = a + i * bay;
      riverIron.box(rx, Y + .26, z, .091, .964, .091);
      if (z < L.zNorth - 40 || z > L.zSouth + 40) continue;
      B.iron.box(rx, Y + .26, z, .155, .045, .155);
      B.iron.box(rx, Y + .305, z, .123, .134, .123);
      B.iron.box(rx, Y + 1.208, z, .142, .025, .142);
      B.iron.add(socket, {x:rx, y:Y+1.17, z, sy:.83});
      B.iron.add(finial, {x:rx, y:Y+1.233, z});
      if (i === count) continue;
      for (let j = 1; j < 15; j++) pickets.push(z + j * bay / 15);
    }
  }
  railingPickets(riverIron, rx, pickets);
  for (const z of [PIER.z0 - .25, PIER.z1 + .25]) B.granite.box(rx + .05, Y, z, .6, 1.5, .6);

  // lamps along the river
  for (const z of deckLamps) lampGeometry(B, DECK_LAMP_X, Y, z);

  // benches facing the water
  for (const b of benches) {
    for (const s of [-1, 1]) {
      B.iron.box(b.x - 0.02, Y, b.z + s * 0.95, 0.5, 0.42, 0.06);
      B.iron.box(b.x - 0.25, Y + 0.42, b.z + s * 0.95, 0.05, 0.46, 0.06, { rotY: 0 });
    }
    for (let k = 0; k < 4; k++) B.wood.box(b.x - 0.18 + k * 0.13, Y + 0.42, b.z, 0.11, 0.035, 2.1);
    for (let k = 0; k < 3; k++) B.wood.box(b.x - 0.27, Y + 0.52 + k * 0.13, b.z, 0.035, 0.1, 2.1);
  }

  // planter islands with a clipped hedge (and a camphor tree each, see trees.js)
  planterIslands.forEach((p, i) => {
    const cx = (p.x0 + p.x1) / 2, cz = (p.z0 + p.z1) / 2, w = p.x1 - p.x0, d = p.z1 - p.z0;
    B.granite.box(cx, Y, cz, w, 0.46, d);
    B.granite.box(cx, Y + 0.46, cz, w + 0.06, 0.06, d + 0.06);
    greenery.bed(B.hedge, cx, Y + .52, cz, w - .70, d - .70);
  });

  greenery.finish();

  // coin telescope, pointed at Lujiazui
  const t = telescope;
  B.iron.cyl(t.x, Y, t.z, 0.16, 0.22, 0.12, 12); B.steel.cyl(t.x, Y + 0.12, t.z, 0.05, 0.06, 1.25, 10);
  B.steel.box(t.x, Y + 1.37, t.z, 0.2, 0.16, 0.22);
  for (const s of [-1, 1]) {
    const g = new THREE.CylinderGeometry(0.075, 0.06, 0.5, 12); g.rotateZ(Math.PI / 2 - 0.12);
    B.steel.add(g, { x: t.x + 0.12, y: Y + 1.58, z: t.z + s * 0.09 });
  }

  // paired litter bins at the head of the stair
  for (const s of [-1, 1]) {
    B.binGrey.box(st.x1 + 1.4, Y, s * (hw + 1.2) - 0.24, 0.42, 0.85, 0.42);
    B.binBlue.box(st.x1 + 1.4, Y, s * (hw + 1.2) + 0.24, 0.42, 0.85, 0.42);
    B.iron.box(st.x1 + 1.4, Y + 0.85, s * (hw + 1.2), 0.5, 0.05, 1.0);
  }

  const std = (o) => new THREE.MeshStandardMaterial(o);
  const mats = {
    ...M, ...streetFinishes(M), bark: std({ color: 0x3a3229, roughness: 0.9 }), leaf: std({ color: 0x2c4a2c, roughness: 0.8, emissive: 0x0b140a }),
    binBlue: std({ color: 0x1c4f8f, roughness: 0.5, metalness: 0.3 }), binGrey: std({ color: 0x16171a, roughness: 0.5, metalness: 0.3 }),
  };
  flush(B, mats, group, 'prom-');
  group.add(thinMesh(roadRail, mats.steel, 'prom-road-rail'), thinMesh(riverSteel, mats.steel, 'prom-river-crown'), thinMesh(riverIron, mats.iron, 'prom-river-rail'));
  return { group };
}
