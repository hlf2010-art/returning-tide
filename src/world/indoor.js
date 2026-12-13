// Indoors, the way a camera sees it.
// Before, stepping inside dimmed the whole world's daylight (sky and sun) so the rooms weren't lit like the
// street; that also dimmed the street seen through the windows, so a hotel room and the river outside it
// came out equally bright: the impossible, evenly exposed look of a render. Now the daylight outside stays
// as it is, and only the rooms' own surfaces take a fraction of it (what comes in through the windows);
// the rooms are lit by their lamps and by a reflection probe of the room itself; and the camera exposes for
// the room (main.js), so the windows burn out to white the way they do in any photo taken indoors by day.
import * as THREE from 'three';

// shared by every indoor material: the share of the sky's light (hemisphere) and of the sun that reaches
// a room's surfaces, set each tick from the hour and where you are (main.js)
export const INDOOR = { amb: { value: 0.22 }, sun: { value: 0.0 } };

const LIGHTS_BEGIN = THREE.ShaderChunk.lights_fragment_begin
  .replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= uIndoorSun;')
  .replace('irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal );', 'irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal ) * uIndoorAmb;');
const PATCHED = LIGHTS_BEGIN.includes('uIndoorSun') && LIGHTS_BEGIN.includes('* uIndoorAmb');
if (!PATCHED) console.warn('indoor: the lights chunk patch did not apply (three.js changed)');

function patch(m) {
  if (m.userData.indoor) return;
  m.userData.indoor = true;
  if (!PATCHED) return;
  const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey;
  m.onBeforeCompile = function (sh, r) {
    if (prev) prev.call(this, sh, r);
    sh.uniforms.uIndoorAmb = INDOOR.amb; sh.uniforms.uIndoorSun = INDOOR.sun;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uIndoorAmb, uIndoorSun;')
      .replace('#include <lights_fragment_begin>', LIGHTS_BEGIN);
  };
  m.customProgramCacheKey = function () { return `${prevKey ? prevKey.call(this) : ''}|indoor`; };
  m.needsUpdate = true;
}

// Every lit material used only inside `root` (a material shared with the street is left alone).
// capture(renderer, at): a reflection probe of the room, taken from `at` (what its marble, brass and glass
// reflect: the room itself, not the sky over the river), given to those materials. Taken when you are in
// the room (its lamps are only real lights near you) and again when the hour has moved on.
export function makeIndoor(root, scene) {
  const inside = new Set(), outside = new Set();
  root.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) if (m) inside.add(m); });
  scene.traverse((o) => {
    if (!o.isMesh) return;
    let p = o; while (p && p !== root) p = p.parent;
    if (p === root) return;
    for (const m of [].concat(o.material)) if (m) outside.add(m);
  });
  const mats = [...inside].filter((m) => (m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) && !outside.has(m));
  for (const m of mats) patch(m);
  let env = null;
  return {
    materials: mats.length,
    get env() { return env; },
    capture(renderer, at) {
      const next = captureProbe(renderer, scene, at);
      for (const m of mats) m.envMap = next;
      if (env) env.dispose();
      env = next;
    },
  };
}

// (the same size as the world's own environment capture, lighting.js: the same shader variant, no rebuild)
function captureProbe(renderer, scene, at, size = 256) {
  const rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType });
  const cam = new THREE.CubeCamera(0.2, 300, rt);
  cam.position.copy(at);
  const pmrem = new THREE.PMREMGenerator(renderer);
  cam.update(renderer, scene);
  const env = pmrem.fromCubemap(rt.texture).texture;
  rt.dispose(); pmrem.dispose();
  return env;
}
