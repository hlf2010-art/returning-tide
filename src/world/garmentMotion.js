// Local, relative blend shapes on the two speakers' skinned meshes. Author
// the deltas once in the Rocketbox bind frame (Z up, centimetres). The same
// shapes reach the shadow pass and the image in the paving.
import * as THREE from 'three';

const { smoothstep, clamp } = THREE.MathUtils;

function shape(mesh, hair, su) {
  const src = mesh.geometry;
  const { position: p, normal, skinIndex, skinWeight } = src.attributes;
  if (!src.index || !skinWeight || src.morphAttributes.position) return;
  // Share the immutable vertex/index streams, never add morphs to the
  // template reused by the crowd, the figure study or another actor.
  const g = new THREE.BufferGeometry().setIndex(src.index);
  for (const [key, attr] of Object.entries(src.attributes)) g.setAttribute(key, attr);
  for (const { start, count, materialIndex } of src.groups) g.addGroup(start, count, materialIndex);
  g.morphTargetsRelative = true;
  const delta = () => new THREE.BufferAttribute(new Float32Array(3*p.count), 3);
  const fold = delta(), lift = delta();
  g.morphAttributes.position = [fold, lift];
  const crease = hair ? null : delta(), stretch = hair ? null : delta();
  if (!hair) g.morphAttributes.normal = [crease, stretch];
  const hem = su && mesh.material.name === 'f016_body' ? delta() : null;
  const ripple = hem ? delta() : null;
  if (hem) {
    g.morphAttributes.position.push(hem);
    g.morphAttributes.normal.push(ripple);
  }
  // Measured bind elbow centres (absolute X, Y, Z), in centimetres.
  // in the bind mesh. Index the two sleeves separately so gesturing with
  // one hand cannot rumple both cuffs or change the shared crowd rig.
  const elbow = hem ? [35.89, 6.28, 120.98] : mesh.material.name === 'm008_body' ? [41.61, 1.92, 122.99] : null;
  const sleeves = elbow ? [delta(), delta()] : null;
  const folds = sleeves && [delta(), delta()];
  if (sleeves) {
    g.morphAttributes.position.push(...sleeves);
    g.morphAttributes.normal.push(...folds);
  }
  const weights = mesh.skeleton.bones.map(b => /Spine|Clavicle|UpperArm|Forearm/.test(b.name) ? 1 : 0);
  let bottom = Infinity, top = -Infinity;
  for (const i of src.index.array) {
    bottom = Math.min(bottom,p.getZ(i));
    top = Math.max(top,p.getZ(i));
  }
  const seen = new Uint8Array(p.count);
  for (const i of src.index.array) {
    if (seen[i]) continue;
    seen[i] = 1;
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (hair) {
      // Pin the roots. The two sides of the bob settle at different rates.
      const tip = (su ? 2.55 : .17) * (1 - smoothstep(z,bottom,top - .01));
      fold.setXYZ(i, tip * (.91+.12*Math.sin(y)), -.35*tip, tip*.18*Math.sign(x));
      lift.setXYZ(i, tip*.22, tip*.63, tip*.31);
      continue;
    }
    // Include both sides of the lining. Avoid the bare legs which use
    // the lower island in this part of the original atlas.
    if (hem && z >= 40 && z < 72 && (z >= 60 || src.attributes.uv.getY(i) >= .28)) {
      const loose = 1 - smoothstep(z, 44, 72), dy = y - 3.5;
      const pleat = Math.sin(.32*x + .15*z + .25*dy);
      // A small twist about the waist, fading to zero above the knee.
      hem.setXYZ(i, -.066*dy*loose, .06*x*loose, .54*pleat*loose);
      ripple.setXYZ(i, -.07*normal.getY(i)*loose, .07*normal.getX(i)*loose, .13*pleat*loose);
    }
    let jacket = 0;
    for (let j = 0; j < 4; j++) jacket += weights[skinIndex.getComponent(i,j)] * skinWeight.getComponent(i,j);
    if (jacket <= 0) continue;
    const side = Math.sign(x), span = Math.abs(x);
    if (sleeves && span > 22) {
      const limb = side > 0 ? 0 : 1;
      const d = (span - elbow[0])*.71 - (z - elbow[2])*.70;
      const front = y - elbow[1];
      const compression = (1 - smoothstep(Math.abs(d), 5, 16))
        * (1 - smoothstep(front, -2, 6)) * jacket;
      const a = d * 1.11 + y * .35 + (span + z) * .24;
      const shift = (.38 * Math.sin(a) + .14 * Math.cos(1.8*a)) * compression;
      const tilt = .45 * Math.cos(a) * compression;
      sleeves[limb].setXYZ(i, normal.getX(i)*shift, normal.getY(i)*shift, normal.getZ(i)*shift);
      folds[limb].setXYZ(i, -.69 * side * tilt, 0, .72 * tilt);
    }
    const waist = smoothstep(z,80,95) * (1-smoothstep(z,127,147));
    const sleeve = smoothstep(span,18,30);
    const w = jacket * Math.max(waist, sleeve);
    const phase = z*.73 + span*.29 + side*y*.12;
    const wave = Math.sin(phase), slope = Math.cos(phase);
    const radial = clamp(y*.15,-1,1);
    fold.setXYZ(i, .19*w*wave*side, .26*w*wave*radial, .14*w*side);
    lift.setXYZ(i, .09*w*side, w*radial*(.25+.18*slope), .25*w*wave);
    const facing = Math.hypot(normal.getX(i),normal.getY(i)) * w;
    crease.setXYZ(i,-.054*side*facing*slope,0,-.15*facing*slope);
    stretch.setXYZ(i,.042*side*facing*wave,0,.13*facing*wave);
  }
  mesh.geometry = g;
  mesh.updateMorphTargets();
  return mesh.morphTargetInfluences;
}

