// Node 22.12+   node tests/lin-close.test.mjs [path/to/tide]
// Geometry, animation, and mission-anchor smoke test. No WebGL scene, texture decoding or voice capture.
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
const root=path.resolve(process.argv[2]||fileURLToPath(new URL('../',import.meta.url)));
const local=createRequire(path.join(root,'package.json'));
const at=rel=>import(pathToFileURL(path.resolve(root,rel)));
const T=await at(path.resolve(local.resolve('three'),'../three.module.js'));

globalThis.self=globalThis;
globalThis.createImageBitmap=async blob=>({width:1,height:1,close(){}});
globalThis.ProgressEvent??=class ProgressEvent{constructor(type,data){Object.assign(this,data);this.type=type}};
const peopleDir=path.join(root,'public/people');
const manifest=JSON.parse(fs.readFileSync(path.join(peopleDir,'people.json')));
manifest.cast={lin:manifest.cast.lin,su:manifest.cast.su};
manifest.clips={m:manifest.clips.m,f:manifest.clips.f};
const seed0=4514;let seed=seed0;
Math.random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
const nativeFetch=globalThis.fetch,base='http://unit.test/people/';
const allowed=new Set(['lin.glb','su.glb','anim-f.glb','anim-m.glb','lin-close.glb']);
const loaded=[];
globalThis.fetch=async req=>{
 const url=req.url||String(req);
 if(url.startsWith('blob:')||url.startsWith('data:'))return nativeFetch(req);
 assert.ok(url.startsWith(base),'No external fetch: '+url);
 const file=url.slice(base.length);if(file==='people.json')return Response.json(manifest);
 assert.ok(allowed.has(file),'No city loads: '+file);loaded.push(file);
 return new Response(fs.readFileSync(path.join(peopleDir,file)),{headers:{'Content-Type':'model/gltf-binary'}});
};
const {loadPeople,cullPeople}=await at('src/world/people.js');
const {createRealNpcs}=await at('src/world/npcsReal.js');
const {createPouch}=await at('src/world/pouch.js');
const {L}=await at('src/world/layout.js');
const people=await loadPeople(base);
const npcs=createRealNpcs(people);
const c=npcs.byId.lin,su=npcs.byId.su;
const canvasContext=new Proxy({getImageData(){return {data:new Uint8ClampedArray(0)}},measureText(){return {width:80}}},{get:(object,key)=>object[key]??(()=>canvasContext)});
globalThis.document={createElement(tag){assert.equal(tag,'canvas');return {getContext(){return canvasContext}}}};
const pouch=createPouch();delete globalThis.document;
const camera=new T.PerspectiveCamera(68,16/9,.1,4500);
const scene=new T.Scene();scene.add(npcs.group,...pouch.meshes);
pouch.attachToLin(npcs);
const bag=pouch.meshes.find(x=>x.name==='pouch-lin');
assert.equal(bag.parent,c.torso);
const wp=o=>o.getWorldPosition(new T.Vector3());
const basePos=new T.Vector3(c.spec.x,L.deckY,c.spec.z);
const RequestImpl=globalThis.Request;
globalThis.Request=class extends RequestImpl {
 constructor(resource,init){super(typeof resource==='string'?new URL(resource,'http://unit.test/'):resource,init)}
};
const {portraitLens,portraitDrop}=await at('src/world/npcsReal.js');
const {createLinLens}=await at('src/engine/linLens.js');
const lens=createLinLens(camera,false);
const report={loaded,cases:{},projection:[]};
const {resolve}=await at('src/engine/movement.js');
const nearWall=basePos.clone();nearWall.x-=.02;
assert.equal(resolve(nearWall),'npc');
report.minPlayerDistance=+nearWall.distanceTo(basePos).toFixed(5);
assert.ok(Math.abs(report.minPlayerDistance-.70)<.001);
let time=0;
const tick=(distance,frames=1,{talk=false,active=false,jaw=0,round=0,reduced=false,angle=0,paused=false}={})=>{
 const dt=paused?0:1/60;
 camera.position.copy(basePos).add(new T.Vector3(-distance*Math.cos(angle),L.eye,distance*Math.sin(angle)));
 const playerPos=camera.position.clone();playerPos.y=L.deckY;
 for(let f=0;f<frames;f++){
   time+=dt;
   npcs.update(time,dt,{interacting:talk,activeSpeaker:active?'lin':null,playerPos,eye:camera.position,
    voice:{linJaw:jaw,linRound:round,pause:false,phrase:{question:false}}});
   const position=camera.position.clone();
   portraitLens(camera,c,dt,talk,reduced);
   lens.aim(c,talk,paused,reduced);
   assert.ok(position.equals(camera.position),'Lens moved camera');
   const target=npcs.getSpeakerPosition('lin').clone();
   const horiz=Math.hypot(target.x-playerPos.x,target.z-playerPos.z)||1;
   const drop=portraitDrop(c,horiz);
   target.y-=drop;
   const pitch=T.MathUtils.clamp(Math.atan2(target.y-camera.position.y,horiz),drop?-.57:-.4,.4);
   target.y=camera.position.y+horiz*Math.tan(pitch);
   camera.lookAt(target);camera.updateMatrixWorld(true);
   cullPeople(camera.position);
   pouch.update(camera,time);scene.updateMatrixWorld(true);
   assert.ok(su.root.visible&&camera.zoom>=1&&camera.zoom<=8);
   assert.ok(camera.projectionMatrix.elements.every(Number.isFinite));
 }
};
function check(flag,label){
 assert.equal(!!c.closeActive,flag,label);
 assert.equal(c.root.visible,!flag,label+' duplicate distant model');
 assert.equal(near.visible,flag,label+' close model mismatch');
 report.cases[label]=flag?'close':'stock';
}
tick(42);
assert.equal(loaded.includes('lin-close.glb'),false,'Prefetched too early');
tick(25);
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
for(let k=0;k<200&&!npcs.group.getObjectByName('lin-close');k++)await delay(25);
const near=npcs.group.getObjectByName('lin-close');
assert.ok(near,'Close-up loader did not attach');
const bodies=[],bones=[];
near.traverse(o=>{if(o.isBone)bones.push(o);if(o.isSkinnedMesh)bodies.push(o)});
const portrait=bodies.find(o=>o.material.name==='portrait');
assert.ok(portrait&&bones.length>=50);
function healthy(){
 for(const bone of bones){
   assert.ok(bone.matrixWorld.elements.every(Number.isFinite),bone.name);
   assert.ok(Math.abs(bone.quaternion.length()-1)<.002,bone.name+' rotation');
 }
 for(const body of bodies){
   body.skeleton.update();
   assert.ok(body.skeleton.boneMatrices.every(Number.isFinite),body.name);
   assert.ok((body.morphTargetInfluences??[]).every(Number.isFinite),body.name);
 }
}
const weights=()=>['Jaw','Purse'].map(k=>portrait.morphTargetInfluences[portrait.morphTargetDictionary[k]]);
const round4=x=>+x.toFixed(4);
tick(22,5);check(false,'initial');
tick(15,2);check(false,'outerApproach');
tick(10,4);check(true,'nearApproach');healthy();
tick(15,3);check(true,'innerRetreat');
tick(19,3);check(false,'farRetreat');
// The original rig must follow the same decoded line before the close-up
// takes over, including an authored lip seal that is numerically zero.
tick(17.5,20,{active:true,jaw:.82,round:.1});check(false,'stockSpeech');
assert.ok(Math.abs(c.face.jaw-.82)<.005,'Original rig ignores the recorded vowel');
tick(17.5,18,{active:true,jaw:0,round:0});
assert.ok(c.face.jaw<.005,'Original rig keeps speaking through recorded silence');
tick(2.2,120,{talk:true});check(true,'engaged');
assert.equal(lens.pass.enabled,true);
const coordinates=portrait.geometry.attributes.position.array;
const differential=portrait.geometry.attributes.normal.array;
const quietSkin=coordinates.slice();
const silent=weights();const zoom=camera.zoom;
tick(2.2,30,{talk:true,active:true,jaw:1,round:.04});
const open=weights();healthy();
let peakMm=0;
for(let i=0;i<coordinates.length;i+=3){
 const shift=Math.hypot(...[0,1,2].map(k=>coordinates[i+k]-quietSkin[i+k]))*1000;
 peakMm=Math.max(shift,peakMm);
}
assert.ok(peakMm>.5 && peakMm<4,'Unexpected live facial correction');
report.acting={peakMm:round4(peakMm)};

