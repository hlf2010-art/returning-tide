import assert from 'node:assert/strict';
import * as T from 'three';
import { linReaction, bindLinPerformance } from '../src/world/linPerformance.js';
import { portraitDrop, portraitLens } from '../src/world/npcsReal.js';
import { actingWeights } from '../src/world/acting4.js';

const at=(id,elapsed)=>linReaction({id:'m1-'+id,elapsed},{});
const suspect=at('opened',2.42), thanks=at('sealed',2.65);
assert.ok(suspect.tension>.55 && suspect.relief===0);
assert.ok(thanks.relief>.66 && thanks.tension===0);
assert.ok(at('sealed',1.8).downward===0 && at('sealed-rewound',1.8).downward===1);
assert.equal(at('opened',1.38).downward<at('opened',1.38).seal,true,'eyes return before head');
assert.ok(at('opened',3.33).eyes>.5);
const face=[.03,.10,.04,.06,.18];
const tense=actingWeights(2,face,suspect),warm=actingWeights(2,face,thanks);
assert.ok(tense[2]>warm[2]+.32 && warm[0]>tense[0]+.13 && tense[4]<warm[4]);
console.log('PASS  Different gaze, muscle recruitment and seal inspection for each return outcome');

const head = new T.Bone(), eyes={skeleton:{bones:[head],boneInverses:[new T.Matrix4()]}};
const self=new T.Vector3(0,1.5682,2.1);
const z=new Float32Array(10);
const rig=bindLinPerformance(head, eyes);
const a=rig.animate(.25,{id:'m1-opened',elapsed:2.3},0,true,true);
head.rotation.y=.102;head.updateMatrixWorld();
rig.sight(self,z,.25);
assert.ok(a.horizontal<-.38);
const paused={...a};
rig.animate(0,null,0,false,false);rig.sight(self,z,0);
assert.deepEqual(a,paused);
head.rotation.y=-.102;head.updateMatrixWorld();rig.sight(self,z,.25);
assert.ok(a.horizontal>.38);
rig.animate(.85,null,0,false,false);
assert.equal(a.closer,0);
assert.ok(a.tension<.0001);
console.log('PASS  Head-relative eye counter-rotation, exact pause and release on interrupt');

let samples=0;
for (const id of ['m1-sealed','m1-opened','m1-sealed-rewound']) {
  for (const fps of [20,30,60,120]) {
    const dt=1/fps, tMax=6;
    const lens=new T.PerspectiveCamera(68,16/9,.1,400);
    const c={closeActive:true,headOffset:new T.Vector3(0,0,-1.84),torso:{getObjectByName:()=>({visible:true})}};
    const g=bindLinPerformance(head,eyes);
    let prev=0,prevZoom=1,prevDrop=.176;
    for(let i=0;i<=tMax*fps;i++){
      const r=g.animate(dt,{id,elapsed:i*dt},0,true,true);samples++;
      c.linReaction=r.closer;
      assert.ok(r.closer>=prev && r.closer<=1 && r.closer-prev<.7*dt);
      const drop=portraitDrop(c);
      assert.ok(drop<=prevDrop);
      portraitLens(lens,c,dt,true,false);
      assert.ok(lens.zoom>=prevZoom && lens.zoom<=8);
      prev=r.closer;prevZoom=lens.zoom;prevDrop=drop;
    }
    assert.equal(prev,1); assert.ok(prevZoom>5.5);
    assert.equal(g.animate(dt,null,0,true,true).closer,1);
    assert.equal(g.animate(dt,null,0,true,false).closer,0);
    portraitLens(lens,c,2,true,true);assert.equal(lens.zoom,1);
    assert.equal(g.animate(dt,{id,elapsed:4.2},0,false,true).closer,0);
  }
}
console.log('PASS  Smooth handoff to reaction, end hold and reduced-motion exit across',samples,'samples');
