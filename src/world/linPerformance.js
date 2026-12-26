// The eyes follow a point in the deformed skull's frame. The two authored
// gaze shapes move the pupil 2.46 mm laterally and +2.02 / -3.87 vertically.
import { Matrix4, Vector3, MathUtils } from 'three';
const { clamp, damp, smoothstep } = MathUtils;
const ramp = (t, a, b) => smoothstep(t, a, b);
const bell = (t, middle, width) => Math.exp(-(((t-middle)/width)**2));
const glance = (t, a, b) => ramp(t,a,a+.072)*(1-ramp(t,b,b+.088));
const blink = (t, s) => ramp(t,s,s+.065)*(1-ramp(t,s+.086,s+.204));

export function linReaction(cue, out) {
  const t = cue?.elapsed ?? 0;
  let seal=0, tension=0, relief=0, eyes=0, lid=0, tilt=0, closer=0, downward=0;
  const id=cue?.id;
  if (id === 'm1-opened') {
    // Notice the broken seal. Eyes find the listener first. Hold the stare
    // through the short question, then check the walkway before lowering the voice.
    seal=1-ramp(t,1.29,1.97);
    downward=1-ramp(t,1.30,1.394);
    tension=.46*bell(t,1.01,.75)+.63*bell(t,2.36,.67)+.74*bell(t,5.56,1.57);
    tilt=-.041*bell(t,2.4,.72)+.032*bell(t,4.51,.72);
    eyes=.61*glance(t,3.03,3.56)-.095*glance(t,4.67,5.03);
    lid=Math.max(blink(t,1.229),blink(t,3.587),blink(t,6.09));
    closer=ramp(t,1.22,3.51);
  } else if (id === 'm1-sealed' || id === 'm1-sealed-rewound') {
    const check=id==='m1-sealed-rewound';
    const lift=check?2.29:1.40;
    seal=1-ramp(t,lift,lift+.69);
    downward=1-ramp(t,lift+.02,lift+.15);
    relief=.23*bell(t,lift-.32,.57)+.73*bell(t,lift+1.26,.80)+.53*bell(t,lift+3.51,.92);
    lid=Math.max(blink(t,lift-.003),blink(t,lift+1.92));
    tilt=.045*bell(t,lift+1.06,.76);
    eyes=.17*glance(t,lift+1.88,lift+2.48);
    closer=ramp(t,lift+.04,lift+2.44);
  } else if (id === 'm1-offer') {
    eyes=-.28*glance(t,1.79,2.29)+.32*glance(t,5.41,5.92)-.32*glance(t,9.29,10.11);
    lid=Math.max(blink(t,1.83),blink(t,6.54),blink(t,10.78));
    tension=.34*bell(t,5.88,1.03)+.26*bell(t,9.65,.85);
    tilt=.034*bell(t,11.87,.95);
  } else if (id === 'm1-accept') {
    eyes=-.33*glance(t,.23,1.10);
    lid=Math.max(blink(t,1.79),blink(t,4.04),blink(t,7.60));
    tension=.56*bell(t,8.94,.49);
  }
  out.seal=seal; out.downward=downward; out.tension=tension; out.relief=relief;
  out.eyes=eyes; out.blink=lid; out.tilt=tilt; out.closer=closer;
  out.timed=id==='m1-opened'||id==='m1-offer'||id==='m1-accept'||id==='m1-sealed'||id==='m1-sealed-rewound';
  return out;
}

export function bindLinPerformance(head, eyes) {
  const boneIndex=eyes.skeleton.bones.indexOf(head);
  const bind=eyes.skeleton.boneInverses[boneIndex];
  const inverse=new Matrix4(), p=new Vector3();
  const desired={}, pose={seal:0,downward:0,tension:0,relief:0,eyes:0,blink:0,tilt:0,horizontal:0,vertical:0};
  function animate(dt, cue, baseBlink, holding, interacting) {
    if (dt<=0) return pose;
    linReaction(cue,desired);
    for (const k of ['seal','tension','relief','tilt','downward','eyes']) {
      let v=desired[k];
      if (!holding && (k==='seal'||k==='downward')) v=0;
      pose[k]=damp(pose[k],v,k==='eyes'||k==='downward'?47:14,dt);
    }
    // Keep the cut on his reaction after the take ends, until the player
    // actually leaves dialogue. Never pull in on silent fallback or the bag UI.
    pose.closer=holding && interacting ? Math.max(pose.closer||0,desired.closer) : 0;
    pose.blink=desired.timed ? desired.blink : baseBlink;
    return pose;
  }
  function sight(aim, beat, dt) {
    if (dt<=0) return;
    inverse.multiplyMatrices(head.matrixWorld,bind).invert();
    p.copy(aim).applyMatrix4(inverse);
    p.y-=1.56820; p.z-=.115682;
    p.normalize();
    // The measured iris centre sits slightly above the aperture midpoint.
    // Use a bounded vestibulo-ocular correction on small head turns. During
    // the seal check the task object takes priority over eye contact.
    const x=clamp(5.35*p.x,-.75,.75)*(1-.84*pose.downward)+beat[3]+pose.eyes;
    const up=p.y>0 ? 5.55*p.y : 3.6*p.y;
    const y=clamp(up-.11,-.77,.82)*(1-pose.downward)-beat[2]-.86*pose.downward;
    pose.horizontal=damp(pose.horizontal,clamp(x,-.96,.96),42,dt);
    pose.vertical=damp(pose.vertical,clamp(y,-.95,.94),42,dt);
  }
  return {animate,sight};
}
