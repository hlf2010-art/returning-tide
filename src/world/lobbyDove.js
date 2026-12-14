// Cast-glass sculpture. Loft the body from tail to bill as one continuous
// surface. Ribs of the two banks of flight feathers overlap the coverts.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function body() {
  // [centre z, centre y, half width, half thickness] in sculpture space
  const profile = [
    [-.245, -.069, .007, .008], [-.193, -.065, .045, .05],
    [-.074, -.024, .107, .091], [.041, .006, .116, .126],
    [.112, .048, .103, .114], [.152, .107, .067, .077],
    [.175, .160, .048, .056], [.196, .197, .055, .056],
    [.228, .209, .061, .061], [.259, .213, .054, .049],
    [.278, .216, .039, .031], [.29, .215, .018, .014],
    [.338, .204, .002, .001],
  ];
  const curve = new THREE.CatmullRomCurve3(profile.map(([z, y]) => new THREE.Vector3(0, y, z)), false, 'catmullrom');
  const radii = new THREE.CatmullRomCurve3(profile.map(([, , w, h]) => new THREE.Vector3(w, h, 0)), false, 'catmullrom');
  const points = [], faces = [], steps = 52, slices = 24;
  for (let j = 0; j <= steps; j++) {
    const t = j / steps, c = curve.getPoint(t), r = radii.getPoint(t);
    // A partial rotation gives the throat a smooth, slender transition.
    const tangent = curve.getTangent(t), angle = .63 * Math.atan2(tangent.y, tangent.z);
    for (let i = 0; i < slices; i++) {
      const a = 2 * Math.PI * i / slices, dy = r.y * Math.sin(a);
      points.push(r.x * Math.cos(a), c.y + dy * Math.cos(angle), c.z - dy * Math.sin(angle));
      const n = slices * j + i, q = slices * j + (i + 1) % slices;
      if (j < steps) faces.push(n, q, n + slices, n + slices, q, q + slices);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  g.setIndex(faces); g.computeVertexNormals();
  return g;
}

// A swept, lenticular blade, cupped slightly at the tip.
function feather(start, end, w, bow, depth) {
  const axis = end.clone().sub(start).normalize();
  const lateral = new THREE.Vector3().crossVectors(axis, bow).normalize();
  const up = new THREE.Vector3().crossVectors(lateral, axis);
  const g = new THREE.SphereGeometry(1, 8, 10);
  const v = g.getAttribute('position');
  for (let i = 0; i < v.count; i++) {
    const t = .5 + .5 * v.getY(i);
    const p = new THREE.Vector3().lerpVectors(start, end, t);
    p.addScaledVector(bow, 4 * t * (1 - t));
    p.addScaledVector(lateral, w * v.getX(i) * (1.26 - .58 * t));
    p.addScaledVector(up, depth * v.getZ(i));
    v.setXYZ(i, p.x, p.y, p.z);
  }
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g;
}

export function crystalDove(parent, glass, metal) {
  const feathers = [body()], V = THREE.Vector3;
  for (const side of [-1, 1]) {
    for (let j = 0; j < 11; j++) {
      const t = j / 10, span = .63 - t * t * .29;
      feathers.push(feather(
        new V(side * (.11 + .12 * (1 - t)), .13 - .08 * t, .045 - .108 * t),
        new V(side * span, .53 - .38 * t, .03 - .52 * t + .06 * t * t),
        .046, new V(-side * .013, .037, -.025), .014));
    }
    for (let j = 0; j < 8; j++) {
      const t = j / 7;
      feathers.push(feather(new V(.036 * side, .019, .051 - .13 * t),
        new V(side * (.435 - .20 * t), .36 - .26 * t, .092 - .34 * t),
        .055, new V(-side * .025, .069, .021), .029));
    }
    // Shoulders and small inlaid eyes.
    feathers.push(feather(new V(side * .038, .027, -.042), new V(side * .31, .198, .079),
      .095, new V(0, .056, .004), .059));
    const eye = new THREE.Mesh(new THREE.SphereGeometry(.0064, 10, 8), metal);
    eye.position.set(side * .056, .218, .25); parent.add(eye);
  }
  for (let j = -4; j <= 4; j++) {
    const t = j / 4;
    feathers.push(feather(new V(0, -.063, -.138),
      new V(t * .135, -.172 + .033 * t * t, -.453 + .049 * t * t), .028, new V(0, .018, 0), .014));
  }
  const cast = new THREE.Mesh(mergeGeometries(feathers), glass);
  cast.castShadow = cast.receiveShadow = true;
  parent.add(cast);
}
