// Run after npm run build. Playwright can be installed separately (see interactiontest.mjs).
// Fixed camera samples, independent of how many frames the machine can draw per second.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { preview } from 'vite';
import { benchAt, benchStats, frameSummary } from '../src/engine/bench.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const { CHROMIUM, DIST = 'dist', PRESET = 'low', FRAMES = '64', MESA, SHOT, HOUR = '20' } = process.env;
const count = Number(FRAMES);
assert.ok(Number.isInteger(count) && count >= 9);
const poses = Array.from({ length: count }, (_, i) => benchAt(i / (count - 1)));
const server = await preview({ build: { outDir: DIST }, preview: { host: '127.0.0.1', port: 0, open: false }, logLevel: 'error' });
let browser;
try {
  browser = await chromium.launch({ executablePath: CHROMIUM, args: MESA === '1'
    ? ['--use-gl=angle', '--use-angle=gl-egl', '--enable-gpu', '--ignore-gpu-blocklist'] : [] });
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const errors = [];
  page.on('pageerror', e => { errors.push(e.message); console.error(e); });
  page.on('console', msg => { if (msg.type() === 'error') console.error(msg.text().slice(0, 250)); });
  await page.goto(server.resolvedUrls.local[0] + '?bench&nolock&fresh&hour=' + encodeURIComponent(HOUR) + '&gfx=' + encodeURIComponent(PRESET),
    { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForFunction(() => window.__bund?.mode === 'entry' || document.querySelector('#entry.failed,#recovery'), null, { timeout: 360000 });
  const report = await page.evaluate(async poses => {
    const g = window.__bund;
    if (g?.mode !== 'entry' || !g.world.crowd || !g.world.throng) throw Error('Incomplete city');
    const { R, player, camera } = g;
    const r = R.renderer, gl = r.getContext();
    const gpu = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = gl.getParameter(gpu ? gpu.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
    document.querySelector('#bench-panel')?.remove();
    g.start();
    R.setLevel(0);
    R.tick = () => {}; // Keep adaptive resolution from changing the work between runs.
    const draw = R.composer.render.bind(R.composer);
    const update = player.update.bind(player);
    let i = -8, last, calls = 0, triangles = 0;
    const rows = [], laps = [];
    player.update = dt => {
      const { pos, look } = poses[Math.max(0, i)];
      player.teleport(pos[0], pos[2], Math.atan2(pos[0] - look[0], pos[2] - look[2]), 0);
      update(dt);
      camera.position.fromArray(pos);
      camera.lookAt(...look);
    };
    // Count reflections too, including on older builds that reset after those passes.
    const render = r.render.bind(r);
    r.render = (...args) => {
      const info = r.info.render, c = info.calls, t = info.triangles;
      render(...args);
      calls += info.calls - c;
      triangles += info.triangles - t;
    };
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error('Route timed out')), 300000);
      R.composer.render = dt => {
        draw(dt);
        const now = performance.now();
        if (g.mode !== 'play' || gl.isContextLost() || document.hidden) return reject(Error('Interrupted route'));
        if (i >= 0) rows.push({ ms: now - last, calls, triangles });
        last = now;
        calls = triangles = 0;
        if (++i === poses.length) {
          laps.push(rows.splice(0));
          if (laps.length === 1) {
            i = -8; // repeat with shaders and regional resources warm
            return;
          }
          r.setAnimationLoop(null);
          clearTimeout(timeout);
          // Read back only after timing. A valid WebGL context and many
          // draw calls can still produce a completely black HDR frame.
          const [w, h] = R.pixels, image = new Uint8Array(w * h * 4);
          gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, image);
          let lit = 0;
          for (let j = 0; j < image.length; j += 4) {
            if (Math.max(image[j], image[j + 1], image[j + 2]) > 32) lit++;
          }
          const capture = gl.canvas.toDataURL();
          // A separate, untimed pass checks linear colour before bloom can
          // spread invalid environment samples across the whole screen.
          const target = new g.THREE.WebGLRenderTarget(w, h, { type: g.THREE.HalfFloatType });
          const hdr = new Float32Array(image.length);
          try {
            r.setRenderTarget(target);
            render(g.scene, camera);
            gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, hdr);
            if (gl.getError() !== gl.NO_ERROR) return reject(Error('HDR readback failed'));
          } finally {
            r.setRenderTarget(null);
            target.dispose();
          }
          resolve({ renderer, pixels: R.pixels, preset: R.gfx.preset, laps, capture,
            litFraction: lit / (w * h), finiteHDR: hdr.every(Number.isFinite) });
        }
      };
    });
  }, poses);
  if (SHOT) await writeFile(SHOT, Buffer.from(report.capture.split(',')[1], 'base64'));
  delete report.capture;
  assert.ok(report.finiteHDR, 'Non-finite HDR samples');
  assert.ok(report.litFraction > 0.01, 'Final city frame is black');
  assert.deepEqual(errors, []);
  assert.equal(report.preset, PRESET);
  const { laps, ...settings } = report;
  const results = laps.map(rows => {
    assert.equal(rows.length, count);
    assert.ok(rows.every(r => r.calls > 0 && r.triangles > 0 && r.ms > 0));
    const ms = rows.map(r => r.ms);
    const mean = key => rows.reduce((s, r) => s + r[key], 0) / count;
    return { rows, calls: mean('calls'), triangles: mean('triangles'),
      ...frameSummary(ms), low1: benchStats(ms).low1 };
  });
  console.log(JSON.stringify({ ...settings, hour: HOUR, first: results[0], repeat: results[1] }));
} finally {
  await browser?.close();
  await server.close();
}
