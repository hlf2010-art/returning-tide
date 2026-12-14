// The base pedestrian clips have little motion beyond the wrists. Keep the
// clip pose for occupied hands and layer a light tendon curl on free ones.
// Restore even unkeyed joints before AnimationMixer samples the next pose.
export function pedestrianHands(person) {
  const hands = ['L', 'R'].map(side => {
    const digits = [];
    for (let i = 0; i < 5; i++) {
      const chain = [];
      for (const tip of ['', '1', '2']) {
        const bone = person.root.getObjectByName('Bip01_' + side + '_Finger' + i + tip);
        if (bone) chain.push({ bone, pose: bone.quaternion.clone() });
      }
      digits.push(chain);
    }
    return { digits, hand: person.bones[side], left: side === 'L', active: false };
  });
  function restore() {
    for (const h of hands) if (h.active) {
      for (const chain of h.digits) for (const j of chain) j.bone.quaternion.copy(j.pose);
      h.active = false;
    }
  }
  function apply(phase, weight, busyL, busyR) {
    if (weight <= 0) return;
    for (const h of hands) {
      if (!h.hand || (h.left ? busyL : busyR)) continue;
      h.active = true;
      const sign = h.left ? 1 : -1;
      for (let i = 0; i < 5; i++) {
        const chain = h.digits[i];
        const curl = weight * (.21 + .055*i + sign * .081 * Math.sin(phase - i*.26));
        for (let k = 0; k < chain.length; k++) {
          const { bone, pose } = chain[k];
          pose.copy(bone.quaternion);
          if (i === 0 && k === 0) bone.rotateY(sign * curl * .51);
          else bone.rotateZ(curl * (i === 0 ? .34 : k === 1 ? 1.03 : .59));
          if (i && k === 0) bone.rotateY(-sign * weight * (i - 2) * .022);
        }
      }
      h.hand.updateMatrixWorld(true);
    }
  }
  return { restore, apply };
}
