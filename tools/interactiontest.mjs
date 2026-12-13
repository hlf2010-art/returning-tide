// npm run test:interaction with Playwright installed. CHROMIUM selects a local browser.
// On software GL, SKIP_CITY_DRAW=1 skips full-city draws only. UI, simulation,
// input, the figure study and its WebGL renderer are still live.
import { writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright');
const server = await createServer({ server: { host: '127.0.0.1', port: 0, open: false }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const errors = [];
page.on('pageerror', e => { errors.push(e.message); console.error(e); });
page.on('console', msg => { if (msg.type() === 'error') console.error(msg.text().slice(0, 300)); });
const press = code => page.keyboard.press(code);
const mode = async expected => assert.equal(await page.evaluate(() => window.__bund.mode), expected);
const shot = async name => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
try {
  if (process.env.SKIP_CITY_DRAW === '1') {
    console.log('Full-city drawing disabled for software GL');
    await page.addInitScript(() => {
      Object.defineProperty(window, '__bund', { configurable: true, set(game) {
        Object.defineProperty(window, '__bund', { value: game });
        queueMicrotask(() => {
          game.R.renderer.render = game.R.composer.render = () => {};
          game.noReflect = true;
        });
      } });
    });
  }
  await page.goto(server.resolvedUrls.local[0] + '?q=5&nolock&lang=en&crowd=0.2&fresh', { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForFunction(() => window.__bund?.mode === 'entry' || document.querySelector('#entry.failed, #recovery'), null, { timeout: 180000 });
  await mode('entry');
  await page.waitForSelector('#entry.loaded');
  await page.waitForTimeout(500);
  assert.ok(await page.evaluate(() => +getComputedStyle(document.querySelector('#entry .logo')).opacity > 0.95), 'title survives game CSS');
  await shot('title');
  await page.locator('#entry .lang-quick [data-v="zh"]').click();
  await page.waitForFunction(() => document.documentElement.lang === 'zh-CN');
  await page.waitForTimeout(250);
  await shot('title-zh');
  await page.locator('#entry .lang-quick [data-v="en"]').click();
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForTimeout(200);
  assert.ok(await page.evaluate(() => [...document.querySelectorAll('#entry .actions button')].every(b => {
    const r = b.getBoundingClientRect();
    return !r.width || r.x >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && +getComputedStyle(b).opacity === 1;
  })));
  await shot('title-narrow');
  await page.setViewportSize({ width: 960, height: 540 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  // Use a separate, small WebGL surface so this exercises real skins even on software GL.
  const poses = await page.evaluate(async () => {
    const { createPerson } = await import('/src/world/people.js');
    const T = __bund.THREE, actor = createPerson(__bund.world.people, 'lin');
    const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(900, 260);
    renderer.setClearColor(0x263542);
    renderer.setScissorTest(true);
    const scene = new T.Scene(), camera = new T.PerspectiveCamera(36, 180 / 260, 0.1, 10);
    const light = new T.DirectionalLight(0xffebcd, 2.1);
    light.position.set(2, 4, 3);
    scene.add(actor.root, light, new T.HemisphereLight(0xffffff, 0xcedced, 1.8));
    camera.position.set(1.45, 1, 2.8);
    camera.lookAt(0, 0.9, 0);
    const states = ['idle', 'walk', 'jog', 'walk', 'talk1'];
    const weights = [];
    actor.mixer.setTime(0);
    for (const [i, state] of states.entries()) {
      actor.play(state, 0.4);
      for (let step = 0; step < [4, 10, 5, 3, 18][i]; step++) {
        actor.setGait(state === 'walk' ? 1.3 : state === 'jog' ? 2.5 : 0);
        actor.update(1 / 20);
        const total = [...new Set(states)].reduce((sum, key) => {
          const a = actor.actions.base[key];
          return sum + (a.isScheduled() ? a.getEffectiveWeight() : 0);
        }, 0);
        weights.push(total);
      }
      renderer.setViewport(i * 180, 0, 180, 260);
      renderer.setScissor(i * 180, 0, 180, 260);
      renderer.render(scene, camera);
      if (!renderer.info.render.triangles) throw new Error('Missing animated figure');
    }
    const png = renderer.domElement.toDataURL();
    actor.dispose();
    renderer.dispose();
    return { png, weights };
  });
  assert.ok(poses.weights.every(w => Math.abs(w - 1) < 1e-6), JSON.stringify(poses.weights));
  if (process.env.SHOTS) await writeFile(`${process.env.SHOTS}/poses.png`, Buffer.from(poses.png.split(',')[1], 'base64'));
  console.log('PASS  real skinned poses, including interrupted blends at 20 Hz');

  const settings = page.locator('#entry [data-open-settings]');
  // Report frame intervals rather than treating one machine's GPU budget as a threshold.
  await page.evaluate(() => {
    const frames = window.menuFrames = [];
    const sample = now => {
      frames.push(now);
      if (window.menuFrames === frames) requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  await settings.hover();
  await page.waitForTimeout(420);
  const y = () => settings.evaluate(b => new DOMMatrix(getComputedStyle(b).transform).m42);
  assert.ok(await y() < 0, 'hover lifts button');
  await page.mouse.down();
  await page.waitForTimeout(120);
  assert.ok(await y() > 0, 'pressed feedback');
  await page.mouse.up();
  await page.waitForSelector('#settings:not(.hidden)');
  await press('Shift+Tab');
  assert.ok(await page.evaluate(() => document.activeElement.closest('#settings') !== null));
  await press('Tab');
  assert.ok(await page.evaluate(() => document.activeElement.matches('[data-close-settings]')));
  await press('Escape');
  assert.ok(await settings.evaluate(el => el === document.activeElement));
  await press('Enter');
  await mode('entry');
  assert.ok(await page.evaluate(() => document.activeElement.matches('[data-close-settings]')));
  await press('Space');
  await mode('entry');
  await page.waitForSelector('#settings.hidden', { state: 'attached' });
  for (let i = 0; i < 4; i++) { await press('Enter'); await press('Escape'); }
  await mode('entry');
  await page.waitForSelector('#settings', { state: 'hidden' });
  const frames = await page.evaluate(() => {
    const stamps = window.menuFrames;
    delete window.menuFrames;
    return stamps.slice(1).map((t, i) => t - stamps[i]).sort((a, b) => a - b);
  });
  assert.ok(frames.length > 0);
  console.log('Menu frame intervals (ms)', { count: frames.length, median: frames[Math.floor(frames.length / 2)], p95: frames[Math.floor(frames.length * 0.95)] });
  console.log('PASS  hover, press, focus loop, activation and interrupted panel transitions');
  await page.locator('#begin').click();
  await mode('play');
  await page.waitForSelector('#entry.hidden', { state: 'attached' });
  await page.keyboard.down('w');
  await press('Escape');
  await page.keyboard.up('w');
  await mode('pause');
  await page.waitForTimeout(250);
  await shot('pause');
  for (const id of ['saves', 'controls', 'settings']) {
    const trigger = page.locator(`#pause [data-open-${id}]`);
    await trigger.click();
    await page.waitForTimeout(250);
    await shot(id);
    for (const [width, height] of [[320, 640], [844, 390], [960, 540]]) {
      await page.setViewportSize({ width, height });
      if (width === 320) await shot(id + '-narrow');
      const overflow = await page.locator(`#${id} .panel`).evaluate(el => [el.scrollWidth - el.clientWidth, el.offsetHeight - innerHeight]);
      assert.ok(overflow.every(v => v <= 1), `${id} overflow at ${width}: ${overflow}`);
    }
    await page.evaluate(() => __bund.setLang('zh'));
    await page.setViewportSize({ width: 390, height: 844 });
    if (id === 'settings') await page.locator('#set-tabs [data-tab="graphics"]').click();
    await page.waitForTimeout(250);
    await shot(id + '-zh');
    assert.ok(await page.locator(`#${id} .panel`).evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await page.setViewportSize({ width: 960, height: 540 });
    await page.evaluate(() => __bund.setLang('en'));
    await press('Escape');
    await mode('pause');
    assert.ok(await trigger.evaluate(el => el === document.activeElement));
  }
  await press('Escape');
  await mode('play');
  assert.ok(await page.evaluate(() => !Object.values(__bund.player.input).some(Boolean)));
  console.log('PASS  pause submenus, viewport bounds and input release');
  for (const [key, name] of [['j', 'journal'], ['m', 'map'], ['i', 'profile']]) {
    await press(key);
    await mode(name);
    await press('Escape');
    await mode('play');
  }
  await press('i');
  await page.waitForSelector('#profile:not(.hidden)');
  await press('Escape');
  await mode('play');
  await press('p');
  await page.waitForTimeout(110);
  await press('p');
  await press('p');
  await page.waitForTimeout(600);
  assert.ok(await page.evaluate(() => __bund.phone.isOpen && document.querySelector('#phone').getBoundingClientRect().top >= 0));
  await shot('phone');
  await press('Enter');
  await press('Enter');
  await press('p');
  await page.waitForTimeout(850);
  await press('p');
  await page.waitForSelector('#phone.up .view.lock');
  await page.evaluate(() => __bund.phone.openManner());
  await page.locator('#phone [data-act="mannerAdd"]').first().click();
  const ledger = () => page.evaluate(() => __bund.life.wallet.ledger.length);
  const before = await ledger();
  await page.locator('#phone [data-act="confirmPay"]').click();
  await page.waitForSelector('#phone .sheet.paying');
  await press('Escape');
  await page.waitForTimeout(1000);
  assert.equal(await ledger(), before, 'cancelled animation must not charge player');
  await page.locator('#phone [data-act="mannerAdd"]').first().click();
  await page.locator('#phone [data-act="confirmPay"]').click();
  await page.waitForSelector('#phone .manner .ok');
  assert.equal(await ledger(), before + 1);
  await press('p');
  assert.ok(await page.evaluate(() => !__bund.phone.isOpen));
  console.log('PASS  journal, map, lazy profile, phone reversal, unlock and in-game payment cancellation');
  await page.evaluate(() => __bund.player.teleport(22.9, 10.9, -Math.PI / 2 - 0.55, -0.05));
  await page.waitForFunction(() => __bund.nearClue);
  await press('e');
  await mode('inspect');
  await press('Escape');
  await mode('play');
  await page.evaluate(() => __bund.player.teleport(21.8, -15, Math.atan2(-1.75, 0.62), -0.1));
  await page.waitForFunction(() => __bund.nearNpc);
  await press('e');
  await mode('dialogue');
  await page.waitForTimeout(600);
  await page.waitForSelector('#subtitle.interacting #sub-text .w');
  const line = await page.locator('#sub-text .w').elementHandle();
  await press('ArrowDown');
  await page.waitForSelector('#sub-options .opt:nth-child(2).sel');
  assert.ok(await line.evaluate(el => el.isConnected), 'selection preserves highlight');
  await press('ArrowUp');
  await page.waitForSelector('#sub-options .opt:first-child.sel');
  await page.waitForFunction(() => ['thought', 'chapter-card', 'place'].every(id =>
    +getComputedStyle(document.getElementById(id)).opacity === 0), null, { timeout: 3000 });
  await shot('dialogue');
  await page.setViewportSize({ width: 720, height: 405 });
  await page.evaluate(() => __bund.setLang('zh'));
  await page.waitForTimeout(300);
  assert.ok(await page.evaluate(() => {
    const line = document.getElementById('sub-text').getBoundingClientRect();
    const options = document.getElementById('sub-options').getBoundingClientRect();
    return line.top > innerHeight * 0.55 && options.bottom < innerHeight && options.height > 0;
  }), 'short-screen dialogue stays below the faces with visible choices');
  await shot('dialogue-zh');
  await page.setViewportSize({ width: 960, height: 540 });
  await press('Escape');
  await mode('play');
  await page.waitForSelector('#hud:not(.in-dialogue) #thought.on', { state: 'attached' });
  console.log('PASS  inspect, NPC conversation, moving choices and cancellation');
  for (const reducedMotion of ['no-preference', 'reduce']) {
    await page.emulateMedia({ reducedMotion });
    const values = await page.evaluate(async () => {
      const veil = document.querySelector('#veil'), samples = [];
      const enter = () => __bund.travel(() => samples.push(+getComputedStyle(veil).opacity), { down: 160, hold: 35, up: 160 });
      enter(); enter();
      const deadline = performance.now() + 5000;
      while (__bund.mode === 'travel') {
        if (performance.now() > deadline) throw new Error('Travel did not finish');
        await new Promise(r => requestAnimationFrame(r));
      }
      return { samples, clear: +getComputedStyle(veil).opacity, loops: document.getAnimations().filter(a => a.effect.getTiming().iterations === Infinity).length };
    });
    assert.deepEqual(values.samples, [1]);
    assert.equal(values.clear, 0);
    if (reducedMotion === 'reduce') assert.equal(values.loops, 0);
    await mode('play');
  }
  console.log('PASS  single travel, opaque handoff, reduced motion');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
