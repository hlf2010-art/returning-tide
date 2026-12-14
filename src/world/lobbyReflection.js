// A second full render of the city is prohibitive. Reduce the *built* room
// to a single vertex-lit mesh for the floor's broad specular lobe. The
// radiance field is deliberately low frequency. Fine detail, bumps and
// roughness are evaluated by the stone shader at display resolution.
import * as THREE from 'three';
import { TOD } from './dayNight.js';

function reflectionGeometry(group, room, omit, local = false, glass = false) {
  const { min, max } = room.box, positions = [], colors = [], indices = [];
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), n = new THREE.Vector3();
  const bounds = new THREE.Box3(), base = new THREE.Color();
  group.updateWorldMatrix(true, true);
  const toLocal = local ? group.matrixWorld.clone().invert() : null;
  function stamp(g, mat) {
    if (g.userData.skipLobbyImage) return;
    if (!g.boundingBox) g.computeBoundingBox();
    bounds.copy(g.boundingBox).applyMatrix4(m);
    if (local) m.premultiply(toLocal);
    else if (bounds.min.x > max.x || bounds.max.x < min.x || bounds.min.z > max.z || bounds.max.z < min.z ||
        bounds.max.y <= min.y + 0.04) return;
    // Upholstery and turned fittings are well below a reflection texel.
    // Use their actual oriented extents, preserving the feet and seat gaps.
    if (g.userData.lobbyBounds || (g.type === 'RoundedBoxGeometry' && bounds.max.y < min.y + 1.8)) {
      const b = g.boundingBox;
      b.getSize(n); b.getCenter(p);
      m.multiply(new THREE.Matrix4().makeScale(n.x, n.y, n.z).setPosition(p));
      g = block;
    }
    const { position, normal } = g.attributes, offset = positions.length / 3;
    // A bright multiplier on a sign only lights the ink. Do not reflect a
    // glowing white rectangle the size of the entire dark signboard.
    const bulb = mat.isMeshBasicMaterial && mat.color.r > 1.04;
    // Different panes in the cast-glass fittings transmit different
    // amounts. Tie this variation to a fixture, never to the moving eye.
    const cell = bounds.min.x * 8.67 + bounds.min.z * 3.57;
    const lamp = !mat.map || mat.color.r >= 1.45 ? .91 + .35 * Math.sin(cell) : .24;
    base.copy(mat.color);
    if (mat.userData.lobbyAlbedo) base.copy(mat.userData.lobbyAlbedo);
    else if (mat.map && !bulb) base.multiplyScalar(0.44);
    // Small polished fittings pick up warm light from the ceiling.
    if (mat.metalness > .65 && !mat.map)
      base.multiplyScalar(1.9);
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i).applyMatrix4(m);
      positions.push(p.x, p.y, p.z);
      if (normal) n.fromBufferAttribute(normal, i).transformDirection(m);
      const power = bulb ? lamp : (0.38 + 0.18 * n.x + 0.2 * n.y) * Math.min(1, 0.35 + (p.y - min.y));
      colors.push(base.r * power, base.g * power, base.b * power);
    }
    if (g.index) for (const i of g.index.array) indices.push(offset + i);
    else for (let i = 0; i < position.count; i++) indices.push(offset + i);
  }
  const block = new THREE.BoxGeometry();
  function visit(o) {
    if (!o.visible || omit.has(o) || o.isSkinnedMesh) return;
    if (o.isMesh && o.material.color && o.material.transparent === glass) {
      if (o.isInstancedMesh) {
        for (let i = 0; i < o.count; i++) {
          o.getMatrixAt(i, m); m.premultiply(o.matrixWorld); stamp(o.geometry, o.material);
        }
      } else {
        m.copy(o.matrixWorld); stamp(o.geometry, o.material);
      }
    }
    for (const c of o.children) visit(c);
  }
  visit(group);
  if (!positions.length) return null;
  // The mirror camera sits under the slab. A bilinear sample on the
  // skirting can otherwise see sky through the open bottom of the room.
  // Continue the foundation below finished floor level, in the static
  // reflection mesh only. Leave every opening above the slab unobstructed.
  if (!local) {
    const x0 = min.x - .015, x1 = max.x + .015, z0 = min.z - .015, z1 = max.z + .015;
    const start = positions.length / 3;
    for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) {
      const a = positions.length / 3, b = a === start + 6 ? start : a + 2;
      positions.push(x, min.y - 1.5, z, x, min.y + .003, z);
      colors.push(.007, .005, .004, .015, .011, .009);
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  return geo;
}

