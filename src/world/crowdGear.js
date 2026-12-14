// The near and instanced walkers wear exactly the same three pieces. Make
// each once in centimetres relative to the neck, +Z forward. Local colour
// describes the seams, webbing and occlusion. Each wearer supplies the dye.
import * as THREE from 'three';

function cloth() {
  const positions = [],
    colors = [],
    texcoords = [],
    index = [];
  function rings(sides, rows, section) {
    const base = positions.length / 3;
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < sides; i++) {
        const a = (i * 2 * Math.PI) / sides;
        const [x, y, z, shade] = section(j, Math.sin(a), Math.cos(a), a);
        positions.push(x, y, z);
        texcoords.push((x + 0.61 * z) / 12, (y + 0.34 * z - 0.11 * x) / 12);
        colors.push(shade, shade, shade);
        if (!j) continue;
        const p = base + (j - 1) * sides + i,
          q = base + (j - 1) * sides + ((i + 1) % sides);
        index.push(p, q, p + sides, p + sides, q, q + sides);
      }
    }
  }
  // Flattened cloth tape. The broad face follows the shoulders, then turns
  // toward the viewer on the chest. Both ends are sewn into the bag.
  function strap(points, width, shade) {
    const path = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    const rows = points.length + 2;
    const centres = path.getPoints(rows),
      tangents = centres.map((_, i) => path.getTangent(i / rows));
    const side = new THREE.Vector3(),
      normal = new THREE.Vector3();
    rings(6, rows + 1, (j, s, c) => {
      const t = tangents[j],
        p = centres[j];
      side.set(1, 0, 0).addScaledVector(t, -t.x).normalize();
      normal.crossVectors(side, t);
      const w = width * s,
        d = 0.44 * c;
      return [
        p.x + w * side.x + d * normal.x,
        p.y + w * side.y + d * normal.y,
        p.z + w * side.z + d * normal.z,
        shade * (0.64 + 0.36 * Math.abs(c)),
      ];
    });
  }
  function finish() {
    const g = new THREE.BufferGeometry();
    g.setIndex(index);
    g.setAttribute('uv', new THREE.Float32BufferAttribute(texcoords, 2));
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.computeVertexNormals();
    return g;
  }
  return { rings, strap, finish };
}

function scarf() {
  const { rings, finish } = cloth();
  // The folded wrap dips over the sternum, well below the chin. Two rolls
  // with a darker narrow valley in between, a tucked end over the chest.
  const courses = [
    [-7.5, 6, 0.55],
    [-7, 10, 0.67],
    [-5.1, 12, 0.91],
    [-2.8, 11.7, 0.87],
    [-2.3, 10.4, 0.49],
    [-1.2, 11.5, 0.81],
    [1.1, 10.9, 1],
    [2, 9, 0.83],
    [1, 6, 0.52],
    [-7.5, 6, 0.55],
  ];
  rings(20, courses.length, (i, s, c, a) => {
    const [h, r, t] = courses[i],
      fold = 0.48 * Math.sin(4 * a + 0.25 * i);
    const front = Math.max(0, c),
      d = 0.69 + 0.53 * front;
    return [
      (r + fold) * s * (0.74 + 0.26 * front),
      h - front * 2.3 + s * (i * 0.35 - 0.82),
      (r + fold) * c * d + 0.4,
      t * (0.94 + 0.09 * Math.cos(a * 5 + i * 0.38)),
    ];
  });
  const ends = [
    [-24, 0.5, 0.44],
    [-23.6, 3.4, 0.78],
    [-22.5, 3.7, 0.62],
    [-21.8, 3.8, 0.87],
    [-15, 3.5, 0.87],
    [-9, 4, 0.77],
    [-5.5, 3.3, 0.49],
    [-3.4, 0.5, 0.42],
  ];
  rings(12, ends.length, (i, s, c, a) => {
    const [h, w, t] = ends[i],
      d = Math.min(1, -h / 20);
    return [
      2.8 + s * w + 0.9 * Math.sin(h * 0.21),
      h + s * 0.75,
      10.6 + 5.4 * d + c * 1.12 + 0.5 * Math.sin(3 * a + d),
      t * (0.81 + 0.19 * Math.cos(4 * a)),
    ];
  });
  // The shorter end is folded behind the long one.
  rings(10, ends.length, (i, s, c, a) => {
    const [h, w, t] = ends[i],
      d = Math.min(1, -h / 20);
    return [-1 - 2 * d + s * w, h * 0.81 - 0.5 - s * 0.9, 10 + 5 * d + c * 1.19 + 0.36 * Math.sin(3 * a), t * 0.78];
  });
  return finish();
}

