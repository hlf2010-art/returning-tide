// Relative disparity is sampled in the original camera's image plane. Distances
// are calibrated approximations in metres, with an off-axis principal point.
import * as THREE from 'three';

export const DURATION = 3.75;
export const ASPECT = 16 / 9;
export const SHOTS = [
  { id: 'A', near: 2.35, far: 21, horizon: 0.592, focal: 1.10, zoom: 1.132 },
  { id: 'B', near: 3.55, far: 1950, horizon: 0.602, focal: 1.02, zoom: 1.097 },
  { id: 'C', near: 16, far: 2600, horizon: 0.736, focal: 1.20, zoom: 1.067 },
];
const X = 384, Y = 216;
export const WATERLINE = 0.751;
const eyeHeight = 5.6;

// Plane-tree leaves along the two silhouettes at the crossing. Each pin is
// [petiole x, y, blade centre x, y] in the reference camera's pixels.
const leaves = [
  [217,184,214,199], [218,184,228,200], [287,245,277,255], [319,245,323,258],
  [319,276,324,292], [332,286,341,294], [345,294,356,299], [353,269,359,282],
  [346,258,349,267], [361,266,366,268], [371,258,384,266], [401,259,414,266],
  [361,228,371,237], [389,212,403,222], [368,181,369,190], [387,201,402,203],
  [383,93,368,109], [394,101,396,111], [417,93,427,106], [445,100,453,111],
  [467,128,458,142], [468,128,479,139], [527,139,526,151], [533,131,541,137],
  [555,86,579,94], [610,85,623,94], [638,67,647,58], [656,75,667,74],
  [1178,65,1157,68], [1178,65,1170,73], [1203,74,1197,91], [1222,73,1217,91],
  [1238,29,1222,46], [1267,62,1261,76], [1298,85,1289,98], [1304,85,1311,99],
  [1355,119,1340,128], [1341,156,1329,163], [1324,164,1310,182], [1316,191,1302,196],
  [1339,195,1330,204], [1362,204,1350,211], [1372,202,1373,215], [1385,214,1390,221],
  [1432,222,1408,246], [1437,254,1421,268], [1437,271,1433,281], [1441,267,1450,272],
  [1481,280,1468,287], [1475,306,1461,322], [1477,306,1483,310],
  [1504,278,1501,292], [1505,279,1515,287], [1512,247,1526,250],
];

function pinLeaves(geo) {
  const { uv } = geo.attributes;
  const pins = new THREE.BufferAttribute(new Float32Array(uv.count * 4), 4);
  const pitch = 1672 / X;
  // Only visit vertices in the blade's support. Fall off into the gaps
  // and keep the stronger attachment where two neighbouring leaves meet.
  for (const [x, y, cx, cy] of leaves) {
    const phase = (x * .591 + y * .437 + cx * .163) % 6.28;
    const col = Math.round(cx / pitch), row = Math.round(cy * Y / 941);
    for (let j = row - 5; j <= row + 5; j++) {
      for (let k = col - 5; k <= col + 5; k++) {
        const i = j * (X + 1) + k;
        const px = uv.getX(i) * 1672, py = (1 - uv.getY(i)) * 941;
        const weight = 1 - THREE.MathUtils.smoothstep(Math.hypot(px - cx, py - cy), 6, 19);
        if (weight > pins.getW(i)) pins.setXYZW(i, px - x, y - py, phase, weight);
      }
    }
  }
  geo.setAttribute('leaf', pins);
}

// Thin silhouettes (lamp posts, leaves) do not survive downsampling as
// separate surfaces. Give them continuous support all the way to the curb.
function streetDepth(u, v, raw) {
  // MathUtils.smoothstep takes the sample FIRST, unlike the GLSL function.
  const { smoothstep, lerp, clamp } = THREE.MathUtils;
  const edge = Math.min(u, 1 - u);
  const canopy = (1 - smoothstep(edge + v * .43, .444, .497)) * (1 - smoothstep(v,.36,.46));
  const lamp = 1 - smoothstep(edge,.123,.185);
  const crown = (.27 + .012 * Math.sin(13 * u)) * canopy;
  const pole = (1 - smoothstep(Math.abs(u - .537),.011,.033)) * smoothstep(v,.483,.499);
  const lampDistance = Math.min(Math.abs(u-.386),Math.abs(u-.639));
  const riverLamp = (1 - smoothstep(lampDistance,.005,.014)) * smoothstep(v,.445,.47);
  // A post must occupy one rigid depth from cap to sill. Build the front
  // surface above the highest ironwork; the skyline is on its own plane.
  const wall = Math.max(1 - smoothstep(u,.30,.34),smoothstep(u,.55,.60));
  const top = lerp(.54,.488,wall);
  const quay = smoothstep(v,top-.077,top) * lerp(.18,.21,smoothstep(v,.577,.67));
  const street = Math.max(.312 * pole, .31 * lamp, .18 * riverLamp, crown, quay);
  // Inverse depth across the road is nearly linear in image height.
  // Keep small changes in camber but suppress steps in the 8-bit estimate.
  const plane = (v - .6) * 2.5;
  const ground = lerp(plane,clamp(raw,plane-.015,plane+.015),.2);
  return lerp(street,ground,smoothstep(v,.675,.727));
}

