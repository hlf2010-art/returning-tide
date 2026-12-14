// Static dressing stays on the table between seatings. The service in
// peaceGuests occupies the middle and the two place settings along Z.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function dressTables(tables, floor) {
  const parts = [], ink = new THREE.Color(), point = new THREE.Vector3();
  let cx, cz;
  function add(g, color, x, y, z) {
    const part = g.index ? g.toNonIndexed() : g;
    part.deleteAttribute('uv');
    const p = part.attributes.position;
    const rgb = new THREE.Float32BufferAttribute(new Float32Array(3 * p.count), 3);
    ink.setHex(color);
    for (let i = 0; i < p.count; i++) {
      const light = .45 + .55 * THREE.MathUtils.smoothstep(y + p.getY(i), 0, .065);
      rgb.setXYZ(i, ink.r * light, ink.g * light, ink.b * light);
    }
    part.setAttribute('color', rgb);
    parts.push(part.translate(cx + x, floor + .76 + y, cz + z));
  }
  for (const [i, [x, z]] of tables.entries()) {
    cx = x; cz = z;
    const phase = i * 2.39;
    const px = .294 + .02 * Math.cos(phase), pz = .055 * Math.sin(phase);
    // A small celadon vase. Double the lip back into the throat.
    const profile = [[.037,0],[.04,.006],[.042,.014],[.053,.074],[.05,.096],[.035,.119],
      [.023,.137],[.022,.151],[.025,.155],[.025,.16],[.017,.16],[.015,.137],[0,.122]];
    add(new THREE.LatheGeometry(profile.map(v => new THREE.Vector2(...v)), 18), 0x90a79a, px, 0, pz);
    const upright = new THREE.Vector3(0,1,0);
    for (let j = 0; j < 3 + (i % 3); j++) {
      const a = phase + 2.399 * j;
      point.set(.076 * Math.cos(a), .103 + .063 * (.5 + .5 * Math.sin(5*a)), .07 * Math.sin(a));
      const rotation = new THREE.Quaternion().setFromUnitVectors(upright,point.clone().normalize());
      const stem = new THREE.CylinderGeometry(.002,.003,point.length(),5).applyQuaternion(rotation);
      add(stem, 0x465831, px + point.x/2, .14 + point.y/2, pz + point.z/2);
      const leaf = new THREE.SphereGeometry(1,6,4).scale(.016,.052,.004).rotateZ(-1.1).rotateY(-a);
      add(leaf, j%2 ? 0x51633a : 0x334b29, px + point.x, .198, pz + point.z);
      for (let k = 0; k < 6; k++) {
        const theta = k * 2.399;
        const petal = new THREE.SphereGeometry(1,6,4).scale(.012, .018, .004)
          .rotateX(.75 - k*.104).translate(0, 0, .015-k*.002).rotateY(theta).applyQuaternion(rotation);
        add(petal, k < 3 ? 0xf0debe : 0xd8a278, px + point.x, .14 + point.y, pz + point.z);
      }
    }
    if (i % 2 === 0) {
      // Two folded linen napkins at the edge, clear of the tea stand.
      for (const s of [-1,1]) for (let j = 0; j < 2; j++) {
        const layer = new THREE.BoxGeometry(.076,.005,.154-j*.022).rotateY(.21 * s + .038 * i);
        add(layer, j ? 0xd7ccb1 : 0xbdad89, .133, .003 + .005*j, s*.212);
      }
    }
  }
  const geometry = mergeGeometries(parts);
  geometry.userData.skipLobbyImage = true;
  const m = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .51 }));
  m.name = 'lounge-table-dressing';
  m.receiveShadow = true;
  return m;
}
