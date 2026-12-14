// Trees, grown procedurally (no image assets), three species:
//   plane   London plane (法国梧桐), Hankou Road's street trees: clear trunk pruned into the
//           three-forked vase Shanghai's plane trees are known for, mottled peeling bark (cream,
//           olive, grey-brown), big palmate leaves gone yellow and ochre in November, some fallen.
//   camphor camphor laurel (香樟), the promenade's planter trees: short trunk, rounded evergreen
//           crown, dark furrowed bark, small glossy elliptic leaves.
//   ginkgo  maidenhair tree (银杏), planted with the planes along the Bund's river side of Zhongshan
//           Road: a straight leader with limbs angled up, grey ridged bark, fan-shaped leaves that turn
//           butter-gold all at once in late November.
// Wood: curved tapered tubes (trunk -> limbs -> branches -> twigs) with tiled bark colour + normal
// maps. Foliage: one instanced mesh of alpha-tested leaf cards per species, each card a sprig of
// leaves drawn on a canvas atlas, lit with crown-rounded normals so the canopy shades as a volume.
// Wind: wind.js's hierarchical sway runs in the vertex shader of both (and of their shadow depth
// material, so shadows move with the leaves).
import * as THREE from 'three';
import { makeCanvas, tex, rng, tileNoise, normalFromHeight } from './canvas.js';
import { WIND_GLSL } from './wind.js';

export const windUniforms = {
  uWindTime: { value: 0 }, uWind: { value: 0.35 }, uWindRain: { value: 0 }, uWindDir: { value: new THREE.Vector2(-0.848, 0.53) },
  uLeafScale: { value: 1 },
};

const SPECIES = {
  plane: {
    trunkH: 0.36, trunkR: 0.2, limbs: [3, 3], limbAngle: [0.45, 0.66], limbLen: 0.56, kids: [7, 8], kidAngle: [0.55, 0.95],
    kidLen: 0.5, twigs: [7, 8], twigLen: 0.55, cards: [11, 13], card: 0.72, crown: 0.62, cells: [0, 1], cellsAlt: [2, 3],
    up: 0.28, sag: 0.1,
  },
  camphor: {
    trunkH: 0.28, trunkR: 0.1, limbs: [4, 5], limbAngle: [0.6, 0.9], limbLen: 0.52, kids: [4, 5], kidAngle: [0.6, 1.0],
    kidLen: 0.5, twigs: [7, 9], twigLen: 0.45, cards: [10, 12], card: 0.55, crown: 0.62, cells: [4, 5], cellsAlt: [4, 5],
    up: 0.18, sag: 0.04,
  },
  ginkgo: {
    trunkH: 0.46, trunkR: 0.13, limbs: [5, 6], limbAngle: [0.32, 0.55], limbLen: 0.46, kids: [5, 6], kidAngle: [0.45, 0.8],
    kidLen: 0.4, twigs: [6, 7], twigLen: 0.42, cards: [9, 11], card: 0.5, crown: 0.66, cells: [6, 7], cellsAlt: [6, 7],
    up: 0.34, sag: 0.03,
  },
};

// ---- textures --------------------------------------------------------------------------------
function barkTextures(kind) {
  const W = 256, H = 512, r = rng(kind === 'plane' ? 71 : kind === 'ginkgo' ? 73 : 72);
  const [c, ctx] = makeCanvas(W, H), [hc, hctx] = makeCanvas(W, H);
  const n = tileNoise(256, 8, kind === 'plane' ? 3 : kind === 'ginkgo' ? 6 : 4, 5);
  const col = ctx.createImageData(W, H), hgt = hctx.createImageData(W, H);
  if (kind === 'plane') {
    // Shed scales follow the grain. Two broken, overlapping layers expose small
    // islands of fresh wood instead of outlining every scale in black.
    const grain = tileNoise(W, 23, 59), peel = tileNoise(W, 5, 87, 6);
    const fresh = [172, 158, 127], olive = [141, 133, 108], old = [119, 109, 90], outer = [94, 85, 74];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4, g = n[(y % W) * W + x];
      const u = (x + Math.floor(32 * g + 8 * Math.sin(y * Math.PI / 64))) % W;
      const fibre = grain[(y >> 1) * W + (u * 3 % W)];
      const pore = (r() - 0.5) * 0.1;
      const m = peel[(y % W) * W + u] * 0.62 + g * 0.38 + pore * 0.3;
      const pal = m < 0.36 ? fresh : m < 0.46 ? olive : m < 0.565 ? old : outer;
      const lip = Math.max(0, 1 - Math.min(Math.abs(m - 0.36), Math.abs(m - 0.46), Math.abs(m - 0.565)) * 90);
      const fissure = Math.max(0, 0.36 - fibre);
      const k = 0.84 + 0.34 * fibre + pore - 0.10 * lip - 1.2 * fissure;
      col.data[i] = pal[0] * k; col.data[i + 1] = pal[1] * k; col.data[i + 2] = pal[2] * k; col.data[i + 3] = 255;
      const hv = (pal === fresh ? 0.25 : pal === olive ? 0.34 : 0.42) + 0.26 * fibre + pore * 0.42 - 0.09 * lip - fissure;
      hgt.data[i] = hgt.data[i + 1] = hgt.data[i + 2] = hv * 255; hgt.data[i + 3] = 255;
    }
  } else {
    // camphor: dark grey-brown, deep vertical furrows broken into short plates
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const g = n[(y % 256) * 256 + (x % 256)], g2 = n[((y * 3) % 256) * 256 + ((x * 2 + 50) % 256)];
      const u = x / W * 9 + (g - 0.5) * 2.2;
      const ridge = Math.pow(Math.abs(Math.sin(u * Math.PI)), 0.6);
      const plate = 0.75 + 0.25 * Math.sin((y / H) * 40 + Math.floor(u) * 2.3 + g2 * 3);
      const hv = ridge * plate * (0.7 + 0.3 * g2), i = (y * W + x) * 4, k = 0.35 + 0.65 * hv;
      // (ginkgo: the same furrowed habit, finer and paler, a cool grey)
      if (kind === 'ginkgo') { col.data[i] = 118 * k + 18; col.data[i + 1] = 112 * k + 18; col.data[i + 2] = 102 * k + 16; }
      else { col.data[i] = 92 * k; col.data[i + 1] = 80 * k; col.data[i + 2] = 68 * k; }
      col.data[i + 3] = 255;
      hgt.data[i] = hgt.data[i + 1] = hgt.data[i + 2] = hv * 255; hgt.data[i + 3] = 255;
    }
  }
  ctx.putImageData(col, 0, 0); hctx.putImageData(hgt, 0, 0);
  const map = tex(c), normalMap = tex(normalFromHeight(hc, kind === 'plane' ? 3 : 5), { srgb: false });
  return { map, normalMap };
}

