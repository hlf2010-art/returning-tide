// Renderer + post: HDR scene -> bloom (lamps, lit towers) -> ACES tone map.
// Quality steps down automatically if real frame time says the GPU can't keep up.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { SSRPass } from 'three/addons/postprocessing/SSRPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { createFrameMonitor, maxDrop, qualityAt, renderRatio } from './adaptive.js';
import { mobileDevice } from './gfx.js';
import { createGradePass } from './grade.js';
import { TemporalPass } from './temporal.js';
import { createAerialPass } from './aerial.js';
import { createLinLens } from './linLens.js';

// Each step is cheaper than the one before: anti-aliasing goes first, then resolution.
// ssr: screen-space reflections on the wet ground (about 2.5 scene renders), top two steps only
const SSR_LAYER = 3;                                   // ground meshes, for the reflection passes only
// shadows: how many lamps cast shadow maps (lighting.js)
// ao: ground-truth ambient occlusion (contact darkening where things meet: kerbs, walls, under cars,
// people's feet), top two steps only; smaa: edge anti-aliasing wherever MSAA is off
const LADDER = [
  { msaa: 4, scale: 1, ssr: true, shadows: 2, ao: true, refl: true }, { msaa: 2, scale: 1, ssr: true, shadows: 2, ao: true, refl: true }, { msaa: 0, scale: 1, shadows: 1, refl: true },
  { msaa: 0, scale: 0.8, shadows: 1 }, { msaa: 0, scale: 0.65, shadows: 0 }, { msaa: 0, scale: 0.5, shadows: 0 },
];

