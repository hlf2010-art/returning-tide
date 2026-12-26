// Old Lin SH05 only. The cornea, moving pupil and orbit are evaluated in
// separate frames. All distances in the shader are in millimetres.
const declarations = `
 varying vec4 linOrbit;
 varying vec3 linEx;
 varying vec3 linEy;
`;
const eyeVertex = `
 #include <morphtarget_vertex>
 float linBlink = 0.;
 #ifdef USE_MORPHTARGETS
   linBlink = morphTargetInfluences[0];
 #endif
 linOrbit = vec4(abs(transformed.x)*1000.-28.91,
                 transformed.y*1000.-1568.20,linBlink,sign(position.x));
 mat3 linBasis=mat3(normalMatrix);
 #ifdef USE_SKINNING
   linBasis*=mat3(skinMatrix);
 #endif
 linEx=normalize(linBasis[0]);
 linEy=normalize(linBasis[1]);
`;

// Upper and lower lid traces fitted to the projected boundaries of the
// actual deformed portrait. Blink also translates the globe slightly.
const eyeBase = `
 float xEye=linOrbit.x, yEye=linOrbit.y, bEye=clamp(linOrbit.z,0.,1.);
 float upperEye=1.29-.025*xEye*xEye
    - .047*pow(max(0.,-xEye-2.2),2.) + .009*pow(max(0.,xEye-5.),2.);
 float lowerEye=-5.86+.013*xEye*xEye+
    .104*pow(clamp(xEye-3.,0.,6.),2.)+.044*pow(max(0.,-xEye-5.),2.);
 upperEye=mix(upperEye, lowerEye+.68,bEye);
 lowerEye+=bEye*.88;
 float seamEye=yEye-lowerEye, lidEye=upperEye-yEye;
 float lidShadow=mix(.52,1.,smoothstep(-.23,2.8,lidEye));
 float rimEye=mix(.68,1.,smoothstep(.0,1.35,seamEye));
 float cornerEye=smoothstep(5.72,10.,abs(xEye));
 float innerEye=smoothstep(6.5,9.2,-xEye);
 float eyeOpen=1.-smoothstep(.48,.88,bEye);
 mat3 eyeSpace=mat3(normalize(linEx),normalize(linEy),normalize(cross(linEx,linEy)));
 vec3 linView=normalize(vViewPosition);
 vec3 linLook=linView*eyeSpace;
 // Retain the per-fibre iris texture and the original gaze. The iris sits
 // behind a curved, transparent surface; limit parallax at grazing angles.
 vec2 apex=(vMapUv-.5)*vec2(40.,-40.)+vec2(.155*linOrbit.w,.64);
 vec2 plane=apex-.90*linLook.xy/max(.72,linLook.z);
 float planeR=length(plane);
 float irisMix=1.-smoothstep(5.45,5.96,planeR);
 float fibers=smoothstep(1.86,2.57,planeR)*(1.-smoothstep(4.50,5.58,planeR));
 vec2 readEye=mix(apex,plane,1.-smoothstep(5.7,8.8,length(apex)));
 vec3 linBase=texture2D(map,.5+readEye*vec2(.025,-.025)).rgb;
 vec3 linIris=linBase*vec3(1.32,1.34,1.26)
    + fibers*vec3(.027,.013,.004)*(1.-smoothstep(-2.,3.0,plane.y));
 vec3 linWhite=linBase*mix(vec3(.84,.84,.84),vec3(.76,.57,.53),cornerEye);
 linWhite=mix(linWhite,vec3(.286,.112,.084),innerEye*.78);
 diffuseColor.rgb*=mix(linWhite,linIris,irisMix);
`;
const eyeNormal = `
 #include <normal_fragment_begin>
 // Re-evaluate normal after eye rotation. The source blendshapes move
 // positions only. Use a tighter central radius, then ease into sclera.
 vec2 scleraXY=vec2((xEye-1.51)*linOrbit.w,yEye+.09)/16.1;
 vec2 surge=apex/9.6 + (vec2(xEye*linOrbit.w,yEye)-apex)/16.1;
 vec2 linXY=mix(scleraXY,surge,.91*(1.-smoothstep(3.4,6.7,length(apex))));
 normal=normalize(eyeSpace*vec3(linXY,sqrt(max(.05,1.-dot(linXY,linXY)))));
`;
const eyeFilm = `
 // Thin tear layer. Modulate by the visible aperture and damp the
 // multiple punctual specular lights from the game's existing fill.
 vec3 linSpec=reflectedLight.directSpecular+reflectedLight.indirectSpecular;
 outgoingLight=max(vec3(0.),outgoingLight-.79*linSpec);
 outgoingLight+=diffuseColor.rgb*mix(.14,.28,irisMix);
 outgoingLight*=lidShadow*rimEye*(1.-.20*cornerEye);
 vec3 reflectedEye=reflect(-linView,normal);
 vec2 reflection=mix(reflectedEye.xy,apex*.21-vec2(0.,.36),.26);
 vec2 linPatch=reflection-vec2(-.35,-.17);
 float fadeEye=smoothstep(-.21,.56,reflectedEye.z)*eyeOpen*smoothstep(.03,.67,lidEye);
 float specFoot=min(.12,.38*length(fwidth(reflection)));
 vec2 wEye=vec2(.103,.072)+specFoot;
 vec2 qEye=linPatch/wEye;
 float windowEye=exp(-dot(qEye,qEye)*1.65)*(.085*.063/(wEye.x*wEye.y));
 float horizon=exp(-pow(abs((linPatch.y-.022)/.048),2.))*exp(-pow(abs((linPatch.x-.02)/.46),2.));
 vec2 q2=(reflection-vec2(.29,-.24))/(vec2(.123,.042)+specFoot);
 float quayEye=exp(-dot(q2,q2)*1.56)*(.042/(.042+specFoot));
 float skyEye=smoothstep(-.55,.24,reflection.y);
 outgoingLight+=fadeEye*(vec3(1.,.924,.768)*(3.88*windowEye+.046*horizon)
    +vec3(.68,.83,1.)*(.26*quayEye+skyEye*.026+.003));
 float wetWidth=.092+min(.43,.40*fwidth(seamEye));
 float meniscus=exp(-pow(abs((seamEye-.18)/wetWidth),2.))*.092/wetWidth;
 float wetAtten=smoothstep(.10,1.,lidEye)*(1.-smoothstep(4.7,7.8,abs(xEye)));
 float alongEye=.37+.40*sin(1.13*xEye+.7*linOrbit.w)+.16*sin(3.34*xEye);
 outgoingLight+=vec3(.80,.85,.92)*eyeOpen*wetAtten*meniscus*(.03+.39*max(0.,alongEye));
 #include <opaque_fragment>
`;