// one sprig per atlas cell (4 x 2 cells): 0,1 plane sprigs (mixed autumn colours), 2,3 plane
// sprigs gone browner, 4,5 camphor sprigs, 6,7 ginkgo sprigs (late-November gold, a few still lime)
const ATLAS = { cols: 4, rows: 2, cell: 256, alphaTest: 0.34 };
function leafAtlas() {
  const { cols, rows, cell } = ATLAS, [c, ctx] = makeCanvas(cols * cell, rows * cell), r = rng(9);
  // Five unequal pointed lobes and a petiole, shaded across the midrib.
  const outline = [[0, 0], [-0.39, 0.09], [-0.9, -0.08], [-0.55, -0.24], [-1, -0.73],
    [-0.68, -0.68], [-0.59, -0.88], [-0.3, -0.68], [-0.24, -1.15], [-0.15, -1.11],
    [0, -1.6], [0.22, -1], [0.29, -1.13], [0.32, -0.67], [0.6, -0.9], [0.66, -0.74],
    [0.99, -0.83], [0.56, -0.25], [0.87, -0.04], [0.31, 0.06]];
  const plane = (x, y, s, ang, colr) => {
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.scale(s * (0.68 + r() * 0.35), s);
    ctx.strokeStyle = '#684627'; ctx.lineWidth = 0.055; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -0.39); ctx.stroke();
    ctx.translate(0, -0.39); ctx.beginPath();
    for (const [a, b] of outline) ctx.lineTo(a * (0.95 + r() * 0.1), b + (r() - 0.5) * 0.12);
    ctx.closePath();
    const g = ctx.createLinearGradient(-0.9, 0, 0.9, -0.28);
    g.addColorStop(0, colr[1]); g.addColorStop(0.5, colr[0]); g.addColorStop(0.55, colr[1]); g.addColorStop(1, colr[0]);
    ctx.fillStyle = g; ctx.fill(); ctx.clip();
    ctx.strokeStyle = 'rgba(255,222,145,0.42)'; ctx.lineWidth = 0.032;
    for (const i of [2, 4, 10, 16, 18]) { ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(...outline[i]); ctx.stroke(); }
    ctx.restore();
  };
  const camphor = (x, y, s, ang, colr) => {
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    ctx.beginPath(); ctx.moveTo(0, 0);
    ctx.bezierCurveTo(s * 0.32, -s * 0.25, s * 0.28, -s * 0.8, 0, -s);
    ctx.bezierCurveTo(-s * 0.28, -s * 0.8, -s * 0.32, -s * 0.25, 0, 0);
    const g = ctx.createLinearGradient(-s * 0.3, 0, s * 0.3, 0);
    g.addColorStop(0, colr[0]); g.addColorStop(0.5, colr[1]); g.addColorStop(1, colr[0]); ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = 'rgba(200,220,150,0.45)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -s * 0.95); ctx.stroke();
    ctx.restore();
  };
  // ginkgo: a fan on a long stalk, the outer edge scalloped and notched in the middle, fine radiating veins
  const ginkgo = (x, y, s, ang, colr) => {
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    ctx.strokeStyle = '#7a6a2a'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -s * 0.45); ctx.stroke();   // stalk
    ctx.translate(0, -s * 0.45);
    ctx.beginPath(); ctx.moveTo(0, 0);
    const a0 = -Math.PI / 2 - 1.05, a1 = -Math.PI / 2 + 1.05;
    for (let i = 0; i <= 40; i++) {
      const a = a0 + (a1 - a0) * (i / 40), mid = Math.abs(i - 20) < 1.5 ? 0.82 : 1;              // the notch
      const rr = s * 0.62 * mid * (1 + 0.03 * Math.sin(i * 1.9));
      ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath();
    const g = ctx.createRadialGradient(0, 0, s * 0.05, 0, 0, s * 0.62);
    g.addColorStop(0, colr[1]); g.addColorStop(1, colr[0]); ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = 'rgba(120,90,20,0.25)'; ctx.lineWidth = 0.8;
    for (let k = -5; k <= 5; k++) { const a = -Math.PI / 2 + k * 0.19; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * s * 0.58, Math.sin(a) * s * 0.58); ctx.stroke(); }
    ctx.restore();
  };
  const gold = [['#f2c230', '#d9a81e'], ['#f5cf3e', '#e0b42a'], ['#eebc22', '#c9971a'], ['#f0c838', '#c8a420'], ['#d8c444', '#a8a02a']];
  const autumn = [['#c7a64d', '#8c8539'], ['#deb257', '#ad792f'], ['#aaa044', '#798037'], ['#ca8f43', '#985f26'], ['#909141', '#606e36']];
  const brown = [['#b47839', '#7e4c28'], ['#c7974b', '#946332'], ['#a47b39', '#674a29'], ['#d8a956', '#a5732a']];
  for (let k = 0; k < cols * rows; k++) {
    const ox = (k % cols) * cell + cell / 2, oy = Math.floor(k / cols) * cell + cell - 6;
    ctx.save(); ctx.beginPath(); ctx.rect((k % cols) * cell, Math.floor(k / cols) * cell, cell, cell); ctx.clip();
    if (k < 4) {
      const pal = k < 2 ? autumn : brown;
      // A spray of individual, roughly hand-sized leaves at street scale.
      const bend = k % 2 ? 12 : -12;
      ctx.strokeStyle = '#56391f'; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.moveTo(ox, oy); ctx.quadraticCurveTo(ox - bend, oy - 90, ox + bend, oy - 181); ctx.stroke();
      for (let j = 0; j < 7; j++) {
        const side = j % 2 ? -1 : 1, t = 0.11 + 0.136 * j;
        const x = ox + bend * t * (3 * t - 2), y = oy - 181 * t;
        const dx = side * (54 + r() * 15 - 20 * t), dy = 12 + 14 * t;
        ctx.lineWidth = 1.8; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + dx, y - dy); ctx.stroke();
        for (let i = 0; i < 3; i++) {
          const u = 0.31 + i * 0.34;
          plane(x + u * dx, y - u * dy, 19 + r() * 10, side * ([1.83, 0.2, 1.02][i] + r() * 0.45), pal[Math.floor(r() * pal.length)]);
        }
      }
      plane(ox + bend, oy - 181, 30, r() * 0.65 - 0.3, pal[0]);
    } else if (k >= 6) {
      // The fans grow on spurs along a twig. Break up their outlines
      // so neighbouring fans don't merge into solid discs at a distance.
      const bend = k === 6 ? -11 : 11;
      ctx.strokeStyle = '#685136'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ox + bend, oy - 200); ctx.stroke();
      for (let i = 0; i < 10; i++) {
        const t = 0.11 + i * 0.095, side = i % 2 ? 1 : -1;
        const x = ox + bend * t, y = oy - 200 * t, dx = side * (40 + r() * 27 - 16 * t);
        ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + dx, y - 12); ctx.stroke();
        for (let f = 0; f < 4; f++) {
          const u = 0.18 + f * 0.27, a = 0.2 + (f % 2) * 1.45 + r() * 0.74;
          const color = k === 7 && r() < 0.28 ? ['#c9c84a', '#9fae38'] : gold[Math.floor(r() * gold.length)];
          ginkgo(x + dx * u, y - 12 * u, 26 + r() * 13, side * a, color);
        }
      }
      for (let f = 0; f < 3; f++) ginkgo(ox + bend, oy - 200, 34, (f - 1) * 0.7, gold[f]);
    } else {
      ctx.strokeStyle = '#4a3b26'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ox + 4, oy - 192); ctx.stroke();
      for (let i = 0; i < 10; i++) {
        const t = 0.11 + i * 0.092, x = ox + 4 * t, y = oy - 192 * t, side = i % 2 ? 1 : -1;
        const dx = side * (38 + r() * 20 - 18 * t);
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + dx, y - 12); ctx.stroke();
        for (let f = 0; f < 3; f++) {
          const u = 0.2 + f * 0.4;
          const color = r() < 0.05 ? ['#796236', '#a67a48'] : r() < 0.5 ? ['#364e29', '#577539'] : ['#425f32', '#729047'];
          camphor(x + u * dx, y - u * 12, 32 + r() * 14, side * ([1.62, 0.18, 0.94][f] + r() * 0.50), color);
        }
      }
      camphor(ox + 4, oy - 192, 50, 0, ['#35512a', '#58783a']);
    }
    ctx.restore();
  }
  const t = tex(c, { repeat: false }); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