tick(2.2,30,{talk:true,active:true,jaw:.02,round:1});
const pursed=weights();healthy();
assert.ok(open[0]>silent[0]+.1&&pursed[0]<.02);
assert.ok(pursed[1]>open[1]+.1);
const holdSkin=coordinates.slice(),holdNormals=differential.slice();
const transform=near.getObjectByName('head').matrixWorld.clone();
tick(2.2,30,{talk:true,active:true,jaw:.02,round:1,paused:true});
const err=Math.max(...transform.elements.map((a,k)=>Math.abs(a-near.getObjectByName('head').matrixWorld.elements[k])));
assert.deepEqual(coordinates,holdSkin,'Pause changed facial positions');
assert.deepEqual(differential,holdNormals,'Pause changed facial shading');
assert.ok(lens.pass.enabled,'Pause dropped focus');
report.acting.frozenOnPause=true;
report.pauseHeadDrift=err;assert.ok(err<.001);
tick(2.2,35,{talk:true});
assert.ok(weights().every(w=>w<.01));
report.jawPurse={silent,open,pursed,rest:weights()};
pouch.show('held');tick(2.2,2,{talk:true});
assert.ok(!bag.visible&&pouch.meshes.find(x=>x.name==='pouch-held').visible);
pouch.show('lin');pouch.setSealed(false);
tick(2.2,105,{talk:true});healthy();
assert.ok(camera.zoom<zoom-.3,'Pouch did not widen framing');
assert.ok(bag.visible&&bag.parent===c.torso&&pouch.look==='torn');
for(let n=bag;n;n=n.parent)assert.ok(n.visible,'Hidden pouch ancestor: '+n.name);
const spine=near.getObjectByName('spine_03');
report.pouchDistance=round4(wp(bag).distanceTo(wp(spine)));
assert.ok(report.pouchDistance<.55);
const suit=bodies.find(o=>o.material.name==='male_casualsuit03');
function pouchPenetration(){
 if(!suit)return null;
 const inv=bag.matrixWorld.clone().invert().multiply(suit.matrixWorld),p=new T.Vector3();
 const geom=suit.geometry.attributes.position;
 let front=-Infinity,n=0;
 for(let j=0;j<geom.count;j++){
  const y=geom.getY(j);
  if(y<.68||y>1.56)continue;
  suit.getVertexPosition(j,p).applyMatrix4(inv);
  if(Math.abs(p.x)<.17&&Math.abs(p.z)<.12&&p.y>-.15){
   front=Math.max(front,(p.y-.007)*.82);if(p.y>.007)n++;
  }
 }
 return {frontMm:Math.round(front*1000),intersections:n};
}
function handCheck(){
 const inv=bag.matrixWorld.clone().invert(),point=new T.Vector3();
 const result=[];
 for(let key of ['_l','_r']){
   const wrist=wp(near.getObjectByName('hand'+key));
   const palm=wrist.lerp(wp(near.getObjectByName('middle_01'+key)),.86).applyMatrix4(inv);
   const distance=Math.hypot(Math.max(0,Math.abs(palm.x)-.17),Math.max(0,Math.abs(palm.z)-.12),palm.y-.007)*.82;
   const body=portrait,mat=inv.clone().multiply(body.matrixWorld);
   let low=Infinity,over=0;
   for(let j=0;j<body.geometry.attributes.position.count;j++){
     const p=body.geometry.attributes.position;
     if((key==='_l'?1:-1)*p.getX(j)<.39)continue;
     body.getVertexPosition(j,point).applyMatrix4(mat);
     if(Math.abs(point.x)>.17||Math.abs(point.z)>.12)continue;
     low=Math.min(low,(point.y-.007)*.82);
     if(Math.abs(point.y)<.007)over++;
   }
   result.push({palmMm:round4(distance*1000),clearanceMm:round4(low*1000),intersecting:over});
 }
 return result;
}
const clipBox=()=>{
 const points=bag.geometry.attributes.position,ndc=[];
 for(let i=0;i<points.count;i++)ndc.push(new T.Vector3().fromBufferAttribute(points,i).applyMatrix4(bag.matrixWorld).project(camera));
 return {x:round4(Math.max(...ndc.map(v=>Math.abs(v.x)))),y:round4(Math.max(...ndc.map(v=>Math.abs(v.y))))};
};
for(let d of [3.5,2,1.5,1,report.minPlayerDistance,.56]){
 tick(d,100,{talk:true});healthy();
 const ndc=clipBox();
 const hair=bodies.find(o=>o.material.name==='hair');
 const point=new T.Vector3();
 let crownY=-Infinity;
 for(let j=0;j<hair.geometry.attributes.position.count;j++){
  hair.getVertexPosition(j,point).applyMatrix4(hair.matrixWorld).project(camera);
  if(point.z>-1&&point.z<1)crownY=Math.max(crownY,point.y);
 }
 const contact=pouchPenetration();const grip=handCheck();
 for(const hand of grip){
   assert.ok(hand.palmMm>5&&hand.palmMm<30,"Grip too far from pouch");
   assert.ok(hand.clearanceMm>=0&&hand.clearanceMm<1,"Finger contact outside 1 mm tolerance");
   assert.equal(hand.intersecting,0);
 }
 if(d>=report.minPlayerDistance){
    assert.ok(crownY>0&&crownY<1,'Crown clipped at '+d);
    assert.ok(ndc.x<1&&ndc.y<1,'Pouch clipped at '+d);
    assert.equal(contact.intersections,0,'Pouch behind jacket at '+d);
 }
 const offset=wp(near.getObjectByName('head')).distanceTo(npcs.getSpeakerPosition('lin'));
 const focusDist=camera.position.distanceTo(c.headOffset);
 assert.ok(offset<.25);
 report.projection.push({distance:d,grip,legal:d>=report.minPlayerDistance,crownY:round4(crownY),bagAgainstJacket:contact,zoom:round4(camera.zoom),headToTarget:round4(offset),eyeToTarget:round4(focusDist),bagMaxNDC:ndc});
}
report.angles=[];
for (const angle of [-.65,.65,1.2]){
 tick(1.25,80,{talk:true,active:true,jaw:.65,round:.4,angle});healthy();
 const grip=handCheck();
 for(const hand of grip){
  assert.ok(hand.palmMm>5&&hand.palmMm<30);
  assert.ok(hand.clearanceMm>=0&&hand.clearanceMm<1);
  assert.equal(hand.intersecting,0);
 }
 report.angles.push({angle,grip});
}
pouch.show('none');
tick(2.2,125,{talk:true,reduced:true});assert.equal(camera.zoom,1);
assert.equal(lens.pass.enabled,false,'Focus remained active with reduced motion');
tick(2.2,130,{talk:true});assert.ok(camera.zoom>2);
tick(20,80);check(false,'exit');assert.ok(Math.abs(bag.position.z-.155)<.001);assert.equal(camera.zoom,1);
assert.equal(loaded.filter(f=>f==='lin-close.glb').length,1);
assert.equal(lens.pass.enabled,false,'Leaving Lin kept the depth pass active');
lens.pass.dispose();
Object.assign(report,{bones:bones.length,skinnedMeshes:bodies.length,dialogueZoom:round4(zoom),exitZoom:camera.zoom});
console.log(JSON.stringify(report,null,2));
