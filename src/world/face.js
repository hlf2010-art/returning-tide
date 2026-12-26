// Rocketbox facial bones, updated after the motion capture. The clips already
// turn the head and eyes. Solve gaze in the animated head frame so that a turn
// in a gesture doesn't also displace the eyes by the full angle of that turn.
import * as THREE from 'three';

const clamp = THREE.MathUtils.clamp;
const q = new THREE.Quaternion(), parentInv = new THREE.Quaternion();
const dir = new THREE.Vector3(), target = new THREE.Vector3();

export function createFace(person, rnd = Math.random) {
  const b = n => person.root.getObjectByName('Bip01_' + n);
  const pair = name => [b('L' + name), b('R' + name)].filter(Boolean);
  const head = b('Head'), jaw = b('MJaw'), eyes = pair('Eye');
  const lids = { top: pair('EyeBlinkTop'), bottom: pair('EyeBlinkBottom') };
  const inner = pair('InnerEyebrow'), brows = [...inner, ...pair('OuterEyebrow'), b('MMiddleEyebrow')].filter(Boolean);
  const cheeks = pair('Cheek'), corners = pair('MouthCorner'), lips = [...pair('Upperlip'), b('MUpperLip')].filter(Boolean);
  const rest = new Map([...brows, ...cheeks, ...corners, ...lips, ...lids.top, ...lids.bottom].map(x => [x, x.position.clone()]));
  // Use the original local rotations. A stationary clip track needn't be
  // written by the mixer on every frame, so repeated additive blinks can drift.
  const rig = person.root.getObjectByProperty('isSkinnedMesh', true)?.skeleton;
  function bind(bone) {
    const inv = node => rig?.boneInverses[rig.bones.indexOf(node)];
    const m = inv(bone), parent = inv(bone.parent);
    return m && parent ? new THREE.Quaternion().setFromRotationMatrix(m.clone().invert().premultiply(parent)).normalize() : bone.quaternion.clone();
  }
  const rotations = new Map([...eyes, ...lids.top, ...lids.bottom, jaw].filter(Boolean).map(x => [x, bind(x)]));
  // The eye bone's local X points down the optical axis and Y points down.
  const neutral = rotations.get(eyes[0]) || new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 1.42);
  const front = new THREE.Vector3(1, 0, 0).applyQuaternion(neutral);
  const up = new THREE.Vector3(0, -1, 0).applyQuaternion(neutral);
  const side = new THREE.Vector3(0, 0, 1).applyQuaternion(neutral);
  let t = 0, nextBlink = 1 + rnd() * 3, blink = 0, blinkDir = 0, doubleBlink = false;
  let jawOpen = 0, syll = 0, browUp = 0, knit = 0, round = 0, interest = 0;
  // Both dialogue leads have separately weighted lip, brow and cheek
  // bones. Use the head frame so the response follows a turning speaker.
  const lead = person.role === 'lin' || person.role === 'su';
  let liftAccent = 0, cheekTension = 0, purse = 0;
  let nextLook = 0, glanceX = 0, glanceY = 0, headX = 0, headY = 0, eyeX = 0, eyeY = 0;
  const phase = rnd() * Math.PI * 2;
  function lift(bone, height, width = 0, depth = 0) {
    const p = rest.get(bone);
    bone.position.copy(p).addScaledVector(up, height).addScaledVector(side, Math.sign(p.z) * width).addScaledVector(front, depth);
  }
  function update(dt, s = {}) {
    if (dt <= 0 || !head) return;
    t += dt;
    const damp = speed => 1 - Math.exp(-dt * speed);
    const talking = s.speaking && !s.pause;
    nextBlink -= dt;
    if (nextBlink <= 0 && !blinkDir) { blinkDir = 1; doubleBlink = rnd() < 0.15; nextBlink = (s.tired ? 1.5 : 2.2) + rnd() * 4; }
    const speed = s.tired ? 7 : 12;
    if (blinkDir === 1) { blink = Math.min(1, blink + dt * speed); if (blink === 1) blinkDir = -1; }
    else if (blinkDir === -1) {
      blink = Math.max(0, blink - dt * speed * 0.6);
      if (!blink) { blinkDir = 0; if (doubleBlink) nextBlink = 0.09; }
    }

    nextLook -= dt;
    if (nextLook <= 0) {
      const away = talking && rnd() < 0.24;
      glanceX = (rnd() - 0.5) * (away ? 0.28 : 0.056);
      glanceY = (rnd() - 0.5) * 0.034 - (away ? 0.05 : 0);
      nextLook = away ? 0.29 : 0.3 + rnd() * 1.4;
    }
    let x = 0, y = 0, distance = 1;
    if (s.lookAt && eyes.length) {
      target.setFromMatrixPosition(eyes[0].matrixWorld);
      if (eyes[1]) target.lerp(dir.setFromMatrixPosition(eyes[1].matrixWorld), 0.5);
      target.subVectors(s.lookAt, target);
      distance = target.length();
      head.getWorldQuaternion(parentInv).invert();
      dir.copy(target).applyQuaternion(parentInv);
      x = Math.atan2(dir.dot(side), dir.dot(front));
      y = Math.atan2(dir.dot(up), Math.hypot(dir.dot(side), dir.dot(front)));
    }
    // Eyes acquire a target first. During a conversation the head settles
    // part-way toward it, keeping the actor's natural tilts and nods.
    const follow = s.engaged && s.lookAt ? 1 : 0;
    headX += (clamp(x * 0.62, -0.32, 0.32) * follow - headX) * damp(10);
    headY += (clamp(y * 0.54, -0.16, 0.16) * follow - headY) * damp(9);
    if (Math.abs(headX) + Math.abs(headY) > 0.0001) {
      head.quaternion.multiply(q.setFromAxisAngle(up, headX)).multiply(q.setFromAxisAngle(side, -headY));
    }
    eyeX += (clamp(x - headX, -0.37, 0.37) + glanceX - eyeX) * damp(35);
    eyeY += (clamp(y - headY, -0.25, 0.25) + glanceY - eyeY) * damp(32);
    if (s.lookAt) for (const e of eyes) {
      const convergence = Math.sign(e.position.z) * Math.min(0.055, 0.031 / Math.max(0.3, distance));
      e.quaternion.copy(rotations.get(e)).premultiply(q.setFromAxisAngle(up, eyeX - convergence)).premultiply(q.setFromAxisAngle(side, -eyeY));
    }
    const close = Math.max(THREE.MathUtils.smoothstep(blink, 0, 1), s.tired ? 0.23 : 0);
    // The pivot is in the lid itself, not at the centre of the eyeball.
    // Slide along the cornea. Lin's lid weights peak at 0.58, Su's at 0.7.
    const travel = person.role === 'lin' ? 1.14 : person.role === 'su' ? 1.01 : 0.89;
    for (const l of lids.top) {
      l.quaternion.copy(rotations.get(l)).premultiply(q.setFromAxisAngle(side, 0.13 * close));
      lift(l, -travel * close + 0.45 * eyeY * (1 - close), 0, 0.20 * close);
    }
    for (const l of lids.bottom) {
      l.quaternion.copy(rotations.get(l)).premultiply(q.setFromAxisAngle(side, -0.05 * close));
      lift(l, 0.56 * close + 0.18 * eyeY * (1 - close), 0, 0.21 * close);
    }

    // Vary vowel duration, stress and lip rounding independently. All distances
    // below are in the Biped's centimetres, in the rest frame of the head.
    if (talking) syll += dt * (4.35 + 0.93 * Math.sin(t * 1.7) + 0.72 * Math.sin(t * 5.3));
    // Lin's original rig remains visible at a distance, during streaming and
    // in stock mode. A recorded zero means a lip seal. Null keeps the fallback.
    const voice = talking && person.role === 'lin' ? s.voice : null;
    const opening = voice?.linJaw, rounding = voice?.linRound;
    const recorded = Number.isFinite(opening) && Number.isFinite(rounding);
    const stress = recorded ? Math.max(opening, rounding) : 0.68 + 0.19 * Math.sin(2.3 * t + phase) + 0.13 * Math.sin(9 * t);
    const vowel = recorded ? opening : talking ? Math.max(0, 0.35 + 0.65 * Math.sin(syll * Math.PI * 2)) * stress : 0;
    const targetRound = recorded ? rounding : (0.5 + 0.5 * Math.sin(syll * 2.37)) * vowel;
    jawOpen += (vowel - jawOpen) * damp(recorded ? 38 : talking ? 24 : 18);
    round += (targetRound - round) * damp(recorded ? 32 : 22);
    if (jaw) jaw.quaternion.copy(rotations.get(jaw)).premultiply(q.setFromAxisAngle(side, jawOpen * 0.15));
    interest += ((s.engaged && !s.annoyed ? 1 : 0) - interest) * damp(3.6);
    const wantUp = (s.question ? 0.65 : 0) + (talking ? 0.38 * stress : 0.12 * interest) + 0.06 * Math.sin(1.8 * t + phase);
    browUp += (wantUp - browUp) * damp(5);
    knit += ((s.annoyed ? 1 : 0) - knit) * damp(4);
    if (lead) {
      // A phrase accent lasts longer than an individual vowel. Let the
      // upper lip anticipate rounding, with slower recovery in the cheek.
      const envelope = Math.max(0, Math.sin(3.8 * t + phase + .4 * Math.sin(1.9 * t)));
      const accent = recorded ? stress : talking ? stress * (.23 + .77 * envelope) : .085 * interest;
      liftAccent += (accent - liftAccent) * damp(accent > liftAccent ? 11 : 5);
      const seal = talking ? .5 + .5 * Math.sin((syll + .16) * 2.37) : 0;
      const targetPurse = recorded ? rounding : seal * vowel;
      purse += (targetPurse - purse) * damp(31);
      const tension = talking ? .56 * Math.max(0, vowel - targetPurse) + .44 * liftAccent : 0;
      cheekTension += (tension - cheekTension) * damp(14);
    }
    for (const br of brows) {
      const asym = 1 + 0.14 * Math.sin(2.1 * t + phase) * Math.sign(br.position.z);
      lift(br, Math.min(.64, .32 * browUp + .45 * liftAccent) * asym - (inner.includes(br) ? 0.2 * knit : 0), -0.14 * knit);
    }
    for (const br of cheeks) {
      const asym = 1 + .11 * Math.sin(phase + t * 2) * Math.sign(br.position.z);
      lift(br, .09 * interest + .09 * jawOpen + .055 * close + .52 * cheekTension * asym - (lead ? .21 * round : 0),
        .13 * cheekTension - .15 * purse, .16 * cheekTension);
    }
    for (const br of corners) lift(br, 0.11 * interest - 0.13 * knit - 0.12 * jawOpen, 0.07 * interest + 0.12 * jawOpen - 0.36 * round, 0.16 * round);
    for (const br of lips) lift(br, .13 * jawOpen + .22 * cheekTension - .16 * purse,
      .055 * cheekTension - .084 * purse, .17 * round + .23 * purse);
    head.updateMatrixWorld(true);
  }
  return { update, get jaw() { return jawOpen; }, get blink() { return blink; }, bones: { jaw: !!jaw, lids: lids.top.length, brows: brows.length, eyes: eyes.length } };
}