export function createRenderer(canvas, scene, camera, { fixedLevel = null, gfx = null } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.info.autoReset = false;
  // shadow maps are drawn once per frame (main.js sets needsUpdate before the main render), not
  // again for every extra pass (river mirror, SSR) that renders the scene
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;            // (r187: PCFSoft is gone; softness comes from shadow.radius)
  renderer.shadowMap.autoUpdate = false;

  const gl = renderer.getContext();
  const viewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
  const edge = Math.min(renderer.capabilities.maxTextureSize, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
  const mobile = mobileDevice(), monitor = createFrameMonitor();
  let level = fixedLevel ?? (gfx ? 0 : window.devicePixelRatio > 1.2 ? 1 : 0);
  let G = gfx, drop = 0;
  function selectedQuality() {
    const q = fixedLevel == null && G ? qualityAt(G, drop) : { bloom: true, ...LADDER[level] };
    q.msaa = Math.min(q.msaa, renderer.capabilities.maxSamples);
    return q;
  }
  function limitForSettings() {
    if (fixedLevel != null) return 0;
    if (!G) return LADDER.length - 1;
    return G.auto ? maxDrop(G) : 0;
  }
  let quality = selectedQuality(), limit = limitForSettings();
  // (each target keeps its depth: the ambient occlusion and the aerial pass read the scene's own depth instead
  // of drawing the whole scene a second time for it)
  const makeTarget = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: quality.msaa, depthTexture: new THREE.DepthTexture(1, 1) });
  const composer = new EffectComposer(renderer, makeTarget());
  const linLens = createLinLens(camera, mobile);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);
  // the depth the scene pass wrote this frame (ambient occlusion and the aerial perspective read it)
  let sceneDepth = null;
  const renderPassRender = renderPass.render.bind(renderPass);
  const saveFocus = (r, depth) => {
    if (linLens.pass.enabled) linLens.capture(r, depth, sceneW, sceneH, quality.scale < .85);
  };
  renderPass.render = (r, w, read, ...a) => {
    sceneDepth = read.depthTexture;
    renderPassRender(r, w, read, ...a);
    saveFocus(r, sceneDepth);
  };
  // bloom a little tighter than before: lamps glow, they don't fog the frame
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.24, 0.45, 1.0);
  // One non-finite half-float can poison the entire bloom mip chain.
  // Reject it at the bright-pass input before the first filtered downsample.
  const bright = bloom.materialHighPassFilter;
  bright.fragmentShader = bright.fragmentShader.replace('float v = luminance', `
    if (any(isnan(texel)) || any(isinf(texel))) texel = vec4(0.);
    float v = luminance`);
  let sceneW = 1, sceneH = 1;                         // the size the scene is drawn at (resize())
  let ssr = null, ssrEnabled = true;                  // created once reflectors are known (setReflectors)
  function usePasses() {
    const want = !!(ssr && ssrEnabled && quality.ssr);
    // Detached passes no longer receive composer resizes. Shrinking their
    // render targets drops the GPU allocations while keeping shaders reusable.
    if (ssr && !want && composer.passes[0] === ssr) ssr.setSize(1, 1);
    if (want && composer.passes[0] !== ssr) ssr.setSize(sceneW, sceneH);     // (the scene's size, not the canvas's: resize())
    composer.passes[0] = want ? ssr : renderPass;
    if (ssr && ssr.beautyRenderTarget.samples !== quality.msaa) {
      ssr.beautyRenderTarget.dispose();
      ssr.beautyRenderTarget.samples = quality.msaa;
    }
  }
  const depthOf = read => composer.passes[0] === ssr ? ssr.beautyRenderTarget.depthTexture : sceneDepth || read.depthTexture;
  const temporal = new TemporalPass(camera, depthOf);

  // Reconstruct normals from the actual visible surface. Drawing the city
  // again with an override material turned transparent beams, alpha-tested
  // foliage and vertex-shader-driven geometry into solid silhouettes.
  const gtao = new GTAOPass(scene, camera, 512, 512, { depthTexture: null });
  gtao.blendIntensity = 0.65;
  gtao.updateGtaoMaterial({ radius: 0.49, distanceExponent: 1.4, thickness: 0.65, scale: 1, samples: 12 });
  gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
  gtao.gtaoMaterial.fragmentShader = gtao.gtaoMaterial.fragmentShader
    .replace('vec2 sinHorizons = sqrt', 'cosHorizons = clamp(cosHorizons, -1., 1.); vec2 sinHorizons = sqrt')
    .replace('ao = pow(ao, scale);', `
      ao = isnan(ao) || isinf(ao) ? 1.0 : pow(ao, scale);
      ao = mix(ao, 1., smoothstep(35., 90., -viewPos.z));`);
  const gtaoRender = gtao.render.bind(gtao);
  gtao.render = (r, write, read, ...args) => {
    // EffectComposer swaps targets, while SSR renders beauty into its own
    // buffer. Only the depth sampler changes, never the shader defines.
    const depth = temporal.enabled ? temporal.depth : depthOf(read);
    gtao.depthTexture = depth;
    gtao.gtaoMaterial.uniforms.tDepth.value = depth;
    gtao.pdMaterial.uniforms.tDepth.value = depth;
    gtao.depthRenderMaterial.uniforms.tDepth.value = depth;
    gtaoRender(r, write, read, ...args);
  };
  // the air between the eye and the far city (engine/aerial.js); main.js sets its strength from the hour and weather
  const aerial = createAerialPass();
  const aerialRender = aerial.render.bind(aerial);
  aerial.render = (r, w, read, ...a) => {
    aerial.setCamera(camera);
    aerial.uniforms.tDepth.value = composer.passes[0] === ssr && ssr ? ssr.beautyRenderTarget.depthTexture : sceneDepth || read.depthTexture;
    aerialRender(r, w, read, ...a);
  };
  composer.addPass(aerial);
  composer.addPass(temporal);
  composer.addPass(gtao);
  composer.addPass(linLens.pass);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const smaa = new SMAAPass();
  composer.addPass(smaa);
  const grade = createGradePass();                    // the camera: upscale + sharpening, lens, sensor noise (engine/grade.js)
  composer.addPass(grade);
  // Preserve the street camera's current grade (including user overrides).
  // At night its high ISO and unsharp mask accentuate subpixel eyebrow hairs.
  let beforePortrait = null;
  function setLinFocus(lin, dialogue, paused, reduced) {
    linLens.aim(lin,dialogue,paused,reduced);
    const u=grade.uniforms;
    if (!linLens.pass.enabled) {
      if (beforePortrait) for (const [name,value] of Object.entries(beforePortrait)) u[name].value=value;
      beforePortrait=null;
      return;
    }
    if (paused) return;
    beforePortrait ??= {sharpen:u.sharpen.value,grain:u.grain.value,chroma:u.chroma.value,fringe:u.fringe.value};
    const strength=THREE.MathUtils.smoothstep(camera.zoom,1.015,1.72);
    u.sharpen.value=beforePortrait.sharpen*(1-.78*strength);
    u.grain.value=beforePortrait.grain*(1-.73*strength);
    u.chroma.value=beforePortrait.chroma*(1-.84*strength);
    u.fringe.value=beforePortrait.fringe*(1-.62*strength);
  }
  // The second colour pass writes back to the original depth target.
  // GTAO samples depth in private targets and can safely occupy that slot.
  // Recheck at draw time because captures may disable temporal independently.
  const draw = composer.render.bind(composer);
  composer.render = (dt) => {
    const first = temporal.enabled ? temporal : aerial;
    if (composer.passes[1] !== first) {
      composer.passes.splice(1, 3, first, gtao, temporal.enabled ? aerial : temporal);
    }
    draw(dt);
  };
  function useLevelPasses() {
    const q = quality;
    gtao.enabled = !!q.ao;
    // The depth buffer is already resolved on these settings. Avoid an
    // extra depth resolve and a full-size history on low-power devices.
    temporal.enabled = gtao.enabled && !mobile;
    smaa.enabled = !q.msaa;
    bloom.enabled = q.bloom !== false;
  }
  useLevelPasses();

  let lastWidth, lastHeight, lastRatio, lastScreen;
  function resize(force = false) {
    const w = Math.max(2, window.innerWidth), h = Math.max(2, window.innerHeight);
    const opts = {
      mobile, low: G?.lod === 'low', auto: fixedLevel == null && G?.auto,
      baseScale: G?.scale, maxWidth: Math.min(edge, viewport[0]), maxHeight: Math.min(edge, viewport[1]),
    };
    // the scene is drawn at the chosen scale; the canvas stays at the screen's own resolution (capped as the
    // scene's is), and the last pass (engine/grade.js) upscales and sharpens into it and adds the sensor grain
    // there, a pixel to a pixel (grain drawn small and stretched by the browser made a checker lattice)
    const ratio = renderRatio(w, h, window.devicePixelRatio, quality.scale, opts);
    const screen = Math.max(ratio, renderRatio(w, h, window.devicePixelRatio, 1, opts));
    if (w !== lastWidth || h !== lastHeight || ratio !== lastRatio || screen !== lastScreen) {
      lastWidth = w; lastHeight = h; lastRatio = ratio; lastScreen = screen;
      camera.aspect = w / h; camera.updateProjectionMatrix();
      renderer.setDrawingBufferSize(w, h, screen);
    } else if (!force) return;
    // Composer starts at pixel ratio 1: every pass gets the scene's integer size
    const pw = Math.max(1, Math.min(canvas.width, Math.round(w * ratio))), ph = Math.max(1, Math.min(canvas.height, Math.round(h * ratio)));
    sceneW = pw; sceneH = ph;
    composer.setSize(pw, ph);
    if (!smaa.enabled) smaa.setSize(1, 1);
    if (!bloom.enabled) bloom.setSize(2, 2);
    else bloom.setSize(Math.round(pw / 2), Math.round(ph / 2));
    if (!gtao.enabled) gtao.setSize(1, 1);
    else gtao.setSize(Math.round(pw / 2), Math.round(ph / 2));      // (ambient occlusion at half size, smoothed by its denoise)
    grade.uniforms.texel.value.set(1 / pw, 1 / ph); grade.uniforms.aspect.value = w / h;
  }
  function rebuild() {
    const previous = quality;
    quality = selectedQuality();
    // A change of dimensions can reuse the composer and its targets.
    if (previous.msaa !== quality.msaa || !!previous.ao !== !!quality.ao) composer.reset(makeTarget());
    usePasses(); useLevelPasses(); resize(true);
  }
  function setLevel(n) {
    if (G && fixedLevel == null) { drop = Math.max(0, Math.min(maxDrop(G), n)); level = drop; }
    else level = Math.max(0, Math.min(LADDER.length - 1, n));
    rebuild();
  }
  // Resize at the start of the next drawn frame (tick runs before the render). A separate
  // requestAnimationFrame would run after the game's frame callback, and setting the canvas
  // size after the frame is drawn clears it, so every resize would show one blank frame.
  let pending = false;
  window.addEventListener('resize', () => { pending = true; });
  resize();

  function tick(paused = false, now = performance.now()) {
    if (pending) { pending = false; resize(); }
    const next = monitor.sample(now, paused || document.hidden, G?.fps, level, limit);
    if (next !== level) setLevel(next);
  }
  return {
    renderer, composer, bloom, gtao, temporal, aerial, grade, resize, tick, setLevel,
    setLinFocus,
    // new graphics settings: applied at once (auto starts again from the top)
    apply(g) { G = g; limit = limitForSettings(); drop = 0; level = fixedLevel ?? 0; monitor.reset(); rebuild(); },
    get gfx() { return G; }, get drop() { return drop; }, get dpr() { return lastRatio / quality.scale; },
    get pixels() { return [canvas.width, canvas.height]; },
    frame(t) { grade.uniforms.time.value = t; },
    get ssr() { return ssr; },
    get reflections() { return composer.passes[0] === ssr; },
    get peopleReflections() { return !!quality.refl; },     // (world/peopleReflect.js: drawn by main before the frame)
    setReflections(on) { ssrEnabled = !!on; usePasses(); },
    // Wet-ground reflections: `selects` are the ground meshes; each may carry userData.ssrMask, a
    // material that writes the per-pixel reflection strength (puddles strong, damp stone faint).
    setReflectors(selects) {
      const size = renderer.getDrawingBufferSize(new THREE.Vector2());
      ssr = new SSRPass({ renderer, scene, camera, width: size.x, height: size.y, selects });
      // SSRPass ships a 16-bit depth texture: with a 0.1 m..4.5 km camera that has no precision left at
      // the Pudong skyline, and the towers' layered surfaces z-fight (white-hot facades). Use 32-bit float.
      ssr.beautyRenderTarget.depthTexture.type = THREE.FloatType;
      const drawSSR = ssr.render.bind(ssr);
      ssr.render = (r, ...args) => {
        drawSSR(r, ...args);
        saveFocus(r, ssr.beautyRenderTarget.depthTexture);
      };
      // the mask sets how much each pixel reflects (puddles about half, damp stone a sheen); rays fade
      // out by ~30 m, so nearby cars, people, lamps and the façades across the road show in the puddles
      ssr.thickness = 0.35; ssr.maxDistance = 32; ssr.opacity = 1; ssr.blur = true; ssr.infiniteThick = false; ssr.fresnel = true; ssr.distanceAttenuation = true;
      // the reflection's strength comes from the per-pixel mask (the "metalness" target). Both places the
      // shader sets it: with distance attenuation on (the default) it's set a second time, and that one
      // used to drop the mask, which made every wet surface a full mirror
      ssr.ssrMaterial.fragmentShader = ssr.ssrMaterial.fragmentShader.replace('float op=opacity;', 'float op=opacity*metalness;').replace('op=opacity*attenuation;', 'op=opacity*metalness*attenuation;');
      if (!/opacity\*metalness\*attenuation/.test(ssr.ssrMaterial.fragmentShader)) console.warn('SSR: the mask patch did not apply (three.js changed)');
      ssr.ssrMaterial.needsUpdate = true;
      // The mask pass only draws the ground (its own layer). Its green channel holds the ground's view
      // depth, so anything standing in front of a puddle (people, cars) masks the reflection out.
      // (Normals must stay full-scene: the ray march checks the normal of whatever a ray hits.)
      for (const o of selects) o.layers.enable(SSR_LAYER);
      ssr.ssrMaterial.fragmentShader = ssr.ssrMaterial.fragmentShader.replace('if(metalness==0.) return;',
        'if(metalness==0.) return;\n\t\t\t\tfloat groundZ=texture2D(tMetalness,vUv).g; float vz=getViewZ(getDepth(vUv)); if(abs(groundZ-vz)>0.02*abs(vz)+0.05) return;');
      ssr.ssrMaterial.needsUpdate = true;
      const groundOnly = (fn) => { const m = camera.layers.mask; camera.layers.set(SSR_LAYER); try { fn(); } finally { camera.layers.mask = m; } };
      ssr._renderMetalness = function (r, _o, target) {
        const cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha(), ac = r.autoClear, bg = scene.background, fog = scene.fog;
        r.setRenderTarget(target); r.autoClear = false; scene.background = null; scene.fog = null;
        r.setClearColor(0x000000, 0); r.clear();
        for (const c of this._selects) { c._ssrBackup = c.material; c.material = c.userData.ssrMask; }
        groundOnly(() => r.render(scene, camera));
        for (const c of this._selects) c.material = c._ssrBackup;
        r.autoClear = ac; scene.background = bg; scene.fog = fog; r.setClearColor(cc, ca);
      };
      usePasses(); resize();
    },
    get frameMs() { return monitor.frameMs; }, get level() { return level; }, get quality() { return quality; },
  };
}
