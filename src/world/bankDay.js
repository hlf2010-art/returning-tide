// Daylight cladding for the far bank. These are UV islands on the same solid
// meshes used at night. No projected screen coordinates, horizon or water in
// the atlas samples. Pixel bounds refer to the CC0 1280 x 721 photograph.
import * as THREE from 'three';
import { SKY, skyScan, skyRadiance } from './sky.js';
import { Batch } from './geo.js';
import { rng } from './canvas.js';
import { L } from './layout.js';

const walls = [
  [96, 472, 121, 588], [143, 511, 159, 583], [184, 488, 209, 529], [237, 477, 255, 538],
  [263, 476, 280, 535], [392, 449, 422, 524], [447, 463, 457, 578], [466, 480, 481, 583],
  [510, 422, 531, 489], [585, 483, 607, 591], [618, 493, 692, 597], [644, 379, 686, 478],
  [715, 369, 753, 537], [758, 528, 795, 572], [810, 437, 828, 530], [838, 435, 857, 532],
  [923, 411, 955, 461], [931, 484, 975, 591], [977, 449, 1008, 527], [1035, 397, 1090, 590],
  [1099, 420, 1118, 592], [1154, 493, 1170, 593], [1180, 513, 1194, 598],
];
// Wide podium shopfronts and narrow bands below parapets. Sampling towers
// for these floors used to repeat the tops of buildings below the canopy.
const arcades = [[758, 539, 800, 588], [803, 557, 861, 593], [704, 568, 750, 590],
  [877, 554, 931, 586], [646, 507, 685, 590], [266, 551, 323, 603]];
const at = (a, t) => THREE.MathUtils.clamp(a, -t, t) / t * .5 + .5;
const rect = (box, u, v, strength = 1) => [
  (box[0] + (box[2] - box[0]) * u) / 1280, 1 - (box[3] + (box[1] - box[3]) * v) / 721, strength,
];

// Each six-vertex wall of a batched BoxGeometry has its own window spacing.
// Keep fixed UVs when turning, walking, looking back or drawing the reflection.
function blockUvs(geo) {
  const { position: p, normal: n } = geo.attributes;
  const uvs = [], boxes = [];
  // (a piece is a box's 36 vertices, or a shaped tower's prism of any count: Batch records each piece's)
  const parts = geo.userData.parts || Array.from({ length: p.count / 36 }, () => 36);
  for (let j = 0, q = 0; q < parts.length; j += parts[q++]) {
    const end = j + parts[q], bounds = new THREE.Box3();
    for (let k = j; k < end; k++) bounds.expandByPoint(new THREE.Vector3().fromBufferAttribute(p, k));
    const c = bounds.getCenter(new THREE.Vector3()), d = bounds.getSize(new THREE.Vector3());
    const seed = Math.abs(Math.round(c.x * 57.31 + c.z * 127.119));
    const slot = c.x === 600 && c.z === 341 ? 19 : c.z === -120 && c.x === 560 ? -1 :
      c.z === 70 ? 9 :
      c.z === 150 ? 17 : c.z === -250 ? 11 : c.z === -330 ? 13 : c.z === -70 ? 12 :
      c.z === 12 ? 10 : c.z === 120 ? 15 : c.z === 250 ? 16 : seed % walls.length;
    const low = bounds.max.y < 46;
    const tile = slot < 0 ? [209, 547, 334, 605] : low ? arcades[seed % arcades.length] : walls[slot];
    for (let i = j; i < end; i++) {
      const front = Math.abs(n.getX(i)) > .5;
      const u = front ? at(p.getZ(i) - c.z, d.z / 2) : at(c.x - p.getX(i), d.x / 2);
      const v = at(p.getY(i) - c.y, d.y / 2);
      const [l, top, right, bottom] = tile;
      const contrast = .92 + .08 * Math.sin(c.x + c.z);
      boxes.push(l/1280, 1-bottom/721, (right-l)/1280, (bottom-top)/721);
      const span = (front ? d.z : d.x)*.94/(right-l);
      // Preserve the single clock and cornice of the stone tower.
      const whole = !low && (slot === 9 || slot === 17);
      uvs.push(u * (whole ? 1 : Math.max(1, span)),
        v * (whole ? .999 : THREE.MathUtils.clamp(d.y*.99/(bottom-top), .21, 6)),
        Math.abs(n.getY(i)) > .5 ? .08 : contrast);
    }
  }
  geo.setAttribute('tileBounds', new THREE.Float32BufferAttribute(boxes,4));
  return uvs;
}

