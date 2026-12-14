// Aerial perspective: the air between the camera and everything it sees. Shanghai's air is rarely
// clear: on an ordinary November day the Pudong towers 1-2 km off stand in a pale veil, and the
// veil is brighter and warmer toward the sun (light scattered forward by the haze), bluer away from
// it. One screen pass over the scene's HDR colour, from the depth the scene pass already wrote:
// for each pixel, how much air lies between the eye and that surface (thinning with height), how
// much of the surface's light gets through, and how much light the air itself adds.
// The sky dome (no depth) is left to its own shader, which already carries the horizon's haze.
import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const AerialShader = {
  uniforms: {
    tDiffuse: { value: null }, tDepth: { value: null },
    cameraNear: { value: 0.1 }, cameraFar: { value: 4500 },
    projInv: { value: new THREE.Matrix4() }, camWorld: { value: new THREE.Matrix4() }, camPos: { value: new THREE.Vector3() },
    previousVP: { value: new THREE.Matrix4() }, shutter: { value: 0 },
    sunDir: { value: new THREE.Vector3(0, 1, 0) },
    sigma: { value: 0 },                                    // extinction at street level, per metre (3.9 / visibility)
    scaleH: { value: 900 },                                 // the haze thins with height over this many metres
    airColor: { value: new THREE.Color(0.6, 0.65, 0.72) },  // the light the haze adds, away from the sun (linear, HDR)
    sunColor: { value: new THREE.Color(0.5, 0.42, 0.3) },   // the forward-scattered sunlight in it, toward the sun
    g: { value: 0.72 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    #include <packing>
    uniform sampler2D tDiffuse, tDepth; uniform float cameraNear, cameraFar, sigma, scaleH, g;
    uniform float shutter;
    uniform mat4 previousVP;
    uniform mat4 projInv, camWorld; uniform vec3 camPos, sunDir, airColor, sunColor;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      float d = texture2D(tDepth, vUv).x;
      if (d >= 0.99999 || sigma <= 0.0) { gl_FragColor = c; return; }
      vec4 vp = projInv * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); vp /= vp.w;
      vec3 wp = (camWorld * vec4(vp.xyz, 1.0)).xyz;
      // Integrate camera movement over a short exposure. All samples
      // come from the current colour buffer. Do not trail moving actors
      // across subsequent frames or mix in any UI pixels.
      if (shutter > 0.) {
        vec4 prev = previousVP * vec4(wp, 1.);
        vec2 v = prev.xy / max(.001, prev.w) * .5 + .5 - vUv;
        vec2 size = vec2(textureSize(tDiffuse, 0));
        float sweep = length(size * v) * shutter;
        if (prev.w > 0. && sweep > .65 && dot(v,v) < .035) {
          vec2 offset = v * shutter * min(1., 5. / sweep);
          vec3 sides = texture2D(tDiffuse, vUv + .38*offset).rgb
                     + texture2D(tDiffuse, vUv - .38*offset).rgb
                     + texture2D(tDiffuse, vUv + .17*offset).rgb
                     + texture2D(tDiffuse, vUv - .17*offset).rgb;
          c.rgb = mix(c.rgb, .25 * sides, .77*smoothstep(.65, 2., sweep));
        }
      }
      vec3 ray = wp - camPos; float dist = length(ray); vec3 dir = ray / max(dist, 1e-4);
      // optical depth through air whose density falls off exponentially with height
      float a = exp(-max(camPos.y, 0.0) / scaleH);
      float k = dir.y * dist / scaleH;
      float od = sigma * a * dist * (abs(k) > 1e-3 ? (1.0 - exp(-k)) / k : 1.0 - 0.5 * k);
      float T = exp(-od);
      // Henyey-Greenstein: bright toward the sun, a little everywhere
      float mu = dot(dir, sunDir), g2 = g * g;
      float hg = (1.0 - g2) / pow(max(1.0 + g2 - 2.0 * g * mu, 1e-4), 1.5);
      vec3 L = airColor + sunColor * hg * 0.25;
      gl_FragColor = vec4(c.rgb * T + L * (1.0 - T), c.a);
    }`,
};

export function createAerialPass() {
  const pass = new ShaderPass(AerialShader);
  pass.name = 'aerial';
  const u = pass.uniforms;
  const lastVP = new THREE.Matrix4(), eye = new THREE.Vector3();
  let initial = true;
  // the camera's matrices, each frame, and the scene's depth (set by the renderer)
  pass.setCamera = (cam) => {
    eye.setFromMatrixPosition(cam.matrixWorld);
    if (initial || eye.distanceToSquared(u.camPos.value) > 1) u.shutter.value = 0;
    u.previousVP.value.copy(lastVP);
    lastVP.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    initial = false;
    u.cameraNear.value = cam.near; u.cameraFar.value = cam.far;
    u.projInv.value.copy(cam.projectionMatrixInverse); u.camWorld.value.copy(cam.matrixWorld);
    u.camPos.value.setFromMatrixPosition(cam.matrixWorld);
  };
  return pass;
}
