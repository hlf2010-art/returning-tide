// From project root: CHROMIUM=/path/to/chrome node /path/to/rail-motion.mjs
// Local Playwright is resolved from the project or NODE_PATH. No server, Vite cache or network.
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {existsSync} from 'node:fs';
const { chromium } = createRequire(resolve('package.json'))('playwright');
const lens = existsSync('src/engine/linLens.js');
const errors = [];
const browser = await chromium.launch({
  executablePath:process.env.CHROMIUM || undefined,
  args:['--ignore-gpu-blocklist','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader'],
});
try {
  const page = await browser.newPage({viewport:{width:256,height:144},serviceWorkers:'block'});
  page.on('console', m=>{if(m.type()==='error'||/GL_INVALID/.test(m.text())) errors.push(m.text())});
  page.on('pageerror', e=>errors.push(e.message));
  const origin='http://127.0.0.1:47979';
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url()), p=url.pathname;
    if(url.origin!==origin) return route.abort();
    if(p==='/') return route.fulfill({contentType:'text/html',body:
      '<!doctype html><script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script>'});
    if(p==='/favicon.ico') return route.fulfill({status:204});
    if(!/^\/(src\/(engine|world)|node_modules\/three\/(build|examples\/jsm))\/[\w/.-]+\.js$/.test(p) || !existsSync('.'+p)) {
      errors.push('Missing or unexpected module '+p);
      return route.abort();
    }
    return route.fulfill({path:resolve('.'+p),contentType:'text/javascript'});
  });
  await page.goto(origin);
  const report=await page.evaluate(async useLens=>{
    const T=await import('three');
    const {ThinBatch,thinMesh,thinUniforms,THIN_PX}=await import('/src/world/thinMembers.js');
    const w=256,h=144,side=.035,cam=new T.PerspectiveCamera(60,w/h,.1,100);
    cam.zoom=1.6;cam.updateProjectionMatrix();
    const focalPx=h*.5*cam.projectionMatrix.elements[5];
    const cross=(2*side/Math.PI)*focalPx/(.5*THIN_PX*.5); // 50% coverage of mean width
    const renderer=new T.WebGLRenderer({antialias:false});
    renderer.setSize(w,h);
    const gl=renderer.getContext(), info=gl.getExtension('WEBGL_debug_renderer_info');
    const scene=new T.Scene(), batch=new ThinBatch();
    batch.member(0,-side/2,0,48,side,side);
    // Isolate coverage from changing lighting and autoexposure.
    const rail=thinMesh(batch,new T.MeshStandardMaterial({emissive:0xffffff,color:0}), 'probe-rail');
    scene.add(rail);
    const wall=new T.Mesh(new T.PlaneGeometry(200,200),new T.MeshBasicMaterial({color:0}));
    wall.position.z=-30;scene.add(wall);
    const raw=new T.WebGLRenderTarget(w,h,{depthTexture:new T.DepthTexture(w,h)});
    const out=new T.WebGLRenderTarget(w,h,{depthBuffer:false});
    const lens=useLens?(await import('/src/engine/linLens.js')).createLinLens(cam,false):null;
    // Sample actual depth in a separate pass. Red encodes distance, 0.25 m/level.
    const depthView=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
      uniforms:{depth:{value:raw.depthTexture}},depthTest:false,depthWrite:false,
      vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader:'uniform sampler2D depth; void main(){float z=texelFetch(depth,ivec2(gl_FragCoord.xy),0).r;float d=10./mix(100.,.1,z);gl_FragColor=vec4(d*4./255.,0.,0.,1.);}'
    }));depthView.frustumCulled=false;
    const strip=new Uint8Array(128*16*4);
    function sample(target){
      renderer.readRenderTargetPixels(target,w/2-64,h/2-8,128,16,strip);
      let peak=0,sum=0,empty=0;
      for(let x=0;x<128;x++){
        let p=0;
        for(let y=0;y<16;y++) {
          const v=strip[4*(x+128*y)];
          p=Math.max(p,v);sum+=v;
        }
        peak+=p;if(!p) empty++;
      }
      return {peak:peak/128,sum:sum/128,empty};
    }
    function draw(ratio,phase=.5,withLens=false){
      const z=cross*ratio;
      cam.position.set(0,-phase*z/focalPx,z);
      renderer.setRenderTarget(raw);renderer.render(scene,cam);
      const base=sample(raw);
      const frame={ratio,z,...base};
      if(withLens){
        renderer.setRenderTarget(out);renderer.render(depthView,cam);
        const d=new Uint8Array(4);
        renderer.readRenderTargetPixels(out,w/2,h/2,1,1,d);
        frame.depthM=d[0]/4;
        frame.front=frame.depthM < z+15;
        if(lens){
          lens.aim({closeActive:true,headOffset:cam.position.clone().add(new T.Vector3(0,0,-1.2))},true,false,false);
          lens.capture(renderer,raw.depthTexture,w,h,false);
          lens.pass.render(renderer,out,raw);
          if(!lens.pass.enabled || !lens.pass.needsSwap) throw Error('Lin lens inactive');
          frame.lens=sample(out);
        }
      }
      return frame;
    }
    const frames=[];
    for(let j=-16;j<=16;j++) frames.push(draw(1+j*.01,.5,true));
    for(let j=15;j>=-16;j--) frames.push(draw(1+j*.01,.5,true));
    const near=draw(.3,.5,true),far=draw(2,.5,true);
    function stats(a) {
      const lo=Math.min(...a),hi=Math.max(...a);
      return {min:lo,max:hi,maxStep:Math.max(...a.slice(1).map((v,i)=>Math.abs(v-a[i])))};
    }
    const inspect=a=>({peak8:stats(a.map(f=>f.peak)),integrated8:stats(a.map(f=>f.sum)),
      blankFrames:a.filter(f=>f.empty===128).length,blankColumns:a.reduce((s,f)=>s+f.empty,0)});
    const sweep=(enabled)=>{
      thinUniforms.thinMinPx.value=enabled?THIN_PX:0;
      return inspect(Array.from({length:32},(_,j)=>draw(2,j/32)));
    };
    const result={size:[w,h],renderer:info?gl.getParameter(info.UNMASKED_RENDERER_WEBGL):'WebGL',three:T.REVISION,
      crossingM:cross,near,far,passes:frames.length,motion:inspect(frames),
      depthSwitches:frames.flatMap((f,i)=>i&&f.front!==frames[i-1].front?[i]:[]),
      depthErrors:frames.filter(f=>Math.abs(f.ratio-1)>.001 && Math.abs(f.depthM-f.z-(f.ratio<1?0:30))>.5).length,
      roundTripMaxError8:Math.max(...frames.map((f,i)=>Math.abs(f.peak-frames[frames.length-1-i].peak))),
      aroundSwitch:frames.slice(15,18),lens:useLens?inspect(frames.map(f=>f.lens)):null,
      onePixelDriftAt2x:{widening:sweep(true),disabled:sweep(false)},glError:gl.getError()};
    lens?.pass.dispose(); renderer.dispose();
    return result;
  },lens);
  console.log(JSON.stringify({...report,errors},(k,v)=>typeof v==='number'?+v.toFixed(4):v,2));
  if(errors.length||report.glError||!report.near.front||report.far.front||report.depthErrors||
    !report.near.peak||!report.far.peak||report.motion.blankFrames||report.depthSwitches.length!==2||
    report.onePixelDriftAt2x.widening.blankFrames||report.lens?.blankFrames) process.exitCode=1;
} finally {await browser.close()}
