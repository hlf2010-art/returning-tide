import assert from 'node:assert/strict';
import { beamSpans } from '../src/world/lobbyStone.js';

// Both sides of the open drum must terminate on the actual wall, including
// the non-quarter-metre east and south boundaries of the two arcades.
const flat = 6.8 * Math.cos(Math.PI / 8);
assert.deepEqual(beamSpans(-60, -35.4, -48, 0, 6.8), [[-60, -48 - flat], [-48 + flat, -35.4]]);
assert.deepEqual(beamSpans(-244, -212.6, -229, 8, 6.8), [[-244, -212.6]]);
for (const offset of [4, -4, 5.8, -5.8]) {
  const spans = beamSpans(-244, -212.6, -229, offset, 6.8);
  assert.equal(spans[0][0], -244);
  assert.equal(spans[1][1], -212.6);
  assert.ok(Math.abs(spans[1][0] + 229 + Math.abs(offset) - flat * Math.SQRT2) < 1e-9);
}
console.log('lobby stone and coffer spans ok');
