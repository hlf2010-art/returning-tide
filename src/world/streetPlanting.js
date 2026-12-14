import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { L } from './layout.js';
import { rng } from './canvas.js';

// Each card samples a single scanned leaf. Cover the tips of the clipped
// shrubs, keeping a dense core so a missed atlas request leaves no holes.
export function streetLeaves(batch, seed) {
  const r = rng(seed), pos = [], uv = [], rgb = [];
  const n = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  function leaf(x, y, z, size, nx, ny, nz, angle, shade) {
    n.set(nx, ny, nz).normalize();
    a.set(0, 0, 1).cross(n).normalize().applyAxisAngle(n, angle).multiplyScalar(size * .5);
    b.crossVectors(n, a);
    const u = Math.floor(r() * 3), v = Math.floor(r() * 3);
    for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
      pos.push(x + a.x * s + b.x * t, y + a.y * s + b.y * t, z + a.z * s + b.z * t);
      uv.push((u + .5 + .49 * s) / 3, (v + .5 + .49 * t) / 3);
      const tone = shade * (1 + .16 * t);
      rgb.push(tone, tone, tone);
    }
  }
  return {
    fallen(x, y, z, size) {
      leaf(x, y, z, size, 0, 1, 0, r() * 6.28, .46 + r() * .36);
    },
    shrub(core, x, y, z) {
      const rad = .34 + r() * .205, height = .66 + .4 * r(), spread = .91 + .29 * r();
      const near = z > L.zNorth - 24 && z < L.zSouth + 24;
      const g = new THREE.IcosahedronGeometry(rad, near ? 1 : 0), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const u = p.getX(i), v = p.getY(i), w = p.getZ(i);
        const k = 1 + .094 * Math.sin(u * 31 + v * 17 + w * 27 + z);
        p.setXYZ(i, k * u, height * k * v, spread * k * w);
      }
      g.computeVertexNormals();
      core.add(g, { x, y, z });
      if (!near) return;
      for (let j = 0; j < 46; j++) {
        const az = r() * 6.28, h = r() * 1.35 - .35, d = Math.sqrt(1 - h * h);
        const dx = d * Math.cos(az), dz = d * Math.sin(az), distance = rad * (1 + .10 * r());
        leaf(x + dx * distance, y + height * h * distance, z + spread * dz * distance, .095 + .056 * r(),
          dx, h + .28 * r(), dz, az * 4, .54 + r() * .45);
      }
    },
    edge(x, y, z0, z1) {
      for (let z = Math.max(z0, L.zNorth - 12); z < Math.min(z1, L.zSouth + 12); z += .07 + .13 * r()) {
        leaf(x + .07 * (r() - .5), y + .084 * (r() - .5), z, .082 + .07 * r(),
          r() - .5, .24 + .58 * r(), r() - .5, r() * 6.28, .5 + .42 * r());
      }
    },
    // Round the sheared corners of the hedge and let new shoots extend
    // past all four sides, including the end facing an approaching player.
    bed(core, x, y, z, w, d) {
      const h = .38;
      const g = new RoundedBoxGeometry(w, h, d, 2, .105);
      const { position: p, uv } = g.attributes;
      for (let i = 0; i < p.count; i++) {
        const a = p.getX(i), b = p.getY(i), c = p.getZ(i);
        const taper = THREE.MathUtils.smoothstep(b, -.19, .08);
        const height = Math.sin(8*a + 4*c + z) * .024 + Math.sin(11*c - 3*a) * .017;
        p.setY(i, b + taper * height);
        // Each box face has its own UV island. Keep leaf sizes in metres.
        const face = Math.floor(i * 6 / p.count);
        uv.setXY(i, uv.getX(i) * (face < 2 ? d : w), uv.getY(i) * (face === 2 || face === 3 ? d : h));
      }
      core.add(g, { x, y: y + h / 2, z });
      for (const side of [-1, 1]) {
        for (const end of [false, true]) {
          const half = (end ? w : d) / 2;
          for (let t = .10 - half; t < half - .10; t += .044 + .061*r()) {
            const a = end ? t : side * w / 2, b = end ? side * d / 2 : t;
            const u = .04*r() - .008;
            for (let k = 0; k < 3; k++) {
              const reach = k === 2 ? -.11 * r() : u;
              const tip = k === 2 ? h + .053*r() : .06 + .22*r();
              leaf(x + a + (end ? 0 : side*reach), y + tip, z + b + (end ? side*reach : 0),
                .095 + .066*r(), end ? r()-.5 : side, k === 2 ? 1.65 : r(), end ? side : r()-.5,
                r()*6.28, (.41 + .41 * r()) * (.6 + tip));
            }
          }
        }
      }
    },
    finish() {
      if (!pos.length) return;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geometry.computeVertexNormals();
      batch.push(geometry);
      batch.list.at(-1).setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
    },
  };
}

// A row of identical containers needn't have identical plants. Vary the
// mound, blossom colour and distribution per instance, leaving every vertex
// below the soil line (including the chain) untouched. Share the deformation
// with the depth pass so shadows follow the flower heads.
export function planterFinish() {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .73, metalness: .06 });
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  material.onBeforeCompile = depth.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
      vec3 seed = fract(dot(instanceMatrix[3].xz, vec2(.87,1.)) * vec3(.1586, .2361, .6149));
      if (position.y > 1.09) {
        float h = smoothstep(1.09, 1.36, position.y);
        float wave = sin(position.z * (5. + seed.y * 6.) + seed.x * 6.28);
        float cluster = cos(position.x * 12. + position.z * 7. + seed.z * 6.28);
        transformed.y += h * (.134 * (seed.y - .5) + .082 * wave + .031 * cluster);
        transformed.x += h * (.092 * (seed.z - .5) + .024 * wave);
        transformed.z += h * (.099 * (seed.x - .5) + .028 * cluster);
        #ifdef USE_COLOR
          if (vColor.r > vColor.g * 2.0) {
            float bloom = smoothstep(.32, .58, seed.x + wave * .39 + cluster * .21);
            vec3 petal = mix(vec3(.51,.017,.044),vec3(.87,.34,.41),seed.z);
            petal = mix(petal, vec3(.86,.65,.53), smoothstep(.69,1.,seed.z));
            vColor.rgb = mix(vec3(.045,.09,.027), petal * (.5 + .7 * h), bloom);
          } else {
            vColor.rgb *= (.44 + .64 * h) * (.93 + .37 * cluster + .32 * seed.y);
          }
        #endif
      } else {
        #ifdef USE_COLOR
          float runoff = sin(46. * position.z + seed.z * 6.28);
          float stain = (.66 + .21 * seed.x) + .11 * runoff * (1. - smoothstep(.1, .87, position.y));
          vColor.rgb *= stain * (.56 + .44 * smoothstep(.09,.8,position.y));
        #endif
      }
      #endif`);
  };
  return { material, depth };
}
