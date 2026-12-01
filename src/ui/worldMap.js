// The map (M): the whole walkable city on one screen, north up, in the 潮线 (tide line) language of the phone,
// the title and the dialogue (ui/phone/tide.js). It answers the life-sim's question, "is there time?":
//   - the river takes the colour of the game's hour, with the Wusong tide written on it;
//   - rings round you mark how far you can walk in so many minutes, and every place says its minutes;
//   - the way you walked today is a jade thread behind you, fading the earlier it was (the past sinks);
//   - what is still ahead of you today stands in a column at the right: the time, where, how far.
// Places are points of light, the one you're headed for a ring. Wheel or +/- zooms, drag or the arrows pan,
// C centres on you; click a place (or anywhere) to set a waypoint (it shows on the minimap until you get there),
// click it again to clear it. M or Esc closes.
import { paint, mapExtras } from './minimap.js';
import { getLang } from './i18n.js';
import { sky, wusong } from './phone/tide.js';
import { LINE_PTS } from '../engine/metroLine.js';
import { STATIONS, PLAT } from '../world/metroLayout.js';
import { WALK_SPEED } from '../engine/movement.js';

// Metro Line 2 (Shanghai's light green), underground: its route between the two stations you can ride
const LINE2 = '#8cc63f';
const LINE_PATH = LINE_PTS.filter((_, i) => i % 8 === 0);
const STOPS = STATIONS.map((S) => { const [x, z] = S.F.toW(PLAT.ac, 0); return { x, z, name: S.name }; });
export const metroStops = () => STOPS;

const T = (zh, en) => (getLang() === 'zh' ? zh : en);
const X = (v) => (v && typeof v === 'object' ? T(v.zh, v.en) : v || '');
const B = { X0: -1610, X1: 1340, Z0: -310, Z1: 500 }, P = 1.6;     // painted bounds (metres), pixels per metre
const RIVER = { x0: 26, x1: 470 };                                  // the railing to the Pudong bank (world/layout.js, world/lujiazui.js)
const LABELS = [
  { x: 14, z: -80, zh: '外滩 · 滨江步道', en: 'The Bund promenade', rot: -Math.PI / 2, size: 12 },
  { x: -16, z: 60, zh: '中山东一路', en: 'Zhongshan Rd E-1', rot: -Math.PI / 2, size: 11 },
  { x: -300, z: -195, zh: '南京东路步行街', en: 'Nanjing Rd East', rot: 0, size: 12 },
  { x: -505, z: -120, zh: '河南中路', en: 'Henan Rd M', rot: -Math.PI / 2, size: 11 },
  { x: -95, z: 6, zh: '汉口路', en: 'Hankou Rd', rot: 0, size: 11 },
  { x: 735, z: 60, zh: '陆家嘴', en: 'Lujiazui', rot: 0, size: 13 },
  { x: 640, z: -86, zh: '东方明珠', en: 'Oriental Pearl', rot: 0, size: 11 },
  { x: 968, z: 232, zh: '世纪大道', en: 'Century Avenue', rot: 0.43, size: 11 },
  { x: 1176, z: 146, zh: '陆家嘴中心绿地', en: 'Central Green', rot: 0, size: 12 },
  { x: 830, z: 322, zh: '国金中心', en: 'IFC', rot: 0, size: 11 },
  { x: 1240, z: 492, zh: '金茂大厦', en: 'Jin Mao', rot: 0, size: 10 }, { x: 1212, z: 670, zh: '上海中心', en: 'Shanghai Tower', rot: 0, size: 10 }, { x: 1300, z: 548, zh: '环球金融中心', en: 'SWFC', rot: 0, size: 10 },
];
const SERIF = '"RT Serif Latin", "RT Serif", "Songti SC", serif', THIN = '"RT Thin", "RT Serif Latin", serif';
const INK = 'rgba(241,232,212,', GOLD = 'rgba(236,212,154,', JADE = 'rgba(169,220,200,', SEAL = '#b3352a';
const ease = (t) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
// minutes on foot, as the crow flies, rounded up: what the map promises
export const walkMins = (d) => Math.max(1, Math.ceil(d / WALK_SPEED / 60));
const minsText = (m) => T(`${m} 分钟`, `${m} min`);

