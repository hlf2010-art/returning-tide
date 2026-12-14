// Rocketbox packs the eyes, face and scalp into one map and the hands into the
// clothes. Mark the different surfaces once in bind pose, keeping the original
// texture layout, skeleton and draw count. Four bytes per vertex shared by all
// actors in a given outfit. Only the full skinned actors use this attribute.
import * as THREE from 'three';

const smooth = THREE.MathUtils.smoothstep;
const VERT = `
  attribute vec4 personSurface;
  varying vec4 vSurface;
`;
const SURFACE = `
  float pEye = vSurface.y;
  float pSkin = vSurface.x * smoothstep(0.025, 0.12, dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15)));
  float pAO = vSurface.w;
  // Retain fine detail in the scanned albedo when a face is only a few
  // dozen pixels across. Use a coarser mip as the local mean.
  vec3 pLocal = texture2D(map, vMapUv, 1.35).rgb;
  vec3 pDetail = (sampledDiffuseColor.rgb - pLocal) / (pLocal + 0.045);
  diffuseColor.rgb *= 1.0 + clamp(pDetail * (.36 + .24*pSkin), vec3(-0.29), vec3(0.29));
  // The older scans include some baked fill. Preserve the midtone range
  // for expressions even with front light from the low afternoon sun.
  diffuseColor.rgb *= mix(vec3(1.0), vec3(.89, .827, .815), pSkin);
  // More capillary colour around the cheeks, lips, ears and fingers.
  diffuseColor.rgb *= mix(vec3(1.0), vec3(1.041, 0.961, 0.952), vSurface.z * pSkin);
  diffuseColor.rgb *= mix(1.0, 0.82, pEye);
`;
const LIGHT = `
  vec3 pV = normalize(vViewPosition);
  float pEdge = 1.0 - saturate(dot(normal, pV));
  reflectedLight.indirectDiffuse *= pAO;
  reflectedLight.directDiffuse *= mix(1.0, pAO, .39+.43*pSkin) * (1.-.23*pSkin);
  // The cheek and ear scatter more of their incident light than
  // the oilier bridge of the nose. Keep eye highlights independent.
  reflectedLight.directSpecular *= 1. - (.45 + .26*vSurface.z)*pSkin;
  reflectedLight.indirectSpecular *= pAO * (1. - .19*pSkin);
  #if NUM_DIR_LIGHTS > 0
    vec3 pL = directionalLights[0].direction;
    float pCos = dot(normal, pL);
    // A soft warm terminator on skin. Gate by the energy already received
    // to avoid adding sunlight in occluded areas and rooms.
    float pWrap = max(0.0, 1.0 - abs(pCos) * 2.2);
    reflectedLight.directDiffuse += pWrap * pWrap * pSkin * vec3(0.22, 0.105, 0.083) * reflectedLight.indirectDiffuse;
    // The tear film picks up a small moving highlight, not a white disc.
    vec3 pHalf = normalize(pV + pL);
    float pGlint = pow(saturate(dot(normal, pHalf)), 280.0);
    reflectedLight.directSpecular += pEye * pGlint * 0.16 * directionalLights[0].color * pAO;
  #endif
`;
const CLOTH = `
  // A soft grazing lobe on wool. Keep the crease shadows in dark jackets.
  float pFuzz = pEdge * pEdge * (1.0 - pSkin);
  reflectedLight.indirectSpecular += pFuzz * (0.5 * reflectedLight.indirectDiffuse + 0.48 * reflectedLight.indirectSpecular);
`;

function shade(shader, head) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\n' + VERT)
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n vSurface = personSurface;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\n varying vec4 vSurface;')
    .replace('#include <color_fragment>', '#include <color_fragment>\n' + SURFACE)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      float sheen = clamp(dot(pDetail, vec3(.21,.72,.07)), -.32, .32);
      roughnessFactor = mix(roughnessFactor, .61-.25*sheen, pSkin * .76);
      roughnessFactor = mix(roughnessFactor, 0.23, pEye);`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      // Use only the band between adjacent mips for shallow, view-scaled
      // crease relief. Keep eye surfaces smooth and fade at grazing angles.
      vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
      vec3 tx = cross(py, normal), ty = cross(normal, px);
      float det = dot(px, tx);
      vec3 grad = dFdx(sheen)*tx + dFdy(sheen)*ty;
      float height = mix(.0014, .00054, pSkin) * (1. - pEye);
      normal = normalize(normal - grad * (sign(det)*height / max(abs(det) + length(grad)*height*6., 1.e-10)));`)
    .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + LIGHT + (head ? '' : CLOTH));
}