// ---- wood geometry ---------------------------------------------------------------------------
// Move a few sides from the finer branches to the trunk and collars. The
// last column of each trunk ring is its baked shade at ground level and in the fork.
const RINGS = [
  // height, radius, light
  [0, 1.41, 0.34], [0.045, 1.23, 0.57], [0.115, 1.14, 0.75],
  [0.27, 1.06, 0.89], [0.50, 0.99, 0.94], [0.72, 0.91, 0.83],
  [0.87, 1.01, 0.68], [0.96, 0.89, 0.56], [1, 0.005, 0.40],
];
const TRUNK = { radial: 12, vScale: 1.55, shade: (t, i) => RINGS[i][2] };
const LIMB = { radial: 7, vScale: 1.35, shade: (t) => t === 0 ? 0.55 : 0.90 - 0.21 * t };
const BRANCH = { radial: 4, vScale: 1, shade: (t) => 0.62 - 0.26 * t };
const TWIG = { radial: 3, vScale: 1, shade: () => 0.28 };

// A curved, tapered tube along `pts` (array of [x,y,z]); radii per point; per-vertex wind data.
function tube(out, pts, radii, section, windAt, base) {
  const n = pts.length, start = out.pos.length / 3;
  let ref = [0, 0, 1];
  const { radial, vScale } = section;
  const mature = section === TRUNK || section === LIMB;
  const phase = pts[0][0] + 3.79 * pts[0][2] + 1.1 * pts[0][1];
  const wraps = Math.max(1, Math.round(2 * Math.PI * radii[1] / 0.81));
  let vAcc = 0;
  for (let i = 0; i < n; i++) {
    const p = pts[i], q = pts[Math.min(n - 1, i + 1)], o = pts[Math.max(0, i - 1)];
    let tx = q[0] - o[0], ty = q[1] - o[1], tz = q[2] - o[2]; const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
    // frame: b = t x ref, nrm = b x t (ref carried along, so the tube doesn't twist)
    let bx = ty * ref[2] - tz * ref[1], by = tz * ref[0] - tx * ref[2], bz = tx * ref[1] - ty * ref[0];
    let bl = Math.hypot(bx, by, bz); if (bl < 1e-4) { ref = [1, 0, 0]; bx = ty * ref[2] - tz * ref[1]; by = tz * ref[0] - tx * ref[2]; bz = tx * ref[1] - ty * ref[0]; bl = Math.hypot(bx, by, bz); }
    bx /= bl; by /= bl; bz /= bl;
    const nx = by * tz - bz * ty, ny = bz * tx - bx * tz, nz = bx * ty - by * tx; ref = [nx, ny, nz];
    if (i > 0) vAcc += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1], p[2] - pts[i - 1][2]);
    const t = i / (n - 1), w = windAt(t, i);
    const slope = (radii[Math.max(0, i - 1)] - radii[Math.min(n - 1, i + 1)]) / tl;
    // The foot flares in ridges. Let these ridges and the taper bend the normals too.
    const ridge = section === TRUNK ? 0.022 + 0.10 * Math.max(0, 1 - 1.35 * vAcc) : section === LIMB ? 0.032 : 0;
    const shade = section.shade(t, i);
    for (let k = 0; k <= radial; k++) {
      const a = (k / radial) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const flute = 4 * a + phase + t * 1.4;
      const swell = ridge ? ridge * Math.sin(flute) : 0, twist = ridge ? ridge * 4 * Math.cos(flute) : 0;
      const r = radii[i] * (1 + swell);
      const dx = nx * ca + bx * sa, dy = ny * ca + by * sa, dz = nz * ca + bz * sa;
      out.pos.push(p[0] + dx * r, p[1] + dy * r, p[2] + dz * r);
      out.nrm.push(dx + slope * tx + twist * (nx * sa - bx * ca),
        dy + slope * ty + twist * (ny * sa - by * ca), dz + slope * tz + twist * (nz * sa - bz * ca));
      out.uv.push((k / radial) * wraps + phase % 1, vAcc / vScale + phase % 1);
      const light = shade * (1 + swell * 1.7 + 0.11 * dy);
      const value = Math.min(255, Math.round(light * 255));
      out.tint.push(value, value * (mature ? 0.96 : 0.84), value * (mature ? 0.92 : 0.74));
      out.base.push(...base); out.br.push(...w);
    }
  }
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < radial; k++) {
    const a = start + i * (radial + 1) + k, b = a + radial + 1;
    // Counter-clockwise looking onto the outer bark.
    out.idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
}

