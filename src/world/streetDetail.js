// Small street surfaces that give a place away as photographed rather than built: the roadworks hoardings
// (painted corrugated steel in panels, joints, bolts weeping rust, road dirt splashed up the bottom) and the
// leaves on the ground in late November (plane-tree leaves curled and in every stage of turning, ginkgo fans).
// Blind judges (2026-12-13) named "a blue untextured hoarding" and "clean paving, no fallen leaves" as tells.
import * as THREE from 'three';
import { makeCanvas, tex, rng, tileNoise, normalFromHeight } from './canvas.js';

const made = {};
const once = (k, f) => made[k] || (made[k] = f());

// The hoarding texture covers a 2.5 m square: box UVs with tile 2.5 put v 0..1 over a 2.5 m tall board.
// Ten trapezoid ribs a tile, a joint every 1.25 m. Returns { map, normalMap, roughnessMap } for one paint colour.
export function hoardingTextures(paint = '#1d4f9e') {
  return once(`hoarding${paint}`, () => {
    const S = 512, [c, x] = makeCanvas(S, S), [h, hx] = makeCanvas(S, S), [rc, rx] = makeCanvas(S, S), r = rng(2025), n = tileNoise(S, 8, 2026, 4);
    const ribW = S / 10;
    // height: the ribs (a trapezoid profile), the joints a little proud with a cover strip
    for (let i = 0; i < S; i++) {
      const f = (i % ribW) / ribW, prof = f < 0.15 ? f / 0.15 : f < 0.45 ? 1 : f < 0.6 ? 1 - (f - 0.45) / 0.15 : 0;
      const joint = Math.abs((i % (S / 2)) - 2) < 4;
      const v = joint ? 230 : 70 + prof * 120;
      hx.fillStyle = `rgb(${v},${v},${v})`; hx.fillRect(i, 0, 1, S);
    }
    // the paint: a little uneven, the ribs' faces catching more fading than the valleys
    x.fillStyle = paint; x.fillRect(0, 0, S, S);
    const img = x.getImageData(0, 0, S, S), d = img.data, hd = hx.getImageData(0, 0, S, S).data;
    for (let y = 0; y < S; y++) for (let i = 0; i < S; i++) {
      const k = (y * S + i) * 4, up = 1 - y / S;                                    // (canvas y down: up = height on the board)
      const fade = 1 + (n[y * S + i] - 0.5) * 0.18 + (hd[k] - 128) / 255 * 0.08;
      // road dirt: splashed up the bottom 30 cm in a ragged band, greyer and browner
      const dirt = Math.max(0, 1 - up / (0.1 + 0.05 * n[((y * 7) % S) * S + i])) * (0.6 + 0.4 * r());
      for (let ch = 0; ch < 3; ch++) d[k + ch] = Math.max(0, Math.min(255, d[k + ch] * fade * (1 - dirt * 0.55) + dirt * [92, 84, 72][ch] * 0.5));
    }
    x.putImageData(img, 0, 0);
    // bolts at the joints, each weeping a rust streak down the board
    for (const jx of [2, S / 2 + 2]) for (let by = 30; by < S; by += 64 + Math.floor(r() * 20)) {
      x.fillStyle = 'rgba(40,40,44,0.9)'; x.beginPath(); x.arc(jx, by, 2.6, 0, 6.283); x.fill();
      if (r() < 0.6) { const g = x.createLinearGradient(0, by, 0, by + 30 + r() * 70); g.addColorStop(0, 'rgba(120,64,30,0.45)'); g.addColorStop(1, 'rgba(120,64,30,0)'); x.fillStyle = g; x.fillRect(jx - 2 + (r() - 0.5) * 3, by + 2, 2.5 + r() * 2, 100); }
    }
    // scuffs, a sticker's ghost, tape: whatever a board picks up in a month by a road
    for (let k = 0; k < 14; k++) { x.fillStyle = `rgba(${r() < 0.5 ? '230,230,225' : '30,30,32'},${0.05 + r() * 0.12})`; x.fillRect(r() * S, S * (0.4 + r() * 0.5), 6 + r() * 40, 2 + r() * 14); }
    for (let k = 0; k < 3; k++) { x.fillStyle = 'rgba(240,236,226,0.35)'; x.fillRect(r() * S, S * (0.35 + r() * 0.3), 30 + r() * 50, 40 + r() * 40); }
    // roughness: the ribs' faces chalky, the dirt matt
    rx.fillStyle = '#9a9a9a'; rx.fillRect(0, 0, S, S);
    { const g = rx.createLinearGradient(0, S, 0, S * 0.8); g.addColorStop(0, '#e0e0e0'); g.addColorStop(1, 'rgba(224,224,224,0)'); rx.fillStyle = g; rx.fillRect(0, S * 0.8, S, S * 0.2); }
    return { map: tex(c), normalMap: tex(normalFromHeight(h, 2.2), { srgb: false }), roughnessMap: tex(rc, { srgb: false }) };
  });
}

export function hoardingMaterial(paint) {
  const t = hoardingTextures(paint);
  return new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, roughnessMap: t.roughnessMap, roughness: 1, metalness: 0.25 });
}

