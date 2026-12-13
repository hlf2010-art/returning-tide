// The projected colour is display-referred. Keep it in that space throughout
// this isolated camera pass (no second exposure or game tone mapper).
export const vertex = /* glsl */ `
  varying vec3 projector;
  varying vec3 world;
  uniform float seconds;
  #ifdef STREET
    attribute vec4 leaf;
    varying float leafLight;
    float windAt(vec2 id) {
      vec3 k = fract(id.xyx * vec3(.1073,.1099,.1131));
      k += dot(k,k.yzx + 23.4);
      return fract((k.x + k.y) * k.z) * 2. - 1.;
    }
    float turbulence(vec2 p) {
      vec2 i = floor(p), a = fract(p);
      a = a*a*(3.-2.*a);
      return mix(mix(windAt(i), windAt(i+vec2(1,0)), a.x),
                 mix(windAt(i+vec2(0,1)), windAt(i+1.), a.x), a.y);
    }
  #endif
  void main() {
    // Homogeneous projection from the source camera. Interpolating UVs
    // directly pinches texture across every foreground/background jump.
    projector = vec3(uv, 1.) * -position.z;
    vec3 p = position;
    #ifdef STREET
      // Gusts bend only the near canopy. Stiffness increases toward the
      // trunk, and along each branch toward the street edge.
      float limb = smoothstep(0.085, 0.23, min(uv.x, 1.0 - uv.x));
      float weight = limb * smoothstep(0.64, 0.82, uv.y) * (1.0 - smoothstep(17., 24., -p.z));
      // Let eddies travel downwind. A branch integrates a broad gust
      // while its tips react to local shear and flutter independently.
      vec2 flow = p.xy - seconds * vec2(1.3, .14);
      float gust = turbulence(flow * vec2(.68, .52) + 35.6);
      float twig = turbulence(flow * 2.35 + p.xy * 1.5);
      float flutter = turbulence(flow * 5.9 + p.yx * 3.5);
      float bend = gust * .055 + twig * .023 + flutter * .008;
      float lift = turbulence(.93 * flow.yx + 19.1) * .022 + twig * .011 - flutter * .008;
      p += weight * vec3(bend, lift, .47 * bend - .8 * lift);
      // Each visible tip rolls about its own petiole and pitches into the
      // wind. Convert the lever arm to metres before the camera transform.
      leafLight = 0.;
      if (leaf.w > 0.) {
        float phase = leaf.z;
        float pulse = seconds * (8.9 + 1.17 * phase) + phase;
        float roll = .135 * sin(pulse + 1.8 * twig) + .14 * gust + .084 * sin(3.8*seconds + phase);
        float pitch = .49 * cos(pulse * .78 + phase) + .29 * twig;
        vec2 arm = leaf.xy * (-position.z / 959.82);
        vec2 foreshortened = vec2(cos(pitch), 1.) * arm;
        vec2 turn = mat2(cos(roll), sin(roll), -sin(roll), cos(roll)) * foreshortened;
        p += leaf.w * vec3(turn - arm, sin(pitch) * arm.x);
        leafLight = leaf.w * (sin(pitch) * .18 + roll * .23);
      }
    #endif
    #ifdef WATER
      // Deep water dispersion, with a cross-wind component. Let waves
      // die into the unresolved strip by the opposite quay.
      float t = seconds;
      vec2 x = p.xz;
      float h = 0.025 * sin(dot(x, vec2(0.54, 1.7)) - 4.19*t)
              + 0.014 * sin(dot(x, vec2(-1.54, 3.75)) - 6.31*t)
              + 0.009 * sin(dot(x, vec2(2.94, 1.1)) - 5.55*t);
      p.y += h * (1.0 - smoothstep(46., 122., -p.z));
    #endif
    world = p;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`;

