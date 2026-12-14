// Leather sewn over a barrel back. Sweep the rolled top and two sides in one
// section, so the arms disappear under the back where the upholstery meets.
import * as THREE from 'three';

export function loungeBack() {
  const positions = [], uv = [], faces = [], rim = [];
  const columns = 32, rings = 12;
  for (let i = 0; i <= columns; i++) {
    const t = 2 * i / columns - 1, a = 1.45 * t;
    const x = Math.sin(a), z = -Math.cos(a);
    const crest = .925 - .261 * Math.pow(Math.abs(t), 2.2);
    const tuck = 1 - .23 * Math.pow(t, 8);
    for (let k = 0; k <= rings; k++) {
      const phi = k * 2 * Math.PI / rings;
      // A rounded rectangular section gives the padded field flat faces
      // and a smaller turning radius along the stitched edge.
      const soften = n => Math.sign(n) * Math.pow(Math.abs(n), .61);
      const h = .5 + .5 * soften(Math.cos(phi));
      const depth = .09 * tuck * soften(Math.sin(phi));
      const y = .347 + (crest - .347) * h;
      // The eight stitched sections compress the padding at their joins.
      const fold = (.5 - .5 * Math.cos(Math.PI * i / 2)) ** 2;
      const pad = .016 * fold * Math.sin(Math.PI * h);
      const radius = .287 + depth + .031 * h + Math.sign(depth) * pad;
      const v = new THREE.Vector3(x * radius, y, z * radius + .015);
      positions.push(v.x, v.y, v.z);
      if (k === 1) rim.push(v);
      uv.push(1.92 * i / columns, k / rings * 2.4);
      if (i < columns && k < rings) {
        const n = i * (rings + 1) + k, m = n + rings + 1;
        faces.push(n, m, n + 1, m, m + 1, n + 1);
      }
    }
  }
  const back = new THREE.BufferGeometry();
  back.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  back.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  back.setIndex(faces);
  back.computeVertexNormals();
  const seam = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rim), columns, .005, 5);
  const profile = [[.001, -.262], [.061, -.247], [.083, -.15], [.077, .122],
    [.081, .209], [.078, .237], [.063, .257], [.042, .266], [.001, .271]];
  const roll = new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r, z)), 16);
  roll.rotateX(Math.PI / 2);
  back.userData.lobbyBounds = true;
  roll.userData.lobbyBounds = true;
  seam.userData.skipLobbyImage = true;
  return { back, seam, roll };
}

// All chairs share one material. Displace the three leather scans together,
// keeping the pores registered and making worn arms a little more polished.
// Install after the general hall lighting so both patches reach the program.
export function finishLeather(m) {
  const light = m.onBeforeCompile;
  m.customProgramCacheKey = () => 'lobby-leather-v1';
  m.onBeforeCompile = shader => {
    light(shader);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
      varying float vWear;`).replace('#include <uv_vertex>', `#include <uv_vertex>
      vWear = .5;
      #ifdef USE_INSTANCING
        vec2 cut = fract(instanceMatrix[3].xz * vec2(.717, .419));
        vWear = cut.x;
        // Avoid repeating wear and grain scale on adjacent chairs.
        if (cut.y < .47) {
          vMapUv *= .84;
          vNormalMapUv *= .84;
          vRoughnessMapUv *= .84;
        }
        vMapUv += cut;
        vNormalMapUv += cut;
        vRoughnessMapUv += cut;
      #endif`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      varying float vWear;`).replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = clamp(roughnessFactor + .22 * vWear, .31, .83);`);
  };
}

// Full-height pleats gather under a tie at waist level and flare towards
// the pelmet. The hem hangs just above the window's sill.
export function curtainTie(phase) {
  return 1.22 + .174 * Math.sin(phase * 1.45);
}

export function loungeCurtain(side, phase) {
  const tie = curtainTie(phase), slack = Math.cos(.81 * phase);
  const pleats = 5 + Math.round(1.09 + Math.sin(phase));
  const g = new THREE.PlaneGeometry(1, 1, 60, 24);
  const { position, uv } = g.attributes, colours = [];
  for (let i = 0; i < position.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    const y = .016 + 3.91 * v;
    const pinch = Math.exp(-((y - tie) ** 2) * 3.2);
    const spread = .41 + (.34 + .15*v + .115*slack) * (1 - pinch);
    const wave = 2 * pleats * Math.PI * u + 1.2 * Math.sin(phase + v * 3.6 + 4.37 * u) + .41 * Math.sin(11*u + phase);
    const pleat = Math.sin(wave) * (.89 + .11 * Math.cos(v * 4 + phase));
    const depth = (.119 - .055 * pinch) * pleat + .038 * Math.sin(v * 5) + .03;
    const z = (u - .5) * spread - side * (.155 + .14*slack) * (1. - pinch);
    const value = (.70 + .29 * pleat) * (1 - .64 * v ** 13) * (1 - .35 * pinch);
    colours.push(value, value, value);
    position.setXYZ(i, -depth, y + .028 * (1 + pleat) * (1-v)**9, z + side * .061 * Math.sin(8*v + phase) * (1 - pinch));
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  g.computeVertexNormals();
  g.userData.lobbyBounds = true;
  return g;
}
