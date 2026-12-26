// The named character at the river only. Keep the original simulation, voice,
// interactions and chest socket alive. Other uses of cast.lin stay unchanged.
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PEOPLE_LAYER } from './peopleReflect.js';
import { supportPouch } from './linHands.js';
import { surface } from './linSurface.js';
import { refineEyes, refineLids } from './ocular5.js';
import { refineMouth } from './oral5.js';
import { linDelivery } from './linDelivery.js';
import { bindLinPerformance } from './linPerformance.js';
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
  const anchor = new T.Vector3();
  const focus = new T.Vector3(), delta = new T.Quaternion(), angles = new T.Euler();
  const cq = new T.Quaternion(), hq = new T.Quaternion(), nq = new T.Quaternion();
  const faces = [];
  let eyes;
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
    if (m.name === 'low-poly') eyes = o;
    if (m.map) m.map.anisotropy = 4;
    if (m.name === 'brows' || m.name === 'whiskers') o.castShadow = false;
    if (o.morphTargetDictionary?.Jaw !== undefined &&
        ['portrait', 'oral', 'brows', 'whiskers', 'low-poly'].includes(m.name)) faces.push(o.morphTargetInfluences);
    else o.geometry.morphAttributes = {};
  });
  if (!faces.length || !head || !neck) throw new Error('Incomplete Old Lin rig');
  const hold = supportPouch(root);
  const act = bindActing(root);
  const performance = bindLinPerformance(head, eyes);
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
    if (!root.visible) { c.linReaction = 0; return; }
    if (dt===0 && applied) { c.headOffset.copy(anchor); return; }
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
    const cue=speaking ? voice?.linCue : null;
    linDelivery(beat, cue, dt);
    const pose=performance.animate(dt, cue, c.face.blink||0, pouch?.visible, interacting);
    c.linReaction=pose.closer;
    const lift = voice?.phrase?.question && speaking ? .12 : 0;
    const amount = speaking ? (voice?.linJaw ?? (active ? c.face.jaw : 0)) : 0;
    jaw = damp(jaw, clamp(amount || 0, 0, 1), 38, dt);
    round = damp(round, (speaking ? voice?.linRound : null) ?? (jaw * (.43 + .34 * Math.sin(time*10.6))), 32, dt);
    // The base clip supplies breathing and conversational rhythm. Add the
    // turn after sampling and restore before the next pass, even while paused.
    delta.setFromEuler(angles.set(-tilt + nod + beat[4] - .025 * jaw + .274 * pose.seal - (interacting ? .048 : 0), turn + .057*pose.eyes, pose.tilt, 'YXZ'));
    neck.quaternion.premultiply(cq.identity().slerp(delta, .42));
    head.quaternion.premultiply(cq.identity().slerp(delta, .58));
    root.updateMatrixWorld(true);
    performance.sight(aim, beat, dt);
    const glance=pose.horizontal, up=pose.vertical;
    for (const w of faces) {
      w[0] = clamp(.014 + .986*smoothstep(pose.blink, 0, 1) + .12*pose.downward + .089*pose.relief + .064*pose.tension,0,1);
      w[1] = jaw * .226; w[2] = round * .236;
      w[3] = Math.max(0, (interacting ? .061 : .026) + jaw * .04 + beat[1] + .138*pose.relief - .087*pose.tension);
      w[4] = clamp(.08 + lift + .09*jaw + beat[0] - .058*pose.tension, 0, .78);
      w[5] = Math.max(0, glance); w[6] = Math.max(0, -glance);
      w[7] = Math.max(0, up); w[8] = Math.max(0, -up);
    }
    act(dt, time, { speaking: active, engaged: interacting, question: !!(speaking && voice?.phrase?.question), jaw, round, tension:pose.tension, relief:pose.relief });
    if (pouch?.visible) hold.solve(pouch, dt, voice?.linCue);
    head.getWorldPosition(c.headOffset);
    c.headOffset.y = focus.y - .017;
    c.headOffset.x += .068 * Math.sin(root.rotation.y + turn);
    c.headOffset.z += .068 * Math.cos(root.rotation.y + turn);
    anchor.copy(c.headOffset);
  };
}
