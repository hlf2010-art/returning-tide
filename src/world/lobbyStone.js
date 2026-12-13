// The two entrance halls share a polished stone finish. The decorative drawing
// and a small, metre-aligned lighting atlas are sampled on the stone itself.
// This keeps the grain, joints, shadows and specular lobe continuous through
// the inlay, even when the game drops screen-space AO and reflections.
import * as THREE from 'three';
import { TOD } from './dayNight.js';

// Split each coffer beam analytically at the octagon's flats or chamfers.
// A sampled run used to disappear if the wall missed the last 25 cm step.
export function beamSpans(start, end, centre, offset, radius) {
  const flat = radius * Math.cos(Math.PI / 8);
  if (Math.abs(offset) >= flat) return [[start, end]];
  const reach = Math.min(flat, flat * Math.SQRT2 - Math.abs(offset));
  return [[start, centre - reach], [centre + reach, end]].filter(([a, b]) => b > a);
}

export function stoneFloor(room, stone, motif, centre, size) {
  const { min, max } = room.box, w = max.x - min.x, d = max.z - min.z;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w * 16); canvas.height = Math.ceil(d * 16);
  const ctx = canvas.getContext('2d');
  ctx.scale(canvas.width / w, canvas.height / d);
  ctx.translate(-min.x, -min.z);
  ctx.fillStyle = '#f00';
  ctx.fillRect(min.x, min.z, w, d);

  // R = visibility. Stack short and broad penumbrae around the footprint
  // instead of putting an ellipse inside a rectangular desk or gate.
  function contact(x, z, width, depth, round = false) {
    ctx.save();
    for (const [spread, opacity] of [[0.82, 0.07], [0.54, 0.11], [0.32, 0.17], [0.16, 0.28], [0.07, 0.46]]) {
      ctx.fillStyle = `rgba(0,0,0,${opacity})`;
      ctx.beginPath();
      const pad = spread * Math.min(1, Math.min(width, depth) + 0.14);
      ctx.roundRect(x - width / 2 - pad, z - depth / 2 - pad, width + pad * 2, depth + pad * 2, round ? width / 2 + pad : pad);
      ctx.fill();
    }
    ctx.restore();
  }
  for (const x of [min.x, max.x]) contact(x, (min.z + max.z) / 2, 0.08, d);
  for (const z of [min.z, max.z]) contact((min.x + max.x) / 2, z, w, 0.08);

  // G = lamp and laylight bounce. B = daylight admitted at real openings.
  // Add the light after stamping the furniture, once, during construction.
  const pools = [];
  function bounce(x, z, rx, rz, strength, daylight = false) {
    pools.push({ x, z, rx, rz, strength, daylight });
  }
  function finish() {
    for (const { x, z, rx, rz, strength, daylight } of pools) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.translate(x, z); ctx.scale(rx, rz);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      const channel = daylight ? '0,0,255' : '0,255,0';
      for (const t of [0, 0.25, 0.5, 0.75, 1]) g.addColorStop(t, `rgba(${channel},${strength * (1 - t * t) ** 3})`);
      ctx.fillStyle = g; ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
    }
    pools.length = 0;
    atlas.needsUpdate = true;
  }

  const atlas = new THREE.CanvasTexture(canvas);
  const material = stone.clone();
  material.roughness = 0.43;
  material.normalScale.setScalar(0.55);
  material.color.setRGB(1.08, 1.27, 1.69);
  material.envMapIntensity = 0.85;
  const ready = { value: 0 };
  const geometry = new THREE.PlaneGeometry(w, d);
  // The source maps already repeat three times. Keep each repeat at 2.8 m.
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 8.4, uv.getY(i) * d / 8.4);

  material.customProgramCacheKey = () => 'lobby-stone-v1';
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, {
      stoneMin: { value: min }, stoneMax: { value: max }, stoneProbe: { value: room.probe },
      stoneReady: ready, stoneDay: TOD.day, stoneLight: { value: atlas },
      stoneInlay: { value: motif }, stoneCentre: { value: new THREE.Vector3(centre.x, centre.z, size) },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vStone;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvStone = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    // The lobby glass already captures a filtered cube. Intersect the
    // reflected ray with the room so the ceiling stays fixed as you walk.
    const ibl = THREE.ShaderChunk.envmap_physical_pars_fragment.replace(
      'reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );',
      `reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );
       if (stoneReady > 0.5) {
         vec3 edge = mix(stoneMin, stoneMax, step(vec3(0.), reflectVec));
         vec3 dist = abs(edge - vStone) / max(abs(reflectVec), vec3(0.0001));
         reflectVec = normalize(vStone + reflectVec * min(dist.x, min(dist.y, dist.z)) - stoneProbe);
       }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vStone;
        uniform vec3 stoneMin, stoneMax, stoneProbe, stoneCentre;
        uniform float stoneDay, stoneReady;
        uniform sampler2D stoneLight, stoneInlay;`)
      .replace('#include <envmap_physical_pars_fragment>', ibl)
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 stoneUv = (vStone.xz - stoneMin.xz) / (stoneMax.xz - stoneMin.xz);
        vec3 pools = texture2D(stoneLight, vec2(stoneUv.x, 1.0 - stoneUv.y)).rgb;
        vec2 inlayUv = (vStone.xz - stoneCentre.xy) * vec2(1., -1.) / stoneCentre.z + 0.5;
        vec4 motif = texture2D(stoneInlay, inlayUv);
        diffuseColor.rgb *= mix(vec3(1.), motif.rgb * 1.2, motif.a);`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        // Suppress the outdoor sky until the local capture is ready.
        reflectedLight.indirectSpecular *= mix(0.12, 1.0, stoneReady);
        reflectedLight.indirectDiffuse *= mix(0.23, 0.56, stoneReady);
        reflectedLight.indirectDiffuse += diffuseColor.rgb * (
          vec3(.14, .105, .075) + pools.g * vec3(.62, .43, .24)
          + pools.b * stoneDay * vec3(.65, .73, .8));`)
      .replace('#include <opaque_fragment>', 'outgoingLight *= pools.r;\n#include <opaque_fragment>');
  };
  function useProbe() {
    if (material.envMap === room.env) return;
    material.envMap = room.env;
    ready.value = room.env ? 1 : 0;
    material.needsUpdate = true;
  }
  return { material, geometry, bounce, contact, finish, useProbe };
}
