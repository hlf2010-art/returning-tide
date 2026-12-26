// Apply after surface() and refineLids(). The GLB remains self-contained for
// DCC playback. Real-time shading adds lip ridges and a moist inner boundary.
const applied = new WeakSet();
export function refineMouth(root) {
  root.traverse(o => {
    const m = o.material;
    if (!o.isMesh || !['portrait','oral'].includes(m.name) || applied.has(m)) return;
    applied.add(m);
    const before = m.onBeforeCompile, cacheKey = m.customProgramCacheKey();
    m.customProgramCacheKey = () => cacheKey + '/oral-v5/' + m.name;
    if (m.name === 'oral') {
      m.roughness = .52;
      m.color.setRGB(.94,.92,.88);
      m.onBeforeCompile = (s, renderer) => {
        before.call(m,s,renderer);
        // Shadow-map texels can span several millimetres here. Retain the
        // warm reflected light in occluded incisor tips and along the tongue.
        s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>',`
          vec3 linBounce = diffuseColor.rgb * vec3(.25,.228,.204);
          outgoingLight = max(outgoingLight * vec3(.93,.85,.71), linBounce) + .06 * diffuseColor.rgb;
          outgoingLight = min(outgoingLight, diffuseColor.rgb * .72 + vec3(.013,.006,.004));
          vec3 linKnee = max(outgoingLight - vec3(.128,.112,.098),vec3(0.));
          outgoingLight -= linKnee * linKnee / (linKnee + .11);
          #include <opaque_fragment>`);
      };
    } else {
      m.onBeforeCompile = (s, renderer) => {
        before.call(m,s,renderer);
        const varying = 'varying vec3 linLipBind;\n';
        s.vertexShader = varying + s.vertexShader.replace('#include <begin_vertex>',`
          #include <begin_vertex>
          linLipBind = position * 1000. - vec3(0.,1568.2,115.682);`);
        s.fragmentShader = varying + s.fragmentShader.replace('#include <lights_physical_fragment>',`
          float linLX = abs(linLipBind.x);
          float linLY = linLipBind.y + 79.16 - .00272 * linLX * linLX;
          float linRim = 1. - smoothstep(16.,23.4,linLX);
          float linBand = linRim * smoothstep(11.,17.,linLipBind.z);
          float linVerm = linBand * (1.-smoothstep(3.7,7.1,abs(linLY)+.006*linLX*linLX));
          float linWet = linBand * exp(-.40 * linLY*linLY);
          float linS = linLipBind.x * 6.8 - linLY * linLipBind.x * .055;
          float linFold = sin(linS + 1.12*sin(linS*.38-.4*linLY) + .22*linLY);
          float linFurrow = .5+.5*linFold;
          linFurrow *= linFurrow * linFurrow;
          normal = normalize(normal + vec3(.029*linFold,.011*linFurrow,0.) * linVerm);
          diffuseColor.rgb *= vec3(1.) + linVerm*(vec3(.018,-.023,-.016)-.060*linFurrow);
          roughnessFactor = mix(roughnessFactor, .423+.064*linFurrow, .77*linVerm);
          roughnessFactor = mix(roughnessFactor, .309, .74*linWet);
          #include <lights_physical_fragment>`).replace('#include <opaque_fragment>',`
          // In grazing blue light the inward-facing mouth corners otherwise
          // catch the rim lamp despite lying under the lip.
          float linInner = (1.-smoothstep(12.,17.2,linLipBind.z))
                         * (1.-smoothstep(3.7,8.,abs(linLY)))
                         * (1.-smoothstep(22.,26.5,linLX))
                         * smoothstep(-5.,4.,linLipBind.z);
          vec3 linShade = vec3(.002,.001,.0008) + outgoingLight.r * vec3(.84,.49,.39);
          outgoingLight = mix(outgoingLight,min(outgoingLight,linShade),.93*linInner);
          #include <opaque_fragment>`);
      };
    }
    m.needsUpdate = true;
  });
}
