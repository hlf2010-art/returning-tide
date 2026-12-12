import * as THREE from 'three';

// WebGLRenderer.compile traverses even hidden descendants. Give it a filtered
// traversal without reparenting meshes, keeping the real scene for lights and fog.
export function warmVisibleShaders(renderer, scene, camera) {
  scene.updateMatrixWorld();
  camera.updateWorldMatrix(true, false);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  );
  const batch = new THREE.Group();
  batch.traverse = (visit) => scene.traverseVisible((o) => {
    if (!o.material || !camera.layers.test(o.layers)) return;
    if (o.frustumCulled && !o.isSkinnedMesh && !o.isInstancedMesh &&
        (o.isSprite ? !frustum.intersectsSprite(o) : o.geometry && !frustum.intersectsObject(o))) return;
    visit(o);
  });
  return renderer.compile(batch, camera, scene);
}
