// The traffic models have no interior. Keep the new interior in its own
// instanced batch, drawn only with the near shell. Metres, nose at +Z.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const smooth = T.MathUtils.smoothstep;
export const cab = { rise: .131, rake: .331, brow: .028 };
export const wagon = { rise: .239, rake: .458, brow: .096 };

// The C-pillar appliqué lives in the imported lamp draw. Tint just
// that insert before changing the roof line. Keep both light clusters
// white in vertex colour so the lamp material remains authoritative.
export function pillarFinish(geo, profile) {
  const p = geo.attributes.position;
  const trim = new T.Color(profile === wagon ? 0x292c32 : profile === cab ? 0x687171 : 0x9a9da0);
  const color = new T.Uint8BufferAttribute(new Uint8Array(p.count * 3).fill(255), 3, true);
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) > .98 && p.getZ(i) < -.93 && p.getZ(i) > -1.8 && Math.abs(p.getX(i)) > .51)
      color.setXYZ(i, trim.r, trim.g, trim.b);
  }
  geo.setAttribute('color', color);
}

// The wheel centres, mirrors' mountings below the belt and licence plate
// frames stay in the same coordinates. Use the same map for both LODs.
// Transform the normals with the inverse transpose of its local Jacobian.
export function reshape(g, profile) {
  if (!profile) return;
  const { position: p, normal: n } = g.attributes;
  const { rise, rake, brow } = profile;
  function profileAt(y,z,out) {
    const roof = smooth(y,.81,1.48);
    const nose = smooth(z,.5,1.7);
    // Begin above the tyre envelope with a zero derivative at the sill.
    // A hard cutoff at the wheel arch wrinkles the front door's reflection.
    const aft = smooth(-z,.05,1.15);
    out.set(y + rise * roof + brow * nose * smooth(y,.751,1.19),
      z + roof * (.46 * rise * nose - rake * aft));
  }
  const pt = new T.Vector2(), dy = pt.clone(), dz = pt.clone(), normal = new T.Vector3();
  const eps = .001;
  for (let i=0;i<p.count;i++) {
    const y=p.getY(i), z=p.getZ(i);
    if (y <= .751) continue;
    profileAt(y,z,pt);
    profileAt(y+eps,z,dy); profileAt(y,z+eps,dz);
    dy.sub(pt).multiplyScalar(1/eps); dz.sub(pt).multiplyScalar(1/eps);
    p.setXYZ(i,p.getX(i),pt.x,pt.y);
    const a=n.getY(i), b=n.getZ(i);
    normal.set(n.getX(i)*(dy.x*dz.y-dy.y*dz.x),a*dz.y-b*dy.y,b*dy.x-a*dz.x).normalize();
    n.setXYZ(i,normal.x,normal.y,normal.z);
  }
  g.computeBoundingBox(); g.computeBoundingSphere();
}

