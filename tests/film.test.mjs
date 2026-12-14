import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { makeCamera, meshFromDepth, pose, SHOTS, DURATION, WATERLINE } from '../src/film/camera.js';

assert.throws(() => meshFromDepth(SHOTS[0], new Uint8Array(6)), /depth grid/);
for (const shot of SHOTS) {
  const data = readFileSync('public/film/' + shot.id + '.bin');
  assert.equal(readFileSync('public/film/' + shot.id + '.webp').toString('ascii', 8, 12), 'WEBP');
  const camera = makeCamera(shot);
  const { position, uv, leaf } = meshFromDepth(shot, data).attributes;
  if (shot.id === 'B') {
    const distance = (u,v) => -position.getZ(Math.round(v*216)*385 + Math.round(u*384));
    assert.ok(distance(.48,.375) > 500, 'skyline beyond the river');
    assert.ok(distance(.537,.52) < 14, 'pedestrian light in front of the skyline');
    assert.ok(distance(.49,.936) < 5 && distance(.49,.75) > 8, 'road recedes to the curb');
    assert.ok(distance(.112,.24) < 14, 'lamppost retains continuous depth');
    for (const u of [.135,.179,.224,.269,.301,.619,.75,.86]) {
      assert.equal(distance(u,.519),distance(u,.558), 'upper rail posts must stay vertical');
    }
    assert.equal(leaf.count, position.count);
    const pins = new Set();
    for (let i = 0; i < leaf.count; ++i) {
      if (!leaf.getW(i)) continue;
      assert.ok(leaf.getW(i) > 0 && leaf.getW(i) <= 1 && uv.getY(i) > .63);
      assert.ok(Math.hypot(leaf.getX(i), leaf.getY(i)) < 55);
      pins.add(leaf.getZ(i));
    }
    assert.ok(pins.size >= 50);
  } else assert.equal(leaf, undefined);
  const v = new Vector3(), edges = [];
  for (let i = 0; i < position.count; i++) {
    assert.ok(-position.getZ(i) >= shot.near - 1e-4 && -position.getZ(i) <= shot.far);
    if (uv.getX(i) === 1 || uv.getY(i) === 1 || !uv.getX(i) || !uv.getY(i)) edges.push(i);
  }
  // A few frames on either side of a cut used to expose 2 px of black
  // at the edge of the bank. Include the seek endpoint and half frames.
  for (let frame = 0; frame <= DURATION * 48; ++frame) {
    pose(camera, shot, frame / 48);
    camera.updateMatrixWorld();
    for (const i of edges) {
      v.fromBufferAttribute(position, i).project(camera);
      if (uv.getX(i) === 0) assert.ok(v.x < -1.003);
      if (uv.getX(i) === 1) assert.ok(v.x > 1.003);
      if (uv.getY(i) === 0) assert.ok(v.y < -1.003);
      if (uv.getY(i) === 1) assert.ok(v.y > 1.003);
    }
  }
  if (shot.id === 'C') {
    const water = meshFromDepth(shot, data, true).attributes;
    assert.ok(Math.abs(water.uv.getY(0) - (1 - WATERLINE)) < 1e-6);
    assert.ok(water.position.getZ(0) < -400);
    for (let i = 0; i < water.position.count; i++) {
      assert.equal(water.position.getY(i), water.position.getY(0));
    }
  }
}
console.log('Film depth grids, projected frame coverage and waterline passed.');
