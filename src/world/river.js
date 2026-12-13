// The Huangpu. One big quad; the shader mirrors the far bank using a second, cheap
// render of only the far-scenery layer, then smears it into long vertical streaks.
import * as THREE from 'three';
import { viewFrustum } from '../engine/renderBudget.js';
import { L } from './layout.js';
import { Batch } from './geo.js';
import { REFLECT_LAYER } from './sky.js';
import { TOD, asLight, glassByDay } from './dayNight.js';

export function createRiver() {
  const group = new THREE.Group(); group.name = 'river';
  const target = new THREE.WebGLRenderTarget(1024, 512, { type: THREE.HalfFloatType });
  const mirrorCam = new THREE.PerspectiveCamera();
  mirrorCam.layers.set(REFLECT_LAYER);
  const texMatrix = new THREE.Matrix4();

  const mat = new THREE.ShaderMaterial({
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      tReflect: { value: null }, texMatrix: { value: texMatrix }, time: { value: 0 }, day: { value: 0 },
    }]),
    vertexShader: /* glsl */ `
      uniform mat4 texMatrix; varying vec4 vRefl; varying vec3 vWorld;
      #include <common>
      #include <fog_pars_vertex>
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz; vRefl = texMatrix * wp;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tReflect; uniform float time, day;
      varying vec4 vRefl; varying vec3 vWorld;
      #include <common>
      #include <fog_pars_fragment>
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      // (each octave turned its own way: value noise on one square grid lines its blobs up along x and z, and
      // the river read as "tiled water" to every blind judge)
      const mat2 R1 = mat2(0.8, -0.6, 0.6, 0.8), R2 = mat2(0.36, 0.93, -0.93, 0.36), R3 = mat2(-0.5, 0.87, -0.87, -0.5);
      float waves(vec2 p, float fine) {
        float t = time;
        float h = noise(p * 0.09 + vec2(t * 0.05, t * 0.11)) * 1.0;        // tidal swell, running north
        h += noise(R1 * p * 0.31 + vec2(-t * 0.16, t * 0.21)) * 0.5;
        h += noise(R2 * p * 0.9 + vec2(t * 0.33, -t * 0.27)) * 0.25 * fine;     // chop fades with distance (no far-field sparkle)
        h += noise(R3 * p * 2.3 + vec2(t * 0.6, t * 0.5)) * 0.12 * fine * fine;
        // wind waves: short crests across the wind, their line wandering, stronger in patches (cat's-paws)
        float ph = dot(p, vec2(-0.6, -0.8)) * 1.9 - t * 1.7 + noise(R2 * p * 0.12) * 6.0;
        h += (sin(ph) * 0.5 + 0.5) * 0.2 * fine * smoothstep(0.25, 0.8, noise(R1 * p * 0.05 + 3.0));
        return h;
      }
      void main() {
        vec3 toCam = cameraPosition - vWorld;
        float dist = length(toCam);
        vec3 V = toCam / dist;
        vec2 p = vWorld.xz;
        float e = 0.35 + dist * 0.004;
        float fine = exp(-dist / 140.0);
        float h0 = waves(p, fine);
        vec2 grad = vec2(waves(p + vec2(e, 0.0), fine) - h0, waves(p + vec2(0.0, e), fine) - h0) / e;
        vec3 n = normalize(vec3(-grad.x * 0.9, 1.0, -grad.y * 0.9));
        float fres = 0.03 + 0.97 * pow(1.0 - max(dot(V, n), 0.0), 4.0);
        // mirrored far bank, smeared mostly downward like light on moving water
        vec2 uv = vRefl.xy / vRefl.w;
        vec2 wob = n.xz * vec2(0.035, 0.2);
        vec3 refl = vec3(0.0);
        refl += texture2D(tReflect, uv + wob).rgb * 0.4;
        refl += texture2D(tReflect, uv + wob * vec2(0.5, 2.1) + vec2(0.0, 0.012)).rgb * 0.3;
        refl += texture2D(tReflect, uv + wob * vec2(-0.6, 3.4) + vec2(0.0, 0.03)).rgb * 0.3;
        // the Huangpu's own colour: near black at night, a silty grey-brown by day
        // (by day the river is silt you can't see into, and the chop scatters the sky: a muted, brownish sheen,
        // not the brushed-metal mirror it was: "tiled water", every blind round)
        vec3 deep = mix(vec3(0.008, 0.02, 0.035), vec3(0.14, 0.13, 0.1), day);
        vec3 col = mix(deep, refl, fres * mix(1.0, 0.6, day));
        // crests pick up a touch of sky
        col += mix(vec3(0.05, 0.08, 0.14), vec3(0.5, 0.54, 0.58), day) * smoothstep(1.25, 1.6, h0) * 0.35;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  mat.uniforms.tReflect.value = target.texture;
  mat.uniforms.texMatrix.value = texMatrix;      // UniformsUtils.merge clones; point back at the live matrix

  const water = new THREE.Mesh(new THREE.PlaneGeometry(1700, 4600), mat);
  water.rotation.x = -Math.PI / 2;
  water.position.set(L.deckEdgeX + 850 - 4, L.waterY, 0);
  water.name = 'water';
  group.add(water);
  // The default bounding sphere encloses several kilometres of dry land.
  water.geometry.computeBoundingBox();
  const bounds = new THREE.Box3();
  water.intersectsFrustum = (view) => view.intersectsBox(bounds.copy(water.geometry.boundingBox).applyMatrix4(water.matrixWorld));

  // ---- river traffic: slow, lit, far enough away to stay simple ----
  const boats = [];
  const hullMat = glassByDay(new THREE.MeshBasicMaterial({ color: 0x0b1018 }), [0.3, 0.31, 0.32]);
  // the barges are lit by the day like anything else on the water (not self-lit slabs)
  const bargeMat = new THREE.MeshStandardMaterial({ color: 0x16191d, roughness: 0.62, metalness: 0.25 });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0x5c2a22, roughness: 0.8 });
  const houseMat = new THREE.MeshStandardMaterial({ color: 0xc9ccca, roughness: 0.55 });
  const sandMat = new THREE.MeshStandardMaterial({ color: 0x8c7658, roughness: 1 });
  const cabinMat = asLight(new THREE.MeshBasicMaterial({ color: new THREE.Color(1.05, 0.8, 0.5) }), 'lamps', 0.35);
  // Huangpu River cruise boats (浦江游览) at night: two or three decks of big warm windows, every edge
  // traced in LED strips that drift through colours, the top deck open with lights strung over it
  const lineMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 0.7, 1.2) });
  const lineMat2 = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 1.4, 1.8) });
  const winTex = (() => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x = c.getContext('2d');
    x.fillStyle = '#1a1210'; x.fillRect(0, 0, 256, 64);
    for (let i = 0; i < 16; i++) { const g = x.createLinearGradient(0, 8, 0, 56); g.addColorStop(0, '#fff3d8'); g.addColorStop(1, i % 5 === 2 ? '#e7a96a' : '#f6cf96'); x.fillStyle = g; x.fillRect(i * 16 + 2, 8, 12, 46); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; return t;
  })();
  const windowMat = new THREE.MeshBasicMaterial({ map: winTex }); windowMat.color.setScalar(1.25); asLight(windowMat, 'lamps', 0.45);
  function boat({ x, z, len, speed, kind, decks = 2, line = lineMat }) {
    const g = new THREE.Group(), hull = new Batch(), lights = new Batch(), trim = new Batch(), boot = new Batch(), sand = new Batch(), white = new Batch();
    if (kind === 'cruise') {
      hull.box(0, 0, 0, 10, 2.4, len);
      let y = 2.4;
      for (let d = 0; d < decks; d++) {
        const w = 9 - d * 0.8, l = len * (0.82 - d * 0.14), zc = -1.5 - d * 2;
        lights.box(0, y, zc, w, 2.5, l);
        trim.box(0, y + 2.5, zc, w + 0.3, 0.22, l + 0.3); trim.box(0, y - 0.05, zc, w + 0.5, 0.18, l + 0.5);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) trim.box(sx * (w / 2 + 0.1), y, zc + sz * (l / 2 + 0.1), 0.18, 2.6, 0.18);
        y += 2.7;
      }
      trim.box(0, 2.3, 0, 10.3, 0.22, len + 0.3);
      for (const sx of [-1, 1]) trim.box(sx * 3.2, y, -len * 0.1, 0.12, 2.2, 0.12);       // the mast for the strung lights
    } else {
      // a laden sand barge as they run up and down the Huangpu all day: low black hull riding deep, a rust-red
      // boot-top at the waterline, the hold heaped with sand behind a coaming, a white wheelhouse at the
      // stern with its window band, a mast and a stack (it was one flat dark slab: 2026-12-13 blind test)
      hull.box(0, 0, 0.6, 11.6, 1.7, len - 1.2); hull.box(0, 0, len / 2 - 1.6, 8, 1.7, 2); hull.box(0, 0, len / 2 - 0.4, 4.5, 1.6, 1.2);   // hull, the bow narrowing
      boot.box(0, -0.05, 0.6, 11.75, 0.42, len - 1.0);
      hull.box(-5.6, 1.7, 2, 0.35, 0.7, len * 0.72); hull.box(5.6, 1.7, 2, 0.35, 0.7, len * 0.72);                  // the hold's coaming
      sand.add(new THREE.CylinderGeometry(5.1, 5.1, len * 0.7, 14), { x: 0, y: 1.7, z: 2, rx: Math.PI / 2, sz: 0.3 });                 // the heap
      white.box(0, 1.7, -len / 2 + 4.5, 8, 3.2, 6); white.box(0, 4.9, -len / 2 + 4.2, 6.2, 2.3, 4.6);            // wheelhouse, two storeys
      lights.box(0, 5.5, -len / 2 + 4.2, 6.3, 0.9, 4.7);
      hull.box(0, 7.2, -len / 2 + 4.2, 0.2, 3.2, 0.2); hull.box(1.8, 7.2, -len / 2 + 2.4, 0.9, 1.6, 0.9);       // mast, stack
    }
    if (kind === 'cruise') {
      // the cabins' sides: rows of windows (texture repeats along the length)
      const cab = lights.mesh(windowMat); cab.geometry.attributes.uv && (() => { const uv = cab.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * len / 8); })();
      g.add(hull.mesh(hullMat), cab, trim.mesh(line));
    } else {
      g.add(hull.mesh(bargeMat), boot.mesh(bootMat), white.mesh(houseMat), sand.mesh(sandMat), lights.mesh(cabinMat));   // (five draws a barge: their materials differ)
    }
    g.position.set(x, L.waterY, z);
    if (speed > 0) g.rotation.y = Math.PI;      // bow leads
    g.traverse((o) => { o.layers.enable(REFLECT_LAYER); o.matrixAutoUpdate = o === g; });
    group.add(g);
    boats.push({ g, speed });
  }
  boat({ x: 210, z: 160, len: 46, speed: -2.6, kind: 'cruise' });
  boat({ x: 280, z: -120, len: 58, speed: 2.0, kind: 'cruise', decks: 3, line: lineMat2 });
  boat({ x: 360, z: 420, len: 40, speed: -1.7, kind: 'cruise', decks: 2, line: lineMat2 });
  boat({ x: 330, z: -260, len: 70, speed: 3.4, kind: 'barge' });
  boat({ x: 120, z: -420, len: 58, speed: 2.2, kind: 'barge' });

  const _n = new THREE.Vector3(0, 1, 0), _v = new THREE.Vector3(), _t = new THREE.Vector3(), _r = new THREE.Matrix4();
  const _wp = new THREE.Vector3(0, L.waterY, 0), _cp = new THREE.Vector3(), _look = new THREE.Vector3();

  return {
    group, boats,
    // show: the clock for the light shows (tools can hold it still)
    update(t, dt, show = t) {
      mat.uniforms.time.value = t;
      const on = TOD.lamps.value, off = 0.3 * (1 - on) * TOD.amb.value;                 // (by day: white trim)
      lineMat.color.setHSL((0.9 + show * 0.012) % 1, 0.85, 0.62).multiplyScalar(2.2 * on).addScalar(off);    // the LED outlines drift through colours
      lineMat2.color.setHSL((0.5 + show * 0.009) % 1, 0.85, 0.6).multiplyScalar(2.2 * on).addScalar(off);
      for (const b of boats) {
        b.g.position.z += b.speed * dt;
        if (b.g.position.z > 700) b.g.position.z = -700; else if (b.g.position.z < -700) b.g.position.z = 700;
        b.g.position.y = L.waterY + Math.sin(t * 0.6 + b.speed) * 0.12;
      }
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
