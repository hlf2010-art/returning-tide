// Railing rails and posts are a few centimetres thick. From across the road they are thinner than a pixel,
// and with one sample per pixel (the Mac preset has no MSAA; SMAA only finds edges) a 3.5 cm rail 40 m off
// broke into white dashes that came and went as the camera swayed.
//
// A member built here carries its own centre line. The vertex shader never lets it get thinner than
// THIN_PX pixels on screen, and the fragment shader makes it see-through by as much as it was widened
// (a 3.5 cm rail 80 m off covers about a third of a pixel: it is drawn 1.5 px wide at a fifth of its
// opacity), so a far rail is one steady faint line of the right weight. As it thins, its faces' normals
// lean toward the side the camera sees and its finish roughens, so it shades as the average of its faces
// instead of picking one bright face here and one dark face there. (Emil Persson's "phone-wire AA".)
//
// Each mesh is drawn twice, after the rest of the opaque list, alpha-blended over what is behind it:
// where a member covers at least half of what it is drawn over it writes depth as an opaque thing would;
// where it covers less it leaves the depth of what is behind it, so the passes that read depth (the haze
// in engine/aerial.js, the temporal resolve, ambient occlusion) treat that pixel as what fills most of it:
// a far rail doesn't carry a line of clear, unhazed river or tower through the haze, and lights behind it
// still show. Up close nothing changes: opacity 1, one draw that writes depth.
import * as THREE from 'three';
import { Batch } from './geo.js';

export const THIN_PX = 1.5;
// the scene target's height in pixels (set per draw from the viewport, so mirror and capture passes get
// their own) and the narrowest a member may be drawn; 0 turns the widening off
export const thinUniforms = { thinViewH: { value: 1080 }, thinMinPx: { value: THIN_PX } };

const _b = new THREE.Box3(), _c = new THREE.Vector3(), _s = new THREE.Vector3(), _d = new THREE.Vector3();
const AXES = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];

export class ThinBatch extends Batch {
  constructor() { super(); this.line = null; }
  // geo in world space. The member's centre line passes through line.p along line.dir (by default the
  // centre of its bounds, along their longest side); line.half is how wide it looks, as a half-width
  // averaged over the directions it can be seen from (default: from its bounds' cross-section).
  // A geometry that already carries thinAxis/thinAlong (many members written into one buffer) keeps them.
  push(geo, flood = 0, line = this.line) {
    super.push(geo, flood);
    const g = this.list[this.list.length - 1], pos = g.attributes.position, n = pos.count;
    if (geo.attributes.thinAxis) {
      const own = geo.index ? geo.toNonIndexed() : geo;
      g.setAttribute('thinAxis', own.attributes.thinAxis); g.setAttribute('thinAlong', own.attributes.thinAlong);
      return this;
    }
    g.computeBoundingBox(); _b.copy(g.boundingBox);
    _b.getSize(_s);
    const k = _s.x >= _s.y && _s.x >= _s.z ? 0 : _s.y >= _s.z ? 1 : 2;
    const p = line?.p ? _c.copy(line.p) : _b.getCenter(_c), d = _d.copy(line?.dir || AXES[k]).normalize();
    // a rectangle's mean caliper width is its perimeter over pi; a circle's is its diameter (close to that)
    const across = [_s.x, _s.y, _s.z].filter((_, i) => i !== k);
    const half = line?.half ?? (across[0] + across[1]) / Math.PI;
    const axis = new Float32Array(n * 4), along = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const t = (pos.getX(i) - p.x) * d.x + (pos.getY(i) - p.y) * d.y + (pos.getZ(i) - p.z) * d.z;
      axis[i * 4] = p.x + d.x * t; axis[i * 4 + 1] = p.y + d.y * t; axis[i * 4 + 2] = p.z + d.z * t; axis[i * 4 + 3] = half;
      along[i * 3] = d.x; along[i * 3 + 1] = d.y; along[i * 3 + 2] = d.z;
    }
    g.setAttribute('thinAxis', new THREE.BufferAttribute(axis, 4));
    g.setAttribute('thinAlong', new THREE.BufferAttribute(along, 3));
    return this;
  }

  // Batch.add, with the member's centre line as `line` ({ p, dir, half }, in world space)
  add(geo, o = {}) {
    this.line = o.line || null;
    try { return super.add(geo, o); } finally { this.line = null; }
  }

  // A long box member (centre-x, bottom-y, centre-z, as Batch.box) cut into lengths of at most `seg`
  // metres: one piece with no inner caps, whose widening follows the distance along a rail hundreds
  // of metres long (with only its two ends, the far end's width would be stretched back to the near).
  member(cx, y0, cz, w, h, d, { seg = 2, tile = 2, flood = 0 } = {}) {
    const dims = [w, h, d], k = dims.indexOf(Math.max(...dims)), n = Math.max(1, Math.ceil(dims[k] / seg));
    const g = new THREE.BoxGeometry(w, h, d, k === 0 ? n : 1, k === 1 ? n : 1, k === 2 ? n : 1);
    g.translate(cx, y0 + h / 2, cz);
    // UVs in metres in the face's own plane (the box's per-face 0..1 UVs don't survive the segments)
    const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const ax = Math.abs(nor.getX(i)), ay = Math.abs(nor.getY(i));
      const [u, v] = ax > 0.5 ? [pos.getZ(i), pos.getY(i)] : ay > 0.5 ? [pos.getX(i), pos.getZ(i)] : [pos.getX(i), pos.getY(i)];
      uv.setXY(i, u / tile, v / tile);
    }
    return this.push(g, flood);
  }
}