function landmarkUvs(geo, name) {
  const p = geo.attributes.position, uvs = [];
  for (let i = 0; i < p.count; ++i) {
    const x = p.getX(i), z = p.getZ(i), y = p.getY(i);
    let sample;
    if (name === 'pearl-spheres') {
      // Project onto each curved envelope, preserving the simulated
      // environment reflection and the facets of the mirrored diamonds.
      const [h, r, a, b, size] = y < 120 ? [93, 25, 317, 498, 31] :
        y > 316 ? [342, 8, 322, 179, 9] : y > 245 ? [272, 22.5, 320, 266, 27] : [0, 1, 318, 320, 0];
      sample = rect([a-size, b-size, a+size, b+size], at(z+42, r), at(y-h, r), size ? 1 : .2);
    } else if (name === 'pearl-structure') {
      sample = rect([304, 297, 311, 463], at(z+42, 13), at(y-169, 100), .89);
    } else if (name === 'shanghai-tower') {
      const t = y / 632, u = at(z - 446 - (x - 1080) * .31, 46 - 21 * t);
      sample = rect([896, 155, 924 + (1-t) * 20, 398], u, t);
    } else if (name === 'swfc') {
      sample = rect([805, 326, 823, 404], at(z-314, 39), Math.max(0, (y-96)/336), .96);
    } else if (name === 'swfc-top') {
      sample = rect([785, 294, 818, 297], at(z-314, 39), at(y-462,30), .76);
    } else if (name === 'jinmao') {
      sample = rect([775, 362, 798, 520], at(z-201, Math.max(9, 27-y*.042)), y/421, 1);
    } else if (name === 'globes') {
      sample = rect([345, 531, 411, 587], at(z + (z < -120 ? 185 : 55), 24), at(y-30, 24));
    }
    uvs.push(...sample);
  }
  return uvs;
}

// Match the lower bank to the air in front of the towers. These objects
// also render into the river mirror. Depth must come from its own camera.
function shoreAir(material, landing) {
  const compile = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + '|bank-air-' + landing;
  material.onBeforeCompile = function (s, renderer) {
    compile.call(this, s, renderer);
    Object.assign(s.uniforms, { bankDay: SKY.day, bankMist: SKY.haze });
    const vary = 'varying vec3 shorePos;\n';
    s.vertexShader = vary + s.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nshorePos = (modelMatrix * vec4(position, 1.)).xyz;');
    s.fragmentShader = vary + 'uniform float bankDay, bankMist;\n' +
      s.fragmentShader.replace('#include <opaque_fragment>', `
        {
          ${landing ? `
          // The support piles sit in the deck's shadow. Break up the fascia
          // with patched concrete, tide staining and recessed mooring bays.
          float y = shorePos.y, z = shorePos.z;
          float sunlit = smoothstep(4.7, 5.3, y);
          float age = .75 + .16*sin(z*.18) + .07*sin(z*1.77);
          float under = .42 + .58*smoothstep(.35, 1.48, y);
          outgoingLight *= vec3(.21, .23, .24) * age * under * (.46 + 1.06*sunlit);
          ` : ''}
          float km = length(cameraPosition - shorePos) * .001;
          float density = cameraPosition.y < ${L.waterY.toFixed(4)} ? .252 + .45*bankMist : .093 + .27*bankMist;
          float path = 1. - exp(-km*density);
          outgoingLight = mix(outgoingLight, vec3(.41,.50,.61), path*bankDay);
        }
        #include <opaque_fragment>`);
  };
}

