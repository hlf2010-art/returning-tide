// The protagonist's phone (DOM overlay). A view on engine/life.js: it reads the life state and
// dispatches actions; the world reacts to the life state elsewhere.
//   P raises / lowers it. While it's up the mouse works the screen and WASD still walks you
//   (slowly: eyes on the phone); Esc / Backspace goes back; Enter takes the obvious action.
// Screens: lock -> home -> 微信 (chats, a chat), 钱包 (balances, ledger), 日历, 电话 (recent calls),
// the Manner mini-program (order + pay), the pay sheet, calls (incoming / in progress).
import './phone.css';
import { stamp, clockText, markRead, unreadTotal, pay, balance, METHODS, preview, post } from '../../engine/life.js';
import { isYear, dateOf } from '../../engine/year.js';
import { incidentText } from '../../engine/roadIncident.js';
import { shortDate, elapsed } from '../../world/career.js';
import { storyContext } from '../../world/story.js';
import { reply, respondToInvite } from '../../world/agenda.js';
import { PEOPLE, GROUP, ME } from '../../world/cast.js';
import { createPhoneMedia, isVideo, videoCaption, videoLength, voiceSecs, fmtTime } from './media.js';
import { getLang, onLang } from '../i18n.js';
import { enText } from '../../world/agendaEn.js';
import { createShopApp } from './shopApp.js';
import { createDidiApp } from './didiApp.js';
import { systemPrompt, withReminder, replyOk, cannedReply } from '../../world/personas.js';
import { appGlyph, payLogo, BRAND_COLOR, mark } from '../brands.js';
import { maker, level, nextLevelAt, LEVELS, BLUEPRINTS, PHOTO_TARGETS, ACHIEVEMENTS, sharePhoto } from '../../engine/maker.js';
import { warmth } from '../../world/agenda.js';
import { spoken, isZh } from '../../engine/llm.js';
import { summary as workSummary, unwritten as workUnwritten } from '../../engine/studio.js';
import { ROMANCE } from '../../engine/hearts.js';
import { askToMeet, romanceStanding } from '../../world/romance.js';
import { sky, skyVars, dayX, until, depth, waveBars, tideChart } from './tide.js';