function grow(spec, twigsOut, out, leaves) {
  const S = SPECIES[spec.species], r = rng(spec.seed * 7919 + 13), h = spec.h;
  const R = (a, b) => a + (b - a) * r(), RI = (a, b) => Math.round(R(a, b));
  const base = [spec.x, spec.y, spec.z, h];
  // polyline growing from p along dir, bending toward `up` and sagging with weight
  const path = (p, dir, len, segs, up, sag, wobble) => {
    const pts = [p.slice()]; let d = dir.slice(), q = p.slice();
    for (let i = 1; i <= segs; i++) {
      d = [d[0] + (r() - 0.5) * wobble, d[1] + (r() - 0.5) * wobble + up - sag * (i / segs), d[2] + (r() - 0.5) * wobble];
      const l = Math.hypot(...d); d = d.map((v) => v / l);
      q = [q[0] + d[0] * len / segs, q[1] + d[1] * len / segs, q[2] + d[2] * len / segs]; pts.push(q);
    }
    return pts;
  };
  const along = (pts, t) => { const f = t * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(f)), k = f - i; return pts[i].map((v, j) => v + (pts[i + 1][j] - v) * k); };
  const dirAt = (pts, t) => { const a = along(pts, Math.max(0, t - 0.05)), b = along(pts, Math.min(1, t + 0.05)); const d = b.map((v, j) => v - a[j]); const l = Math.hypot(...d) || 1; return d.map((v) => v / l); };
  const spread = (d, ang, around) => {
    // tilt direction d away from its axis by ang, rotated `around` radians about it
    const ref = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let ax = [d[1] * ref[2] - d[2] * ref[1], d[2] * ref[0] - d[0] * ref[2], d[0] * ref[1] - d[1] * ref[0]];
    const al = Math.hypot(...ax); ax = ax.map((v) => v / al);
    const bx = [d[1] * ax[2] - d[2] * ax[1], d[2] * ax[0] - d[0] * ax[2], d[0] * ax[1] - d[1] * ax[0]];
    const c = Math.cos(around), s = Math.sin(around);
    const side = ax.map((v, j) => v * c + bx[j] * s);
    const out2 = d.map((v, j) => v * Math.cos(ang) + side[j] * Math.sin(ang)); const l = Math.hypot(...out2); return out2.map((v) => v / l);
  };
  // a street tree next to a wall grows its crown out over the street (spec.away: unit xz)
  const awayFrom = (d) => {
    if (!spec.away) return d;
    const k = d[0] * spec.away[0] + d[2] * spec.away[1];
    if (k >= 0.1) return d;
    const f = 0.1 - k, o = [d[0] + spec.away[0] * f * 1.6, d[1], d[2] + spec.away[1] * f * 1.6], l = Math.hypot(...o);
    return o.map((v) => v / l);
  };
  // trunk: a slight lean
  const lean = [R(-0.06, 0.06), 1, R(-0.06, 0.06)];
  // Different pruning heights and prevailing growth directions for exposed
  // planter trees. Keep the trunk foot fixed and extend the whole bough.
  const habit = spec.riverside ? { spread: R(.72, 1.29), bearing: R(-1.48, 1.48), tone: R(.92, 1.24) } : null;
  if (habit) lean[2] += .135 * Math.sin(habit.bearing);
  const trunkPts = path([spec.x, spec.y, spec.z], lean.map((v) => v / Math.hypot(...lean)), h * S.trunkH * (habit ? 1.05 + .18 * Math.sin(spec.z * .43) : 1) + .25, 6, 0, 0, 0.06);
  const tr = S.trunkR * (h / 7.5) ** 0.8;
  const top = trunkPts[trunkPts.length - 1];
  const bole = RINGS.map(([t]) => along(trunkPts, t));
  bole[0][1] -= 0.04;   // seat the whole flared foot under the pavement even on a leaning trunk
  tube(out, bole, RINGS.map(([, scale]) => scale * tr), TRUNK, () => [0, 0, 0, 0], base);
  const nL = RI(...S.limbs), rot0 = r() * 6.283;
  for (let li = 0; li < nL; li++) {
    const p1 = r(), ang = R(...S.limbAngle), around = rot0 + (li / nL) * 6.283 + R(-0.3, 0.3);
    const ld = awayFrom(spread([0, 1, 0], ang * (habit?.spread ?? 1), around));
    const reach = habit ? 1 + .26 * (ld[0] * Math.cos(habit.bearing) + ld[2] * Math.sin(habit.bearing)) : 1;
    const lenL = h * S.limbLen * R(0.85, 1.1) * reach;
    // limbs grow out of the trunk, not off its rim: they start inside the top of the trunk and flare
    // to the trunk's width at the fork (the knuckle a pollarded plane tree makes), so the crotch reads
    // as one piece of wood rather than a stick pushed into a pipe
    const limb = path(top.map((v, j) => v - (j === 1 ? 0.42 : 0)), ld, lenL, 6, S.up * 0.15, S.sag, 0.18);
    // A pollarded plane bends just above last year's cut, then reaches for the sky.
    if (spec.species === 'plane') {
      for (let j = 1; j < limb.length - 1; j++) {
        const bend = tr * Math.sin(j * 1.1 + p1 * 5) * Math.sin(j * Math.PI / 6);
        limb[j][0] += bend * Math.sin(around);
        limb[j][2] += bend * Math.cos(around);
      }
    }
    const rL = tr * 0.66, w1At = (t) => t * lenL / 3, trTop = tr * 0.8;
    const limbR = limb.map((_, i) => rL * (1 - 0.65 * (i / (limb.length - 1))));
    limbR[0] = trTop * 0.84; limbR[1] = Math.max(limbR[1], trTop * 0.91);
    // Swollen collar at the fork, followed by the first bend.
    const collarAt = 0.07, collar = along(limb, collarAt);
    const shaft = [limb[0], collar, ...limb.slice(1)];
    const widths = [limbR[0], trTop, ...limbR.slice(1)];
    tube(out, shaft, widths, LIMB, (_, i) => {
      const t = i === 1 ? collarAt : Math.max(0, i - 1) / (limb.length - 1);
      return [p1, 0, w1At(t), 0];
    }, base);
    // (spec.lite: a long row's trees, seen mostly from the road: fewer, longer branches and bigger sprigs)
    const nK = spec.lite ? Math.max(3, Math.round(RI(...S.kids) * 0.6)) : RI(...S.kids);
    for (let ki = 0; ki < nK; ki++) {
      const tk = 0.35 + 0.65 * (ki + r() * 0.6) / nK, at = along(limb, Math.min(1, tk)), p2 = r();
      const kd = awayFrom(spread(dirAt(limb, tk), R(...S.kidAngle), r() * 6.283)), lenK = h * S.kidLen * R(0.6, 1) * (1.15 - tk * 0.4);
      const kid = path(at, kd, lenK, 4, S.up * 0.3, S.sag * 1.5, 0.3);
      // Shade each bough as its own clump within the crown.
      const clump = along(kid, 0.65);
      const w1 = w1At(tk), rK = rL * (0.55 - tk * 0.2);
      tube(out, kid, kid.map((_, i) => Math.max(0.012, rK * (1 - 0.7 * (i / (kid.length - 1))))), BRANCH, (t) => [p1, p2, w1, t * 0.8], base);
      const nT = spec.lite ? Math.max(3, Math.round(RI(...S.twigs) * 0.6)) : RI(...S.twigs);
      for (let ti = 0; ti < nT; ti++) {
        const tt = 0.3 + 0.7 * (ti + r() * 0.7) / nT, at2 = along(kid, Math.min(1, tt));
        const td = spread(dirAt(kid, tt), R(0.5, 1.1), r() * 6.283), lenT = h * 0.13 * S.twigLen * R(0.7, 1.2) * 2;
        const twig = path(at2, td, lenT, 2, S.up * 0.4, S.sag * 2, 0.4);
        const w2 = tt * 0.8;
        tube(twigsOut, twig, [0.016, 0.011, 0.006], TWIG, (t) => [p1, p2, w1, w2 + t * 0.4], base);
        // leaf sprigs along the outer part of the twig and at its tip
        if (spec.bare && r() < spec.bare) continue;
        const azimuth = Math.atan2(td[0], td[2]);
        const nC = spec.lite ? Math.round(RI(...S.cards) * 0.8) : RI(...S.cards);
        for (let ci = 0; ci < nC; ci++) {
          // Start each spray on its twig and fan them around it. No detached leaves.
          const tc = 0.10 + 0.90 * (ci + r()) / nC, cp = along(twig, tc);
          const roll = R(-1.12, 1.12), tone = R(0.86, 1.15), lift = R(-0.3, 0.3);
          const exposure = THREE.MathUtils.clamp((cp[1] - spec.y) / h - S.crown + 0.25 * tc, 0, 0.68);
          leaves.push({ p: cp, base, br: [p1, p2, w1, w2 + tc * 0.4], clump, phase: r(),
            size: S.card * R(0.82, 1.22) * (spec.lite ? 1.45 : 1),
            cell: (spec.species === 'plane' && r() < 0.30 ? S.cellsAlt : S.cells)[r() < 0.5 ? 0 : 1],
            roll, tone: tone * (habit?.tone ?? 1) * (0.64 + exposure * 0.75), yaw: azimuth + 2.4 * ci + R(-0.55, 0.55),
            tilt: R(0.18, 1.66) - 0.33 * td[1] + lift });
        }
      }
    }
  }
}

