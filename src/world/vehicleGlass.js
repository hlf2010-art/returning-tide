// Use the already filtered scene probe for the lacquer and the tint. Three
// substitutes scene.environmentIntensity for material.envMapIntensity when
// environment is inherited. Here only the glossy lobe recovers daylight.
import { ShaderChunk } from 'three';
import { TOD } from './dayNight.js';
import { L } from './layout.js';

// For Bund traffic, intersect the reflected ray with the line of façades.
// Sample that point as seen from the deck probe (lighting.js). Keep sky
// and distant reflections at infinity. One PMREM lookup, no car captures.
const projectedRadiance = ShaderChunk.envmap_physical_pars_fragment.replace(
  'vec4 envMapColor = textureLod( envMap, envMapRotation * reflectVec, roughnessToMip( roughness ) );',
  `vec3 bodyPoint = cameraPosition - (vec4(vViewPosition, 0.) * viewMatrix).xyz;
   float along = (bodyPoint.x - ${L.facadeX.toFixed(1)}) / max(.001, -reflectVec.x);
   vec3 hit = bodyPoint + along * reflectVec;
   float bund = smoothstep(-34., -28., bodyPoint.x) * (1. - smoothstep(-4., 5., bodyPoint.x));
   float west = smoothstep(.16,.48,-reflectVec.x) * (1. - smoothstep(35.,55.,hit.y));
   west *= smoothstep(-1., 3., hit.y) * (1. - smoothstep(39.,88.,abs(hit.z - 14.)));
   vec3 fromProbe = normalize(hit - vec3(13., ${(L.deckY + 5.5).toFixed(1)}, 14.));
   reflectVec = mix(reflectVec, fromProbe, west * bund);
   vec4 envMapColor = textureLod(envMap, envMapRotation * reflectVec, roughnessToMip(roughness));
   envMapColor.rgb *= 1.0 + coachDay * coatBoost;`,
);

// Bus panes already have a ceramic border and a visible cabin. Share
// the projected probe lookup without re-applying the car interior shader.
export function busGlazing(mat) {
  mat.customProgramCacheKey = () => 'raked-bus-glass';
  mat.onBeforeCompile = shader => {
    shader.uniforms.coachDay = TOD.day;
    shader.uniforms.coatBoost = { value: 6.35 };
    shader.fragmentShader = shader.fragmentShader.replace('#include <envmap_physical_pars_fragment>',
      'uniform float coachDay, coatBoost;\n' + projectedRadiance);
  };
}

export function finishCoachwork(mat, glass, near = false, profile = null) {
  mat.color.set(glass ? 0x25333b : 0xffffff);
  mat.roughness = glass ? .065 : .206;
  mat.metalness = glass ? .14 : .174;
  const through = glass && near;
  if (through) {
    mat.transparent = true;
    mat.depthWrite = false;
    mat.forceSinglePass = true;
  }
  mat.customProgramCacheKey = () => through ? 'fleet-interior' : glass ? 'fleet-window' : 'fleet-body';
  mat.onBeforeCompile = shader => {
    shader.uniforms.coachDay = TOD.day;
    shader.uniforms.carRise = { value: profile?.rise || 0 };
    shader.uniforms.coatBoost = { value: glass ? 5.15 : 3.07 };
    const local = 'varying vec3 carPoint;\n' + (glass ? 'varying vec3 cabinRay;\n' : '');
    shader.vertexShader = local + shader.vertexShader.replace('#include <project_vertex>',
      '#include <project_vertex>\n carPoint = position;' + (glass ? `
        mat3 carToView = mat3(modelViewMatrix);
        #ifdef USE_INSTANCING
          carToView *= mat3(instanceMatrix);
        #endif
        cabinRay = mvPosition.xyz * carToView;` : ''));
    shader.fragmentShader = local + shader.fragmentShader.replace('#include <envmap_physical_pars_fragment>',
      'uniform float coachDay, coatBoost, carRise;\n' + projectedRadiance)
      .replace('#include <opaque_fragment>', (through ? transmission : glass ? cabin : shutLines) + '\n#include <opaque_fragment>');
  };
}

