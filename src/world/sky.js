// Sky dome. The blue hour the game opens in (deep cobalt overhead, a last band of afterglow in the
// west behind the Bund, city haze over Pudong, slow drifting cloud), and from the clock
// (engine/timeOfDay.js): the deep night of a big city (never black: a brown-orange glow under the
// cloud), dawn glowing over Pudong, and a clear sunny November day (blue sky, a few white clouds).
import * as THREE from 'three';
// the sky's own uniforms, shared with whatever reflects it (world/facade.js): one set, set once per tick
export const SKY = { day: { value: 0 }, night: { value: 0 }, glow: { value: 1 }, side: { value: -1 }, haze: { value: 0 }, cover: { value: 0 }, sunDir: { value: new THREE.Vector3(0, -1, 0) } };

export const FOG_COLOR = new THREE.Color(0.062, 0.105, 0.22);
const FOG_NIGHT = new THREE.Color(0.04, 0.045, 0.065), FOG_DAY = new THREE.Color(0.5, 0.66, 0.9);   // clear air: a pale blue distance, not grey
// the fog's colour at an hour: the blue hour's, the deep night's, the day's haze
export function fogColorAt(s, out = new THREE.Color()) { return out.copy(FOG_COLOR).lerp(FOG_NIGHT, s.night).lerp(FOG_DAY, s.daylight); }
export const REFLECT_LAYER = 1;   // far scenery that the river mirrors
export const SKY_DAY_GAIN = 1.55;
// Shared with glazing in the far-bank model. Clock, solar azimuth and
// alignment must be identical whichever side of a reflection we see.
export const skyScan = { skyMap: { value: null }, loaded: { value: 0 }, time: { value: 0 } };
export const skyRadiance = /* glsl */ `
  vec3 readSkyScan(sampler2D scan, vec3 ray, vec3 sun, float time, float mip) {
    vec2 axis = normalize(sun.xz + 1e-5);
    float az = atan(axis.x * ray.z - axis.y * ray.x, dot(axis,ray.xz) + 1.e-7);
    vec2 uv = vec2(0.595 + az * 0.15915494 + 0.0014 * sin(time * 0.04),
                   asin(clamp(ray.y, 0., 1.)) * 0.63661977);
    vec3 c = (exp2(textureLod(scan, uv, mip).rgb * 5.0) - 1.0) * 0.125;
    // The clock supplies the direct solar disc.
    c /= 1.0 + 0.39 * max(0.0, c.g - 0.75);
    return c * mix(vec3(1.16,1.71,1.41), vec3(1.35,1.36,1.38), smoothstep(0.19,0.61,c.r));
  }`;