export function garmentMotion(root, su) {
  const layers = [];
  root.traverse(mesh => {
    if (!mesh.isSkinnedMesh || !/_body$|_opacity$/i.test(mesh.material.name)) return;
    const hair = /_opacity$/i.test(mesh.material.name);
    const mix = shape(mesh, hair, su);
    if (mix) layers.push({ mix, hair });
  });
  const arms = ['L','R'].map(side => ['UpperArm','Forearm','Hand'].map(name =>
    root.getObjectByName('Bip01_' + side + '_' + name)));
  const upper = new THREE.Vector3(), elbow = new THREE.Vector3(), lower = new THREE.Vector3();
  let oldYaw, speed = 0, drag = 0, velocity = 0, twist = 0, twistRate = 0;
  return (dt, yaw, clock, speaking) => {
    const turn = yaw - (oldYaw ?? yaw);
    oldYaw = yaw;
    if (dt <= 0) return;
    const rate = clamp(Math.atan2(Math.sin(turn), Math.cos(turn)) / dt, -4, 4);
    const impulse = rate - speed;
    speed += impulse * (1-Math.exp(-dt*12));
    for (let t = Math.min(dt,.08); t > 0; t -= 1/90) {
      const h = Math.min(t,1/90);
      velocity += (-144*drag - 15*velocity - 68*impulse) * h;
      drag += velocity*h;
      twistRate += (-105*twist - 12*twistRate - 38*speed) * h;
      twist += twistRate*h;
    }
    for (const { mix, hair } of layers) {
      mix[0] = hair ? clamp(drag+.105*Math.sin(3.4*clock),-1,1) : clamp(.24*speed+.57*speaking,-1,1);
      mix[1] = hair ? .37*drag+.12*Math.sin(clock*2.7) : .61*Math.sin(clock*2.1) + .36*speaking;
      if (mix.length === 5) mix[2] = clamp(twist, -1, 1);
      if (mix.length >= 4) {
        // Follow the last completed pose with a little lag in the fabric.
        for (let j = 0; j < 2; j++) {
          const [shoulder, forearm, wrist] = arms[j];
          if (!shoulder || !forearm || !wrist) continue;
          elbow.setFromMatrixPosition(forearm.matrixWorld);
          upper.setFromMatrixPosition(shoulder.matrixWorld).sub(elbow).normalize();
          lower.setFromMatrixPosition(wrist.matrixWorld).sub(elbow).normalize();
          // A tailored sleeve retains its set even with a straight arm.
          const flex = .24 + .76 * smoothstep(upper.dot(lower), -.998, -.44);
          const index = mix.length - 2 + j;
          mix[index] += (flex - mix[index]) * (1 - Math.exp(-dt * 17));
        }
      }
    }
  };
}