// one language at a time: Z(zh, en) picks; X(text) translates what people wrote; nm(id) names them
const Z = (zh, en) => (getLang() === 'zh' ? zh : en);
const X = (text) => (getLang() === 'en' ? enText(text) : text);
const nm = (id) => { const p = PEOPLE[id]; if (id === 'me') return Z(ME.name, ME.en); return p ? Z(p.name, p.en === 'Dad (Ji Jianguo)' ? 'Dad' : p.en) : id; };
// English: given names (Mingxuan, Yu'an), as friends would; Momo stays Momo
const shortEn = (id, p) => (id === 'dad' ? 'Dad' : id === 'manner' ? 'Linger' : /^[A-Za-z]/.test(p.short) ? p.short : (p.en || '').split(' ').slice(1).join(' ') || p.en);
const short = (id) => { const p = PEOPLE[id]; return p ? Z(p.short, shortEn(id, p)) : id; };
const GROUP_NAME = () => Z(GROUP.title, 'The Jinling Five +1');
const METHOD = (k) => ({ wechat: Z('信语支付', 'Xinyu Pay'), alipay: Z('易付', 'YiPay'), bank: Z('银行转账', 'Bank transfer'), card: Z('信用卡', 'Credit card') }[k]);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
function threadTitle(t) {
  if (t.kind === 'group') return GROUP_NAME();
  if (t.id === 'manner') return Z('Linger Coffee 汉口路店', 'Linger Coffee, Hankou Rd');
  if (PEOPLE[t.id]) return nm(t.id);
  return t.title;
}
function previewOf(m) {
  const secs = voiceSecs(m);
  if (m.kind === 'voice') return Z(`[语音] ${secs}″`, `[Voice] ${secs}″`);
  if (isVideo(m)) return Z(`[视频] ${videoCaption(m.text)}`, `[Video] ${videoCaption(X(m.text))}`).trim();
  if (m.kind === 'card') return Z('[名片]', '[Contact card]');
  if (m.kind === 'invite') return Z(`[邀请] ${m.meta && m.meta.title}`, `[Invitation] ${X(m.meta && m.meta.title)}`);
  return X(m.text);
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const person = (id) => PEOPLE[id] || { name: id === 'me' ? ME.name : id, short: id, color: '#777' };
const LOGO_AV = { jd: 'jd', taobao: 'taobao', didi: 'didi', manner: 'manner' };
// people with a photograph (their character sheets: public/people/<id>/): the rest get a coloured initial
// approved character-sheet faces (Character Bible F01 Zhiwei, F03 Gu Nian, F04 Lin Yu'an)
const PHOTO_AV = { me: './people/jibai/face-neutral.jpg', gunian: './people/gunian/face-smile.jpg', zhiwei: './people/zhiwei/face-neutral.jpg', yuan: './people/yuan/face-neutral.jpg' };
// faces are round (a 2026 messaging app's): a photograph, a service's mark, or an initial on the person's colour
const avatar = (id, size = '') => { const p = person(id); if (LOGO_AV[id]) return `<div class="av logo ${size}" style="background:${BRAND_COLOR[LOGO_AV[id]]}">${appGlyph(LOGO_AV[id], 20)}</div>`; if (PHOTO_AV[id]) return `<div class="av photo ${size}" style="background-image:url('${PHOTO_AV[id]}')"></div>`; return `<div class="av ${size}" style="background:${id === 'me' ? '#2d6cdf' : p.color}">${esc(initial(id))}</div>`; };
// a group's face: its members' faces as four tiles in one circle (the most recent speakers first)
function groupAv(t, size = '') {
  const seen = []; for (let i = t.messages.length - 1; i >= 0 && seen.length < 4; i--) { const f = t.messages[i].from; if (f !== 'me' && !seen.includes(f)) seen.push(f); }
  for (const m of t.members) if (seen.length < 4 && m !== 'me' && !seen.includes(m)) seen.push(m);
  const tile = (id) => PHOTO_AV[id] ? `<i style="background-image:url('${PHOTO_AV[id]}')"></i>` : `<i style="background:${person(id).color}">${esc(initial(id))}</i>`;
  return `<div class="av grp ${size}">${seen.map(tile).join('')}</div>`;
}
// what a thread looks like in a list: its face, its title
const threadAv = (l, t, size = '') => (t.kind === 'group' ? groupAv(t, size) : avatar(t.members.find((m) => m !== 'me') || t.id, size));
// a notification: the river's own row (the lock screen, the banner while the phone is down). The sender's face
// with the app's mark, the name in the serif, the words, how long ago; unread faces wear the gold ring
const NOTE_APPS = { jd: 'jd', taobao: 'taobao', didi: 'didi', manner: 'manner' };
function noteCard(l, n, { act = 'openThread', hint = '', cls = '', more = 0 } = {}) {
  const mins = Math.max(0, Math.floor((stamp(l) - (n.at ?? stamp(l)))));
  const when = mins < 1 ? Z('刚刚', 'now') : mins < 60 ? Z(`${mins} 分钟前`, `${mins} min`) : clockText((n.at || 0) % 1440);
  const app = NOTE_APPS[n.from];
  const face = app ? `<div class="ic app" style="background:${BRAND_COLOR[app]}">${appGlyph(app, 18)}</div>`
    : `<div class="ic">${PHOTO_AV[n.from] ? `<div class="pic" style="background-image:url('${PHOTO_AV[n.from]}')"></div>` : `<div class="pic init" style="background:${person(n.from).color}">${esc(initial(n.from))}</div>`}<span class="badge" style="background:${BRAND_COLOR.wechat}">${appGlyph('wechat', 10)}</span></div>`;
  const group = n.thread === GROUP.id, title = app ? nm(n.from) : group ? GROUP_NAME() : nm(n.from), body = group ? `${short(n.from)}：${X(n.text)}` : X(n.text);
  return `<div class="tnote ${cls} d${depth(mins)}" data-act="${act}" data-id="${esc(n.thread)}">${face}<div class="tx"><div class="hd"><b>${esc(title)}</b><span class="tm">${esc(hint || when)}</span></div><div class="bd">${esc(body)}</div>${more > 0 ? `<div class="more">${Z(`还有 ${more} 条`, `${more} more`)}</div>` : ''}</div></div>`;
}
const initial = (id) => { const p = person(id); if (getLang() === 'en') return id === 'me' ? 'J' : (PEOPLE[id] ? shortEn(id, PEOPLE[id]) : '?')[0]; return (id === 'me' ? '白' : p.short || p.name).slice(0, 1); };
const ago = (L, at) => { const d = stamp(L) - at; if (d < 1) return Z('刚刚', 'now'); if (d < 60) return Z(`${d}分钟前`, `${d} min ago`); return clockText(at); };
const yuan = (n) => `¥${Math.abs(n).toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`;

export const MANNER_MENU = [
  { id: 'americano', name: '美式', en: 'Americano', price: 10, desc: '冰/热', descEn: 'Iced or hot' },
  { id: 'latte', name: '拿铁', en: 'Latte', price: 15, desc: '经典', descEn: 'The classic' },
  { id: 'oat', name: '燕麦拿铁', en: 'Oat latte', price: 18, desc: '燕麦奶', descEn: 'With oat milk' },
  { id: 'flatwhite', name: '澳白', en: 'Flat white', price: 18, desc: '双份浓缩', descEn: 'Double shot' },
  { id: 'osmanthus', name: '桂花拿铁', en: 'Osmanthus latte', price: 20, desc: '秋季限定', descEn: 'Autumn special' },
];

export function createPhone({ getLife, calls, audio = null, onChange = null, onEvent = null, ride = null, voice = null, llm = null }) {
  const root = document.createElement('div'); root.id = 'phone';
  root.innerHTML = '<div class="body"><div class="screen"><div class="island"></div><div class="status"></div><div class="host"></div><div class="homebar"></div></div></div>';
  document.body.appendChild(root);
  const banner = document.createElement('div'); banner.id = 'phone-banner'; document.body.appendChild(banner);
  const host = root.querySelector('.host'), statusEl = root.querySelector('.status'), island = root.querySelector('.island'), homebar = root.querySelector('.homebar');
  const S = { open: false, unlocked: false, stack: [{ s: 'lock' }], call: null, sheet: null, playing: null, liveText: '' };
  // a message or a call: the phone buzzes (the sound, the banner shaking, a real buzz on a phone that can)
  function buzz() {
    if (audio && audio.cue) audio.cue('buzz');
    banner.classList.remove('buzz'); void banner.offsetWidth; banner.classList.add('buzz');
    try { if (navigator.vibrate) navigator.vibrate([260, 160, 260]); } catch { /* not allowed here */ }
  }
  let bannerTimer = 0, lastNote = 0, statusKey = '', islandHtml = null;
  // voice notes, videos and the other side of a call (./media.js): recorded voices, never synthetic speech
  const media = createPhoneMedia({ audio, voice, enText, onChange: () => refreshMedia() });
  // what's playing, shown in place (a full redraw would replay the screen's slide-in)
  function refreshMedia() {
    if (!S.open) return;
    for (const el of host.querySelectorAll('[data-act="playVoice"], [data-act="playVideo"]')) {
      const on = media.isPlaying(el.dataset.id), m = findMsg(L(), el.dataset.id);
      el.classList.toggle('playing', on);
      const pi = el.querySelector('.pi'); if (pi) pi.innerHTML = on ? '<i></i><i></i>' : '▶';
      const vp = el.querySelector('.vplay'); if (vp) vp.textContent = on ? '' : '▶';
      if (m && m.played) el.querySelector('.unplayed')?.remove();
      if (!on && m && m.kind === 'voice') { const vt = el.querySelector('.vt'), u = el.querySelector('.prog u'); if (vt) vt.textContent = `${voiceSecs(m)}″`; if (u) u.style.width = '0'; }
    }
  }

  const L = () => getLife();
  const top = () => S.stack[S.stack.length - 1];
  const go = (s, arg = {}) => { S.stack.push({ s, ...arg }); S.sel = null; S.nav = 'push'; render(); };
  const shopApp = createShopApp({ L: () => getLife(), Z, esc, yuan, go: (s, arg) => go(s, arg), render: () => render(), top: () => top(), openSheet: (sh) => { S.sheet = sh; render(); } });
  const didiApp = createDidiApp({
    L: () => getLife(), Z, esc, go: (s, arg) => go(s, arg), render: () => render(), top: () => top(),
    getRide: () => (ride && ride.get ? ride.get() : null), onRequest: (id) => ride && ride.request(id), onCancel: () => ride && ride.cancel(), onMessage: (q) => ride && ride.message(q),
  });
  const SHOP_APPS = ['jd', 'taobao', 'didi'];                              // apps that notify as themselves, not through WeChat
  const back = () => {
    if (S.sheet) { S.sheet = null; render(); return; }
    if (S.call) return;                                                     // hang up with the red button
    if (S.stack.length > 1) { S.stack.pop(); S.sel = null; S.nav = 'pop'; render(); } else close();
  };

  let unlockTimer;
  function setOpen(v) {
    if (S.open === v) return;
    S.open = v; root.classList.toggle('up', v); S.sel = null;
    if (!v && S.unlocking) { clearTimeout(unlockTimer); S.unlocking = false; }
    if (v) { banner.classList.remove('on'); if (document.pointerLockElement) document.exitPointerLock(); }
    if (onChange) onChange(v);
    render();
  }
  const open = (screen = null, arg = {}) => { setOpen(true); if (screen && S.unlocked) { S.stack = [{ s: 'home' }]; go(screen, arg); } };
  const close = () => { if (S.call && S.call.state === 'active') return; setOpen(false); };

  // ---- rendering ----
  // the status bar takes the ink of what's under it: the sky's (dark by day, pale by night), the river's, the paper's
  const RIVER = ['chats', 'chat', 'calendar', 'recents', 'photos', 'call'];
  function status() {
    const l = L(), s = S.call ? 'call' : top().s, sk = sky(l.clock.minute);
    const ink = s === 'lock' || s === 'home' ? sk.ink : RIVER.includes(s) ? '#f1e8d4' : '#1d1c22';
    statusEl.style.color = ink; homebar.style.background = ink; homebar.style.opacity = '0.55';
    const key = `${clockText(l.clock.minute)}|${ink}`;
    if (key === statusKey) return; statusKey = key;
    statusEl.innerHTML = `<span class="st-t">${clockText(l.clock.minute)}</span><span class="right"><span class="bars"><i style="height:4px"></i><i style="height:6px"></i><i style="height:8px"></i><i style="height:10px"></i></span><span>5G</span><span class="batt"></span></span>`;
  }
  // a screen comes in and the last one goes out together: pushed in from the right (the last one drifting left under
  // it, dimmed), popped back the other way, the home screen rising out of the lock screen's water. A redraw of the
  // same screen (a message arriving, a voice note playing) replays nothing
  function render() {
    status();
    const l = L(), t = S.call ? { s: 'call' } : top();
    let html = '';
    if (t.s === 'lock') html = lockView(l);
    else if (t.s === 'home') html = homeView(l);
    else if (t.s === 'chats') html = chatsView(l);
    else if (t.s === 'chat') html = chatView(l, t.id);
    else if (t.s === 'wallet') html = walletView(l);
    else if (t.s === 'calendar') html = calendarView(l);
    else if (t.s === 'recents') html = recentsView(l);
    else if (t.s === 'photos') html = photosView(l);
    else if (t.s === 'sketch') html = sketchView(l);
    else if (t.s === 'manner') html = mannerView(l, t);
    else if (t.s === 'call') html = callView(l);
    else if (shopApp.views[t.s]) html = shopApp.views[t.s](l, t);
    else if (didiApp.views[t.s]) html = didiApp.views[t.s](l, t);
    if (media.isPlaying() && (t.s !== 'chat' || !S.open || (S.lastChat && S.lastChat !== t.id))) media.stop();      // a voice note or a clip plays while its chat is open
    const keep = t.s === 'chat' ? host.querySelector('.msgs') : null, atEnd = !keep || keep.scrollHeight - keep.scrollTop - keep.clientHeight < 40, was = keep ? keep.scrollTop : 0;
    const nav = S.open ? S.nav : null; S.nav = null;
    const old = nav ? host.querySelector(':scope > .view') : null;
    const hadSheet = !!host.querySelector(':scope > .sheet');
    host.innerHTML = html + (S.sheet ? sheetView(l) : '');
    const view = host.querySelector(':scope > .view');
    if (S.sheet && !hadSheet) host.querySelector(':scope > .sheet')?.classList.add('in');
    if (view && nav) {
      view.classList.add(`in-${nav}`);
      if (old && !reduced()) {
        for (const el of [old, ...old.querySelectorAll('*')]) for (const a of [...el.attributes]) if (a.name.startsWith('data-') || a.name === 'id' || a.name === 'tabindex') el.removeAttribute(a.name);
        old.classList.add('leaving', `out-${nav}`); old.setAttribute('aria-hidden', 'true'); old.inert = true;
        host.appendChild(old); setTimeout(() => old.remove(), nav === 'unlock' ? 700 : 520);
      }
    }
    if (t.s === 'chat') { const m = host.querySelector('.msgs'); if (m) m.scrollTop = atEnd || S.lastChat !== t.id ? m.scrollHeight : was; S.lastChat = t.id; } else S.lastChat = null;
    media.paint(host, (id) => findMsg(L(), id));
    markSel();
  }
  const reduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };

  // ---- the screens (潮线: ./tide.js; the look: ./phone.css) ----
  const CHEV = '<svg viewBox="0 0 12 20" width="10" height="17"><path d="M10 2 2 10l8 8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  // an app's header: back, the title in the serif (left, as a page has a title), a quiet line under it
  const head = (title, { sub = '', right = '', extra = '' } = {}) => `<div class="bar"><span class="back" data-act="back" role="button" aria-label="${Z('返回', 'Back')}">${CHEV}</span>${extra}<div class="ttl"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</div>${right}</div>`;
  const dateOfLife = (l) => { const yd = isYear(l) ? dateOf(l) : null; return yd ? new Date(yd.y, yd.m - 1, yd.d) : new Date(2026, 10, 14 + (l.clock.day - 1)); };
  const longDate = (d) => Z(`${d.getMonth() + 1}月${d.getDate()}日 · 星期${WEEK[d.getDay()]}`, `${DAYS_EN[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`);
  // what's next today: the first plan still ahead (accepted, or yours to answer)
  function nextPlan(l) {
    const now = stamp(l), day = Math.floor(now / 1440);
    const planned = l.calendar.filter((c) => c.at >= now - 10 && Math.floor(c.at / 1440) === day).map((c) => ({ ...c, pending: false }));
    const pend = l.invites.filter((i) => i.status === 'pending' && i.at >= now && Math.floor(i.at / 1440) === day).map((i) => ({ ...i, with: i.from, pending: true }));
    return [...planned, ...pend].sort((a, b) => a.at - b.at);
  }
  // the horizon: the waking day, the sun (or moon) at this minute, today's plans as marks still ahead of it
  function horizon(l, plans) {
    const m = l.clock.minute, sk = sky(m), x = dayX(m) * 100;
    const ticks = [6, 9, 12, 15, 18, 21, 24].map((h) => { const tx = dayX(h * 60) * 100; return `<i class="tk" style="left:${tx}%">${Math.abs(tx - x) < 5 ? '' : `<span>${String(h % 24).padStart(2, '0')}</span>`}</i>`; }).join('');   // (the sun stands in for the hour it covers)
    const marks = plans.map((p, i) => `<i class="ev${p.pending ? ' pend' : ''}${i === 0 ? ' first' : ''}" style="left:${dayX(p.at % 1440) * 100}%"></i>`).join('');
    return `<div class="hzn"><div class="ax"></div><div class="gone" style="width:${x}%"></div>${ticks}${marks}<i class="orb ${sk.sun ? 'sun' : 'moon'}" style="left:${x}%"></i></div>`;
  }
  function lockView(l) {
    // newest nearest the surface; several from one thread lie stacked under its newest, with how many
    const by = new Map(); for (const n of l.notifications.slice(-24)) { const k = n.thread || n.from; const g = by.get(k); if (g) { g.n++; if ((n.at || 0) >= (g.top.at || 0)) g.top = n; } else by.set(k, { top: n, n: 1 }); }
    const notes = [...by.values()].sort((a, b) => (b.top.at || 0) - (a.top.at || 0)).slice(0, 3).map((g, i) => noteCard(l, g.top, { cls: `rise r${i}${g.n > 1 ? ' stack' : ''}`, more: g.n - 1 })).join('');
    const t = clockText(l.clock.minute);
    return `<div class="view lock tide" style="${skyVars(l.clock.minute)};--sunx:${(10 + dayX(l.clock.minute) * 80).toFixed(1)}%"><div class="sky"></div><div class="water"></div><div class="surface"></div>
      <div class="date">${longDate(dateOfLife(l))}</div>
      <div class="clock">${t}</div><div class="refl" aria-hidden="true">${t}</div>
      <div class="notes">${notes}</div>
      ${S.unlocking ? '<svg class="face" viewBox="0 0 60 60"><rect x="4" y="4" width="52" height="52" rx="16"/><path d="M22 24v4M38 24v4M30 26v8l-3 1M23 40q7 5 14 0"/></svg>' : ''}
      <div class="hint" data-act="unlock" role="button">${Z('轻点，或按 Enter 解锁', 'Tap or press Enter to unlock')}</div></div>`;
  }
  // the shelf: every app as a mark on the riverbed. The phone's own in cream, the services in their colours
  const SHELF_GLYPH = {
    wallet: '<svg viewBox="0 0 24 24" width="21" height="21"><path d="M4 7.5h14a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a1 1 0 0 1-1-1zM4 7.5 15 4v3.5M16.5 13.8h.01" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    recents: '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M6.6 3.5 9 3l1.6 4.2-2 1.4a10.5 10.5 0 0 0 6.8 6.8l1.4-2L21 15l-.5 2.4a2 2 0 0 1-2.1 1.6C10.6 18.4 5.6 13.4 5 5.6a2 2 0 0 1 1.6-2.1z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
    photos: '<svg viewBox="0 0 24 24" width="21" height="21"><circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M12 3.8 15 11M20 10.6l-7.6 1.2M15.8 19.3 11 13.2M5.3 17 10.6 12M5.6 6.7 12.5 11" stroke="currentColor" stroke-width="1.3"/></svg>',
    sketch: '<svg viewBox="0 0 24 24" width="21" height="21"><path d="M15.5 4.5 19.5 8.5 9 19H5v-4zM13 7l4 4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
  };
  function homeView(l) {
    const shopUnread = (k) => (l.threads[k] && l.threads[k].unread) || 0;
    const unread = unreadTotal(l) - SHOP_APPS.reduce((n, k) => n + shopUnread(k), 0);
    const dd = isYear(l) ? dateOf(l).d : l.clock.day + 13;
    const tile = (id, label, glyph, c = '', badge = 0) => `<div class="app" data-act="app" data-id="${id}" role="button" aria-label="${esc(label)}"><div class="ic"${c ? ` style="--c:${c}"` : ''}>${glyph}</div>${badge ? `<span class="badge">${badge > 99 ? '99+' : badge}</span>` : ''}<span class="lb">${label}</span></div>`;
    const brand = (slug, size = 21) => (['jd', 'didi', 'manner'].includes(slug) ? appGlyph(slug) : mark(slug, BRAND_COLOR[slug], size));
    const shelf = [
      tile('chats', Z('信语', 'Xinyu'), mark('wechat', BRAND_COLOR.wechat, 22), BRAND_COLOR.wechat, unread),
      tile('wallet', Z('钱包', 'Wallet'), SHELF_GLYPH.wallet),
      tile('calendar', Z('日历', 'Calendar'), `<span class="day">${dd}</span>`),
      tile('recents', Z('电话', 'Phone'), SHELF_GLYPH.recents),
      tile('photos', Z('相册', 'Photos'), SHELF_GLYPH.photos),
      tile('sketch', Z('速写本', 'Sketchbook'), SHELF_GLYPH.sketch),
      tile('jd', Z('鲸送', 'Jingsong'), brand('jd'), BRAND_COLOR.jd, shopUnread('jd')),
      tile('taobao', Z('万集', 'Wanji'), brand('taobao'), BRAND_COLOR.taobao, shopUnread('taobao')),
      tile('didi', Z('快马', 'Kuaima'), brand('didi'), BRAND_COLOR.didi, shopUnread('didi')),
      tile('manner', 'Linger', '<span class="lgr">LINGER</span>', '#efe5cf'),
      tile('alipayApp', Z('易付', 'YiPay'), brand('alipay'), BRAND_COLOR.alipay),
    ].join('');
    // the currents: the people who've written most recently, newest at the surface, unread first among equals
    const now = stamp(l);
    const threads = l.order.map((id) => l.threads[id]).filter((t) => t && !SHOP_APPS.includes(t.id) && t.messages.length)
      .sort((a, b) => (b.unread ? 1 : 0) - (a.unread ? 1 : 0) || b.messages[b.messages.length - 1].at - a.messages[a.messages.length - 1].at).slice(0, 3);
    const cur = threads.map((t, i) => { const last = t.messages[t.messages.length - 1], age = now - last.at, who = t.kind === 'group' && last.from !== 'me' ? `${short(last.from)}：` : last.from === 'me' ? Z('我：', 'Me: ') : '';
      return `<div class="cur d${t.unread ? 0 : depth(age)} ${t.unread ? 'un' : ''}" data-act="openThread" data-id="${esc(t.id)}" style="--i:${i}">${threadAv(l, t)}<div class="tx"><b>${esc(threadTitle(t))}</b><span>${esc(who + previewOf(last))}</span></div><em>${ago(l, last.at)}</em></div>`; }).join('');
    const plans = nextPlan(l), nx = plans[0];
    const next = nx ? `<div class="next${nx.pending ? ' pend' : ''}" data-act="${nx.pending ? 'openThread' : 'app'}" data-id="${nx.pending ? esc(nx.thread || nx.from) : 'calendar'}"><div class="k">${nx.pending ? Z('待你回复', 'Waiting for your answer') : Z('接下来', 'Next')} · ${until(nx.at - now, getLang() === 'zh')}</div><div class="t">${esc(X(nx.title))}</div><div class="p">${clockText(nx.at)} · ${esc(X(nx.place))}${nx.with ? ` · ${esc(short(nx.with))}` : ''}</div></div>`
      : `<div class="next none"><div class="k">${Z('今天', 'Today')}</div><div class="t">${Z('没有约，时间是你的。', 'Nothing planned. The day is yours.')}</div></div>`;
    return `<div class="view home tide" style="${skyVars(l.clock.minute)};--sunx:${(24 + dayX(l.clock.minute) * 270).toFixed(0)}px"><div class="sky"></div><div class="water"></div><div class="surface"></div>
      <div class="top"><div class="clock">${clockText(l.clock.minute)}</div><div class="date">${longDate(dateOfLife(l))}</div></div>
      ${next}${horizon(l, plans)}
      <div class="currents">${cur}</div>
      <div class="shelf">${shelf}</div></div>`;
  }
  function chatsView(l) {
    const now = stamp(l);
    const list = l.order.map((id) => l.threads[id]).filter((t) => t && !SHOP_APPS.includes(t.id));
    const unread = list.reduce((n, t) => n + t.unread, 0);
    const rows = list.map((t) => {
      const last = t.messages[t.messages.length - 1];
      const who = last && t.kind === 'group' && last.from !== 'me' ? `${short(last.from)}：` : '';
      return `<div class="row d${t.unread || !last ? 0 : depth(now - last.at)} ${t.unread ? 'un' : ''}" data-act="openThread" data-id="${esc(t.id)}">${threadAv(l, t)}${t.unread ? `<span class="badge">${t.unread}</span>` : ''}<div class="mid"><div class="n">${esc(threadTitle(t))}</div><div class="pv">${esc(who + (last ? previewOf(last) : ''))}</div></div><div class="tm">${last ? ago(l, last.at) : ''}</div></div>`;
    }).join('');
    return `<div class="view chats river">${head(Z('信语', 'Xinyu'), { sub: unread ? Z(`${unread} 条未读`, `${unread} unread`) : Z('都读过了', 'All read') })}<div class="scroll">${rows}</div></div>`;
  }
  function chatView(l, id) {
    const t = l.threads[id]; if (!t) return '';
    markRead(l, id);
    const seen = (S.seen ||= {}), fresh = seen[id] != null ? seen[id] : t.messages.length; seen[id] = t.messages.length;   // what came in while you watched rises into place
    let lastAt = -1e9, lastFrom = null, pendingReplies = null;
    const msgs = t.messages.map((m, idx) => {
      let out = '';
      if (m.at - lastAt > 20) { out += `<div class="sys tidemark"><span>${clockText(m.at)}</span></div>`; lastFrom = null; } lastAt = m.at;
      const mine = m.from === 'me', run = lastFrom === m.from; lastFrom = m.from;
      let bub;
      if (m.kind === 'voice') {
        const secs = voiceSecs(m), on = media.isPlaying(m.id), wb = waveBars(m.id, secs).map((h) => `<i style="height:${h}px"></i>`).join('');
        const label = m.meta && m.meta.voicemail ? Z('语音留言', 'Voicemail') : Z('语音', 'Voice message');
        bub = `<div class="bub voice ${on ? 'playing' : ''}" data-act="playVoice" data-id="${m.id}" data-nav="1" role="button" tabindex="0" aria-label="${esc(`${label} ${secs}″`)}"><span class="pi">${on ? '<i></i><i></i>' : '▶'}</span><span class="wv"><span class="wave">${wb}</span><span class="prog"><u data-prog="${m.id}"><span class="wave">${wb}</span></u></span></span><span class="vt" data-ptime="${m.id}">${secs}″</span>${!mine && !m.played ? '<span class="unplayed"></span>' : ''}</div>${m.transcribed ? `<div class="trans">${esc(X(m.text))}</div>` : `<div class="sys tr" data-act="transcribe" data-id="${m.id}" role="button">${Z('转文字', 'Transcribe')}</div>`}`;
      } else if (isVideo(m)) {                                                    // a clip: plays in the bubble (./media.js draws it)
        const on = media.isPlaying(m.id), cap = videoCaption(X(m.text)), dur = videoLength(m);
        bub = `<div class="bub vid ${on ? 'playing' : ''}" data-act="playVideo" data-id="${m.id}" data-nav="1" role="button" tabindex="0" aria-label="${esc(Z('视频', 'Video'))} ${fmtTime(dur)}"><canvas data-vid="${m.id}" width="352" height="468"></canvas><span class="vplay">${on ? '' : '▶'}</span>
          <div class="vbar"><span class="vt" data-ptime="${m.id}" data-kind="video">0:00 / ${fmtTime(dur)}</span><span class="track" data-act="seekVideo" data-id="${m.id}"><u data-prog="${m.id}"></u></span></div></div>${cap ? `<div class="bub vcap">${esc(cap)}</div>` : ''}`;
      } else if (m.kind === 'invite') {                                          // an invitation: a ticket, its stub torn when you answer
        const inv = l.invites.find((i) => i.id === m.meta.invite) || {};
        const dayDiff = m.meta.at != null ? elapsed(l, l.clock.day, Math.floor(m.meta.at / 1440)) : 0;                 // real days (weeks can lie between playable days)
        const when = m.meta.at != null ? `${dayDiff === 1 ? Z('明天 ', 'Tomorrow ') : dayDiff === 2 ? Z('后天 ', 'In two days, ') : dayDiff > 2 && isYear(l) ? `${shortDate(l, getLang(), Math.floor(m.meta.at / 1440))} ` : ''}${clockText(m.meta.at)}` : '';
        bub = `<div class="card ticket ${inv.status || ''}"><div class="k">${Z('邀请', 'Invitation')}</div><div class="ti">${esc(X(m.meta.title))}</div><div class="pl"><b>${esc(when)}</b> · ${esc(X(m.meta.place))}</div>${m.text ? `<div class="note">${esc(X(m.text))}</div>` : ''}
          ${inv.status === 'pending' ? `<div class="act"><button class="btn go" data-act="invite" data-id="${esc(inv.id)}" data-yes="1">${Z('接受', 'Accept')}</button><button class="btn no" data-act="invite" data-id="${esc(inv.id)}" data-yes="0">${Z('婉拒', 'Decline')}</button></div>` : `<div class="st ${inv.status === 'accepted' ? '' : 'no'}">${{ accepted: Z('已接受', 'Accepted'), declined: Z('已婉拒', 'Declined'), missed: Z('已过期', 'Missed') }[inv.status] || ''}</div>`}</div>`;
      } else if (m.kind === 'card') {                                          // a contact card
        const cid = m.meta && m.meta.contact, added = !!(l.threads[cid]);
        bub = `<div class="card contact"><div class="k">${Z('个人名片', 'Contact card')}</div><div class="cc">${avatar(cid)}<div><div class="ti">${esc(nm(cid))}</div><div class="pl">${esc(Z('科尔维纳上海 · 销售顾问', 'Corvina Shanghai · Sales consultant'))}</div></div></div>
          ${added ? `<div class="st">${Z('已添加', 'Added')}</div>` : `<div class="act"><button class="btn go" data-act="addContact" data-id="${esc(cid)}">${Z('添加到通讯录', 'Add contact')}</button></div>`}</div>`;
      } else bub = `<div class="bub">${esc(X(m.text))}</div>`;
      if (!mine && m.replies && m.replied == null) pendingReplies = m;
      out += `<div class="m ${mine ? 'me' : ''} ${run ? 'run' : ''} ${idx >= fresh ? 'fresh' : ''}">${mine ? '' : run ? '<div class="av gap"></div>' : avatar(m.from)}<div class="col">${t.kind === 'group' && !mine && !run ? `<div class="who">${esc(short(m.from))}</div>` : ''}${bub}</div></div>`;
      return out;
    }).join('');
    const foot = pendingReplies
      ? `<div class="replies"><div class="rk">${Z('你可以这样回', 'You could say')}</div>${pendingReplies.replies.map((r, i) => `<button class="chip" data-act="reply" data-id="${pendingReplies.id}" data-i="${i}"><em>${i + 1}</em><span>${esc(X(r.text))}</span></button>`).join('')}</div>`
      : (t.kind === 'person' || t.kind === 'group') && FREE_CHAT.has(id) && llm
        ? `<div class="compose free"><input class="say" data-thread="${esc(id)}" maxlength="200" placeholder="${esc(Z('说点什么…', 'Say something…'))}" value="${esc(S.draft[id] || '')}"><button class="btn go send" data-act="send" data-id="${esc(id)}" aria-label="${Z('发送', 'Send')}"><svg viewBox="0 0 20 20" width="16" height="16"><path d="M10 16V4M4.5 9.5 10 4l5.5 5.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div>`
        : `<div class="compose">${Z('需要回复时，选项会浮上来', 'Replies surface when there\'s something to answer')}</div>`;
    // how they feel about you (life relation): a small vessel by a friend's or Dad's name, filled to the level
    const friend = t.kind === 'person' && ['yuan', 'xuan', 'momo', 'zhixia', 'yinuo', 'dad'].includes(id);
    const aff = friend ? Math.max(4, Math.min(100, Math.round((l.relations[id] || { affinity: 50 }).affinity))) : null;
    const gauge = friend ? `<span class="aff" title="${Z('关系', 'How they feel')}: ${aff}" style="--lv:${aff}%"></span>` : '';
    // one of the five: how it stands; and, when nothing's waiting to be answered, a way to ask to see her
    const hs = t.kind === 'person' && ROMANCE.includes(id) ? romanceStanding(l, id) : null;
    const heartTag = hs && hs.met ? `<span class="htag${hs.over ? ' over' : ''}">${esc(Z(hs.stage.zh, hs.stage.en))}</span>` : '';
    const askRow = hs && hs.met && !hs.over && !pendingReplies && !(S.askedAt && S.askedAt[id] > stamp(l) - 90) ? `<div class="replies hask"><button class="chip" data-act="heartAsk" data-id="${esc(id)}"><em>♡</em><span>${Z('约她见面', 'Ask to see her')}</span></button></div>` : '';
    const sub = S.typing[id] ? `<span class="typing">${Z('正在输入', 'typing')}<i></i><i></i><i></i></span>` : t.kind === 'group' ? Z(`${t.members.length} 人`, `${t.members.length} people`) : heartTag;
    return `<div class="view chat river">${head(esc(threadTitle(t)) + gauge, { sub, extra: `<div class="hav">${threadAv(l, t, 'sm')}</div>` })}<div class="msgs">${msgs}</div>${askRow}${foot}</div>`;
  }
  // the camera roll: what you shot with the gimbal; share one to Moments
  function photosView(l) {
    const m = maker(l), shots = m.photos.slice().reverse();
    const grid = shots.length ? shots.map((p, i) => { const tg = PHOTO_TARGETS.find((x) => x.id === p.target); return `<div class="ph">${p.thumb ? `<img src="${p.thumb}">` : '<div class="noimg"></div>'}<div class="cap">${esc(tg ? Z(tg.zh, tg.en) : Z('随手一拍', 'Snapshot'))} <span class="stars">${'★'.repeat(p.stars || 0)}</span></div>${p.shared ? `<div class="sh">${Z('已分享', 'Shared')}</div>` : `<button class="btn go sm" data-act="sharePhoto" data-i="${m.photos.length - 1 - i}">${Z('分享到朋友圈', 'Share to Moments')}</button>`}</div>`; }).join('')
      : `<div class="empty"><svg viewBox="0 0 24 24" width="34" height="34">${SHELF_GLYPH.photos.replace(/^<svg[^>]*>|<\/svg>$/g, '')}</svg><p>${Z('还没有照片。做好云台后按 G 拍照。', 'No photos yet. Build the gimbal, then G to shoot.')}</p></div>`;
    const got = Object.keys(m.shot).length;
    const list = PHOTO_TARGETS.map((t) => `<div class="ch ${m.shot[t.id] ? 'got' : ''}"><span>${esc(Z(t.zh, t.en))}</span><span>${m.shot[t.id] ? '★'.repeat(m.shot[t.id]) : '—'}</span></div>`).join('');
    return `<div class="view photos river">${head(Z('相册', 'Photos'), { sub: Z(`${m.photos.length} 张`, `${m.photos.length} ${m.photos.length === 1 ? 'photo' : 'photos'}`) })}<div class="scroll"><div class="grid2">${grid}</div>
      <div class="hd2"><span>${Z('外滩夜拍', 'The Bund after dark')}</span><span class="frac"><b>${got}</b>/${PHOTO_TARGETS.length}</span></div><div class="dots">${PHOTO_TARGETS.map((t) => `<i class="${m.shot[t.id] ? 'on' : ''}"></i>`).join('')}</div>${list}</div></div>`;
  }
  // the sketchbook: what's on, how you're doing, what you've built, who you're close to (in Ji Bai's own hand)
  function sketchView(l) {
    const m = maker(l), lv = level(m), nx = nextLevelAt(m), lo = LEVELS[lv - 1] || 0, pct = nx ? Math.round(((m.xp - lo) / (nx - lo)) * 100) : 100;
    const now = stamp(l);
    const goals = l.invites.filter((i) => (i.status === 'accepted' && !i.kept && i.at > now - 120) || i.status === 'pending').sort((a, b) => a.at - b.at)
      .map((i) => `<div class="gl"><b>${esc(X(i.title))}</b><span>${clockText(i.at)} · ${esc(X(i.place))}${i.status === 'pending' ? ` · ${Z('待回复', 'answer pending')}` : ''}</span></div>`).join('') || `<div class="sys">${Z('暂时没有约', 'Nothing arranged')}</div>`;
    const builds = Object.entries(BLUEPRINTS).map(([id, b]) => `<div class="bl ${m.gadgets[id] ? 'got' : ''}"><span>${esc(Z(b.zh, b.en))}</span><span>${m.gadgets[id] ? Z(`做好了 · ${Math.round(m.gadgets[id].quality * 100)}%`, `built · ${Math.round(m.gadgets[id].quality * 100)}%`) : Z(`创客 ${b.level}`, `Maker ${b.level}`)}</span></div>`).join('');
    const ws = workSummary(l), wu = ws.grade ? workUnwritten(l).length : 0;
    const work = ws.grade ? `<div class="bl got"><span>${Z(`夜行云台 · 第 ${ws.rev} 版`, `Night gimbal · version ${ws.rev}`)}</span><span>${Z(`${ws.hands} 人用过 · 名单 ${ws.list}`, `${ws.hands} tried it · ${ws.list} on the list`)}</span></div><div class="sys">${Z(`${ws.grams} 克 · ${ws.minutes} 分钟 · 还有 ${ws.open.length} 个问题${wu ? ` · ${wu} 条没写下来` : ''}（N 翻开本子）`, `${ws.grams} g · ${ws.minutes} min · ${ws.open.length} ${ws.open.length === 1 ? 'issue' : 'issues'} open${wu ? ` · ${wu} not written up` : ''} (N opens the notebook)`)}</div>` : '';
    const rel = ['yuan', 'xuan', 'momo', 'zhixia', 'yinuo', 'dad'].map((id) => { const w = Math.max(0, Math.min(100, 50 + warmth(l, id))); return `<div class="rl"><span>${esc(nm(id))}</span><i><u style="width:${w}%"></u></i></div>`; }).join('');
    const ach = Object.entries(ACHIEVEMENTS).map(([id, a]) => `<span class="ac ${m.achievements.includes(id) ? 'got' : ''}">${esc(Z(a.zh, a.en))}</span>`).join('');
    return `<div class="view sketch">${head(Z('速写本', 'Sketchbook'))}<div class="scroll">
      <div class="hd2">${Z('接下来', 'Coming up')}</div>${goals}
      <div class="hd2">${Z('创客', 'Maker')} ${lv} · ${m.xp} XP</div><div class="xp"><u style="width:${pct}%"></u></div><div class="sys">${Z(`粉丝 ${m.followers.toLocaleString()}`, `${m.followers.toLocaleString()} followers`)}</div>
      <div class="hd2">${Z('发明', 'Builds')}</div>${builds}${work}
      <div class="hd2">${Z('朋友', 'Friends')}</div>${rel}
      <div class="hd2">${Z('成就', 'Achievements')} ${m.achievements.length}/${Object.keys(ACHIEVEMENTS).length}</div><div class="acs">${ach}</div></div></div>`;
  }
  // the wallet: a ledger on paper. What you can spend, the money's tide (each payment a bar below the line, each sum
  // received above), where it sits, and the entries
  function walletView(l) {
    const memo = (e) => (getLang() === 'en' && e.memoEn ? e.memoEn : e.memo);
    const spendable = ['wechat', 'alipay', 'bank'].reduce((s, k) => s + balance(l, k), 0);
    const [whole, cents] = spendable.toFixed(2).split('.');
    const accts = [['wechat', Z('信语支付 零钱', 'Xinyu Pay balance')], ['alipay', Z('易付 余额', 'YiPay balance')], ['bank', Z('申江银行 储蓄卡 ••0731', 'Shenjiang Bank debit ••0731')]];
    const share = (k) => (spendable > 0 ? Math.max(0.6, (balance(l, k) / spendable) * 100) : 0);
    const strip = accts.map(([k]) => `<i class="s-${k}" style="width:${share(k)}%"></i>`).join('');
    const rows = accts.map(([k, label]) => `<div class="acct" data-k="${k}">${payLogo(k, 14)}<span class="l">${label}</span><span class="dl"></span><span class="v">${yuan(balance(l, k))}</span></div>`).join('')
      + `<div class="acct credit">${payLogo('card', 14)}<span class="l">${Z('信用卡 可用额度', 'Credit card, available')}</span><span class="dl"></span><span class="v">${yuan(balance(l, 'card'))}</span></div>`;
    const spent = l.wallet.ledger.filter((e) => e.amount < 0 && Math.floor(e.at / 1440) === l.clock.day).reduce((s, e) => s - e.amount, 0);
    const led = l.wallet.ledger.slice(-12).reverse().map((e) => `<div class="led"><span class="w"><b>${esc(e.to)}</b><small>${METHOD(e.method)} · ${clockText(e.at)}${memo(e) ? ` · ${esc(memo(e))}` : ''}</small></span><span class="a ${e.amount < 0 ? 'neg' : 'pos'}">${e.amount < 0 ? '−' : '+'}${yuan(e.amount)}</span></div>`).join('') || `<div class="led none">${Z('还没有一笔账。', 'Not a single entry yet.')}</div>`;
    return `<div class="view wallet paper">${head(Z('钱包', 'Wallet'))}<div class="scroll">
      <div class="total"><div class="k">${Z('可以花的', 'Yours to spend')}</div><div class="v"><span class="cur">¥</span>${Number(whole).toLocaleString('zh-CN')}<span class="c">.${cents}</span></div><div class="strip">${strip}</div></div>
      <div class="flow"><div class="tk"><span>${Z('收', 'In')}</span><span>${Z('今天花了', 'Spent today')} ${yuan(spent)}</span></div>${tideChart(l.wallet.ledger)}<div class="tk"><span>${Z('支', 'Out')}</span><span></span></div></div>
      <div class="accts">${rows}</div>
      <div class="hd2">${Z('账目', 'Entries')}</div><div class="ledger">${led}</div><div class="fine">${Z('游戏内虚拟资金', 'In-game money only')}</div></div></div>`;
  }
  // the calendar: the days as a river running down the page, now a gold line across today
  function calendarView(l) {
    const now = stamp(l), today = Math.floor(now / 1440);
    const items = [...l.calendar.map((c) => ({ ...c, kind: 'plan' })), ...l.invites.filter((i) => i.status === 'pending').map((i) => ({ ...i, with: i.from, kind: 'pend' }))].sort((a, b) => a.at - b.at);
    const dayName = (d) => { const dd = elapsed(l, l.clock.day, d); return dd <= 0 ? Z('今天', 'Today') : dd === 1 ? Z('明天', 'Tomorrow') : dd > 2 && isYear(l) ? shortDate(l, getLang(), d) : Z('后天', 'In two days'); };
    const groups = new Map(); groups.set(today, []);
    for (const it of items) { const d = Math.max(today, Math.floor(it.at / 1440)); if (it.kind === 'plan' && it.at < now - 180 && d === today && Math.floor(it.at / 1440) < today) continue; if (!groups.has(d)) groups.set(d, []); groups.get(d).push(it); }
    const ev = (it) => `<div class="ev ${it.kind}${it.at < now ? ' past' : ''}" ${it.kind === 'pend' ? `data-act="openThread" data-id="${esc(it.thread || it.from)}" role="button"` : ''}><span class="h">${clockText(it.at)}</span><i class="dot"></i><div class="b"><b>${esc(X(it.title))}</b><span>${esc(X(it.place))}${it.with ? ` · ${esc(short(it.with))}` : ''}${it.kind === 'pend' ? ` · <em>${Z('待你回复', 'answer pending')}</em>` : ''}</span></div>${it.with ? avatar(it.with, 'sm') : ''}</div>`;
    const days = [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([d, list]) => {
      let body = '';
      if (d === today) {
        const before = list.filter((it) => it.at < now), after = list.filter((it) => it.at >= now);
        body = before.map(ev).join('') + `<div class="nowline"><span class="h">${clockText(l.clock.minute)}</span><i></i><b>${Z('现在', 'Now')}</b></div>` + (after.map(ev).join('') || `<div class="ev quiet"><span class="h"></span><i class="dot"></i><div class="b"><span>${Z('今天接下来没有安排', 'Nothing more today')}</span></div></div>`);
      } else body = list.map(ev).join('');
      return `<div class="day"><div class="dh">${dayName(d)}</div>${body}</div>`;
    }).join('');
    return `<div class="view cal river">${head(Z('日历', 'Calendar'), { sub: longDate(dateOfLife(l)) })}<div class="scroll"><div class="spine">${days}</div></div></div>`;
  }
  function recentsView(l) {
    const rows = (l.flags.calls || []).slice().reverse().map((c) => `<div class="row ${c.missed ? 'missed' : ''}">${avatar(c.from)}<div class="mid"><div class="n">${esc(nm(c.from))}</div><div class="pv">${c.missed ? Z('未接来电', 'Missed call') : Z('信语语音通话', 'Voice call')}</div></div><div class="tm">${clockText(c.at)}</div></div>`).join('');
    const vm = l.threads.zhou ? l.threads.zhou.messages.filter((m) => m.kind === 'voice' && m.meta && m.meta.voicemail).map((m) => `<div class="row vm ${m.played ? '' : 'un'}" data-act="openThread" data-id="zhou">${avatar(m.from)}<div class="mid"><div class="n">${esc(nm(m.from))}</div><div class="pv"><span class="mini">${waveBars(m.id, voiceSecs(m), 14).map((h) => `<i style="height:${Math.max(2, h * 0.6)}px"></i>`).join('')}</span>${Z('语音留言', 'Voicemail')} · ${voiceSecs(m)}″${m.played ? '' : ` · ${Z('未听', 'not played')}`}</div></div><div class="tm">${clockText(m.at)}</div></div>`).join('') : '';
    return `<div class="view recents river">${head(Z('电话', 'Phone'), { sub: Z('最近通话', 'Recents') })}<div class="scroll">${vm}${rows || (vm ? '' : `<div class="empty"><p>${Z('还没有通话记录', 'No calls yet')}</p></div>`)}</div></div>`;
  }
  function mannerView(l, t) {
    if (t.done) return `<div class="view manner">${head('LINGER COFFEE', { sub: Z('汉口路店', 'Hankou Rd') })}<div class="ok"><div class="cup"><svg viewBox="0 0 64 64" width="64" height="64"><path d="M14 22h32l-3 30a4 4 0 0 1-4 3.6H21a4 4 0 0 1-4-3.6zM12 16h36v6H12zM18 10h24l2 6H16z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M16.5 32h27" stroke="currentColor" stroke-width="2"/></svg></div><div class="k">${Z('下单成功 · 取餐号', 'Order placed · your number')}</div><div class="num">${t.done.num}</div><div class="d">${esc(Z(t.done.item.name, t.done.item.en))} · ${Z(`约 ${t.done.wait} 分钟`, `about ${t.done.wait} min`)}<br>${Z('做好会通知你，到窗口旁取', 'We\'ll message you when it\'s ready to collect')}</div></div></div>`;
    const items = MANNER_MENU.map((m) => `<div class="item"><div><div class="nm">${Z(m.name, m.en)}</div><div class="ds">${Z(m.desc, m.descEn)}</div></div><div class="pa"><span class="pr">¥${m.price}</span><button class="add" data-act="mannerAdd" data-id="${m.id}" aria-label="${Z('加入', 'Add')}">+</button></div></div>`).join('');
    return `<div class="view manner">${head('LINGER COFFEE', { sub: Z('汉口路店', 'Hankou Rd') })}<div class="scroll menu">${items}<div class="fine">${Z('自带杯减5元', 'Bring your own cup: ¥5 off')}</div></div></div>`;
  }
  // paying: a slip of paper rises; the sum in the serif, how you'll pay, and a gold ring drawn round your face
  function sheetView(l) {
    const sh = S.sheet;
    if (sh.paying) return `<div class="sheet paying"><svg class="ring" viewBox="0 0 64 64"><circle cx="32" cy="32" r="28"/></svg><div class="to">${Z('面容识别中…', 'Face ID…')}</div></div>`;
    return `<div class="sheet"><div class="grab"></div><div class="to">${Z('付款给', 'Pay')} <b>${esc(sh.to)}</b></div><div class="amt"><span>¥</span>${sh.amount}</div><div class="memo">${esc(Z(sh.memo, sh.memoEn || sh.memo))}</div>
      <div class="meth" data-act="method" role="button"><span>${Z('付款方式', 'Pay with')}</span><span class="mv">${payLogo(sh.method)} ${METHOD(sh.method)} <small>${yuan(balance(l, sh.method))}</small> <em>${Z('换', 'change')}</em></span></div>
      ${sh.error ? `<div class="err">${esc(sh.error)}</div>` : ''}
      <button class="btn go pay" data-act="confirmPay">${Z('确认付款', 'Pay')}</button></div>`;
  }
  // a call: their face, the voice going out from it in rings while they speak, what they say as a subtitle
  function callView(l) {
    const c = S.call, bg = PHOTO_AV[c.from] ? `background-image:url('${PHOTO_AV[c.from]}')` : `background:radial-gradient(60% 40% at 50% 22%, ${person(c.from).color}, transparent)`;
    const backdrop = `<div class="cbg" style="${bg}"></div>`;
    if (c.state === 'ringing') return `<div class="view call ringing">${backdrop}<div class="who"><div class="rings"><i></i><i></i><i></i></div>${avatar(c.from)}</div><div class="nm">${esc(nm(c.from))}</div><div class="kind">${Z('信语语音通话', 'Voice call')}</div>
      <div class="btns"><span class="bw"><button class="rb red" data-act="decline" aria-label="${Z('拒绝', 'Decline')}"><svg viewBox="0 0 24 24" width="26" height="26"><path d="M3 14.5c5-5 13-5 18 0l-2.2 2.3-3.4-1.6.2-2.6a12 12 0 0 0-7.2 0l.2 2.6-3.4 1.6z" fill="currentColor"/></svg></button><small>${Z('拒绝', 'Decline')}</small></span><span class="bw"><button class="rb green" data-act="accept" aria-label="${Z('接听', 'Answer')}"><svg viewBox="0 0 24 24" width="26" height="26"><path d="M6.6 3.5 9 3l1.6 4.2-2 1.4a10.5 10.5 0 0 0 6.8 6.8l1.4-2L21 15l-.5 2.4a2 2 0 0 1-2.1 1.6C10.6 18.4 5.6 13.4 5 5.6a2 2 0 0 1 1.6-2.1z" fill="currentColor"/></svg></button><small>${Z('接听', 'Answer')}</small></span></div></div>`;
    const line = c.script.lines[c.i];
    // your turn: what they just said stays on screen above your answers
    const prev = c.script.lines.slice(0, c.i).reverse().find((x) => x.who !== 'me');
    const speaking = line && line.who !== 'me';
    const body = !line ? '' : line.who === 'me'
      ? `${prev ? `<div class="line said">${esc(X(prev.text))}</div>` : ''}<div class="choices">${line.choices.map((ch, i) => `<button class="chip" data-act="say" data-i="${i}" data-nav="1"><em>${i + 1}</em><span>${esc(X(ch.text))}</span></button>`).join('')}</div>`
      : `<div class="line">${esc(X(line.text))}</div>`;
    const mm = Math.floor(c.secs / 60), ss = String(Math.floor(c.secs % 60)).padStart(2, '0');
    return `<div class="view call active${speaking ? ' speaking' : ''}">${backdrop}<div class="who"><div class="rings"><i></i><i></i><i></i></div>${avatar(c.from)}</div><div class="nm">${esc(nm(c.from))}</div><div class="kind" data-calltime="1">${mm}:${ss}</div>${c.said ? `<div class="line mine">${esc(X(c.said))}</div>` : ''}${body}
      <div class="btns"><span class="bw"><button class="rb red" data-act="hangup" aria-label="${Z('挂断', 'Hang up')}"><svg viewBox="0 0 24 24" width="26" height="26"><path d="M3 14.5c5-5 13-5 18 0l-2.2 2.3-3.4-1.6.2-2.6a12 12 0 0 0-7.2 0l.2 2.6-3.4 1.6z" fill="currentColor"/></svg></button></span></div></div>`;
  }

  // ---- voices: the caller's own recorded voice down a phone line, subtitles always (./media.js) ----
  function speak(text, who, done) { media.say(text, who, done); }

  // ---- calls ----
  function ring(scriptId) {
    if (S.call) return false;
    const script = calls[scriptId]; if (!script) return false;
    S.call = { from: script.from, script, scriptId, i: 0, secs: 0, state: 'ringing', ringFor: 0 };
    // it rings in your pocket: a banner and the ringtone; P brings the phone up to answer
    const p = person(script.from);
    banner.innerHTML = noteCard(getLife(), { from: script.from, thread: script.from, text: Z('信语语音通话', 'Xinyu voice call'), at: stamp(getLife()) }, { hint: Z('P 接听', 'P to answer') }); void p;
    banner.classList.add('on'); clearTimeout(bannerTimer); buzz();
    if (S.open) { S.nav = 'push'; render(); }
    if (audio && audio.cue) audio.cue('ring');
    return true;
  }
  // the call's clock runs on screen (by the wall clock: a call goes on whatever the frame rate)
  function callClock() {
    const c = S.call; if (!c || c.state !== 'active') return;
    c.secs = (performance.now() - c.started) / 1000;
    const k = S.open && host.querySelector('[data-calltime]'), txt = `${Math.floor(c.secs / 60)}:${String(Math.floor(c.secs % 60)).padStart(2, '0')}`;
    if (k && k.textContent !== txt) k.textContent = txt;
  }
  setInterval(callClock, 500);
  function logCall(missed) { const l = L(); (l.flags.calls ||= []).push({ from: S.call.from, script: S.call.scriptId || null, at: stamp(l), missed }); }
  function advanceCall() {
    const c = S.call; if (!c) return;
    const line = c.script.lines[c.i];
    if (!line) { setTimeout(() => { if (S.call !== c) return; media.callEnd(); logCall(false); S.call = null; S.nav = 'pop'; render(); if (onEvent) onEvent({ type: 'call-ended' }); }, 900); render(); return; }
    render();
    if (line.who !== 'me') speak(line.text, line.who, () => { if (S.call === c && c.script.lines[c.i] === line) { c.i++; c.said = ''; advanceCall(); } });
  }

  // ---- input ----
  root.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const act = el.dataset.act, id = el.dataset.id, l = L();
    if (shopApp.act(act, id)) return;
    if (didiApp.act(act, id, el)) return;
    if (act === 'unlock') unlock();
    else if (act === 'back') back();
    else if (act === 'app') { if (id === 'jd' || id === 'taobao') go('shop', { shop: id }); else if (id === 'alipayApp') go('wallet'); else go(id); }
    else if (act === 'openThread' && id === 'didi') { const to = () => { S.stack = [{ s: 'home' }]; go('didi'); }; if (!S.unlocked) unlock(to); else to(); }
    else if (act === 'openThread' && SHOP_APPS.includes(id)) { const to = () => { S.stack = [{ s: 'home' }, { s: 'shop', shop: id }]; go('orders', { id }); }; if (!S.unlocked) unlock(to); else to(); }
    else if (act === 'openThread') { if (!S.unlocked) { unlock(() => { S.stack = [{ s: 'home' }, { s: 'chats' }]; go('chat', { id }); }); } else go('chat', { id }); }
    else if (act === 'reply') { const t = top(), c = reply(l, t.id, id, +el.dataset.i); render(); if (c && c.do && onEvent) onEvent({ type: 'reply-do', do: c.do, thread: t.id }); }
    else if (act === 'addContact') { if (onEvent) onEvent({ type: 'add-contact', id }); render(); }
    else if (act === 'invite') { respondToInvite(l, id, el.dataset.yes === '1'); render(); }
    else if (act === 'heartAsk') { (S.askedAt ||= {})[id] = stamp(l); askToMeet(l, id); render(); }
    else if (act === 'send') sendFree(id);
    else if (act === 'sharePhoto') {
      const p = maker(l).photos[+el.dataset.i]; const r = p && sharePhoto(l, p);
      if (r) {
        const tg = PHOTO_TARGETS.find((x) => x.id === p.target);
        const quips = ['白白这张可以啊🔥', '哪里拍的？我也要去', '构图满分', '求原图！', '可以，摄影师上线了'];
        setTimeout(() => post(l, 'wuhu', { from: ['momo', 'yuan', 'zhixia', 'xuan'][Math.floor(Math.random() * 4)], kind: 'text', text: quips[Math.floor(Math.random() * quips.length)] }), 4000);
        if (onEvent) onEvent({ type: 'shared', followers: r.followers, achievement: r.achievement });
      }
      render();
    }
    else if (act === 'transcribe') { const m = findMsg(l, id); if (m) { m.transcribed = true; render(); } }
    else if (act === 'playVoice') { const m = findMsg(l, id); if (m) { const had = !!m.transcribed; media.toggleVoice(m); if (!!m.transcribed !== had) render(); else refreshMedia(); } }   // (no recording: the transcript opens)
    else if (act === 'seekVideo') { const m = findMsg(l, id), r = el.getBoundingClientRect(); if (m) { media.seek(m, (e.clientX - r.left) / Math.max(1, r.width)); refreshMedia(); } }
    else if (act === 'playVideo') { const m = findMsg(l, id); if (m) { media.playVideo(m); refreshMedia(); } }
    else if (act === 'mannerAdd') { const item = MANNER_MENU.find((m) => m.id === id); S.sheet = { to: 'Linger', amount: item.price, memo: item.name, memoEn: item.en, method: 'wechat', item }; render(); }
    else if (act === 'method') { const order = ['wechat', 'alipay', 'card']; S.sheet.method = order[(order.indexOf(S.sheet.method) + 1) % order.length]; S.sheet.error = ''; render(); }
    else if (act === 'confirmPay') confirmPay();
    else if (act === 'accept') { if (!S.call || S.call.state !== 'ringing') return; S.call.state = 'active'; S.call.started = performance.now(); banner.classList.remove('on'); media.callStart(); render(); advanceCall(); }
    else if (act === 'decline') { if (!S.call) return; logCall(true); const from = S.call.from; S.call = null; S.nav = 'pop'; media.callEnd(); render(); if (onEvent) onEvent({ type: 'call-declined', from }); }
    else if (act === 'hangup') { if (!S.call) return; logCall(false); S.call = null; S.nav = 'pop'; media.callEnd(); render(); }
    else if (act === 'say') { const c = S.call, line = c.script.lines[c.i], ch = line.choices[+el.dataset.i]; c.said = ch.text; if (onEvent) onEvent({ type: 'call-choice', from: c.from, choice: ch }); c.i++; advanceCall(); }
  });
  // ---- writing to a friend in your own words: they answer in character (engine/llm.js) ----
  const FREE_CHAT = new Set(['xuan', 'yuan', 'momo', 'zhixia', 'yinuo', 'dad', 'vivian', 'wuhu']);
  for (const id of ROMANCE) FREE_CHAT.add(id);                              // the five he might come to love: what they're told is world/romance.js's (guardTalk)
  S.draft = {}; S.typing = {};
  root.addEventListener('input', (e) => { if (e.target.classList && e.target.classList.contains('say')) S.draft[e.target.dataset.thread] = e.target.value; });
  root.addEventListener('keydown', (e) => {
    if (!(e.target.classList && e.target.classList.contains('say'))) return;
    e.stopPropagation();                                                   // typing isn't walking
    if (e.key === 'Enter') { e.preventDefault(); sendFree(e.target.dataset.thread); }
    else if (e.key === 'Escape') { e.target.blur(); }
  });
  function sendFree(id) {
    const text = (S.draft[id] || '').trim(); if (!text) return;
    const l = L(); S.draft[id] = '';
    post(l, id, { from: 'me', kind: 'text', text }, { notify: false });
    { const sp = ((l.flags.spoke ||= {})[id] ||= []); sp.push(stamp(l)); while (sp.length > 40) sp.shift(); }   // for the quests (engine/quests.js)
    render(); focusSay(id);
    const t = l.threads[id];
    // in the group, whoever's named answers (or one or two who'd have something to say)
    const friends = ['xuan', 'yuan', 'momo', 'zhixia', 'yinuo'];
    const named = friends.filter((f) => text.includes(PEOPLE[f].short) || text.includes(PEOPLE[f].name) || text.toLowerCase().includes((PEOPLE[f].en || '').split(' ').pop().toLowerCase()));
    const who = t.kind === 'group' ? (named.length ? named.slice(0, 2) : [friends[Math.floor(Math.random() * friends.length)]]) : [id];
    who.forEach((f, i) => setTimeout(() => answerAs(f, id), 900 + i * 2600));
  }
  async function answerAs(friend, threadId) {
    const l = L(), t = l.threads[threadId], lang = isZh(t.messages.filter((m) => m.from === 'me').slice(-1)[0]?.text) ? 'zh' : 'en';
    const now = clockText(stamp(l));
    const facts = [l.flags.car ? 'He has just bought a yellow Corvina Strale (everyone knows).' : '', l.flags.hotelKey ? 'He is staying at the Peace Hotel on the Bund, room 612.' : '', incidentText(l),
      ...l.invites.filter((i) => i.from === friend).map((i) => `Your invitation to him (${i.title}): ${i.kept ? 'he came' : i.status}.`)].filter(Boolean).join(' ');
    const scene = `It is ${now}. You are not with him: you are wherever you would be at this hour (work, home, out). ${facts} ${storyContext(l, friend)}`;
    const sys = systemPrompt(friend, scene, { lang, texting: true }) + (t.kind === 'group' ? '\nThis is the friends\' group chat 金陵五虎+1; keep it short and in the group\'s joking tone.' : '');
    const hist = t.messages.filter((m) => m.kind === 'text' || m.kind === 'voice').slice(-12).map((m) => ({ role: m.from === friend ? 'assistant' : 'user', content: m.from === 'me' || m.from === friend ? m.text : `${short(m.from)}: ${m.text}` }));
    S.typing[threadId] = true; render(); focusSay(threadId);
    const said = hist.at(-1)?.content || '', msgs = [{ role: 'system', content: sys }, ...hist.slice(0, -1), { role: 'user', content: withReminder(friend, lang, said, { texting: true }) }];
    let raw = await llm.chat(msgs, { maxTokens: 90, ctx: { persona: friend, said } });
    if (llm.backend !== 'canned' && !replyOk(spoken(raw, 160), { lang, said })) { console.info('wechat: rejected', JSON.stringify(spoken(raw, 160))); } if (llm.backend !== 'canned' && !replyOk(spoken(raw, 160), { lang, said })) raw = await llm.chat([msgs[0], msgs[msgs.length - 1]], { maxTokens: 80, temperature: 0.6, ctx: { persona: friend, said } });
    S.typing[threadId] = false;
    const reply = replyOk(spoken(raw, 160), { lang, said }) ? spoken(raw, 160) : cannedReply(friend, said, { lang });
    post(l, threadId, { from: friend, kind: 'text', text: reply });
    render(); focusSay(threadId);
  }
  function focusSay(id) { const f = root.querySelector(`input.say[data-thread="${id}"]`); if (f && S.focusSay) { f.focus(); f.setSelectionRange(f.value.length, f.value.length); } }
  root.addEventListener('focusin', (e) => { if (e.target.classList && e.target.classList.contains('say')) S.focusSay = true; });
  root.addEventListener('focusout', (e) => { if (e.target.classList && e.target.classList.contains('say')) S.focusSay = false; });
  const findMsg = (l, id) => Object.values(l.threads).flatMap((t) => t.messages).find((m) => m.id === id);
  function unlock(then) {
    if (S.unlocked) { if (then) then(); return; }
    if (S.unlocking) return;
    S.unlocking = true; render();
    unlockTimer = setTimeout(() => {
      S.unlocking = false; S.unlocked = true; S.stack = [{ s: 'home' }]; S.nav = 'unlock';
      if (then) then(); else render();
    }, reduced() ? 0 : 760);
  }
  function confirmPay() {
    const sh = S.sheet, l = L();
    if (!sh || sh.paying) return;
    if (balance(l, sh.method) < sh.amount) { sh.error = Z('余额不足，换个付款方式', 'Not enough there. Try another way to pay'); render(); return; }
    sh.paying = true; render();
    setTimeout(() => {
      // Back or a replacement order during the animation cancels this request.
      if (S.sheet !== sh) return;
      if (sh.run) {                                                           // the shop takes the payment with the order
        const r = sh.run(sh.method);
        if (!r.ok) { sh.paying = false; sh.error = Z('付款没有成功，换个方式试试', 'The payment didn\'t go through. Try another way to pay'); render(); return; }
        S.sheet = null; if (onEvent) onEvent({ type: 'ordered', orders: r.orders }); render(); return;
      }
      const r = pay(l, { method: sh.method, amount: sh.amount, to: sh.to, memo: sh.memo });
      if (r.ok && sh.memoEn) r.entry.memoEn = sh.memoEn;
      S.sheet = null;
      if (r.ok && sh.item) {
        const num = String(100 + Math.floor(Math.random() * 800)), wait = 2 + Math.floor(Math.random() * 3);
        top().done = { num, item: sh.item, wait };
        if (onEvent) onEvent({ type: 'paid', to: 'Linger', item: sh.item, num, wait });
      }
      render();
    }, 900);
  }

  // the keyboard: ↑ / ↓ pick a voice note, a clip or an answer; Enter takes it (or the obvious action:
  // an unheard voice note first, then a reply); Space plays / pauses; 1-9 pick an answer
  const navEls = () => [...host.querySelectorAll('[data-nav]')];
  const selKey = (el) => `${el.dataset.act}|${el.dataset.id || ''}|${el.dataset.i || ''}`;
  function markSel() {
    for (const el of host.querySelectorAll('.sel')) el.classList.remove('sel');
    if (!S.sel) return;
    const el = navEls().find((x) => selKey(x) === S.sel);
    if (el) { el.classList.add('sel'); el.scrollIntoView({ block: 'nearest' }); } else S.sel = null;
  }
  const mediaEls = () => navEls().filter((el) => el.dataset.act === 'playVoice' || el.dataset.act === 'playVideo');
  function key(e) {
    if (!S.open) return false;
    const typing = e.target && e.target.tagName === 'INPUT';
    if ((e.code === 'Escape' || e.code === 'Backspace') && !typing) { e.preventDefault(); if (S.call && S.call.state === 'ringing') root.querySelector('[data-act="decline"]').click(); else back(); return true; }
    if (typing && e.code === 'Escape') { e.target.blur(); return true; }
    if (typing && e.code !== 'Enter') return true;                          // typed into the message box, not walked on (the key still types)
    if (e.code === 'ArrowUp' || e.code === 'ArrowDown') {
      const list = navEls(); if (!list.length) return false;
      e.preventDefault();
      const i = list.findIndex((x) => selKey(x) === S.sel), n = i < 0 ? (e.code === 'ArrowUp' ? list.length - 1 : 0) : Math.max(0, Math.min(list.length - 1, i + (e.code === 'ArrowUp' ? -1 : 1)));
      S.sel = selKey(list[n]); markSel(); return true;
    }
    if (e.code === 'Space') {
      const sel = navEls().find((x) => selKey(x) === S.sel), m = sel && /^play/.test(sel.dataset.act) ? sel : mediaEls().pop();
      if (!m) return false;
      e.preventDefault(); m.click(); return true;
    }
    if (/^Digit[1-9]$/.test(e.code) && !S.sheet) {
      const chips = [...host.querySelectorAll('.chip')], c = chips[+e.code.slice(5) - 1];
      if (!c) return false;
      e.preventDefault(); c.click(); return true;
    }
    if (e.code === 'Enter') {
      e.preventDefault();
      const sel = !typing && navEls().find((x) => selKey(x) === S.sel);
      if (sel) { sel.click(); return true; }
      const unheard = !typing && !media.isPlaying() && mediaEls().filter((el) => { const m = findMsg(L(), el.dataset.id); return m && m.from !== 'me' && !m.played; }).pop();
      if (unheard) { unheard.click(); return true; }
      const first = host.querySelector('[data-act="accept"], [data-act="confirmPay"], [data-act="unlock"], .chip, .btn.go');
      if (first) first.click();
      return true;
    }
    return false;
  }

  // called every frame: status bar, banners for new messages while the phone is down
  let rideKey = '';
  function update(dt) {
    // the DiDi screen follows the ride (driver found, ETA, arrived) while it's open
    if (S.open && top().s === 'didi' && ride && ride.get) {
      const R = ride.get(), k = R ? `${R.phase}|${Math.round(R.etaMin || 0)}` : '-';
      if (k !== rideKey) { rideKey = k; if (getLife().threads.didi) getLife().threads.didi.unread = 0; render(); }
    }
    const l = L();
    if (S.call && S.call.state === 'active') callClock();
    if (S.call && S.call.state === 'ringing') {
      S.call.ringFor += dt;
      if (S.call.ringFor > 22) { logCall(true); const from = S.call.from; S.call = null; banner.classList.remove('on'); render(); if (onEvent) onEvent({ type: 'call-declined', from }); }
      else if (Math.floor(S.call.ringFor / 2.2) !== Math.floor((S.call.ringFor - dt) / 2.2) && audio && audio.cue) audio.cue('ring');
    }
    status();
    const isl = S.call ? `<span>${esc(short(S.call.from))}</span><span class="dot"></span>` : S.liveText ? `<span>${esc(S.liveText)}</span><span class="dot"></span>` : '';
    if (isl !== islandHtml) { islandHtml = isl; island.innerHTML = isl; island.classList.toggle('live', !!isl); }   // only when it changes
    if (l.notifications.length > lastNote && !document.body.classList.contains('opening') && !document.body.classList.contains('titling')) {   // (not over a title: one thing at a time)
      const n = l.notifications[l.notifications.length - 1]; lastNote = l.notifications.length;
      if (!S.open) {
        const p = person(n.from);
        banner.innerHTML = noteCard(l, n, { hint: Z('P 打开', 'P to open') }); void p;
        banner.classList.add('on'); clearTimeout(bannerTimer); bannerTimer = setTimeout(() => banner.classList.remove('on'), 4200);
        buzz(); if (audio && audio.cue) audio.cue('ping', 0.75);
        S.lastThread = n.thread;
      } else if (top().s === 'chat' || top().s === 'chats' || top().s === 'home' || top().s === 'lock') render();
    }
  }

  onLang(() => { statusKey = ''; islandHtml = null; if (S.open) render(); });
  return {
    get isOpen() { return S.open; }, get inCall() { return !!S.call; },
    // a call still ringing (not answered) put back for later: its script id, or null (main.js: the season plan comes first)
    get ringingScript() { return S.call?.state === 'ringing' ? S.call.scriptId : null; },
    holdRing() { if (!S.call || S.call.state !== 'ringing') return null; const id = S.call.scriptId; S.call = null; banner.classList.remove('on'); render(); return id; },
    toggle() { if (S.open) close(); else if (S.call) { banner.classList.remove('on'); setOpen(true); } else { open(); if (S.lastThread && S.unlocked && banner.classList.contains('on')) { S.stack = [{ s: 'home' }, { s: 'chats' }]; go('chat', { id: S.lastThread }); } } },
    open, close, ring, key, update, render,
    openManner() { open(); unlock(() => { S.stack = [{ s: 'home' }]; go('manner'); }); },
    setLive(text) { S.liveText = text || ''; },
    media,                                                                  // (verification hooks: what's playing, stats)
  };
}
