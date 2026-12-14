// Match the visible stone treads. The simulation keeps its continuous
// collision ramp and the authored walk still drives the torso and hands.
import * as THREE from 'three';
import { L } from './layout.js';
import { reachJoint } from './people.js';

const { x0, x1, steps, halfW } = L.stair;
const run = (x1 - x0) / steps, rise = L.deckY / steps;
const { smoothstep, clamp } = THREE.MathUtils;
const height = i => clamp(i + 1, 1, steps) * rise;

export function stairGait(person, template) {
  const { root } = person, pelvis = root.getObjectByName('Bip01');
  template.updateMatrixWorld(true);
  const legs = ['L', 'R'].map(side => {
    const key = 'Bip01_' + side + '_';
    const bind = template.getObjectByName(key + 'Foot');
    const foot = root.getObjectByName(key + 'Foot');
    const shin = root.getObjectByName(key + 'Calf');
    const thigh = root.getObjectByName(key + 'Thigh');
    if (!bind || !foot || !shin || !thigh) return null;
    return { thigh, shin, foot, offset: bind.getWorldPosition(new THREE.Vector3()).y,
      flat: bind.getWorldQuaternion(new THREE.Quaternion()), original: new THREE.Quaternion(),
      target: new THREE.Vector3(), pole: new THREE.Vector3() };
  });
  if (!pelvis || legs.some(l => !l)) return { restore() {}, apply() {} };
  const bones = legs.flatMap(l => [l.thigh, l.shin, l.foot]);
  const before = bones.map(b => b.quaternion.clone()), hip = pelvis.position.clone();
  const p = new THREE.Vector3(), a = p.clone(), b = p.clone(), q = new THREE.Quaternion(), level = q.clone();
  let active = false;
  function restore() {
    if (!active) return;
    for (let i = 0; i < bones.length; i++) bones[i].quaternion.copy(before[i]);
    pelvis.position.copy(hip);
    active = false;
  }
  function apply() {
    const { x, z } = root.position;
    const yaw = root.rotation.y, sx = Math.sin(yaw), sz = Math.cos(yaw);
    // Keep both shoes on the visible stair profile through the first and
    // last riser. Blend back to the walk only on the level approaches,
    // once the trailing ankle has cleared the edge of the landing.
    const weight = smoothstep(Math.min(x-x0, x1-x), -.54, -.14)
      * smoothstep(Math.abs(sx), .52, .92) * smoothstep(halfW-Math.abs(z), 0, .36);
    if (!weight) return;
    active = true;
    for (let i = 0; i < bones.length; i++) before[i].copy(bones[i].quaternion);
    hip.copy(pelvis.position);
    const progress = (x-x0) / run, step = Math.floor(progress), fraction = progress - step;
    const size = root.scale.y * 100;
    let lower = 0;
    for (let i = 0; i < 2; i++) {
      const l = legs[i], side = i ? -1 : 1;
      // One support foot stays on the same stone. The other travels
      // two treads, clearing each riser before the toe crosses it.
      const swing = (step & 1) !== i;
      const u = smoothstep(fraction, .15, .92);
      const centre = x0 + (step + .5 + (swing ? 2*u - 1 : 0)) * run;
      const track = side * .094 * size;
      const lift = swing ? (height(step-1)-height(step))*(1-smoothstep(fraction,0,.23))
        + (height(step+1)-height(step))*smoothstep(fraction,.32,.63)
        + .072 * Math.sin(Math.PI*fraction) : 0;
      l.target.set(centre - .062*sx*size, height(step) + lift + l.offset*root.scale.y,
        z + ((centre - x)*sz - track)/sx - .062*sz*size);
      l.pole.set(sx+.08*side*sz,0,sz-.08*side*sx);
      l.foot.getWorldQuaternion(l.original);
      // Lower the hips enough for the downhill leg to reach, without
      // stretching bones or pushing the planted shoe through the tread.
      l.thigh.getWorldPosition(p); l.shin.getWorldPosition(a); l.foot.getWorldPosition(b);
      const length = p.distanceTo(a)+a.distanceTo(b)-.009;
      const horizontal2 = (p.x-l.target.x)**2 + (p.z-l.target.z)**2;
      lower = Math.max(lower, p.y-l.target.y - Math.sqrt(Math.max(0, length**2-horizontal2)));
    }
    pelvis.parent.getWorldQuaternion(q).invert();
    p.set(0, -Math.min(.216,lower)*weight, 0).applyQuaternion(q);
    pelvis.position.addScaledVector(p, 1/root.scale.y);
    pelvis.updateMatrixWorld(true);
    for (const l of legs) {
      reachJoint(l.thigh,l.shin,l.foot,l.target,weight,l.pole);
      l.shin.getWorldQuaternion(q).invert();
      l.foot.quaternion.copy(l.original).slerp(level.multiplyQuaternions(root.quaternion,l.flat),weight).premultiply(q);
      l.foot.updateMatrixWorld(true);
    }
  }
  return { apply, restore };
}
