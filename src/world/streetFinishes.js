// Surface detail for the Bund. Keep the existing weather, SSR and person
// reflection materials in place, including when photoTextures swaps their maps.
import * as THREE from 'three';
import { TOD } from './dayNight.js';
import { L } from './layout.js';
import { mirrorPeople, weatherUniforms } from './materials.js';

const finishes = new WeakMap();

// A neutral pixel is available during startup and remains if a download fails.
// Single-channel masks are sampled as data, without sRGB conversion.
function scan(id, fallback, srgb = false) {
  const t = new THREE.Texture();
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    const ctx = c.getContext('2d');
    ctx.fillStyle = fallback;
    ctx.fillRect(0, 0, 1, 1);
    t.image = c;
    t.needsUpdate = true;
    const img = new Image();
    img.fetchPriority = 'low';
    img.onload = () => { t.image = img; t.needsUpdate = true; };
    img.src = './paving/' + id + '.webp';
  }
  return t;
}

// Attach after the weather shader so the dry aggregate's specular response
// can vary without masking the smooth puddles on rainy days.
function finish(material, key, uniforms, declarations, fragment) {
  if (!material) return;
  const before = material.onBeforeCompile;
  const cache = material.customProgramCacheKey();
  material.customProgramCacheKey = () => cache + ':' + key;
  material.onBeforeCompile = function(shader, renderer) {
    before.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + declarations)
      .replace('#include <lights_physical_fragment>', '{\n' + fragment + '\n}\n#include <lights_physical_fragment>');
  };
}

function roadSurface(M) {
  const scuffs = { value: scan('aerial_asphalt_01', '#666666') };
  // The same tyre deposits cross the white paint and tar. The underlying
  // aggregate stays at 3 m. This second photograph spans an entire junction.
  const sample = 'float scuff = clamp((texture2D(scuffs, p / 28.0 + vec2(.56, .48)).g - .399) * 2.1, -.55, .44);';
  finish(M.asphalt, 'asphalt-rubber', { scuffs }, 'uniform sampler2D scuffs;', `
    vec2 p = vWetXZ;
    ${sample}
    diffuseColor.rgb *= (1.0 + .80 * scuff) * (1.0 + .11 * tyrePolish);
    roughnessFactor *= 1.0 + (1.0 - groundDamp) * (.26 * scuff - .055);
  `);
  for (const paint of [M.paint, M.paintYellow]) {
    finish(paint, 'paint-rubber', { scuffs, streetDamp: weatherUniforms.groundDamp },
      'uniform sampler2D scuffs; uniform float streetDamp;', `
      vec2 p = vPaintXZ;
      ${sample}
      diffuseColor.rgb *= (1.0 + .65 * scuff) * (1.0 - .17 * streetDamp);
      roughnessFactor *= 1.0 + .3 * scuff - .42 * streetDamp;
    `);
  }
}

