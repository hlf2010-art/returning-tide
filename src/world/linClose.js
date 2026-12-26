// The named character at the river only. Keep the original simulation, voice,
// interactions and chest socket alive. Other uses of cast.lin stay unchanged.
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PEOPLE_LAYER } from './peopleReflect.js';
import { surface } from './linSurface.js';
import { refineEyes, refineLids } from './ocular5.js';
import { refineMouth } from './oral5.js';
import { linDelivery } from './linDelivery.js';
import { bindActing } from './acting4.js';

const { damp, clamp, smoothstep } = T.MathUtils;
const wrap = x => Math.atan2(Math.sin(x), Math.cos(x));

export async function loadLin(group, c) {
  const gl = await new GLTFLoader().loadAsync('./people/lin-close.glb');
  return bindLin(group, c, gl);
}

export function bindLin(group, c, gl) {
  const root = gl.scene, mixer = new T.AnimationMixer(root);
  const idle = mixer.clipAction(T.AnimationClip.findByName(gl.animations, 'Idle')).play();
  const talk = mixer.clipAction(T.AnimationClip.findByName(gl.animations, 'Talk')).setEffectiveWeight(0).play();
  const head = root.getObjectByName('head'), neck = root.getObjectByName('neck_01');
  const focus = new T.Vector3(), delta = new T.Quaternion(), angles = new T.Euler();
  const cq = new T.Quaternion(), hq = new T.Quaternion(), nq = new T.Quaternion();
  const faces = [];
  root.name = 'lin-close';
  root.visible = false;
  root.scale.setScalar(c.spec.height / 1.684);
  surface(root);
  refineEyes(root);
  refineLids(root);
  refineMouth(root);
  root.traverse(o => {
    if (!o.isMesh) return;
    o.layers.enable(PEOPLE_LAYER);
    o.frustumCulled = false;
    const m = o.material;
    if (m.map) m.map.anisotropy = 4;
    if (m.name === 'brows' || m.name === 'whiskers') o.castShadow = false;
    if (o.morphTargetDictionary?.Jaw !== undefined &&
        ['portrait', 'oral', 'brows', 'whiskers', 'low-poly'].includes(m.name)) faces.push(o.morphTargetInfluences);
    else o.geometry.morphAttributes = {};
  });
  if (!faces.length || !head || !neck) throw new Error('Incomplete Old Lin rig');
  const hold = supportPouch(root);
  const act = bindActing(root);
  const beat = new Float32Array(10);
  group.add(root);
  let pouch = null, pouchZ = 0;
  let blend = 0, time = 0, turn = 0, tilt = 0, jaw = 0, round = 0, applied = false;
  return function update(dt, {speaking, interacting, voice, eye}) {
    const distance = eye ? eye.distanceTo(c.root.position) : Infinity;
    root.visible = distance < (root.visible ? 17 : 14);
    c.root.visible = !root.visible;
    c.closeActive = root.visible;
    // The padded jacket is deeper than the original shirt. Do not move
    // the game-world holder or lose its original offset on the far LOD.
    if (!pouch) {
      pouch = c.torso.getObjectByName('pouch-lin');
      if (pouch) pouchZ = pouch.position.z;
    }
    if (pouch) pouch.position.z = pouchZ + (root.visible ? .071 : 0);
    if (!root.visible) return;
    root.position.copy(c.root.position);
    root.rotation.y = c.root.rotation.y;
    if (applied) {
      head.quaternion.copy(hq);
      neck.quaternion.copy(nq);
    }
    time += dt;
    const active = speaking && !voice?.pause;
    blend = damp(blend, speaking ? .85 : 0, 6, dt);
    idle.setEffectiveWeight(1 - blend);
    talk.setEffectiveWeight(blend);
    hold.restore();
    mixer.update(dt);
    hq.copy(head.quaternion);
    nq.copy(neck.quaternion);
    applied = true;
    const aim = c.look || eye;
    focus.copy(root.position);
    focus.y += 1.568 * root.scale.y;
    const dx = aim.x - focus.x, dz = aim.z - focus.z;
    const yaw = wrap(Math.atan2(dx, dz) - root.rotation.y);
    const pitch = Math.atan2(aim.y - focus.y, Math.max(.3, Math.hypot(dx, dz)));
    turn = damp(turn, clamp(yaw * .87, -.73, .73), 10, dt);
    tilt = damp(tilt, clamp(pitch * .76, -.24, .2), 9, dt);
    const nod = c.nodT > 0 ? .11 * Math.sin(Math.PI * c.nodT / .45) : 0;
    linDelivery(beat, speaking ? voice?.linCue : null, dt);
    const lift = voice?.phrase?.question && speaking ? .12 : 0;
    const amount = speaking ? (voice?.linJaw ?? (active ? c.face.jaw : 0)) : 0;
    jaw = damp(jaw, clamp(amount || 0, 0, 1), 38, dt);
    round = damp(round, (speaking ? voice?.linRound : null) ?? (jaw * (.43 + .34 * Math.sin(time*10.6))), 32, dt);
    // The base clip supplies breathing and conversational rhythm. Add the
    // turn after sampling and restore before the next pass, even while paused.
    delta.setFromEuler(angles.set(-tilt + nod + beat[4] - .025 * jaw, turn, 0, 'YXZ'));
    neck.quaternion.premultiply(cq.identity().slerp(delta, .42));
    head.quaternion.premultiply(cq.identity().slerp(delta, .58));
    const glance = clamp(beat[3] + (yaw - turn)*3.25 + .06*Math.sin(time*2.1), -.94, .94);
    const up = clamp(.26 - beat[2] + (pitch - tilt)*3.5, -.85, .93);
    for (const w of faces) {
      w[0] = .045 + .955*smoothstep(c.face.blink || 0, 0, 1);
      w[1] = jaw * .226; w[2] = round * .236;
      w[3] = Math.max(0, (interacting ? .061 : .026) + jaw * .04 + beat[1]);
      w[4] = .08 + lift + .09*jaw + beat[0];
      w[5] = Math.max(0, glance); w[6] = Math.max(0, -glance);
      w[7] = Math.max(0, up); w[8] = Math.max(0, -up);
    }
    act(dt, time, { speaking: active, engaged: interacting, question: !!(speaking && voice?.phrase?.question), jaw, round });
    root.updateMatrixWorld(true);
    if (pouch?.visible) hold.solve(pouch);
    head.getWorldPosition(c.headOffset);
    c.headOffset.y = focus.y - .017;
    c.headOffset.x += .068 * Math.sin(root.rotation.y + turn);
    c.headOffset.z += .068 * Math.cos(root.rotation.y + turn);
  };
}

