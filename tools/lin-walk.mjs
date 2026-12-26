// Run from the production-built game root. Position once, then use actual walking,
// looking and interaction controls. Reports the scene graph, not a visual rating.
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
const require=createRequire(resolve('package.json'));
const {chromium}=require('playwright');
const {preview}=await import(pathToFileURL(require.resolve('vite')));
const server=await preview({preview:{host:'127.0.0.1',port:0,open:false},logLevel:'error'});
let browser,page;
const errors=[], clips=[];
const frames=process.argv[2];
try {
  browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required']});
  page=await browser.newPage({viewport:{width:960,height:540},reducedMotion:'no-preference'});
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',r=>{
    const name=new URL(r.url()).pathname;
    if(name.endsWith('/lin-close.glb')||name.includes('/voice/lin-zh/'))clips.push([name,r.status()]);
  });
  const wait=async (fn,ms=90000)=>page.waitForFunction(fn,undefined,{timeout:ms});
  const shot=async name=>{
    if(!frames)return;
    await mkdir(frames,{recursive:true});
    await page.screenshot({path:resolve(frames,name+'.png'),timeout:60000});
  };
  await page.goto(server.resolvedUrls.local[0]+'?q=5&lang=zh&nolock&crowd=0.2&fresh',{waitUntil:'domcontentloaded',timeout:90000});
  await wait(()=>window.__bund?.mode==='entry',240000);
  await page.waitForSelector('#entry.loaded');
  await page.locator('#begin').click();
  await wait(()=>__bund.mode==='play'&&__bund.player.enabled);
  await page.evaluate(()=>__bund.player.teleport(21.8,5,0,-.085));
  await wait(()=>__bund.scene.getObjectByName('lin-close') && __bund.npcs.byId.lin.root.visible);
  await page.evaluate(()=>{
    const g=__bund, close=g.scene.getObjectByName('lin-close'), normal=g.npcs.byId.lin.root;
    const a=window.walkLog={samples:0,overlap:0,missing:0,switches:[],zoom:1,maxStep:0,metres:0,
      talkCues:0,peakJaw:0,peakMeshJaw:0,projected:0,centred:0};
    let prev,face;
    close.traverse(o=>{ if(o.material?.name==='portrait' && o.morphTargetInfluences) face=o; });
    const sample=()=>{
      if(a.done)return;
      const {x,z}=g.player.body;
      const dist=g.camera.position.distanceTo(normal.position);
      if(prev){
        const delta=Math.hypot(prev.x-x,prev.z-z);
        a.maxStep=Math.max(a.maxStep,delta);a.metres+=delta;
      }
      if(!prev||close.visible!==prev.close)a.switches.push({close:close.visible,dist,x,z});
      if(close.visible && normal.visible)a.overlap++;
      if(!close.visible && !normal.visible)a.missing++;
      a.zoom=Math.max(a.zoom,g.camera.zoom);
      if(g.mode==='dialogue'){
        const d=g.dialogueAudio.delivery;
        if(d.linCue?.id==='m1-offer'){
          a.talkCues++; a.peakJaw=Math.max(a.peakJaw,d.linJaw||0);
          a.peakMeshJaw=Math.max(a.peakMeshJaw,face?.morphTargetInfluences?.[1]||0);
        }
        if(g.camera.zoom>3){
          const head=g.npcs.byId.lin.headOffset.clone().project(g.camera);
          a.projected++; if(Math.abs(head.x)<.75 && Math.abs(head.y)<.8 && Math.abs(head.z)<1)a.centred++;
        }
      }
      a.samples++;prev={x,z,close:close.visible};
      requestAnimationFrame(sample);
    };sample();
  });
  const walk=async (key,goal)=>{
    await page.keyboard.down(key);
    try {await wait(goal,150000);} finally {await page.keyboard.up(key);}
    await wait(()=>__bund.player.speed<.08);
  };
  const look=async yaw=>{
    const diff=(await page.evaluate(()=>__bund.player.yaw))-yaw;
    const dx=Math.round(diff/.0021), x=dx>0?82:878;
    assert.ok(Math.abs(dx)<780,'Unexpected turn');
    await page.mouse.move(x,270);await page.mouse.down();
    try {await page.mouse.move(x+dx,270,{steps:8});}finally{await page.mouse.up();}
    assert.ok(Math.abs((await page.evaluate(()=>__bund.player.yaw))-yaw)<.04,'Drag-look did not reach the target');
  };
  await walk('w',()=>__bund.player.body.z<=-13.62);
  console.log('Reached Lin');
  const yaw=await page.evaluate(()=>{
    const b=__bund.player.body,h=__bund.npcs.byId.lin.headOffset;
    return Math.atan2(b.x-h.x,b.z-h.z);
  });
  await look(yaw);
  await wait(()=>__bund.nearNpc && __bund.npcs.byId.lin.closeActive);
  await shot('01-approach');
  await page.keyboard.press('e');
  await wait(()=>__bund.mode==='dialogue'&&__bund.mission1.offerPending&&
    __bund.camera.zoom>3 && walkLog.peakMeshJaw>.025 && walkLog.centred>4,45000);
  await shot('02-offer');
  await page.keyboard.press('Escape');
  await wait(()=>__bund.mode==='play'&&__bund.player.enabled&&__bund.camera.zoom<1.01);
  await look(0);
  await walk('s',()=>__bund.player.body.z>=4.2);
  await wait(()=>!__bund.npcs.byId.lin.closeActive && __bund.npcs.byId.lin.root.visible);
  await shot('03-retreat');
  const report=await page.evaluate(()=>{
    walkLog.done=true;
    return {...walkLog,exitZoom:__bund.camera.zoom,recovery:!!document.querySelector('#recovery')};
  });
  console.log(JSON.stringify({report,clips,errors},(k,v)=>typeof v==='number'?+v.toFixed(4):v,2));
  assert.deepEqual(errors,[]);assert.ok(!report.recovery);
  assert.deepEqual(report.switches.map(s=>s.close),[false,true,false]);
  assert.ok(Math.abs(report.switches[1].dist-14)<.6 && Math.abs(report.switches[2].dist-17)<.6);
  assert.equal(report.overlap+report.missing,0);
  assert.ok(report.metres>35 && report.maxStep<.65);
  assert.ok(report.exitZoom<1.01 && report.peakJaw>.05 && report.peakMeshJaw>.025);
  assert.ok(clips.some(([n,s])=>n.endsWith('lin-close.glb')&&s===200));
  assert.ok(clips.some(([n,s])=>n.endsWith('5852d74b.mp3')&&s===200));
  console.log('PASS  Lin continuous approach, Mandarin offer, interruption and retreat');
} catch(e) {
  if(page)console.error(await page.evaluate(()=>({report:window.walkLog,mode:window.__bund?.mode,
    x:window.__bund?.player?.body.x,z:window.__bund?.player?.body.z,target:window.__bund?.target?.id,
    line:window.__bund?.conversation?.currentLine?.id,zoom:window.__bund?.camera?.zoom})).catch(()=>null),clips,errors);
  throw e;
} finally {
  await browser?.close();
  await server.close();
}