// The thin version of a material (cached: one per material and half). Keeps whatever the material's own
// onBeforeCompile does and adds the widening on top. far: the half where a member covers less than half
// of what it is drawn over (no depth written); otherwise the rest.
const made = new WeakMap();
export function thinMaterial(base, far = false) {
  if (!made.has(base)) made.set(base, []);
  const both = made.get(base);
  if (both[+far]) return both[+far];
  const m = base.clone();
  m.name = (base.name || base.type) + (far ? '-thin-far' : '-thin');
  m.depthWrite = !far && base.depthWrite;
  m.blending = THREE.CustomBlending;
  m.blendEquation = THREE.AddEquation;
  m.blendSrc = THREE.SrcAlphaFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor;
  m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor;      // (the target's alpha stays as it was)
  const before = base.onBeforeCompile, key = base.customProgramCacheKey;
  m.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer);
    Object.assign(shader.uniforms, thinUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 thinAxis; attribute vec3 thinAlong;
        uniform float thinViewH, thinMinPx;
        varying vec2 vThin; varying vec3 vThinAlong;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          // metres per pixel at the centre line's depth (clip w: the depth, or 1 for an orthographic camera),
          // and the half-width it may not go below
          float w = (projectionMatrix * modelViewMatrix * vec4(thinAxis.xyz, 1.0)).w;
          float px = 2.0 * max(w, 1e-4) / (projectionMatrix[1][1] * thinViewH);
          float want = 0.5 * thinMinPx * px;
          transformed = thinAxis.xyz + (transformed - thinAxis.xyz) * max(1.0, want / thinAxis.w);
          vThin = vec2(thinAxis.w, want);
          vThinAlong = (modelViewMatrix * vec4(thinAlong, 0.0)).xyz;
        }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vThin; varying vec3 vThinAlong;`)
      .replace('void main() {', `void main() {
        // how much of the drawn width the member really covers, and which of the two draws this fragment is in
        float thinCover = clamp(vThin.x / max(vThin.y, 1e-6), 0.0, 1.0);
        if (${far ? 'thinCover >= 0.5' : 'thinCover < 0.5'}) discard;`)
      .replace('#include <alphatest_fragment>', `#include <alphatest_fragment>
        diffuseColor.a *= thinCover;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(max(roughnessFactor, 0.75), roughnessFactor, thinCover);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          // the visible faces' normals average out to the view direction with the member's own direction taken out
          vec3 A = normalize(vThinAlong), V = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(vViewPosition);
          vec3 side = V - A * dot(V, A);
          float s = length(side);
          if (s > 1e-4) normal = normalize(mix(side / s, normal, thinCover));
        }`);
  };
  m.customProgramCacheKey = () => key.call(base) + (far ? '|thin-far' : '|thin');
  both[+far] = m;
  return m;
}

const _v = new THREE.Vector4();
function viewHeight(renderer) { thinUniforms.thinViewH.value = Math.max(1, renderer.getCurrentViewport(_v).w); }

// The batch as one geometry drawn twice after the rest of the opaque scene: where it writes depth, then
// (after every such draw, so a faint far member in front of a near one still shows) where it doesn't.
export function thinMesh(batch, material, name = '') {
  const near = batch.mesh(thinMaterial(material), name);
  const far = new THREE.Mesh(near.geometry, thinMaterial(material, true));
  far.name = name + '-far'; far.matrixAutoUpdate = false;
  near.renderOrder = 1; far.renderOrder = 2;
  near.onBeforeRender = far.onBeforeRender = viewHeight;
  const group = new THREE.Group(); group.name = name;
  group.add(near, far);
  return group;
}