export function meshFromDepth(shot, depth, water = false) {
  if (depth.length !== (X + 1) * (Y + 1)) throw new Error('Invalid depth grid');
  const { horizon, focal, near, far } = shot;
  const geo = new THREE.PlaneGeometry(1, 1, X, water ? 128 : Y);
  const { position, uv } = geo.attributes;
  for (let i = 0; i < position.count; ++i) {
    let u = uv.getX(i);
    const v = 1 - uv.getY(i);
    let row = v, d = depth[i] / 255;
    if (shot.id === 'B') d = streetDepth(u, v, d);
    if (shot.id === 'A') {
      // The two full-height foreground columns frame a reveal. Keep the
      // inner edges straight and the floor plane continuous at their feet.
      // Put a vertex exactly on each silhouette in every row: a binary
      // depth mask on a regular grid gives a visible 4-pixel staircase.
      const col = i % (X + 1);
      const left = (334 - 37 * v) / 1672, right = (1386 + 38 * v) / 1672;
      const pillar = col <= 73 || col >= 323;
      if (col <= 73) u = left * col / 73;
      else if (col >= 323) u = right + (1 - right) * (col - 323) / (X - 323);
      else u = left + (right - left) * (col - 73) / 250;
      uv.setX(i, u);
      const sample = Math.round(u * X);
      d = depth[i - col + sample] / 255;
      d = pillar ? 0.86 + v * 0.095 : Math.min(d, Math.max(0.31, 2.42 * (v - 0.68)));
    }
    // At this distance the range estimator overstates differences among
    // towers. Keep them beyond the far bank, never in the water.
    if (shot.id === 'C') d = Math.min(d * 0.28, 0.03);
    let z = 1 / (1 / far + d * (1 / near - 1 / far));
    if (water) {
      row = WATERLINE + v * (1 - WATERLINE);
      z = eyeHeight * focal / (row - horizon);
      uv.setY(i, 1 - row);
    }
    position.setXYZ(i, (u - 0.5) * ASPECT * z / focal, (horizon - row) * z / focal, -z);
  }
  geo.deleteAttribute('normal');
  if (shot.id === 'B') pinLeaves(geo);
  return geo;
}

export function makeCamera({ focal, horizon, zoom }) {
  const fov = 2 * Math.atan(0.5 / focal) * 180 / Math.PI;
  const camera = new THREE.PerspectiveCamera(fov, ASPECT, 0.35, 3100);
  camera.zoom = zoom;
  camera.setViewOffset(ASPECT, 1, 0, (0.5 - horizon) * zoom, ASPECT, 1);
  return camera;
}

// A short hand-held push between the pillars, a look up from the crossing,
// then a slower pan along the bank. All motion is in the camera's 3D pose.
export function pose(camera, shot, t) {
  const { sin, cos } = Math;
  const p = t / DURATION, u = p - 0.5;
  const s = t + shot.id.charCodeAt(0);
  const sway = 0.005 * sin(2.5 * s) + 0.001 * cos(8.9 * s);
  const rise = 0.003 * sin(4.5 * s) + 0.0012 * sin(9.08 * s);
  let tilt, yaw;
  if (shot.id === 'A') {
    // End at the fully revealed view. Moving past it would expose
    // background that the source camera never saw behind the columns.
    camera.position.set(0.016 * (1 - p) + sway * 0.48, rise, 0.145 * (1 - p));
    tilt = 0.031 * u - 0.002 * cos(t * 2.3);
    yaw = -0.009 * u;
  } else if (shot.id === 'B') {
    // Advance toward the signal. A sideways dolly here would reveal an
    // unseen strip of the blue tower immediately behind the light.
    camera.position.set(.018 * p - .004 + sway*.65, rise, -.18 * p);
    tilt = 0.029 * u + 0.003 * sin(t * 1.52);
    yaw = -0.045 * u;
  } else {
    camera.position.set(0.14 * u + sway, rise, -0.045 * p);
    tilt = 0.007 + 0.002 * sin(t * 1.75);
    yaw = -0.051 * u;
  }
  camera.rotation.set(
    tilt + 0.0008 * sin(s * 3.8) + 0.00029 * sin(s * 14.12) + 0.00011 * cos(s * 43),
    yaw + 0.0011 * sin(s * 2.15) + 0.00023 * cos(s * 12.7) + 0.00009 * sin(s * 38.2),
    0.0019 * sin(s * 2.1) + 0.00045 * cos(s * 7.6), 'YXZ');
}
