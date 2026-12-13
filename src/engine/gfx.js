// Graphics settings: what the renderer does, how many people and cars there are, how often it draws.
// Pure (no three.js); the renderer, the crowd, the traffic and the frame loop read it.
//   preset     low | mac (Mac mini M4 class) | high | ultra (RTX 4080 class) | custom
//   scale      render resolution, as a fraction of the screen's (capped device pixel ratio): 0.5 - 1.5
//   fps        frame-rate cap: 30 | 60 | 120 | 0 (no cap)
//   msaa       multisampling: 0 (SMAA instead) | 2 | 4
//   shadows    how many lamps cast shadow maps: 0 - 2
//   ao         ambient occlusion (contact shadows)      ssr   wet-ground reflections
//   bloom      glow round lights                        mirror   river reflection resolution (px)
//   refl       people's reflections in the paving (world/peopleReflect.js)
//   lod        level of detail and density: low | medium | high | ultra (people, cars, distant detail)
//   auto       adapt effects and resolution to sustained load
// On first run the preset is picked from the GPU the browser reports; after that it's yours.
export const PRESETS = {
  low:   { scale: 0.7, fps: 30, msaa: 0, shadows: 0, ao: false, ssr: false, refl: false, bloom: true, mirror: 512, lod: 'low', auto: true },
  mac:   { scale: 0.9, fps: 60, msaa: 0, shadows: 1, ao: true, ssr: false, refl: true, bloom: true, mirror: 768, lod: 'medium', auto: true },
  high:  { scale: 1.0, fps: 60, msaa: 2, shadows: 2, ao: true, ssr: true, refl: true, bloom: true, mirror: 1024, lod: 'high', auto: true },
  ultra: { scale: 1.25, fps: 0, msaa: 4, shadows: 2, ao: true, ssr: true, refl: true, bloom: true, mirror: 2048, lod: 'ultra', auto: false },
};
// what each level of detail means in the world
export const LOD = {
  // rooms: the size of the shop-window photographs' cube faces (world/shopfronts.js)
  // people: the crowd's population at its busiest (a weekend evening; raised when Nanjing Road ran on to
  // Xizang Road); only those within ~30 m steer
  // throng: Nanjing Road's GPU-moved far crowd at its busiest (engine/throng.js), beyond ~15 m of the camera
  // nearPeople: full animated people (T0); mid: GPU-instanced people out to 30 m (T1, world/crowdMid.js)
  // round each other, the rest follow their lanes (engine/crowd.js), so it costs about what 380 did
  low:    { crowd: 0.45, people: 1200, throng: 4000, nearPeople: 6, mid: 60, ebikes: 20, traffic: 0.6, farDetail: 0.6, trees: 0, rooms: 384 },
  medium: { crowd: 1.0, people: 3300, throng: 12000, nearPeople: 12, mid: 150, ebikes: 60, traffic: 1.0, farDetail: 0.85, trees: 1, rooms: 512 },
  high:   { crowd: 1.6, people: 4300, throng: 15000, nearPeople: 16, mid: 250, ebikes: 80, traffic: 1.35, farDetail: 1.0, trees: 1, rooms: 512 },
  ultra:  { crowd: 2.4, people: 5400, throng: 20000, nearPeople: 24, mid: 350, ebikes: 100, traffic: 1.7, farDetail: 1.0, trees: 2, rooms: 512 },
};
export const FPS_CAPS = [30, 60, 120, 0];

// iPadOS can request desktop sites and identify as a Mac. Touch alone
// also matches Windows laptops, so don't use it as the only signal.
export function mobileDevice(nav = globalThis.navigator) {
  return !!(nav?.userAgentData?.mobile || /Android|iPhone|iPad|iPod/i.test(nav?.userAgent) ||
    (nav?.platform === 'MacIntel' && nav.maxTouchPoints > 1));
}

// a preset for the GPU the browser names (WEBGL_debug_renderer_info)
export function presetForGpu(name = '') {
  const n = name.toLowerCase();
  if (/rtx\s*(4070|4080|4090|5070|5080|5090|3080|3090)|radeon rx 7[89]\d0/.test(n)) return 'ultra';
  if (/rtx|radeon rx|arc a7/.test(n)) return 'high';
  if (/apple m[1-9]( pro| max| ultra)/.test(n)) return 'high';
  if (/apple/.test(n)) return 'mac';
  if (/swiftshader|llvmpipe|software|microsoft basic/.test(n)) return 'low';
  if (/intel|uhd|iris|mali|adreno|powervr|xclipse|tegra/.test(n)) return 'low';
  return 'mac';
}

export function resolve(saved = {}) {
  const base = PRESETS[saved.preset] || PRESETS.mac;
  const g = { ...base, ...(saved.preset === 'custom' ? saved : {}), preset: saved.preset || 'mac' };
  g.scale = Math.max(0.5, Math.min(1.5, +g.scale || 1));
  g.fps = FPS_CAPS.includes(+g.fps) ? +g.fps : 60;
  g.msaa = [0, 2, 4].includes(+g.msaa) ? +g.msaa : 0;
  g.shadows = Math.max(0, Math.min(2, Math.round(+g.shadows || 0)));
  g.mirror = [512, 768, 1024, 2048].includes(+g.mirror) ? +g.mirror : 1024;
  for (const k of ['ao', 'ssr', 'refl', 'bloom', 'auto']) g[k] = !!g[k];
  g.lod = LOD[g.lod] ? g.lod : 'medium';
  return g;
}
// change one thing: the preset becomes 'custom' (keeping everything else as it was)
export function tweak(g, key, value) {
  if (key === 'preset') return resolve({ preset: value });
  return resolve({ ...g, [key]: value, preset: 'custom' });
}
export const detail = (g) => LOD[g.lod];