// Dynamic objects share the floor pass and its depth buffer. The street's
// people-only mirror can be disabled independently and cannot tell whether
// a person is behind the desk or a pillar. Reuse the real rigs instead.
export function lobbyMotion(scene, room) {
  const rigid = [], actors = new WeakMap(), materials = new Map(), visible = [];
  const frustum = new THREE.Frustum(), sphere = new THREE.Sphere(new THREE.Vector3(), 1.26);
  const empty = new Set();
  for (const root of room.mechanisms || []) {
    for (const glass of [false, true]) {
      const geometry = reflectionGeometry(root, room, empty, true, glass);
      if (!geometry) continue;
      const mat = new THREE.MeshBasicMaterial(glass
        ? { color: 0x64777b, side: THREE.DoubleSide, transparent: true, opacity: .27, depthWrite: false }
        : { vertexColors: true, side: THREE.DoubleSide });
      const image = new THREE.Mesh(geometry, mat);
      image.matrixAutoUpdate = false;
      rigid.push({ image, root }); scene.add(image);
    }
  }
  function bind(root) {
    const parts = [];
    root.traverse(source => {
      if (!source.isSkinnedMesh || !source.skeleton || !source.material?.color) return;
      // Sub-pixel accessories add many submissions to the blurred mirror.
      const g = source.geometry;
      if ((g.index?.count ?? g.attributes.position.count) < 300) return;
      const original = source.material;
      if (!materials.has(original)) materials.set(original, new THREE.MeshBasicMaterial({
        color: original.color.clone().multiplyScalar(.44), map: original.map, alphaTest: .36,
      }));
      const image = new THREE.SkinnedMesh(g, materials.get(original));
      image.skeleton = source.skeleton;
      image.bindMode = source.bindMode;
      image.bindMatrix.copy(source.bindMatrix);
      image.bindMatrixInverse.copy(source.bindMatrixInverse);
      image.matrixAutoUpdate = false;
      image.frustumCulled = false;
      parts.push({ source, image });
    });
    // Lounge seats keep their frame when the occupant is replaced.
    const binding = { first: root.children[0], parts, distance: 0 };
    actors.set(root, binding);
    return binding;
  }
  const candidates = [], eye = new THREE.Vector3();
  function consider(root) {
    if (!root?.visible) return;
    sphere.center.setFromMatrixPosition(root.matrixWorld);
    sphere.center.y += .88;
    if (eye.distanceToSquared(sphere.center) > 144 || !frustum.intersectsSphere(sphere)) return;
    let binding = actors.get(root);
    if (!binding || binding.first !== root.children[0]) binding = bind(root);
    if (binding.parts.length) {
      binding.distance = eye.distanceToSquared(sphere.center);
      candidates.push(binding);
    }
  }
  function sync(camera, projection) {
    for (const { image, root } of rigid) {
      image.visible = root.visible;
      image.matrix.copy(root.matrixWorld);
      image.matrixWorldNeedsUpdate = true;
    }
    for (const mesh of visible) scene.remove(mesh);
    visible.length = 0;
    candidates.length = 0;
    frustum.setFromProjectionMatrix(projection);
    eye.setFromMatrixPosition(camera.matrixWorld);
    for (const root of room.staff || []) consider(root);
    if (room.visitors?.visible) for (const root of room.visitors.children) consider(root);
    consider(room.pianist);
    candidates.sort((a, b) => a.distance - b.distance);
    // Bound avatar work even during a tour. Accessories share their owner's
    // visibility and no new rigs, textures or render targets are created.
    for (let i = 0; i < Math.min(5, candidates.length); i++) {
      for (const { source, image } of candidates[i].parts) {
        if (!source.visible || !source.material.visible) continue;
        image.matrix.copy(source.matrixWorld);
        image.matrixWorldNeedsUpdate = true;
        visible.push(image); scene.add(image);
      }
    }
  }
  function dispose() {
    for (const mesh of visible) scene.remove(mesh);
    for (const mat of materials.values()) mat.dispose();
    for (const { image } of rigid) {
      image.geometry.dispose(); image.material.dispose(); scene.remove(image);
    }
  }
  return { sync, dispose };
}