// Business_Female_03 has a straight pencil skirt. Its spring bones only
// constrain the tips. While pivoting, the knees can cross the side panels
// between those tips. Add a little ease around both the lining and the
// outer cloth, tapering to zero above the knee. Keep every spring weight.
// The original mesh is Z-up, in cm. Below 60 cm the lower UV island holds
// the legs. Above that the lining folds back across the atlas seam.
function fitSkirt(geometry) {
  const { position, uv } = geometry.attributes;
  const done = new Uint8Array(position.count);
  for (const i of geometry.index.array) {
    if (done[i]) continue;
    done[i] = 1;
    const z = position.getZ(i);
    if (z < 40 || z >= 76 || (z < 60 && uv.getY(i) < 0.28)) continue;
    const x = position.getX(i), y = position.getY(i) - 3.5;
    const ease = 1 - smooth(z, 55, 76);
    position.setX(i, x + Math.sign(x) * 3.2 * ease * smooth(Math.abs(x), 6, 16));
    position.setY(i, 3.5 + y + Math.sign(y) * 2.7 * ease * smooth(Math.abs(y), 2, 12));
  }
  position.needsUpdate = true;
}

// These two dresses have different UV islands for the outer panel and the
// turned-under lining. Ease the centre fold on n1. Move some weight
// from the hem springs (c2) to the advancing thigh. Leave the centre free to
// bridge both legs. This also reaches the instanced, baked walkers.
function fitWalkingSkirt(mesh, knit) {
  const g = mesh.geometry;
  const { position: p, uv, skinIndex: ids, skinWeight: weights } = g.attributes;
  const bones = mesh.skeleton.bones;
  const left = bones.findIndex(b => b.name === 'Bip01_L_Thigh');
  const right = bones.findIndex(b => b.name === 'Bip01_R_Thigh');
  if (left < 0 || right < 0) return;
  const done = new Uint8Array(p.count);
  for (const i of g.index.array) {
    if (done[i]) continue;
    done[i] = 1;
    const z = p.getZ(i), x = p.getX(i), v = uv.getY(i), u = Math.abs(uv.getX(i) - .5);
    if (z < (knit ? 58 : 48) || z >= (knit ? 83 : 74) || Math.abs(x) > 21) continue;
    if (knit ? u > .2 : v < .248 && u > .19) continue;
    const ease = 1 - (knit ? smooth(z, 69, 83) : smooth(z, 54, 74));
    const y = p.getY(i) - 3;
    const fold = knit ? 0 : 3.6 * (1 - smooth(Math.abs(x), 0, 14)) * (1 - smooth(z, 54, 62));
    if (!knit) p.setZ(i, z - 2.4 * (1 - smooth(z, 49, 63)));
    p.setY(i, 3 + y + (1.8 + fold) * ease * THREE.MathUtils.clamp(y / 7, -1, 1));
    p.setX(i, x + 1.4 * ease * THREE.MathUtils.clamp(x / 11, -1, 1));
    if (!knit) continue;
    const thigh = x > 0 ? left : right;
    let slot = 0;
    for (let j = 0; j < 4; j++) {
      if (ids.getComponent(i, j) === thigh) { slot = j; break; }
      if (weights.getComponent(i, j) < weights.getComponent(i, slot)) slot = j;
    }
    const mix = .55 * ease * smooth(Math.abs(x), 0, 5);
    if (!mix) continue;
    ids.setComponent(i, slot, thigh);
    for (let j = 0; j < 4; j++) {
      weights.setComponent(i, j, weights.getComponent(i, j) * (1 - mix) + (j === slot ? mix : 0));
    }
  }
  p.needsUpdate = ids.needsUpdate = weights.needsUpdate = true;
}

