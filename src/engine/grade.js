// The last step on screen: what a camera adds. This pass runs at the screen's full resolution, after
// the scene has been drawn (possibly at a lower internal resolution) and tone-mapped. It does what a
// phone camera's lens and image pipeline do to a picture:
//  - upscales the internal image and sharpens it the way phones do (a fine unsharp mask with a faint
//    halo on hard edges), instead of leaving the browser to stretch the canvas (that stretch turned
//    the grain into a regular checker lattice in the shadows)
//  - a little barrel distortion and lateral colour fringing toward the corners, a soft vignette
//  - sensor noise after the phone's noise reduction: fine luminance grain plus softer, blotchier
//    chroma noise, stronger in the shadows and with the "ISO" (dark scenes, interiors)
// All small: the point is that the image stops looking like clean CG, not that anyone notices.
import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const LensShader = {
  uniforms: {
    tDiffuse: { value: null }, time: { value: 0 },
    texel: { value: new THREE.Vector2(1 / 1280, 1 / 720) },     // one pixel of the internal image
    aspect: { value: 16 / 9 },
    vignette: { value: 0.2 }, fringe: { value: 0.00021 }, barrel: { value: 0.012 },
    sharpen: { value: 0.29 }, grain: { value: 0.018 }, chroma: { value: 0.012 }, iso: { value: 1 },
    lift: { value: 0.04 }, sat: { value: 1.06 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float time, aspect, vignette, fringe, barrel, sharpen, grain, chroma, iso, lift, sat;
    uniform vec2 texel;
    varying vec2 vUv;
    float hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
    // value noise on a coarser grid: the blotchy, smeared look of chroma noise after noise reduction
    float vnoise(vec2 p) {
      vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
    }
    vec3 tex(vec2 uv) { return texture2D(tDiffuse, uv).rgb; }
    void main() {
      // barrel distortion (the corners are kept: the frame shrinks a touch toward the edges instead)
      vec2 d = vUv - 0.5; vec2 da = vec2(d.x * aspect, d.y);
      float r2 = dot(da, da), rmax = 0.25 * (aspect * aspect + 1.0);
      vec2 uv = 0.5 + d * (1.0 + barrel * r2) / (1.0 + barrel * rmax);
      // lateral colour: red and blue a hair apart, only toward the edges
      vec2 off = (uv - 0.5) * r2 * fringe * 4.0;
      vec3 c = vec3(texture2D(tDiffuse, uv + off).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - off).b);
      // phone sharpening: unsharp mask against the four neighbours one internal pixel away; the
      // correction is limited so hard edges get a faint halo, not a ring
      vec3 n = tex(uv + vec2(texel.x, 0.0)) + tex(uv - vec2(texel.x, 0.0)) + tex(uv + vec2(0.0, texel.y)) + tex(uv - vec2(0.0, texel.y));
      vec3 hp = c - n * 0.25;
      c += clamp(hp * sharpen * 1.6, -0.09, 0.09);
      // a phone's picture never goes fully black: stray light in the lens (veiling glare) and the
      // phone's own shadow lifting raise the floor; and it leans a little saturated
      c = lift + c * (1.0 - lift);
      { float lc = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = max(mix(vec3(lc), c, sat), 0.0); }
      // vignette (phones correct most of theirs: a trace left)
      c *= 1.0 - vignette * smoothstep(0.1, 0.75, r2 / rmax);
      // sensor noise: per frame, about 30 a second
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      vec2 px = gl_FragCoord.xy; float fr = floor(time * 30.0);
      float shot = sqrt(max(l, 0.002)) * (1.0 - smoothstep(0.55, 1.0, l));        // shot noise: brightest mid-tones and shadows
      float gl = (hash(px + fr * 17.31) + hash(px * 1.37 + fr * 9.11) - 1.0);    // fine luminance grain (triangular)
      vec2 cp = px / 2.6 + fr * 31.7;
      vec2 cn = vec2(vnoise(cp), vnoise(cp + 57.3)) - 0.5;                         // softer chroma blotches
      float k = iso * shot;
      // a phone's noise reduction works hardest where the picture is flat: a night sky or a plain wall
      // comes out smooth (a little luminance wobble, almost no colour), while noise survives in texture
      // (stone, foliage, fabric), where it can't be told from detail. Even noise over everything reads
      // as a filter laid on top (round 2), and none at all as rendered (round 3): a little luminance stays
      float detail = smoothstep(0.004, 0.035, max(max(abs(hp.r), abs(hp.g)), abs(hp.b)));
      float keepL = mix(0.6, 1.0, detail), keepC = mix(0.2, 1.0, detail);
      c += gl * grain * k * keepL;
      c += vec3(cn.x, -0.5 * (cn.x + cn.y), cn.y) * chroma * k * 2.0 * keepC;
      // what the noise reduction leaves at high ISO: the grain smeared into soft mottling a few pixels
      // across, in brightness and colour (a dark sky with none at all reads as rendered: 2026-12-13)
      float hi = smoothstep(1.6, 4.0, iso);
      vec2 mp = px / 5.5 + fr * 13.3;
      float ml = vnoise(mp) + 0.5 * vnoise(mp * 2.1 + 7.7) - 0.75;
      vec2 mc = vec2(vnoise(mp * 0.8 + 21.1), vnoise(mp * 0.8 + 43.9)) - 0.5;
      c += ml * grain * 1.6 * k * hi * mix(0.65, 1.0, detail);
      c += vec3(mc.x, -0.5 * (mc.x + mc.y), mc.y) * chroma * k * hi * 2.4 * keepC;
      gl_FragColor = vec4(max(c, 0.0), 1.0);
    }`,
};

export function createGradePass() {
  const pass = new ShaderPass(LensShader);
  pass.name = 'lens';
  return pass;
}
