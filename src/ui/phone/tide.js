// The phone's visual language, 潮线 (the tide line): the lock and home screens are the river at this hour.
// The water's surface is now. Above it is the sky, which is what's still to come today: the hours left run along the
// horizon, where the sun (or the moon) stands at the present minute and today's plans wait as marks ahead of it.
// Below the surface is what has already happened: messages float up to it when they arrive and sink, dimmer and
// softer, as they get older. The sky takes the colour of the game's real hour (engine/timeOfDay.js keeps the times).
import { todState } from '../../engine/timeOfDay.js';

const HEX = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => { const A = HEX(a), B = HEX(b); return `#${A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('')}`; };
const M = (h, m = 0) => h * 60 + m;
// the sky over the Huangpu through a November day: [minute, zenith, horizon, the water's surface]
const SKY = [
  [M(0), '#0b1522', '#3a2e33', '#13232b'],
  [M(5, 15), '#0d1828', '#352c3c', '#122129'],
  [M(6), '#2a3a5a', '#b98a86', '#2a3b47'],
  [M(6, 40), '#6c87a8', '#f2c096', '#4c6470'],
  [M(8, 30), '#9cb5c8', '#e6e2d4', '#5e7a80'],
  [M(12), '#a6bdcb', '#e9e6dc', '#62808a'],
  [M(15), '#b2c0c3', '#ead3a6', '#5d7a7c'],
  [M(16, 30), '#8b9bab', '#f2b47a', '#56686c'],
  [M(17), '#4e6182', '#ee9050', '#3d4b5a'],
  [M(17, 40), '#1f3156', '#7a6488', '#1f3044'],
  [M(18, 40), '#101b2f', '#4a3a48', '#16273a'],
  [M(22), '#0c1626', '#3e3139', '#132330'],
  [M(24), '#0b1522', '#3a2e33', '#13232b'],
];
export function sky(minute) {
  const t = ((minute % 1440) + 1440) % 1440;
  let i = 0; while (i < SKY.length - 2 && SKY[i + 1][0] <= t) i++;
  const [a, z0, h0, w0] = SKY[i], [b, z1, h1, w1] = SKY[i + 1], k = (t - a) / Math.max(1, b - a);
  const s = todState(t), light = s.daylight > 0.45;
  return {
    zenith: mix(z0, z1, k), horizon: mix(h0, h1, k), surface: mix(w0, w1, k),
    ink: light ? '#14232b' : '#f1e8d4', inkSoft: light ? 'rgba(20,35,43,0.62)' : 'rgba(241,232,212,0.66)',
    light, sun: s.daylight > 0.05 || (t > M(5, 40) && t < M(18)), daylight: s.daylight,
  };
}
// CSS custom properties for a sky (set on a view's style attribute)
export const skyVars = (minute) => { const s = sky(minute); return `--zen:${s.zenith};--hor:${s.horizon};--surf:${s.surface};--sink:${s.ink};--sinks:${s.inkSoft}`; };

// the waking day along the horizon: 6 am at the left edge, 2 am at the right
export const DAY0 = M(6), DAYSPAN = M(20);
export const dayX = (minute) => { let t = ((minute % 1440) + 1440) % 1440; if (t < DAY0 - 60) t += 1440; return Math.max(0, Math.min(1, (t - DAY0) / DAYSPAN)); };

// how long until: "3 小时 30 分后" / "in 3 h 30 min"
export function until(mins, zh) {
  mins = Math.max(0, Math.round(mins));
  const h = Math.floor(mins / 60), m = mins % 60;
  if (zh) return mins < 1 ? '现在' : h ? `${h} 小时${m ? ` ${m} 分` : ''}后` : `${m} 分钟后`;
  return mins < 1 ? 'now' : h ? `in ${h} h${m ? ` ${m} min` : ''}` : `in ${m} min`;
}

// how deep a message has sunk: 0 at the surface (just now) .. 3 (days ago)
export const depth = (ageMin) => (ageMin < 45 ? 0 : ageMin < 6 * 60 ? 1 : ageMin < 26 * 60 ? 2 : 3);

// a voice note's waveform: the same bars for the same note every time (seeded by its id and length)
export function waveBars(id, secs, n = 22) {
  let h = 2166136261; for (const c of String(id)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const out = [];
  for (let i = 0; i < n; i++) {
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
    const env = Math.sin(Math.PI * (i + 0.5) / n) ** 0.6;            // speech swells and falls away
    out.push(Math.round(3 + (h % 1000) / 1000 * 13 * env + 2 * env));
  }
  return out.slice(0, Math.max(8, Math.min(n, 8 + Math.round(secs * 0.9))));
}

// the money's tide: each payment a bar below the line, each sum received a bar above (log scale, newest right)
export function tideChart(ledger, { w = 270, h = 64, n = 18 } = {}) {
  const list = ledger.slice(-n);
  if (!list.length) return `<svg class="tidechart" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><line x1="0" x2="${w}" y1="${h / 2}" y2="${h / 2}" class="mid"/></svg>`;
  const max = Math.max(...list.map((e) => Math.log10(1 + Math.abs(e.amount))));
  const step = w / n, bw = Math.max(3, step * 0.42), x0 = w - list.length * step;
  const bars = list.map((e, i) => {
    const v = (Math.log10(1 + Math.abs(e.amount)) / max) * (h / 2 - 4), x = x0 + i * step + (step - bw) / 2;
    return e.amount < 0 ? `<rect class="out" x="${x.toFixed(1)}" y="${h / 2 + 1}" width="${bw.toFixed(1)}" height="${v.toFixed(1)}" rx="1"/>`
      : `<rect class="in" x="${x.toFixed(1)}" y="${(h / 2 - 1 - v).toFixed(1)}" width="${bw.toFixed(1)}" height="${v.toFixed(1)}" rx="1"/>`;
  }).join('');
  return `<svg class="tidechart" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><line x1="0" x2="${w}" y1="${h / 2}" y2="${h / 2}" class="mid"/>${bars}</svg>`;
}

// a pseudo-real Wusong tide reading: semidiurnal (12.42 h), metres. hours: any running clock in hours
export function wusong(hours) {
  const ph = 2 * Math.PI * (hours - 3.1) / 12.42;
  return { m: 2.2 + 1.4 * Math.cos(ph), rising: Math.sin(ph) < 0 };
}
