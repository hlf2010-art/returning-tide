// The Huangpu shares the live sky and distant scenery layer with the city.
import * as THREE from 'three';
import { viewFrustum } from '../engine/renderBudget.js';
import { L } from './layout.js';
import { riverWater } from './riverWater.js';
import { createTraffic } from './riverTraffic.js';
import { REFLECT_LAYER } from './sky.js';

export function createRiver({ pulse = false } = {}) {
  const group = new THREE.Group(); group.name = 'river';
  const target = new THREE.WebGLRenderTarget(1024, 512, {
    type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
  });
  const mirrorCam = new THREE.PerspectiveCamera();
  mirrorCam.layers.set(REFLECT_LAYER);
  const texMatrix = new THREE.Matrix4();

  const { boats, wakes, update: moveBoats } = createTraffic(group, pulse);
  const mat = riverWater(target.texture, texMatrix, wakes);
  const water = new THREE.Mesh(new THREE.PlaneGeometry(1700, 4600), mat);
  water.rotation.x = -Math.PI / 2;
  water.position.set(L.deckEdgeX + 850 - 4, L.waterY, 0);
  water.name = 'water';
  group.add(water);
  // The default bounding sphere encloses several kilometres of dry land.
  water.geometry.computeBoundingBox();
  const bounds = new THREE.Box3();
  water.intersectsFrustum = (view) => view.intersectsBox(bounds.copy(water.geometry.boundingBox).applyMatrix4(water.matrixWorld));

  const _n = new THREE.Vector3(0, 1, 0), _v = new THREE.Vector3(), _t = new THREE.Vector3(), _r = new THREE.Matrix4();
  const _wp = new THREE.Vector3(0, L.waterY, 0), _cp = new THREE.Vector3(), _look = new THREE.Vector3();

  return {
    group, boats, barges: boats.filter(b => b.g.name === 'barge'),
    camera: mirrorCam,   // (its layers choose what the mirror shows, and which lights: the boot builds its shaders)
    // show: the clock for the light shows (tools can hold it still)
    update(t, dt, show = t) {
      mat.uniforms.time.value = t;
      moveBoats(t, dt, show);
    },
    target,
    setTime(st) { mat.uniforms.day.value = st.daylight; },
    // the reflection's resolution (graphics settings): width in pixels, half as tall
    setMirrorSize(w) { target.setSize(w, Math.round(w / 2)); },
    // Render the mirrored far scenery. Call once per frame before the main render.
    renderReflection(renderer, scene, camera) {
      _cp.setFromMatrixPosition(camera.matrixWorld);
      if (_cp.y < L.waterY || !group.visible || !water.visible || !camera.layers.test(water.layers)) return;
      water.updateWorldMatrix(true, false);
      if (!water.intersectsFrustum(viewFrustum(camera))) return;
      _wp.set(_cp.x, L.waterY, _cp.z);
      _v.subVectors(_wp, _cp).reflect(_n).negate().add(_wp);
      _r.extractRotation(camera.matrixWorld);
      _look.set(0, 0, -1).applyMatrix4(_r).add(_cp);
      _t.subVectors(_wp, _look).reflect(_n).negate().add(_wp);
      mirrorCam.position.copy(_v);
      mirrorCam.up.set(0, 1, 0).applyMatrix4(_r).reflect(_n);
      mirrorCam.lookAt(_t);
      mirrorCam.near = camera.near; mirrorCam.far = camera.far;
      mirrorCam.updateMatrixWorld();
      mirrorCam.projectionMatrix.copy(camera.projectionMatrix);
      mirrorCam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
      texMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
      texMatrix.multiply(mirrorCam.projectionMatrix).multiply(mirrorCam.matrixWorldInverse);
      const prev = renderer.getRenderTarget();
      // The mirror camera already excludes the water layer.
      try {
        renderer.setRenderTarget(target);
        if (!renderer.autoClear) renderer.clear();
        renderer.render(scene, mirrorCam);
      } finally {
        renderer.setRenderTarget(prev);
      }
    },
  };
}
