// The solar shadow map covers a whole street. Resolve the last few centimetres
// under each moving shoe with a soft contact and a wider, fainter body shadow.
// One draw for the entire group. No render targets and no per-frame allocations.
import * as THREE from 'three';
import { L } from './layout.js';

const { x0, x1, halfW, steps } = L.stair;
const run = (x1 - x0) / steps, rise = L.deckY / steps;
const tread = x => Math.max(1, Math.min(steps, Math.ceil((x - x0) / run)));

// Mid-distance and far figures keep a single instanced contact. Fit its width
// to the tread so that its leading edge can't float one riser above the next.
export function crowdContactMatrix(matrix, x, y, z) {
  if (x > x0 && x < x1 && Math.abs(z) < halfW) {
    const i = tread(x);
    return matrix.makeScale((run - 0.018) / 0.9, 1, 1).setPosition(x0 + (i - 0.5) * run + 0.009, rise * i + 0.012, z);
  }
  return matrix.makeTranslation(x, y + 0.02, z);
}


let material;
function contactMaterial() {
  if (material) return material;
  const n = 64, pixels = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const r2 = ((i + 0.5) / n * 2 - 1) ** 2 + ((j + 0.5) / n * 2 - 1) ** 2;
    pixels[(j * n + i) * 4 + 3] = Math.round(255 * Math.max(0, 1 - r2) ** 2);
  }
  const map = new THREE.DataTexture(pixels, n, n);
  map.magFilter = THREE.LinearFilter; map.minFilter = THREE.LinearFilter; map.needsUpdate = true;
  return material = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
}

export function footContacts(group, capacity) {
  const geo = new THREE.BufferGeometry(), count = capacity * 12, idx = [];
  const pos = new THREE.BufferAttribute(new Float32Array(count * 12), 3).setUsage(THREE.DynamicDrawUsage);
  const rgb = new THREE.BufferAttribute(new Uint8Array(count * 16), 4, true).setUsage(THREE.DynamicDrawUsage);
  const uv = new THREE.BufferAttribute(new Float32Array(count * 8), 2).setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < count; i++) {
    const k = i * 4;
    idx.push(k, k + 1, k + 2, k + 2, k + 3, k);
  }
  geo.setIndex(idx); geo.setAttribute('position', pos); geo.setAttribute('color', rgb); geo.setAttribute('uv', uv);
  geo.setDrawRange(0, 0);
  const mesh = new THREE.Mesh(geo, contactMaterial());
  mesh.name = 'shoe-contacts'; mesh.frustumCulled = false; mesh.renderOrder = 1; group.add(mesh);
  let n = 0;
  function ellipse(x, y, z, w, d, sx, sz, opacity) {
    // Project into the ellipse's own UVs. On the stairs each strip of the
    // same shadow lands on its actual visible tread, not the collision ramp.
    const rx = Math.hypot(w * sz, d * sx), rz = Math.hypot(w * sx, d * sz);
    const stairs = x + rx > x0 && x - rx < x1 && Math.abs(z) < halfW;
    const first = stairs ? tread(x - rx) : 0, last = stairs ? tread(x + rx) : 0;
    for (let i = first; i <= last; i++) {
      if (n >= count) return;
      const lo = i > 1 ? Math.max(-rx, x0 + (i - 1) * run + 0.014 - x) : -rx;
      const hi = i && i < steps ? Math.min(rx, x0 + i * run - x) : rx;
      if (hi - lo < 0.0001) continue;
      const h = i ? i * rise + 0.008 : y, start = n++ * 4;
      for (let j = 0; j < 4; j++) {
        const dx = j < 2 ? lo : hi, dz = j === 1 || j === 2 ? rz : -rz;
        pos.setXYZ(start + j, x + dx, h, z + dz);
        uv.setXY(start + j, 0.5 + (dx * sz - dz * sx) / (2 * w), 0.5 + (dx * sx + dz * sz) / (2 * d));
        rgb.setW(start + j, opacity);
      }
    }
  }
  const feet = new WeakMap(), ankle = new THREE.Vector3(), toe = new THREE.Vector3();
  return {
    begin() { n = 0; geo.setDrawRange(0, 0); },
    add(person) {
      const { root, size } = person;
      if (!root.visible) return;
      let pair = feet.get(root);
      if (!pair) {
        pair = ['L', 'R'].map(s => [root.getObjectByName('Bip01_' + s + '_Foot'), root.getObjectByName('Bip01_' + s + '_Toe0')]);
        feet.set(root, pair);
      }
      const ground = root.position.y, y = ground + 0.014;
      ellipse(root.position.x, y, root.position.z, 0.70 * size, 0.55 * size, 0, 1, 0.50);
      for (const [a, t] of pair) {
        if (!a || !t) continue;
        ankle.setFromMatrixPosition(a.matrixWorld); toe.setFromMatrixPosition(t.matrixWorld);
        const x = (ankle.x + toe.x) * .5;
        const under = x > x0 && x < x1 && Math.abs(toe.z) < halfW ? tread(x) * rise : ground;
        const lift = THREE.MathUtils.smoothstep(Math.min(toe.y, ankle.y - 0.092 * size) - under, 0.005, 0.18);
        if (lift > 0.99) continue;
        const dx = toe.x - ankle.x, dz = toe.z - ankle.z, len = Math.max(0.001, Math.hypot(dx, dz));
        ellipse(ankle.x + 0.52 * dx, y, ankle.z + 0.52 * dz, (0.124 + 0.095 * lift) * size, (0.245 + 0.06 * lift) * size, dx / len, dz / len, 0.82 * (1 - lift));
      }
      geo.setDrawRange(0, n * 6); pos.needsUpdate = rgb.needsUpdate = uv.needsUpdate = true;
    },
  };
}
