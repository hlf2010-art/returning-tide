// Ambient traffic on the Huangpu. Each vessel is one batch, including the
// wheelhouse, navigation equipment, rubbing strakes and recessed glazing.
import * as THREE from 'three';
import { Batch } from './geo.js';
import { TOD } from './dayNight.js';
import { SKY, REFLECT_LAYER } from './sky.js';
import { L } from './layout.js';

const STEEL = 0x384549, NAVY = 0x193347, OXIDE = 0x773f2d, GREY = 0x98a09b;
const IVORY = 0xd4d1c5, RUBBER = 0x181e22, ROPE = 0xb88d61, GLASS = 0x2e3c49;
const TRIM = 0xc6c0b4, GOLD = 0xb68547, TARPAULIN = 0x365d54, RED = 0xca331c;

const fittings = new THREE.BoxGeometry().toNonIndexed();
const lifeRing = new THREE.TorusGeometry(0.36, 0.093, 5, 12).toNonIndexed();

function shipMaterial() {
  return new THREE.ShaderMaterial({
    fog: true, vertexColors: true,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      sunDir: SKY.sunDir, cover: SKY.cover, ambient: TOD.amb, lamps: TOD.lamps,
      showA: { value: new THREE.Color() }, showB: { value: new THREE.Color() },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      uniform vec3 sunDir;
      uniform float ambient, cover;
      attribute float flood;
      varying vec3 vPaint, vLocal;
      varying float vChannel, vHeight, vGlint;
      void main() {
        vLocal = position;
        vChannel = flood;
        vHeight = uv.y;
        vec3 N = mat3(modelMatrix) * normal;
        float direct = max(0., dot(N, sunDir)) * (1. - cover);
        float sky = 0.35 + 0.23 * N.y + 0.06 * N.z;
        float ao = mix(0.38, 1., smoothstep(0., 1.85, position.y));
        vPaint = color * ambient * ao * (sky * vec3(0.83, 0.92, 1.) + direct * vec3(0.85, 0.75, 0.6));
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.);
        vec3 V = normalize(cameraPosition - (modelMatrix * vec4(position, 1.)).xyz);
        float glancing = pow(1. - max(0., dot(V, N)), 4.);
        float highlight = pow(max(dot(reflect(-V, N), sunDir), 0.), 64.);
        vGlint = ambient * (glancing * 0.13 + highlight * (1. - cover) * 0.45);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      varying vec3 vPaint, vLocal;
      varying float vChannel, vHeight, vGlint;
      uniform float lamps, ambient;
      uniform vec3 showA, showB;
      void main() {
        float bay = floor(vLocal.z * 0.73) + floor(vLocal.y * 0.35) * 7.;
        float shade = fract(sin(bay * 12.7) * 3872.);
        float streak = fract(sin(floor(vLocal.z * 6.3) * 3.8) * 237.);
        vec3 col = vPaint * (0.89 + 0.09 * shade + 0.09 * streak) + 0.2 * vGlint;
        if (vLocal.y < 1.7) {
          // Waterline grime and vertical weathering below the rubbing strake.
          float wet = 1. - smoothstep(0., 0.58 + 0.24 * streak, vLocal.y);
          col = mix(col, vec3(0.047, 0.023, 0.013) * ambient, wet * 0.78);
          col *= 0.64 + 0.36 * smoothstep(0., 1.8, 1.7 - vLocal.y + streak);
        }
        if (vChannel > 1.5) {
          col += lamps * (vChannel > 2.5 ? showB : showA);
        } else if (vChannel > 0.5) {
          // Glass catches the sky at an angle. The brow shadows its top.
          float blind = smoothstep(0.32, 0.63, shade);
          col *= 0.41 + shade + 0.32 * blind;
          col += vec3(0.56, 0.72, 0.81) * (0.047 * vHeight * ambient + vGlint);
          col += lamps * vec3(1.25, 0.73, 0.36) * (0.09 + 0.86 * shade);
          col *= 1. - 0.64 * smoothstep(0.74, 1., vHeight);
        } else {
          col *= 0.78 + 0.22 * smoothstep(0., 0.6, vHeight);
        }
        gl_FragColor = vec4(col, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

// Deform the whole cross-section together, preserving creases at the gunwale.
// The keel stays underwater even at the highest point of the swell.
function hullSection(batch, len, width, y, height, paint, cruise) {
  const g = new THREE.BoxGeometry(width, height, len, 1, 1, 20);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i) / len;
    const bow = THREE.MathUtils.smoothstep(-z, cruise ? 0.27 : 0.32, 0.51);
    const aft = THREE.MathUtils.smoothstep(z, 0.36, 0.5);
    const h = y + p.getY(i) + height / 2;
    const beam = 1 - (cruise ? 0.96 : 0.77) * bow - 0.24 * aft;
    p.setXYZ(i, p.getX(i) * beam * (0.9 + 0.045 * h),
      h + bow * 0.46, z * len + (2 - h) * (0.94 * bow - 0.33 * aft));
  }
  g.computeVertexNormals();
  batch.push(g, paint);
}

function vessel({ len, width, decks, kind, speed, x, z }, material) {
  const shell = new Batch(), cruise = kind === 'cruise', tall = decks === 3;
  const ferry = cruise && len < 42;
  const box = (paint, y, pos, w, h, d, cx = 0) => shell.add(fittings, {
    x: cx, y: y + h / 2, z: pos, sx: w, sy: h, sz: d, flood: paint,
  });
  const deck = cruise ? 1.89 : 1.32;
  const paint = [STEEL, OXIDE, NAVY, TARPAULIN][len % 4];
  const finish = cruise ? (tall ? IVORY : ferry ? OXIDE : NAVY) : paint;
  hullSection(shell, len, width, -1, deck + 1, finish, cruise);
  hullSection(shell, len, width + 0.22, deck - 0.28, 0.24, RUBBER, cruise);
  hullSection(shell, len, width + 0.05, deck, 0.18, cruise ? TRIM : OXIDE, cruise);
  for (const side of [-1, 1]) {
    for (let i = -len * 0.24; i < len * 0.32; i += cruise ? 5.6 : 4.5) {
      shell.cyl(side * width * 0.5, deck - 0.99, i, 0.23, 0.22, 1.05, 6, { flood: RUBBER });
    }
  }
  // A projecting brow and slanted wraparound glass on each deck.
  function cabin(y, pos, w, d, wheelhouse) {
    const height = wheelhouse ? 2.03 : 2.58;
    const base = wheelhouse ? GREY : tall ? 0xb58752 : IVORY;
    box(base, y, pos, w, 0.68, d);
    const glass = new THREE.BoxGeometry(w - 0.1, height - 0.84, d - 0.12);
    const p = glass.attributes.position;
    for (let i = 0; i < p.count; i++) {
      p.setZ(i, p.getZ(i) + (p.getY(i) * (wheelhouse ? -0.36 : 0.32)));
    }
    glass.computeVertexNormals();
    glass.translate(0, y + 0.68 + (height - 0.84) / 2, pos);
    shell.push(glass, GLASS);
    box(STEEL, y + height - 0.16, pos, w + 0.39, 0.16, d + 0.7);
    box(cruise ? TRIM : GREY, y + height, pos, w + 0.68, 0.21, d + 1.25);
    for (const side of [-1, 1]) {
      const bay = tall ? 1.68 : ferry ? 2.04 : 3.17;
      for (let j = -d / 2 + 0.34, k = 0; j < d / 2; j += bay, k++) {
        const post = k % (tall ? 2 : 3) === 0;
        box(post ? base : STEEL, y + 0.5, pos + j, 0.16, height - 0.54, post ? (tall ? .46 : .29) : .13, side * w * 0.5);
      }
    }
    return y + height + 0.21;
  }

  let y = deck + 0.18;
  const bridge = len * (ferry ? -.285 : cruise ? -0.195 : 0.34);
  if (cruise) {
    box(tall ? NAVY : GOLD, y, 0, width * 0.95, 0.28, len * 0.74);
    for (let i = 0; i < decks; i++) {
      // The low tour boat steps back to a short forward saloon. The
      // open section behind it is shaded by the aft awning below.
      const open = !tall && !ferry && i === 1;
      const w = width - 1.72 - 0.36 * i, d = len * (open ? .407 : ferry ? .76 : .72 - i * .092);
      const pos = len * (open ? -.094 : ferry ? .02 : .04 - i * .036);
      y = cabin(y + (i ? 0 : 0.28), pos, w, d, false);
      for (const side of [-1, 1]) {
        const x = side * (w * 0.5 + 0.21);
        box(ROPE, y + 0.85, pos, 0.14, 0.11, d + 0.5, x);
        box(GREY, y + 0.39, pos, 0.09, 0.09, d + 0.5, x);
        for (let j = -d / 2; j <= d / 2; j += 2.82) box(GREY, y, pos + j, 0.09, 0.91, 0.1, x);
        if (i === 0) for (const z of [pos - d * 0.33, pos + d * 0.33]) {
          shell.add(lifeRing, { x: x + side * 0.14, y: y + 0.47, z, ry: Math.PI / 2, flood: RED });
        }
      }
    }
    // Bow guard rails follow the narrowing forecastle.
    for (const side of [-1, 1]) {
      const x = width * side;
      box(STEEL, deck + 0.35, -len * 0.41, 0.33, 0.41, 0.4, x * 0.15);
      for (let i = 0; i < 4; i++) {
        const z = len * (-0.35 - 0.036 * i);
        const railX = x * (0.35 - i * 0.092);
        const railY = deck + 0.29 + i * 0.11;
        box(GREY, railY, z, 0.1, 0.78, 0.1, railX);
        if (i < 3) shell.add(fittings, {
          x: railX - x * 0.046, y: railY + 0.83, z: z - len * 0.018,
          sx: 0.12, sy: 0.12, sz: Math.hypot(x * 0.092, len * 0.036),
          ry: Math.atan2(x * 0.092, len * 0.036), flood: GREY,
        });
      }
    }
    // Exhaust funnel and sun canopy over the open afterdeck.
    box(tall ? OXIDE : NAVY, y, 1.7, 2.15, 1.72, 2.85);
    box(STEEL, y + 1.72, 1.7, 2.31, 0.45, 2.98);
    if (tall) {
      // A covered observation lounge, curved eaves and twin stacks.
      for (const side of [-1,1]) {
        for (let i = 0; i < 6; ++i) box(OXIDE, y, -11 + i * 4.7, .18, 2.1, .22, side * 3.1);
        shell.cyl(side * 2.3, y, 7, .67, .83, 3.95, 10, { flood: OXIDE });
        shell.cyl(side * 2.3, y + 3.95, 7, .72, .72, .41, 10, { flood: STEEL });
      }
      for (let i = -5; i <= 5; i++) {
        box(0x673626, y + 2.48 - i*i*.022, .6, .8, .32, 26.5 + i*i*.07, i*.75);
      }
    } else if (ferry) {
      // The low commuter ferry has an open boarding deck, a long sun
      // shelter and two brightly painted life-raft cradles.
      for (const side of [-1,1]) {
        for (let i = 0; i < 8; ++i) box(STEEL, y, -7 + i * 3, .16, 2.15, .16, side * 3);
        box(0xd15416, y+.3, -10.3, .95, .62, 2.45, side * 2.7);
      }
      box(0x176959, y+2.15, 3.5, 7.3, .46, 22.4);
    } else {
      const terrace = y - 2.79;
      box(IVORY, terrace + 2.36, 10.7, 6.8, .23, 10.6);
      for (const side of [-1, 1]) {
        for (const offset of [-4.8, 0, 4.8]) {
          box(STEEL, terrace, 10.7 + offset, .17, 2.37, .17, side * 3);
        }
        for (let j = 0; j < 4; j++) box(NAVY, terrace, 6.6 + j * 2.36, 1.3, .94, .68, side * 2);
        // Inclined strakes sweep back from the forward window line.
        for (let j = 0; j < 3; ++j) shell.add(fittings, {
          x: side * 4.07, y: terrace + 1.3, z: -8.7 + j * 1.24,
          sx: .22, sy: 3.1, sz: .39, rx: .58, flood: IVORY,
        });
      }
    }
  } else {
    // Coaming, tarpaulins, transverse hold ribs and aft engine room.
    const cover = [GREY, TARPAULIN, STEEL, ROPE][Math.floor(len / 3) % 4];
    box(paint, y, -len * 0.06, width * 0.87, 1.09, len * 0.63);
    for (let i = 0; i < 7; i++) {
      const pos = (i * 0.09 - 0.33) * len;
      box(cover, y + 1.09, pos, width * 0.84, 0.46 + 0.12 * (i % 3), len * 0.088);
      box(paint, y + 1.09, pos - 0.041 * len, width * 0.87, 0.75, 0.18);
    }
    // Selected longer hulls carry short containers in irregular stacks.
    // Keep the hatches clear at the bow and forwards of the wheelhouse.
    if (len >= 62 && len % 3 !== 0) {
      const cargo = [0x7b3426, 0x285362, 0xa69e83, 0x853e2c, 0x3d5147];
      for (let j = 0; j < 4; j++) for (let row = -1; row <= 1; row++) {
        if ((j + row + len) % 5 === 0) continue;
        const centre = -len*.29 + 6.21*j, side = row * 2.52;
        const colour = cargo[(j*3 + row + len) % cargo.length];
        box(colour, y+1.81, centre, 2.44, 2.55, 6.06, side);
        if (row !== 0) {
          const face = side + row * 1.223;
          box(STEEL, y+1.84, centre, .05, .08, 6.02, face);
          for (const d of [-2.93,2.93]) box(ROPE, y+1.84, centre+d, .064, 2.43, .08, face);
        }
      }
    }
    box(len % 2 ? GREY : IVORY, y, bridge + 0.74, width * 0.73, 2.28, 7.65);
    for (const side of [-1, 1]) {
      const wall = side * width * 0.37;
      box(STEEL, y + 0.14, bridge - 2.15, 0.12, 1.79, 0.91, wall);
      box(STEEL, y + 2.18, bridge + 0.71, 0.43, 0.12, 7.95, wall);
      for (let i = 0; i < 4; i++) box(GLASS, y + 1.12, bridge - 0.65 + i * 1.16, 0.12, 0.6, 0.67, wall);
      shell.add(lifeRing, { x: wall + side * 0.09, y: y + 1.06, z: bridge + 3.7, ry: Math.PI / 2, flood: RED });
    }
    box(STEEL, y, bridge + 3.66, 1.75, 5.25, 1.43);
    box(RED, y + 4.4, bridge + 3.66, 1.82, 0.5, 1.47);
    y += 2.28;
  }
  y = cabin(y, bridge, width * 0.53, 4.83, true);
  shell.cyl(0, y, bridge, 0.08, 0.24, 3.32, 6, { flood: GREY });
  box(STEEL, y + 1.84, bridge, 2.62, 0.18, 0.18);
  box(IVORY, y + 2.86, bridge, 0.3, 0.27, 1.65);
  box(RED, y + 2.47, bridge + 0.62, 0.08, 0.65, 1.3);

  // Reuse Batch's per-piece flood attribute to carry paint and lamp channels.
  const boat = shell.mesh(material, kind);
  const { flood } = boat.geometry.attributes;
  const colors = new THREE.Uint8BufferAttribute(new Uint8Array(3 * flood.count), 3, true);
  const linear = new THREE.Color();
  let last;
  for (let i = 0; i < flood.count; i++) {
    const c = flood.getX(i);
    if (last !== c) linear.setHex(c);
    last = c;
    colors.setXYZ(i, linear.r, linear.g, linear.b);
    flood.setX(i, c === GLASS ? 1 : c === TRIM ? (tall ? 3 : 2) : 0);
  }
  boat.geometry.setAttribute('color', colors);
  boat.matrixAutoUpdate = true;
  boat.position.set(x, L.waterY, z);
  if (speed > 0) boat.rotation.y = Math.PI;
  boat.layers.enable(REFLECT_LAYER);
  return boat;
}

export function createTraffic(group, pulse) {
  const specs = [
    { x: pulse ? 226 : 210, z: 160, len: 46, width: 10, speed: -2.6, kind: 'cruise', decks: 2 },
    { x: 280, z: -120, len: 58, width: 11, speed: 2.0, kind: 'cruise', decks: 3 },
    { x: 360, z: 420, len: 40, width: 9, speed: -1.7, kind: 'cruise', decks: 1 },
    { x: 330, z: -260, len: 70, width: 12, speed: 3.4, kind: 'barge' },
    // The playable cruise turns through x=120 at both ends of its loop.
    // Keep the cargo lane outside its swept path, including the bow.
    { x: 242, z: -420, len: 58, width: 10.5, speed: 2.2, kind: 'barge' },
  ];
  if (pulse) {
    // Keep the eight schedules and move the inshore freighters clear of
    // both turns of the playable cruise (including its 22 m bow).
    const lanes = [
      [210, 3.2, -300, 65], [245, -2.6, 100, 55], [260, 2.8, 420, 72], [302, -3.4, -520, 54],
      [324, 2.2, -60, 68], [342, -2.9, 560, 56], [384, 3.0, 250, 62], [411, -2.4, -380, 58],
    ];
    specs.splice(3, 2, ...lanes.map(([x, speed, z, len]) => ({
      x, speed, z, len, width: len > 60 ? 11 : 9.6, kind: 'barge',
    })));
  }
  const wakes = specs.map(({ x, z, len, width, speed }) => new THREE.Vector4(x, z, Math.sign(speed) * len / 2, width / 2));
  const material = shipMaterial();
  const boats = specs.map((spec, i) => {
    const g = vessel(spec, material);
    group.add(g);
    // Distinct cruising and loaded speeds (roughly 5 to 9 knots).
    const pace = spec.kind === 'cruise' ? 1.54 : 1.33;
    return { g, speed: spec.speed * pace, wake: wakes[i] };
  });
  return {
    boats, wakes,
    update(t, dt, show) {
      material.uniforms.showA.value.setHSL((0.9 + show * 0.012) % 1, 0.85, 0.62).multiplyScalar(1.6);
      material.uniforms.showB.value.setHSL((0.5 + show * 0.009) % 1, 0.85, 0.6).multiplyScalar(1.6);
      for (const { g, speed, wake } of boats) {
        g.position.z += speed * dt;
        if (g.position.z > 700) g.position.z = -700; else if (g.position.z < -700) g.position.z = 700;
        wake.y = g.position.z;
        g.position.y = L.waterY + Math.sin(t * 0.79 + speed) * 0.06;
        g.rotation.x = 0.0034 * Math.cos(t * 0.63 + speed);
        g.rotation.z = 0.007 * Math.sin(t * 1.14 + speed);
      }
    },
  };
}
