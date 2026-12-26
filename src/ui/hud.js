// DOM overlay: entry card, prompt, toasts. Deliberately tiny. One language at a time (ui/i18n.js):
// pass { zh, en } pairs; the chosen one is shown.
import { t, tr, getLang, onLang, applyStatic } from './i18n.js';
import { createLinSubtitles } from './linSubtitles.js';
import { menuOpen } from './menu.js';
const $ = (id) => document.getElementById(id);

export function createHud() {
  let toastTimer = 0, thoughtTimer = 0, cardTimer = 0, lastSubKey = '', lastObjKey = '', lastStep = null, isReady = false;
  let missionStep = null, questStep = null;
  const linSubtitles = createLinSubtitles();
  applyStatic();
  let placeTime = null;
  const placeSub = () => { if (placeTime) document.querySelector('#place [data-t="placeSub"], #place .kicker span:last-child').textContent = `${t('month')} · ${placeTime}`; };
  onLang(() => {                                       // the language changed: redraw what's on screen
    placeSub();
    if (isReady) $('begin').textContent = t('begin');
    lastSubKey = ''; if (lastStep) { lastObjKey = ''; hud.objective(lastStep); }
  });
  // ---- one thing at a time: the titles (the chapter, the place, the quest and achievement banners) go
  // through a queue, each up only once the one before has dissolved; while it runs (and through the opening)
  // the toasts and the phone's banners wait and the quest panel and minimap stay out of the way ----
  let opening = false, busy = false, startAt = 0, talking = false;
  const queue = [], held = [];
  const GAP = 500;
  function pump() {
    if (busy || talking || performance.now() < startAt) return;
    if (!queue.length) {
      if (opening) { opening = false; document.body.classList.remove('opening'); setTimeout(release, 1400); }
      else release();
      return;
    }
    queue.sort((a, b) => a.prio - b.prio || a.n - b.n);
    const it = queue.shift(); busy = true; document.body.classList.add('titling');
    it.show();
    setTimeout(() => {
      it.hide();
      if (talking) queue.unshift(it);
      setTimeout(() => { busy = false; document.body.classList.remove('titling'); pump(); }, (it.fade || 1600) + GAP);
    }, it.dur);
  }
  function release() { while (!busy && !opening && !queue.length && held.length) held.shift()(); }
  function timeThought() {
    clearTimeout(thoughtTimer);
    if (!talking) thoughtTimer = setTimeout(() => $('thought').classList.remove('on'), 9000);
  }
  let seqN = 0;
  setInterval(pump, 250);
  const quiet = () => busy || opening || queue.length > 0;
  const hud = {
    // a title on the queue: { show(), hide(), dur (ms up), fade (ms to dissolve), prio (lower first) }
    present(it) { queue.push({ prio: 5, fade: 1600, ...it, n: seqN++ }); pump(); },
    get quiet() { return !quiet(); },
    // something that should wait for the titles to finish (a toast, a phone banner)
    whenQuiet(fn) { if (!quiet()) fn(); else held.push(fn); },
    ready(time) { if (time && $('entry-time')) $('entry-time').textContent = time; const b = $('begin'); isReady = true; b.disabled = false; b.removeAttribute('data-t'); b.textContent = t('begin'); if (!menuOpen() && document.activeElement === document.body) b.focus({ preventScroll: true }); },
    fail(err) { $('begin').removeAttribute('data-t'); $('begin').textContent = t('failed'); console.error(err); },
    begin(time) {
      placeTime = time || null; placeSub();
      $('entry').inert = true; $('entry').classList.add('leaving'); $('hud').classList.remove('hidden');
      setTimeout(() => $('entry').classList.add('hidden'), 1500);
      // the opening, one title at a time: the chapter (world/yearWorld.js, centred) first, then the place
      // name and the quest banner once it has dissolved
      // (the quest panel, the minimap, the phone's banners and the toasts wait for the end: one thing at a time)
      document.body.classList.add('opening'); opening = true;
      startAt = performance.now() + 2200;                 // (the entry fades; the chapter title has time to be queued: it goes first)
      hud.present({ prio: 1, dur: 4200, fade: 1600, show: () => $('place').classList.add('on'), hide: () => $('place').classList.remove('on') });
      setTimeout(() => $('keys').classList.add('faded'), 14000);
    },
    show(id, on) { $(id).classList.toggle('hidden', !on); },
    // prompt(on, { target, action }) - the one thing E will do, and to what
    prompt(on, text) {
      if (on && text) {
        const t = typeof text === 'string' ? { target: '', action: text } : text;
        $('prompt-target').textContent = t.target || ''; $('prompt-text').textContent = t.action;
        $('prompt-key').textContent = t.key || 'E';
        // someone you could also talk to (T), alongside what E does
        const tk = $('prompt-talk'); if (tk) { tk.style.display = t.talk ? '' : 'none'; if (t.talk) tk.querySelector('span').textContent = `${getLang() === 'zh' ? '聊天' : 'Talk'} · ${t.talk}`; }
      }
      $('prompt').classList.toggle('on', !!on); $('reticle').classList.toggle('on', !!on);
    },
    // bark({ speaker, text, gloss, lang }): someone nearby says something in passing
    bark({ speaker = '', text = '', gloss = null, lang = 'zh', seconds = 3.2, voice = true, at = null, who = null, rate = 1, sex = null } = {}) {
      // and said aloud, in the speaker's own recorded voice (engine/voice.js), unless the caller voices it
      if (voice && this.voice && lang !== 'wuu') this.voice.say({ zh: typeof text === 'object' ? text.zh : text, en: typeof text === 'object' ? text.en : text, who: who || (typeof speaker === 'object' ? speaker.zh : speaker), at, rate, sex, noSynth: true });
      const el = $('bark');
      // speaker / text / gloss may be { zh, en } pairs. Shanghainese: Chinese readers get the words
      // and a Mandarin gloss; English readers get the English, marked as said in Shanghainese.
      const zhUI = getLang() === 'zh';
      $('bark-who').textContent = lang === 'wuu' ? `${tr(speaker)} · ${t('shanghainese')}` : tr(speaker);
      $('bark-text').textContent = tr(text);
      $('bark-gloss').textContent = zhUI && gloss ? `（${gloss}）` : '';
      el.classList.add('on');
      clearTimeout(this._barkTimer); this._barkTimer = setTimeout(() => el.classList.remove('on'), seconds * 1000);
    },
    // a milestone: a banner across the top, once
    achievement(text, kicker = null) {
      if (!this._direct) { hud.present({ prio: 2, dur: 3800, fade: 700, show: () => { this._direct = true; hud.achievement(text, kicker); this._direct = false; }, hide: () => { const e = document.getElementById('achv'); if (e) e.classList.remove('on'); } }); return; }
      let el = document.getElementById('achv'); if (!el) { el = document.createElement('div'); el.id = 'achv'; document.body.appendChild(el); }
      el.innerHTML = `<small></small><b></b>`; el.querySelector('small').textContent = kicker || (getLang() === 'zh' ? '成就解锁' : 'Achievement unlocked'); el.querySelector('b').textContent = text;
      el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
      clearTimeout(this._achvT); this._achvT = setTimeout(() => el.classList.remove('on'), 4200);
      this.audio && this.audio.cue && this.audio.cue('chime', 0, 1);
    },
    // stamina: a slim bar at the bottom while you run or recover; gone when it's full again
    stamina(level, show, out = false) {
      let el = document.getElementById('stamina');
      if (!el) { el = document.createElement('div'); el.id = 'stamina'; el.innerHTML = '<i></i>'; document.body.appendChild(el); }
      const k = Math.round(Math.max(0, Math.min(1, level)) * 200) / 200;
      if (k !== this._stK) { this._stK = k; el.firstChild.style.transform = `scaleX(${k})`; }
      el.classList.toggle('on', !!show); el.classList.toggle('low', k < 0.25 && !out); el.classList.toggle('out', !!out);
    },
    toast(text, seconds = 2.5) {
      if (quiet()) { held.push(() => hud.toast(text, seconds)); return; }
      const el = $('toast'); el.textContent = tr(text); el.classList.add('on');
      clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('on'), seconds * 1000);
    },
    thought(zh, en) {
      const el = $('thought'); el.textContent = getLang() === 'zh' ? zh : en; el.classList.add('on');
      timeThought();
    },
    subtitle(on, { speaker = '', text = '', source = '', interacting = false, showText = true, choices = null, linId = null, linCue = null } = {}) {
      // Update only the visible phrase between changes to the full line.
      if (on) linSubtitles(interacting && getLang() === 'zh' ? linId : null, showText ? text : '', linCue);
      const key = `${!!on}|${!!interacting}|${!!showText}|${choices ? choices.index : '-'}|${speaker}|${source}|${text}`;
      if (key === lastSubKey) return;
      lastSubKey = key;
      const el = $('subtitle');
      el.classList.toggle('on', !!on);
      $('hud').classList.toggle('sub-on', !!on);                 // the thought line moves up out of its way
      if (talking !== !!interacting) {
        talking = !!interacting;
        $('hud').classList.toggle('in-dialogue', talking);
        if ($('thought').classList.contains('on')) timeThought();
        if (!talking) pump();
      }
      el.classList.toggle('interacting', !!interacting);
      if (!on) return;
      if ($('sub-speaker').textContent !== speaker) $('sub-speaker').textContent = speaker;
      if ($('sub-source').textContent !== source) $('sub-source').textContent = source;
      const textEl = $('sub-text');
      // Preserve the decorated line and its running highlight as the answer changes.
      const line = showText ? text : '';
      if (textEl.textContent !== line) textEl.textContent = line;
      textEl.classList.toggle('hidden', !showText || !text);
      const opts = $('sub-options'), choosing = !!(interacting && choices);
      $('sub-exit').classList.toggle('hidden', !interacting || choosing);
      opts.classList.toggle('hidden', !choosing);
      if (!choosing) delete opts.dataset.sig;
      if (choosing) {
        // moving between answers only moves the light: the rows stay (their entrance doesn't replay)
        const sig = choices.options.map((o) => tr(o)).join('\u0001');
        if (opts.dataset.sig === sig) { [...opts.querySelectorAll('.opt')].forEach((r, i) => r.classList.toggle('sel', i === choices.index)); return; }
        opts.dataset.sig = sig;
        opts.replaceChildren(...choices.options.map((o, i) => {
          const row = document.createElement('div'); row.className = `opt${i === choices.index ? ' sel' : ''}`;
          row.innerHTML = `<span class="mk">${i + 1}</span> ${tr(o)}`; return row;
        }));
        const hint = document.createElement('div'); hint.className = 'opt-hint';
        hint.innerHTML = `<kbd>W</kbd>/<kbd>S</kbd> ${t('choose')} &nbsp; <kbd>E</kbd> ${t('confirm')}`;
        opts.append(hint);
      }
    },
    // Mission One objective panel. step: { zh, en, hint } or null to hide.
    // the tracked quest's next step: shown whenever Mission One isn't showing its own
    questObjective(step) { questStep = step; if (!missionStep) this.objective(null, true); },
    objective(step, fromQuest = false) {
      if (!fromQuest) missionStep = step;
      step = missionStep || questStep || null;
      lastStep = step;
      const key = step ? `${getLang()}|${step.zh}|${step.en}|${step.hint || ''}` : '';
      if (key === lastObjKey) return;
      const el = $('objective'), wasOn = !!lastObjKey;
      lastObjKey = key;
      el.classList.toggle('hidden', !step);
      if (!step) return;
      const head = $('objective').querySelector('.m-head');
      if (head) { const quest = step === questStep && !missionStep; head.querySelector('.m-num').textContent = quest ? (getLang() === 'zh' ? '任务' : 'Quest') : t('m1Num'); head.querySelector('.m-title').textContent = quest ? tr(step.title || { zh: '', en: '' }) : t('m1Title'); }
      $('m-step').textContent = tr(step);
      const h = $('m-hint'); h.classList.toggle('hidden', !step.hint); h.innerHTML = tr(step.hint) || '';
      if (wasOn) { el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse'); }   // new step: brief flash
    },
    missionCard(outcome, seconds = 7) {
      const el = $('mission-card');
      clearTimeout(cardTimer);
      if (!outcome) { el.classList.remove('on'); return; }
      $('mc-outcome').textContent = tr(outcome); el.classList.add('on');
      cardTimer = setTimeout(() => el.classList.remove('on'), seconds * 1000);
    },
    clearThought() { clearTimeout(thoughtTimer); $('thought').classList.remove('on'); },
  };
  return hud;
}