export function createWorldMap({ getState, onClose, onWaypoint }) {
  const root = document.createElement('div'); root.id = 'worldmap'; root.className = 'hidden';
  root.innerHTML = `<canvas></canvas><div class="wm-head"><b class="wm-time"></b><span class="wm-date"></span><span class="wm-where"></span></div><div class="wm-legend"></div><div class="wm-foot"></div>`;
  document.body.appendChild(root);
  const cv = root.querySelector('canvas'), g = cv.getContext('2d');
  let ground = null, water = null, tinted = null, tintKey = '', raf = 0, drag = null, opened = 0, hover = null;
  const V = { cx: 0, cz: 0, s: 2.2 };                       // centre (world) and screen px per metre
  const dpr = () => Math.min(2, window.devicePixelRatio || 1);
  function size() { const r = dpr(); if (root.querySelector('.wm-legend').offsetWidth) colW = innerWidth > 760 ? root.querySelector('.wm-legend').offsetWidth : 0; cv.width = innerWidth * r; cv.height = innerHeight * r; cv.style.width = `${innerWidth}px`; cv.style.height = `${innerHeight}px`; }
  // the centre of the open ground: left of the column on a wide screen
  let colW = 0;
  const midX = () => (innerWidth - colW) / 2;
  const toScreen = (x, z) => [midX() + (x - V.cx) * V.s, innerHeight / 2 + (z - V.cz) * V.s];
  const toWorld = (sx, sy) => [V.cx + (sx - midX()) / V.s, V.cz + (sy - innerHeight / 2) / V.s];

  // the ground, once: the minimap's sheet, dimmed so the river and the lights carry the picture; and a mask of its water
  function paintGround() {
    const base = paint(B, P), c = base.c, x = c.getContext('2d');
    if (!mapExtras.length) { x.fillStyle = '#132328'; x.fillRect(base.px(470), 0, c.width - base.px(470), c.height); }   // (Lujiazui paints its own: world/lujiazui.js)
    const W = c.width, H = c.height, img = x.getImageData(0, 0, W, H), d = img.data;
    const m = new ImageData(W, H), md = m.data;
    for (let i = 0; i < d.length; i += 4) {
      if (Math.abs(d[i] - 13) < 4 && Math.abs(d[i + 1] - 42) < 4 && Math.abs(d[i + 2] - 51) < 4) md[i + 3] = 255;   // minimap.js water '#0d2a33'
    }
    const wc = document.createElement('canvas'); wc.width = W; wc.height = H; wc.getContext('2d').putImageData(m, 0, 0);
    x.globalCompositeOperation = 'source-atop'; x.fillStyle = 'rgba(5,8,12,0.42)'; x.fillRect(0, 0, W, H); x.globalCompositeOperation = 'source-over';
    return { base, water: wc };
  }
  // the water at this hour: the sky's colours laid across the river, east to west, with a fine ripple; redrawn every ten minutes
  function tint(minute) {
    const key = String(Math.floor(minute / 10));
    if (tinted && key === tintKey) return tinted;
    tintKey = key;
    const W = water.width, H = water.height, c = tinted || document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d'), sk = sky(minute), x0 = (RIVER.x0 - B.X0) * P, x1 = (RIVER.x1 - B.X0) * P;
    x.clearRect(0, 0, W, H); x.drawImage(water, 0, 0); x.globalCompositeOperation = 'source-in';
    const gr = x.createLinearGradient(x0, 0, x1, 0); gr.addColorStop(0, sk.surface); gr.addColorStop(0.55, sk.horizon); gr.addColorStop(1, sk.zenith);
    x.fillStyle = gr; x.fillRect(0, 0, W, H);
    x.globalCompositeOperation = 'source-atop'; x.fillStyle = 'rgba(4,8,12,0.38)'; x.fillRect(0, 0, W, H);
    x.strokeStyle = sk.light ? 'rgba(255,255,255,0.08)' : 'rgba(255,236,200,0.06)'; x.lineWidth = 1;
    for (let y = 2; y < H; y += 6) { x.beginPath(); x.moveTo(0, y); x.lineTo(W, y + 0.5); x.stroke(); }
    x.globalCompositeOperation = 'source-over';
    return (tinted = c);
  }
  const text = (t, a, b, { size = 12, weight = 500, font = SERIF, col = `${INK}0.8)`, align = 'left', base = 'middle', halo = true } = {}) => {
    g.font = `${weight} ${size}px ${font}`; g.textAlign = align; g.textBaseline = base;
    if (halo) { g.lineWidth = 4; g.lineJoin = 'round'; g.strokeStyle = 'rgba(5,9,13,0.82)'; g.strokeText(t, a, b); }
    g.fillStyle = col; g.fillText(t, a, b);
  };
  // rings: the walking minutes that fit the view, two or three of them
  const ringSet = () => { const out = []; for (const m of [1, 2, 3, 5, 10, 15, 20, 30]) { const r = m * 60 * WALK_SPEED * V.s; if (r > 60 && r < Math.max(innerWidth, innerHeight) * 0.9) out.push([m, r]); } return out.slice(0, 3); };

  function draw() {
    const s = getState(), r = dpr(), now = performance.now(), t = (now - opened) / 1000;
    g.setTransform(r, 0, 0, r, 0, 0); g.fillStyle = '#070b0f'; g.fillRect(0, 0, innerWidth, innerHeight);
    if (!ground) { const p = paintGround(); ground = p.base; water = p.water; }
    const [ox, oy] = toScreen(B.X0, B.Z0), k = V.s / P;
    g.imageSmoothingEnabled = true;
    g.drawImage(ground.c, ox, oy, ground.c.width * k, ground.c.height * k);
    g.drawImage(tint(s.minute || 0), ox, oy, water.width * k, water.height * k);
    // the river's name and its tide, written on the water
    {
      const [rl] = toScreen(RIVER.x0, 0), [rr] = toScreen(RIVER.x1, 0), a = Math.max(rl + 90, Math.min(rr - 90, innerWidth - colW - 110)), mid = Math.max(140, Math.min(innerHeight - 140, toScreen(0, -150)[1]));
      if (rr - rl > 180 && a > rl && a < rr) {
        const w = wusong((s.stamp || 0) / 60), lit = sky(s.minute || 0).light;
        const ink = lit ? 'rgba(20,35,43,' : 'rgba(255,240,215,';
        text(T('黄　浦　江', 'H U A N G P U'), a, mid, { size: Math.round(17 * Math.min(1.3, Math.max(0.85, V.s / 2))), col: `${ink}0.5)`, align: 'center', halo: false });
        text(`${s.clock ? s.clock.split('·').pop().trim() : ''} · ${T(`吴淞潮位 ${w.m.toFixed(2)} m · ${w.rising ? '涨' : '落'}`, `Wusong ${w.m.toFixed(2)} m · ${w.rising ? 'rising' : 'falling'}`)}`, a, mid + 24, { size: 11, col: `${ink}0.45)`, align: 'center', halo: false });
      }
    }
    // Line 2 under the streets and the river, the two stations on it
    g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
    const line = (w, col, dash) => { g.strokeStyle = col; g.lineWidth = w; g.setLineDash(dash); g.beginPath(); LINE_PATH.forEach(([x, z], i) => { const [a, b] = toScreen(x, z); if (i) g.lineTo(a, b); else g.moveTo(a, b); }); g.stroke(); };
    line(2, 'rgba(140,198,63,0.55)', [8, 7]);
    g.setLineDash([]);
    for (const st of STOPS) {
      const [a, b] = toScreen(st.x, st.z);
      g.fillStyle = '#070b0f'; g.beginPath(); g.arc(a, b, 7, 0, Math.PI * 2); g.fill();
      g.strokeStyle = LINE2; g.lineWidth = 2; g.beginPath(); g.arc(a, b, 7, 0, Math.PI * 2); g.stroke();
      text('2', a, b + 0.5, { size: 9, weight: 700, font: 'Inter, sans-serif', col: '#d9f0b8', align: 'center', halo: false });
      text(T(`${st.name.zh}站`, st.name.en), a + 13, b - 9, { size: 11, col: 'rgba(200,232,160,0.75)' });
    }
    g.restore();
    // street and district names, engraved small
    for (const l of LABELS) {
      const [a, b] = toScreen(l.x, l.z); if (a < -200 || a > innerWidth + 200 || b < -200 || b > innerHeight + 200) continue;
      g.save(); g.translate(a, b); if (l.rot && V.s < 4) g.rotate(l.rot);
      text(T(l.zh, l.en), 0, 0, { size: Math.round(l.size * Math.min(1.3, Math.max(0.85, V.s / 2.2))), col: `${INK}0.38)`, align: 'center', halo: false });
      g.restore();
    }
    const [mx, my] = toScreen(s.x, s.z);
    // how far, in minutes on foot: rings that open out from you when the map opens
    const grow = ease(t / 0.9);
    ringSet().forEach(([m, rad], i) => {
      const R = rad * grow, a = 0.42 - i * 0.1;
      g.strokeStyle = `${GOLD}${a})`; g.lineWidth = 1; g.setLineDash([1.5, 5]); g.beginPath(); g.arc(mx, my, R, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
      if (grow > 0.98) text(T(`步行 ${m} 分`, `${m} min walk`), mx, my - R - 9, { size: 10.5, col: `${GOLD}${a + 0.25})`, align: 'center' });
    });
    // the way you came today: a jade thread, fainter the earlier it was, drawn out behind you as the map opens
    const tr = s.trail || [];
    if (tr.length > 1) {
      const nowM = s.minute || 0, show = Math.floor(tr.length * ease(t / 1.3));
      g.lineWidth = 2; g.lineCap = 'round'; g.setLineDash([1, 5]);
      for (let i = Math.max(1, tr.length - show); i < tr.length; i++) {
        const age = Math.max(0, nowM - tr[i].m), a = Math.max(0.08, 0.7 * Math.exp(-age / 240));
        const [x0, y0] = toScreen(tr[i - 1].x, tr[i - 1].z), [x1, y1] = toScreen(tr[i].x, tr[i].z);
        g.strokeStyle = `${JADE}${a})`; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
      }
      g.setLineDash([]);
      const first = tr[0], [fa, fb] = toScreen(first.x, first.z);
      if (t > 1.2 && Math.hypot(fa - mx, fb - my) > 80) { const hh = Math.floor(first.m / 60), mm = first.m % 60; g.fillStyle = `${JADE}0.5)`; g.beginPath(); g.arc(fa, fb, 2.5, 0, Math.PI * 2); g.fill(); text(T(`今天 ${hh}:${String(mm).padStart(2, '0')} 从这里出发`, `set out from here at ${hh}:${String(mm).padStart(2, '0')}`), fa + 8, fb, { size: 10.5, col: `${JADE}0.55)` }); }
    }
    // places: points of light, named; the metro's exits in its red, where you sleep in jade, a place with a plan wearing the seal
    const labelsOn = t > 0.35, la = ease((t - 0.35) / 0.6);
    // the objective's and the waypoint's own labels win over a place's name where they'd overlap
    const keep = [s.objective, s.waypoint].filter(Boolean).map((o) => { const [a, b] = toScreen(o.x, o.z); return [a - 10, b - 54, a + 190, b - 30]; });
    const clash = (x, y) => keep.some(([x0, y0, x1, y1]) => x + 120 > x0 && x < x1 && y + 8 > y0 && y - 8 < y1);
    for (const p of s.blips || []) {
      const [a, b] = toScreen(p.x, p.z); if (a < -40 || a > innerWidth + 40 || b < -40 || b > innerHeight + 40) continue;
      const near = hover && hover === p, plan = p.plan;
      if (plan) {
        g.save(); g.translate(a, b); g.rotate(-0.05); g.fillStyle = SEAL; g.fillRect(-7, -7, 14, 14); g.restore();
        text(p.glyph, a, b + 0.5, { size: 9, weight: 700, col: '#f6e9d2', align: 'center', halo: false });
      } else {
        const col = p.kind === 'metro' ? '#d8473c' : p.kind === 'home' ? '#a9dcc8' : '#ecd49a';
        if (near) { g.fillStyle = `${GOLD}0.25)`; g.beginPath(); g.arc(a, b, 10, 0, Math.PI * 2); g.fill(); }
        g.fillStyle = col; g.beginPath(); g.arc(a, b, p.name ? 3.2 : 2.4, 0, Math.PI * 2); g.fill();
      }
      if (labelsOn && p.name && (V.s > 1.6 || near || plan) && (near || plan || !clash(a + 8, b))) {
        const nm = X(p.name).replace(/（.*?）|\(.*?\)/g, '');
        text(nm, a + (plan ? 13 : 8), b - (plan ? 6 : 0), { size: plan || near ? 13 : 11.5, weight: plan ? 600 : 500, col: plan || near ? `${INK}${0.95 * la})` : p.kind === 'home' ? `${JADE}${0.85 * la})` : `${INK}${0.7 * la})` });
        if (plan) text(plan, a + 13, b + 10, { size: 11, col: `rgba(255,190,170,${0.85 * la})` });
        else if (near) text(minsText(walkMins(Math.hypot(p.x - s.x, p.z - s.z))), a + 8, b + 15, { size: 10.5, col: `${GOLD}0.8)` });
      }
    }
    const pulse = 0.5 + 0.5 * Math.sin(now / 420);
    const mark = (o, rgb, label) => {
      const [a, b] = toScreen(o.x, o.z);
      g.strokeStyle = `rgba(${rgb},${0.35 + 0.4 * pulse})`; g.lineWidth = 1; g.beginPath(); g.arc(a, b, 10 + 3 * pulse, 0, Math.PI * 2); g.stroke();
      g.fillStyle = `rgb(${rgb})`; g.beginPath(); g.arc(a, b, 3.6, 0, Math.PI * 2); g.fill();
      g.strokeStyle = `rgba(${rgb},0.5)`; g.beginPath(); g.moveTo(a, b - 14); g.lineTo(a, b - 42); g.stroke();
      text(label, a + 8, b - 42, { size: 13, weight: 600, col: `rgb(${rgb})` });
    };
    const dist = (o) => minsText(walkMins(Math.hypot(o.x - s.x, o.z - s.z)));
    if (s.objective) mark(s.objective, '255,244,222', `${X(s.objective.label) || T('目标', 'Objective')} · ${dist(s.objective)}`);
    if (s.waypoint) mark(s.waypoint, '169,220,200', `${s.waypoint.label ? X(s.waypoint.label).replace(/（.*?）|\(.*?\)/g, '') : T('路标', 'Waypoint')} · ${dist(s.waypoint)}`);
    // you: the point of now, a soft cone of light where you're looking (north up: view direction is (-sin yaw, -cos yaw))
    {
      const ang = Math.atan2(-Math.cos(s.yaw), -Math.sin(s.yaw));
      const gr = g.createRadialGradient(mx, my, 0, mx, my, 46); gr.addColorStop(0, 'rgba(255,214,140,0.5)'); gr.addColorStop(1, 'rgba(255,214,140,0)');
      g.fillStyle = gr; g.beginPath(); g.moveTo(mx, my); g.arc(mx, my, 46, ang - 0.42, ang + 0.42); g.closePath(); g.fill();
      g.fillStyle = '#fff4de'; g.beginPath(); g.arc(mx, my, 4.5, 0, Math.PI * 2); g.fill();
      g.strokeStyle = `rgba(255,214,140,${0.4 + 0.3 * pulse})`; g.lineWidth = 1; g.beginPath(); g.arc(mx, my, 8 + 2 * pulse, 0, Math.PI * 2); g.stroke();
    }
    // north, and the scale in metres and minutes
    {
      const nx = innerWidth - colW - 44, ny = innerHeight - 92;
      g.strokeStyle = `${GOLD}0.7)`; g.lineWidth = 1; g.beginPath(); g.moveTo(nx, ny - 18); g.lineTo(nx, ny + 18); g.stroke();
      g.fillStyle = `${GOLD}0.9)`; g.beginPath(); g.moveTo(nx, ny - 22); g.lineTo(nx - 4, ny - 12); g.lineTo(nx + 4, ny - 12); g.closePath(); g.fill();
      text(T('北', 'N'), nx, ny - 34, { size: 12, weight: 600, col: `${GOLD}0.9)`, align: 'center', halo: false });
      const m = V.s > 4 ? 25 : V.s > 1.5 ? 100 : 250, w = m * V.s, sx = 40, sy = innerHeight - 52;
      g.fillStyle = `${INK}0.55)`; g.fillRect(sx, sy, w, 1); g.fillRect(sx, sy - 4, 1, 5); g.fillRect(sx + w - 1, sy - 4, 1, 5);
      text(T(`${m} 米 · 步行约 ${Math.max(1, Math.round(m / WALK_SPEED / 60 * 2) / 2)} 分`, `${m} m · about ${Math.max(1, Math.round(m / WALK_SPEED / 60 * 2) / 2)} min on foot`), sx, sy - 12, { size: 10.5, col: `${INK}0.55)`, halo: false });
    }
    raf = requestAnimationFrame(draw);
  }

  function legend() {
    const s = getState(), here = (o) => walkMins(Math.hypot(o.x - s.x, o.z - s.z));
    const [time, ...date] = (s.clock || '').split('·').map((v) => v.trim()).reverse();
    root.querySelector('.wm-time').textContent = time || '';
    root.querySelector('.wm-date').textContent = date.reverse().join(' · ');
    root.querySelector('.wm-where').textContent = s.where || '';
    const plans = (s.plans || []).map((p) => `<div class="wm-plan${p.pending ? ' pend' : ''}"><b>${p.time}</b><span>${X(p.title)}</span><small>${X(p.place)}${p.pending ? T(' · 待回复', ' · not answered yet') : ''}</small></div>`).join('');
    const named = (s.blips || []).map((p, i) => ({ p, i })).filter(({ p }) => p.name).sort((a, b) => here(a.p) - here(b.p));
    root.querySelector('.wm-legend').innerHTML =
      `<div class="wm-h">${T('今天还有', 'Still today')}</div>${plans || `<div class="wm-none">${T('今天没有别的安排了', 'Nothing else arranged today')}</div>`}`
      + `<div class="wm-h">${T('地点 · 步行', 'Places · on foot')}</div><div class="wm-places">`
      + named.map(({ p, i }) => `<button data-i="${i}" class="${p.kind || ''}${p.plan ? ' plan' : ''}"><i></i><span>${X(p.name)}</span><em>${minsText(here(p))}</em></button>`).join('') + '</div>'
      + (s.waypoint ? `<button data-clear="1" class="clr">${T('清除路标', 'Clear the waypoint')}</button>` : '');
    root.querySelector('.wm-foot').textContent = T('滚轮 / + - 缩放　拖动 / 方向键 平移　C 回到自己　点地点设路标　M 或 Esc 关闭', 'Wheel / + - zoom　drag / arrows pan　C centre on you　click a place for a waypoint　M or Esc close');
  }
  root.querySelector('.wm-legend').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.clear) { onWaypoint(null); legend(); return; }
    const p = (getState().blips || [])[+b.dataset.i]; if (p) { onWaypoint({ x: p.x, z: p.z, label: p.name }); V.cx = p.x; V.cz = p.z; legend(); }
  });
  root.querySelector('.wm-legend').addEventListener('mouseover', (e) => { const b = e.target.closest('button[data-i]'); hover = b ? (getState().blips || [])[+b.dataset.i] || null : null; });
  root.querySelector('.wm-legend').addEventListener('mouseleave', () => { hover = null; });
  cv.addEventListener('wheel', (e) => { e.preventDefault(); const [wx, wz] = toWorld(e.clientX, e.clientY); V.s = Math.max(0.6, Math.min(9, V.s * (e.deltaY < 0 ? 1.18 : 1 / 1.18))); const [nx, nz] = toWorld(e.clientX, e.clientY); V.cx += wx - nx; V.cz += wz - nz; }, { passive: false });
  cv.addEventListener('mousedown', (e) => { drag = { x: e.clientX, y: e.clientY, cx: V.cx, cz: V.cz, moved: false }; });
  cv.addEventListener('mousemove', (e) => {
    if (drag) return;
    const s = getState(); hover = (s.blips || []).find((p) => { const [a, b] = toScreen(p.x, p.z); return Math.hypot(a - e.clientX, b - e.clientY) < 12; }) || null;
    cv.style.cursor = hover ? 'pointer' : 'grab';
  });
  window.addEventListener('mousemove', (e) => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.hypot(dx, dy) > 4) drag.moved = true; V.cx = drag.cx - dx / V.s; V.cz = drag.cz - dy / V.s; });
  window.addEventListener('mouseup', (e) => {
    if (!drag) return; const d = drag; drag = null; if (d.moved || root.classList.contains('hidden')) return;
    const s = getState(), [wx, wz] = toWorld(e.clientX, e.clientY);
    if (s.waypoint && Math.hypot(...toScreen(s.waypoint.x, s.waypoint.z).map((v, i) => v - [e.clientX, e.clientY][i])) < 14) { onWaypoint(null); legend(); return; }
    const hit = (s.blips || []).find((p) => { const [a, b] = toScreen(p.x, p.z); return Math.hypot(a - e.clientX, b - e.clientY) < 13; });
    onWaypoint(hit ? { x: hit.x, z: hit.z, label: hit.name } : { x: wx, z: wz }); legend();
  });
  window.addEventListener('resize', () => { if (!root.classList.contains('hidden')) size(); });
  const api = {
    get isOpen() { return !root.classList.contains('hidden'); },
    open() { const s = getState(); V.cx = s.x; V.cz = s.z; V.s = 2.2; size(); legend(); root.classList.remove('hidden'); colW = innerWidth > 760 ? root.querySelector('.wm-legend').offsetWidth : 0; opened = performance.now(); hover = null; root.classList.remove('hidden'); cancelAnimationFrame(raf); raf = requestAnimationFrame(draw); },
    close() { if (!api.isOpen) return; root.classList.add('hidden'); cancelAnimationFrame(raf); onClose && onClose(); },
    key(code) {
      const step = 60 / V.s;
      if (code === 'ArrowLeft' || code === 'KeyA') V.cx -= step; else if (code === 'ArrowRight' || code === 'KeyD') V.cx += step;
      else if (code === 'ArrowUp' || code === 'KeyW') V.cz -= step; else if (code === 'ArrowDown' || code === 'KeyS') V.cz += step;
      else if (code === 'Equal' || code === 'NumpadAdd') V.s = Math.min(9, V.s * 1.25); else if (code === 'Minus' || code === 'NumpadSubtract') V.s = Math.max(0.6, V.s / 1.25);
      else if (code === 'KeyC') { const s = getState(); V.cx = s.x; V.cz = s.z; }
      else return false;
      return true;
    },
    view: V,
  };
  return api;
}
