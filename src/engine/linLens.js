// Rear depth of field for the two fixed dialogue framings. Work in linear HDR,
// before bloom. No second city render. CoC is saved before the composer can
// reuse the scene depth attachment (in particular, GTAO on Mac without SSR).
import * as T from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { CopyShader } from 'three/addons/shaders/CopyShader.js';

function shader(name, uniforms, fragment) {
  const pass = new ShaderPass({
    name, vertexShader: CopyShader.vertexShader, uniforms: { tDiffuse: { value: null }, ...uniforms },
    fragmentShader: 'varying vec2 vUv; uniform sampler2D tDiffuse;\n' + fragment,
  });
  pass.material.depthWrite = pass.material.depthTest = false;
  pass.material.blending = T.NoBlending;
  return pass;
}

export function createLinLens(camera, mobile) {
  const mask = new T.WebGLRenderTarget(1, 1, {
    depthBuffer: false, format: T.RedFormat, minFilter: T.NearestFilter, magFilter: T.NearestFilter,
  });
  const plate = new T.WebGLRenderTarget(1, 1, { depthBuffer: false, type: T.HalfFloatType });
  const blur = plate.clone();
  const coc = shader('LinDepth', { clip: {value: new T.Vector2()}, focus: {value: 1}, guard: {value: .24} }, /* glsl */ `
    uniform vec2 clip;
    uniform float focus, guard;
    void main() {
      float z = texture2D(tDiffuse, vUv).r;
      float d = clip.x * clip.y / mix(clip.y, clip.x, z);
      float falloff = smoothstep(guard, guard + .32, d - focus);
      gl_FragColor = vec4(falloff * clamp(1. - focus / max(.001, d), 0., 1.), 0., 0., 1.);
    }`);
  // Reject a foreground texel *before* bilinear downsampling, otherwise a single
  // dark strand spreads into the skyline, and the skyline bleeds onto the hair.
  const reduce = shader('LinPlate', { maskTex: {value: null}, pixel: {value: new T.Vector2()} }, /* glsl */ `
    uniform vec2 pixel;
    uniform sampler2D maskTex;
    vec4 sampleBack(vec2 uv) {
      float a = smoothstep(.015, .25, texture2D(maskTex, uv).r);
      vec3 c = texture2D(tDiffuse, uv).rgb;
      if (any(isnan(c)) || any(isinf(c))) return vec4(0.);
      return vec4(min(c, vec3(16.)), 1.) * a;
    }
    void main() {
      vec2 uv = (floor(gl_FragCoord.xy) * 2. + 1.) * pixel;
      vec2 p = pixel * .5;
      gl_FragColor = .25 * (sampleBack(uv-p)+sampleBack(uv+p)+sampleBack(uv+vec2(-p.x,p.y))+sampleBack(uv+vec2(p.x,-p.y)));
    }`);
  // A stable aperture disc. Sampling stays deterministic on paused frames.
  const iris = shader('LinAperture', {
    maskTex: {value: null}, radius: {value: new T.Vector2()}, taps: {value: 28},
  }, /* glsl */ `
    uniform vec2 radius;
    uniform sampler2D maskTex;
    uniform int taps;
    void main() {
      float b = texture2D(maskTex, vUv).r;
      // Reconstruct the background even at a partially covered silhouette.
      float extent = b < .04 ? .8 : max(.18, b);
      vec2 dir = vec2(1., 0.);
      vec4 sum = texture2D(tDiffuse, vUv);
      for (int i=0; i<36; ++i) {
        if (i >= taps) break;
        dir = mat2(-.737369, .675490, -.675490, -.737369) * dir;
        vec2 p = vUv + radius * extent * dir * sqrt((float(i)+.5)/float(taps));
        sum += texture2D(tDiffuse, p);
      }
      gl_FragColor = sum / float(taps+1);
    }`);
  const mix = shader('LinComposite', {
    maskTex: {value: null}, bokeh: {value: null}, pitch: {value:new T.Vector2()}, strength: {value: 1},
  }, /* glsl */ `
    uniform float strength;
    uniform vec2 pitch;
    uniform sampler2D maskTex, bokeh;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      // Average premultiplied colour and coverage together. This removes
      // the half-resolution aperture grid without leaking the face into it.
      vec2 r = pitch*1.53;
      vec4 b = (texture2D(bokeh,vUv-r)+texture2D(bokeh,vUv+r)
              + texture2D(bokeh,vUv+vec2(r.x,-r.y))+texture2D(bokeh,vUv+vec2(-r.x,r.y)))*.25;
      if (texture2D(maskTex, vUv).r < .015) {
        vec3 n = texture2D(tDiffuse,vUv+vec2(0.,pitch.y)).rgb;
        vec3 s = texture2D(tDiffuse,vUv-vec2(0.,pitch.y)).rgb;
        vec3 e = texture2D(tDiffuse,vUv+vec2(pitch.x,0.)).rgb;
        vec3 w = texture2D(tDiffuse,vUv-vec2(pitch.x,0.)).rgb;
        // Suppress isolated bright or dark strand samples. Preserve continuous
        // edges, especially the eye rims, nostrils, lips and envelope seal.
        vec3 lo=min(min(n,s),min(e,w)), hi=max(max(n,s),max(e,w));
        vec3 middle=(n+s+e+w-lo-hi)*.5;
        vec3 clean=clamp(c.rgb,lo*.88-.002,hi*1.09+.003);
        float spike=smoothstep(.006,.054,length(c.rgb-clean));
        c.rgb=mix(c.rgb,mix(clean,middle,.31),spike*.74*strength);
      }
      float a = smoothstep(.012, .44, texture2D(maskTex, vUv).r) * smoothstep(.005, .15, b.a);
      gl_FragColor = vec4(mix(c.rgb, b.rgb/max(.001,b.a), a*strength), c.a);
    }`);
  reduce.uniforms.maskTex.value = iris.uniforms.maskTex.value = mix.uniforms.maskTex.value = mask.texture;
  mix.uniforms.bokeh.value = blur.texture;
  mix.name = 'lin-focus';
  mix.enabled = false;
  let focus = 0, handover = false, ready = false;
  function aim(lin, dialogue, paused, reduced) {
    if (paused && !reduced) return;
    const d = dialogue && !reduced && lin?.closeActive ? camera.position.distanceTo(lin.headOffset) : 0;
    mix.enabled = d > .35 && d < 5 && camera.zoom > 1.015;
    if (!mix.enabled) {
      if (focus) for (const t of [mask, plate, blur]) t.setSize(1, 1);
      focus = 0; ready = false;
      return;
    }
    focus = d;
    handover = !!lin.torso?.getObjectByName('pouch-lin')?.visible;
  }
  function capture(renderer, depth, w, h, low) {
    ready = false;
    if (!mix.enabled || !depth?.isDepthTexture || depth.compareFunction != null || w < 4 || h < 4) return;
    const budget = low || mobile;
    const halfW = Math.ceil(w/2), halfH = Math.ceil(h/2);
    mask.setSize(w,h); plate.setSize(halfW,halfH);
    const factor = Math.min(1, (budget ? 320 : 630)/halfH);
    blur.setSize(Math.ceil(halfW*factor),Math.ceil(halfH*factor));
    coc.uniforms.clip.value.set(camera.near,camera.far);
    coc.uniforms.focus.value = focus;
    coc.uniforms.guard.value = handover ? .41 : .26;
    coc.render(renderer, mask, {texture:depth});
    reduce.uniforms.pixel.value.set(1/w,1/h);
    mix.uniforms.pitch.value.set(1/w,1/h);
    // Thin-lens far-field radius for a 24 mm sensor height. Cap the
    // aperture on wide targets to keep distant point lights coherent.
    const f = .012 / Math.tan(camera.getEffectiveFOV()*Math.PI/360);
    const maxR = budget ? .021 : .028;
    const r = T.MathUtils.clamp(f*f / (.048*2.6*Math.max(.1,focus-f)), .009, maxR);
    iris.uniforms.radius.value.set(r*h/w,r);
    iris.uniforms.taps.value = budget ? 18 : 36;
    mix.uniforms.strength.value = T.MathUtils.smoothstep(camera.zoom,1.015,1.53);
    ready = true;
  }
  const composite = mix.render.bind(mix);
  mix.render = (renderer, write, read) => {
    mix.needsSwap = ready;
    if (!ready) return;
    reduce.render(renderer,plate,read);
    iris.render(renderer,blur,plate);
    composite(renderer,write,read);
    ready = false;
  };
  const dispose = mix.dispose.bind(mix);
  mix.dispose = () => {
    for (const item of [mask, plate, blur, coc, reduce, iris]) item.dispose();
    dispose();
  };
  return {pass: mix, aim, capture};
}