export function createBankCladding(group) {
  const sheet = { value: null }, strength = { value: 0 };
  const applied = new Set();
  for (const mesh of group.children) {
    const { name, geometry, material } = mesh;
    if (['pudong-quays', 'pudong-trees', 'pudong-masonry', 'bank-aerials'].includes(name)) {
      shoreAir(material, name === 'pudong-quays');
      continue;
    }
    const block = /^towers-(a|b|gold|white|green|violet)$/.test(name) || name === 'bank-podium';
    if (!block && !['swfc', 'swfc-top', 'shanghai-tower', 'jinmao', 'pearl-spheres', 'pearl-structure', 'globes'].includes(name)) continue;
    const uv = block ? blockUvs(geometry) : landmarkUvs(geometry, name);
    geometry.setAttribute('cladding', new THREE.Float32BufferAttribute(uv, 3));
    if (applied.has(material)) continue;
    applied.add(material);
    const compile = material.onBeforeCompile, key = material.customProgramCacheKey();
    const pearl = name === 'pearl-spheres';
    const stone = name === 'pearl-structure';
    material.customProgramCacheKey = () => key + '|bank-day-v4' + block + pearl + stone;
    material.onBeforeCompile = function (s, renderer) {
      compile.call(this, s, renderer);
      Object.assign(s.uniforms, { facadePhoto: sheet, claddingMix: strength, bankSun: SKY.sunDir, bankCover: SKY.cover, bankMist: SKY.haze });
      Object.assign(s.uniforms, { bankSky: skyScan.skyMap, bankScanReady: skyScan.loaded, bankClock: skyScan.time });
      const vary = 'varying vec3 vClad, bankPos, bankNormal;\n' + (block ? 'varying vec4 atlasRect;\n' : '');
      s.vertexShader = vary + 'attribute vec3 cladding;\n' + (block ? 'attribute vec4 tileBounds;\n' : '') + s.vertexShader.replace('#include <begin_vertex>',
        `#include <begin_vertex>
         ${block ? 'atlasRect = tileBounds;' : ''}
         bankPos = (modelMatrix * vec4(position, 1.)).xyz;
         bankNormal = mat3(modelMatrix)*normal; vClad = cladding;`);
      s.fragmentShader = vary + `uniform sampler2D facadePhoto;
        uniform sampler2D bankSky;
        uniform float bankScanReady, bankClock;
        ${skyRadiance}
        uniform float claddingMix, bankCover, bankMist; uniform vec3 bankSun;\n` + s.fragmentShader.replace('#include <opaque_fragment>', `
        if (claddingMix > .001 && vClad.z > 0.) {
          vec3 N = normalize(bankNormal), V = normalize(cameraPosition - bankPos);
          ${block ? `vec2 tile = vec2(1. - abs(mod(vClad.x,2.)-1.), fract(vClad.y));
          vec2 scale = atlasRect.zw*.95;
          vec3 texel = textureGrad(facadePhoto, atlasRect.xy + atlasRect.zw*tile, dFdx(vClad.xy)*scale, dFdy(vClad.xy)*scale).rgb;` :
          pearl ? 'vec3 texel = textureLod(facadePhoto, vClad.xy, 0.).rgb;' :
          'vec3 texel = texture2D(facadePhoto, vClad.xy, -.48).rgb;'}
          float light = max(dot(N,bankSun),0.);
          float edge = pow(1.0 - clamp(abs(dot(V,N)),0.,1.), 3.);
          if (any(isnan(texel)) || any(isinf(texel))) texel = vec3(.26,.33,.38);
          vec3 sun = mix(vec3(1.19,.96,.77),vec3(1.,.99,.97),smoothstep(.1,.5,bankSun.y));
          vec3 shade = mix(vec3(.20,.27,.38) + sun * light * .93, vec3(.59,.66,.76), bankCover);
          vec3 wall = pow(texel,vec3(1.21)) * shade * (.54+.54*smoothstep(8.,170.,bankPos.y));
          wall = mix(wall, vec3(dot(wall,vec3(.27,.60,.13))), .09);
          // Different parts of the glass wall reflect street, opposing
          // façades or open sky as the angle of incidence changes.
          vec3 ray = reflect(-V,N);
          float above = smoothstep(-.09,.20,ray.y + .075*sin(ray.z*11.));
          wall *= .75+.30*above;
          ${stone ? '' : `
          // A rough reflection of the *same* hemisphere as the sky and
          // the river. Vertical windows see opposing buildings at street
          // level. The upper panes see a progressively open sky.
          if (bankScanReady > 0.) {
            float openSky = above * smoothstep(15.,134.,bankPos.y);
            float gloss = clamp(.47 + texel.b - texel.r, .15, .92);
            vec3 sky = readSkyScan(bankSky,ray,bankSun,bankClock,4.15 - 1.9 * gloss);
            sky = mix(sky,vec3(.66,.71,.78),bankCover);
            vec3 reflected = mix(vec3(.066,.088,.109),sky,openSky);
            float fresnel = (.064+.25*edge)*(.54+gloss);
            float sparkle = pow(max(0.,dot(ray,bankSun)),310.) * (1.-bankCover);
            wall = mix(wall,reflected,fresnel) + (.48*gloss*openSky*sparkle)*sun;
          }`}
          ${block ? `
          // Low floors face the canopy and the undersides of arcades. The
          // recessed lobby and parapet use the same coordinates on every side.
          float floors = bankPos.y + 1.9*sin(atlasRect.x*32.);
          // Recessed spandrels. Filter subpixel storeys before projection
          // to avoid moire when walking along the opposite bank.
          float storey = floors / (3.7 + .54*atlasRect.x);
          float footprint = fwidth(storey);
          float ledge = 1. - smoothstep(.04,.19 + footprint*.26,abs(fract(storey)-.5));
          wall *= 1. - .31*ledge*(1.-smoothstep(.26,.62,footprint));
          float shop = smoothstep(5.,8.,floors) * (1.-smoothstep(10.,12.,floors));
          float shadeLine = 1. - smoothstep(.15,1.2,abs(floors-12.));
          wall *= (.63+.37*smoothstep(6.,47.,floors)) * (1.-.46*shop-.48*shadeLine);
          ` : ''}
          float km = length(bankPos-cameraPosition)*.001;
          // The main camera already passes through aerial perspective. The
          // reflected camera is submerged and never goes through that pass.
          float airPath = cameraPosition.y < ${L.waterY.toFixed(4)} ? 1. : .19;
          float veil = 1.-exp(-km*airPath*(.162+bankMist*.41+bankCover*.12) * (1.46-.72*smoothstep(7.,480.,bankPos.y)));
          wall = mix(wall, vec3(.41,.50,.61), veil);
          outgoingLight = mix(min(outgoingLight,vec3(1.7)), wall, .96*claddingMix*vClad.z);
        }
        #include <opaque_fragment>`);
    };
  }
  let requested = false, current = 0;
  return (day, near) => {
    if (!requested && day > .05) {
      requested = true;
      new THREE.TextureLoader().load('/skyline/shanghai.jpg', map => {
        map.colorSpace = THREE.SRGBColorSpace;
        map.anisotropy = 4;
        sheet.value = map;
        strength.value = current;
      });
    }
    current = near ? 0 : THREE.MathUtils.smoothstep(day, .13, .95);
    strength.value = sheet.value ? current : 0;
  };
}

