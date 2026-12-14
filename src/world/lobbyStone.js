// The two entrance halls share a polished stone finish. The decorative drawing
// and a small, metre-aligned lighting atlas are sampled on the stone itself.
// This keeps the grain, joints, shadows and specular lobe continuous through
// the inlay, even when the game drops screen-space AO and reflections.
import * as THREE from 'three';
import { floorReflection } from './lobbyReflection.js';
import { bakeEmitters } from './lobbyBounce.js';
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
  const mirror = floorReflection(room);
  const canvas = document.createElement('canvas');
  // Keep a chair foot wider than a texel, including its occluded edge.
  const samples = d > 20 ? 36 : 24;
  canvas.width = Math.ceil(w * samples); canvas.height = Math.ceil(d * samples);
  const ctx = canvas.getContext('2d');
  ctx.scale(canvas.width / w, canvas.height / d);
  ctx.translate(-min.x, -min.z);
  ctx.fillStyle = '#f00';
  ctx.fillRect(min.x, min.z, w, d);

  // R = visibility. Stack short and broad penumbrae around the footprint
  // instead of putting an ellipse inside a rectangular desk or gate.
  function contact(x, z, width, depth, round = false, strength = 1) {
    ctx.save();
    ctx.globalAlpha = strength;
    for (const [spread, opacity] of [[0.82, 0.07], [0.54, 0.11], [0.32, 0.17], [0.16, 0.28], [0.07, 0.46]]) {
      ctx.fillStyle = `rgba(0,0,0,${opacity})`;
      ctx.beginPath();
      const pad = spread * Math.min(1, Math.min(width, depth) + 0.14);
      ctx.roundRect(x - width / 2 - pad, z - depth / 2 - pad, width + pad * 2, depth + pad * 2, round ? width / 2 + pad : pad);
      ctx.fill();
    }
    ctx.restore();
  }
  // Match a turned foot or a caster and its stretched penumbra to the
  // placement matrix. Daylight arrives at this side of the room from +x.
  function shade(x, z, rx, rz, alpha) {
    ctx.save(); ctx.translate(x, z); ctx.scale(rx, rz);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    for (const t of [0, .18, .32, .47, .65, .8, 1]) {
      g.addColorStop(t, `rgba(0,0,0,${alpha * (1 - t * t) ** 3})`);
    }
    ctx.fillStyle = g; ctx.fillRect(-1, -1, 2, 2); ctx.restore();
  }
  function foot(x, z, size = 1) {
    shade(x - .068 * size, z + .009, .264 * size, .134 * size, .64);
    shade(x, z, .092 * size, .081 * size, .95);
  }
  for (const x of [min.x, max.x]) contact(x, (min.z + max.z) / 2, 0.08, d);
  for (const z of [min.z, max.z]) contact((min.x + max.x) / 2, z, w, 0.08);

  // G = lamp and laylight bounce. B = daylight admitted at real openings.
  // Add the light after stamping the furniture, once, during construction.
  const pools = [], emitters = [], blockers = [];
  function block(x, z, r, h) { blockers.push({x, z, r, h}); }
  function area(x, z, rx, rz, strength, daylight, h, radius) {
    emitters.push({x,z,rx,rz,strength,daylight,h,radius});
  }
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
    if (emitters.length) bakeEmitters(ctx, emitters, blockers);
    emitters.length = blockers.length = pools.length = 0;
    atlas.needsUpdate = true;
  }

  const atlas = new THREE.CanvasTexture(canvas);
  const material = stone.clone();
  material.roughness = 0.32;
  material.normalScale.setScalar(0.28);
  material.color.setRGB(0.87, 1.02, 1.42);
  material.envMapIntensity = 0.85;
  const ready = { value: 0 };
  const geometry = new THREE.PlaneGeometry(w, d);
  // The source maps already repeat three times. Keep each repeat at 2.8 m.
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 8.4, uv.getY(i) * d / 8.4);

  material.customProgramCacheKey = () => 'lobby-stone-v2';
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, mirror.uniforms, {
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
        uniform sampler2D stoneLight, stoneInlay, stoneImage, stoneDepth;
        uniform vec2 mirrorClip;
        uniform float stoneGain;
        uniform mat4 stoneMirror;`)
      .replace('#include <envmap_physical_pars_fragment>', ibl)
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 stoneUv = (vStone.xz - stoneMin.xz) / (stoneMax.xz - stoneMin.xz);
        vec3 pools = texture2D(stoneLight, vec2(stoneUv.x, 1.0 - stoneUv.y)).rgb;
        vec2 inlayUv = (vStone.xz - stoneCentre.xy) * vec2(1., -1.) / stoneCentre.z + 0.5;
        vec4 motif = texture2D(stoneInlay, inlayUv);
        diffuseColor.rgb *= mix(vec3(1.), motif.rgb * 1.2, motif.a);`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        // Suppress the outdoor sky until the local capture is ready.
        reflectedLight.indirectSpecular *= mix(0.12, 1.0, stoneReady) * (1.0 - stoneGain);
        reflectedLight.indirectDiffuse *= mix(0.11, 0.23, stoneReady);
        reflectedLight.indirectDiffuse += diffuseColor.rgb * (
          vec3(.068, .052, .043) + pools.g * vec3(.54, .37, .2)
          + pools.b * stoneDay * vec3(.95, 1.2, 1.48));
        // Reflect the room through the stone's own surface normal. Only the
        // broad direct lobe uses the planar image. The cube covers the rest.
        if (stoneGain > 0.) {
          vec4 proj = stoneMirror * vec4(vStone, 1.);
          vec2 uvp = 0.5 + 0.5 * proj.xy / max(proj.w, 0.001);
          vec3 up = mat3(viewMatrix) * vec3(0., 1., 0.);
          // The mirror sees the reflector and the object on the same ray.
          // The reflected cone narrows to a point at the contact. This is
          // just 1 - distanceToFloor / distanceToHit in mirror view space.
          float depth = texture2D(stoneDepth,uvp).r;
          float invDistance = mix(1./mirrorClip.x, 1./mirrorClip.y, depth);
          float spread = clamp(1. - proj.w * invDistance, 0., 1.);
          uvp += (normal - up).xy * (.12 * spread);
          // The broad lobe belongs to the worn finish. Finer detail survives
          // in patches where the grain is polished by passing feet.
          float polished = 1. - smoothstep(.08, .23, roughnessFactor);
          float level = clamp(roughnessFactor * 8.2 - .43, .38, 2.5) * smoothstep(.02,.72,spread);
          // At a grazing angle a rough patch subtends a longer arc along
          // the projected vertical. Retain the undistorted core in the centre.
          vec2 footprint = up.xy * (.029 * roughnessFactor * spread);
          float core = mix(1., .49 + .25 * polished, smoothstep(.0,.65,spread));
          vec3 radiance = core * textureLod(stoneImage, uvp, level).rgb
            + (.5 - .5 * core) * (textureLod(stoneImage, uvp - footprint, level + 1.3).rgb
            + textureLod(stoneImage, uvp + footprint, level + 1.3).rgb);
          float fresnel = pow(1. - clamp(dot(normal, geometryViewDir), 0., 1.), 5.);
          float sheen = stoneGain * (.168 + .72 * fresnel) * (.83 + .17 * polished);
          reflectedLight.indirectSpecular += radiance * sheen;
          // Both direct and bounced diffuse energy leave through the same
          // polished surface. Keep dark reflections visible in lamp pools.
          // Dark forms occlude the broad room lighting close to their
          // contact. The narrow brass band remains visible against marble.
          float nearOcclusion = (1. - smoothstep(.08, .7, spread))
            * (1. - smoothstep(.012, .105, dot(radiance, vec3(.2126, .7152, .0722))));
          sheen += .21 * (1. - sheen) * stoneGain * nearOcclusion;
          reflectedLight.directDiffuse *= 1. - sheen;
          reflectedLight.indirectDiffuse *= 1. - sheen;
        }`)
      .replace('#include <opaque_fragment>', 'outgoingLight *= pow(max(pools.r, .045), 1.23);\n#include <opaque_fragment>');
  };
  function useProbe(dt) {
    ready.value = room.env ? Math.min(1, ready.value + Math.max(0, dt) * 2.4) : 0;
    if (material.envMap === room.env) return;
    material.envMap = room.env;
    material.needsUpdate = true;
  }
  return { material, geometry, bounce, block, area, contact, foot, shade, finish, useProbe, reflect: mirror.attach };
}