export function floorReflection(room) {
  const scene = new THREE.Scene(), mirror = new THREE.PerspectiveCamera();
  const uniforms = {
    stoneImage: { value: null }, stoneMirror: { value: new THREE.Matrix4() }, stoneGain: { value: 0 },
    stoneDepth: { value: null }, mirrorClip: { value: new THREE.Vector2() },
  };
  scene.background = new THREE.Color();
  const p = new THREE.Vector3(), look = new THREE.Vector3();
  let target, motion;
  function attach(floor, group, omit) {
    floor.onBeforeRender = (renderer, world, eye, geometry, mat) => {
      if (world.overrideMaterial || mat !== floor.material) return;
      uniforms.stoneGain.value = 0;
      const old = renderer.getRenderTarget();
      if (!eye.isPerspectiveCamera || old?.isWebGLCubeRenderTarget || renderer.xr.isPresenting) return;
      p.setFromMatrixPosition(eye.matrixWorld);
      if (room.box.distanceToPoint(p) > 0.1 || p.y <= floor.position.y) return;
      if (!target) {
        target = new THREE.WebGLRenderTarget(512, 288, {
          type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
          depthTexture: new THREE.DepthTexture(512, 288, THREE.UnsignedIntType),
        });
        uniforms.stoneImage.value = target.texture;
        uniforms.stoneDepth.value = target.depthTexture;
        const fixed = reflectionGeometry(group, room, omit);
        if (fixed) scene.add(new THREE.Mesh(fixed, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })));
        motion = lobbyMotion(scene, room);
      }
      // Mirror the view basis about the finished floor. Sampling in projected
      // world coordinates also handles rolled cameras and off-axis frusta.
      mirror.position.copy(p);
      mirror.position.y = 2 * floor.position.y - p.y;
      mirror.up.setFromMatrixColumn(eye.matrixWorld, 1); mirror.up.y *= -1;
      look.setFromMatrixColumn(eye.matrixWorld, 2); look.y *= -1;
      mirror.lookAt(look.negate().add(mirror.position)); mirror.updateMatrixWorld();
      mirror.projectionMatrix.copy(eye.projectionMatrix);
      mirror.projectionMatrixInverse.copy(eye.projectionMatrixInverse);
      uniforms.mirrorClip.value.set(eye.near, eye.far);
      uniforms.stoneMirror.value.multiplyMatrices(mirror.projectionMatrix, mirror.matrixWorldInverse);
      motion.sync(eye, uniforms.stoneMirror.value);
      scene.background.setRGB(0.78, 0.88, 1.12).multiplyScalar(0.005 + TOD.day.value);
      const face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
      try {
        renderer.setRenderTarget(target);
        renderer.state.buffers.depth.setMask(true);
        renderer.render(scene, mirror);
        uniforms.stoneGain.value = room.inside;
      } finally {
        renderer.setRenderTarget(old, face, mip);
        if (eye.viewport) renderer.state.viewport(eye.viewport);
      }
    };
    floor.material.addEventListener('dispose', () => {
      target?.dispose(); motion?.dispose();
      for (const m of scene.children) { m.geometry.dispose(); m.material.dispose(); }
    });
  }
  return { uniforms, attach };
}
