// Thin members (world/thinMembers.js): every vertex knows its member's centre line and mean half-width,
// long rails come in short lengths, pickets written into one buffer keep their own lines, and the
// material's shader takes all of its additions on top of the finish it was made from.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ThinBatch, thinMaterial, thinMesh, thinUniforms, THIN_PX } from '../src/world/thinMembers.js';
import { streetFinishes } from '../src/world/streetFinishes.js';

const near = (a, b, e = 1e-5) => Math.abs(a - b) < e;

// a 3.5 cm rail 424 m long: centre line along z through (2.06, 4.1175), lengths of at most 2 m
{
  const b = new ThinBatch();
  b.member(2.06, 4.1, 0, 0.035, 0.035, 424);
  const g = b.geometry(), { position: p, thinAxis: a, thinAlong: d } = g.attributes;
  assert.equal(a.count, p.count); assert.equal(d.count, p.count);
  for (let i = 0; i < p.count; i++) {
    assert.ok(near(a.getX(i), 2.06) && near(a.getY(i), 4.1175) && near(a.getZ(i), p.getZ(i)), 'on the centre line, level with the vertex');
    assert.ok(near(a.getW(i), 0.07 / Math.PI), 'a square section\'s mean half-width');
    assert.ok(near(d.getZ(i), 1) && near(d.getX(i), 0) && near(d.getY(i), 0));
  }
  const zs = [...new Set(Array.from({ length: p.count }, (_, i) => +p.getZ(i).toFixed(4)))].sort((x, y) => x - y);
  assert.ok(zs.length >= 213, `cut into short lengths (${zs.length - 1})`);
  for (let i = 1; i < zs.length; i++) assert.ok(zs[i] - zs[i - 1] <= 2.0001);
  for (let i = 0; i < g.attributes.uv.count; i++) assert.ok(Number.isFinite(g.attributes.uv.getX(i)));
}

// a post: its line runs up the middle
{
  const b = new ThinBatch();
  b.box(2.06, 3.28, -10, 0.05, 0.82, 0.05);
  const { position: p, thinAxis: a, thinAlong: d } = b.geometry().attributes;
  for (let i = 0; i < p.count; i++) {
    assert.ok(near(a.getX(i), 2.06) && near(a.getZ(i), -10) && near(a.getY(i), p.getY(i)));
    assert.ok(near(d.getY(i), 1));
  }
}

// an arc of a handrail, given its line (its bounds' centre is off the axis), and pickets in one buffer
{
  const b = new ThinBatch(), line = { p: new THREE.Vector3(26.08, 4.17, 5), dir: new THREE.Vector3(0, 0, 1), half: 0.047 };
  const arc = new THREE.CylinderGeometry(0.054, 0.054, 10, 2, 5, true, 5 * Math.PI / 6, Math.PI / 3).rotateX(Math.PI / 2);
  b.add(arc, { x: 26.08, y: 4.17, z: 5, sy: 0.73, line });
  assert.equal(b.line, null, 'the line is only for that piece');
  const many = new THREE.BufferGeometry(), n = 6;
  many.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
  many.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  many.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  many.setAttribute('thinAxis', new THREE.BufferAttribute(new Float32Array(n * 4).fill(7), 4));
  many.setAttribute('thinAlong', new THREE.BufferAttribute(new Float32Array(n * 3).fill(0.5), 3));
  b.push(many);
  const { position: p, thinAxis: a } = b.geometry().attributes;
  const arcCount = p.count - n;
  for (let i = 0; i < arcCount; i++) {
    assert.ok(near(a.getX(i), 26.08) && near(a.getY(i), 4.17) && near(a.getZ(i), p.getZ(i)) && near(a.getW(i), 0.047));
    assert.ok(Math.hypot(p.getX(i) - 26.08, (p.getY(i) - 4.17) / 0.73) > 0.053, 'the arc stays round its line');
  }
  for (let i = arcCount; i < p.count; i++) assert.equal(a.getX(i), 7, 'pickets keep their own lines');
}

// the material: the finish's own shader, then the widening, coverage, rough far faces and averaged normals
{
  const palette = streetFinishes({}), base = palette.steel, m = thinMaterial(base);
  assert.equal(thinMaterial(base), m, 'one thin material per material');
  assert.equal(m.transparent, false, 'stays in the opaque list');
  assert.equal(m.blending, THREE.CustomBlending);
  assert.equal(m.blendSrc, THREE.SrcAlphaFactor); assert.equal(m.blendDst, THREE.OneMinusSrcAlphaFactor);
  assert.notEqual(m.customProgramCacheKey(), base.customProgramCacheKey());
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  m.onBeforeCompile(shader);
  assert.equal(shader.uniforms.thinMinPx, thinUniforms.thinMinPx);
  assert.equal(thinUniforms.thinMinPx.value, THIN_PX);
  assert.ok(shader.uniforms.streetDamp, 'the finish still applies');
  for (const s of ['attribute vec4 thinAxis', 'want / thinAxis.w', 'vThinAlong =']) assert.ok(shader.vertexShader.includes(s), s);
  for (const s of ['float thinCover', 'diffuseColor.a *= thinCover', 'roughnessFactor = mix(', 'normalize(mix(side / s, normal, thinCover))', 'streetDamp'])
    assert.ok(shader.fragmentShader.includes(s), s);
  assert.ok(shader.fragmentShader.indexOf('float thinCover') < shader.fragmentShader.indexOf('diffuseColor.a *= thinCover'));
  assert.ok(shader.fragmentShader.includes('if (thinCover < 0.5) discard;'));
  // the far half: no depth, the other half of the fragments, its own program
  const f = thinMaterial(base, true), fs = { ...THREE.ShaderLib.standard, uniforms: {} };
  assert.equal(thinMaterial(base, true), f); assert.notEqual(f, m);
  assert.equal(f.depthWrite, false); assert.equal(m.depthWrite, true);
  assert.notEqual(f.customProgramCacheKey(), m.customProgramCacheKey());
  f.onBeforeCompile(fs);
  assert.ok(fs.fragmentShader.includes('if (thinCover >= 0.5) discard;'));
  const b = new ThinBatch(); b.box(0, 0, 0, 0.05, 1, 0.05);
  const g = thinMesh(b, base, 'rail'), [nearMesh, farMesh] = g.children;
  assert.equal(nearMesh.material, m); assert.equal(farMesh.material, f);
  assert.equal(nearMesh.geometry, farMesh.geometry, 'one geometry, drawn twice');
  assert.ok(nearMesh.renderOrder === 1 && farMesh.renderOrder === 2);
  farMesh.onBeforeRender({ getCurrentViewport: (v) => v.set(0, 0, 1296, 810) });
  assert.equal(thinUniforms.thinViewH.value, 810, 'the pass\'s own height in pixels');
}
console.log('PASS  thin members: centre lines, short lengths, own lines kept, widening shader on top of the finish');
