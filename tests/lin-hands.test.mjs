// A small, renderer-free check against the actual skinned hand vertices.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { supportPouch } from '../src/world/linHands.js';

globalThis.self=globalThis;
globalThis.createImageBitmap=async()=>({width:1,height:1,close(){}});
globalThis.ProgressEvent??=class{constructor(type,data){Object.assign(this,{type},data);}};
const file=await readFile(new URL('../public/people/lin-close.glb',import.meta.url));
const {scene:lin}=await new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength),'');
const meshes={};
lin.traverse(o=>{if(o.isSkinnedMesh)meshes[o.material.name]=o;});
const body=meshes.portrait, suit=meshes.male_casualsuit03;
const {position,color,skinIndex,skinWeight}=body.geometry.attributes;
const before=color.clone(), cloth=suit.geometry.attributes.color;
const beforeCloth=cloth.clone();
const pose=body.skeleton.bones.map(b=>b.quaternion.clone());
const grip=supportPouch(lin);
let tints=0,folds=0;
for(let i=0;i<position.count;i++){
  const ratio=color.getX(i)/before.getX(i);
  if(Math.abs(position.getX(i))<.33)assert.equal(color.getX(i),before.getX(i));
  else if(ratio<.9)tints++;
}
for(let i=0;i<cloth.count;i++)if(beforeCloth.getX(i)!==cloth.getX(i))folds++;
assert.ok(tints>8000 && folds>60, 'Expected local pigment and cuff shading');

// Pose the pouch in Lin's frame at the height and scale of the mission socket.
const bag=new T.Mesh(new T.BoxGeometry(.34,.014,.24));
lin.scale.setScalar(1.74/1.684);
lin.add(bag);
bag.position.set(-.045,1.181,.204);
bag.quaternion.set(.64816,-.14947,.14361,.73276).normalize();
bag.scale.setScalar(.82/lin.scale.x);
lin.updateMatrixWorld(true);

function pressure(id,dt){
  grip.restore();
  grip.solve(bag,dt,{id});
  lin.updateMatrixWorld(true);
  body.skeleton.update();
  const shadow=lin.getObjectByName('lin-grip-shadow');
  assert.ok(shadow.visible && shadow.matrixWorld.elements.every((x,i)=>Math.abs(x-bag.matrixWorld.elements[i])<1e-6));
  const field=shadow.geometry.attributes.color.array;
  assert.ok(field.every(Number.isFinite) && field.some(v=>v>.42));
  const mat=bag.matrixWorld.clone().invert().multiply(body.matrixWorld);
  const p=new T.Vector3(),closest={};
  for(let i=0;i<position.count;i++){
    if(Math.abs(position.getX(i))<.33)continue;
    body.getVertexPosition(i,p).applyMatrix4(mat);
    if(Math.abs(p.x)>.17 || Math.abs(p.z)>.12)continue;
    assert.ok(p.y>=.007,'A finger crossed the paper');
    let j=0;
    for(let k=1;k<4;k++)if(skinWeight.getComponent(i,k)>skinWeight.getComponent(i,j))j=k;
    const name=body.skeleton.bones[skinIndex.getComponent(i,j)].name;
    if(/^(index|middle|ring)_03_/.test(name)){
      const mm=(p.y-.007)*820;
      closest[name]=Math.min(closest[name]??Infinity,mm);
    }
  }
  assert.equal(Object.keys(closest).length,6);
  return closest;
}
const guarded=pressure('m1-opened',1);
for(const mm of Object.values(guarded))assert.ok(mm>0&&mm<1,'finger pad missed the envelope');
const relieved=pressure('m1-sealed',1);
assert.ok(relieved.index_03_r-guarded.index_03_r>2.5);
assert.deepEqual(pressure('m1-opened',0),relieved,'grip changed during pause');
grip.restore();
assert.equal(lin.getObjectByName('lin-grip-shadow').visible,false);
assert.ok(body.skeleton.bones.every((b,i)=>b.quaternion.equals(pose[i])),'IK leaked into idle');
console.log('PASS  Lin cuffs, six distal finger pads, local paper shadow, seal reaction and pause', {tints,folds,guarded,relieved});
