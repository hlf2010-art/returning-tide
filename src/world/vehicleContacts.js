// Broad underbody occlusion and four much tighter tyre contacts. Bake both
// into a shared mask once. Reuse the simulation's body transforms so lane
// changes, hidden cars and the separate Henan Road frame all stay in sync.
import * as THREE from 'three';

let mask;
function contactMap() {
  if (mask) return mask;
  const w = 128, h = 256, pixels = new Uint8Array(w * h * 4).fill(255);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = Math.abs((i + .5) / w - .5) * 1.64;
    // The plane's local +v points toward -z. Front and rear axles on
    // the Han model are offset 1.568 m and -1.446 m from its origin.
    const along = (.5 - (j + .5) / h) * 1.28;
    const z = Math.abs(along);
    const corner = Math.hypot(Math.max(x - .34, 0), Math.max(z - .4, 0) * 2);
    const body = .60 * (1 - THREE.MathUtils.smoothstep(corner, .005, .29));
    const dx = x - .433, dz = z - (along > 0 ? .314 : .29);
    const patch = Math.hypot(Math.max(Math.abs(dx) - .057, 0), Math.max(Math.abs(dz) - .014, 0) * 2.6);
    const tyre = .69 * Math.exp(-95 * patch * patch) + .31 * (1 - THREE.MathUtils.smoothstep(patch, 0, .04));
    pixels[4 * (j * w + i) + 3] = Math.round(255 * (body + tyre * (1 - body)));
  }
  mask = new THREE.DataTexture(pixels, w, h);
  mask.magFilter = THREE.LinearFilter;
  mask.minFilter = THREE.LinearMipmapLinearFilter;
  mask.generateMipmaps = true;
  mask.needsUpdate = true;
  return mask;
}

export function vehicleContacts(specs) {
  const material = new THREE.MeshBasicMaterial({
    color: 0x08080b, map: contactMap(), transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  });
  const geometry = new THREE.PlaneGeometry(1, 1);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, .016, 0);
  const mesh = new THREE.InstancedMesh(geometry, material, specs.length);
  mesh.name = 'traffic-contacts';
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const matrix = new THREE.Matrix4();
  const sizes = specs.map(s => new THREE.Vector3((s.width ?? 1.91) * 1.64, 1, (s.len ?? 5) * 1.28));
  function update(list) {
    let count = 0;
    for (let i = 0; i < list.length; i++) {
      const body = list[i].g;
      if (!body.visible) continue;
      mesh.setMatrixAt(count++, matrix.copy(body.matrix).scale(sizes[i]));
    }
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = count > 0;
  }
  return { mesh, update };
}
