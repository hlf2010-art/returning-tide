// Run directly or as part of dialogue.test.mjs. Exercise both playback paths
// with the actual script and manifest. No browser, sound device or network.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { T } from '../src/world/text.js';
import { BARKS } from '../src/world/barks.js';
import { createVoice, voiceKey } from '../src/engine/voice.js';
import { createDialogueAudio } from '../src/engine/dialogueAudio.js';
import { LIN_VISEMES } from '../src/engine/linVisemes.js';

const dir = new URL('../public/voice/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('manifest.json', dir)));
const lines = [...T.dialogue.exchanges.flatMap(e => e.lines), ...T.dialogue.greetings, ...Object.values(T.mission.lines)]
  .filter(l => l.speaker === 'lin');
const barks = Object.values(BARKS.lin).flat();
const key = t => voiceKey('zh', t);
const linUrl = t => './voice/lin-zh/' + key(t) + '.mp3';
const stock = (t, lang = 'zh') => './voice/' + manifest.clips[voiceKey(lang, t)][0];
const files = [...lines.map(l => l.text), ...barks.map(b => b.t)].map(t => key(t) + '.mp3');
assert.equal(lines.length, 17);
assert.equal(barks.length, 4);
assert.deepEqual(readdirSync(new URL('lin-zh/', dir)).filter(f => f.endsWith('.mp3')).sort(), files.sort());
for (const f of files) {
  assert.equal(manifest.clips[f.slice(0, -4)][0], f);
  assert.ok(statSync(new URL(f, dir)).size && statSync(new URL('lin-zh/' + f, dir)).size);
}
console.log('PASS  all 17 Lin dialogue and 4 bump tracks have distinct paths and intact stock alternatives');
// A missing track uses the old analyser. Validate the generated tracks that
// are actually shipped, in addition to the timing fixture below.
assert.equal(Object.keys(LIN_VISEMES).length,files.length,'All 21 Mandarin lines need their own mouth cues');
for (const [id, track] of Object.entries(LIN_VISEMES)) {
  assert.ok(files.includes(id + '.mp3'), 'Unknown Lin performance: ' + id);
  assert.ok(Array.isArray(track) && track.length, 'Empty Lin performance: ' + id);
  let previous = 0;
  for (const [t, jaw, round] of track) {
    assert.ok(Number.isFinite(t) && t >= previous, 'Unsorted Lin performance: ' + id);
    assert.ok([jaw, round].every(v => Number.isFinite(v) && v >= 0 && v <= 1), 'Invalid mouth cue: ' + id);
    previous = t;
  }
}
console.log('INFO  Lin performances with authored timing:', Object.keys(LIN_VISEMES).length);

const nativeFetch = globalThis.fetch;
const decoded = () => new Promise(resolve => setImmediate(resolve));
const starts = [], requests = [];
const failed = new Set();
const node = () => ({ connect: n => n, disconnect() {}, setPosition() {} });
const ctx = {
  currentTime: 5,
  createBufferSource: () => ({ ...node(), playbackRate: { value: 1 }, start() { starts.push(this); }, stop() {} }),
  createGain: () => ({ ...node(), gain: {} }),
  createPanner: node,
  decodeAudioData: async url => ({ url, duration: url.includes('/lin-zh/') ? 9.125 : 4.25 }),
};
const audio = { getContext: () => ctx, getMaster: node, getVoiceBus: node, onMute: () => () => {} };
globalThis.fetch = async url => {
  if (url === './voice/manifest.json') return { ok: true, json: async () => manifest };
  requests.push(url);
  return { ok: !failed.has(url), status: 404, arrayBuffer: async () => url };
};
let dialogue;
try {
  const voice = createVoice({ audio, getLang: () => 'en' });
  const { clipFor } = voice;
  // The first Lin utterance works even before the asynchronous manifest resolves.
  assert.equal(clipFor(lines[0]), linUrl(lines[0].text));
  await decoded();
  assert.ok(voice.stats.loaded);
  for (const l of lines) {
    assert.equal(clipFor(l), linUrl(l.text));
    assert.equal(voice.clipUrl('zh', l.text), stock(l.text));
    assert.equal(clipFor({ ...l, speaker: 'su' }), stock(l.text));
  }
  const su = T.dialogue.exchanges[0].lines[0];
  assert.equal(clipFor(su), stock(su.text));
  assert.equal(clipFor({ ...su, speaker: 'lin' }), stock(su.text));
  assert.equal(clipFor({ speaker: 'lin', text: '临时生成的新句子' }), null);
  console.log('PASS  Lin routing is scoped to authored Chinese lines, preserving Su, live speech and anonymous lookups');

  dialogue = createDialogueAudio({ audio, clipFor, getSpeakerPosition: () => null });
  const durations = [];
  const speak = async l => {
    const old = starts.length;
    dialogue.playLine(l, { onRecordedStart: s => durations.push(s) });
    await decoded();
    assert.equal(starts.length, old + 1);
    return starts.at(-1).buffer.url;
  };
  for (const l of lines) assert.equal(await speak(l), linUrl(l.text));
  assert.deepEqual(durations, Array(lines.length).fill(9.125));
  const greeting = lines[6];
  const viaSay = await voice.say({ who: 'lin', zh: greeting.text, en: greeting.en });
  assert.equal(viaSay.src.buffer.url, linUrl(greeting.text));
  console.log('PASS  positional conversation follows the decoded Lin duration and say() agrees on the Chinese take');

  const bump = b => voice.say({ who: 'bump:lin', zh: b.t, en: b.en, sex: 'm', rate: .93, at: [0, 1.6, 0] });
  for (const b of barks) {
    const handle = await bump(b);
    assert.equal(handle.src.buffer.url, linUrl(b.t));
    assert.equal(handle.src.playbackRate.value, 1);
    assert.ok(handle.pan);
  }
  const other = await voice.say({ who: 'bump:su', zh: barks[0].t, rate: .93 });
  assert.equal(other.src.buffer.url, stock(barks[0].t));
  assert.equal(other.src.playbackRate.value, .93);
  voice.setMode('dubbed');
  for (const l of lines) assert.equal(clipFor(l), stock(l.en, 'en'));
  const dub = await bump(barks[0]);
  assert.equal(dub.src.buffer.url, stock(barks[0].en, 'en'));
  assert.equal(dub.src.playbackRate.value, .93);
  assert.equal(await speak(greeting), stock(greeting.en, 'en'));
  assert.equal(durations.at(-1), 4.25);
  console.log('PASS  the four Chinese bump takes retain Lin’s pitch and positioning, with English and other NPCs unchanged');

  // Simulate a partial deployment. Failed custom tracks keep the original route,
  // with the actual fallback buffer duration, even before the manifest arrives.
  voice.stopAll();
  dialogue.dispose();
  const retry = createVoice({ audio, getLang: () => 'zh' });
  const line = T.mission.lines.offer;
  failed.add(linUrl(line.text));
  failed.add(linUrl(barks[1].t));
  dialogue = createDialogueAudio({ audio, clipFor: retry.clipFor, getSpeakerPosition: () => null });
  assert.equal(await speak(line), stock(line.text));
  assert.equal(durations.at(-1), 4.25);
  assert.deepEqual(requests.slice(-2), [linUrl(line.text), stock(line.text)]);
  const backup = await retry.say({ who: 'bump:lin', zh: barks[1].t });
  assert.equal(backup.src.buffer.url, stock(barks[1].t));
  assert.deepEqual(requests.slice(-2), [linUrl(barks[1].t), stock(barks[1].t)]);
  retry.stopAll();
  console.log('PASS  missing Chinese Lin audio falls back to the stock files in both playback paths');

  // Two vowels, a lip seal, another vowel, silence, breath and a final
  // isolated vowel. Deliberately keep voicing under the seal and in the
  // long gap so neither result can be a side effect of an RMS-only gate.
  const sampleRate = 24000;
  const pcm = Float32Array.from({ length: sampleRate * 2 }, (_, i) => {
    const t = i / sampleRate;
    if (t >= .78 && t < .98) return 0;
    if (t >= 1 && t < 1.24) return .065 * Math.sin(2 * Math.PI * 4600 * t);
    return .24 * Math.sin(2 * Math.PI * 180 * t);
  });
  ctx.decodeAudioData = async url => ({ url, sampleRate, getChannelData: () => pcm, duration: 2 });
  const cues = [[.20, .88, .09], [.35, .26, .91], [.46, 0, 0], [.58, .69, .47],
    [.88, .96, .17], [1.12, .68, .48], [1.64, .83, .33]];
  const take = linUrl(line.text), legacy = stock(line.text), id = key(line.text);
  const startTake = async (url, points) => {
    dialogue.dispose();
    ctx.currentTime = 25;
    dialogue = createDialogueAudio({ audio, clipFor: () => url, getSpeakerPosition: () => null,
      linVisemes: { [id]: points } });
    const loaded = await speak(line);
    assert.equal(durations.at(-1), 2);
    return loaded;
  };
  const pose = t => {
    ctx.currentTime = 25 + t;
    return [dialogue.delivery.linJaw, dialogue.delivery.linRound];
  };
  failed.clear();
  assert.equal(await startTake(take, cues), take);
  const a = pose(.18), mid = pose(.255), b = pose(.33);
  assert.ok(a[0] > .7 && a[1] < .15 && b[0] < .3 && b[1] > .8);
  assert.ok(mid[0] < a[0] && mid[0] > b[0] && mid[1] > a[1] && mid[1] < b[1]);
  for (const t of [.42, .44, .46]) assert.deepEqual(pose(t), [0, 0]);
  assert.ok(pose(.56)[0] > .55);
  assert.deepEqual(pose(.86), [0, 0]);                   // silence at a strong authored peak
  assert.ok(pose(1.10).every(x => x >= 0 && x < .01)); // noisy breath
  assert.deepEqual(pose(1.36), [0, 0]);                  // long gap with a deliberately loud bed
  assert.ok(pose(1.62)[0] > .68);
  assert.deepEqual(pose(1.96), [0, 0]);
  assert.deepEqual(pose(.255), mid);                     // dropping or skipping frames cannot shift the track
  let prev = pose(0);
  for (let i = 1; i < 2000; i++) {
    const now = pose(i / 1000);
    assert.ok(now.every((v, j) => Number.isFinite(v) && v >= 0 && v <= 1 && Math.abs(v - prev[j]) < .08), JSON.stringify({i,prev,now}));
    prev = now;
  }
  console.log('PASS  authored vowels blend on the audio clock, with lip seals, silence, breath and long gaps closed');

  assert.equal(await startTake(legacy, cues), legacy);
  const acoustic = pose(.44);
  assert.ok(acoustic[0] > 0);
  for (const points of [undefined, [], [[.9, NaN, 0]], [[.6, .6, .4], [.5, .4, .5]]]) {
    await startTake(take, points);
    assert.deepEqual(pose(.44), acoustic);
  }
  await startTake(stock(line.en, 'en'), cues);
  assert.deepEqual(pose(.44), acoustic);
  failed.add(take);
  assert.equal(await startTake(take, cues), legacy);
  assert.deepEqual(pose(.44), acoustic);
  console.log('PASS  missing or malformed cues, English dubs and decoded stock fallbacks retain original acoustic motion');
} finally {
  dialogue?.dispose();
  globalThis.fetch = nativeFetch;
}

{
  const { linDelivery } = await import('../src/world/linDelivery.js');
  const pose = new Float32Array(10);
  function at(id, elapsed) { linDelivery(pose, {id, elapsed}, 1); return pose; }
  assert.ok(at('m1-offer', 9.7)[2] > .28);
  assert.ok(at('m1-offer', 12.46)[0] > .18);
  assert.ok(at('m1-sealed', 1.78)[1] > .1);
  assert.ok(at('m1-opened', .83)[1] < 0);
  const hold = pose.slice(0,5);
  linDelivery(pose, null, 0);
  assert.deepEqual(hold, pose.slice(0,5));
  linDelivery(pose, null, .75);
  assert.ok(pose.every(v => Math.abs(v) < 1e-6));
  console.log('PASS  the offer, return outcomes and interrupted lines have distinct recoverable facial beats');
}
