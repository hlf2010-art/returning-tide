// The title and loading screen: the Bund at blue hour as a painted backdrop (public/title/bund-night.webp),
// brought to life with a light touch: glints on the Huangpu, the promenade lamps breathing, the Pearl's
// spheres pulsing. Loading is the tide coming in: a gold tide line rises from the foot of the screen to
// the river's real surface in the painting, a tide gauge on the right reads it off, and once the city is
// ready the line settles, the gauge switches to a live Wusong reading and the menu lights up on the water.
// Stops drawing once the game begins.

const IMG = { src: '/title/bund-night.webp', w: 1672, h: 941 };
// light sources in the image's own pixels
const LAMPS = [[588, 566, 46], [493, 651, 26], [426, 687, 18], [361, 478, 14]];
const WATER = 722;   // the river's far edge, in image pixels
const NEON = [[1319, 468, 22, '255,80,170'], [1318, 621, 26, '255,90,180'], [1588, 372, 10, '255,235,225']];

export function createTitleScreen() {
  const root = document.getElementById('entry');
  const canvas = document.getElementById('entry-fx');
  const scale = root.querySelector('.gauge .scale');
  const rv = root.querySelector('.gauge .rv'), rk = root.querySelector('.gauge .rk');
  const pctEl = document.getElementById('load-pct');
  const ctx = canvas.getContext('2d');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');

  // ---- loading progress: the boot's steps (main.js), each with its place on the line ----
  // Inside a step the line follows the step's own count where it has one (the shader builds, the files
  // downloading), and otherwise creeps towards the next step's place without reaching it. (It used to
  // follow the file count alone, which reached its end early and left the line creeping on a timer,
  // stopped whenever the boot held the main thread: 79-81% on a Mac in Safari.)
  let ready = false, shown = 0, done = false;
  let from = 0, to = 0.03, part = null, since = performance.now(), downloads = false;
  let files = 0;          // the share of the files three.js is loading that are in
  let detach = () => {};
  function track(manager) {
    const prev = manager.onProgress;
    manager.onProgress = (url, loaded, total) => {
      files = total ? loaded / total : 0;
      prev?.(url, loaded, total);
    };
    detach = () => { manager.onProgress = prev; };
  }
  // where the boot is: a step from one place on the line to the next; f, the share of it done, or
  // 'downloads' to follow the files
  function stage(a, b, f = null) {
    if (a < from) return;      // (a step the boot has gone past: a warm-up it no longer waits for)
    if (a !== from || b !== to) { from = a; to = b; part = null; since = performance.now(); downloads = false; }
    if (f === 'downloads') downloads = true;
    else if (typeof f === 'number') part = Math.max(part ?? 0, Math.min(1, f));
  }
  const target = () => {
    if (ready) return 1;
    // the creep: towards 70% of the step over a few seconds; where the step counts, the count leads
    const creep = 0.7 * (1 - Math.exp(-(performance.now() - since) / 3000));
    const counted = part ?? (downloads ? files : null);
    const f = counted === null ? creep : Math.max(counted, creep * 0.6);
    return from + (to - from) * Math.min(1, f);
  };
  // the gauge: one metre is PX pixels; the river surface in the painting reads the live tide, the screen's
  // foot reads low water, and the line's reading in between is what the gauge shows while loading
  const PX = 60;
  const zh = () => (document.documentElement.lang || 'zh').startsWith('zh');
  // a pseudo-real Wusong tide: semidiurnal, 12.42 h period, phase from the wall clock
  const tide = () => {
    const h = Date.now() / 3.6e6, ph = 2 * Math.PI * (h - 3.1) / 12.42;
    return { m: 2.2 + 1.4 * Math.cos(ph), rising: Math.sin(ph) < 0 };
  };
  let live = tide();
  let wl = 0;            // waterline in screen px (top of the river surface)
  const setLine = (p) => {
    root.style.setProperty('--lv', p.toFixed(4));
    if (pctEl) pctEl.textContent = `${Math.round(p * 100)}%`;
    if (rv) rv.textContent = (live.m - (H - wl) * (1 - p) / PX).toFixed(2);
  };
  const label = () => {
    if (!rk) return;
    rk.textContent = done
      ? (zh() ? `吴淞潮位 · ${live.rising ? '涨' : '落'}` : `Wusong tide · ${live.rising ? 'rising' : 'falling'}`)
      : (zh() ? '潮水上涨中' : 'Tide coming in');
  };
  const buildScale = () => {
    if (!scale) return;
    // ticks every half metre, from 2.5 m above the surface down to the foot of the screen
    const top = Math.ceil((live.m + 1.5) * 2) / 2, low = live.m - (H - wl) / PX;
    let html = '';
    for (let v = top; v > low; v -= 0.5) {
      const y = wl - (v - live.m) * PX, whole = Math.abs(v - Math.round(v)) < 1e-6;
      html += `<i class="${whole ? 'm' : ''}" style="top:${y.toFixed(1)}px">${whole ? `<span>${v.toFixed(0)}</span>` : ''}</i>`;
    }
    scale.innerHTML = html;
  };

  // ---- glints on the river, seeded from where the image's reflections actually are ----
  const spots = [];
  const img = new Image();
  img.src = IMG.src;
  img.onload = () => {
    const k = 2, w = IMG.w / k | 0, h = IMG.h / k | 0;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h).data;
    for (let y = 735 / k | 0; y < 935 / k; y++) {
      for (let x = 600 / k | 0; x < w; x++) {
        // the railing cuts across the lower left: keep to open water above it
        const ix = x * k, iy = y * k;
        if (iy > 790 + (ix - 600) * 0.2 && ix < 1500) continue;
        const i = (y * w + x) * 4, l = (d[i] + d[i + 1] + d[i + 2]) / 3;
        if (l > 96) spots.push([ix, iy, d[i], d[i + 1], d[i + 2], l]);
      }
    }
  };
  const glints = [];
  const spawn = (g) => {
    const s = spots[(Math.random() * spots.length) | 0];
    const near = (s[1] - 735) / 200;                       // 0 at the far bank, 1 at the railing
    g.x = s[0]; g.y = s[1] + (Math.random() - 0.5) * 3; g.len = 4 + near * 26 * (0.4 + Math.random());
    g.r = Math.min(255, s[2] + 40); g.g = Math.min(255, s[3] + 40); g.b = Math.min(255, s[4] + 40);
    g.a = 0.35 + 0.5 * Math.min(1, (s[5] - 96) / 120); g.t = 0; g.life = 0.5 + Math.random() * 1.6; g.vx = (Math.random() - 0.5) * 6;
    return g;
  };

  let W = 0, H = 0, dpr = 1, sc = 1, ox = 0, oy = 0;
  label();
  const resize = () => {
    W = canvas.clientWidth; H = canvas.clientHeight; dpr = Math.min(1.5, devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    sc = Math.max(W / IMG.w, H / IMG.h); ox = (W - IMG.w * sc) / 2; oy = (H - IMG.h * sc) / 2;
    // the river's far edge in the painting, kept on screen and clear of the title on very tall windows
    wl = Math.round(Math.min(H * 0.86, Math.max(H * 0.52, oy + WATER * sc)));
    root.style.setProperty('--wl', wl + 'px');
    buildScale(); setLine(shown);
  };
  addEventListener('resize', resize); resize();

  const radial = (x, y, r, rgb, a) => {
    const X = ox + x * sc, Y = oy + y * sc, R = r * sc;
    const gr = ctx.createRadialGradient(X, Y, 0, X, Y, R);
    gr.addColorStop(0, `rgba(${rgb},${a})`); gr.addColorStop(0.35, `rgba(${rgb},${a * 0.35})`); gr.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = gr; ctx.fillRect(X - R, Y - R, 2 * R, 2 * R);
  };

  let last = performance.now(), raf = 0, lastTide = 0;
  function finish() { shown = 1; done = true; lastTide = performance.now(); setLine(1); label(); root.classList.add('loaded'); }
  const language = new MutationObserver(label);
  language.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  const frame = (now) => {
    raf = requestAnimationFrame(frame);
    if (root.classList.contains('hidden')) { stop(); return; }
    const still = motion.matches;
    const dt = Math.min(0.05, (now - last) / 1000); last = now; const t = still ? 0 : now / 1000;
    // the loading line eases towards where loading is
    if (!done) {
      const tg = target(); shown += (tg - shown) * Math.min(1, dt * (ready ? 5 : 2.5));
      if (ready && shown > 0.995) finish();
      setLine(shown);
    } else if (now - lastTide > 30000) { lastTide = now; live = tide(); buildScale(); setLine(1); label(); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';
    for (const [x, y, r] of LAMPS) radial(x, y, r * (1 + 0.06 * Math.sin(t * 1.3 + x)), '255,214,150', 0.22 + 0.06 * Math.sin(t * 0.9 + y));
    for (const [x, y, r, rgb] of NEON) radial(x, y, r, rgb, 0.18 + 0.14 * (0.5 + 0.5 * Math.sin(t * 1.1 + x * 0.01)));
    if (!still && spots.length) {
      while (glints.length < 170) glints.push(spawn({}));
      ctx.lineCap = 'round';
      for (const g of glints) {
        g.t += dt; if (g.t > g.life) spawn(g);
        g.x += g.vx * dt;
        const f = Math.sin(Math.PI * g.t / g.life), X = ox + g.x * sc, Y = oy + g.y * sc, half = g.len * sc * 0.5;
        ctx.strokeStyle = `rgba(${g.r},${g.g},${g.b},${g.a * f})`; ctx.lineWidth = Math.max(0.8, 1.6 * sc);
        ctx.beginPath(); ctx.moveTo(X - half, Y); ctx.lineTo(X + half, Y); ctx.stroke();
      }
    }
    ctx.globalCompositeOperation = 'source-over';
  };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; language.disconnect(); removeEventListener('resize', resize); detach(); };
  raf = requestAnimationFrame(frame);

  return {
    track, stage,
    // the city has loaded: fill the line, flare, bring the card in
    ready() { ready = true; root.classList.remove('loading'); if (motion.matches) finish(); },
    fail() { root.classList.remove('loading'); root.classList.add('failed'); finish(); stop(); },
  };
}