// Infill behind the Bund-side Lujiazui promenade, and at roof level.
// Two merged draws independent of the number of towers.
export function bankBuildings(anchors) {
  const b = new Batch(), steel = new Batch(), r = rng(327);
  for (let z = -1050; z < 1050; z += 39 + 63*r()) {
    const w = 18 + 46*r(), h = 8 + 25*r();
    b.box(505+21*r(), 2, z, 24, h, w);
    b.box(505+21*r(), 2, z+w*.22, 27, h+4+8*r(), w*.38);
    for (let k = 0; k < 1+(r()*5|0); k++) {
      const height = 66 + 160*r(), x = 1000+290*r();
      b.box(x, 0, z+20*k, 28+25*r(), height, 16+23*r());
    }
  }
  for (const [x,z,w,d,h] of anchors) {
    if (h < 105) continue;
    const wh = w*(.31+.24*r()), dh = d*(.31+.22*r()), ch = 2+8*r();
    const px = x+(w*.58-wh)*(r()-.5), pz = z+(d*.58-dh)*(r()-.5);
    b.box(px, h-.4, pz, wh, ch, dh);
    // Off-centre plant rooms, rooftop chillers and occasional taller lift
    // heads. Keep them on the smallest 62% setback footprint of the tower.
    steel.box(px, h+ch-.4, pz, wh+.85, .86, dh+.85);
    if (r() > .33) {
      const width = wh*(.18+.32*r());
      b.box(px-wh*.19, h+ch, pz, width, 1.5+4.5*r(), dh*.56);
      for (let i = -1; i <= 1; ++i) steel.cyl(px+wh*.27, h+ch, pz+i*dh*.31, 1.5,1.3,2.2,6);
    }
    if (r() > .3) {
      steel.cyl(px, h+ch, pz+dh*.34, .2,.62, 5+17*r(), 5);
    }
  }
  return [b.mesh(new THREE.MeshBasicMaterial({color:0x141b27}),'bank-podium'),
    steel.mesh(new THREE.MeshLambertMaterial({color:0x73797d}),'bank-aerials')];
}

