import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createPoseBlend } from '../src/engine/poseBlend.js';
import { updateHead, createHeadMotion } from '../src/engine/headMotion.js';

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);
for (const hz of [15, 20, 30, 60, 120]) {
  const mixer = new THREE.AnimationMixer(new THREE.Group());
  const clips = () => Object.fromEntries(['idle', 'walk', 'jog', 'talk', 'umbrella'].map(name =>
    [name, mixer.clipAction(new THREE.AnimationClip(name, name === 'jog' ? 0.6 : 1, []))]));
  const body = clips(), arm = clips(), pose = createPoseBlend(body, arm);
  const weight = a => a.isScheduled() ? a.getEffectiveWeight() : 0;
  const sum = actions => Object.values(actions).reduce((n, a) => n + weight(a), 0);
  const advance = dt => {
    pose.update(dt);
    mixer.update(dt);
    near(sum(body), 1);
    near(sum(arm), 1);
  };
  pose.play('idle', 0);
  arm.umbrella.play();
  advance(0);
  pose.play('walk', 0.4);
  pose.setGait(0.33, { walk: 1.32 });
  near(body.walk.timeScale, 0.25);
  near(arm.walk.timeScale, 0.25);
  for (let i = 0; i < hz / 5; i++) advance(1 / hz);
  near(weight(body.walk), 0.5);
  pose.setUmbrella(0.4);
  near(weight(arm.walk), 0.3);
  pose.play('jog', 0.4);
  near(body.jog.time / 0.6, body.walk.time);
  near(weight(body.walk), 0.5);
  advance(1 / hz);
  const previous = weight(body.walk), time = body.walk.time;
  pose.play('walk', 0.3);
  near(weight(body.walk), previous);
  near(body.walk.time, time);
  for (const name of ['idle', 'talk', 'umbrella', 'walk', 'idle']) {
    pose.play(name, 0.3);
    advance(1 / hz);
  }
  pose.play('talk', 0);
  advance(0);
  near(weight(body.talk), 1);
  near(weight(arm.talk), 0.6);
  assert.equal(Object.values(body).filter(a => a.isScheduled()).length, 1);
  pose.setUmbrella(0);
  pose.play('missing', 0.35);
  for (let i = 0; i < hz; i++) advance(1 / hz);
  assert.equal(pose.state, 'idle');
  near(weight(arm.idle), 1);
  const h = createHeadMotion();
  for (let i = 0; i < hz; i++) {
    updateHead(h, 1 / hz, { stride: 2 * i / hz, speed: 2, walk: 2, run: 4, lateral: 1, forwardAccel: 3,
      yawRate: 1, impact: i === 0 ? 4 : 0, breath: 0.8, reducedMotion: true });
    for (const v of [h.x, h.y, h.z, h.pitch, h.rollOut]) near(v, 0);
  }
}
console.log('PASS  interrupted pose blends, arm weights, stride phase and reduced camera motion at 15–120 Hz');