export function refineEyes(root) {
  root.traverse(o=>{
    if (!o.isSkinnedMesh || o.material?.name !== 'low-poly' || !o.material.map) return;
    if (o.morphTargetDictionary?.Blink !== 0 || !o.geometry?.attributes?.uv) return;
    const m=o.material;
    m.roughness=.235;
    m.envMapIntensity=.74;
    m.customProgramCacheKey=()=> 'lin-eye-film-v4';
    m.onBeforeCompile=shader=>{
      shader.vertexShader=declarations+shader.vertexShader.replace('#include <morphtarget_vertex>',eyeVertex);
      shader.fragmentShader=declarations+shader.fragmentShader
        .replace('#include <map_fragment>',eyeBase)
        .replace('#include <normal_fragment_begin>',eyeNormal)
        .replace('#include <opaque_fragment>',eyeFilm);
    };
    m.needsUpdate=true;
  });
}

// Cover the dark values projected onto the upper lid only while the lid
// is stretched down. Use its animated position to keep the lash line dark.
// The sampled linear reflectance comes from the local face atlas.
export function refineLids(root){
 root.traverse(o=>{
  if(!o.isSkinnedMesh)return;
  const m=o.material;
  if(m.name==='hair'){
   const shade=m.onBeforeCompile;
   m.customProgramCacheKey=()=> 'lin4-hair';
   m.onBeforeCompile=s=>{
    shade(s);
    s.fragmentShader=s.fragmentShader.replace('#include <opaque_fragment>',`
     // Keep the rough silver fibres readable under a strong grazing light.
     vec3 hairExcess=max(outgoingLight-vec3(.142),vec3(0.));
     outgoingLight-=hairExcess*hairExcess/(hairExcess+.095);
     #include <opaque_fragment>`);
   };
   return
  }
  if(m.name==='oral'){m.roughness=.87;m.color.setRGB(.83,.57,.42);return}
  if(m.name==='whiskers'||m.name==='brows'){
   m.roughness=.91;m.metalness=0;m.color.setRGB(.85,.81,.73)
   return
  }
  if(m.name!=='portrait')return;
  const prev=m.onBeforeCompile;
  m.customProgramCacheKey=()=> 'lin-lids-4';
  m.onBeforeCompile=s=>{
   prev(s);
   const attr='varying vec4 linRestEye;\n';
   s.vertexShader=attr+s.vertexShader.replace('#include <morphtarget_vertex>',`
    #include <morphtarget_vertex>
    linRestEye=vec4(abs(position.x)*1000.-28.91,position.y*1000.-1568.20,transformed.y*1000.-1568.20,0.);
    #ifdef USE_MORPHTARGETS
    linRestEye.w=morphTargetInfluences[0];
    #endif`);
   s.fragmentShader=attr+s.fragmentShader.replace('#include <map_fragment>',`
    #include <map_fragment>
    vec3 sideMm=rtBind*1000.-vec3(0.,1568.2,115.682);
    float sideN=smoothstep(34.,51.,abs(sideMm.x))*smoothstep(53.,79.,-sideMm.y)
      *(1.-smoothstep(125.,146.,-sideMm.y))*smoothstep(30.,64.,-sideMm.z);
    float leakN=smoothstep(.188,.38,diffuseColor.g)*sideN;
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.357,.175,.108),.92*leakN);
    float eX=linRestEye.x,eY=linRestEye.y,dyEye=linRestEye.z;
    float frontEye=smoothstep(.095,.112,rtBind.z);
    float insideLid=1.-smoothstep(7.4,12.,abs(eX));
    float baseLid=-5.86+.013*eX*eX+.104*pow(clamp(eX-3.,0.,6.),2.)+.044*pow(max(0.,-eX-5.),2.);
    float lidDepth=dyEye-baseLid-.8*linRestEye.w;
    float closeLid=frontEye*insideLid*smoothstep(.16,.97,linRestEye.w)
      *smoothstep(.23,1.67,lidDepth)*(1.-smoothstep(1.,6.,dyEye))*smoothstep(.18,1.45,eY-dyEye);
    diffuseColor.rgb+=max(vec3(0.),vec3(.313,.127,.076)-diffuseColor.rgb)*.77*closeLid;
    float tearEdge=frontEye*insideLid*(1.-smoothstep(.33,.86,linRestEye.w))*exp(-pow(abs((lidDepth+.25)/.57),2.));
    diffuseColor.rgb*=vec3(1.,.86,.81)*tearEdge+vec3(1.-tearEdge);
   `).replace('#include <opaque_fragment>',`
    vec2 lipPoint=vec2(rtBind.x*1000./21.,(rtBind.y-1.4898)*1000./4.75);
    float lipEdge=(1.-smoothstep(.67,1.22,length(lipPoint)))*smoothstep(.10,.118,rtBind.z);
    outgoingLight.b=mix(outgoingLight.b,min(outgoingLight.b,outgoingLight.r*.64),lipEdge*.91);
    outgoingLight+=tearEdge*(vec3(.022,.012,.008)+vec3(.068,.078,.09)*max(0.,sin(eX*.95+.58)));
    #include <opaque_fragment>`);
  };
 });
}