// the frame-rate cap: given the time since the last drawn frame, draw this one?
export function shouldDraw(sinceLast, fps) {
  if (!fps) return true;
  return sinceLast >= 1000 / fps - 1.5;            // a little slack so 60 on a 60 Hz screen never skips
}

// Keep a deadline across refreshes so non-integer ratios (144 Hz to
// 60 fps) do not drift. Discard accumulated debt after a missed frame.
export function createFramePacer() {
  let beat = -Infinity, cap = 0;
  return (now, fps) => {
    if (!fps || fps !== cap) {
      cap = fps;
      beat = now;
      return true;
    }
    const interval = 1000 / fps;
    if (!shouldDraw(now - beat, fps)) return false;
    beat = now - beat >= 2 * interval - 0.01 ? now : beat + interval;
    return true;
  };
}

// Poll input normally, but refresh the 3D background at most eight times a second.
export function pauseFrameDue(now, lastPauseDraw) {
  return now - lastPauseDraw >= 125;
}

// the tree detail step (world/trees.js setQuality: 0 full .. 5 trunks only) for a level of detail
export const treeStep = (g, drop = 0) => Math.min(5, ({ ultra: 0, high: 0, medium: 1, low: 4 }[g.lod] ?? 1) + (drop >= 4 ? 2 : 0));

// Some private browsing modes throw when reading the storage property itself.
function graphicsStore() {
  try { return globalThis.localStorage; } catch { return null; }
}
const KEY = 'bund.gfx';
export function loadGfx(gpuName, store = graphicsStore(), nav = globalThis.navigator) {
  let saved = null;
  try { saved = JSON.parse(store.getItem(KEY) || 'null'); } catch { saved = null; }
  if (!saved || !saved.preset) {
    const preset = presetForGpu(gpuName);
    const limited = mobileDevice(nav) || (preset === 'mac' && nav?.deviceMemory > 0 && nav.deviceMemory <= 4);
    return { ...resolve({ preset: limited ? 'low' : preset }), detected: true };
  }
  return resolve(saved);
}
export function saveGfx(g, store = graphicsStore()) {
  try { store.setItem(KEY, JSON.stringify(g.preset === 'custom' ? { ...g, detected: undefined } : { preset: g.preset })); } catch { /* private mode */ }
}

// Crowds (Settings > Graphics): how many people, on top of the level of detail, chosen on its own so a
// heavy street can be thinned without touching anything else. Scales Nanjing Road's throng and the
// simulated crowd (people), the full animated people near you (near) and the GPU-instanced middle tier
// (mid). Saved on its own (it never turns the preset into "custom").
export const CROWD_LEVELS = {
  low:    { people: 0.5, throng: 0.3, near: 0.5, mid: 0.4 },
  medium: { people: 1, throng: 1, near: 1, mid: 1 },
  high:   { people: 1.3, throng: 1.5, near: 1.34, mid: 1.4 },
};
const CROWD_KEY = 'bund.crowd';
export function loadCrowd(store = graphicsStore(), nav = globalThis.navigator) {
  const fallback = mobileDevice(nav) ? 'low' : 'medium';
  try { const v = store.getItem(CROWD_KEY); return CROWD_LEVELS[v] ? v : fallback; } catch { return fallback; }
}
export function saveCrowd(level, store = graphicsStore()) {
  if (!CROWD_LEVELS[level]) return false;
  try { store.setItem(CROWD_KEY, level); } catch { /* private mode */ }
  return true;
}
// the numbers for a level of detail at a crowd level: { people, throng, nearPeople, mid }
export function crowdCounts(lod, level = 'medium') {
  const d = LOD[lod] || LOD.medium, f = CROWD_LEVELS[level] || CROWD_LEVELS.medium;
  return { people: Math.round(d.people * f.people), throng: Math.round((d.throng || 0) * f.throng), nearPeople: Math.max(3, Math.round(d.nearPeople * f.near)), mid: Math.round((d.mid || 0) * f.mid) };
}

// Lighting (Settings > Graphics): shadows, reflections and contact darkening in one choice, for a browser
// that can't keep up. The same switches as the advanced rows below it (so choosing one makes the preset
// "custom" unless a preset already matches); none is lit when they've been set by hand to something else.
//   low     no lamp shadows, no reflections, no ambient occlusion: the cheapest
//   medium  one lamp's shadows, people's reflections in the paving, contact shading (half-resolution AO)
//   high    two lamps' shadows, people's reflections, wet-ground reflections (SSR) and ambient occlusion
export const LIGHTING = {
  low:    { shadows: 0, ao: false, ssr: false, refl: false },
  medium: { shadows: 1, ao: true, ssr: false, refl: true },
  high:   { shadows: 2, ao: true, ssr: true, refl: true },
};
export function lightingOf(g) {
  return Object.keys(LIGHTING).find((k) => Object.entries(LIGHTING[k]).every(([key, v]) => g[key] === v)) || null;
}
export function setLighting(g, level) {
  if (!LIGHTING[level]) return g;
  const next = { ...g, ...LIGHTING[level] };
  // (back to the preset itself if that's what it now is)
  const same = Object.keys(PRESETS).find((p) => Object.entries(PRESETS[p]).every(([k, v]) => next[k] === v));
  return same ? resolve({ preset: same }) : resolve({ ...next, preset: 'custom' });
}
