// Lin, bind-space facial correctives. Coordinates below are millimetres from
// the midpoint of the eye pivots, with +z facing out of the head. Keep the
// authored nine glTF weights untouched: r187 binds a track to the whole array.
import { DynamicDrawUsage } from 'three';

const {abs, max, min, exp, sin, PI} = Math;
const sat = x => max(0,min(1,x));
const ease = (a,b,v) => {const u=sat((v-a)/(b-a));return u*u*(3-2*u);};
const gauss = a => exp(-a*a);
const tau=2*PI;
export const actingNames = Object.freeze([
  'CheekRaise','NoseWing','BrowKnit','BrowBias','LipSpread','LipRound',
  'CornerBias','ChinRaise','LipSeal','CheekHollow','JawSlide','UpperLipRaise'
]);

// delta fields in the original undeformed head; lateral asymmetry is signed.
// Orbital rims remain in place so that the artist's eyelid fit survives a blink.
function fields(x,y,z,jawY) {
  const a=abs(x),side=x>=0?1:-1;
  const g=(px,py,sx,sy)=>gauss((a-px)/sx)*gauss((y-py)/sy);
  const skin=ease(-25,4,z)*ease(69,54,a)*ease(-139,-113,y)*ease(58,43,y);
  const rim=ease(5.6,10.5,abs(y+.65)) + ease(14,21,abs(a-29.5));
  const orbital=sat(rim);
  const cheek=g(36,-29,18,18),bag=g(33,-13,15,5.5);
  const furrow=g(21-.277*(y+54),-65,3.7,17);
  const fold=g(26-.25*(y+54),-62,6,18);
  const wing=g(14,-45,7.8,7),nostril=g(10,-50,5.4,3.8);
  const knit=g(15,16,13,10),brow=g(25,19,18,9);
  const frown=g(4+.13*(y-18),24,2.5,11);
  const corner=g(23,-78.4,11,9.9),plane=g(23,-78,17,13);
  const lip=g(2,-79,19,7.9),round=g(5,-78,17,10);
  const lower=ease(3,22,-jawY),centre=g(0,-80,17,8);
  const chin=g(5,-101,20,12),dimple=g(10,-92,16,4);
  const outer=side*ease(0,9,a),oral=ease(-3,8,z);
  const stretch=outer*(2.36*corner+.70*plane+.58*lip);
  const lift=g(11,-70,13,10)*(1-lower);
  const masseter=g(46,-57,14,18),hollow=g(40,-48,12,12);
  // Orbicularis contraction and zygomatic traction move the under-eye fat
  // and compress the cheek fold together. Nose flare is independent.
  const values=[
    [.53*outer*cheek, 2.10*cheek+.55*bag+.95*fold, 1.22*cheek+.61*bag-.83*furrow+.50*fold],
    [1.25*outer*wing,.91*wing+.25*nostril,.50*wing-.68*nostril],
    [-1.86*outer*knit,-1.49*knit,.80*knit-.95*frown],
    [.30*brow,2.80*outer*brow,.70*outer*brow],
    [stretch,1.42*corner+.29*fold,-1.12*corner-.76*round-.48*furrow],
    [-outer*(2.1*plane+.71*lip),-.77*corner+.30*lip,1.83*round+.68*corner],
    [.86*plane,2.35*outer*corner,.60*outer*corner-.52*outer*furrow],
    [-.32*outer*chin,1.67*chin+.48*lower*lip,.97*chin-.83*dimple+.33*lower*lip],
    [-.12*outer*centre,(lower-.5)*.29*centre,.50*centre+.33*lower*round],
    [-1.16*outer*masseter,-.70*masseter,-1.54*hollow-.34*furrow],
    [1.63*lower*g(3,-95,35,27),-.32*outer*chin,.65*lower*round],
    [.30*outer*lift,1.63*lift+.58*wing,.39*lift-.57*furrow]
  ];
  for(let j=0;j<values.length;j++) {
    const unit=.001*skin*orbital*(j>=4 && j!==9 ? oral : 1);
    for(let k=0;k<3;k++)values[j][k]*=unit;
  }
  return values;
}

