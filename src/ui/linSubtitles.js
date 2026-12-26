// The Chinese recording has one non-zero viseme per spoken syllable. Reuse its
// clock so a new take, an interrupted line or a dropped frame needs no timer.
import { LIN_VISEMES } from '../engine/linVisemes.js';
import { voiceKey } from '../engine/voice.js';

export function linPhrases(text, points = LIN_VISEMES[voiceKey('zh', text)]) {
  if (!Array.isArray(points)) return [];
  const peaks = points.filter(([, jaw, round]) => jaw || round);
  const count = s => s.match(/[㐀-鿿]/g)?.length ?? 0;
  const extra = peaks.length - count(text);
  // The old after-opened recording inserts a spoken 啊 at the question.
  // Keep the authored words intact and consume that marker only if present.
  if (extra && !(extra === 1 && text.startsWith('还在这儿？'))) return [];
  const chunks = text.match(/[^，。！？…]+[，。！？…]*/g);
  if (!chunks || chunks.join('') !== text) return [];
  const phrases = [];
  let index = 0;
  for (const part of chunks) {
    const peak = peaks[index]?.[0];
    if (!Number.isFinite(peak)) return [];
    // The vowel is measured after the onset. Hold the previous words through
    // the silence and reveal the next phrase just before its first consonant.
    const at = index ? Math.max(peak - .19, (peak + peaks[index - 1][0]) / 2) : 0;
    // Don't flash an entire subtitle for a short connecting phrase.
    const prior = phrases.at(-1);
    if (prior && at - prior.at < 1.05 && prior.text.endsWith('，')) prior.text += part;
    else phrases.push({ at, text: part });
    index += count(part) + (index ? 0 : extra);
  }
  return phrases;
}

export function linPhraseAt(phrases, id, cue) {
  if (!id || cue?.id !== id || !Number.isFinite(cue.elapsed)) return '';
  for (let i = phrases.length - 1; i >= 0; i--) {
    if (cue.elapsed >= phrases[i].at) return phrases[i].text;
  }
  return '';
}

// Keep #sub-text as a single unbroken, accessible transcript. Only the visual
// copy changes, so the aria-live region never re-announces the speaker,
// answers or earlier words as time advances.
export function createLinSubtitles() {
  let visual, previousText, phrases = [], active = false, shown = '';
  return (id, text, cue) => {
    if (!id && !active) return;
    if (!visual) {
      visual = document.createElement('div');
      visual.id = 'lin-phrase';
      visual.setAttribute('aria-hidden', 'true');
      document.getElementById('sub-text').after(visual);
    }
    if (active !== !!id) {
      active = !!id;
      visual.parentElement.classList.toggle('lin-caption', active);
    }
    if (id && text && previousText !== text) {
      previousText = text;
      phrases = linPhrases(text);
    }
    // Silence, a missing recording or end of playback restores the full
    // script, so the player can reread the request before choosing.
    const next = id && text ? linPhraseAt(phrases, id, cue) : '';
    if (shown !== next) visual.textContent = shown = next;
  };
}
