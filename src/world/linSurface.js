import * as T from 'three'
import { weatherUniforms } from './materials.js'
function noiseTex(){
 let k=1789
 const rnd=()=>{k=k*16807%2147483647;return k/2147483647}
 let d=new Uint8Array(256*256*4)
 for(let j=0;j<256;j++)for(let i=0;i<256;i++){
  let o=(j*256+i)*4
  d[o]=255*rnd();d[o+1]=255*rnd();d[o+2]=128+Math.round(48*Math.sin(i*1.57)*Math.cos(j*1.57)+33*(rnd()-.5));d[o+3]=255
 }
 const tex=new T.DataTexture(d,256,256);tex.wrapS=tex.wrapT=T.RepeatWrapping;tex.generateMipmaps=true;tex.minFilter=T.LinearMipmapLinearFilter;tex.magFilter=T.LinearFilter;tex.needsUpdate=true
 return tex
}
let pores
export function surface(root){
 pores??=noiseTex()
 root.traverse(o=>{
  if(!o.isMesh)return
  o.castShadow=true;o.receiveShadow=true
  if(!o.isSkinnedMesh)return
  const m=o.material,n=m.name
  const eye=n==='low-poly',skin=n==='portrait',hair=n==='hair',fabric=/suit/.test(n)
  if(!skin&&!eye&&!hair&&!fabric)return
  if(hair){m.roughness=.86;m.color.setRGB(.78,.79,.81)}
  if(eye){m.roughness=.145;m.envMapIntensity=1.4}
  if(skin)m.roughness=m.roughnessMap ? .96 : .54
  if(fabric)m.roughness=.77
  m.customProgramCacheKey=()=>n+'rt6'
  m.onBeforeCompile=s=>{
   s.uniforms.rtGrain={value:pores}
   s.uniforms.linDay=weatherUniforms.dayGround
   s.vertexShader='varying vec3 rtBind;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nrtBind=position;')
   s.fragmentShader='uniform float linDay;uniform sampler2D rtGrain;varying vec3 rtBind;\n'+s.fragmentShader
   const common=`
    vec2 rtPlane=rtBind.xy+rtBind.z*vec2(.68,.21);
    vec3 rtN=texture2D(rtGrain,rtPlane*${skin?'12.':'6.'}).rgb-.5;
    vec3 rtD=texture2D(rtGrain,rtPlane*1.8).rgb-.5;
   `
   if(skin||fabric)s.fragmentShader=s.fragmentShader.replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
    ${common}
    normal=normalize(normal+${skin?'0.034':'0.13'}*rtN+.016*rtD);
    roughnessFactor=clamp(roughnessFactor+rtD.x*.09+rtN.y*.12,.28,.9);
    diffuseColor.rgb*=1.+.058*rtD.y+rtN.z*${skin?'.11':'.25'};
    `)
   if(skin){
    let light=T.ShaderChunk.lights_physical_pars_fragment.replace('reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );',`float lightCos = dot(geometryNormal,directLight.direction);
    float soft=max(0.,(lightCos+.29)/1.29);
    vec3 trans=vec3(.95,.46,.34)*max(soft-dotNL,0.);
    reflectedLight.directDiffuse += (irradiance+directLight.color*trans)*diffuseBRDF*(1.-F);`)
    s.fragmentShader=s.fragmentShader.replace('#include <lights_physical_pars_fragment>',light)
   }
   if(eye)s.fragmentShader=s.fragmentShader.replace('#include <opaque_fragment>',`
    outgoingLight+=diffuseColor.rgb*.145;
    vec3 V=normalize(vViewPosition);
    vec3 H=normalize(V+normalize(vec3(-.56,.60,.73)));
    float dd=max(dot(normal,H),0.);
    vec3 H2=normalize(V+normalize(vec3(.63,.3,.8)));
    outgoingLight+=vec3(1.,.94,.80)*pow(dd,550.)*2.4+vec3(.4,.66,1.)*pow(max(dot(normal,H2),0.),560.)*.76;
    #include <opaque_fragment>`)
   // A broad lamp from the stone embankment and blue spill from the water.
   // Fixed world directions: the light stays put as the player walks around him.
   // Limit the boost when direct lighting or the captured environment is strong.
   if(skin||hair||fabric)s.fragmentShader=s.fragmentShader.replace('#include <opaque_fragment>',`
    vec3 lnKey=normalize(mat3(viewMatrix)*vec3(-.89,.59,-.57));
    vec3 lnRim=normalize(mat3(viewMatrix)*vec3(.32,.43,.92));
    vec3 lnView=normalize(vViewPosition);
    float lnGain=(1.-smoothstep(.12,.85,linDay))*(1.-.92*smoothstep(.19,.62,dot(outgoingLight,vec3(.24,.65,.11))));
    float lnWrap=max(0.,(dot(normal,lnKey)+.26)/1.26);
    float lnBlue=max(0.,dot(normal,lnRim));
    float lnEdge=pow(1.-max(0.,dot(normal,lnView)),2.);
    vec3 lnBounce=vec3(.088,.111,.151)+vec3(1.,.78,.58)*lnWrap+vec3(.26,.44,.81)*lnBlue;
    outgoingLight+=lnGain*diffuseColor.rgb*lnBounce*${fabric?'.49':hair?'.44':'.64'};
    outgoingLight+=lnGain*(vec3(.016,.033,.061)*lnEdge*lnBlue+vec3(.037,.030,.024)*pow(max(0.,dot(normal,normalize(lnKey+lnView))),34.))*${skin?'1.0':'.46'};
    #include <opaque_fragment>`)
   // Keep the paper, fingers and other characters under their own lighting.
   // The practical's secondary reflection is broad on the cheek, tighter
   // along the glabella, alae and lower lip. All masks follow the rest mesh.
   if(skin)s.fragmentShader=s.fragmentShader.replace('#include <opaque_fragment>',`
    vec3 mm=1000.*(rtBind-vec3(0.,1.56820,.11568));
    float faceMask=smoothstep(-144.,-107.,mm.y);
    float neckMask=smoothstep(-227.,-128.,mm.y)*(1.-faceMask);
    float nightKey=(1.-smoothstep(.04,.68,linDay))*faceMask;
    float frontMask=smoothstep(-50.,-2.,mm.z);
    vec2 orbit=vec2((abs(mm.x)-29.)*.043,(mm.y+2.)*.084);
    float eyePocket=exp(-dot(orbit,orbit))*frontMask;
    vec2 planeOil=mm.xy/vec2(15.,44.);
    float oil=frontMask*(.4*smoothstep(16.,52.,mm.y)+.85*exp(-dot(planeOil,planeOil)));
    float rough=clamp(roughnessFactor,.28,.78);
    float keyShade=smoothstep(-.45,.95,dot(normal,lnKey));
    vec3 glossy=normalize(lnKey+lnView);
    float broad=pow(max(.0,dot(normal,glossy)),mix(54.,15.,rough));
    float pinpoint=pow(max(.0,dot(normal,glossy)),130.);
    float cold=pow(max(.0,dot(normal,normalize(lnRim+lnView))),34.);
    vec3 keyValue=outgoingLight*(vec3(.55,.58,.665)+vec3(.61,.55,.465)*keyShade);
    keyValue+=vec3(.051,.040,.033)*(broad*(.77+.55*oil)+pinpoint*(.42+.88*oil));
    keyValue+=vec3(.045,.088,.155)*lnBlue*lnEdge+vec3(.021,.041,.074)*cold;
    keyValue+=vec3(.019,.0039,.001)*lnBlue*(.5+lnEdge);
    // A wash of reflected water under the jaw and a little transmittance
    // at thin edges. Keep the vermilion dark inside the mouth.
    keyValue*=1.-.19*eyePocket;
    outgoingLight=mix(outgoingLight,keyValue,nightKey);
    outgoingLight*=1.-.30*neckMask;
    #include <opaque_fragment>`)
   if(fabric)s.fragmentShader=s.fragmentShader.replace('#include <opaque_fragment>',`
    float collar=1.-smoothstep(.043,.116,length(rtBind.xz-vec2(0.,.082)));
    float yNeck=smoothstep(1.25,1.43,rtBind.y);
    outgoingLight*=1.-.46*collar*yNeck;
    outgoingLight+=lnEdge*(vec3(.018,.029,.048)*lnBlue+vec3(.018,.011,.008)*lnWrap);
    #include <opaque_fragment>`)
   if(hair)s.fragmentShader=s.fragmentShader.replace('#include <opaque_fragment>',`
    float rim=pow(max(0.,1.-abs(dot(normal,normalize(vViewPosition)))),3.);
    // Compress the contrast of subpixel salt-and-pepper filaments before the
    // game's final sharpening pass, retaining highlights along the silhouette.
    vec3 strand=outgoingLight;
    float linFar=smoothstep(1.0,4.1,length(vViewPosition));
    float grey=smoothstep(.042,.086,abs(rtBind.x));
    float key=clamp(dot(normal,lnKey),0.,1.);
    vec3 silver=mix(vec3(.057,.052,.048),vec3(.102,.096,.090),grey)*(.61+.54*key);
    strand=mix(strand,silver,(.37+.17*linFar)*(1.-.54*linDay));
    strand+=vec3(.016,.031,.064)*lnBlue*rim;
    outgoingLight=strand/(1.+1.18*strand*(1.-linDay))+vec3(.005,.006,.009)*rim;
    #include <opaque_fragment>`)
  }
 })
}
