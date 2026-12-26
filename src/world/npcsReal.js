// Old Lin and Ms. Su as real people (Rocketbox avatars, see people.js), with the same interface as
// npcs.js: { group, chars, byId, getSpeakerPosition, update }. byId.lin.torso is a chest-mounted
// holder (metres, facing his front) so Mission One's pouch attaches exactly as before.
import * as THREE from 'three';
import { footContacts } from './footContacts.js';
import { L, npcs as npcLayout } from './layout.js';
import { createPerson } from './people.js';
import { addGlasses } from './glasses.js';
import { createFace } from './face.js';
import { conversationPose } from './conversationPose.js';

const std = (o) => new THREE.MeshStandardMaterial(o);

export function createRealNpcs(people) {
  const group = new THREE.Group(); group.name = 'npcs';
  let close = null, requested = false;
  const contacts = footContacts(group, npcLayout.list.length);
  const chars = npcLayout.list.map((spec) => {
    const person = createPerson(people, spec.id);
    const root = person.root; root.name = `npc-${spec.id}`;
    if (spec.id === 'su') addGlasses(person, 'rimless');                     // (before placing: fitted in her own frame)
    root.position.set(spec.x, L.deckY, spec.z); root.rotation.y = spec.yaw;
    group.add(root);
    // the pouch's holder: follows the chest, oriented with the body (old torso frame: origin ~0.27 m below the chest bone)
    const torso = new THREE.Group(); torso.position.set(0, -0.27, 0);
    person.anchors.chest.add(torso); group.add(person.anchors.chest);
    const c = { id: spec.id, spec, root, person, torso, talkPick: 0, wasSpeaking: false, reaction: null, face: createFace(person), pose: conversationPose(person), nodT: 0, listening: 0, look: new THREE.Vector3(), headOffset: new THREE.Vector3(spec.x, L.deckY + spec.height * 0.91, spec.z) };
    if (spec.id === 'su') {                                                   // her folding umbrella
      const umb = new THREE.Group(); umb.visible = false;
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.79, 8), std({ color: 0x1a1a1a, roughness: 0.5 })); shaft.position.y = 0.395;
      const canopy = new THREE.Mesh(new THREE.ConeGeometry(0.58, 0.3, 14, 1, true), std({ color: 0x6b2a36, roughness: 0.45, side: THREE.DoubleSide })); canopy.position.y = 0.77;
      umb.add(shaft, canopy); group.add(umb);
      // The imported hand pivot is at the wrist. Centre the handle between
      // the knuckle and the curled end of the middle finger.
      const finger = 'Bip01_' + person.umbrellaHand + '_Finger2';
      c.umbrella = { holder: umb, canopy, knuckle: root.getObjectByName(finger), tip: root.getObjectByName(finger + '2') };
    }
    return c;
  });
  const byId = Object.fromEntries(chars.map((c) => [c.id, c]));
  const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _grip = new THREE.Vector3();   // (also used by the nod)

  function getSpeakerPosition(id) { const c = byId[id]; return c ? c.headOffset : npcLayout.pairFocus; }

  function update(t, dt, { activeSpeaker = null, interacting = false, playerPos = null, umbrella = 0, voice = null, eye = null } = {}) {
    const lin = byId.lin;
    // Keep the startup path and shader warm-up independent of this optional asset.
    if (!requested && eye && eye.distanceToSquared(lin.root.position) < 36 * 36) {
      requested = true;
      if (new URLSearchParams(globalThis.location?.search).get('lin') !== 'stock') {
        import('./linClose.js').then(m => m.loadLin(group, lin)).then(update => { close = update; })
          .catch(err => console.warn('Old Lin close-up unavailable, using original cast.', err));
      }
    }
    if (close) lin.root.visible = true;  // keep the original foot-contact solver active
    contacts.begin();
    for (const c of chars) {
      const speaking = activeSpeaker === c.id;
      if (speaking && !c.wasSpeaking) c.talkPick = 1 - c.talkPick;            // a different gesture set each line
      c.wasSpeaking = speaking;
      let targetYaw = c.spec.yaw;
      if (c.reaction && t > c.reaction.until) c.reaction = null;
      if (interacting && playerPos) targetYaw = Math.atan2(playerPos.x - c.spec.x, playerPos.z - c.spec.z);
      else if (c.reaction && c.reaction.faceTo) targetYaw = Math.atan2(c.reaction.faceTo[0] - c.spec.x, c.reaction.faceTo[1] - c.spec.z);
      c.pose.prepare(dt, targetYaw, speaking && !voice?.pause, interacting, c.umbrella ? umbrella : 0);
      const rain = c.umbrella && umbrella > 0.5;
      let state = rain ? (speaking ? 'umbrellaTalk' : 'umbrellaListen') : speaking ? (c.talkPick ? 'talk2' : 'talk1') : 'idle';
      if (c.reaction && !speaking && !rain) state = { sorry: 'wave', fine: 'shrug', scold: 'angry' }[c.reaction.kind] || state;
      c.person.play(state, 0.5);
      c.person.setUmbrella(c.umbrella ? umbrella : 0);
      c.person.update(dt, null, c.pose.apply);
      c.torso.rotation.y = c.pose.twist;
      contacts.add(c.person);
      // the face: talking (jaw on the phrases, still in the pauses), brows on questions, eyes on
      // whoever matters (the player if you're talking to them, otherwise the other one)
      const other = chars.find((o) => o !== c);
      // A listener looks to the speaker after acknowledging the player,
      // then checks back with the player. The eyes lead the head in face.js.
      c.listening = interacting && activeSpeaker === other?.id ? c.listening + dt : 0;
      if (interacting && eye) {
        c.look.copy(eye);
        if (other && c.listening > 0) {
          const elapsed = c.listening % 3.8;
          const glance = THREE.MathUtils.smoothstep(elapsed, 0.85, 1.10) * (1 - THREE.MathUtils.smoothstep(elapsed, 2.05, 2.38));
          c.look.lerp(other.headOffset, 0.63 * glance);
        }
      } else if (c.reaction?.faceTo) c.look.set(c.reaction.faceTo[0], c.headOffset.y, c.reaction.faceTo[1]);
      else if (other) c.look.copy(other.headOffset);
      const ph = voice && speaking ? voice.phrase : null;
      // The stock Lin and the streamed portrait share the same recording clock.
      // Other speakers and unrecorded lines retain the procedural phrase animation.
      c.face.update(dt, { speaking, voice: c === lin ? voice : null, engaged: interacting, pause: !!(ph && voice.pause), question: !!(ph && ph.question), annoyed: !!(c.reaction && c.reaction.kind === 'scold'), lookAt: c.look });
      if (dt > 0 && c.nodT > 0) {                                                       // a listener's nod
        c.nodT = Math.max(0, c.nodT - dt);
        const k = Math.sin((1 - c.nodT / 0.45) * Math.PI) * 0.12, side = new THREE.Vector3(Math.cos(c.root.rotation.y), 0, -Math.sin(c.root.rotation.y));
        const hd = c.person.bones.head; hd.parent.getWorldQuaternion(_q); hd.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(side.applyQuaternion(_q.invert()), k)); c.root.updateMatrixWorld(true);
      }
      // live head position for voices / targeting
      c.person.bones.head.getWorldPosition(c.headOffset); c.headOffset.y += 0.08;
      if (c === lin && close) close(dt, { speaking, interacting, voice, eye });
      if (c.umbrella) {
        const h = c.umbrella.holder;
        h.visible = umbrella > 0.02;
        if (h.visible) {
          const { knuckle, tip } = c.umbrella;
          if (knuckle && tip) {
            knuckle.getWorldPosition(h.position);
            h.position.lerp(tip.getWorldPosition(_grip), 0.56);
            h.position.y -= 0.045;
          } else h.position.copy(c.person.anchors.umbrella.position);
          h.quaternion.copy(_q.setFromEuler(_e.set(0.05, c.root.rotation.y, -0.12, 'YXZ')));   // leaning a little toward Old Lin
          const u = umbrella; c.umbrella.canopy.scale.set(0.15 + 0.85 * u, 0.5 + 0.5 * u, 0.15 + 0.85 * u);
        }
      }
    }
  }
  // a bump: turn to whoever it was, and gesture for a moment
  function react(id, kind, faceTo, until) { const c = byId[id]; if (c) c.reaction = { kind, faceTo, until }; }
  // the listener's "嗯": a small nod (the sound is audio.js's 'hum')
  function nod(id) { const c = byId[id]; if (c) c.nodT = 0.45; }
  return { group, chars, byId, getSpeakerPosition, update, react, nod };
}