// ---- shader hooks ----------------------------------------------------------------------------
function patchWood(shader) {
  Object.assign(shader.uniforms, windUniforms);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\nattribute vec4 aBase;\nattribute vec4 aBranch;\n${WIND_GLSL}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\ntransformed += windOffset(transformed, aBase, aBranch, vec2(0.0));`);
}
function patchLeaves(shader, depth = false) {
  Object.assign(shader.uniforms, windUniforms);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\nattribute vec4 aBase;\nattribute vec4 aBranch;\nattribute vec4 aLeaf;\nattribute vec3 aClump;\nuniform float uLeafScale;\n${WIND_GLSL}`)
    .replace('#include <uv_vertex>', `#include <uv_vertex>
      #ifdef USE_MAP
        // atlas cell aLeaf.z (row 0 at the top of the canvas; the texture is flipped on upload)
        vMapUv = vec2((mod(aLeaf.z, ${ATLAS.cols}.0) + uv.x) / ${ATLAS.cols}.0, (${ATLAS.rows - 1}.0 - floor(aLeaf.z / ${ATLAS.cols}.0) + uv.y) / ${ATLAS.rows}.0);
      #endif`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      transformed *= uLeafScale;
      {
        mat3 im = mat3(instanceMatrix);
        vec3 anchor = instanceMatrix[3].xyz;
        vec3 wpos = anchor + im * transformed;
        vec3 off = windOffset(wpos, aBase, aBranch, vec2(position.y * aLeaf.w, aLeaf.x));
        transformed += transpose(im) * off / dot(im[0], im[0]);
      }`);
  if (!depth) {
    // The outward normal belongs to the whole bough, including when seen
    // through the back of a spray. The tips catch more skylight than the stems.
    shader.vertexShader = 'varying float vExposure;\n' + shader.vertexShader.replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
      {
        mat3 im = mat3(instanceMatrix);
        vec3 p = instanceMatrix[3].xyz + im * position;
        vec3 radial = normalize(p - aClump);
        vec3 crown = normalize(p - aBase.xyz - vec3(0.0, 0.67 * aBase.w, 0.0));
        vec3 n = radial + 0.48 * crown + vec3(0.0, 0.32, 0.0);
        objectNormal = normalize(transpose(im) * n + 0.18 * aLeaf.w * objectNormal);
        vExposure = aLeaf.y * (0.75 + 0.43 * uv.y + 0.16 * radial.y);
      }`);
    shader.fragmentShader = 'varying float vExposure;\n' + shader.fragmentShader
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        // Undo the double-sided flip for normals pointing out of a bough.
        normal *= faceDirection;`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        #if NUM_DIR_LIGHTS > 0
          // Thin leaves transmit a little of the current sun colour into the shade.
          vec3 sun = directionalLights[0].direction;
          float scatter = saturate(-dot(sun, normal)) * (0.035 + 0.13 * saturate(-dot(sun, geometryViewDir)));
          reflectedLight.indirectDiffuse += directionalLights[0].color * diffuseColor.rgb * scatter * vec3(1.0, 0.85, 0.58);
        #endif
        reflectedLight.indirectDiffuse *= vExposure;
        reflectedLight.directDiffuse *= vExposure;
        reflectedLight.directSpecular *= 0.45 * vExposure;
        reflectedLight.indirectSpecular *= 0.52 * vExposure;`);
  }
}