// Sections of a softly bulging canvas bag. The zipper, flap and pocket are
// separate sections of the same indexed mesh, with darker piping.
function bag(pack) {
  const { rings, strap, finish } = cloth();
  const corner = (x) => Math.sign(x) * Math.pow(Math.abs(x), 0.54);
  function pocket(x, y, z, w, h, d, shade) {
    const rows = [
      [-1, 0.03, 0.44],
      [-0.97, 0.78, 0.55],
      [-0.83, 0.96, 0.79],
      [-0.37, 1, 0.87],
      [0, 1, 0.91],
      [0.31, 0.98, 0.79],
      [0.58, 0.94, 0.73],
      [0.62, 0.86, 0.21],
      [0.68, 0.94, 0.59],
      [0.76, 0.91, 1],
      [0.94, 0.67, 0.92],
      [1, 0.03, 0.7],
    ];
    rings(12, rows.length, (i, s, c, a) => {
      const [dy, r, t] = rows[i],
        warp = Math.sin(a * 4 + dy * 3);
      const k = r * (1 + 0.04 * warp + 0.032 * Math.sin(a * 7 + dy * 9) - 0.064 * dy);
      const dx = w * k * corner(s),
        dz = d * k * corner(c);
      return [
        x + dx + (pack ? 0 : 0.48 * dz),
        y + h * (dy + 0.038 * warp),
        z + dz - (pack ? 0 : 0.48 * dx),
        t * shade * (0.92 + 0.13 * warp),
      ];
    });
  }
  if (pack) {
    pocket(0, -27, -16, 14.4, 19, 7.4, 1);
    pocket(0, -34, -22.9, 11, 8.3, 3, 0.76);
    strap(
      [
        [6, -28, -26],
        [6.4, -30, -26.5],
        [6.9, -32, -26.3],
      ],
      0.65,
      0.27,
    );
    for (const s of [-1, 1])
      strap(
        [
          [s * 8, -11, -15],
          [s * 10, -2, -7],
          [s * 10, 0, 0],
          [s * 10, -4, 8],
          [s * 11, -15, 12.6],
          [s * 13, -28, 11.5],
          [s * 16, -35, 5],
          [s * 16, -38, -5],
          [s * 12, -40, -14],
        ],
        2.3,
        0.67,
      );
    strap(
      [
        [-4, -11, -18],
        [-2, -5, -17],
        [2, -5, -17],
        [4, -11, -18],
      ],
      1,
      0.59,
    );
  } else {
    pocket(10, -52, 17.8, 9.8, 7.9, 4.8, 1);
    pocket(12, -54, 21.9, 7.8, 4, 2, 0.72);
    strap(
      [
        [17, -46, 14],
        [18, -41, 5],
        [16, -37, -5],
        [-2, -20, -12.6],
        [-9, -4, -10.6],
        [-10, 0, 1],
        [-9, -6, 10],
        [-6, -16, 15.5],
        [-2, -27, 16.7],
        [0, -37, 18.3],
        [3, -47, 21],
      ],
      1.55,
      0.67,
    );
  }
  return finish();
}
let shapes;
function garments() {
  return (shapes ||= { scarf: scarf(), backpack: bag(true), cross: bag(false) });
}
// One linear, mip-filtered cloth weave shared by every piece. Its average
// brightness is constant when threads become smaller than a pixel.
let weave;
function fabric() {
  if (!weave) {
    const n = 64,
      data = new Uint8Array(n * n * 4);
    let seed = 216;
    for (let i = 0; i < n * n; i++) {
      seed = Math.imul(1664525, seed) + 1013904223;
      const twill = ((i + 2 * Math.floor(i / n)) & 7) < 3;
      const shade = 175 + (seed >>> 26) + (twill ? 17 : 0);
      data.fill(shade, i * 4, i * 4 + 3);
      data[i * 4 + 3] = 255;
    }
    weave = new THREE.DataTexture(data, n, n);
    weave.magFilter = THREE.LinearFilter;
    weave.minFilter = THREE.LinearMipmapLinearFilter;
    weave.wrapS = weave.wrapT = THREE.RepeatWrapping;
    weave.generateMipmaps = true;
    weave.needsUpdate = true;
  }
  return new THREE.MeshStandardMaterial({ map: weave, vertexColors: true, roughness: 0.89 });
}

