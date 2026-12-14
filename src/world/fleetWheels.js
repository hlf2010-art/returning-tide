import * as THREE from 'three';

// In both Han meshes the four wheels are baked into ordinary body parts.
// The outer edge of each rim lies inside a 307 mm cylinder. The nearest
// body trim lies outside it. Keep the brake calipers fixed to the car.
const rollingParts = new Set(['tyre', 'disc', 'chrome', 'black', 'aero-cover']);
const frontY = .3884, frontZ = 1.568, rearY = .3524, rearZ = -1.446;
const radius = .345;

export function axleAt(kind, x, y, z) {
  const front = z > 0;
  if (kind === 'tyre' || (Math.abs(x) > .68 &&
    Math.hypot(y - (front ? frontY : rearY), z - (front ? frontZ : rearZ)) < .307)) return front ? 1 : -1;
  return 0;
}

function roll(shader) {
  shader.vertexShader = 'attribute vec2 wheelTurn;\nattribute float axle;\n' + shader.vertexShader
    .replace('void main() {', `void main() {
      mat2 wheelSpin = mat2(wheelTurn.x, wheelTurn.y, -wheelTurn.y, wheelTurn.x);`)
    .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
      if (axle != 0.) objectNormal.yz = wheelSpin * objectNormal.yz;`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      if (axle != 0.) {
        vec2 centre = axle > 0. ? vec2(${frontY}, ${frontZ}) : vec2(${rearY}, ${rearZ});
        transformed.yz = centre + wheelSpin * (transformed.yz - centre);
      }`);
}

// One pair of floats per instance, shared by all wheel materials at
// this LOD. No per-car draw calls or geometry uploads when the car moves.
export function rollingAxles(max) {
  const turns = new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2);
  turns.setUsage(THREE.DynamicDrawUsage);
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = roll;
  return {
    attach(mesh, kind) {
      if (!rollingParts.has(kind)) return;
      const geometry = mesh.geometry, p = geometry.attributes.position;
      const axes = new Int8Array(p.count);
      for (let i = 0; i < p.count; ++i) axes[i] = axleAt(kind, p.getX(i), p.getY(i), p.getZ(i));
      geometry.setAttribute('axle', new THREE.BufferAttribute(axes, 1));
      geometry.setAttribute('wheelTurn', turns);
      mesh.material = mesh.material.clone();
      mesh.material.onBeforeCompile = roll;
      mesh.customDepthMaterial = depth;
    },
    set(index, distance) {
      const angle = distance / radius;
      turns.setXY(index, Math.cos(angle), Math.sin(angle));
    },
    sync() { turns.needsUpdate = true; },
  };
}
