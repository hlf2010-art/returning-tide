// Run from the GAME root with Node + Playwright. CHROMIUM may specify an existing executable.
// Only Playwright's in-memory routing is used. No server or Vite cache, downloads or speakers.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const { chromium } = createRequire(resolve('package.json'))('playwright');
const chrome = process.env.CHROMIUM || [chromium.executablePath(),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/chromium'].find(existsSync);
const browser = await chromium.launch({executablePath: chrome, args:['--autoplay-policy=no-user-gesture-required']});
const origin = 'http://127.0.0.1';
const issues = [];
const watchdog = setTimeout(() => {
  console.error('Timed out waiting for Lin playback');
  process.exitCode = 1;
  void browser.close();
}, 30000);
try {
  const page = await browser.newPage({serviceWorkers:'block'});
  page.on('pageerror', e => issues.push(e.message));
  await page.route('**/*', async route => {
    const {origin:host, pathname:p} = new URL(route.request().url());
    if (host !== origin) return route.abort();
    if (p === '/') return route.fulfill({contentType:'text/html',body:
      '<!doctype html><meta charset=utf-8><link rel="icon" href="data:,"><script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js"}}</script>'});
    let path, contentType;
    if (/^\/(?:src\/(?:engine|world)\/[\w.-]+|node_modules\/three\/build\/three\.(?:module|core))\.js$/.test(p)) {
      path = '.'+p; contentType = 'text/javascript; charset=utf-8';
    } else if (/^\/voice\/(?:lin-zh\/[a-f0-9]{8}\.mp3|manifest\.json)$/.test(p)) {
      path = './public'+p; contentType = p.endsWith('.mp3') ? 'audio/mpeg' : 'application/json';
    }
    if (path && existsSync(path)) return route.fulfill({contentType,body:await readFile(path)});
    issues.push('Unexpected or missing resource: '+p);
    return route.fulfill({status:404});
  });
  await page.goto(origin);
  const result = await page.evaluate(async () => {
    const [{T},{BARKS},{createVoice,voiceKey},{createDialogueAudio},{LIN_VISEMES}] = await Promise.all([
      import('/src/world/text.js'),import('/src/world/barks.js'),import('/src/engine/voice.js'),
      import('/src/engine/dialogueAudio.js'),import('/src/engine/linVisemes.js')]);
    const lines = [...T.dialogue.exchanges.flatMap(e=>e.lines), ...T.dialogue.greetings,
      ...Object.values(T.mission.lines)].filter(l=>l.speaker==='lin');
    const barks = Object.values(BARKS.lin).flat();
    const check = (ok,message) => { if (!ok) throw new Error(message); };
    check(lines.length===17 && barks.length===4, 'Expected 17 dialogue lines and 4 barks');
    const rig = (ctx, master=ctx.destination) => {
      const audio = { getContext:()=>ctx, getMaster:()=>master, getVoiceBus:()=>master, onMute:()=>()=>{} };
      const voice = createVoice({audio,getLang:()=>'zh'});
      const dialogue = createDialogueAudio({audio,clipFor:voice.clipFor,getSpeakerPosition:()=>({x:0,y:0,z:-1})});
      return {voice,dialogue};
    };
    const start = (d,l,onEnd) => new Promise((resolve,reject) => {
      const timer = setTimeout(()=>reject(new Error('Did not start '+l.id)),3500);
      d.playLine(l,{onEnd,onRecordedStart:t=>{ clearTimeout(timer); resolve(t); }});
    });
    const totals = {dialogues:0, barks:0, seconds:0, markers:0, seals:0, openResponses:0};
    // Native MP3 decoding, HRTF routing and offline audio clock. Suspend at each
    // authored marker with the same 20 ms lookahead as the game.
    for (const l of lines.concat(barks)) {
      const key=voiceKey('zh',l.text || l.t), cues=LIN_VISEMES[key];
      const duration = cues.at(-1)[0]+2;
      const ctx = new OfflineAudioContext(2,Math.ceil(duration*48000),48000);
      const {voice,dialogue:d}=rig(ctx);
      let seconds, ended=0;
      const done=()=>{ended++;};
      if (l.text) {
        seconds=await start(d,l,done);
        totals.dialogues++;
      } else {
        const h=await voice.say({who:'bump:lin',zh:l.t,en:l.en,rate:.93,at:[0,0,-1],onEnd:done});
        check(h?.src?.playbackRate.value===1 && h.pan,'Bark playback '+key);
        seconds=h.duration;
        totals.barks++;
      }
      check(seconds>cues.at(-1)[0] && seconds<duration,'Audio/cue duration mismatch '+key);
      totals.seconds+=seconds;
      let peakJaw=0,peakRound=0,failures=[];
      const waits=l.text ? cues.map(([t,jaw,round])=>ctx.suspend(t-.020).then(async ()=>{
        try {
          const {linCue:cue,linJaw:j,linRound:r}=d.delivery;
          check(cue?.id===l.id && Math.abs(cue.elapsed-ctx.currentTime)<1e-6,'Cue clock '+key);
          check(Number.isFinite(j)&&Number.isFinite(r)&&j>=0&&j<=1&&r>=0&&r<=1,'Invalid pose '+key);
          peakJaw=Math.max(peakJaw,j); peakRound=Math.max(peakRound,r); totals.markers++;
          if (!jaw&&!round) {
            check(j<.01 && r<.01,'Open lips on seal '+key+' at '+t);
            totals.seals++;
          } else if (j>.05) totals.openResponses++;
        } catch (e) { failures.push(e.message); }
        finally { await ctx.resume(); }
      })) : [];
      const rendered=await ctx.startRendering();
      await Promise.all(waits);
      check(!failures.length,failures.join(', '));
      const out=rendered.getChannelData(0);
      let power=0;
      for (let i=0;i<out.length;i++) power+=out[i]*out[i];
      check(Math.sqrt(power/out.length)>.001,'Silent or invalid audio '+key);
      check(ended===1 && d.delivery.linCue===null,'Missing end or stuck mouth '+key);
      if (l.text) check(peakJaw>.15 && peakRound>.02,'No mouth movement '+key);
      d.dispose(); voice.stopAll();
    }
    totals.seconds=Number(totals.seconds.toFixed(3));
    check(totals.openResponses > (totals.markers-totals.seals)*.8, 'Too few vowel responses');
    // A real-time browser audio graph with a silent output bus. Observe actual
    // source starts, stops and disconnections without substituting synthetic audio.
    const ctx=new AudioContext({sampleRate:48000});
    const master=ctx.createGain(); master.gain.value=0; master.connect(ctx.destination);
    const {dialogue:d}=rig(ctx,master);
    const events=[], callbacks=[], live=new Set();
    let maxLive=0;
    const createSource=ctx.createBufferSource.bind(ctx);
    ctx.createBufferSource=()=>{
      const src=createSource();
      for (const op of ['start','stop','disconnect']) {
        const native=src[op].bind(src);
        src[op]=(...args)=>{
          const r=native(...args); events.push(op);
          if (op==='start') live.add(src); else live.delete(src);
          maxLive=Math.max(maxLive,live.size);
          return r;
        };
      }
      src.addEventListener('ended',()=>live.delete(src));
      return src;
    };
    try {
      await ctx.resume();
      d.playLine(lines[0],{onRecordedStart:()=>callbacks.push('stale-start'),onEnd:()=>callbacks.push('stale-end')});
      await start(d,T.mission.lines.offer,()=>callbacks.push('interrupted'));
      await new Promise(resolve=>setTimeout(resolve,420));
      check(d.delivery.linCue?.id==='m1-offer' && d.delivery.linCue.elapsed>.1,'First line did not advance');
      const next=lines.find(l=>l.id==='m1-after-opened');
      let finish;
      const completed=new Promise(resolve=>{finish=resolve;});
      await start(d,next,()=>{callbacks.push(next.id);finish();});
      check(d.delivery.linCue?.id===next.id,'Stale cue after interruption');
      await completed;
      check(d.delivery.linCue===null && d.delivery.linJaw===null && d.delivery.linRound===null,'Mouth not released');
      check(events.join(',')==='start,stop,disconnect,start' && maxLive===1 && live.size===0,'Overlap or stale playback '+events);
      check(callbacks.join(',')===next.id,'Wrong callbacks '+callbacks);
      totals.realtime={events,callbacks,maxSimultaneousSources:maxLive};
    } finally { d.dispose(); await ctx.close(); }
    return totals;
  });
  assert.deepEqual(issues,[]);
  console.log('PASS  Lin Mandarin audio and interruption',JSON.stringify(result));
} finally {
  clearTimeout(watchdog);
  await browser.close();
}
