// Exercise the real post-processing pipeline, including MSAA, live depth
// reuse, changing quality, bloom and the reflection camera. No city preload.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright');
const server = await createServer({ server: { host: '127.0.0.1', port: 0, open: false }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM,
  args: [
    '--use-gl=angle',
    '--use-angle=gl-egl',
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    '--enable-unsafe-swiftshader',
  ],
});
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
  await page.route('**/favicon.ico', (route) => route.fulfill({ status: 204 }));
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.url());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' || /GL_INVALID/.test(m.text())) errors.push(m.text());
  });
  // Load a static asset so no application boot runs in this renderer fixture.
  await page.goto(server.resolvedUrls.local[0] + 'skyline/day.webp');
  const results = await page.evaluate(async () => {
    const T = await import('/node_modules/three/build/three.module.js');
    const { createRenderer } = await import('/src/engine/renderer.js');
    const canvas = document.createElement('canvas'),
      scene = new T.Scene();
    const camera = new T.PerspectiveCamera(68, 16 / 9, 0.1, 4500);
    camera.position.set(0, 1.55, 4);
    camera.lookAt(0, 0.8, 0);
    const gfx = {
      scale: 1,
      lod: 'medium',
      shadows: 1,
      fps: 0,
      msaa: 0,
      ao: false,
      ssr: false,
      auto: false,
      bloom: true,
    };
    const R = createRenderer(canvas, scene, camera, { gfx }),
      r = R.renderer,
      gl = r.getContext();
    const post = new T.Mesh(new T.BoxGeometry(1, 2, 1), new T.MeshStandardMaterial({ color: 0xcb8356 }));
    post.position.y = 1;
    const floor = new T.Mesh(new T.PlaneGeometry(12, 12), new T.MeshStandardMaterial({ color: 0x898b9b }));
    floor.rotation.x = -Math.PI / 2;
    floor.userData.ssrMask = new T.MeshBasicMaterial({ color: 0x000000 });
    const veil = new T.Mesh(
      new T.BoxGeometry(2, 2, 1),
      new T.MeshBasicMaterial({ depthWrite: false, transparent: true, opacity: 0 }),
    );
    veil.position.set(0.2, 1.5, 1.2);
    scene.add(floor, post, veil, new T.HemisphereLight(0xffffff, 0x848484, 2));
    scene.background = new T.Color(0.16, 0.25, 0.37);
    R.setReflectors([floor]);
    const tests = [];
    for (const [msaa, ao, ssr] of [
      [0, false, false],
      [0, true, false],
      [2, true, false],
      [2, true, true],
      [0, true, true],
      [0, false, false],
      [0, true, false],
    ]) {
      R.apply({ ...gfx, msaa, ao, ssr });
      const draw = () => {
        R.aerial.uniforms.sigma.value = .00022;
        R.aerial.uniforms.shutter.value = .32;
        R.frame(0.125);
        R.composer.render(0.05);
        const pixels = new Uint8Array(canvas.width * canvas.height * 4);
        gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        return pixels;
      };
      veil.visible = false;
      const first = draw();
      veil.visible = true;
      R.temporal.reset(); // compare with the same history state
      const second = draw();
      const projection = camera.projectionMatrix.clone();
      camera.position.x += 0.018;
      const third = draw();
      if (R.aerial.uniforms.shutter.value !== .32)
        throw Error('Short camera motion unexpectedly treated as a cut');
      if (!projection.equals(camera.projectionMatrix)) throw Error('Projection changed during resolve');
      if (ao && (!R.temporal.uniforms.valid.value || !third.some((v, i) => i % 4 === 0 && v > 0)))
        throw Error('Temporal history did not accumulate');
      camera.position.x -= 0.018;
      camera.position.z += 3;
      draw();
      if (ao && R.temporal.uniforms.valid.value) throw Error('Stale history after teleport');
      if (R.aerial.uniforms.shutter.value !== 0) throw Error('Exposure swept across a camera cut');
      camera.position.z -= 3;
      let light = 0,
        changed = 0;
      for (let i = 0; i < first.length; i += 4) {
        light += first[i];
        if (Math.abs(second[i] - first[i]) > 2) changed++;
      }
      tests.push({
        msaa,
        ao,
        ssr,
        err: gl.getError(),
        changed,
        light: Math.round((light * 4) / first.length),
        depth:
          !ao ||
          (!!R.gtao.depthTexture &&
            !R.gtao.normalRenderTarget &&
            (!ssr || R.gtao.depthTexture === R.ssr.beautyRenderTarget.depthTexture)),
      });
    }
    // A slow pan across thin, high-contrast rails, measured with and
    // without the temporal pass. Compare the frame-to-frame RMS after
    // the same exposure, motion, depth, AO and output transform.
    scene.clear();
    scene.background = new T.Color(.6,.6,.6);
    const pitch = 8 * Math.tan(T.MathUtils.degToRad(camera.fov / 2)) / canvas.height;
    const rail = new T.BoxGeometry(.63 * pitch, 2.6, .01);
    const iron = new T.MeshBasicMaterial({color: 0x151515});
    const fence = new T.InstancedMesh(rail, iron, 61);
    for (let i = -30; i <= 30; i++) fence.setMatrixAt(i+30,new T.Matrix4().makeTranslation(i*5.15*pitch,0,0));
    scene.add(fence);
    camera.rotation.set(0, 0, 0);
    function shimmer(msaa, on) {
      R.apply({ ...gfx, ao: true, msaa, bloom: false });
      R.temporal.enabled = on;
      const a = new Uint8Array(240 * 4), b = new Uint8Array(a.length);
      let total = 0;
      for (let f = 0; f < 32; f++) {
        camera.position.set(f * pitch * .125, 0, 4);
        R.frame(.125);
        R.composer.render(.05);
        gl.readPixels(40,90,240,1,gl.RGBA,gl.UNSIGNED_BYTE,b);
        if (f >= 8) for (let j=0; j<b.length; j+=4) total += (b[j]-a[j])**2;
        a.set(b);
      }
      return Math.sqrt(total / (24 * 240));
    }
    R.aerial.uniforms.sigma.value = 0;
    R.aerial.uniforms.shutter.value = 0;
    const motion = [0,2].map(msaa => ({msaa, single:shimmer(msaa,false), temporal:shimmer(msaa,true)}));
    return { tests, motion };
  });
  console.table(results.tests);
  console.table(results.motion);
  assert.deepEqual(errors, []);
  for (const row of results.motion) {
    assert.ok(row.single > 0 && row.temporal > 0 && row.temporal < row.single,
      'The moving fence should retain contrast and flicker less');
  }
  for (const row of results.tests) {
    assert.equal(row.err, 0);
    assert.ok(row.light > 40 && row.light < 225 && row.depth);
    // The fully transparent, non-writing volume must not occlude the scene.
    if (!row.ssr) assert.equal(row.changed, 0);
  }
} finally {
  await browser.close();
  await server.close();
}
