import * as THREE from 'three';

const projectionView = new THREE.Matrix4();
const frustum = new THREE.Frustum();
const influence = new THREE.Sphere();

// Call after the final camera pose for the frame. Reuse scratch storage.
export function viewFrustum(camera) {
  projectionView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  return frustum.setFromProjectionMatrix(projectionView, camera.coordinateSystem, camera.reversedDepth);
}

// Keep the shadow slot and shader variant stable. Always initialize a new
// map, and refresh a previously skipped map on the first visible frame.
export function scheduleSpotShadows(slots, view) {
  for (const { light } of slots) {
    if (!light.castShadow) continue;
    const shadow = light.shadow;
    shadow.autoUpdate = false;
    shadow.needsUpdate = !shadow.map || (light.intensity > 0 &&
      (!light.distance || view.intersectsSphere(influence.set(light.position, light.distance))));
  }
}
