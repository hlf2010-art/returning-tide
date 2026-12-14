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

// Three's default sphere is very loose on long, narrow street sections. Test
// their actual extents against each pass's own frustum, including shadow maps.
const bounds = new THREE.Box3();
export function intersectsStaticBox(view) {
  return view.intersectsBox(bounds.copy(this.boundingBox ?? this.geometry.boundingBox).applyMatrix4(this.matrixWorld));
}

// Sparse instancing (parked bikes) can span several disconnected streets.
// Keep the material batches intact but reject them if no instance is in view.
// Rebuild after changing the count or any instance matrix, never per frame.
const instanceMatrix = new THREE.Matrix4();
const instanceSphere = new THREE.Sphere();
export function refreshInstanceBounds(mesh) {
  if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
  const spheres = [];
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, instanceMatrix);
    spheres.push(mesh.geometry.boundingSphere.clone().applyMatrix4(instanceMatrix));
  }
  mesh.computeBoundingSphere();
  mesh.intersectsFrustum = function (view) {
    for (const sphere of spheres) {
      if (view.intersectsSphere(instanceSphere.copy(sphere).applyMatrix4(this.matrixWorld))) return true;
    }
    return false;
  };
}