// Coarticulation and thought beats. No frame integration: scrubbing and pause
// resolve to the exact same posture as playing the take continuously.
export function actingWeights(t,base,opts={}) {
  const jaw=sat(opts.jaw ?? base[1]/.226);
  const round=sat(opts.round ?? base[2]/.236);
  const lift=sat(base[4]||0), smile=sat(base[3]||0);
  const engaged=opts.engaged===false ? .36 : 1;
  const beat=tau*t/8;
  const side=sin(beat*2-.91)+.32*sin(beat*5+.41);
  const breath=.5+.5*sin(beat*2+.38*sin(beat));
  const question=sat(Number(opts.question)||0);
  const blink=sat(base[0]||0);
  const tension=opts.tension||0, relief=opts.relief||0;
  const vowel=sat(jaw*1.46);
  const active=opts.speaking===false&&jaw<.015?0:1;
  const closed=(1-ease(.006,.11,jaw))*(1-ease(.016,.15,round));
  const response=sat(lift*1.85+.19*question);
  const wide=sat((.44*jaw+smile*2.8)*(1-.90*round));
  const warmth=sat(.38*wide+.22*response+.24*blink+.055*breath+.049*engaged);
  return [
    sat(warmth+.21*relief),
    sat(.11+.32*breath+.36*jaw+.16*response+.22*tension),
    sat(.11+.26*engaged+.16*sin(beat*3-.7)-.34*response+.08*blink+.76*tension-.22*relief),
    .18*side+.37*response+.079*engaged-.29*tension+.18*relief,
    sat(wide-.22*tension),
    round*(.92-.18*jaw),
    (.12+.27*wide+.16*vowel)*side+.092*engaged,
    sat(.36*closed+.26*round+.11*breath+.085*engaged+.37*tension*(1-jaw)),
    closed*(.60+.24*breath),
    .63*jaw+.21*round+.061*breath,
    jaw*(.15+.36*sin(beat*3+.6)+.18*sin(beat*7)),
    active*sat(.24*wide+.59*vowel*(1-.54*round))
  ];
}

// Sparse deltas only for skin, eyebrows and short beard. Leaving eyes, teeth,
// clothes and hair unmodified keeps their original local coordinate frames.
export function buildActingFields(geometry) {
  const p=geometry.attributes.position;
  const jaw=geometry.morphAttributes.position?.[1];
  const slots=[],values=[];
  for(let i=0;i<p.count;i++){
    const x=p.getX(i)*1000,y=p.getY(i)*1000-1568.20,z=p.getZ(i)*1000-115.682;
    if(abs(x)>=69||y>=58||y<=-139||z<=-25)continue;
    const channels=fields(x,y,z,(jaw?.getY(i)||0)*1000);
    let peak=0;
    for(const xyz of channels)for(const d of xyz)peak=max(peak,abs(d));
    if(peak<.000001)continue;
    slots.push(i);
    for(const xyz of channels)values.push(...xyz);
  }
  return {indices:new Uint32Array(slots),deltas:new Float32Array(values)};
}