// Frame only the existing conversation. No teleport, body motion, changed reach
// or FOV override in photo mode. Restore the player's own projection on exit.
export function portraitLens(camera, lin, dt, dialogue, reduced) {
  const before = camera.zoom;
  let desired = 1;
  if (dialogue && lin?.closeActive && !reduced) {
    const distance = camera.position.distanceTo(lin.headOffset);
    const height = 2 * distance * Math.tan(camera.fov * Math.PI / 360);
    const handover = lin.torso.getObjectByName('pouch-lin')?.visible;
    const close = .44;
    const wide = Math.max(1.10, .53 / Math.max(.24, camera.aspect));
    // Move at a steady proportional rate through each stop of the lens.
    const frame = handover ? wide * Math.pow(close / wide, lin.linReaction || 0) : close;
    desired = THREE.MathUtils.clamp(height / frame, 1, 8);
  }
  const zoom = THREE.MathUtils.damp(before, desired, desired > before ? 4 : 11, dt);
  camera.zoom = Math.abs(zoom - desired) < .001 ? desired : zoom;
  if (camera.zoom !== before) camera.updateProjectionMatrix();
}

// A handover needs both the eyes and the seal in frame. Move only the sight
// line; positional audio and the interaction cone continue to use the head.
export function portraitDrop(lin) {
  if (!lin?.closeActive) return 0;
  return lin.torso.getObjectByName('pouch-lin')?.visible ? THREE.MathUtils.lerp(.175, .041, lin.linReaction || 0) : .041;
}
