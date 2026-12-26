import assert from 'node:assert/strict';
import { T } from '../src/world/text.js';
import { LIN_VISEMES } from '../src/engine/linVisemes.js';
import { voiceKey } from '../src/engine/voice.js';
import { createLinSubtitles, linPhrases, linPhraseAt } from '../src/ui/linSubtitles.js';

const lines = [...T.dialogue.exchanges.flatMap(e => e.lines), ...T.dialogue.greetings, ...Object.values(T.mission.lines)]
  .filter(line => line.speaker === 'lin');
assert.equal(lines.length, 17);
for (const { id, text } of lines) {
  const phrases = linPhrases(text);
  const markers = LIN_VISEMES[voiceKey('zh', text)];
  assert.equal(phrases.map(p => p.text).join(''), text, id);
  assert.equal(phrases[0].at, 0);
  for (let i = 0; i < phrases.length; i++) {
    const p = phrases[i];
    assert.ok(p.text.length <= 19, id);
    assert.equal(linPhraseAt(phrases, id, { id, elapsed: p.at }), p.text);
    if (i) {
      assert.ok(p.at > phrases[i - 1].at && p.at < markers.at(-1)[0], id);
      assert.equal(linPhraseAt(phrases, id, { id, elapsed: p.at - .001 }), phrases[i - 1].text);
    }
  }
}
console.log('PASS  All 17 Mandarin transcripts, including punctuation, follow the recorded syllables');

const { offer, opened, sealed } = T.mission.lines;
const beats = linPhrases(offer.text);
assert.equal(beats.length, 6);
const sample = elapsed => linPhraseAt(beats, offer.id, { id: offer.id, elapsed });
assert.equal(sample(0), '你也在打听老周？');
assert.equal(sample(40), '你能帮我跑一趟吗？');
assert.equal(sample(beats[2].at), '就再没人见过他。');
assert.equal(sample(NaN), '');
assert.equal(linPhraseAt(beats, offer.id, { id: opened.id, elapsed: 3 }), '');
assert.equal(linPhraseAt(beats, offer.id, null), '');
assert.deepEqual(linPhrases('其他人的台词。'), []);
assert.deepEqual(linPhrases(sealed.text, []), []);
const changed = LIN_VISEMES[voiceKey('zh', offer.text)].map(([t, jaw, round]) => [t * 1.3, jaw, round]);
assert.ok(linPhrases(offer.text, changed).at(-1).at > beats.at(-1).at + 1);
console.log('PASS  Backward seek, dropped frames, new take, missing cue and interruption');

// The visual layer may change only its own text. The original accessible
// transcript and answer elements are deliberately not writable here.
let visual, writes = 0, active = false, content = '';
const parentElement = { classList: { toggle(name, on) { assert.equal(name, 'lin-caption'); active = on; } } };
const transcript = { after(el) { assert.ok(!visual); visual = el; el.parentElement = parentElement; } };
const original = globalThis.document;
try {
  globalThis.document = {
    getElementById(id) { assert.equal(id, 'sub-text'); return transcript; },
    createElement() { return {
      setAttribute(k, v) { assert.equal(k, 'aria-hidden'); assert.equal(v, 'true'); },
      set textContent(v) { content = v; writes++; },
      get textContent() { return content; },
    }; },
  };
  const show = createLinSubtitles();
  show(null, offer.text, null);
  assert.equal(visual, undefined);
  const cue = { id: offer.id, elapsed: .3 };
  show(offer.id, offer.text, cue);
  assert.ok(active);
  assert.equal(content, beats[0].text);
  for (let i = 0; i < 80; i++) show(offer.id, offer.text, cue);
  assert.equal(writes, 1, 'paused playback must not rewrite subtitles');
  cue.elapsed = beats[3].at;
  show(offer.id, offer.text, cue);
  assert.equal(content, beats[3].text);
  show(offer.id, '', cue);
  assert.equal(content, '', 'subtitles disabled');
  show(offer.id, offer.text, cue);
  assert.equal(content, beats[3].text);
  show(offer.id, offer.text, null);
  assert.equal(content, '', 'mute or completion must reveal full transcript');
  show(opened.id, opened.text, cue);
  assert.equal(content, '', 'stale recording cannot caption a different line');
  show(opened.id, opened.text, { id: opened.id, elapsed: 0 });
  assert.equal(content, '封条破了。……');
  show(null, opened.en, null);
  assert.ok(!active && !content, 'English or distant dialogue regains original layout');
} finally {
  if (original === undefined) delete globalThis.document;
  else globalThis.document = original;
}
console.log('PASS  Changing the measured phrase preserves the live transcript and controls');