// Tree vertices and bounds are in world coordinates. Use the near edge of
// the cluster and a dead band so walking along a boundary won't flicker.
export function updateTreeDetail(mesh, level, eye) {
  const lod = mesh.userData.lod;
  const sphere = mesh.isInstancedMesh ? mesh.boundingSphere : mesh.geometry.boundingSphere;
  const distance = eye ? sphere.distanceToPoint(eye) : 0;
  const far = distance > (lod.far ? 115 : 135);
  if (lod.far === far && lod.level === level) return;
  lod.far = far;
  lod.level = level;
  if (!mesh.isInstancedMesh) {
    mesh.geometry.setDrawRange(0, far || level > 3 ? lod.trunkTris : lod.allTris);
    return;
  }
  const fraction = level <= 1 ? 1 : level <= 3 ? 0.65 : 0.4;
  mesh.count = Math.max(1, Math.round(lod.all * fraction * (far ? 0.55 : 1)));
  // Scale just the four vertices of the unit card, never the instance
  // translations. The depth pass uses the same card as the colour pass.
  const pos = mesh.geometry.attributes.position;
  const size = far ? 1.25 : 1;
  for (let i = 0; i < pos.count; i++) {
    pos.setXY(i, Math.sign(pos.getX(i)) * size / 2, pos.getY(i) ? size : 0);
  }
  pos.needsUpdate = true;
}