// Rocketbox's bind pose is Z-up and faces -Y. Anchor to Spine2, not the
// swivelling head. Use the *bind* measurements, never the random idle pose
// of the first person pulled from the pool. The cloth follows the same
// chest matrix in both tiers, including the baked walk cycle interpolation.
export function fitGear(body) {
  if (!body) return null;
  const { bones, boneInverses } = body.skeleton;
  const chest = bones.findIndex((b) => b.name === 'Bip01_Spine2');
  const neck = bones.findIndex((b) => b.name === 'Bip01_Neck');
  if (chest < 0 || neck < 0) return null;
  const origin = new THREE.Vector3().setFromMatrixPosition(boneInverses[neck].clone().invert());
  const k = THREE.MathUtils.clamp(origin.z / 152, 0.52, 1.12);
  const geo = body.geometry,
    p = geo.attributes.position;
  if (!geo.index) return null;
  let front = 0,
    back = 0;
  for (const i of geo.index.array) {
    const h = (origin.z - p.getZ(i)) / k;
    if (Math.abs(p.getX(i) - origin.x) > 11 * k || h < 10 || h > 29) continue;
    const d = (origin.y - p.getY(i)) / k;
    front = Math.max(front, d);
    back = Math.min(back, d);
  }
  origin.y -= k * THREE.MathUtils.clamp((front + back) * 0.5 - 1.5, -2, 5);
  const depth = THREE.MathUtils.clamp((front - back) / 27, 0.91, 1.15);
  const bind = new THREE.Matrix4()
    .makeRotationX(Math.PI / 2)
    .scale(new THREE.Vector3(k, k, k * depth))
    .setPosition(origin);
  return { chest, bind };
}

export function attachGear(person, kit) {
  let body;
  person.root.traverse((o) => {
    if (o.isSkinnedMesh && /_body$/i.test(o.material.name)) body = o;
  });
  const fit = fitGear(body);
  if (!fit) return;
  const bone = body.skeleton.bones[fit.chest];
  for (const [key, g] of Object.entries(garments())) {
    const mat = fabric(),
      obj = new THREE.Mesh(g, mat);
    obj.matrix.multiplyMatrices(body.skeleton.boneInverses[fit.chest], fit.bind);
    obj.matrix.decompose(obj.position, obj.quaternion, obj.scale);
    obj.name = key;
    obj.visible = false;
    bone.add(obj);
    kit[key] = { obj, mat };
  }
}

export function instancedGear(group, max) {
  // The incoming and outgoing tiers can overlap for a few frames.
  const capacity = 2 * max;
  const batches = {};
  const mat = fabric();
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'attribute float garmentFade; varying float clothFade;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nclothFade = garmentFade;');
    shader.fragmentShader =
      'varying float clothFade;\n' +
      shader.fragmentShader.replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
        if (clothFade < .999 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715)))) >= clothFade) discard;`,
      );
  };
  for (const [name, src] of Object.entries(garments())) {
    const g = new THREE.BufferGeometry().setIndex(src.index);
    for (const key of Object.keys(src.attributes)) g.setAttribute(key, src.attributes[key]);
    const fade = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('garmentFade', fade);
    const mesh = new THREE.InstancedMesh(g, mat, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.name = 'crowd-mid-' + name;
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.count = 0;
    group.add(mesh);
    batches[name] = { mesh, fade };
  }
  const all = Object.values(batches),
    pose = new THREE.Matrix4(),
    placed = new THREE.Matrix4(),
    tint = new THREE.Color();
  function upload(attr, count) {
    attr.clearUpdateRanges();
    attr.addUpdateRange(0, count * attr.itemSize);
    attr.needsUpdate = true;
  }
  function push(name, color, alpha) {
    const { mesh, fade } = batches[name];
    if (mesh.count >= capacity) return;
    const i = mesh.count++;
    mesh.setMatrixAt(i, placed);
    mesh.setColorAt(i, tint.fromArray(color));
    fade.setX(i, alpha);
  }
  return {
    begin() {
      for (const b of all) b.mesh.count = 0;
    },
    dress(R, i, acc) {
      const fit = R.gear;
      if (!fit || !acc || !(acc.bag || acc.scarf)) return;
      const { data, width } = R.b.texture.image,
        a = R.iAnim.array,
        f = i * 4;
      const j = (a[f] * width + fit.chest * 3) * 4,
        k = (a[f + 1] * width + fit.chest * 3) * 4,
        t = a[f + 2];
      // CPU reads the same twelve floats per bone as crowdMid's cmBone.
      // No GPU readback, per-person mixer or extra draws per avatar.
      for (let u = 0; u < 12; u++) pose.elements[(u % 4) * 4 + (u >> 2)] = data[j + u] * (1 - t) + data[k + u] * t;
      placed
        .fromArray(R.iMat.array, i * 16)
        .multiply(pose)
        .multiply(fit.bind);
      if (acc.scarf) push('scarf', acc.scarf, a[f + 3]);
      if (acc.bag) push(acc.bag, acc.bagColor, a[f + 3]);
    },
    end() {
      for (const { mesh, fade } of all) {
        mesh.visible = mesh.count > 0;
        if (!mesh.count) continue;
        upload(mesh.instanceMatrix, mesh.count);
        upload(mesh.instanceColor, mesh.count);
        upload(fade, mesh.count);
      }
    },
  };
}
