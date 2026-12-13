// Realism shots: fixed camera views through the game's own renderer (HUD hidden), for blind
// real-vs-rendered judging. Each shot is a camera position + look target + hour.
//   NODE_PATH=$(npm root -g) node tools/realism/capture.mjs <url> <outDir> [id,id] [preset]
import { createRequire } from 'module';
import fs from 'fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const [url = 'http://127.0.0.1:4174/', out = '/tmp/real', only = '', preset = 'mac', W = '1600', H = '900'] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
export const SHOTS = [
  { id: 'nanjing-dusk', hour: [18, 0], pos: [-478, 1.7, -198.5], look: [-380, 6.5, -201.5] },
  { id: 'customs-dusk', hour: [17, 45], pos: [21, 4.6, 2], look: [-36, 13, 34] },
  { id: 'hankou-dusk', hour: [18, 15], pos: [0.4, 1.7, 3.5], look: [-40, 3, -0.5] },
  { id: 'bund-morning', hour: [8, 0], pos: [21, 4.6, -38], look: [-24, 12, -160] },
  { id: 'nanjing-day', hour: [14, 30], pos: [-300, 1.7, -196], look: [-200, 8, -203] },
  { id: 'hankou-day', hour: [11, 0], pos: [-20, 1.7, 1], look: [-70, 4, 0] },
  { id: 'pudong-day', hour: [15, 30], pos: [20, 4.6, -12], look: [300, 30, -40] },
  { id: 'lobby', hour: [16, 0], pos: [-48, 1.7, -217], look: [-48, 2.6, -240], inside: true },
  { id: 'room-window', hour: [15, 0], tp: [-36.3, -231.2, -Math.PI / 2 + 0.05, -0.12, 23.5] },
  { id: 'room-bed', hour: [15, 0], tp: [-37.0, -227.8, Math.PI + 0.9, -0.2, 23.5] },
  { id: 'aia-lobby', hour: [11, 0], tp: [-33, -145.5, Math.PI / 2, 0.02] },
];
// tp: [x, z, yaw, pitch, floorY] as player.teleport takes it -> a camera pos + look
for (const s of SHOTS) if (s.tp) {
  const [x, z, yaw, pitch, fy = 0] = s.tp, ey = fy + 1.62;
  s.pos = [x, ey, z]; s.look = [x - Math.sin(yaw) * 10, ey + Math.tan(pitch) * 10, z - Math.cos(yaw) * 10];
}
const shots = only ? SHOTS.filter((s) => only.split(',').includes(s.id)) : SHOTS;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: +W, height: +H } });
const errors = [];
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
await page.goto(url + `?gfx=${preset}&fresh&life=0&nolock&tips=0`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__bund && window.__bund.mode === 'entry', null, { timeout: 300000 });
await page.evaluate(() => { window.__bund.start(); window.__bund.dtMax = 0.25; });
await page.waitForTimeout(3000);
const frames = (n = 3) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
for (const s of shots) {
  const t0 = Date.now();
  // (teleport first so the player-position systems — rooms, regions, crowd — follow the camera)
  await page.evaluate((s) => {
    const b = window.__bund; const dx = s.look[0] - s.pos[0], dz = s.look[2] - s.pos[2];
    if (s.tp) b.player.teleport(...s.tp); else b.player.teleport(s.pos[0], s.pos[2], Math.atan2(-dx, -dz), 0, s.pos[1] > 10 ? s.pos[1] - 1.62 : undefined);
  }, s);
  await frames(6);
  await page.evaluate((s) => { const b = window.__bund; b.heroShots.splice(0, b.heroShots.length, ...b.heroShots.filter((x) => x.id !== s.id), s); b.heroShot(s.id); }, s);
  await frames(Number(process.env.SETTLE || 14));
  await page.evaluate(() => { const v = document.getElementById('view'); for (const el of document.body.children) if (!el.contains(v)) el.dataset.vis = el.style.visibility, el.style.visibility = 'hidden'; });
  await frames(2);
  await page.screenshot({ path: `${out}/${s.id}.png` });
  await page.evaluate(() => { for (const el of document.body.children) if ('vis' in el.dataset) { el.style.visibility = el.dataset.vis; delete el.dataset.vis; } window.__bund.endShot(); });
  console.log(s.id, ((Date.now() - t0) / 1000).toFixed(1) + 's');
}
console.log(errors.filter((e) => !/GPU stall|WebGL|swiftshader|AudioContext/i.test(e)).slice(0, 10).join('\n') || 'no console errors');
await browser.close();
