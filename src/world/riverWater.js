// A periodic random height field. Store its two slopes and height together so
// all scales move and filter coherently, including at grazing angles.
import * as THREE from 'three';
import { SKY } from './sky.js';

function rippleTexture() {
  const n = 128, data = new Uint8Array(n * n * 4);
  let seed = 371;
  let a = new Float32Array(n * n), b = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    a[i] = seed / 4294967296 - 0.5;
  }
  const at = (x, z) => a[(x & (n - 1)) + (z & (n - 1)) * n];
  for (let pass = 0; pass < 2; pass++) {
    for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
      b[z * n + x] = (4 * at(x, z) + at(x - 1, z) + at(x + 1, z) + at(x, z - 1) + at(x, z + 1)) / 8;
    }
    [a, b] = [b, a];
  }
  const pack = (v) => Math.min(255, Math.max(0, Math.round(127.5 + v * 380)));
  for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
    const i = (z * n + x) * 4;
    data[i] = pack(at(x - 1, z) - at(x + 1, z));
    data[i + 1] = pack(at(x, z - 1) - at(x, z + 1));
    data[i + 2] = pack(at(x, z));
    data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, n, n);
  t.name = 'Huangpu slopes';
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

export function riverWater(reflection, texMatrix, traffic) {
  const ripples = rippleTexture();
  const mat = new THREE.ShaderMaterial({
    fog: true,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      tReflect: { value: reflection }, texMatrix: { value: texMatrix }, time: { value: 0 }, day: { value: 0 },
      sunDir: SKY.sunDir, cover: SKY.cover, haze: SKY.haze, glow: SKY.glow,
      ripples: { value: ripples }, traffic: { value: traffic },
    },
    defines: { VESSELS: traffic.length },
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
      uniform sampler2D tReflect, ripples;
      uniform float time, day, cover, haze, glow;
      uniform vec3 sunDir;
      uniform mat4 texMatrix;
      uniform vec4 traffic[VESSELS]; // x, z, signed half-length, half-beam
      varying vec4 vRefl; varying vec3 vWorld;
      #include <common>
      #include <fog_pars_fragment>

      // A single texel of the chop map is 8 cm, versus 64 cm for the swell.
      // Average subpixel ripples into the roughness of the reflection.
      vec3 band(vec2 p, float lod) {
        return textureLod(ripples, p / 128.0, max(0., lod)).rgb * 2. - 1.;
      }

      void main() {
        vec3 toCam = cameraPosition - vWorld;
        float dist = length(toCam);
        vec3 V = toCam / dist;
        vec2 p = vWorld.xz;
        // Depth footprints can span metres near the horizon. Bias towards
        // the shorter axis to keep lateral detail while damping shimmer.
        vec2 span = vec2(length(dFdx(p)), length(dFdy(p)));
        float pixel = min(span.x, span.y);
        float grazing = smoothstep(1., 15., max(span.x, span.y));
        float lod = log2(max(0.001, pixel * (1.4 + 1.1 * grazing)));
        mat2 crosswind = mat2(0.8, -0.6, 0.6, 0.8);
        vec3 swell = band(p * vec2(1.55, 0.77) + time * vec2(-1.45, 1.07), lod + 0.3);
        vec3 chop = band(crosswind * p * vec2(4.5, 2.9) + time * vec2(3.1, 2.0), lod + 2.1);
        vec3 wind = band(p * vec2(12.0, 5.5) + time * vec2(-6.1, 3.2), lod + 3.5);
        vec3 fine = band(p * crosswind * vec2(32., 18.) + time * vec2(7.2, 4.7), lod + 4.8);
        vec2 slope = swell.xy * vec2(0.055, 0.036) + (chop.xy * crosswind) * 0.061
                   + wind.xy * vec2(0.10, 0.061) + (crosswind * fine.xy) * 0.087;
        // Streaks of sheltered water break up the cross-wind on a scale
        // larger than a single wave. Keep the field in world coordinates.
        vec3 gust = band(crosswind * p * vec2(.135,.072) + time * vec2(-.18,.09), lod - 3.5);
        float sheltered = smoothstep(-0.9, 1.0, swell.z + 0.4 * chop.z + .67 * gust.z);
        slope *= (0.64 + 0.5 * sheltered + cover * 0.25 + .21 * gust.z);
        slope += gust.xy * vec2(.023,.013);
        // A view down from the railing resolves much shorter wavelets.
        // Avoid the extra sample when an entire crest fits in one pixel.
        float capillary = 0.;
        if (lod < -3.75) {
          float detail = 1. - smoothstep(-5.6, -3.75, lod);
          vec3 micro = band(crosswind * p * vec2(68., 36.) + time * vec2(-10., 3.), lod + 5.6);
          slope += (micro.xy * crosswind) * (0.106 * detail);
          capillary = (micro.z * 0.7 + fine.z) * detail;
        }
        float foam = 0., shadow = 0., hullMirror = 0.;
        float invX = sign(V.x) / max(.001,abs(V.x));
        for (int i = 0; i < VESSELS; i++) {
          vec4 ship = traffic[i];
          vec2 delta = p - ship.xy;
          // Intersect the mirror ray with the ship's vertical plane.
          // Its reflection can be much longer than its wake at river level.
          // In this cone use more of the high frequency mirror texture.
          float reach = delta.x * invX;
          float offset = abs(delta.y - reach*V.z);
          float mirrorHeight = max(0.,reach) * V.y;
          float beam = abs(ship.z) + ship.w*abs(V.z*invX);
          float top = i == 1 ? 13. : i < 3 ? 8. : 4.;
          float inside = 1. - smoothstep(beam*.73, beam + 2., offset);
          hullMirror = max(hullMirror, inside * smoothstep(0.,ship.w,reach)
                        * (1. - smoothstep(top*.47,top+1.,mirrorHeight)));
          float along = -sign(ship.z) * delta.y, stern = along - abs(ship.z);
          float bow = along + abs(ship.z);
          if (bow < -4. || stern > 94. || abs(delta.x) > 45.) continue;
          float x = abs(delta.x), edge = ship.w * smoothstep(0., 10., bow);
          float aa = clamp(pixel * 4.0, 0.4, 3.7);
          shadow = max(shadow, (1. - smoothstep(edge, edge + 3. + aa, x)) *
                            (1. - smoothstep(-1., 3. + aa, max(-bow, stern))));
          // Diverging bow wave, two smaller trailing crests and a broken propeller wash.
          float w = x - 0.296 * bow - edge * 0.41 + swell.z * 0.42;
          float energy = smoothstep(-1., 3., bow) * exp(-bow * 0.024);
          float crest = exp(-abs(w) / (0.61 + aa)) + 0.45 * exp(-abs(w + 3.1));
          slope.x += sign(delta.x) * energy * (crest * 0.13 + 0.052 * sin(w * 2.2) * exp(-abs(w) * 0.13));
          // A distant propeller wash can be narrower than one pixel along
          // the view ray. Integrate its energy over the projected footprint.
          float age = max(0., stern);
          float trail = ship.w * .80 + age * .26;
          float spread = min(14., span.y * .46);
          // Propeller wash breaks into cells carried by the local current.
          // Sample in river coordinates so old foam doesn't follow the ship.
          float eddy = clamp(.85 * gust.x + .36 * gust.z + .27 * swell.y, -1., 1.);
          float drift = age * (.023 + .081 * eddy);
          float across = abs(delta.x - drift + .35 * swell.x);
          float plume = trail * (1. + .32 * gust.y);
          float jet = smoothstep(-3., 1., stern) * exp(-age * .030)
                    * (1. - smoothstep(.13 * plume, plume + spread + aa, across))
                    * (trail + 3.) / (trail + 3. + .56*spread);
          // A second pair of diverging waves starts at the stern.
          // The longest gravity waves survive the distance. Fade the
          // shorter components as their projected period drops below 2 px.
          float kelvin = across - ship.w*.88 - .354*age;
          float extent = smoothstep(0.,5.,age) * (1.-smoothstep(46.,88.,age));
          float focus = extent * exp(-abs(kelvin) * .125);
          float phase = kelvin * .81 + .67*gust.x + .31*swell.z;
          float wave = sin(phase) * focus * (1. - smoothstep(1.,4.,pixel));
          slope += wave * vec2(.153*sign(delta.x), .082*sign(ship.z));
          float breakage = smoothstep(-.45,.48, gust.y + .68*gust.z + .48*swell.x);
          float whitecap = focus * smoothstep(.26,.93,cos(phase)) * breakage;
          float bubbles = smoothstep(-.43,.62,chop.z + wind.z + .63 * swell.z + .86 * gust.z);
          // White water climbs the outer faces of the bow. At grazing
          // angles the hull occludes the inner half of the pressure wave.
          float shoulder = abs(x - edge - .9 - .57 * swell.z);
          float pressure = exp(-shoulder / (1.1 + aa)) * smoothstep(-2., 2., bow)
                         * (1. - smoothstep(7., 20., bow));
          foam += (1.82 * pressure + .97 * crest * energy + 1.52 * jet * (.39 + breakage) + .76 * whitecap)
                * (.26 + .74 * bubbles);
          slope.x += sign(delta.x) * pressure * .21;
          slope += jet * (.115 * gust.xy + .074 * chop.xy);
        }
        vec3 n = normalize(vec3(slope.x, 1., slope.y));
        float incidence = clamp(dot(V, n), 0.012, 1.);
        float fresnel = 0.021 + 0.979 * pow(1. - incidence, 5.);
        float rough = max(grazing, smoothstep(-3.5, 0.4, lod));
        vec2 uv = vRefl.xy / vRefl.w;
        // Differentiate the actual mirror projection. The same facets respond
        // to yaw, roll and FOV even when crossing the river by ferry.
        vec2 up = (texMatrix[1].xy - uv * texMatrix[1].w) * (dist / vRefl.w);
        vec2 right = vec2(-up.y, up.x);
        // At a grazing angle facets dipping below the horizon are
        // occluded by the next crest, never the underside of the sky.
        float lift = abs(V.y + dot(V.xz, slope) * 1.84) - V.y * (1. - 0.34 * rough);
        float sideways = dot(vec2(V.z, -V.x), slope);
        vec2 centre = uv + up * lift + right * sideways * (0.09 + incidence);
        vec2 radius = up * (0.008 + rough * 0.063);
        // Prefilter bright windows and signs rather than letting a single
        // reflected texel flash in and out as the camera moves.
        float blur = clamp(log2(float(textureSize(tReflect, 0).y) / 440.) + 1.6 * rough, 0., 2.65);
        vec3 reflection = textureLod(tReflect, centre, blur).rgb * 0.52;
        reflection += textureLod(tReflect, centre + radius, blur + 0.6).rgb * 0.28;
        reflection += textureLod(tReflect, centre + 2.45 * radius + 0.006 * right * swell.x, blur + 1.1).rgb * 0.2;
        if (hullMirror > .001) {
          vec2 mirrorRipple = up * (.11*lift + .005*swell.z) + right*sideways*.14;
          vec3 hull = textureLod(tReflect, uv + mirrorRipple, .62 * blur).rgb;
          reflection = mix(reflection, hull, .84 * hullMirror);
        }
        // A non-finite sample in an HDR material can contaminate a whole
        // mip chain. Use local skylight rather than spreading black flicker.
        if (any(isnan(reflection)) || any(isinf(reflection))) {
          reflection = mix(vec3(0.02, 0.03, 0.06), vec3(0.21, 0.25, 0.29), day);
        }
        reflection /= 1. + 0.43 * day * reflection;
        vec3 silt = mix(vec3(0.004, 0.009, 0.014), vec3(0.103, 0.104, 0.078), day);
        silt *= (0.74 + 0.29 * sheltered + 0.11 * wind.z + 0.13 * chop.z + 0.17 * capillary) * (1. - cover * 0.33);
        vec3 col = mix(silt, reflection, (0.092 + fresnel * 0.77) * (1. - day * 0.19));
        // Veiling light scattered in the sediment. Steeper facets expose
        // patches of suspended silt even when the whole bank is in shade.
        float diffuse = max(0., dot(n, sunDir));
        col += vec3(0.038, 0.041, 0.037) * day * diffuse * (1. - cover)
             * (0.23 + 1.7 * incidence) * (0.83 + 0.47 * wind.z + 0.36 * fine.z);
        float crest = smoothstep(0.15, 0.78, capillary + 0.5 * slope.y);
        col += vec3(0.028, 0.036, 0.046) * crest * day * (1. - 0.48 * cover);
        col = mix(col, vec3(0.175, 0.187, 0.192), 0.32 * grazing * day);
        col *= (1. - 0.59 * shadow) * (1. + .085 * gust.z);

        // Directional sun glitter narrows to pinpoints on resolved capillaries,
        // integrating into a broad, dimmer path at the far shore.
        vec3 R = reflect(-V, n);
        float gloss = mix(1800., 155., rough);
        float spec = pow(max(dot(sunDir, R), 0.), gloss) * gloss * 0.009;
        float sun = smoothstep(-0.04, 0.16, sunDir.y) * (1. - cover) * (1. - haze * 0.9);
        col += mix(vec3(1., 0.91, 0.73), vec3(1., 0.44, 0.16), glow) * spec * sun * fresnel;
        vec3 froth = mix(vec3(0.027, 0.04, 0.067), vec3(0.64, 0.67, 0.62), day) * (1. - cover * 0.5);
        col = mix(col, froth, min(0.88, foam));
        gl_FragColor = vec4(col, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  mat.addEventListener('dispose', () => ripples.dispose());
  return mat;
}