export const fragment = /* glsl */ `
  varying vec3 projector;
  varying vec3 world;
  uniform sampler2D plate;
  uniform float seconds;
  float hash(vec2 p) {
    vec3 q = fract(p.xyx * vec3(0.1031,0.1030,0.0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float bell(vec2 distanceToLight) {
    return exp(-dot(distanceToLight, distanceToLight));
  }
  #if defined(STREET) || defined(WATER)
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f*f*(3.0-2.0*f);
      return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+1.), f.x), f.y);
    }
  #endif
  #ifdef LOBBY
    vec3 highlight(vec2 p) {
      vec3 excess = texture2D(plate, p).rgb - textureLod(plate, p, 3.7).rgb;
      return max(excess, vec3(0.)) * smoothstep(0.083, 0.19, excess.g);
    }
    // Separate reflected light from the stone at the virtual depth of the
    // wall behind the mirror plane. Bright caustics move through the inlay.
    vec3 reflectedLamps(vec3 c, vec2 p) {
      float side = smoothstep(0.08, 0.14, abs(p.x - 0.5));
      float lit = smoothstep(0.70, 0.845, c.r) * smoothstep(0.50, 0.725, c.g);
      float window = smoothstep(0.73, 0.88, c.b);
      float strength = side * max(lit, window) * (1. - smoothstep(0.305,0.334,abs(p.x-.5)));
      return strength * max(c - vec3(0.64,0.545,0.463), vec3(0.));
    }
    vec3 shade(vec3 color, vec2 uv) {
      // A change of bearing on a cylindrical shaft rotates its specular
      // half-vector by half the angle. The stone grain stays on the shaft.
      if (abs(uv.x - 0.5) > 0.34 && uv.y < 0.92) {
        vec2 point = vec2(uv.x, 1. - uv.y);
        float delta = sign(0.5 - uv.x) * cameraPosition.z * 0.023;
        color += 0.88 * (highlight(point + vec2(delta, 0.)) - highlight(point));
      }
      if (uv.y > 0.696 && abs(uv.x - 0.5) < 0.34) {
        vec3 ray = world - cameraPosition;
        float depth = mix(20., 9., smoothstep(0.718,0.834,uv.x));
        vec3 virtualPoint = cameraPosition - ray * (depth + cameraPosition.z) / ray.z;
        vec2 q = vec2(.5, .408) + virtualPoint.xy / depth * vec2(.61875, 1.1);
        vec3 mirror = texture2D(plate, q).rgb;
        color += smoothstep(0.696,0.733,uv.y) * (reflectedLamps(mirror, q) - reflectedLamps(color, uv));
      }
      float daylight = smoothstep(0.53, 0.93, uv.x) * sin(seconds * 1.27 + uv.x * 1.1);
      return color * (1. + daylight * 0.016);
    }
  #endif
  #ifdef STREET
    uniform sampler2D pearl, asphalt, letters, skyline, runner;
    varying float leafLight;
    // Far clouds use the actual view ray, independent of the canopy mesh.
    // Keep foliage opaque across subpixel gaps where there is no sky sample.
    float cloudMask(vec3 c) {
      return smoothstep(.45,.63,c.b) * smoothstep(.39,.61,c.g);
    }
    float line(vec2 p, vec2 a, vec2 b) {
      vec2 v = b - a;
      return 1.0 - smoothstep(0.4, 1.45, length(p - a - v * clamp(dot(p - a, v) / dot(v, v), 0., 1.)));
    }
    // One continuous paving plane between the crossing and the bottom
    // tread. Guide bars run straight between two bands of warning studs.
    vec3 pavement(vec3 color, vec2 px, vec2 uv) {
      float scale = (px.y - 538.) / 100.;
      vec2 q = (px - vec2(779.,638.)) / scale;
      vec2 grid = vec2((q.x + 166.) / 30., q.y / 4.75);
      vec2 tile = fract(grid);
      float warning = float((grid.y < 1. && q.x > -256. && q.x < 104.) ||
                            (grid.y >= 5. && q.x > -226. && q.x < -16.));
      float guide = float(grid.x >= 0. && grid.x < 1. && grid.y >= 1. && grid.y < 5.);
      float x = mod(q.x + 166., 7.5) - 3.75;
      float ridge = (1. - smoothstep(1.1,2.3,abs(x))) * smoothstep(.03,.26,min(tile.y,1.-tile.y));
      float stud = 1. - smoothstep(1.25,2.85, length(vec2(x,mod(tile.y*2.,1.)*5.-2.5)));
      float relief = guide * ridge + warning * stud;
      float joint = max(1.-smoothstep(.002,.044,min(tile.x,1.-tile.x)),
                        1.-smoothstep(.015,.15,min(tile.y,1.-tile.y)));
      float grain = noise(vec2(q.x*.72,q.y*3.1));
      float chips = hash(floor(grid));
      float wet = noise(q * vec2(.04,.23));
      vec3 sky = textureLod(plate,vec2(uv.x,1.-uv.y),3.3).rgb;
      vec3 stone = vec3(.225,.216,.203) + .094 * chips + .088 * grain + .065*wet;
      vec3 c = mix(stone,sky,.42);
      // Water pools in shallow depressions in the granite. Sample the
      // reflected sky through the opening above the steps, with broken
      // highlights at the seams and a dark strip under the lowest riser.
      float pool = noise(q*vec2(.022,.201) + vec2(14.,3.1)) + wet*.51 + grain*.14;
      float spec = smoothstep(.76,1.14,pool) * smoothstep(1.,21.,q.y);
      c += vec3(.174,.189,.202)*spec - .08 * exp(-max(q.y,0.)*.41);
      c += (warning + guide) * vec3(.042,.031,.013) + relief * (.082 - .034*x);
      c -= joint * (.085 - .032*wet);
      float edges = min(min(q.x+275.,111.-q.x), max(3.-q.x,9.-q.y));
      float cover = smoothstep(0.,17.,edges) * smoothstep(-.4,1.1,q.y) * (1.-smoothstep(27.3,29.,q.y));
      return mix(color,c,cover);
    }
    float stopSignal(vec2 p) {
      p.x = abs(p.x);
      float body = 1. - smoothstep(1.,2.,length(p-vec2(0.,-5.45)));
      body = max(body,line(p,vec2(.42,-2.7),vec2(.42,1.75)));
      body = max(body,line(p,vec2(.25,-2.7),vec2(3.,-1.9)));
      body = max(body,line(p,vec2(3.,-1.9),vec2(3.,1.8)));
      return max(body,line(p,vec2(1.13,.6),vec2(1.38,6.2)));
    }
    vec4 runningPose(float index, vec2 local) {
      vec2 cell = vec2(mod(index,10.),floor(index/10.));
      vec2 sheet = (cell+local)/vec2(10.,9.);
      return textureLod(runner,vec2(sheet.x,1.-sheet.y),.64);
    }
    // Prelit skeletal animation at 24 fps. At 21.4 m, the recorded
    // 2.41 m/s stride advances about 108 source-camera pixels per second.
    vec3 promenadeRunner(vec3 c, vec2 px) {
      float frame = min(89.,seconds*24.);
      vec2 offset = px - vec2(1488.-108.*seconds,532.);
      vec2 local = (offset/44.85+vec2(.9,2.1))/vec2(1.8,2.4);
      if (abs(local.x-.5) > .48 || local.y < .02 || px.y > 501.) return c;
      vec4 person = mix(runningPose(floor(frame),local),runningPose(ceil(frame),local),fract(frame));
      float post = abs(mod(px.x-1033.5+37.,74.)-37.);
      float rail = min(abs(px.y-491.4),post+max(0.,489.-px.y));
      float lamp = abs(px.x-1465.);
      float shield = smoothstep(1.1,2.65,rail) * smoothstep(1.05,2.4,lamp);
      shield *= smoothstep(5.8,8.,lamp+max(0.,px.y-457.));
      shield *= 1.-smoothstep(497.,501.,px.y);
      vec3 shade = person.rgb*vec3(.85,.85,.88)+person.a*vec3(.055,.059,.065);
      return c*(1.-person.a*shield)+shade*shield;
    }
    // A loaded Huangpu barge roughly 36 m long, moving upriver at 4.5 m/s.
    // The same daylight survey supplies the hull and water detail. Keep
    // the stern wash and reflected hull in river space behind the balusters.
    vec3 shipping(vec3 water, vec2 screen, float chop, float wave) {
      float t = seconds;
      float pxPerMetre = 959.82 / 285.;
      float abeam = 802. - 4.5 * pxPerMetre * t;
      vec2 p = screen - vec2(abeam,541. + .24*sin(t*2.23));
      p.y -= .003*p.x*sin(t*2.71+.4);
      float stern = p.x - 58.;
      float wake = exp(-max(stern,0.)*.027) * smoothstep(-4.,4.,stern);
      float spread = 1.8 + max(0.,stern)*.073;
      water += .135 * wake * bell(vec2((p.y+.65-2.*wave)/spread,0.)) * (.21+wave);
      if (abs(p.x) > 63. || p.y < -13. || p.y > 9.) return water;
      vec2 tex = vec2(308.4,660.) + p/.379;
      float x = tex.x;
      float roof = mix(647.,634.,smoothstep(353.,375.,x));
      roof += 4.*smoothstep(449.,452.,x) + 8.*smoothstep(456.,461.,x);
      roof -= 2.35*bell(vec2((x-285.)/36.,0.));
      float ends = smoothstep(146.,153.,x) * (1.-smoothstep(464.,469.,x));
      float side = smoothstep(roof-1.,roof+1.,tex.y);
      float keel = 659.6 - 2.4*smoothstep(411.,467.,x) - 1.8*(wave-.5);
      vec3 boat = textureLod(pearl,vec2(x/1280.,1.-min(659.,tex.y)/721.),1.12).rgb;
      vec3 hull = boat * vec3(.68,.68,.705) + vec3(.076,.091,.12);
      float shadow = smoothstep(-1.3,.15,p.y)*exp(-.36*max(p.y,0.)) * (.45+.48*chop);
      vec2 reflected = vec2(x+4.*(wave-.5),659.-max(p.y,0.)*2.52-6.*chop);
      vec3 mirror = textureLod(pearl,vec2(reflected.x/1280.,1.-reflected.y/721.),2.17).rgb;
      water = mix(water,mirror*.72+.05,ends*shadow*.83);
      float afloat = 1.-smoothstep(keel-1.,keel+1.,tex.y);
      return mix(water,hull,side*ends*afloat);
    }
    // The signal switches LED banks. Hold each pose for the whole timing
    // interval so the limbs do not stretch between successive symbols.
    float walkingSignal(vec2 p) {
      float phase = mod(floor((seconds-1.73)*5.2),3.);
      vec2 shoulder = vec2(.45,-2.55), hip = vec2(-.65,1.35);
      float man = 1. - smoothstep(.83,1.93,length(p-vec2(1.25,-5.3)));
      man = max(man,line(p,shoulder,hip));
      if (phase < 1.) {
        man = max(man,line(p,shoulder,vec2(-3.,-1.65)));
        man = max(man,line(p,vec2(-3.,-1.65),vec2(-4.15,.4)));
        man = max(man,line(p,shoulder,vec2(2.65,.05)));
        man = max(man,line(p,vec2(2.65,.05),vec2(4.55,-1.1)));
        man = max(man,line(p,hip,vec2(-4.5,5.75)));
        man = max(man,line(p,hip,vec2(3.7,6.)));
      } else if (phase < 2.) {
        man = max(man,line(p,shoulder,vec2(-1.7,.8)));
        man = max(man,line(p,shoulder,vec2(2.,1.)));
        man = max(man,line(p,hip,vec2(.25,6.4)));
        man = max(man,line(p,hip,vec2(-1.1,3.6)));
        man = max(man,line(p,vec2(-1.1,3.6),vec2(-4.1,4.35)));
      } else {
        man = max(man,line(p,shoulder,vec2(-2.35,-1.35)));
        man = max(man,line(p,vec2(-2.35,-1.35),vec2(-3.3,.9)));
        man = max(man,line(p,shoulder,vec2(2.9,.42)));
        man = max(man,line(p,vec2(2.9,.42),vec2(4.4,-.18)));
        man = max(man,line(p,hip,vec2(-2.35,6.14)));
        man = max(man,line(p,hip,vec2(2.25,3.)));
        man = max(man,line(p,vec2(2.25,3.),vec2(2.1,5.83)));
      }
      return man;
    }
    vec3 shade(vec3 color, vec2 uv) {
      if (uv.y < .57) {
        vec3 ray = world - cameraPosition;
        vec2 q = vec2(.5,.398) - ray.xy / ray.z * vec2(.57375,1.02);
        // A horizontal cloud deck moving with the wind. Its apparent speed
        // scales with elevation and vanishes continuously at the horizon.
        float elevation = max(0., ray.y / -ray.z);
        q += vec2(.0023, .00026) * elevation * seconds;
        vec3 cloud = texture2D(plate, q).rgb;
        // Reject mixed foreground/sky samples on both sides of a silhouette.
        // A brightness key by itself copies a displaced rim of the lamp.
        float agreement = 1.0 - smoothstep(.026,.073,length(color - cloud));
        float clear = smoothstep(.44,.66,textureLod(plate,q,2.25).b);
        float sky = cloudMask(color) * cloudMask(cloud) * agreement * clear;
        color = mix(color, cloud, sky * smoothstep(0.03, 0.2, elevation));
        color *= 1. + leafLight * (1. - cloudMask(color));
      }
      vec2 wharf = uv * vec2(1672.,941.);
      vec2 px = wharf - vec2(897.6,485.8);
      // Buildings lie across the river, independent of the geometry of
      // the nearest railings. Reproject them at the viewing direction.
      vec3 sight = world - cameraPosition;
      vec2 farPixel = vec2(836.,566.482) + sight.xy / -sight.z * vec2(959.82,-959.82);
      if (((wharf.x > 155. && wharf.x < 619.) || (wharf.x > 1340. && wharf.x < 1451.))
           && wharf.y > 371. && wharf.y < 520.) {
        vec2 uvFar = vec2(farPixel.x/1672.,1.-farPixel.y/941.);
        vec3 distant = textureLod(plate,uvFar,.21).rgb;
        // Reveal the blue facade from behind the thick left lamp pole.
        // Extend its nearest visible bay into the disoccluded sliver.
        if (farPixel.x > 176. && farPixel.x < 194. && wharf.x > 189.) {
          distant = textureLod(plate,vec2(194./1672.,uvFar.y),.45).rgb;
        }
        float opening = smoothstep(.33,.49,color.b) * smoothstep(-.01,.059,color.b-color.r);
        float visible = smoothstep(.44,.55,distant.b);
        if (wharf.x > 205. && wharf.x < 271.) {
          visible *= smoothstep(.45,.56,textureLod(plate,uvFar,2.2).b);
        }
        float field = smoothstep(371.,408.,wharf.y)*(1.-smoothstep(490.,518.,wharf.y));
        color = mix(color,distant,opening*visible*field);
      }
      // Project the same far bank seen from the promenade. Match the base
      // of the Pearl and the waterline, leaving the closer poles in front.
      if (wharf.x > 574. && wharf.x < 1386. && wharf.y > 177. && wharf.y < 521.) {
        vec2 bank = vec2(458.,702.) + (farPixel - vec2(797.,520.)) / .49;
        float span = smoothstep(574.,642.,wharf.x) * (1. - smoothstep(1315.,1386.,wharf.x));
        float ceiling = 360. - 183. * bell(vec2((wharf.x-797.)/120.,0.))
                              - 156. * bell(vec2((wharf.x-1118.)/145.,0.));
        float base = mix(520.,501.,smoothstep(991.,1014.,wharf.x));
        float fade = mix(56.,24.,bell(vec2((wharf.x-797.)/40.,0.)));
        span *= smoothstep(ceiling,ceiling+fade,wharf.y) * (1.-smoothstep(base-3.,base,wharf.y));
        if (wharf.x > 1010. && wharf.y > 486.) {
          // Preserve each post and the handrail in front of the buildings.
          float height = 491.4+max(1033.-wharf.x,0.)*.22;
          float post = min(abs(mod(wharf.x-1033.5+37.,74.)-37.),
                           min(abs(wharf.x-1014.),abs(wharf.x-1023.)));
          float rail = min(abs(wharf.y-height),post) + 1.5 * smoothstep(.14,.28,color.g);
          span *= smoothstep(.9,2.55,rail);
        }
        float lamp = min(abs(wharf.x-645.),abs(wharf.x-1069.));
        float head = (1.-smoothstep(6.,8.,lamp)) * smoothstep(440.,444.,wharf.y) * (1.-smoothstep(458.,463.,wharf.y));
        float bar = (1.-smoothstep(1.,2.15,lamp)) * smoothstep(456.,459.,wharf.y);
        float signal = (1.-smoothstep(11.,13.,abs(px.x))) * smoothstep(-14.,-11.,px.y);
        signal = max(signal,(1.-smoothstep(2.5,4.,abs(px.x))) * smoothstep(-19.,-15.,px.y));
        span *= 1.-max(max(head,bar),signal);
        vec2 st = vec2(bank.x/1672.,1.-bank.y/941.);
        vec3 city = textureLod(skyline,st,.99).rgb;
        // Drift only the low-contrast sky. Exclude the skyline contour.
        vec2 drift = vec2(.0034,.00036) * seconds * max(0.,.60-uv.y);
        vec3 cloud = textureLod(skyline,st+drift,1.1).rgb;
        float clear = smoothstep(.58,.73,textureLod(skyline,st,3.5).b);
        city = mix(city,cloud,clear * (1.-smoothstep(.016,.057,length(cloud-city))));
        vec3 haze = vec3(.631,.642,.701);
        float flank = 1.-smoothstep(582.,714.,wharf.x);
        vec3 farColor = mix(city,haze,.155 + .26*flank);
        farColor += flank * vec3(.064,.05,.04);
        color = mix(color,farColor,span);
      }
      // Project the real concrete uprights, shadowed shaft and five decks
      // between the collars, with a cool veil of distance haze.
      vec2 pier = farPixel - vec2(797.,340.8);
      if (abs(pier.x) < 9.6 && pier.y > -1. && pier.y < 92.) {
        vec2 coord = vec2(319.3,292.) + pier * vec2(1.79,1.83);
        vec3 shaftColor = textureLod(pearl, vec2(coord.x/1280., 1.-coord.y/721.), .89).rgb;
        float edge = (1. - smoothstep(7.2,9.6,abs(pier.x))) * smoothstep(-1.,2.,pier.y)
          * (1. - smoothstep(89.,92.,pier.y));
        color = mix(color, shaftColor * vec3(.783,.748,.733) + vec3(.049,.044,.071), edge);
      }
      // Keep the two recessed bands of Aurora Plaza from the daylight
      // photograph and resolve the raised characters on the curved wall.
      vec2 crown = farPixel - vec2(1204.,400.);
      if (abs(crown.x) < 17. && abs(crown.y - 6.) < 15.) {
        vec2 coord = vec2(1061.5,407.) + crown * vec2(1.81,1.86);
        vec3 facade = textureLod(pearl, vec2(coord.x/1280., 1.-coord.y/721.), .84).rgb;
        float sun = bell(vec2((crown.x - 7.)/7.,0.));
        float blend = (1. - smoothstep(14.,17.,abs(crown.x))) * (1. - smoothstep(12.,15.,abs(crown.y-6.)));
        vec3 metal = facade * vec3(.84,.78,.73) + (.21 * sun - .031) * vec3(1.,.71,.41);
        vec2 glyph = vec2(.5) + crown * vec2(1./28.,-1./14.);
        float ink = textureLod(letters, glyph, 2.8).a;
        float shadow = textureLod(letters, glyph + vec2(.023,.043), 3.).a;
        vec3 gold = vec3(.736,.658,.538) + sun * vec3(.254,.192,.102);
        vec3 sign = mix(gold * (1. - .12*shadow), vec3(.65,.207,.177) + .17*sun, ink);
        metal = mix(metal, sign, 1. - smoothstep(6.7,8.2,abs(crown.y)));
        color = mix(color, metal, blend);
      }
      color = promenadeRunner(color,wharf);
      // Connect the two returns of the raised handrail to the stair posts.
      if (wharf.y > 487. && wharf.y < 520.) {
        float rail = line(wharf, vec2(448.,492.), vec2(505.,500.4));
        rail = max(rail, line(wharf,vec2(448.,509.),vec2(505.,514.)));
        color = mix(color,vec3(.114,.103,.099),rail);
      }
      // Replace all static water between the piers. Rebuild the thin iron
      // bars over the live surface so dark troughs move behind them too.
      if (wharf.y > 509. && wharf.y < 551. && wharf.x > 548. && wharf.x < 975.) {
        float strip = smoothstep(519.,522.,wharf.y) * (1. - smoothstep(548.,551.,wharf.y));
        float boundary = min(wharf.x - 548., 975. - wharf.x);
        boundary = min(boundary, min(abs(wharf.x-651.)-23.,abs(wharf.x-832.)-12.));
        boundary = min(boundary, min(abs(wharf.x-897.5)-3.,abs(wharf.x - 771. + (wharf.y-531.)*.08)-2.5));
        strip *= smoothstep(.4,2.,boundary);
        // Only the long crests are resolved at this distance. Project the
        // current through the gaps in the railing onto the horizontal river.
        float depth = 6400. / max(wharf.y - 504.,14.);
        vec2 metre = vec2((wharf.x - 836.) / 960., 1.) * depth;
        float t = seconds;
        float swell = noise(metre * vec2(.091,.036) + vec2(t*.28,t*.19));
        float chop = noise(metre * vec2(.23,.075) + vec2(t*.79,-t*.46) + 1.2*swell);
        float wind = noise(metre * vec2(.49,.138) - vec2(t*.32,-t*1.12) - 1.4*chop);
        // Average short ripples toward the opposite bank where a pixel
        // covers several wave periods along the viewing direction.
        float footprint = depth * depth / 6400.;
        float ripples = .057 * (swell - .5) + .118 * (chop - .5) * (1.-smoothstep(7.,16.,footprint))
                      + .152 * (wind - .5) * (1.-smoothstep(4.,8.,footprint));
        // Resolve finer wavelets from the open water in the Bund photo.
        // Two layers advect at different speeds, displaced by the swell.
        vec2 sampleAt = vec2(wharf.x - 490.,wharf.y - 518.);
        vec2 a = (sampleAt * vec2(.97,1.27) + vec2(t*5.3+11.*chop,7.+1.8*t+4.*wind));
        vec2 b = (sampleAt * vec2(1.14,1.26) + vec2(591.-t*3.7+7.*wind,14.-t*1.9+4.*chop));
        float current = textureLod(pearl,a/vec2(1280.,721.),.55).g;
        float windlets = textureLod(pearl,b/vec2(1280.,721.),.63).g;
        float fine = .68 * (current-.596) + .51 * (windlets-.596);
        vec3 water = vec3(.51,.548,.595) + .58*ripples + fine + vec3(.104,.078,.04) * bell(vec2((wharf.x-946.)/32.,0.));
        water = shipping(water,farPixel,chop,wind);
        float x = wharf.x;
        float dx = min(abs(x-550.),abs(x-594.));
        dx = min(dx,min(abs(x-677.),min(abs(x-713.),min(abs(x-749.),abs(x-785.)))));
        dx = min(dx,min(abs(x-875.),min(abs(x-905.),min(abs(x-934.),abs(x-973.)))));
        float y = wharf.y - 512.8 + (x-770.)*.001;
        float posts = (1.-smoothstep(.65,1.72,dx)) * smoothstep(-2.,-.4,y);
        float iron = max(posts,1.-smoothstep(.79,1.89,abs(y)));
        iron = max(iron,.86*(1.-smoothstep(.38,1.03,abs(y-13.))));
        float glint = .126 * bell(vec2((y+1.)/.7,0.));
        color = mix(color,water,strip);
        // Raised coping and a landing separate the stairs from the water.
        float stair = smoothstep(516.,519.,wharf.y) * (1.-smoothstep(2.5,5.,abs(x-771.+(wharf.y-531.)*.08)));
        float open = smoothstep(3.,5.,abs(x-897.5)) * (1.-stair);
        float base = smoothstep(542.,543.6,wharf.y) * (1.-smoothstep(549.,551.,wharf.y));
        float joint = smoothstep(0.,1.4,abs(mod(x,52.)-26.));
        vec3 stone = vec3(.271,.269,.262) + .047*noise(wharf*.42) + .037*joint;
        stone += .16*bell(vec2((wharf.y-543.5)/.7,0.));
        color = mix(color,stone,base*open);
        color = mix(color,vec3(.116,.119,.127)+glint,open*iron*(1.-smoothstep(542.,544.,wharf.y)));
      }
      float red = 1.0 - smoothstep(1.67, 1.71, seconds);
      float green = smoothstep(1.73, 1.78, seconds);
      if (abs(px.x) < 19. && abs(px.y) < 37.) {
        vec2 p = px - vec2(0., 22.);
        // Shade the unlit lenses too, so no traces of a different symbol
        // appear below the LEDs when power switches between the two banks.
        vec2 lens = px.y < 11.0 ? px : p;
        float glass = 1.0 - smoothstep(7.8, 9.4, length(lens));
        float visor = 0.046 + 0.028 * smoothstep(-6., 8., lens.y);
        color = mix(color, vec3(visor, visor + .005, visor + .01), glass);
        // Integrate the small, bright symbols over each pixel so the
        // shoulders and legs keep their relative widths during the pan.
        float wait = 0., walk = 0.;
        for (int j = -1; j <= 1; j++) {
          for (int i = -1; i <= 1; i++) {
            vec2 delta = vec2(float(i),float(j)) * .43;
            wait += stopSignal(px + delta) / 9.;
            walk += walkingSignal(p + delta) / 9.;
          }
        }
        color += (red + 0.028) * (vec3(1.1,0.34,0.14)*wait + vec3(0.34,0.016,0.005)*bell(px/7.0));
        color += green * (vec3(0.53,1.1,0.72)*walk + vec3(0.01,0.32,0.15)*bell(p/7.0));
      }
      if (wharf.y > 637. && wharf.y < 680. && wharf.x > 390. && wharf.x < 901.) {
        color = pavement(color,wharf,uv);
      }
      // Continue the stone courses across the east end of the wall.
      if (wharf.x > 1442. && wharf.x < 1496. && wharf.y > 567. && wharf.y < 633.) {
        vec2 along = vec2(2843.-wharf.x,wharf.y);
        vec3 stone = textureLod(plate,vec2(along.x/1672.,1.-along.y/941.),.39).rgb;
        vec2 blend = 1.-smoothstep(vec2(21.,28.),vec2(26.,33.),abs(wharf-vec2(1469.,601.)));
        color = mix(color,stone*1.07,blend.x*blend.y);
      }
      // Resolve the street grain entirely on the ground plane. Retain
      // broad illumination only, plus actual markings, drain and foliage.
      if (wharf.x > 809. && wharf.y > 699.) {
        vec3 ray = world - cameraPosition;
        vec2 ground = vec2((uv.x-.5)*1.77778,-1.02) * 1.55 / (uv.y-.602);
        vec3 chip = texture2D(asphalt,ground*.164).rgb - vec3(.269,.275,.275);
        vec3 light = textureLod(plate,vec2(uv.x,1.-uv.y),2.51).rgb;
        float damp = noise(ground*vec2(1.41,3.25))*.68 + noise(ground*8.3)*.32;
        vec2 mirrored = vec2(.5,.398) - ray.xy/ray.z*vec2(.57375,-1.02);
        vec3 sky = textureLod(plate,mirrored + chip.xy*.12,3.6).rgb;
        float wet = smoothstep(.3,.82,damp - chip.r*2.);
        vec3 road = light * .96 + chip*1.87 + (wet-.45)*.042;
        road += (sky-vec3(.51,.55,.61)) * (.025+.102*wet);
        // Coarse stones remain visible at grazing incidence. The length
        // of their projected footprint decreases toward the curb.
        float stones = textureLod(asphalt,ground.yx*vec2(.064,.183)+.37,.56).r;
        road += (stones-.269)*1.35;
        float seam = abs(wharf.y-785.+.026*(wharf.x-1240.) + 2.1*noise(wharf*.055)
                         + 1.92*noise(wharf*.21));
        road -= (1.-smoothstep(.23,1.55,seam))*.103*smoothstep(.18,.81,damp);
        float z = wharf.y-700.;
        float lane = abs(wharf.x-970.-z*1.16) - 17. - .045*z;
        float paint = 1.-smoothstep(1.,6.,lane);
        if (wharf.x > 1314.) paint = max(paint,1.-smoothstep(2.,4.,abs(z-46.5)));
        float lid = 1.-smoothstep(.94,1.11,length((wharf-vec2(983.,890.))/vec2(69.,21.)));
        float leaf = smoothstep(.071,.119,color.r-color.b) * (1.-smoothstep(.49,.58,color.b));
        float crack = max(1.-smoothstep(.074,.158,color.g),smoothstep(.066,.14,light.g-color.g));
        float keep = max(max(leaf,paint),max(lid,crack));
        float cover = smoothstep(809.,842.,wharf.x) * smoothstep(699.,717.,wharf.y);
        color = mix(color,road,cover * (1.-keep));
      }
      // Intersect the view ray with the virtual signal behind the asphalt.
      // The reflection slides over the aggregate as the eye moves.
      if (uv.y > 0.77 && abs(px.x) < 68.) {
        vec3 ray = world - cameraPosition;
        vec3 virtualPoint = cameraPosition - ray * (11.33 + cameraPosition.z) / ray.z;
        vec2 reflected = virtualPoint.xy * (959.82/11.33) - vec2(61.6,-297.72);
        float wet = smoothstep(.77,.839,uv.y) * (.17 + .83 * smoothstep(.196,.45,color.g));
        float pores = noise(wharf * vec2(.173,.86));
        float puddle = noise(wharf * vec2(.091,.265) + pores);
        vec2 width = vec2(6. + 9.*puddle, 62.);
        reflected.x += (pores - .5) * 8.;
        wet *= .28 + .93 * smoothstep(.24,.78,puddle);
        color += wet * (red * vec3(.262,.018,.004) * bell(reflected / width)
          + green * vec3(.006,.198,.091) * bell((reflected - vec2(0.,22.)) / width));
      }
      // A cloud edge passes the eastern gap. Keep the horizon and sun
      // fixed while the patches of direct light travel over the street.
      if (uv.x > .58) {
        float t = seconds;
        float clear = smoothstep(.12,3.45,t);
        vec2 sun = farPixel - vec2(1320.,422.);
        float beam = sun.x - sun.y*.38 - 9.*t;
        float light = bell(sun/vec2(138.,79.)) * (.34+.66*clear);
        light += .32*bell(vec2((beam+23.)/19.,(sun.y-33.)/81.)) * clear;
        float surface = smoothstep(.24,.83,color.r);
        color += light * surface * vec3(.086,.056,.029);
        float warm = smoothstep(.62,.82,uv.x) * smoothstep(.27,.61,color.r);
        color *= 1. + warm * (clear-.5) * vec3(.138,.098,.061);
      }
      return color;
    }
  #endif
  #ifdef WATER
    // Two counter-propagating wind fields, sampled in metres. A filtered
    // incident radiance field preserves the broad reflected skyline and sun.
    vec3 shade(vec3 color, vec2 uv) {
      vec2 p = world.xz;
      float t = seconds, slope = clamp(23.0 / -world.z, 0., 1.);
      float resolved = 1.0 - smoothstep(0.2, 2.2, length(fwidth(p)));
      float a = noise(p * vec2(1.08, 3.1) + vec2(t*0.9,-t*1.7));
      float b = noise(p * vec2(2.83, 7.8) + vec2(-t*1.36,-t*2.55) + 1.2*a);
      float c = noise(p * vec2(6.85, 14.1) + vec2(t*1.5,-t*2.1) - 1.65*b);
      float wave = (a-0.5) * 0.65 + (b-0.5) * 0.9 + (c-0.5)*0.68;
      float slopeY = (dFdx(world.y) + dFdy(world.y)) * 0.7;
      vec2 offset = vec2(0.008*(b-0.5), 0.025*wave + slopeY);
      vec2 sampleUV = vec2(uv.x, 1. - uv.y) + offset * resolved;
      vec3 base = textureLod(plate, sampleUV, 3.45).rgb;
      vec3 light = textureLod(plate, vec2(sampleUV.x, 1.0 - max(0.08, 1.47 - uv.y + wave * 0.46)), 3.9).rgb;
      float glint = smoothstep(0.27, 0.81, wave) * light.r;
      vec3 tint = mix(vec3(1.), vec3(1.12,1.,0.89), smoothstep(0.6,0.94,uv.x));
      vec3 water = base + tint * (wave * 0.16 + glint * 0.13) * (0.34 + slope * 0.9);
      return mix(color, water, smoothstep(0.751, 0.778, uv.y) * mix(0.72, 1., resolved));
    }
  #elif defined(BANK)
    vec3 shade(vec3 color, vec2 uv) { return color; }
  #endif
  void main() {
    vec2 texcoord = projector.xy / projector.z;
    vec2 sampleAt = texcoord;
    #ifdef BANK
      // Match the five small observation pods in buildPearl(). Fit the
      // five complete bays between the two structural collars, keeping
      // the outside columns and the skyline in their surveyed locations.
      vec2 px = vec2(texcoord.x, 1. - texcoord.y) * vec2(1672., 941.);
      vec4 shaft = vec4(458., 13., 337., 524.);
      float endBay = 502.;
      if (abs(px.x - shaft.x) < shaft.y && px.y > shaft.z && px.y < shaft.w) {
        float v = (px.y - shaft.z) / (shaft.w - shaft.z);
        sampleAt.y = 1. - mix(shaft.z, endBay, v) / 941.;
      }
    #endif
    vec3 c = shade(textureGrad(plate, sampleAt, dFdx(texcoord), dFdy(texcoord)).rgb, vec2(texcoord.x, 1. - texcoord.y));
    float sensor = hash(gl_FragCoord.xy + floor(seconds * 48.0) * 4.7) - 0.5;
    c += sensor * (0.017 - 0.009 * c.g);
    gl_FragColor = vec4(c, 1.);
  }
`;
