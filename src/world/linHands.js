import * as T from 'three';

const {clamp, damp, smoothstep} = T.MathUtils;
const digits = ['index','middle','ring','pinky','thumb'];
const vec = (x,y,z) => new T.Vector3(x,y,z);
const q = () => new T.Quaternion();
function frame(a,b) {
  const y=b.clone().normalize(), z=a.clone().cross(y).normalize();
  return q().setFromRotationMatrix(new T.Matrix4().makeBasis(y.clone().cross(z),y,z));
}

// The hand mesh is already curved in bind pose. These are offsets from its
// existing bends, not anatomical joint angles. Each row starts at the MCP.
const bends = [
  [.277, .070, -.106],
  [.245, .025, -.100],
  [.158, .072, -.024],
  [.275, .079, -.118],
  [-.09, -.16, -.230]
];

// Two-bone IK for the actual handoff prop. Target offsets are metres
// in the envelope frame. Its local Y is the outward normal, +Z is down.
export function supportPouch(root) {
  const saved = new Map();
  const arms=[1,-1].map(s=>{
    const suffix=s>0?'_l':'_r';
    const bone=name=>root.getObjectByName(name+suffix);
    const upper=bone('upperarm'), lower=bone('lowerarm'), hand=bone('hand');
    const hinge=lower.position.clone().cross(hand.position).normalize();
    const fingers=digits.map(n=>[1,2,3].map(j=>bone(n+'_0'+j)));
    const palm=frame(fingers[0][0].position.clone().sub(fingers[3][0].position), fingers[1][0].position);
    const flex=vec(1,0,0).applyQuaternion(palm), fan=vec(0,0,1).applyQuaternion(palm);
    // Left hand carries the weight. The right sits below the signature strip.
    const offset=s>0?vec(.182,.0302,.108):vec(-.196,.0302,.128);
    const grip=q().setFromAxisAngle(vec(0,1,0),s>0?-.067:-.114)
      .multiply(frame(vec(s*.55,0,-.835),vec(-s*.835,0,-.55))).multiply(palm.clone().invert());
    const spread=[.220, -.002, -.146, -.249, s>0?.246:.197];
    const pose=[upper,lower,hand,...fingers.flat()];
    for(const b of pose)saved.set(b,q());
    return {s,upper,lower,hand,fingers,flex,fan,offset,grip,spread,
      baseU:frame(hinge,lower.position).invert(),baseL:frame(hinge,hand.position).invert()};
  });
  dressWrists(root,arms);
  let posed=false, pressure=0, shadow;
  const angle=q();
  return {
    restore(){
      if(!posed)return;
      if(shadow)shadow.visible=false;
      for(const [b,r] of saved)b.quaternion.copy(r);
      posed=false;
    },
    solve(bag,dt=0,cue){
      if(!posed)for(const [b,r] of saved)r.copy(b.quaternion);
      posed=true;
      // A broken seal keeps the index pressed to the paper. On the normal
      // return it eases off as he checks the flap. Ignore the dialogue clock
      // when paused, and never animate the contact points in world space.
      const ease = cue?.id === 'm1-sealed' ? 1 : cue?.id === 'm1-sealed-rewound' ? .55 : 0;
      pressure=damp(pressure,ease,5,Math.max(0,dt));
      bag.updateWorldMatrix(true,false);
      const centre=bag.getWorldPosition(vec()), orient=bag.getWorldQuaternion(q());
      const size=root.getWorldScale(vec()).x;
      for(const {s,upper,lower,hand,fingers,flex,fan,offset,grip,spread,baseU,baseL} of arms){
        const target=offset.clone().applyQuaternion(orient).add(centre);
        const start=upper.getWorldPosition(vec());
        const axis=target.sub(start),a=lower.position.length()*size,b=hand.position.length()*size;
        const d=clamp(axis.length(),Math.abs(a-b)+.0001,a+b-.0001);axis.normalize();
        const pole=vec(.50*s,-.38,1).applyQuaternion(orient);
        pole.addScaledVector(axis,-pole.dot(axis)).normalize();
        const m=(a*a-b*b+d*d)/(2*d);
        const u=axis.clone().multiplyScalar(m).addScaledVector(pole,Math.sqrt(Math.max(0,a*a-m*m)));
        const l=axis.multiplyScalar(d).sub(u),h=u.clone().cross(l).normalize();
        const up=frame(h,u).multiply(baseU),fore=frame(h,l).multiply(baseL);
        upper.quaternion.copy(upper.parent.getWorldQuaternion(q()).invert().multiply(up));
        lower.quaternion.copy(up.clone().invert().multiply(fore));
        hand.quaternion.copy(fore.invert().multiply(orient).multiply(grip));
        for(let i=0;i<fingers.length;i++){
          for(let j=0;j<3;j++){
            const release=i===0 && j===0 && s<0 ? .058*pressure : 0;
            fingers[i][j].quaternion.setFromAxisAngle(flex,s*(bends[i][j]+release));
          }
          fingers[i][0].quaternion.premultiply(angle.setFromAxisAngle(fan,spread[i]));
        }
        upper.updateMatrixWorld(true);
      }
      if(!shadow){shadow=paperOcclusion(arms,bag);root.add(shadow);}
      shadow.visible=true;
      shadow.matrix.copy(root.matrixWorld).invert().multiply(bag.matrixWorld);
      shadow.updateMatrixWorld(true);
    }
  };
}