export function createSky() {
  const { skyMap, loaded } = skyScan;
  let requested = false;
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    uniforms: { ...skyScan, gain: { value: SKY_DAY_GAIN }, haze: SKY.haze, cover: SKY.cover, day: SKY.day, glow: SKY.glow, side: SKY.side, night: SKY.night, sunDir: SKY.sunDir },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      uniform float gain, time, haze, cover, day, glow, side, night, loaded; uniform vec3 sunDir; varying vec3 vDir;
      uniform sampler2D skyMap;
      ${skyRadiance}
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
      void main() {
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0);
        // blue hour -> deep night (city glow) -> day (haze)
        vec3 zenith = mix(mix(vec3(0.006, 0.017, 0.07), vec3(0.004, 0.007, 0.02), night), vec3(0.2, 0.33, 0.58), day);
        vec3 mid = mix(mix(vec3(0.02, 0.058, 0.2), vec3(0.016, 0.022, 0.045), night), vec3(0.38, 0.49, 0.65), day);
        vec3 horizon = mix(mix(vec3(0.085, 0.15, 0.32), vec3(0.075, 0.062, 0.07), night), vec3(0.62, 0.66, 0.71), day);
        vec3 col = mix(horizon, mid, smoothstep(0.0, 0.22, h));
        col = mix(col, zenith, smoothstep(0.18, 0.95, h));
        vec2 flat2 = normalize(d.xz + 1e-5);
        // the twilight side: west at dusk (behind the Bund), east at dawn (over Pudong)
        float west = max(flat2.x * side, 0.0), east = max(flat2.x, 0.0);   // (east: Pudong, always)
        col += vec3(1.0, 0.36, 0.1) * pow(west, 3.0) * exp(-h * 5.0) * 0.75 * glow;         // afterglow
        col += vec3(0.6, 0.2, 0.34) * pow(west, 1.8) * exp(-h * 3.0) * 0.26 * glow;
        col += vec3(0.2, 0.15, 0.3) * east * exp(-h * 9.0) * 0.4 * (1.0 - day);            // Lujiazui haze
        // a low winter sun warms the haze along the horizon, most toward the sun, a little all round
        float lowSun = (1.0 - smoothstep(0.08, 0.45, sunDir.y)) * smoothstep(-0.05, 0.05, sunDir.y) * day;
        float toward = max(dot(flat2, normalize(sunDir.xz + 1e-5)), 0.0);
        col += vec3(0.42, 0.24, 0.07) * exp(-h * 7.0) * (0.25 + 0.75 * pow(toward, 2.0)) * lowSun;
        // the sun through the haze: a soft disc and a wide bright halo, whiter as it climbs
        float sd = max(dot(d, sunDir), 0.0), up = smoothstep(-0.05, 0.1, sunDir.y);
        col += mix(vec3(1.0, 0.7, 0.4), vec3(1.0, 0.95, 0.85), smoothstep(0.05, 0.4, sunDir.y)) * (pow(sd, 900.0) * 3.0 + pow(sd, 24.0) * 0.32 + pow(sd, 4.0) * 0.1) * up * day;
        // cloud deck, lit pink from the west and violet from the city beneath; by night the city
        // lights it from below, by day it's a pale grey sheet
        vec2 cp = d.xz / (h + 0.12) * 0.55 + vec2(time * 0.004, time * 0.0015);
        vec2 q = cp * vec2(1.0, 1.5) * (1.0 + day * 2.4);
        float field = fbm(q) + 0.095 * (noise(q * 17.03) - 0.5) * day;
        float c = smoothstep(0.42, 0.8, field) * smoothstep(0.02, 0.16, h);
        vec3 cloud = mix(vec3(0.035, 0.05, 0.11), vec3(0.75, 0.3, 0.22), pow(west, 1.5) * exp(-h * 1.6) * glow);
        cloud = mix(cloud, vec3(0.07, 0.055, 0.055) + vec3(0.04, 0.025, 0.015) * exp(-h * 2.0), night * (1.0 - glow));
        cloud += vec3(0.11, 0.07, 0.15) * east * exp(-h * 3.0) * (1.0 - day);
        cloud = mix(cloud, vec3(0.95, 0.96, 0.98) + vec3(0.25, 0.2, 0.12) * pow(sd, 8.0), day);   // a few white fair-weather clouds
        cloud *= 1.0 - day * 0.32 * smoothstep(0.6, 0.85, field);
        col = mix(col, cloud, c * mix(0.8, 0.7, day));
        // Upper hemisphere in log radiance. Orient the bright bank of clouds
        // by solar azimuth, leaving the moving solar disc to the clock.
        if (loaded * day > 0.0 && d.y > 0.0) {
          // Avoid undefined azimuth derivatives across the wrap seam.
          float footprint = max(length(dFdx(d)),length(dFdy(d))) * 320.;
          vec3 radiance = readSkyScan(skyMap,d,sunDir,time,max(0.,log2(footprint)));
          radiance += vec3(1.0,0.85,0.65) * (pow(sd,1800.0)*6.0 + pow(sd,18.0)*0.38) * up;
          float mask = loaded * day * smoothstep(0.0,0.18,h);
          radiance = mix(radiance,vec3(.75,.78,.82),.085*(1.-h));
          col = mix(col, radiance + lowSun * vec3(.22,.11,.04) * (.15 + .85*toward), mask);
        }
        if (d.y < 0.0) col = mix(col, mix(vec3(0.03, 0.05, 0.09), vec3(0.55, 0.62, 0.7), day), smoothstep(0.0, 0.2, -d.y));
        // drizzle: a thin grey-blue veil low on the horizon only; the zenith keeps its blue hour
        col = mix(col, mix(vec3(0.075, 0.11, 0.2), vec3(0.6, 0.62, 0.64), day), haze * 0.4 * (1.0 - smoothstep(0.0, 0.3, h)));
        // overcast (the day's weather: engine/climate.js): a grey deck over everything, the sun lost in it; by night
        // it holds the city's glow, warm and dull, by day it's a flat pale grey, a shade darker overhead and in rain
        // (a real stratus deck is not a flat grey: broad brighter and darker regions where it thins and thickens,
        // finer lumps along its base, brightest overhead and toward the hidden sun, greyer down at the horizon)
        float deck = fbm(cp * vec2(0.7, 1.1) * 1.6) - 0.5;
        float broad = fbm(cp * vec2(0.35, 0.5) + 3.7) - 0.5, lumps = fbm(cp * vec2(2.6, 3.4) + 11.0) - 0.5;
        vec3 dayGrey = vec3(0.6, 0.615, 0.64) * (0.82 + 0.4 * h) * (1.0 + broad * 0.55 + lumps * 0.22) + vec3(0.2, 0.18, 0.14) * pow(sd, 3.0);
        vec3 grey = mix((vec3(0.05, 0.045, 0.045) + vec3(0.05, 0.03, 0.02) * exp(-h * 2.5)) * (1.0 + broad * 0.6 + deck * 0.3 + lumps * 0.2), dayGrey, day) * (1.0 - 0.18 * haze);   // (by night too the city-lit deck has its thick and thin: a flat brown dome read as flat sky with grain)
        col = mix(col, grey, cover * mix(0.55, 1.0, smoothstep(0.0, 0.12, h + 0.05)));
        col *= mix(1.0, gain, day);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), mat);
  mesh.frustumCulled = false; mesh.renderOrder = -10; mesh.name = 'sky';
  mesh.layers.enable(REFLECT_LAYER);
  const u = mat.uniforms;
  return {
    mesh,
    update(t, haze = 0, cover = 0) { u.time.value = t; u.haze.value = haze; u.cover.value = cover; },
    // the hour (engine/timeOfDay.js todState)
    setTime(s) {
      u.day.value = s.daylight; u.glow.value = s.glow; u.side.value = s.side; u.night.value = s.night; u.sunDir.value.set(s.sun.x, s.sun.y, s.sun.z);
      if (!requested && s.daylight > 0.05) {
        requested = true;
        new THREE.TextureLoader().load('/skyline/day.webp', map => {
          map.wrapS = THREE.RepeatWrapping;
          skyMap.value = map;
          loaded.value = 1;
        });
      }
    },
  };
}
