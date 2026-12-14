// Glasses, fitted to a Rocketbox head from its own eye bones (Bip01_LEye / Bip01_REye), and
// parented to the head bone so they move with it. Lots of people in Shanghai wear them.
//   styles: 'acetate' (black, thicker), 'metal' (thin gold), 'gunmetal' (thin dark), 'rimless'
import * as THREE from 'three';
import { mergeStatic } from './instancer.js';

const FRAME = {
  acetate: { color: 0x141414, metal: 0.1, rough: 0.35, rim: 0.0032, w: 1.0 },
  metal: { color: 0xb08a4a, metal: 1.0, rough: 0.3, rim: 0.0011, w: 0.96 },
  gunmetal: { color: 0x3a3c40, metal: 1.0, rough: 0.35, rim: 0.0013, w: 0.98 },
  rimless: { color: 0x856641, metal: 0.64, rough: 0.29, rim: 0.00085, w: 0.95 },
};
// Optical glass has almost no diffuse component. Only the grazing edge catches a
// distinct reflection. A white diffuse/clearcoat layer turns the eyes milky.
const lensMat = new THREE.MeshStandardMaterial({ color: 0x73919f, transparent: true, opacity: 0.035, roughness: 0.26, depthWrite: false });
lensMat.onBeforeCompile = (sh) => {
  sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `
    float edge = 1.0 - saturate(abs(dot(normal, normalize(vViewPosition))));
    diffuseColor.a += 0.23 * edge * edge;
    #include <opaque_fragment>`);
};
const mats = {};
const frameMat = (s) => mats[s] || (mats[s] = new THREE.MeshStandardMaterial({ color: FRAME[s].color, metalness: FRAME[s].metal, roughness: FRAME[s].rough }));

function build(style, eyeGap) {
  const F = FRAME[style], g = new THREE.Group();
  const lw = eyeGap * 0.82 * F.w, lh = lw * 0.72, bridge = eyeGap - lw;
  for (const side of [-1, 1]) {
    const cx = side * eyeGap / 2;
    // the rim: a rounded rectangle tube (not drawn for rimless, just its lower edge as a fine wire)
    const shape = new THREE.Shape(), r = lh * 0.42, x0 = -lw / 2, y0 = -lh / 2;
    shape.moveTo(x0 + r, y0); shape.lineTo(x0 + lw - r, y0); shape.quadraticCurveTo(x0 + lw, y0, x0 + lw, y0 + r);
    shape.lineTo(x0 + lw, y0 + lh - r); shape.quadraticCurveTo(x0 + lw, y0 + lh, x0 + lw - r, y0 + lh);
    shape.lineTo(x0 + r, y0 + lh); shape.quadraticCurveTo(x0, y0 + lh, x0, y0 + lh - r); shape.lineTo(x0, y0 + r); shape.quadraticCurveTo(x0, y0, x0 + r, y0);
    const pts = shape.getSpacedPoints(40).map((p) => new THREE.Vector3(p.x + cx, p.y, 0));
    if (style === 'rimless') {
      // A polished edge and the two mounting pins give the clear lens a profile.
      const edge = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 36, 0.00035, 4, true), frameMat(style));
      g.add(edge);
      for (const sign of [-1, 1]) {
        const pin = new THREE.Mesh(new THREE.SphereGeometry(0.0014, 6, 4), frameMat(style));
        pin.position.set(cx + (lw / 2 - 0.001) * sign, lh * 0.18, 0.0005); g.add(pin);
      }
    } else {
      const rim = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 48, F.rim, 5, true), frameMat(style));
      g.add(rim);
    }
    const lens = new THREE.Mesh(new THREE.ShapeGeometry(shape, 8), lensMat); lens.position.x = cx; lens.renderOrder = 2; g.add(lens);
    // temple arm, back toward the ear
    const arm = new THREE.Mesh(new THREE.BoxGeometry(F.rim * 1.6, F.rim * 2.2, 0.105), frameMat(style));
    arm.position.set(side * (eyeGap / 2 + lw / 2 + 0.006), lh * 0.22, -0.052); arm.rotation.y = -side * 0.12; g.add(arm);
  }
  const br = new THREE.Mesh(new THREE.CylinderGeometry(F.rim * 0.9, F.rim * 0.9, bridge + 0.004, 6), frameMat(style));
  br.rotation.z = Math.PI / 2; br.position.y = lh * 0.18; g.add(br);
  // one mesh for the frame, one for the lenses: 2 draw calls a pair instead of 7
  const byMat = new Map();
  for (const o of [...g.children]) { if (!byMat.has(o.material)) byMat.set(o.material, []); byMat.get(o.material).push(o); g.remove(o); }
  for (const [mat, list] of byMat) { const m = new THREE.Mesh(mergeStatic(list), mat); m.renderOrder = list[0].renderOrder; g.add(m); }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; } });
  return g;
}

// person: from people.js createPerson (in its bind / current pose, root in the scene or not)
export function addGlasses(person, style = 'metal') {
  const root = person.root, head = person.bones.head;
  const L = root.getObjectByName('Bip01_LEye'), R = root.getObjectByName('Bip01_REye');
  if (!head || !L || !R) return null;
  root.updateMatrixWorld(true);
  const pl = L.getWorldPosition(new THREE.Vector3()), pr = R.getWorldPosition(new THREE.Vector3());
  const eyeGap = pl.distanceTo(pr);
  const g = build(style, eyeGap);
  // place in world (eyes' midpoint, a little in front, facing the way the face faces), then keep
  // that placement relative to the head bone
  const mid = pl.clone().add(pr).multiplyScalar(0.5);
  const right = pr.clone().sub(pl).normalize();                         // from left eye to right eye
  // Head-local +Z runs from the right eye to the left, +X tilts 9° forward.
  // The idle clip may already be looking down as the frame is fitted.
  const fwd = new THREE.Vector3(0.15, 0.989, 0).transformDirection(head.matrixWorld);
  if (fwd.dot(new THREE.Vector3(Math.sin(root.rotation.y), 0, Math.cos(root.rotation.y))) < 0) fwd.negate();
  // a right-handed basis x = the face's left, y = up, z = forward (the glasses are symmetric in x
  // and were built facing +z)
  const left = right.clone().negate(), up = new THREE.Vector3().crossVectors(fwd, left).normalize();
  const m = new THREE.Matrix4().makeBasis(left, up, fwd);
  const worldQ = new THREE.Quaternion().setFromRotationMatrix(m);
  const worldP = mid.addScaledVector(fwd, eyeGap * 0.505).addScaledVector(up, -eyeGap * 0.06);
  head.updateWorldMatrix(true, false);
  const inv = new THREE.Matrix4().copy(head.matrixWorld).invert();
  const local = new THREE.Matrix4().compose(worldP, worldQ, new THREE.Vector3(1, 1, 1)).premultiply(inv);
  local.decompose(g.position, g.quaternion, g.scale);
  g.name = `glasses-${style}`;
  head.add(g);
  if (person.accessories) person.accessories.push(g);      // (not drawn beyond a few metres: world/people.js cullPeople)
  return g;
}