// ---- the trees -------------------------------------------------------------------------------
// specs: [{ x, y, z, h, species: 'plane' | 'camphor' | 'ginkgo', seed, bare?: 0..1 (fraction of twigs leafless) }]
export function createTrees(specs, { wetBoost = null } = {}) {
  const group = new THREE.Group(); group.name = 'trees';
  const atlas = leafAtlas();
  const mats = {};
  // one wood mesh and one leaf mesh per tree (shared materials), so trees out of view are culled
  specs.forEach((spec, ti) => {
    // (spec.cluster: several trees of one species in one pair of meshes, for long rows of street trees)
    const species = spec.species, list = spec.cluster || [spec];
    // twigs go in their own buffer and are appended last, so low quality can simply not draw them
    const wood = { pos: [], nrm: [], uv: [], tint: [], base: [], br: [], idx: [] }, twigs = { pos: [], nrm: [], uv: [], tint: [], base: [], br: [], idx: [] }, leaves = [];
    list.forEach((s) => grow(s, twigs, wood, leaves));
    const woodTris = wood.idx.length, off = wood.pos.length / 3;
    for (const k of ['pos', 'nrm', 'uv', 'tint', 'base', 'br']) wood[k].push(...twigs[k]);
    for (const i of twigs.idx) wood.idx.push(i + off);
    // shuffled, so any prefix of the leaves is an even thinning of every crown (quality LOD)
    const shuf = rng(17 + ti);
    for (let i = leaves.length - 1; i > 0; i--) { const j = Math.floor(shuf() * (i + 1)); [leaves[i], leaves[j]] = [leaves[j], leaves[i]]; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(wood.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(wood.nrm, 3));
    g.setAttribute('color', new THREE.Uint8BufferAttribute(wood.tint, 3, true));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(wood.uv, 2));
    g.setAttribute('aBase', new THREE.Float32BufferAttribute(wood.base, 4));
    g.setAttribute('aBranch', new THREE.Float32BufferAttribute(wood.br, 4));
    g.setIndex(wood.idx); g.computeBoundingSphere();
    const M = mats[species] || (mats[species] = {});
    if (!M.wood) {
      const bark = barkTextures(species);
      const woodMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: bark.map, normalMap: bark.normalMap, normalScale: new THREE.Vector2(1.2, 1.2), roughness: 0.92, metalness: 0 });
      woodMat.onBeforeCompile = (sh) => {
        patchWood(sh);
        if (wetBoost) {   // rain darkens bark and gives it a sheen
          sh.uniforms.wetBoost = wetBoost;
          sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float wetBoost;')
            .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.45, wetBoost * 0.8);\ndiffuseColor.rgb *= 1.0 - 0.35 * wetBoost;');
        }
      };
      woodMat.customProgramCacheKey = () => `tree-wood-${!!wetBoost}`;
      const wd = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
      wd.onBeforeCompile = patchWood; wd.customProgramCacheKey = () => 'tree-wood-depth';
      const leafMat = new THREE.MeshStandardMaterial({
        map: atlas, alphaTest: ATLAS.alphaTest, alphaToCoverage: true, side: THREE.DoubleSide, roughness: species === 'camphor' ? 0.64 : 0.8, metalness: 0,
      });
      leafMat.onBeforeCompile = (sh) => patchLeaves(sh, false);
      leafMat.customProgramCacheKey = () => 'tree-leaves';
      const ld = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: atlas, alphaTest: ATLAS.alphaTest });
      ld.onBeforeCompile = (sh) => patchLeaves(sh, true); ld.customProgramCacheKey = () => 'tree-leaves-depth';
      Object.assign(M, { wood: woodMat, woodDepth: wd, leaf: leafMat, leafDepth: ld });
    }
    const wm = new THREE.Mesh(g, M.wood); wm.name = `tree-wood-${species}-${ti}`;
    wm.userData.lod = { trunkTris: woodTris, allTris: wood.idx.length };
    wm.castShadow = true; wm.receiveShadow = true;
    wm.customDepthMaterial = M.woodDepth;
    group.add(wm);

    // leaf cards: a unit quad with its stalk at the origin, blade up (+y), in the xy plane
    const card = new THREE.PlaneGeometry(1, 1); card.translate(0, 0.5, 0);
    const N = leaves.length;
    const aBase = new Float32Array(N * 4), aBranch = new Float32Array(N * 4), aLeaf = new Float32Array(N * 4), aClump = new Float32Array(N * 3);
    const im = new THREE.InstancedMesh(card, null, N), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), pv = new THREE.Vector3();
    leaves.forEach((L, i) => {
      e.set(L.tilt, L.yaw, L.roll, 'YXZ'); q.setFromEuler(e);
      m4.compose(pv.set(...L.p), q, sc.setScalar(L.size)); im.setMatrixAt(i, m4);
      aBase.set(L.base, i * 4); aBranch.set(L.br, i * 4); aLeaf.set([L.phase, L.tone, L.cell, L.size], i * 4); aClump.set(L.clump, i * 3);
    });
    card.setAttribute('aBase', new THREE.InstancedBufferAttribute(aBase, 4));
    card.setAttribute('aBranch', new THREE.InstancedBufferAttribute(aBranch, 4));
    card.setAttribute('aLeaf', new THREE.InstancedBufferAttribute(aLeaf, 4));
    card.setAttribute('aClump', new THREE.InstancedBufferAttribute(aClump, 3));
    im.material = M.leaf;
    im.customDepthMaterial = M.leafDepth;
    im.castShadow = true; im.receiveShadow = true; im.name = `tree-leaves-${species}-${ti}`;
    im.instanceMatrix.needsUpdate = true;
    // culled as a whole when out of view (bounds padded for the wind)
    im.computeBoundingSphere(); im.boundingSphere.radius += 1.5;
    g.boundingSphere.radius += 1.5;
    im.userData.lod = { all: N };
    group.add(im);
  });
  return {
    group,
    // quality step (renderer ladder): fewer leaf cards (each drawn a little larger) and no twigs
    // when the frame budget is tight
    setQuality(level, eye) {
      const frac = level <= 1 ? 1 : level <= 3 ? 0.65 : 0.4;
      windUniforms.uLeafScale.value = 1 / Math.sqrt(frac) ** 0.6;
      for (const mesh of group.children) updateTreeDetail(mesh, level, eye);
    },
    update(t, wind, rain = 0, dir = null) {
      windUniforms.uWindTime.value = t; windUniforms.uWind.value = wind; windUniforms.uWindRain.value = rain;
      if (dir) windUniforms.uWindDir.value.set(dir[0], dir[1]);
    },
    stats() { const s = {}; group.children.forEach((c) => { s[c.name] = c.isInstancedMesh ? c.count : Math.min(c.geometry.drawRange.count, c.geometry.index.count) / 3; }); return s; },
  };
}
