// Saves (the pause menu): three slots. Your life autosaves to the slot you're playing; here you can
// copy it into another slot, load a slot (the game restarts in it), export a slot to a file and
// import one back (any slot). Stored in this browser's localStorage, as before (slot 1 is the old save).
import { getLang } from './i18n.js';
import { bindMenu } from './menu.js';

const T = (zh, en) => (getLang() === 'zh' ? zh : en);
export const SLOTS = [1, 2, 3];
export const slotKey = (n) => (n === 1 ? 'bund-life-v1' : `bund-life-v1:slot${n}`);
export function currentSlot() { try { const n = +localStorage.getItem('bund-slot'); return SLOTS.includes(n) ? n : 1; } catch { return 1; } }
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// A missing slot is a deliberate new game. Only recover a backup when
// there is a primary save but it cannot be read.
export function readSlot(n, deserialize) {
  const key = slotKey(n);
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return { life: null, damaged: false };
    const life = deserialize(raw) || deserialize(localStorage.getItem(key + ':backup'));
    return { life, damaged: !life, raw };
  } catch { return { life: null, damaged: true }; }
}

export function createSaves({ playingSlot = currentSlot(), damaged = false, initialRaw, getLife, serialize, deserialize, describe, onLoad }) {
  const root = document.createElement('div'); root.id = 'saves'; root.className = 'hidden'; root.setAttribute('role', 'dialog');
  document.body.appendChild(root);
  const file = document.createElement('input'); file.type = 'file'; file.accept = '.json,application/json'; file.style.display = 'none'; document.body.appendChild(file);
  let importTo = null, note = '', switching = false, failed = damaged, conflict = false;
  const read = (n, suffix = '') => { try { return localStorage.getItem(slotKey(n) + suffix); } catch { return null; } };
  // Compare against the exact primary we loaded, including when we recovered a backup: if another
  // tab or window has written the slot since, this session stops saving over it.
  let expected = initialRaw === undefined ? read(playingSlot) : initialRaw;
  const meta = (n) => { try { return JSON.parse(localStorage.getItem(`${slotKey(n)}:meta`) || '{}'); } catch { return {}; } };
  const damagedNote = () => T(`存档 ${playingSlot} 无法读取，已原样保留，本局不会覆盖它。可以导出它，或读取/导入别的存档。`, `Slot ${playingSlot} couldn't be read. It is kept as it was and this game won't save over it. You can export it, or load or import another save.`);
  const failure = () => (conflict
    ? T(`存档 ${playingSlot} 已在别的标签页或窗口里改动，本局不会覆盖它。请导出当前进度。`, `Slot ${playingSlot} was changed in another tab or window, so this game won't save over it. Export your progress to keep it.`)
    : T('保存失败，请检查浏览器存储空间或导出当前进度。', 'Save failed. Check browser storage or export your progress.'));
  function unchanged() { return localStorage.getItem(slotKey(playingSlot)) === expected; }
  // New game from the title: a readable save moves to the backup, then the slot is emptied.
  function resetCurrent() {
    if (switching) return false;
    const key = slotKey(playingSlot);
    try {
      if (!unchanged()) return false;
      if (expected && deserialize(expected)) localStorage.setItem(key + ':backup', expected);
      localStorage.removeItem(key);
    } catch { return false; }
    switching = true;
    try { localStorage.removeItem(key + ':meta'); } catch { /* optional */ }
    onLoad(playingSlot);
    return true;
  }
  function write(n, text, backup = false) {
    const key = slotKey(n);
    if (backup) {
      const old = localStorage.getItem(key);
      if (old && deserialize(old)) localStorage.setItem(key + ':backup', old);
    }
    localStorage.setItem(key, text);
    // The save already succeeded even if there is no room for its timestamp.
    try { localStorage.setItem(key + ':meta', JSON.stringify({ savedAt: Date.now() })); } catch { /* optional */ }
  }
  function autosave() {
    if (switching) return true;
    if (damaged) return false;
    try {
      const text = serialize(getLife());
      if (!deserialize(text)) { failed = true; return false; }
      if (!unchanged()) { failed = conflict = true; return false; }
      if (text !== expected) write(playingSlot, text);
      expected = text;
      failed = false;
    }
    catch { failed = true; }
    return !failed;
  }
  function warn(message) { note = message; render(); return false; }
  function select(n) {
    try { localStorage.setItem('bund-slot', String(n)); }
    catch { return warn(T('无法切换存档。', 'Could not switch slots.')); }
    switching = true;
    onLoad(n);
    return true;
  }
  function importText(n, text) {
    if (switching || !SLOTS.includes(n)) return false;
    const L = deserialize(text);
    if (!L) return warn(T('存档无效，原进度已保留。', 'Invalid save. Your progress was kept.'));
    try { describe(L); }
    catch { return warn(T('无法读取此存档。', 'Unreadable save.')); }
    try { write(n, text, true); }
    catch { return warn(failure()); }
    if (n === playingSlot) {
      switching = true; // block late saves from this session until navigation completes
      onLoad(n);
    } else {
      note = T(`已存到存档 ${n}。`, `Saved to slot ${n}.`);
      render();
    }
    return true;
  }
  // Export a slot to a file. The playing slot is the live game, unless its stored save couldn't be
  // read: then the stored text goes out as it is. `current` always takes the live game (the recovery screen).
  function download(n, { backup = false, current = false } = {}) {
    try {
      const live = current || (!backup && n === playingSlot && !damaged);
      const raw = backup ? read(n, ':backup') : live ? serialize(getLife()) : read(n);
      if (!raw) return false;
      const L = deserialize(raw);
      if (live && !L) return false;   // a live game that wouldn't load back isn't offered as a save
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
      a.download = `returning-tide-slot${n}${backup ? '-backup' : ''}-day${L ? L.clock.day : 0}.json`;
      document.body.appendChild(a);
      try { a.click(); }
      finally { a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
      return true;
    } catch { return false; }
  }
  function render() {
    const cur = playingSlot;
    const rows = SLOTS.map((n) => {
      const raw = read(n), L = raw ? deserialize(raw) : null, m = meta(n) || {};
      let d = raw ? T('存档损坏', 'Damaged save') : null;
      try { if (L) d = describe(L); } catch { /* keep the other slots accessible */ }
      const when = m.savedAt ? new Date(m.savedAt).toLocaleString(getLang() === 'zh' ? 'zh-CN' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '';
      return `<div class="slot${n === cur ? ' cur' : ''}"><div class="sl-h"><b>${T(`存档 ${n}`, `Slot ${n}`)}</b>${n === cur ? `<span class="tag">${T('正在玩', 'playing')}</span>` : ''}</div>
        <div class="sl-d">${d ? esc(d) : `<i>${T('空', 'Empty')}</i>`}${when ? `<small>${esc(T(`保存于 ${when}`, `Saved ${when}`))}</small>` : ''}</div>
        <div class="sl-a">${n !== cur ? `<button class="mbtn" data-a="copy" data-n="${n}">${T('存到这里', 'Save here')}</button>` : ''}${L && n !== cur ? `<button class="mbtn primary" data-a="load" data-n="${n}">${T('读取', 'Load')}</button>` : ''}
        ${read(n, ':backup') ? `<button class="mbtn" data-a="backup" data-n="${n}">${T('导出备份', 'Export backup')}</button>` : ''}
        ${L || n === cur ? `<button class="mbtn" data-a="export" data-n="${n}">${T('导出', 'Export')}</button>` : ''}<button class="mbtn" data-a="import" data-n="${n}">${T('导入…', 'Import…')}</button></div></div>`;
    }).join('');
    root.innerHTML = `<div class="panel"><div class="ph"><span>${T('存档', 'Saves')}</span><button class="x" data-a="close" aria-label="close">✕</button></div>
      ${rows}<p class="sv-note">${esc(note || (damaged && damagedNote()) || (failed && failure()) || T('游戏会自动存到你正在玩的存档。读取别的存档会重新开始游戏。', 'The game saves itself to the slot you\'re playing. Loading another slot restarts the game in it.'))}</p></div>`;
  }
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) { if (e.target === root) api.close(); return; }
    const n = +b.dataset.n;
    if (b.dataset.a === 'close') { api.close(); return; }
    if (b.dataset.a === 'copy') {
      try { importText(n, serialize(getLife())); } catch { warn(failure()); }
      return;
    }
    if (b.dataset.a === 'load') { select(n); return; }
    if (b.dataset.a === 'export' || b.dataset.a === 'backup') {
      if (!download(n, { backup: b.dataset.a === 'backup' })) return warn(T('导出失败，存档无法读取。', 'Export failed. Could not read the save.'));
      note = T(`存档 ${n} 已导出。`, `Slot ${n} exported.`); render(); return;
    }
    if (b.dataset.a === 'import') { importTo = n; file.value = ''; file.click(); }
  });
  file.addEventListener('change', async () => {
    const f = file.files && file.files[0]; if (!f || !importTo) return;
    const n = importTo;
    let text;
    try { text = await f.text(); }
    catch { warn(T('无法读取文件。', 'Could not read file.')); return; }
    importText(n, text);
  });
  const menu = bindMenu(root);
  const api = {
    get isOpen() { return !root.classList.contains('hidden'); },
    get damaged() { return damaged; },   // the playing slot couldn't be read: it is kept as it was, and not autosaved over
    get conflict() { return conflict; },   // another tab or window wrote the playing slot: not autosaved over either
    open(trigger) { note = ''; render(); menu.open(trigger); },
    close: menu.close,
    autosave, importText, resetCurrent, exportCurrent: () => download(playingSlot, { current: true }),
  };
  return api;
}
