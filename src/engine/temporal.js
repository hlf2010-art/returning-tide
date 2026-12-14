// One city draw per frame. Use the previous camera transform to
// keep subpixel rails, stone inlays and roof lines stable while walking.
// History is linear HDR with view-space distance in alpha. Moving geometry
// has no velocity buffer, so cap the old colour to the current neighbourhood.
import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { CopyShader } from 'three/addons/shaders/CopyShader.js';

const resolve = {
  name: 'TemporalResolve',
  uniforms: {
    tDiffuse: { value: null }, zMap: { value: null }, previous: { value: null },
    oldFromNew: { value: new THREE.Matrix4() }, clipRange: { value: new THREE.Vector2() },
    texel: { value: new THREE.Vector2() }, valid: { value: false },
  },
  vertexShader: CopyShader.vertexShader,
  fragmentShader: /* glsl */ `
    varying vec2 vUv;
    uniform sampler2D tDiffuse, zMap, previous;
    uniform mat4 oldFromNew;
    uniform vec2 clipRange, texel;
    uniform bool valid;
    vec3 tap(vec2 uv) {
      vec3 c = texture2D(tDiffuse, uv).rgb;
      return any(isnan(c)) || any(isinf(c)) ? vec3(0.) : max(vec3(0.), c);
    }
    void main() {
      float z = texture2D(zMap, vUv).r;
      float dist = clipRange.x * clipRange.y / mix(clipRange.y, clipRange.x, z);
      vec3 current = tap(vUv);
      gl_FragColor = vec4(current, 1.);
      vec4 p = oldFromNew * vec4(vec3(vUv,z) * 2. - 1., 1.);
      if (!valid || p.w <= 0. || any(greaterThanEqual(abs(p.xy), vec2(p.w)))) return;
      vec2 uv = .5 * p.xy / p.w + .5;
      vec4 h = texture2D(previous, uv);
      float expected = dist * p.w;
      float occlusion = smoothstep(.012, .078, abs(h.a - expected) / max(.2,expected));
      vec3 l = tap(vUv - vec2(texel.x, 0.)), r = tap(vUv + vec2(texel.x, 0.));
      vec3 t = tap(vUv + vec2(0., texel.y)), b = tap(vUv - vec2(0., texel.y));
      vec3 lo = min(current, min(min(l,r), min(t,b)));
      vec3 hi = max(current, max(max(l,r), max(t,b)));
      // Prevent both disocclusion trails and a one-pixel glint persisting
      // in a dark room. Slower convergence on more distant, finer details.
      vec3 history = clamp(h.rgb, lo, hi);
      vec3 diff = abs(history - current) / (.09 + current + history);
      float reject = smoothstep(.24,.86, dot(diff, vec3(.25,.6,.15)));
      float weight = mix(.68,.82,smoothstep(3.,80.,dist));
      // Foreground traffic can cover tens of pixels between samples.
      // Drop stale colour where depth *and* current radiance disagree,
      // while retaining the history of a subpixel fence in the distance.
      vec3 residual = abs(h.rgb-current) / (.11 + h.rgb + current);
      float mismatch = smoothstep(.13,.52,dot(residual,vec3(.25,.6,.15)));
      float localMotion = mismatch * (1. - smoothstep(12.,42.,dist));
      weight *= 1. - mix(.53,.72,localMotion) * occlusion;
      weight *= 1. - .135 * localMotion;
      weight *= 1. - reject * mix(.73,.22,smoothstep(2.,16.,dist));
      gl_FragColor.rgb = mix(current, history, weight);
    }`,
};

export class TemporalPass extends ShaderPass {
  constructor(camera, depthOf) {
    super(resolve);
    this.camera = camera;
    this.depthOf = depthOf;
    this.previousVP = new THREE.Matrix4();
    this.inverseVP = new THREE.Matrix4();
    this.previousEye = new THREE.Vector3();
    this.history = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.copy = new ShaderPass({
      name: 'StoreHistory',
      uniforms: { tDiffuse: { value: null }, zMap: { value: null }, clipRange: { value: new THREE.Vector2() } },
      vertexShader: CopyShader.vertexShader,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform sampler2D tDiffuse, zMap;
        uniform vec2 clipRange;
        void main() {
          float z = texture2D(zMap, vUv).r;
          float d = clipRange.x * clipRange.y / mix(clipRange.y, clipRange.x, z);
          gl_FragColor = vec4(texture2D(tDiffuse, vUv).rgb, d);
        }`,
    });
    this.copy.uniforms.clipRange = this.uniforms.clipRange;
    this.copy.uniforms.zMap = this.uniforms.zMap;
    for (const pass of [this, this.copy]) {
      pass.material.depthWrite = pass.material.depthTest = false;
      pass.material.blending = THREE.NoBlending;
    }
    this.reset();
  }
  reset() {
    this.step = 0;
    this.depth = null;
  }
  setSize(width, height) {
    this.history.setSize(this.enabled ? width : 1, this.enabled ? height : 1);
    this.uniforms.texel.value.set(1 / width, 1 / height);
    this.reset();
  }
  // Real head motion provides samples between pixels. Injecting an extra
  // projection offset turned subpixel rails on and off at rest.
  render(renderer, write, read) {
    const cam = this.camera;
    if (this.previousEye.distanceToSquared(cam.position) > 4) this.reset();
    const u = this.uniforms;
    this.inverseVP.multiplyMatrices(cam.matrixWorld, cam.projectionMatrixInverse);
    u.oldFromNew.value.multiplyMatrices(this.previousVP, this.inverseVP);
    u.clipRange.value.set(cam.near, cam.far);
    u.valid.value = this.step > 0;
    this.previousVP.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.previousEye.copy(cam.position);
    this.depth = this.depthOf(read);
    this.uniforms.zMap.value = this.depth;
    this.uniforms.previous.value = this.step ? this.history.texture : null;
    super.render(renderer, write, read);
    this.copy.render(renderer, this.history, write);
    this.step++;
  }
  dispose() {
    this.copy.dispose();
    this.history.dispose();
    super.dispose();
  }
}
