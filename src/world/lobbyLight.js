// The city-wide hemisphere has no information about the roof. Here the
// indirect term sees the real room dimensions, openings and lamp positions,
// leaving the moving pool lights, normal maps and specular BRDF in Three.
import * as THREE from 'three';
import { TOD } from './dayNight.js';

function arcadeLight(shader, bounds, hub) {
  Object.assign(shader.uniforms, {
    hallDay: TOD.day, hallMin: { value: bounds.min }, hallMax: { value: bounds.max },
    hallHub: { value: new THREE.Vector2(hub.x, hub.z) },
  });
  shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
    varying vec3 vHall;`).replace('#include <project_vertex>', `#include <project_vertex>
      vec4 hallPosition = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        hallPosition = instanceMatrix * hallPosition;
      #endif
      vHall = (modelMatrix * hallPosition).xyz;`);
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
    varying vec3 vHall;
    uniform float hallDay;
    uniform vec3 hallMin, hallMax;
    uniform vec2 hallHub;`).replace('#include <aomap_fragment>', `#include <aomap_fragment>
    {
      vec3 fromWall = vHall - hallMin, toWall = hallMax - vHall;
      vec3 N = transformDirectionByInverseViewMatrix(normal, viewMatrix);
      vec2 D = vHall.xz - hallHub;
      float height = fromWall.y;
      float r = length(D);
      bool hotel = hallMax.z - hallMin.z > 20.;
      // The octagonal opening has straight sides. Continue the rim's shadow
      // along those sides so each rib has a dark reveal behind the moulding.
      vec2 ad = abs(D);
      float ring = hotel ? max(max(ad.x, ad.y), (ad.x + ad.y) * .707107) : r;
      float rim = ring - (hotel ? 6.282 : 2.90);
      vec2 side = min(fromWall.xz, toWall.xz);
      float wall = min(side.x, side.y);
      float cove = abs(toWall.y);
      float access = smoothstep(0., .68, height);
      float visibility = .38 + .62 * access;
      visibility *= .38 + .62 * smoothstep(-.08, .8, max(side.x, side.y));
      // The ceiling and plaster are mutually occluding at each return.
      visibility *= .36 + .64 * smoothstep(.04, .95, max(cove, wall));
      visibility *= .50 + .50 * smoothstep(.0, .60, max(cove, abs(rim)));
      vec3 warm = vec3(1., .688, .385), cool = vec3(.76, .90, 1.10);
      vec3 bounced = vec3(.064, .052, .044);
      float sky = max(0., 1. - r / (hotel ? 8.7 : 5.7));
      vec3 toHub = normalize(vec3(-D.x, (hotel ? 7.0 : 5.25) - height, -D.y) + vec3(.0001));
      float facing = max(dot(N, toHub), 0.);
      bounced += warm * (.036 + (.20 + .76 * facing) * sky);
      float door = hotel ? length(vec2(D.x * .31, toWall.z * .104)) : length(vec2(toWall.x * .115, D.y * .30));
      float windowLight = max(0., 1. - door);
      if (hotel) {
        float bay = min(abs(vHall.z + 230.1), min(abs(vHall.z + 236.1), abs(vHall.z + 241.6)));
        windowLight += max(0., 1. - length(vec2(toWall.x * .097, bay * .205)));
      }
      // The south entrance and east-facing windows are separate broad
      // sources. A column lit through the entrance has a darker far side.
      vec3 portal = hotel ? vec3(0., .08, 1.) : vec3(1., .08, 0.);
      float fill = max(0., 1. - door);
      float bayFill = windowLight - fill;
      float windowIrradiance = fill * (.17 + 1.54 * max(dot(N, portal), 0.))
                             + bayFill * (.23 + 1.64 * max(N.x, 0.));
      bounced += cool * hallDay * (windowIrradiance + .28 * windowLight * abs(N.y));
      if (!hotel) {
        // Recessed lamps under the three lift heads wash the brushed steel.
        float d = abs(mod(D.y + 1.5, 3.) - 1.5);
        float bank = (1. - smoothstep(.5, 1.08, d)) * (1. - smoothstep(3.5, 4.2, abs(D.y)));
        float glow = bank * exp(-1.45 * abs(fromWall.x - .18) - .84 * abs(2.84 - height));
        bounced += vec3(1., .88, .71) * (1.7 * glow + .16 * exp(-1.4 * cove));
      }
      if (hotel) {
        vec2 cell = max(fromWall.xz / 3.1, vec2(.0001));
        vec2 off = (fract(cell) - .5) * 3.1;
        float edge = 1.55 - max(abs(off.x), abs(off.y));
        float lantern = (1. - mod(floor(cell.x) + floor(cell.y), 2.)) * smoothstep(.0, .65, edge);
        lantern *= step(8.2, length(D - off));
        float d2 = dot(off, off) + pow(abs(4.67 - height), 2.);
        // Occlusion inside each coffer and warm up-light on its rose.
        float lid = smoothstep(5.17, 5.58, height) * smoothstep(.0, .16, rim) * (1. - smoothstep(5.61, 5.75, height));
        visibility *= 1. - lid * .73 * (1. - smoothstep(.12, .66, edge));
        bounced += warm * lantern * smoothstep(3.1, 4.7, height) * (.63 / (.32 + d2));
        // The silver relief sits above a continuous bronze rail. A concealed
        // strip at the foot grazes it, the laylight fills it from above.
        // A threshold at exactly the ceiling height produces stippling as
        // interpolated fragments cross the plane by a few ulps.
        float up = -toWall.y;
        float drum = smoothstep(.006, .12, up);
        bounced += warm * drum * (.49 * exp(-1.28 * abs(up - .47)) + .31 * smoothstep(2., 4., up));
        visibility *= 1. - .52 * drum * (1. - smoothstep(.0, .54, up));
        // Spill from the opal bands at the eight pillar heads.
        vec2 pier = ad.x > ad.y ? vec2(5.728, 2.373) : vec2(2.373, 5.728);
        float shaft = 1. - smoothstep(.56, 1.34, length(ad - pier));
        float lamp = abs(height - 4.86);
        bounced += warm * shaft * (.87 * exp(-2.55 * lamp) + .18 * exp(-.86 * lamp));
        visibility *= 1. - shaft * .64 * exp(-10. * abs(height - .53));
        if (wall < .55) {
          // The walnut pilasters and dado stand proud of the plaster.
          float groove = abs(mod(fromWall.x, 4.) - 2.);
          float dado = abs(height - 1.32);
          visibility *= 1. - .58 * exp(-8. * dado);
          if (side.y < .05) visibility *= .54 + .46 * smoothstep(.13, .5, groove);
          // East daylight is strongest near the lounge, decaying across
          // the return wall. Bronze trim casts a soft shadow below the frieze.
          float wallFace = (1. - smoothstep(.04, .44, wall)) * (1. - abs(N.y));
          float cornice = exp(-3.1 * abs(height - 4.89));
          float skirts = exp(-2.8 * abs(height - 1.46));
          visibility *= 1. - wallFace * (.52 * cornice + .36 * skirts);
          float bouncedSky = exp(-.106 * toWall.x - .14 * abs(vHall.z + 237.5));
          bounced += wallFace * (cool * (.36 * hallDay * bouncedSky)
            + warm * (.18 * exp(-1.14 * abs(height - 3.86)) * (.56 + .44 * facing)));
        }
      }
      reflectedLight.indirectDiffuse *= .13 + .11 * windowLight;
      #ifdef USE_LIGHTMAP
        bounced += max(vec3(0.), lightMapIrradiance - vec3(.36, .24, .15)) * .44;
      #endif
      reflectedLight.indirectDiffuse += material.diffuseContribution * bounced;
      reflectedLight.directDiffuse *= .61;
      reflectedLight.indirectSpecular *= mix(.52, 1., metalnessFactor);
      reflectedLight.indirectDiffuse *= visibility;
      reflectedLight.directDiffuse *= visibility;
      reflectedLight.indirectSpecular *= visibility;
    }`);
}

// Only materials belonging to the room use its probe. Shared fittings keep
// the city probe at the doors. No per-frame material copies or new lights.
export function lightLobby(room, hub, surfaces, polished) {
  for (const m of surfaces) {
    m.customProgramCacheKey = () => 'lobby-irradiance-v1';
    m.onBeforeCompile = shader => arcadeLight(shader, room.box, hub);
  }
  let assigned;
  return () => {
    if (!room.env || assigned === room.env) return;
    assigned = room.env;
    for (const m of polished) {
      m.envMap = assigned; m.needsUpdate = true;
    }
  };
}