// Fallen leaves: an atlas of 4 x 2 cells. 0-5 plane-tree leaves (palmate, five lobes) from late yellow to dry
// brown, some spotted; 6-7 ginkgo fans. leafQuad(cell, size, r) -> a flat quad on y = 0 with that cell's UVs,
// a little cupped (dry leaves curl), for Batch.add.
export const LEAF_PLANE = [0, 1, 2, 3, 4, 5], LEAF_GINKGO = [6, 7];
export function leafAtlas() {
  return once('leafAtlas', () => {
    const C = 128, [c, x] = makeCanvas(C * 4, C * 2), r = rng(1124);
    const plane = [['#b98f2a', '#8a6418'], ['#a77a28', '#6e4a16'], ['#8e5a22', '#5a3412'], ['#c4a03a', '#8c7020'], ['#7a5a32', '#4a3218'], ['#a8843a', '#6a5420']];
    plane.forEach(([fill, edge], i) => {
      const cx = (i % 4) * C + C / 2, cy = Math.floor(i / 4) * C + C / 2 + 6, R = C * 0.42;
      x.save(); x.translate(cx, cy); x.rotate((r() - 0.5) * 0.4);
      // five lobes, toothed, the middle one longest
      x.beginPath();
      const U = -Math.PI / 2, lobes = [[U - 1.45, 0.55], [U - 0.75, 0.85], [U, 1.0], [U + 0.75, 0.85], [U + 1.45, 0.55]];
      const pts = [];
      for (let a = U - 1.95; a <= U + 1.95; a += 0.02) {
        let rr = 0.42;
        for (const [la, lr] of lobes) { const dA = Math.abs(a - la); rr = Math.max(rr, lr * Math.max(0, 1 - dA / 0.42) ** 1.4); }
        rr *= 1 + 0.04 * Math.sin(a * 40) + (r() - 0.5) * 0.03;
        pts.push([Math.cos(a) * rr * R, Math.sin(a) * rr * R]);
      }
      pts.push([R * 0.1, R * 0.05], [0, R * 0.3], [-R * 0.1, R * 0.05]);                 // the base, round the stalk
      pts.forEach(([px, py], k) => (k ? x.lineTo(px, py) : x.moveTo(px, py))); x.closePath();
      const g = x.createRadialGradient(0, 0, R * 0.1, 0, 0, R); g.addColorStop(0, fill); g.addColorStop(1, edge);
      x.fillStyle = g; x.fill();
      // veins from the base out to each lobe, and the stalk
      x.strokeStyle = 'rgba(70,46,14,0.45)'; x.lineWidth = 1.6;
      for (const [la, lr] of lobes) { x.beginPath(); x.moveTo(0, R * 0.05); x.lineTo(Math.cos(la) * lr * R * 0.92, Math.sin(la) * lr * R * 0.92); x.stroke(); }
      x.lineWidth = 3; x.beginPath(); x.moveTo(0, R * 0.05); x.lineTo(R * 0.04, R * 0.42); x.stroke();
      // age: brown spots and a dry edge on some
      for (let k = 0; k < 8 + r() * 20; k++) { x.fillStyle = `rgba(60,36,14,${0.15 + r() * 0.3})`; x.beginPath(); x.arc((r() - 0.5) * R, -r() * R * 0.8, 1 + r() * 4, 0, 6.283); x.fill(); }
      x.restore();
    });
    [['#e2b52c', '#b88a18'], ['#d6a830', '#9a7a1a']].forEach(([fill, edge], j) => {
      const i = 6 + j, cx = (i % 4) * C + C / 2, cy = Math.floor(i / 4) * C + C * 0.72, R = C * 0.5;
      x.save(); x.translate(cx, cy);
      x.beginPath(); x.moveTo(0, 0);
      for (let a = -Math.PI * 0.82; a <= -Math.PI * 0.18; a += 0.02) { const notch = Math.abs(a + Math.PI / 2) < 0.06 ? 0.75 : 1; x.lineTo(Math.cos(a) * R * notch * (1 + 0.02 * Math.sin(a * 60)), Math.sin(a) * R * notch); }
      x.closePath(); const g = x.createRadialGradient(0, 0, 4, 0, 0, R); g.addColorStop(0, edge); g.addColorStop(1, fill); x.fillStyle = g; x.fill();
      x.strokeStyle = 'rgba(120,90,20,0.3)'; x.lineWidth = 0.8; for (let a = -Math.PI * 0.8; a <= -Math.PI * 0.2; a += 0.07) { x.beginPath(); x.moveTo(0, 0); x.lineTo(Math.cos(a) * R * 0.95, Math.sin(a) * R * 0.95); x.stroke(); }
      x.lineWidth = 2; x.strokeStyle = '#8a6a18'; x.beginPath(); x.moveTo(0, 0); x.lineTo(2, R * 0.3); x.stroke();
      x.restore();
    });
    const t = tex(c, { repeat: false }); t.generateMipmaps = true;
    return t;
  });
}

export function leafMaterial() {
  return new THREE.MeshStandardMaterial({ map: leafAtlas(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
}

export function leafQuad(cell, size, r) {
  // a 2 x 2 quad whose middle sits a touch lower than its corners: a cupped leaf
  const g = new THREE.PlaneGeometry(1, 1, 2, 2).rotateX(-Math.PI / 2), p = g.attributes.position, uv = g.attributes.uv;
  const cup = 0.08 + r() * 0.18, u0 = (cell % 4) / 4, v0 = 1 - (Math.floor(cell / 4) + 1) / 2;
  for (let i = 0; i < p.count; i++) {
    const px = p.getX(i), pz = p.getZ(i), rr = Math.hypot(px, pz) * 2;
    p.setXYZ(i, px * size, rr * rr * cup * size * 0.35 + (r() - 0.5) * 0.01 * size, pz * size);
    uv.setXY(i, u0 + uv.getX(i) / 4, v0 + uv.getY(i) / 2);
  }
  g.computeVertexNormals();
  return g;
}