export function cabinMesh(profile) {
  const parts=[];
  function part(geo, color, x,y,z, tilt=0) {
    const g=geo.index?geo.toNonIndexed():geo;
    g.rotateX(tilt); g.translate(x,y,z);
    g.deleteAttribute('uv');
    const c=new T.Color(color), a=new T.Uint8BufferAttribute(new Uint8Array(g.attributes.position.count*3),3,true);
    for(let i=0;i<a.count;i++) a.setXYZ(i,c.r,c.g,c.b);
    g.setAttribute('color',a);
    parts.push(g);
  }
  const box=(x,y,z,w,h,d,color,tilt=0)=>part(new T.BoxGeometry(w,h,d),color,x,y,z,tilt);
  const cushion=(x,y,z,w,h,d,color,tilt=0)=>part(new RoundedBoxGeometry(w,h,d,1,.052),color,x,y,z,tilt);
  const rise=profile?.rise || 0;
  // Bulkheads, parcel shelf, door linings and windscreen scuttle.
  box(0,.56,0,1.57,.08,2.73,0x141619);
  for(const s of [-1,1]) box(s*.768,.734,-.1,.046,.47,2.42,0x252729);
  box(0,.918,-1.31,1.42,.1,.42,0x2f3236);
  cushion(0,.85,.825,1.46,.236,.437,0x292c31,.074);
  box(0,1.009,.698,.36,.124,.043,0x131519,.21);
  box(0,1.34+rise,.318,.232,.071,.044,0x191c20);
  box(0,1.39+rise,.32,.026,.097,.035,0x151a1b);
  // Two rows, with gaps between the posts. The rear row sits lower.
  const hide=profile===cab ? 0x48423a : profile===wagon ? 0x795845 : 0x393d42;
  for (const s of [-1,1]) for(const rear of [false,true]) {
    const x=s*.399, z=rear?-.976:-.08, y=(rear?1.14:1.201)+rise*.46;
    cushion(x,.851,z,.483,.462,.153,hide,-.174);
    for(const side of [-1,1]) box(x+side*.08,1.099,z-.045,.017,.202,.018,0x757879);
    cushion(x,y,z-.06,.26,.18,.143,hide,-.12);
  }
  // Steering wheel and driver. Keep them behind the glass under all LODs.
  part(new T.TorusGeometry(.164,.018,5,18),0x17181a,.399,.961,.528,-.44);
  box(.399,.96,.535,.172,.091,.063,0x252525,-.44);
  const head=1.238+rise*.43;
  const oval=(x,y,z,w,h,d,tone)=>part(new T.SphereGeometry(1,10,8).scale(w,h,d),tone,x,y,z);
  oval(.398,.948+rise*.21,.089,.226,.258+rise*.22,.137,0x282c32);
  oval(.39,head,.079,.085,.121,.104,0x836552);
  oval(.39,head+.046,.051,.094,.104,.105,0x201f1d);
  for(const s of [-1,1]) {
    box(.398+s*.187,.917,.269,.088,.097,.346,0x262d37,-.25);
    oval(.398+s*.16,.97,.485,.036,.048,.066,0x896655);
  }
  if (profile === wagon) {
    // Rails follow the raised roof and end ahead of the rear glass.
    for (const side of [-1,1]) {
      for (const z of [-.96,.32]) box(side*.49,1.677,z,.048,.109,.115,0x26292b);
      cushion(side*.49,1.722,-.32,.055,.042,1.54,0x61686d);
    }
  }
  const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.78});
  mat.name='cabin';
  return new T.Mesh(mergeGeometries(parts),mat);
}

// Satin aero covers for the high-roof variants. The discs, vanes and
// centre bosses share one instanced draw and the original axle stream.
export function wheelCovers(profile) {
  const parts = [], dark = profile === wagon;
  function paint(g, color) {
    const geo = g.toNonIndexed();
    const c = new T.Color(color), rgb = new Float32Array(geo.attributes.position.count * 3);
    for (let i = 0; i < rgb.length; i += 3) c.toArray(rgb, i);
    geo.setAttribute('color', new T.BufferAttribute(rgb, 3));
    geo.deleteAttribute('uv');
    parts.push(geo);
  }
  for (const side of [-1,1]) for (const [y,z] of [[.3884,1.568],[.3524,-1.446]]) {
    const disc = (r, x, depth, color) => paint(new T.CylinderGeometry(r, r, depth, 24)
      .rotateZ(Math.PI/2).translate(side*x, y, z), color);
    disc(.221, .968, .012, dark ? 0x222328 : 0x454b50);
    disc(.058, .978, .015, 0x84878a);
    disc(.032, .987, .006, 0x303438);
    const count = dark ? 5 : 8;
    for (let i = 0; i < count; i++) {
      const a = i * 2 * Math.PI / count;
      const spoke = new T.BoxGeometry(.009, .158, dark ? .035 : .062);
      spoke.rotateX(dark ? -.21 : .19).translate(0, .134, 0).rotateX(a);
      paint(spoke.translate(side*.977, y, z), dark ? 0xb3b5b6 : 0x8c9299);
    }
  }
  const material = new T.MeshStandardMaterial({ vertexColors:true, metalness:.57, roughness:.31 });
  material.name = 'aero-cover';
  return new T.Mesh(mergeGeometries(parts), material);
}