// The eyes, lip corners, nostrils and undercuts of the collar can be
// smaller than the depth buffer's AO radius. Estimate the local horizon
// from neighbouring triangles once per template. A convex surface has
// every edge on or below its tangent plane, so its fill is unchanged.
function cavity(g) {
  const { position, normal } = g.attributes;
  const p = new THREE.Vector3(), edge = new THREE.Vector3(), n = new THREE.Vector3();
  const occ = new Float32Array(position.count);
  const indices = g.index.array;
  for (let i = 0; i < indices.length; i += 3) {
    for (let j = 0; j < 3; ++j) {
      const a = indices[i + j], b = indices[i + (j + 1) % 3];
      p.fromBufferAttribute(position, a);
      edge.fromBufferAttribute(position, b).sub(p);
      const length = edge.length();
      if (length < .015 || length > 6) continue;
      edge.multiplyScalar(1 / length);
      occ[a] = Math.max(occ[a], n.fromBufferAttribute(normal, a).dot(edge));
      occ[b] = Math.max(occ[b], -n.fromBufferAttribute(normal, b).dot(edge));
    }
  }
  return occ;
}

// All positions are in the unscaled Rocketbox frame, in centimetres.
export function peopleSurface(root, role) {
  root.updateMatrixWorld(true);
  const eye = root.getObjectByName('Bip01_LEye')?.getWorldPosition(new THREE.Vector3());
  if (!eye) return;
  const p = new THREE.Vector3(), attrs = new Map();
  root.traverse(o => {
    if (!o.isSkinnedMesh || !o.material.map) return;
    const mat = o.material, head = /_head$/i.test(mat.name);
    if (role === 'lin' && /_opacity$/i.test(mat.name)) mat.color.setRGB(0.275, 0.205, 0.18);
    if (role === 'su' && /_opacity$/i.test(mat.name)) {
      // This very dark map already contains the roots' occlusion. Give
      // the raised strands some sky reflection at conversation distance.
      mat.roughness = 0.62;
      mat.specularIntensity = 0.36;
      mat.envMapIntensity = 0.60;
      mat.alphaTest = 0.42;
    }
    if (!head && !/_body$/i.test(mat.name)) return;
    const g = o.geometry, { position, skinIndex, skinWeight } = g.attributes;
    if (!g.index || !skinWeight) return;
    if (role === 'su' && mat.name === 'f016_body') fitSkirt(g);
    if (role === 'c2' && mat.name === 'f011_body') fitWalkingSkirt(o, true);
    if (role === 'n1' && mat.name === 'f002_body') fitWalkingSkirt(o, false);
    let attr = attrs.get(position);
    if (!attr) {
      attr = new THREE.BufferAttribute(new Uint8Array(position.count * 4), 4, true);
      attrs.set(position, attr);
    }
    g.setAttribute('personSurface', attr);
    const occlusion = cavity(g);
    const parts = o.skeleton.bones.map(b => /_[LR]Eye$/.test(b.name) ? 1 : /_Hand|_Finger/.test(b.name) ? 2 : 0);
    for (const i of g.index.array) {
      if (attr.array[i * 4 + 3]) continue;
      let iris = 0, hand = 0;
      for (let j = 0; j < 4; j++) {
        const part = parts[skinIndex.getComponent(i, j)];
        if (part === 1) iris += skinWeight.getComponent(i, j);
        if (part === 2) hand += skinWeight.getComponent(i, j);
      }
      p.fromBufferAttribute(position, i).applyMatrix4(o.matrixWorld);
      const x = Math.abs(p.x), y = p.y - eye.y, z = p.z - eye.z;
      const socket = Math.max(0, 1 - ((x - Math.abs(eye.x)) / 3.35) ** 2 - ((y - 0.4) / 2.28) ** 2) * smooth(z, -2.5, .8);
      const cheek = Math.max(0, 1 - ((x - 4.1) / 3.4) ** 2 - ((y + 2.85) / 3.3) ** 2) * smooth(z, -3, 1);
      const neck = (1 - smooth(x, 4, 9)) * smooth(y, -26, -14) * (1 - smooth(y, -11, -7.8)) * (1 - smooth(z, -2.4, 2.1));
      const flush = head ? Math.max(cheek, smooth(x, 6.8, 8.5)) : hand * 0.75;
      const ao = 1 - 0.46 * socket - 0.48 * neck - (head ? 0 : 0.24 * (1 - smooth(p.y, 0.3, 5.6)));
      const crease = smooth(occlusion[i], .075, .7);
      attr.setXYZW(i, head ? 1 - iris : smooth(hand, 0.4, 0.98), iris, flush, ao * (1 - (head ? .35 : .24) * crease));
    }
    mat.onBeforeCompile = shader => shade(shader, head);
    mat.customProgramCacheKey = () => head ? 'person-face' : 'person-body';
  });
}