// Panel edges follow the Han's local geometry. At street distances a 6 mm
// gap can be much smaller than a pixel. Integrate coverage across the pixel,
// including the rounded, flush handles just beneath the belt line.
const shutLines = /* glsl */ `
  float y = carPoint.y, z = carPoint.z;
  // A dark lower valance, slatted intake and satin sill on the high roof variants.
  float trim = smoothstep(.02,.24,carRise);
  float edge = abs(carPoint.x);
  float front = smoothstep(2.22,2.43,z) * (1.-smoothstep(.55,.73,edge));
  float grille = front * smoothstep(.30,.34,y) * (1.-smoothstep(.61,.71,y));
  float slat = .5 + .5 * cos(y*158.) * (1.-smoothstep(.008,.029,fwidth(y)));
  outgoingLight *= 1. - trim * (grille*(.91-.24*slat) + .52*(1.-smoothstep(.27,.31,y)));
  outgoingLight *= 1. - trim*.78*smoothstep(1.49,1.55,y);
  float forward = 1.049 - .056 * (1. - smoothstep(.27, .6, y)) - .047 * smoothstep(.9, 1.03, y);
  float centre = -.158 - .042 * smoothstep(.68, 1.03, y);
  float aft = -.817 - .732 * (y - .28);
  float gap = min(min(abs(z - forward), abs(z - centre)), abs(z - aft));
  float sill = .31 - .035 * smoothstep(.64, 1., abs(z));
  float side = smoothstep(.733, .837, abs(carPoint.x)) * (1. - smoothstep(1.01, 1.06, y));
  gap = min(max(gap, sill - y), length(vec2(y - sill, max(max(aft - z, z - forward), 0.))));
  vec2 handle = vec2(min(abs(z - .003), abs(z + 1.036)), y - .883);
  float recess = length(vec2(max(handle.x - .087, 0.), handle.y)) - .021;
  gap = min(gap, abs(recess));
  float aa = clamp(.5 * max(fwidth(z), fwidth(y)), .001, .12);
  float seam = (1. - smoothstep(.005 - aa, .005 + aa, gap)) * min(1., .008 / aa);
  float lip = 1. - smoothstep(-aa, aa, recess);
  float wear = (1. - smoothstep(.25, .53, y)) * .21;
  outgoingLight *= 1. - side * (.87 * seam + .28 * lip + wear) * (1. - .32 * seam);
  outgoingLight += side * lip * coachDay * vec3(.105, .115, .129) * smoothstep(-.004,.012,handle.y);
`;

// Keep the lamps opaque. Only the windscreen and greenhouse transmit.
// Output is source-over, so divide the specular term by coverage to retain
// the full sky reflection at grazing angles.
const transmission = /* glsl */ `
  float incidence = abs(dot(normalize(vViewPosition),normal));
  float glazing = smoothstep(.92,1.04,carPoint.y) * (1. - smoothstep(1.52,1.84,abs(carPoint.z)));
  float rear = 1. - smoothstep(-.42,-.15,carPoint.z);
  float privacy = smoothstep(.05,.24,carRise);
  float light = glazing * (.63 - (.22 + .23*privacy)*rear) * (1. - pow(1.-incidence,3.));
  float coverage = 1. - light;
  diffuseColor.a = coverage;
  outgoingLight *= mix(1., .68-.24*rear*privacy, glazing) / coverage;
`;

// Trace the sightline inside the tinted cabin to the opposite window.
// Occlude the transmitted sky by the pillars, roof liner and headrests.
// This keeps the view-dependent daylight separate from the exterior probe.
const cabin = /* glsl */ `
  vec3 ray = normalize(cabinRay);
  float side = smoothstep(.52,.64,abs(carPoint.x)) * smoothstep(.96,1.04,carPoint.y);
  float sx = sign(carPoint.x);
  float span = (abs(carPoint.x) + .693) / max(.1, -sx * ray.x);
  vec3 farSide = carPoint + span * ray;
  float portal = smoothstep(1.01,1.06,farSide.y) * (1. - smoothstep(1.34,1.42,farSide.y));
  portal *= smoothstep(-1.26,-1.12,farSide.z) * (1. - smoothstep(.61,.84,farSide.z));
  portal *= smoothstep(.05,.10,abs(farSide.z + .25));
  vec3 seat = carPoint + ray * span * .245;
  float headrest = (1. - smoothstep(.13,.20,abs(seat.z + .14))) * (1. - smoothstep(1.19,1.25,seat.y));
  float frontGlass = smoothstep(-.29,-.19,carPoint.z);
  float transmission = side * coachDay * (.38 + .62 * frontGlass) * (1. - .96 * headrest);
  outgoingLight += vec3(.31,.43,.47) * transmission * (.021 + .112 * portal);
  outgoingLight *= 1. - side * (.27 * (1. - frontGlass) + .32 * smoothstep(1.33,1.45,carPoint.y));
`;
