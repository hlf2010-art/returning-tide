// Dev tool: convert Microsoft Rocketbox avatars + animations (MIT licence) into compact GLBs for
// the game, using three.js's own FBXLoader / TGALoader / GLTFExporter in headless Chromium.
//
//   NODE_PATH=$(npm root -g) node tools/rocketbox/convert.mjs <srcDir> <outDir>
//
// <srcDir> holds one folder per avatar (its Export/*.fbx and Textures/*.tga flattened into it) and
// an anim/ folder of clip FBXs, all taken from https://github.com/microsoft/Microsoft-Rocketbox.
// Output: <role>.glb per character (mesh + textures, no animation) and anim-m.glb / anim-f.glb
// (skeleton + clips) shared by every avatar of that skeleton, plus clips.json (clip speeds).
import { createRequire } from 'module';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import { join, basename } from 'path';
const { chromium } = createRequire(import.meta.url)('playwright');
const [src, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const THREE_DIR = new URL('../../node_modules/three/', import.meta.url).pathname;

// who plays whom (see README: casting from what the library offers)
export const CAST = [
  { role: 'lin', avatar: 'Business_Male_02', sex: 'm', greyHair: true },      // Old Lin: hair greyed for his age
  { role: 'su', avatar: 'Business_Female_03', sex: 'f' },                     // Ms. Su
  { role: 'p1', avatar: 'Male_Adult_09', sex: 'm' },
  { role: 'p2', avatar: 'Female_Adult_09', sex: 'f' },                        // (Female_Adult_03 wears a tank top: wrong for November)
  { role: 'p3', avatar: 'Male_Adult_10', sex: 'm' },
  { role: 'p4', avatar: 'Male_Adult_03', sex: 'm' },
  { role: 'player', avatar: 'Male_Adult_07', sex: 'm' },
  // the evening crowd (phase 3): more faces, from more places, dressed for November
  { role: 'dad', avatar: 'Business_Male_07', sex: 'm' },                      // Jibai's father, 55 (the library's older businessman)
  { role: 'c1', avatar: 'Female_Adult_07', sex: 'f' },
  { role: 'c2', avatar: 'Female_Adult_11', sex: 'f' },
  { role: 'c3', avatar: 'Female_Adult_14', sex: 'f' },
  { role: 'c4', avatar: 'Business_Female_04', sex: 'f' },
  { role: 'c5', avatar: 'Male_Adult_02', sex: 'm' },
  { role: 'c6', avatar: 'Male_Adult_12', sex: 'm' },
  { role: 'c7', avatar: 'Male_Adult_04', sex: 'm' },
  { role: 'c8', avatar: 'Female_Adult_04', sex: 'f' },
  // children, for families in the crowd (phase 4.3): the adult clips drive them, hips at their own height
  { role: 'k1', avatar: 'Female_Child_01', sex: 'f', child: true },
  { role: 'k2', avatar: 'Male_Child_01', sex: 'm', child: true },
  { role: 'p5', avatar: 'Business_Female_02', sex: 'f', greyHair: true },
  // more of the street (2026-11-27: "everyone looks alike"): more women who aren't in brown jackets, older men,
  // a schoolboy in a track-suit uniform, knitwear, hoodies; the crowd re-dyes their clothes and hair at runtime
  // (world/crowdLooks.js). Summer, sports and religious outfits left out: wrong for Shanghai in late November.
  { role: 'n1', avatar: 'Female_Adult_02', sex: 'f' },                      // white blouse, dark skirt
  { role: 'n2', avatar: 'Female_Adult_05', sex: 'f' },                      // pink jacket, jeans
  { role: 'n3', avatar: 'Female_Adult_15', sex: 'f' },                      // blue shirt, skirt, boots
  { role: 'n4', avatar: 'Business_Female_01', sex: 'f' },                   // black trouser suit
  { role: 'n5', avatar: 'Female_Adult_01', sex: 'f' },                      // shirt and jeans (fair hair: dyed dark at runtime for most)
  { role: 'n6', avatar: 'Male_Adult_06', sex: 'm' },                        // red jumper, jeans
  { role: 'n7', avatar: 'Male_Adult_08', sex: 'm' },                        // light blue shirt
  { role: 'n8', avatar: 'Male_Adult_13', sex: 'm' },                        // argyle jumper
  { role: 'n9', avatar: 'Male_Adult_18', sex: 'm' },                        // grey hoodie
  { role: 'n10', avatar: 'Male_Adult_20', sex: 'm' },                       // brown knit
  { role: 'e1', avatar: 'Male_Adult_14', sex: 'm', elder: true },          // an older man, balding, grey shirt and khakis
  { role: 'e2', avatar: 'Business_Male_04', sex: 'm', elder: true, greyHair: true },   // an older man in a waistcoat
  { role: 't1', avatar: 'Male_Adult_17', sex: 'm', teen: true },           // blue-and-white track jacket: a school uniform  // an older local woman (the library's oldest woman; hair greyed)                     // the player's own body (head hidden in first person)
];
const CLIPS = {
  m: { idle: 'm_idle_neutral_01', look: 'm_idle_look_around_01', talk1: 'm_gestic_talk_neutral_01', talk2: 'm_gestic_talk_relaxed_01', phone: 'm_cell_phone_textmessage', umbrella: 'm_umbrella_idle_01', walk: 'm_walk_neutral_01', jog: 'm_run_slow_01', wave: 'm_wave_01', shrug: 'm_gestic_shrug_01', angry: 'm_idle_angry_01',
    // variants (2026-12-13, blind judges: "everyone stands and walks the same"): name~kind plays in place of name
    // for the people who drew it (world/people.js). { file, max }: the first max seconds, looped seamlessly.
    'idle~shift': 'm_idle_neutral_02', 'idle~hip': { file: 'm_idle_neutral_08', max: 22 }, 'idle~watch': { file: 'm_idle_waiting_02', max: 18 },
    'idle~chest': { file: 'm_idle_neutral_07', max: 16 }, 'idle~breathe': 'm_idle_breathe_02', 'look~turn': 'm_idle_look_around_02',
    'walk~brisk': 'm_walk_neutral_02', 'walk~long': 'm_walk_neutral_03', 'walk~slow': 'm_walk_slow_01', 'walk~fast': 'm_walk_fast_01', 'walk~easy': 'm_walk_cool_01' },
  f: { idle: 'f_idle_neutral_01', look: 'f_idle_look_around_01', talk1: 'f_gestic_talk_neutral_01', talk2: 'f_gestic_talk_relaxed_01', phone: 'f_cell_phone_textmessage', umbrella: 'f_umbrella_idle_01', umbrellaTalk: 'f_umbrella_talk_01', umbrellaListen: 'f_umbrella_listen_01', walk: 'f_walk_neutral_01', jog: 'f_run_slow_01', wave: 'f_wave_01', shrug: 'f_gestic_shrug_01', angry: 'f_gestic_talk_angry_01',
    'idle~hip': { file: 'f_idle_neutral_06', max: 18 }, 'idle~hand': 'f_idle_neutral_09', 'idle~shift': 'f_idle_neutral_03',
    'idle~breathe': 'f_idle_breathe_03', 'idle~tilt': { file: 'f_gestic_listen_neutral_02', max: 16 }, 'look~turn': 'f_idle_look_around_03',
    'walk~brisk': 'f_walk_neutral_04', 'walk~slow': 'f_walk_slow_01', 'walk~stroll': 'f_walk_stroll_01', 'walk~fast': 'f_walk_fast_01', 'walk~sure': 'f_walk_self-assured' },
};

// the player's own set: same skeleton as 'm', plus a proper run and the catch-your-breath idles
const PLAYER_CLIPS = { idle: 'm_idle_neutral_01', walk: 'm_walk_neutral_01', jog: 'm_run_slow_01', sprint: 'm_run_fast_01', phone: 'm_cell_phone_textmessage' };   // phone: the right arm holding something up (a phone, a cup)   // (the library's breathe idles are calm, so getting winded is procedural)
// CLIPS_JSON=file.json replaces the m / f clip maps (trying out candidate clips without touching the game's set)
if (process.env.CLIPS_JSON) Object.assign(CLIPS, JSON.parse(readFileSync(process.env.CLIPS_JSON, 'utf8')));
// ONLY=player converts just the player's avatar and clips and merges them into an existing people.json
const ONLY = process.env.ONLY || null;
// ANIMS=m,f converts just those clip sets (no avatars) and merges them into the existing people.json
const ANIMS = process.env.ANIMS ? new Set(process.env.ANIMS.split(',')) : null;
// ROLES=a,b,c converts just those avatars (no clips) and merges them into the existing people.json
const ROLES = process.env.ROLES ? new Set(process.env.ROLES.split(',')) : null;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
page.on('console', (m) => { if (!m.text().startsWith('THREE.FBXLoader')) console.log('[page]', m.text()); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.route('http://rb.local/**', (route) => {
  const p = new URL(route.request().url()).pathname;
  if (p === '/') return route.fulfill({ contentType: 'text/html', body: '<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>' });
  let file = null, type = 'application/octet-stream';
  if (p.startsWith('/three/')) { file = join(THREE_DIR, p.slice(7)); type = 'text/javascript'; }
  else if (p.startsWith('/src/')) { const rel = decodeURIComponent(p.slice(5)); file = join(src, rel); if (!existsSync(file)) file = join(src, rel.split('/')[0], basename(rel.replace(/\\/g, '/'))); }
  if (!file || !existsSync(file)) return route.fulfill({ status: 404, body: '' });
  return route.fulfill({ contentType: type, body: readFileSync(file) });
});
await page.goto('http://rb.local/');
await page.evaluate(async () => {
  const THREE = await import('three');
  const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
  const { TGALoader } = await import('three/addons/loaders/TGALoader.js');
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
  const settle = (mgr) => new Promise((r) => { if (mgr.pending === 0) r(); else mgr.onLoad = r; });
  function managerFor(folder) {
    const mgr = new THREE.LoadingManager(); mgr.pending = 0;
    mgr.onStart = () => { mgr.pending++; };
    mgr.addHandler(/\.tga$/i, new TGALoader(mgr));
    mgr.setURLModifier((u) => (u.includes('/three/') || u.endsWith('.fbx')) ? u : `/src/${folder}/${u.replace(/\\/g, '/').split('/').pop()}`);
    return mgr;
  }
  // texture -> canvas (optionally recoloured) so the exporter can downscale / re-encode it
  function toCanvas(tex, recolor) {
    const img = tex.image, w = img.width, h = img.height, c = document.createElement('canvas');
    c.width = w; c.height = h; const ctx = c.getContext('2d');
    if (img.data) {                                         // DataTexture from TGALoader (RGBA)
      const id = new ImageData(new Uint8ClampedArray(img.data.buffer.slice(0)), w, h);
      ctx.putImageData(id, 0, 0);
      if (tex.flipY === false) { const t = document.createElement('canvas'); t.width = w; t.height = h; const tc = t.getContext('2d'); tc.translate(0, h); tc.scale(1, -1); tc.drawImage(c, 0, 0); return recolor ? recolor(t) : t; }
    } else ctx.drawImage(img, 0, 0);
    return recolor ? recolor(c) : c;
  }
  const grey = (c) => {                                     // hair: desaturate and lift towards silver
    const ctx = c.getContext('2d'), d = ctx.getImageData(0, 0, c.width, c.height);
    // salt-and-pepper rather than silver: half-way between his own colour and grey, slightly lifted
    for (let i = 0; i < d.data.length; i += 4) {
      const l = 0.3 * d.data[i] + 0.59 * d.data[i + 1] + 0.11 * d.data[i + 2], g = Math.min(255, 45 + l * 1.25);
      for (let k = 0; k < 3; k++) d.data[i + k] = d.data[i + k] * 0.45 + g * 0.55;
    }
    ctx.putImageData(d, 0, 0); return c;
  };
  function canvasTex(tex, { jpeg = true, recolor = null, srgb = true } = {}) {
    const t = new THREE.CanvasTexture(toCanvas(tex, recolor));
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.flipY = tex.flipY;
    t.userData.mimeType = jpeg ? 'image/jpeg' : 'image/png';
    return t;
  }

  window.convertAvatar = async (folder, greyHair) => {
    const mgr = managerFor(folder);
    const g = await new FBXLoader(mgr).loadAsync(`/src/${folder}/${folder}.fbx`);
    await settle(mgr); await new Promise((r) => setTimeout(r, 300));
    g.traverse((o) => {
      if (!o.isMesh) return;
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      const conv = ms.map((m) => {
        const hair = !!m.alphaMap || /opacity/i.test(m.name);
        const s = new THREE.MeshStandardMaterial({ name: m.name, roughness: /head/i.test(m.name) ? 0.55 : 0.78, metalness: 0 });
        if (m.map) s.map = canvasTex(m.map, { jpeg: !hair, recolor: hair && greyHair ? grey : null });
        if (m.normalMap) s.normalMap = canvasTex(m.normalMap, { srgb: false });
        if (hair) {
          if (m.alphaMap) s.alphaMap = canvasTex(m.alphaMap, { jpeg: false, srgb: false });
          s.alphaTest = 0.45; s.side = THREE.DoubleSide;
        }
        return s;
      });
      o.material = Array.isArray(o.material) ? conv : conv[0];
    });
    const glb = await new GLTFExporter().parseAsync(g, { binary: true, maxTextureSize: 1024, onlyVisible: false });
    return btoa(new Uint8Array(glb).reduce((s, b) => s + String.fromCharCode(b), ''));
  };

  window.convertAnims = async (folder, clipMap) => {
    const mgr = managerFor(folder), loader = new FBXLoader(mgr);
    const skel = await loader.loadAsync(`/src/${folder}/${folder}.fbx`);
    await settle(mgr);
    const meshes = []; skel.traverse((o) => { if (o.isMesh) meshes.push(o); });
    for (const m of meshes) m.parent.remove(m);              // skeleton only: clips bind to bone names
    const clips = [], speeds = {};
    for (const [name, spec] of Object.entries(clipMap)) {
      const file = typeof spec === 'string' ? spec : spec.file, max = (spec && spec.max) || 0;
      const a = await loader.loadAsync(`/src/anim/${file}.fbx`);
      const clip = a.animations[0]; clip.name = name;
      // size: scale tracks are all 1; non-root positions are constant bone offsets; fingers only
      // matter where the hand grips something (phone, umbrella)
      const grips = /phone|umbrella|call|bag|cup|drink/.test(name);
      clip.tracks = clip.tracks.filter((t) => {
        if (t.name.endsWith('.scale')) return false;
        if (t.name.endsWith('.position') && t.name !== 'Bip01.position') return false;
        if (!grips && /Finger/.test(t.name)) return false;
        return !/MotionExtractionHelper/.test(t.name);
      });
      // slow clips (idles, talking, phone, umbrella) resampled to 15 fps; walk / jog keep 30
      const gait = ['walk', 'jog', 'run', 'sprint'].includes(name.split('~')[0]);
      if (!gait) {
        // a long clip cut to its first `max` seconds loops seamlessly: its first B seconds are cross-faded
        // with the B seconds after the cut, so the end runs straight into the start
        const full = clip.duration, B = 1.2, cut = max && max + B < full, L = cut ? max - B : full;
        const quat = (t) => t.name.endsWith('.quaternion');
        clip.tracks = clip.tracks.map((t) => {
          const n = Math.max(2, Math.round(L * 15) + 1), interp = t.createInterpolant(), size = t.getValueSize();
          const times = new Float32Array(n), values = new Float32Array(n * size), at = (x) => Float32Array.from(interp.evaluate(Math.min(x, t.times[t.times.length - 1])));
          for (let i = 0; i < n; i++) {
            times[i] = (L * i) / (n - 1);
            const v = at(times[i]);
            if (cut && times[i] < B) {
              const w = times[i] / B, u = at(times[i] + max - B);
              if (quat(t)) THREE.Quaternion.slerpFlat(v, 0, u, 0, v, 0, w);
              else for (let k = 0; k < size; k++) v[k] = u[k] + (v[k] - u[k]) * w;
            }
            values.set(v, i * size);
          }
          return new t.constructor(t.name, times, values);
        });
        clip.duration = L;
      }
      const root = clip.tracks.find((t) => t.name === 'Bip01.position');
      if (root && gait) {
        // remove the forward drift (root motion along +Z); keep sway and bob. The game moves the body.
        const v = root.values, n = v.length / 3, z0 = v[2], z1 = v[n * 3 - 1], T = root.times[n - 1] || 1;
        speeds[name] = ((z1 - z0) / 100) / T;                // metres per second
        for (let i = 0; i < n; i++) v[i * 3 + 2] -= z0 + (z1 - z0) * (root.times[i] / T);
      }
      for (const t of clip.tracks) t.optimize();
      clips.push(clip);
    }
    const glb = await new GLTFExporter().parseAsync(skel, { binary: true, animations: clips, onlyVisible: false });
    return { b64: btoa(new Uint8Array(glb).reduce((s, b) => s + String.fromCharCode(b), '')), speeds, durations: Object.fromEntries(clips.map((c) => [c.name, +c.duration.toFixed(3)])) };
  };
});

const manifestPath = join(out, 'people.json');
const manifest = (ONLY || ROLES || ANIMS) && existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8'))
  : { source: 'Microsoft Rocketbox (MIT): https://github.com/microsoft/Microsoft-Rocketbox', units: 'centimetres (scale 0.01 at runtime)', cast: {}, clips: {} };
for (const c of CAST) {
  if (ANIMS) break;
  if (ONLY && c.role !== ONLY) continue;
  if (ROLES && !ROLES.has(c.role)) continue;
  const b64 = await page.evaluate(([f, g]) => window.convertAvatar(f, g), [c.avatar, !!c.greyHair]);
  const buf = Buffer.from(b64, 'base64');
  writeFileSync(join(out, `${c.role}.glb`), buf);
  manifest.cast[c.role] = { ...(manifest.cast[c.role] || {}), avatar: c.avatar, sex: c.sex, file: `${c.role}.glb`, bytes: buf.length, ...(c.child ? { child: true } : {}), ...(c.elder ? { elder: true } : {}), ...(c.teen ? { teen: true } : {}), ...(ROLES ? { extra: true } : {}) };
  console.log(`${c.role}: ${c.avatar} -> ${(buf.length / 1e6).toFixed(2)} MB`);
}
const sets = [['m', 'Business_Male_02', CLIPS.m], ['f', 'Business_Female_03', CLIPS.f], ['player', 'Male_Adult_07', PLAYER_CLIPS]]
  .filter(([k]) => !ROLES && (!ONLY || k === ONLY) && (!ANIMS || ANIMS.has(k)));
for (const [sex, folder, map] of sets) {
  const r = await page.evaluate(([f, m]) => window.convertAnims(f, m), [folder, map]);
  const buf = Buffer.from(r.b64, 'base64');
  writeFileSync(join(out, `anim-${sex}.glb`), buf);
  manifest.clips[sex] = { file: `anim-${sex}.glb`, bytes: buf.length, speeds: r.speeds, durations: r.durations, from: map };
  console.log(`anim-${sex}: ${Object.keys(map).length} clips -> ${(buf.length / 1e6).toFixed(2)} MB; speeds ${JSON.stringify(r.speeds)}`);
}
writeFileSync(manifestPath, JSON.stringify(manifest, null, 1));
await browser.close();