// Re-evaluate the surface differential on the animated patch. Pure position
// morphs would leave highlights painted onto the lip, cheek and eyelid.
function makeNormals(g,ids,rest) {
  const p=g.attributes.position,normal=g.attributes.normal;
  const out=normal.array,idx=g.index.array;
  const dirty=new Uint8Array(p.count),rim=new Uint8Array(p.count);
  const first=g.morphAttributes.position.slice(0,5).map(b=>b.array);
  const samples=[],tri=[],needed=[];
  for(const i of ids)dirty[i]=1;
  for(let i=0;i<p.count;i++){
    const k=3*i;
    if(abs(first[0][k+1])>.000001)dirty[i]=1;
    if(dirty[i])samples.push(k);
  }
  for(let j=0;j<idx.length;j+=3){
    const a=idx[j],b=idx[j+1],c=idx[j+2];
    if(!dirty[a]&&!dirty[b]&&!dirty[c])continue;
    tri.push(a*3,b*3,c*3);
    rim[a]=rim[b]=rim[c]=1;
  }
  for(let i=0;i<p.count;i++)if(rim[i])needed.push(3*i);
  const smooth=new Float32Array(out.length),final=new Float32Array(out.length);
  const triangles=new Uint32Array(tri),local=new Uint32Array(needed),write=new Uint32Array(samples);
  function normals(src){
    smooth.fill(0);
    for(let i=0;i<triangles.length;i+=3){
      const a=triangles[i],b=triangles[i+1],c=triangles[i+2];
      const d=src[b]-src[a],e=src[b+1]-src[a+1],f=src[b+2]-src[a+2];
      const h=src[c]-src[a],j=src[c+1]-src[a+1],k=src[c+2]-src[a+2];
      const x=e*k-f*j,y=f*h-d*k,z=d*j-e*h;
      for(let n=i;n<i+3;n++){
        const s=triangles[n];smooth[s]+=x;smooth[s+1]+=y;smooth[s+2]+=z;
      }
    }
    for(let j=0;j<write.length;j++){
      const i=write[j],x=smooth[i],y=smooth[i+1],z=smooth[i+2];
      const s=1/Math.sqrt(x*x+y*y+z*z+1e-36);
      smooth[i]*=s;smooth[i+1]*=s;smooth[i+2]*=s;
    }
  }
  normals(rest);
  const bindNormal=out.slice(),correction=out.slice();
  for(let i=0;i<out.length;i++)correction[i]-=smooth[i];
  normal.setUsage(DynamicDrawUsage);
  return w=>{
    const arr=p.array;
    for(let n=0;n<local.length;n++){
      for(let k=local[n],stop=k+3;k<stop;k++)final[k]=arr[k]+w[0]*first[0][k]+w[1]*first[1][k]+w[2]*first[2][k]+w[3]*first[3][k]+w[4]*first[4][k];
    }
    normals(final);
    for(let j=0;j<write.length;j++){
      const k=write[j],x=smooth[k]+correction[k],y=smooth[k+1]+correction[k+1],z=smooth[k+2]+correction[k+2];
      const norm=x*x+y*y+z*z;
      // At the contact edge of a blink and along the closed lip seam the
      // area of a small triangle can vanish. Fade back into the bind normal
      // as projected area collapses instead of letting a highlight invert.
      const scale=1/Math.sqrt(max(norm,1e-20));
      const bx=bindNormal[k],by=bindNormal[k+1],bz=bindNormal[k+2];
      const dot=(bx*x+by*y+bz*z)*scale;
      const strength=.94*ease(-.53,.54,dot);
      const nx=bx+strength*(x*scale-bx),ny=by+strength*(y*scale-by),nz=bz+strength*(z*scale-bz);
      const len=1/Math.sqrt(max(1e-20,nx*nx+ny*ny+nz*nz));
      out[k]=nx*len;out[k+1]=ny*len;out[k+2]=nz*len;
    }
    normal.needsUpdate=true;
  };
}

const active=new WeakMap();
export function bindActing(root) {
  if(active.has(root))return active.get(root);
  const layers=[];
  let skin=null;
  root.traverse(o=>{
    const name=o.material?.name;
    if(!o.isMesh||!['portrait','brows','whiskers'].includes(name)||!o.morphTargetInfluences)return;
    if(name==='portrait')skin=o;
    const g=o.geometry;
    const {indices,deltas}=buildActingFields(g);
    const p=g.attributes.position.setUsage(DynamicDrawUsage);
    const rest=p.array.slice();
    const normalPass=name==='portrait'&&g.index?makeNormals(g,indices,rest):null;
    layers.push((weights,base)=>{
      const a=p.array;
      for(let i=0,j=0;i<indices.length;i++){
        const k=indices[i]*3;
        let x=rest[k],y=rest[k+1],z=rest[k+2];
        for(let n=0;n<weights.length;n++){
          const v=weights[n];x+=v*deltas[j++];y+=v*deltas[j++];z+=v*deltas[j++];
        }
        a[k]=x;a[k+1]=y;a[k+2]=z;
      }
      p.needsUpdate=true;
      if(normalPass)normalPass(base);
    });
  });
  if(!skin)throw new Error('Lin acting layer: portrait mesh was not found.');
  const update=(dt,t,opts={})=>{
    const w=skin.morphTargetInfluences;
    const weights=actingWeights(t,w,opts);
    for(const apply of layers)apply(weights,w);
    return weights;
  };
  active.set(root,update);
  return update;
}
