// Small fittings in the Jasmine Lounge. Reserve the centre, the tea stand
// on the left and both seats for the live service in peaceGuests.js.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function dressLounge(group, floor, tables, { canvasTex, brass, surfaces, metals }) {
  const porcelain = new THREE.MeshStandardMaterial({ color: 0xf6efe1, roughness: .24 });
  const colour = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .68 });
  const face = canvasTex(384, 512, (c, w, h) => {
    c.fillStyle = '#d9d4c2'; c.fillRect(0, 0, w, h);
    c.textAlign = 'center'; c.fillStyle = '#2e3440';
    c.font = 'bold 38px serif'; c.fillText('The Bund Gazette', w / 2, 55, w - 28);
    c.fillRect(15, 69, w - 30, 5); c.fillRect(15, 77, w - 30, 1);
    c.font = 'bold 24px serif'; c.fillText('The return of jazz', w / 2, 119);
    c.fillStyle = '#787971'; c.fillRect(17, 134, 223, 129);
    c.fillStyle = '#383430';
    for (let i = 0; i < 13; i++) c.fillRect(17 + i * 17, 263, 16, -65 - 22 * Math.cos(i));
    for (let i = 0; i < 3; i++) for (let j = i === 2 ? 0 : 16; j < 42; j++) {
      c.fillStyle = j % 7 === 6 ? '#757367' : '#414445';
      c.fillRect(17 + i * 118, 134 + j * 8.45, j % 7 === 6 ? 71 : 105, 3.5);
    }
  });
  const paper = new THREE.MeshStandardMaterial({ map: face, roughness: .92 });
  const occlusion = canvasTex(64, 64, c => {
    const g = c.createRadialGradient(32, 32, 1, 32, 32, 32);
    g.addColorStop(0, '#000e'); g.addColorStop(.48, '#0008'); g.addColorStop(1, '#0000');
    c.fillStyle = g; c.fillRect(0, 0, 64, 64);
  });
  const soft = new THREE.MeshBasicMaterial({ map: occlusion, transparent: true, depthWrite: false });
  surfaces.push(porcelain, colour, paper); metals.push(porcelain);
  const batches = new Map();
  let tx, tz;
  function place(material, g, x, y, z) {
    if (typeof material === 'number') {
      const tint = new THREE.Color(material), n = g.attributes.position.count;
      const values = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) tint.toArray(values, i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(values, 3));
      material = colour;
    }
    if (!batches.has(material)) batches.set(material, []);
    batches.get(material).push(g.translate(tx + x, floor + .76 + y, tz + z));
  }
  function turn(mat, section, x, z, n = 18) {
    const line = section.map(([r, y]) => new THREE.Vector2(r, y));
    place(mat, new THREE.LatheGeometry(line, n), x, 0, z);
  }
  function shadow(x, z, w, d = w) {
    place(soft, new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), x - .009, .0007, z);
  }
  function cup(x, z, tea, yaw) {
    shadow(x, z, .247);
    turn(porcelain, [[.031, 0], [.072, .009], [.073, .012], [.067, .013], [.04, .007], [0, .007]], x, z);
    turn(porcelain, [[.025, .007], [.027, .013], [.039, .03], [.046, .071], [.043, .071], [.036, .031], [.019, .013], [0, .013]], x, z);
    turn(brass, [[.0463, .067], [.0463, .070]], x, z);
    place(porcelain, new THREE.TorusGeometry(.019, .0044, 6, 16, Math.PI * 1.3)
      .rotateZ(-2.05).translate(.047, 0, 0).rotateY(yaw), x, .044, z);
    const r = tea > .04 ? .042 : .035;
    place(0x61371a, new THREE.CircleGeometry(r, 18).rotateX(-Math.PI / 2), x, tea, z);
  }
  function newspaper(x, z, yaw) {
    shadow(x, z, .294, .291);
    place(0xbbaf99, new THREE.BoxGeometry(.165, .009, .217).rotateY(yaw - .023), x, .0045, z);
    place(paper, new THREE.PlaneGeometry(.166, .218).rotateX(-Math.PI / 2).rotateY(yaw), x, .0093, z);
  }
  function roses(x, z, count, size) {
    shadow(x, z, .194);
    turn(porcelain, [[.04, 0], [.054, .053], [.053, .101], [.028, .137], [.03, .168], [.025, .171], [.021, .144]], x, z);
    turn(brass, [[.0305, .163], [.0305, .168]], x, z);
    for (let i = 0; i < count; i++) {
      const a = i * 2.4, h = (.116 - .007 * i) * size, r = Math.sqrt(i) * .040;
      const dx = Math.cos(a) * r, dz = Math.sin(a) * r;
      const branch = new THREE.Vector3(dx, h, dz);
      const stem = new THREE.CylinderGeometry(.0023, .0028, branch.length(), 6);
      stem.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), branch.normalize()));
      place(0x384517, stem, x + dx / 2, .155 + h / 2, z + dz / 2);
      place(0x445522, new THREE.SphereGeometry(.024, 7, 5).scale(1.67, .23, .68)
        .rotateZ(.28 - .06 * i).rotateY(-a), x + dx * 1.05, .158 + h * .42, z + dz * 1.05);
      for (let j = 0; j < 5; j++) {
        const b = 2.51 * j, tint = i % 2 ? 0xe2a692 : 0xb93831;
        const petal = new THREE.SphereGeometry(.021, 7, 5).scale(.44, 1.15, .93)
          .rotateZ(-.42).translate(.014, 0, 0).rotateY(b);
        place(tint, petal, x + dx, .156 + h + .003 * j, z + dz);
      }
    }
  }
  for (const [i, [x, z]] of tables.entries()) {
    tx = x; tz = z;
    turn(brass, [[.216, -.758], [.218, -.743], [.199, -.733], [.118, -.715]], 0, 0, 32);
    turn(brass, [[.443, -.045], [.452, -.041], [.451, -.031]], 0, 0, 44);
    if (i === 0) roses(.238, -.02, 3, .91);
    if (i === 1) { newspaper(.195, .145, -.19); cup(.188, -.155, .032, .7); }
    if (i === 3) { roses(.222, -.084, 6, 1.19); cup(.168, .196, .051, -.51); }
    if (i === 4) { newspaper(.161, -.177, .065); roses(.214, .142, 1, 1.31); }
  }
  for (const [material, parts] of batches) {
    const geometry = mergeGeometries(parts);
    // A cup at this height subtends less than a texel on the floor.
    geometry.userData.skipLobbyImage = true;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = material !== soft;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
}
