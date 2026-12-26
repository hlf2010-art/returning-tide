// The spoken word, in the 潮线 (tide line) language of the phone and the title (ui/dialogue.css).
// Whatever writes a line into a dialogue box (hud.subtitle, sceneTalk, rides, the shops), this
// watches the box and choreographs it:
//   - the new line floats at the surface and lights up word by word, at about the pace it's spoken;
//   - the line before it sinks under the tide line and dims, then is gone;
//   - your own lines (speaker 你 / You) are in jade, everyone else's in paper-white.
// It only decorates: the text stays the element's own textContent, so callers read and write as before.
const BOXES = [
  { box: '#subtitle', text: '#sub-text', who: '#sub-speaker' },
  { box: '#ride-sub', text: '.tx', who: '.sp' },
];
const MAX_SUNK = 2;
const ME = new Set(['你', 'You', 'you']);
const isZh = (s) => /[㐀-鿿]/.test(s);
// about how long it takes to say: matches sceneTalk's pacing, a touch quicker so the light leads the voice
const secs = (s) => Math.max(0.6, Math.min(6.5, s.length * (isZh(s) ? 0.14 : 0.05)));

function watch({ box, text, who }) {
  const B = document.querySelector(box); if (!B) return;
  const T = B.querySelector(text), W = B.querySelector(who); if (!T) return;
  let last = '', lastWho = '', busy = false;
  const sunkWrap = document.createElement('div'); sunkWrap.className = 'tide-sunk'; sunkWrap.setAttribute('aria-hidden', 'true');
  B.appendChild(sunkWrap);

  const sink = (whoTxt, txt) => {
    const d = document.createElement('div');
    d.className = `sunk${ME.has(whoTxt) ? ' me' : ''}`;
    d.innerHTML = '<b></b><span></span>';
    d.firstChild.textContent = whoTxt; d.lastChild.textContent = txt;
    sunkWrap.prepend(d);
    while (sunkWrap.children.length > MAX_SUNK) sunkWrap.lastChild.remove();
    [...sunkWrap.children].forEach((c, i) => { c.style.setProperty('--age', i); });
  };
  const decorate = () => {
    if (busy) return;
    const txt = T.textContent, whoTxt = W ? W.textContent : '';
    // Toggling subtitles or language twice in one frame can restore the
    // same text as a bare node. Keep an existing highlight, not a missing one.
    if (txt === last && whoTxt === lastWho && (!txt || T.firstElementChild?.classList.contains('w'))) return;
    if (last && txt !== last) sink(lastWho, last);
    last = txt; lastWho = whoTxt;
    B.classList.toggle('me', ME.has(whoTxt));
    if (!txt) return;
    busy = true;
    const s = document.createElement('span'); s.className = 'w'; s.textContent = txt;
    s.style.setProperty('--say', `${secs(txt).toFixed(2)}s`);
    T.replaceChildren(s);
    busy = false;
  };
  new MutationObserver(decorate).observe(T, { childList: true, characterData: true, subtree: true });
  if (W) new MutationObserver(() => { B.classList.toggle('me', ME.has(W.textContent)); }).observe(W, { childList: true, characterData: true, subtree: true });
  // the box closes: the river forgets
  new MutationObserver(() => {
    if (!B.classList.contains('on')) { sunkWrap.replaceChildren(); last = ''; lastWho = ''; }
  }).observe(B, { attributes: true, attributeFilter: ['class'] });
  decorate();
}

export function initDialogue() {
  for (const b of BOXES) watch(b);
}