// Two-bone IK for the actual handoff prop. All target offsets are metres
// in the envelope frame. Its local Y is the outward normal, +Z is down.
function supportPouch(root) {
  const vec=(x,y,z)=>new T.Vector3(x,y,z),q=()=>new T.Quaternion();
  const frame=(a,b)=>{
    const y=b.clone().normalize(),z=a.clone().cross(y).normalize();
    return q().setFromRotationMatrix(new T.Matrix4().makeBasis(y.clone().cross(z),y,z));
  };
  const saved=new Map();
  const bone=name=>root.getObjectByName(name);
  const arms=[1,-1].map(s=>{
    const k=s>0?'_l':'_r';
    const upper=bone('upperarm'+k),lower=bone('lowerarm'+k),hand=bone('hand'+k);
    const hinge=lower.position.clone().cross(hand.position).normalize();
    const fingers=['index','middle','ring','pinky'].flatMap(n=>[1,2,3].map(j=>bone(n+'_0'+j+k)));
    const palm=frame(fingers[0].position.clone().sub(fingers[9].position),fingers[3].position);
    return {s,upper,lower,hand,fingers,palm,baseU:frame(hinge,lower.position).invert(),baseL:frame(hinge,hand.position).invert()};
  });
  return {
    restore(){ for(const [b,r] of saved)b.quaternion.copy(r);saved.clear(); },
    solve(bag){
      bag.updateWorldMatrix(true,false);
      const centre=bag.getWorldPosition(vec()),orient=bag.getWorldQuaternion(q());
      const size=root.getWorldScale(vec()).x;
      for(const {s,upper,lower,hand,fingers,palm,baseU,baseL} of arms){
        for(const b of [upper,lower,hand,...fingers])saved.set(b,b.quaternion.clone());
        const target=vec(.194*s,.0302,.126).applyQuaternion(orient).add(centre);
        const start=upper.getWorldPosition(vec());
        const axis=target.sub(start),a=lower.position.length()*size,b=hand.position.length()*size;
        const d=clamp(axis.length(),Math.abs(a-b)+.0001,a+b-.0001);axis.normalize();
        const pole=vec(.50*s,-.38,1).applyQuaternion(orient);
        pole.addScaledVector(axis,-pole.dot(axis)).normalize();
        const m=(a*a-b*b+d*d)/(2*d);
        const u=axis.clone().multiplyScalar(m).addScaledVector(pole,Math.sqrt(Math.max(0,a*a-m*m)));
        const l=axis.multiplyScalar(d).sub(u),h=u.clone().cross(l).normalize();
        const up=frame(h,u).multiply(baseU),fore=frame(h,l).multiply(baseL);
        const grip=orient.clone().multiply(frame(vec(s*.55,0,-.835),vec(-s*.835,0,-.55))).multiply(palm.clone().invert());
        upper.quaternion.copy(upper.parent.getWorldQuaternion(q()).invert().multiply(up));
        lower.quaternion.copy(up.clone().invert().multiply(fore));
        hand.quaternion.copy(fore.invert().multiply(grip));
        const curl=vec(1,0,0).applyQuaternion(palm);
        fingers.forEach((f,j)=>f.quaternion.setFromAxisAngle(curl,s*[.24,.13,.04][j%3]));
        upper.updateMatrixWorld(true);
      }
    }
  };
}