// The vertical face of the embankment is only a few pixels at the Bund.
// Make the top coping, the tide mark and the shadow beneath the landing
// distinct, even when individual masonry joints disappear into a pixel.
export function bankWall(x) {
  const b = new Batch();
  b.box(x + 20, -3, 0, 60, 9, 2400);
  b.box(x - 10, 5.77, 0, 1.0, .38, 2400);
  const r = rng(3217);
  for (let z = -1020; z < 1020; z += 12 + r()*29) {
    if (Math.sin(z*.034) > .31) continue;
    // Stocky fenders, projecting aprons and shadows under the deck.
    b.box(x-12.5, -2.6, z, 1.22, 5.12, 1.35+1.9*r());
    if (r() < .46) b.box(x-10.4, 2.17, z, .97, 2.3+r(), 5+7*r());
  }
  const material = new THREE.MeshLambertMaterial({ color: 0x646361 });
  material.onBeforeCompile = shader => {
    shader.uniforms.waterLevel = { value: L.waterY };
    shader.uniforms.quayFront = { value: x-10 };
    shader.vertexShader = 'varying vec3 quay;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nquay = position.zyx;');
    shader.fragmentShader = 'uniform float waterLevel, quayFront; varying vec3 quay;\n' + shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      float runoff = .06*sin(quay.x*.79 + .13*quay.y) + .07*sin(quay.x*.39);
      float salt = .11*sin(quay.x*.14) + .06*cos(quay.x*.051 + .62*quay.y);
      float wet = smoothstep(.5,2.85,quay.y - waterLevel + runoff);
      float ledge = smoothstep(5.7,5.9,quay.y);
      float down = 1.-smoothstep(1.18,1.9,abs(quay.y-1.13));
      diffuseColor.rgb *= (.22+.72*wet) * (.72+salt+runoff) * (1.-.52*down);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.23,.21,.18),ledge);
      diffuseColor.rgb *= .32+.68*smoothstep(-2.3,-.5,quay.z-quayFront);
      diffuseColor.rgb *= 1.-.54*smoothstep(.43,.63,sin(quay.x*.034))*(1.-ledge);
    `);
  };
  return b.mesh(material, 'pudong-masonry');
}

// Vary crown silhouettes, bark and planting gaps in metres. A cluster
// shares one draw across the bank, including in the river reflection.
export function bankTrees(x) {
  const trees = new Batch(), r = rng(4172);
  // Radial distortion is shared by coincident vertices so that the small
  // lobes remain closed even seen from a moving ferry or in the reflection.
  const crowns = Array.from({ length: 7 }, (_, k) => {
    const g = new THREE.IcosahedronGeometry(1, 0), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i), v = p.getY(i), w = p.getZ(i);
      const scale = 1 + .33*Math.sin(u*5.7 + v*17 + w*7.6 + k*3.31);
      p.setXYZ(i, u*scale, v*scale, w*scale);
    }
    g.computeVertexNormals();
    return g;
  });
  const crown = () => crowns[Math.floor(r()*crowns.length)];
  for (let z = -1150; z < 1150; z += 3 + 8*r()) {
    const walk = Math.sin(z*.024) + .36*Math.cos(z*.071);
    const grove = Math.cos(z*.049) + .48*Math.sin(z*.108);
    // Low plantings flank the walk and soften its sight line, interrupted
    // at ferry berths. Higher grouped specimens sit further towards the city.
    if (Math.sin(z*.034) < .62 && r() < .83) {
      trees.add(crown(), { x: x-6+3*r(), y: 6.7, z, sx: 1.9, sy: .58+1.45*r(),
        sz: 2.2+5.3*r(), ry: r()*.55, flood: .1+.27*r() });
    }
    if (walk > .67 && r() < .81) continue;
    const h = 2.7 + r()*4.2 + Math.max(0,grove)*3.6;
    const cx = x + .7 + r()*11, y = 6.1+h*.96;
    const count = 4+Math.floor(r()*5);
    const color = .36*r()+.15*Math.sin(.066*z);
    const reach = .26+.48*r(), upright = .53+.94*r();
    trees.cyl(cx,5.8,z,.16,.29,h,4,{ flood: -1 });
    for (let i = 0; i < count; i++) {
      const a = i*2.4 + .5*r(), radius = i ? h*reach*(.41+.58*r()) : 0;
      const d = h*(i ? .21+.29*r() : .55);
      trees.add(crown(), {
        x: cx + radius*Math.sin(a), y: y + (r()-.39)*h*.67, z: z + radius*Math.cos(a),
        sx: d, sy: d*upright, sz: d*(.83+r()*.59), ry: r()*6,
        flood: .21 + color + .21*r(),
      });
    }
  }
  const canopy = new THREE.MeshLambertMaterial();
  canopy.onBeforeCompile = sh => {
    const vary = 'varying vec3 foliage, branch;\n';
    sh.vertexShader = vary + 'attribute float flood;\n' + sh.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      branch = position;
      float light = (.34+.55*smoothstep(5.8,16.,position.y)+.14*normal.y);
      vec3 leaves = mix(vec3(.019,.052,.035),vec3(.153,.151,.076),flood);
      foliage = flood < 0. ? vec3(.065,.045,.033) : leaves*light;
    `);
    sh.fragmentShader = vary + sh.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      float clusters = sin(dot(branch,vec3(.74,2.3,-.62))) * sin(dot(branch,vec3(-2.,.55,1.9)));
      diffuseColor.rgb *= foliage * (1.+.46*clusters);
    `);
  };
  return trees.mesh(canopy, 'pudong-trees');
}