// Pigment in rest space follows the articulated mesh without a second UV set.
// The hands occupy a tiny, overlapping corner of the face atlas. Work in each
// wrist's coordinate system in mm, leaving the facial colour and AO intact.
const gaussian = x => Math.exp(-x*x);
const tinted = new WeakSet();
function dressWrists(root, arms) {
  root.traverse(o=>{
    if(!o.isSkinnedMesh || tinted.has(o.geometry))return;
    const skin=o.material.name==='portrait';
    if(!skin && o.material.name!=='male_casualsuit03')return;
    const {position,normal,color}=o.geometry.attributes;
    if(!color)return;
    const p=vec(),n=vec(),v=vec();
    for(const {s, hand, fingers, flex, fan} of arms){
      const index=o.skeleton.bones.indexOf(hand);
      if(index<0)continue;
      const origin=vec().setFromMatrixPosition(o.skeleton.boneInverses[index].clone().invert());
      const axis=hand.position.clone().normalize(), along=vec().crossVectors(fan,flex);
      const rows=fingers.map(([a,b,c],j)=>{
        const mcp=a.position.clone().multiplyScalar(1000);
        const pip=mcp.clone().addScaledVector(b.position,1000);
        const dip=pip.clone().addScaledVector(c.position,1000);
        const length=c.position.clone().normalize(), side=length.clone().cross(fan).normalize();
        const bed=vec().crossVectors(side,length).multiplyScalar(s);
        return {mcp,pip,dip,length,side,bed,scale:j===3?.78:1};
      });
      for(let i=0;i<position.count;i++){
        if(position.getX(i)*s<.33)continue;
        p.fromBufferAttribute(position,i).sub(origin).multiplyScalar(1000);
        const wrist=p.dot(axis);
        if(wrist < -75)continue;
        let r,g,b;
        if(!skin){
          // Deep roll at the cuff opening and a faded edge on the outer fold.
          r=g=b=1-.30*gaussian((wrist+4)/9)+.17*gaussian((wrist+28)/9);
        }else{
          n.fromBufferAttribute(normal,i);
          const dorsal=smoothstep(n.dot(fan)*s,.08,.8);
          const x=p.dot(flex), y=p.dot(along);
          const cuff=1-.36*gaussian((wrist-6)/16);
          let joint=0, nail=0, tendon=0;
          for(const {mcp,pip,dip,length,side,bed,scale} of rows){
            joint=Math.max(joint, Math.exp(-p.distanceToSquared(mcp)/105),
              Math.exp(-p.distanceToSquared(pip)/52),Math.exp(-p.distanceToSquared(dip)/38));
            const rail=mcp.dot(flex)*(.36+.64*y/94);
            tendon=Math.max(tendon,gaussian((x-rail)/3.4)*gaussian((y-64)/36));
            v.subVectors(p,dip);
            const u=v.dot(side)/(5.3*scale), t=(v.dot(length)/scale-16)/7.4;
            nail=Math.max(nail,(1-smoothstep(u*u+t*t,.66,1.35))*smoothstep(n.dot(bed),.4,.88));
          }
          const vein=gaussian((x-11+6*Math.sin(y*.058+s))/3.7)*gaussian((y-47)/24);
          const mottling=.036*Math.sin(.49*x+.6*y)*Math.cos(.33*x-.2*y+s);
          const base=cuff*(1+dorsal*(.075*tendon+.75*mottling-.10*vein));
          r=base*(.672-.032*joint+.18*nail);
          g=base*(.624-.125*joint+.195*nail);
          b=base*(.634-.10*joint+.237*nail);
        }
        color.setXYZ(i,color.getX(i)*r,color.getY(i)*g,color.getZ(i)*b);
      }
    }
    color.needsUpdate=true;
    tinted.add(o.geometry);
  });
}

// A small paper-local AO field computed once from the solved hand, rather
// than modifying the shared pouch face or switching on a city shadow map.
// The underlay is bounded by the envelope and hidden with the close rig.
function paperOcclusion(arms,bag) {
  const inv=bag.matrixWorld.clone().invert();
  const local=bone=>bone.getWorldPosition(vec()).applyMatrix4(inv);
  const spans=[];
  function span(a,b,r){
    const dx=b.x-a.x,dz=b.z-a.z;
    spans.push({x:a.x,z:a.z,dx,dz,r2:r*r,len2:dx*dx+dz*dz});
  }
  for(const {hand,fingers} of arms){
    span(local(hand),local(fingers[1][0]),.045);
    for(const [a,b,c] of fingers.slice(0,4)){
      const tip=local(c),direction=tip.clone().sub(local(b)).normalize();
      span(local(a),tip.addScaledVector(direction,.022),.014);
    }
  }
  const {width,height,depth}=bag.geometry.parameters;
  const geo=new T.PlaneGeometry(width,depth,48,34).rotateX(-Math.PI/2).translate(0,height/2+.00008,0);
  const p=geo.attributes.position, colors=new Float32Array(p.count*4);
  for(let i=0;i<p.count;i++){
    let shadow=0;
    for(const line of spans){
      const x=p.getX(i)-line.x-.002, z=p.getZ(i)-line.z-.004;
      const t=clamp((x*line.dx+z*line.dz)/line.len2,0,1);
      const d=(x-t*line.dx)**2+(z-t*line.dz)**2;
      shadow=Math.max(shadow,Math.exp(-d/line.r2));
    }
    colors[i*4+3]=.51*shadow;
  }
  geo.setAttribute('color',new T.BufferAttribute(colors,4));
  const m=new T.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false,
    polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,toneMapped:false});
  const ao=new T.Mesh(geo,m);
  ao.name='lin-grip-shadow';
  ao.matrixAutoUpdate=false;
  return ao;
}
