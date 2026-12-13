import assert from 'node:assert/strict';
import { Batch } from '../src/world/geo.js';
import { L } from '../src/world/layout.js';
import { buildSteps, streetContacts } from '../src/world/streetSurfaces.js';

const { x0, x1, halfW, steps } = L.stair;
const deck = new Batch(), rail = new Batch();
deck.floor(x1, L.deckEdgeX, -halfW, halfW, L.deckY, 4.8);
buildSteps(deck, rail);
const g = deck.geometry(), { position, normal, color, uv } = g.attributes;
const near = (a, b) => Math.abs(a - b) < 1e-5;
assert.equal(color.count, position.count);
const chamfers = new Set(), height = new Set();
for (let i = 6; i < position.count; i++) {
  const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
  assert.ok(normal.getX(i) <= 0 && normal.getY(i) >= 0 && normal.getZ(i) === 0);
  assert.ok(near(Math.hypot(normal.getX(i), normal.getY(i)), 1));
  if (near(normal.getY(i), 1)) height.add(y);
  if (normal.getY(i) > .5 && normal.getY(i) < .9) chamfers.add(x.toFixed(2));
  // Both landings meet the stair. The upper landing shares its UV.
  if (near(x, x0)) assert.ok(near(y, L.curbH));
  if (near(x, x1)) assert.ok(near(y, L.deckY) && near(uv.getX(i), x1 / 4.8));
  assert.ok(near(uv.getY(i), -z / 4.8));
  if (near(Math.abs(z), halfW)) assert.ok(color.getX(i) < .5);
}
assert.equal(height.size, steps);
assert.equal(chamfers.size, 2 * (steps - 1));
assert.ok(!rail.empty);
assert.ok(position.count / 3 < 1100);
const contacts = streetContacts(), shadow = contacts.geometry.toNonIndexed();
assert.equal(contacts.material.depthWrite, false);
assert.equal(contacts.material.transparent, true);
assert.equal(shadow.attributes.color.itemSize, 4);
shadow.computeVertexNormals();
for (let i = 0; i < shadow.attributes.normal.count; i++) {
  assert.equal(shadow.attributes.normal.getY(i), 1);
  assert.ok(shadow.attributes.position.getX(i) <= L.deckEdgeX);
}
console.log('Street geometry OK', position.count / 3, 'deck sample triangles,', shadow.attributes.position.count / 3, 'contact triangles');
