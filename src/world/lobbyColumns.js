// Cut the eight sides of the Peace Hotel columns from the existing scanned
// marble. A small round-over on each arris catches a moving highlight without
// rounding off the entire face. All eight piers share five draws.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// UV rectangles inside separate stone slabs, avoiding the scan's grout.
// Source texture coordinates start at the lower left. The map repeats 3×.
const slabs = [
  [.084, .57, .224, .191], [.715, .34, .175, .185],
  [.101, .02, .179, .264], [.373, .807, .199, .172],
  [.322, .328, .182, .201], [.728, .57, .236, .202],
  [.363, .018, .173, .282], [.049, .338, .206, .18],
];

export function pillarSection(radius, base, top, index, bevel = .026) {
  const [u, v, width, height] = slabs[index];
  const points = [], normal = [], uv = [], idx = [];
  // Alternate diagonal cuts while keeping each rotated footprint wholly
  // inside its own slab. Keep the lightmap vertical on every face.
  const angle = [.13, -.36, .29, -.22, .38, -.15, .25, -.32][index];
  const cos = Math.cos(angle), sin = Math.sin(angle), bound = cos + Math.abs(sin);
  const half = Math.PI / 8;
  // Walk counterclockwise from +z. At each corner the centre of the fillet
  // lies one radius inside both neighbouring planes.
  const inset = radius - bevel / Math.cos(half);
  // Duplicate the first vertex pair at the UV seam so the last face does
  // not stretch the entire texture backwards across one facet.
  for (let side = 0; side <= 8; side++) {
    const a = (side + .5) * Math.PI / 4;
    const x = Math.sin(a) * inset, z = Math.cos(a) * inset;
    for (let j = 0; j <= (side === 8 ? 0 : 4); j++) {
      const t = a + (j / 2 - 1) * half, nx = Math.sin(t), nz = Math.cos(t);
      const k = points.length / 3;
      for (const y of [base, top]) {
        points.push(x + nx * bevel, y, z + nz * bevel);
        normal.push(nx, 0, nz);
        // Keep the long faces between the scanned grout lines.
        const a = (side + .06 * j / 4) / 8, b = (y - base) / (top - base);
        const s = (index % 2 ? .5 - a : a - .5), t = (index % 3 ? b - .5 : .5 - b);
        uv.push((u + width * (.5 + (s*cos - t*sin) / bound)) / 3,
          (v + height * (.5 + (t*cos + s*sin) / bound)) / 3);
      }
      if (side === 8) break;
      const next = k + 2;
      idx.push(k, next, k + 1, k + 1, next, next + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const lightUV = g.getAttribute('uv').clone();
  for (let i = 0; i < lightUV.count; i++) lightUV.setXY(i, .5, i % 2);
  g.setAttribute('uv1', lightUV);
  return g;
}

export function peaceColumns(group, origin, room, floor, { stone, black, brass, bronze, glass }) {
  const parts = new Map();
  function put(mat, geo) {
    if (!parts.has(mat)) parts.set(mat, []);
    parts.get(mat).push(geo);
  }
  function course(mat, y, h, lower, upper = lower, count = 48) {
    put(mat, new THREE.CylinderGeometry(upper, lower, h, count).rotateY(Math.PI / count).translate(0, y + h / 2, 0));
  }
  // Flared kick plate, polished turned marble and a stepped brass collar.
  course(black, .0, .064, .527, .527);
  course(black, .064, .032, .525, .499);
  course(bronze, .096, .012, .499);
  course(black, .108, .317, .496, .473);
  course(black, .425, .027, .473, .464);
  course(brass, .452, .038, .471, .466);
  course(black, .490, .038, .467, .427);
  course(bronze, .528, .022, .432, .418);
  // The head is octagonal again. The bevelled rings return over the shaft.
  const h = room.h - .90;
  course(bronze, h - .085, .024, .412, .42, 8);
  course(brass, h - .061, .018, .422, .431, 8);
  course(bronze, h - .043, .056, .43, .476, 8);
  course(brass, h + .013, .037, .477, .487, 8);
  course(glass, h + .05, .211, .461, .492, 8);
  course(brass, h + .261, .028, .512, .531, 8);
  course(bronze, h + .289, .092, .53, .6, 8);
  course(brass, h + .381, .019, .607, .62, 8);
  course(bronze, h + .40, .101, .62, .645, 8);
  course(brass, h + .501, .056, .647, .663, 8);
  // Bronze ribs tie the pierced collar to the capital. Separate the lights
  // into small panes, with a pair of diagonal braces below each flat.
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    put(bronze, new THREE.BoxGeometry(.029, .226, .034).rotateX(.144)
      .translate(0, h + .155, .476).rotateY(a + Math.PI / 8));
    for (const s of [-1, 1]) {
      put(bronze, new THREE.BoxGeometry(.013, .221, .018).rotateZ(s * .34)
        .rotateX(.139).translate(s * .064, h + .157, .445).rotateY(a));
      put(brass, new THREE.BoxGeometry(.011, .107, .025).rotateX(.235)
        .translate(s * .147, h + .45, .585).rotateY(a));
    }
  }
  const placements = [];
  for (let i = 0; i < 8; i++) {
    const a = Math.PI * (i + .5) / 4;
    const x = room.oct.x + room.oct.r * Math.cos(a), z = room.oct.z + room.oct.r * Math.sin(a);
    floor.block(x, z, .445, room.h);
    floor.contact(x, z, 1.066, 1.066, true);
    placements.push(new THREE.Matrix4().makeRotationY(i * Math.PI / 4).setPosition(x, origin, z));
  }
  const shafts = placements.map((matrix, i) =>
    pillarSection(.408, .546, room.h - .90, i).applyMatrix4(matrix));
  group.add(new THREE.Mesh(mergeGeometries(shafts), stone));
  for (const [mat, pieces] of parts) {
    const mesh = new THREE.InstancedMesh(pieces.length === 1 ? pieces[0] : mergeGeometries(pieces), mat, placements.length);
    placements.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
    mesh.computeBoundingSphere();
    mesh.receiveShadow = true;
    group.add(mesh);
  }
}
