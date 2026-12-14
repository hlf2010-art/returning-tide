// A standing turn takes two steps. Keep the support shoe in world space until
// the other shoe lands. The gaze, shoulders and pelvis turn at different rates.
import * as THREE from 'three';
import { reachJoint } from './people.js';
import { garmentMotion } from './garmentMotion.js';

const { smoothstep, clamp } = THREE.MathUtils;
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const up = new THREE.Vector3(0, 1, 0);
const q = new THREE.Quaternion(), inv = new THREE.Quaternion(), axis = new THREE.Vector3();

function yawBone(b, yaw) {
  b.parent.getWorldQuaternion(inv).invert();
  b.quaternion.premultiply(q.setFromAxisAngle(axis.copy(up).applyQuaternion(inv), yaw));
  b.updateWorldMatrix(false, false);
}

export function conversationPose(person) {
  const root = person.root, su = person.role === 'su';
  const clothes = garmentMotion(root, su);
  const bone = name => root.getObjectByName('Bip01_' + name);
  const hips = root.getObjectByName('Bip01'), spine = bone('Spine1'), chest = bone('Spine2'), neck = bone('Neck');
  const legs = ['L', 'R'].map(s => ({
    sign: s === 'L' ? 1 : -1,
    thigh: bone(s + '_Thigh'), calf: bone(s + '_Calf'), foot: bone(s + '_Foot'),
    offset: new THREE.Vector3(), rotation: new THREE.Quaternion(),
    target: new THREE.Vector3(), pole: new THREE.Vector3(),
  }));
  const wrist = new THREE.Vector3(), waist = new THREE.Vector3(), lateral = new THREE.Vector3();
  const hands = ['L', 'R'].map(s => ({
    side: s, hand: bone(s + '_Hand'), arm: bone(s + '_UpperArm'), fore: bone(s + '_Forearm'),
    fingers: [0, 1, 2, 3, 4].map(i => ['', '1', '2'].map(j => bone(s + '_Finger' + i + j))),
  }));
  // Restore the underlying clip before sampling the next frame. Unchanged finger
  // tracks are not rewritten by AnimationMixer and mustn't accumulate rotation.
  const touched = [spine, chest, neck, bone('Head'), ...legs.flatMap(l => [l.thigh, l.calf, l.foot]),
    ...hands.flatMap(h => [h.hand, h.arm, h.fore, ...h.fingers.flat()])].filter(Boolean);
  const before = touched.map(b => b.quaternion.clone()), hipRest = hips.position.clone();
  let applied = false, stepping = false, start = 0, arc = 0, progress = 0, duration = 1;
  let clock = su ? 2.4 : 0, shoulder = 0, neckTurn = 0, umbrella = 0, emphasis = 0, engaged = false;
  let delay = 0, beat = 0;
  function prepare(dt, yaw, talking, attending, cover) {
    if (dt <= 0) return;
    if (applied) {
      for (let j = 0; j < touched.length; j++) touched[j].quaternion.copy(before[j]);
      hips.position.copy(hipRest);
    }
    clock += dt;
    if (engaged !== attending) {
      engaged = attending;
      // The listener first looks up, then shifts their feet.
      delay = attending ? (talking ? .06 : su ? .46 : .34) : (su ? .36 : .14);
    }
    delay -= dt;
    umbrella = cover;
    emphasis += ((talking ? 1 : 0) - emphasis) * (1 - Math.exp(-dt * 5));
    beat = emphasis * (0.5 + 0.5 * Math.sin(4.9 * clock + 0.7 * Math.sin(2.3 * clock)));
    const delta = wrap(yaw - root.rotation.y);
    if (!stepping && delay <= 0 && Math.abs(delta) > (engaged ? 0.57 : 0.16)) {
      start = root.rotation.y;
      // Leave the stance open toward the other member of the pair.
      arc = clamp(delta - (engaged ? Math.sign(delta) * (su ? 0.35 : 0.27) : 0), -1.32, 1.32);
      duration = (su ? .71 : .56) + Math.abs(arc) * .22;
      progress = 0; stepping = true;
      root.updateMatrixWorld(true);
      for (const leg of legs) {
        leg.offset.setFromMatrixPosition(leg.foot.matrixWorld).sub(root.position);
        leg.foot.getWorldQuaternion(leg.rotation);
      }
    }
    if (stepping) {
      progress = Math.min(1, progress + dt / duration);
      root.rotation.y = start + arc * smoothstep(progress, 0.12, 0.90);
    }
    const remain = wrap(yaw - root.rotation.y);
    const twist = delay > 0 ? 0 : clamp(0.57 * remain, -0.44, 0.44);
    shoulder += (twist - shoulder) * (1 - Math.exp(-dt * 9));
    neckTurn += (clamp((remain - shoulder) * 0.35, -0.23, 0.23) - neckTurn) * (1 - Math.exp(-dt * 13));
    clothes(dt, root.rotation.y + shoulder + neckTurn, clock, beat);
  }
  function step() {
    const swing = Math.sin(progress * Math.PI);
    const sway = -Math.sign(arc) * Math.sin(progress * 2 * Math.PI) * (su ? 0.024 : 0.035);
    // Shift the pelvis over the planted leg and flex the knees on weight transfer.
    const y = root.rotation.y;
    hips.parent.getWorldQuaternion(inv).invert();
    axis.set(sway * Math.cos(y), -(su ? 0.007 : 0.019) * swing, -sway * Math.sin(y)).applyQuaternion(inv);
    hips.position.addScaledVector(axis, 1 / root.scale.y);
    hips.updateMatrixWorld(true);
    for (const l of legs) {
      const first = l.sign === Math.sign(arc);
      const u = first ? smoothstep(progress, 0.075, 0.48) : smoothstep(progress, 0.50, 0.955);
      const lift = Math.sin(Math.PI * u), yaw = arc * u;
      l.target.copy(l.offset).applyAxisAngle(up, yaw).add(root.position);
      // Su pivots in a fitted skirt. A high, marching step brings her knee
      // well beyond the room available inside the hem.
      l.target.y += (su ? (first ? 0.022 : 0.017) : (first ? 0.055 : 0.042)) * lift;
      const kneeYaw = start + yaw * 0.55 + (y - start) * 0.45 + l.sign * 0.09;
      l.pole.set(Math.sin(kneeYaw), 0, Math.cos(kneeYaw));
      reachJoint(l.thigh, l.calf, l.foot, l.target, 1, l.pole);
      l.calf.getWorldQuaternion(inv).invert();
      q.setFromAxisAngle(up, yaw).multiply(l.rotation);
      l.foot.quaternion.multiplyQuaternions(inv, q);
      l.foot.updateMatrixWorld(true);
    }
    if (progress >= 1) stepping = false;
  }
  // During the turn back to the river the wrist can clear the jacket
  // while the curled fingers are still inside a trouser leg. Measure
  // against the posed thigh, then swing about the shoulder. The gesture
  // layer is restored on the next tick, so corrections can't accumulate.
  const leg = new THREE.Line3(), point = new THREE.Vector3(), nearest = new THREE.Vector3();
  const shift = new THREE.Vector3(), lever = new THREE.Vector3(), pivot = new THREE.Vector3();
  function clearThigh(hand, side) {
    side.thigh.getWorldPosition(leg.start);
    side.calf.getWorldPosition(leg.end);
    let gap = .119;
    for (const finger of hand.fingers) {
      for (let j = 0; j <= 2; j += 2) {
        if (!finger[j]) continue;
        finger[j].getWorldPosition(point);
        leg.closestPointToPoint(point, true, nearest);
        const d = point.distanceTo(nearest);
        if (d < gap) {
          gap = d;
          shift.subVectors(point, nearest);
          lever.copy(point);
        }
      }
    }
    if (gap >= .119) return;
    lever.sub(hand.arm.getWorldPosition(pivot));
    shift.setLength(.119 - gap);
    point.copy(lever).add(shift);
    q.setFromUnitVectors(lever.normalize(), point.normalize());
    hand.arm.parent.getWorldQuaternion(inv);
    q.multiply(inv).premultiply(inv.invert());
    hand.arm.quaternion.premultiply(q);
  }
  function apply() {
    for (let j = 0; j < touched.length; j++) before[j].copy(touched[j].quaternion);
    hipRest.copy(hips.position); applied = true;
    // Lead with the shoulder on the turn and let the hands follow it.
    const transfer = stepping ? Math.sin(progress * Math.PI) : 0;
    const counter = stepping ? Math.sin(progress * 2 * Math.PI) * Math.sign(arc) : 0;
    if (stepping) step();
    yawBone(spine, shoulder * 0.43);
    yawBone(chest, shoulder * 0.57 + .056*beat - .047*counter);
    yawBone(neck, neckTurn);
    if (su) {
      spine.getWorldPosition(waist);
      lateral.set(1, 0, 0).applyAxisAngle(up, root.rotation.y + shoulder);
    }
    for (const h of hands) {
      const free = h.side === person.umbrellaHand ? 1 - umbrella : 1;
      if (free < 0.001) continue;
      const left = h.side === 'L', phase = clock + (left ? 1.74 : 0);
      const weight = free * ((left === su) ? 1 : .41);
      const release = emphasis * (.5 + .5 * Math.sin((clock - .11) * 4.9 + .7 * Math.sin(clock * 2.3)));
      // In the relaxed clip the forearms pass through Su's fitted jacket.
      // Abduct around the torso's forward axis, retaining the umbrella
      // grip and easing out as a speaking gesture takes over.
      if (su) {
        h.arm.parent.getWorldQuaternion(inv).invert();
        axis.set(0, 0, 1).applyAxisAngle(up, root.rotation.y + shoulder).applyQuaternion(inv);
        const clearance = h.hand.getWorldPosition(wrist).sub(waist).dot(lateral) * (left ? 1 : -1);
        // Wrist arc length is approximately .47 m per radian. Apply
        // only the missing clearance, even with a different idle phase.
        const rest = .208 + .008 * Math.sin(phase * 2.63) + .011 * Math.sin(progress * Math.PI);
        const ease = clamp((rest - clearance) / .47, 0, .29);
        h.arm.quaternion.premultiply(q.setFromAxisAngle(axis, (left ? 1 : -1) * ease * free * (1 - .72 * emphasis)));
      }
      // A small forearm beat underlines a phrase while the captured gesture
      // carries the larger action. Let the wrist settle slightly later.
      h.arm.rotateZ((0.033 * Math.sin(phase * 1.85) + beat * 0.075) * weight);
      // Bend about the chest's lateral axis. The two clavicles and
      // elbows have different bind orientations, so a fixed local twist
      // gives one hand an inward arc and hardly lifts the other.
      const follow = (left ? -1 : 1) * counter;
      h.fore.parent.getWorldQuaternion(inv).invert();
      axis.set(1, 0, 0).applyAxisAngle(up, root.rotation.y + shoulder).applyQuaternion(inv);
      const flex = .105 + (left ? .11 : .23)*transfer + .113*follow
        + weight * (.17*release + .072*Math.sin(phase*2.1));
      h.fore.quaternion.premultiply(q.setFromAxisAngle(axis, -flex*free));
      h.fore.rotateZ((0.028 + 0.09 * beat) * weight);
      h.hand.rotateX((0.075 * Math.sin(phase * 2.3) + 0.18 * release) * weight);
      for (let i = 0; i < h.fingers.length; i++) {
        const chain = h.fingers[i];
        const opening = emphasis * (.5 + .5 * Math.sin(phase*6.3 + .7*Math.sin(clock*2.3) - i*.48));
        const relax = .9 + .16 * Math.sin(phase*2.3 + i*.47) + .32*beat - 1.33*opening + .39*follow - .36*transfer;
        // The thumbs oppose about local Y with mirrored axes. The other
        // digits flex towards the palm about +Z on both hands.
        if (i === 0) {
          chain[0]?.rotateY((left ? 1 : -1) * free * (.16 * relax - .08 * opening));
          chain[1]?.rotateZ(.084 * free * relax);
          continue;
        }
        const curl = free * relax * (.175 + i*.061);
        chain[0]?.rotateY((left ? -1 : 1)*free*(i-2)*(.012+.041*opening));
        chain[0]?.rotateZ(curl * 0.72);
        chain[1]?.rotateZ(curl * 1.20);
        chain[2]?.rotateZ(curl * 0.72);
      }
    }
    if (!su) {
      clearThigh(hands[0], legs[0]);
      clearThigh(hands[1], legs[1]);
    }
    spine.updateMatrixWorld(true);
  }
  return { prepare, apply, get twist() { return shoulder; } };
}