// The retaining wall uses 80 cm ashlar with normal and roughness scans.
// A second, independent vertical scale carries streaks down across courses.
function masonry(runoff) {
  const m = new THREE.MeshStandardMaterial({
    color: 0xf2f7ff, map: scan('seaworn_stone_tiles', '#857f75', true),
    normalMap: scan('seaworn_stone_tiles_nor_gl', '#8080ff'), normalScale: new THREE.Vector2(.58, .58),
    roughnessMap: scan('seaworn_stone_tiles_rough', '#cacaca'), roughness: .93,
  });
  for (const t of [m.map, m.normalMap, m.roughnessMap]) t.repeat.setScalar(.5);
  m.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { runoff, streetDamp: weatherUniforms.groundDamp });
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D runoff; uniform float streetDamp;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec3 stonePos = vPeopleWorld;
        vec2 cuts = vec2(stonePos.z / .96, (stonePos.y + stonePos.x) * .16);
        vec2 stoneDx = dFdx(cuts), stoneDy = dFdy(cuts);
        float run = texture2D(runoff, vec2(stonePos.z + stonePos.x, stonePos.y * .6) / 3.8).g;
        float staining = clamp((.33 - run) * 5.7, -.3, .70);
        float damp = streetDamp * .35;
        // The coping and lamp pedestals are honed, unlike the exposed
        // retaining wall. Keep the joints but mute weathering on cut stone.
        if (stonePos.y >= ${L.deckY.toFixed(2)}) {
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.169, .165, .153), .46);
          staining *= .48;
          // Each cap is cut from a different part of the stone. Keep the
          // vertical cuts aligned on the side and top, without a tiled scar.
          if (stonePos.x > ${(L.deckEdgeX - .12).toFixed(3)}) {
            float slab = cuts.x;
            float indexOfSlab = floor(slab);
            vec2 origin = fract(indexOfSlab * vec2(.46371, .72123));
            vec2 chipUV = origin + vec2(fract(slab) * .22, cuts.y);
            vec2 cutScale = vec2(.22, 1.0);
            vec3 chip = textureGrad(map, chipUV, stoneDx * cutScale, stoneDy * cutScale).rgb;
            diffuseColor.rgb = mix(vec3(.165, .165, .155), chip, .32) * (.90 + .2 * origin.x);
            float distCut = abs(fract(slab + .5) - .5);
            float edge = max(.007, abs(stoneDx.x) + abs(stoneDy.x));
            diffuseColor.rgb *= 1.0 - .55 * (.007 / edge) * (1.0 - smoothstep(.0, edge, distCut));
          }
        }
        float visibility = 1.0;
        if (stonePos.x > 1.49 && stonePos.x <= 2.01 && abs(stonePos.z) >= 6.0) {
          float bay = abs(mod(abs(stonePos.z) - 6.4, 6.0) - 3.0);
          float reveal = min(min(stonePos.y - .60, 2.70 - stonePos.y), bay - .4);
          float shade = smoothstep(1.81, 2.0, stonePos.x);
          visibility -= shade * (.12 + .38 * (1.0 - smoothstep(.0, .25, reveal)));
          float skirt = 1.0 - smoothstep(.14, .49 + staining * .26, stonePos.y);
          visibility *= 1.0 - .45 * skirt;
          damp += skirt * .18;
        }
        diffuseColor.rgb *= (1.0 - .40 * staining) * visibility * (1.0 - damp * .69);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor *= 1.0 - damp - .20 * staining;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (stonePos.x > ${(L.deckEdgeX - .12).toFixed(3)} && stonePos.y >= ${L.deckY.toFixed(2)}) {
          normal = normalize(mix(nonPerturbedNormal, normal, .18));
        }`);
  };
  return mirrorPeople(m, { key: 'seawall-ashlar' });
}

function stoneWear(M, runoff) {
  const { x0, x1, steps, halfW } = L.stair, tread = (x1 - x0) / steps;
  // Water and footfall polish the stone near the noses. Each tread has two
  // narrow anti-slip kerfs. Filter the grooves down to subpixel coverage.
  finish(M.deck, 'landing-wear', { runoff }, 'uniform sampler2D runoff;', `
    vec2 p = vWetXZ;
    float grain = clamp((texture2D(runoff, p / 4.15).g - .316) * 3.0, -.4, .35);
    diffuseColor.rgb *= (1.0 + grain) * vec3(.92, .97, 1.07);
    float treadX = mod(p.x - ${x0.toFixed(3)}, ${tread.toFixed(4)});
    float footprint = max(fwidth(p.x), .006);
    if (p.x >= ${x0.toFixed(3)} && p.x < ${x1.toFixed(3)} && abs(p.y) < ${halfW.toFixed(3)}) {
      float d = min(abs(treadX - .062), abs(treadX - .089));
      float groove = (1.0 - smoothstep(.0, footprint, d)) * (.006 / footprint);
      diffuseColor.rgb *= 1.0 - .50 * groove;
      roughnessFactor *= 1.0 - .23 * (1.0 - smoothstep(.08, .18, treadX)) * (1.0 - groundDamp);
    }
  `);
  finish(M.sidewalk, 'paving-wear', { runoff }, 'uniform sampler2D runoff;', `
    float grit = clamp((texture2D(runoff, vWetXZ / 3.71).g - .316) * 4.0, -.5, .35);
    diffuseColor.rgb *= (1.0 + grit) * vec3(1.08, 1.0, .89);
    roughnessFactor *= 1.0 + (.24 * grit - .09) * (1.0 - groundDamp);
  `);
}

export function streetFinishes(M) {
  if (finishes.has(M)) return finishes.get(M);
  roadSurface(M);
  const runoff = { value: scan('concrete_wall_006', '#505050') };
  stoneWear(M, runoff);
  // Painted iron is a dielectric. The old high-metalness almost-black
  // poles reflected almost no light, even along their sunlit edges.
  // Break up the reflected highlights with the same rain pitting as the
  // cladding. The linear mask averages .31, close to satin enamel.
  const iron = new THREE.MeshStandardMaterial({ color: 0x384240, roughnessMap: runoff.value, roughness: 1, metalness: .16 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xb8bec1, roughnessMap: runoff.value, roughness: .92, metalness: .64 });
  for (const enamel of [iron, steel]) {
    enamel.bumpMap = runoff.value;
    enamel.bumpScale = .0024;
  }
  const lampGlass = new THREE.MeshStandardMaterial({
    // Worn opal glass with a cooler rim and a textured satin highlight.
    color: 0xd9d8d1, roughness: .9, roughnessMap: runoff.value, emissive: new THREE.Color(2.2, 1.6, .9),
  });
  lampGlass.onBeforeCompile = shader => {
    shader.uniforms.streetLamps = TOD.lamps;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float streetLamps;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= streetLamps;')
      .replace('#include <opaque_fragment>', `
        float rim = 1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.);
        // The opal globes sit between opaque cast sockets. Daylight
        // drops under the cap and returns from the sky at the shoulder.
        float y = dot(normal,viewMatrix[1].xyz);
        float cap = smoothstep(.39,.82,y);
        float foot = smoothstep(.65,.98,-y);
        float daylight = 1.-streetLamps;
        outgoingLight *= mix(vec3(1.), vec3(.51,.59,.68), rim * rim * daylight);
        outgoingLight *= 1. - (.49*cap+.31*foot)*(.55+.45*daylight);
        #include <opaque_fragment>`);
  };
  const setts = new THREE.MeshStandardMaterial({
    map: scan('pavement_03', '#646363', true), normalMap: scan('pavement_03_nor_gl', '#8080ff'),
    normalScale: new THREE.Vector2(.72, .72), color: 0xd0d4de, roughness: .78,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  for (const material of [iron, steel, setts]) {
    finish(material, 'rain-film', { streetDamp: weatherUniforms.groundDamp }, 'uniform float streetDamp;', `
      roughnessFactor *= 1.0 - .30 * streetDamp;
      diffuseColor.rgb *= 1.0 - .15 * streetDamp;
    `);
  }
  const leaves = (id, side) => new THREE.MeshStandardMaterial({
    map: scan(id, 'transparent', true), vertexColors: true, alphaTest: .36, roughness: .72, side,
  });
  // The same scanned cutouts form three overlapping layers behind the
  // individual tips. Keep the deep shadow in gaps fully opaque and let
  // mipmaps filter the fine leaves when viewed from the other bank.
  const topiary = leaves('leafset024', THREE.DoubleSide);
  const hedge = new THREE.MeshStandardMaterial({
    color: 0x182817, roughness: .86, map: topiary.map, bumpMap: topiary.map, bumpScale: .012,
  });
  hedge.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
      vec2 st = vMapUv * 2.12;
      vec4 deep = texture2D(map, st * 1.361 + vec2(.17,.51));
      vec4 middle = texture2D(map, mat2(.83,.56,-.56,.83)*st + vec2(.42,.05));
      vec4 outer = texture2D(map, st*.91);
      diffuseColor.rgb = mix(diffuseColor.rgb, .31*deep.rgb, deep.a);
      diffuseColor.rgb = mix(diffuseColor.rgb, .56*middle.rgb, middle.a);
      diffuseColor.rgb = mix(diffuseColor.rgb, .86*outer.rgb, outer.a);
    `);
  };
  const result = {
    granite: masonry(runoff), iron, steel, lampGlass, setts,
    hedge, topiary, leafLitter: leaves('leafset027', THREE.FrontSide),
  };
  finishes.set(M, result);
  return result;
}
