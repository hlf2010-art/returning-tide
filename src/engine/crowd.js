// The evening crowd on the Bund: who is where, where they're going, how they move. Pure (no
// three.js): world/crowdView.js draws them (near ones as full animated people, far ones as baked
// impostors), and tests/crowd.test.mjs checks the walking.
//
// People walk a network of lanes laid on the real walkable surfaces (the promenade deck, both
// pavements of Zhongshan East 1st Road, Hankou Road, the Nanjing Road pedestrian street, the stair
// up from the road) and cross the road only on the zebra at Hankou Road, on the green man.
// Each person has a trip: appear at an edge of the map (out of the player's sight), walk to a
// destination, perhaps stopping on the way at the river railing to photograph Pudong or take a
// selfie, and leave. Some just linger. Tour groups follow a guide with a flag.
// Moving: look ~3 s ahead and step aside early for anyone whose path would come too close (keeping
// right in a head-on meeting, slowing if it's close: shoulder to shoulder, not into each other), keep
// a personal space, give you a wider berth, step round street furniture; walls, planters and the kerb
// (the road is off limits except on the zebra) are seen ahead and walked along, never pushed against.
// When two people touch anyway, both flinch (engine/flinch.js) and carry on.
import { njLamps } from '../world/layout.js';
import { dressingObstacles } from '../world/dressingData.js';
import { L, deckLamps, DECK_LAMP_X, benches, planterIslands, telescope, lions, streetTrees, bundTrees, stall, colliders, groundHeight, roadLamps, ROAD_LAMP_WEST_OFFSET, crossing, NJ, METRO, inHenan } from '../world/layout.js';
import { BUS_STOPS } from '../world/trafficMix.js';
import { startFlinch, stepFlinch, flinchSpeed, FLINCH } from './flinch.js';
import { SOCIAL } from './social.js';
import { FEMALE_ROLES, roleSex, personaFor } from './streetPeople.js';

const DECK = L.deckY, CURB = L.curbH;
// the river railing (world/promenade.js): the line of its posts, and how far back someone leaning on its
// top rail stands (world/photoPose.js LEAN.d)
export const RAIL = { x: L.deckEdgeX + 0.08, lean: 0.52 };
// how people hold a phone for a photo (world/photoPose.js): landscape with both hands, portrait with
// both, portrait with one
export const SHOTS = ['land', 'land', 'port', 'port', 'one'];
const BLOCK = new Set(['customs', 'hsbc', 'north-block', 'aia-block', 'peace-block', 'portico', 'hsbc-centre', 'wall', 'railing', 'planter', 'boundary', 'shop', 'bikes', 'shelter', 'nj-north', 'nj-south', 'metro']);

// ---- the walk network ----
// node: { id, x, z, w (half-width of the lane there: how far people spread across it) }
// edge kinds: 'walk', 'zebra' (only on the green man)
export function buildNet(extra = null) {
  const nodes = [], edges = [], by = {};
  const node = (id, x, z, w = 1) => { const n = { id, x, z, w, links: [] }; nodes.push(n); by[id] = n; return n; };
  const link = (a, b, kind = 'walk', sig = 'bund') => { const A = by[a], B = by[b]; const d = Math.hypot(A.x - B.x, A.z - B.z); A.links.push({ to: b, d, kind, sig }); B.links.push({ to: a, d, kind, sig }); edges.push([a, b, kind]); };
  const Z = [-258, -234, -210, -186, -162, -138, -114, -90, -66, -42, -14, 0, 16, 40, 64, 92];
  // promenade: the main walk (between the planters and the benches) and the inner walk by the hedge,
  // joined wherever no planter is in the way
  const planterAt = (z) => planterIslands.some((p) => z > p.z0 - 1.2 && z < p.z1 + 1.2);
  Z.forEach((z, i) => {
    node(`P${i}`, 17.6, z, 2.4); node(`I${i}`, 10.35, z, 0.3);
    if (!planterAt(z)) link(`P${i}`, `I${i}`);
    if (i) { link(`P${i - 1}`, `P${i}`); link(`I${i - 1}`, `I${i}`); }
  });
  // the river railing: photo spots between the lamps, clear of the telescope and the benches
  const rail = [];
  for (let z = -252; z <= 90; z += 6) {
    if (deckLamps.some((lz) => Math.abs(lz - z) < 2.5)) continue;
    if (z > -20 && z < -10) continue;                                // Old Lin and Ms. Su's spot
    if (Math.abs(z - telescope.z) < 1.5) continue;
    const id = `R${z}`; node(id, 24.15, z, 2.2); rail.push(id);   // (2.2: people spread along the rail either side of the spot, not on one point)
    let best = 0; Z.forEach((zz, i) => { if (Math.abs(zz - z) < Math.abs(Z[best] - z)) best = i; });
    link(id, `P${best}`);
  }
  // the stair down to the road's east pavement, then the pavement itself
  node('ST', 10.4, 0, 2.5); node('SB', 0.4, 0, 1.2);
  link('ST', 'I11'); link('ST', 'SB');
  // (past a bus shelter the walk narrows to the strip behind it)
  const eastStop = (z) => BUS_STOPS.some((st) => st.dir < 0 && Math.abs(z - st.z) < 6.5);
  const westStop = (z) => BUS_STOPS.some((st) => st.dir > 0 && Math.abs(z - st.z) < 6.5);
  const EZ = [...Z, ...BUS_STOPS.filter((st) => st.dir < 0).flatMap((st) => [st.z - 6, st.z + 6])].sort((a, b) => a - b);
  EZ.forEach((z, i) => { node(`E${i}`, eastStop(z) ? -0.5 : -1.0, z, eastStop(z) ? 0.4 : 1.4); if (i) link(`E${i - 1}`, `E${i}`); });
  const Eat = (z) => `E${EZ.indexOf(z)}`;
  link('SB', Eat(0));
  // across Zhongshan Road on the zebra at Hankou Road (the green man only)
  // (the zebra is ~7 m wide: people spread across it and keep right, rather than all aiming at one spot)
  node('EK', -3.6, 0.5, 1.7); node('WK', -28.7, 0.5, 1.7);
  link(Eat(0), 'EK'); link('EK', 'WK', 'zebra');
  // the west pavement, along the bank fronts (round the bicycles parked by the kerb north of Hankou Road)
  const WZ = [-258, -234, -213.5, -188.5, -162, -138, -114, -90, -66, -42, -22, -11, 7, 18, 42, 66, 92, ...BUS_STOPS.filter((st) => st.dir > 0).flatMap((st) => [st.z - 6, st.z + 6])].sort((a, b) => a - b);
  // (the pavement is 6 m wide: people use the middle of it, two-way, not one file by the kerb; narrower
  // past the Customs House portico)
  WZ.forEach((z, i) => {
    // (past the bicycles north of Hankou Road single file; across the mouth of Hankou Road and round
    // the corner there, room for both directions without stepping off the edge of the zebra)
    const tight = (z >= -22 && z < -11) || westStop(z), portico = z > 15 && z < 38, mouth = z === -11 || z === 7;
    node(`W${i}`, tight ? -31.5 : z === 7 || portico ? -30.0 : -31.0, z, tight ? 0.25 : mouth ? 0.7 : portico ? 0.6 : 1.3); if (i) link(`W${i - 1}`, `W${i}`);
  });
  const Wat = (z) => `W${WZ.indexOf(z)}`;
  link('WK', Wat(7));
  // waiting at the bus stops: under the shelter roof, by the seat
  // (in round the upstream end of the shelter's back wall, which runs st.z +- 3.75)
  for (const st of BUS_STOPS) {
    const id = `BS:${st.id}`, w = st.dir > 0, x = w ? L.westCurbX - 1.0 : L.eastCurbX + 1.0;
    node(id, x, st.z - 1.0, 1.2);
    node(`${id}:in`, w ? -31.0 : -1.0, st.z - 4.6, 0.2);
    const side = w ? Wat : Eat;
    link(id, `${id}:in`); link(`${id}:in`, side(st.z - 6)); link(`${id}:in`, side(st.z + 6));
  }
  // Hankou Road, both pavements to the hoarding
  const HX = [-31.0, -45, -60, -75, -90];
  HX.forEach((x, i) => {
    node(`HN${i}`, x, -5.2, 0.45); node(`HS${i}`, x, 5.9, 0.25);
    if (i) { link(`HN${i - 1}`, `HN${i}`); link(`HS${i - 1}`, `HS${i}`); }
  });
  link('HN0', Wat(-11)); link('HS0', Wat(7));
  // Nanjing Road East: a pedestrian street (since 2020) from the Bund west to Henan Middle Road
  const NX = [-30.5, -40, -50, -60, -70, -84, -110, -140, -170, -200, -230, -260, -290, -320, -350, -380, -395, -420, -450, -475, -490];
  const NZ = [-208.6, -201, -193.4];
  const wellAt = (x, z) => METRO.some((m) => x > m.x0 - 1 && x < m.x1 + 1 && z < m.z1 + 1);
  NX.forEach((x, i) => NZ.forEach((z, j) => {
    if (wellAt(x, z)) return;
    node(`N${i}_${j}`, x, z, 2.2);
    if (i && by[`N${i - 1}_${j}`]) link(`N${i - 1}_${j}`, `N${i}_${j}`);
    if (j && by[`N${i}_${j - 1}`]) link(`N${i}_${j - 1}`, `N${i}_${j}`);
  }));
  link('N0_0', Wat(-213.5)); link('N0_2', Wat(-188.5));
  const last = NX.length - 1;
  // shop windows on both sides: window-shopping, photographing the neon (people linger on Nanjing Road)
  const shops = [];
  for (let x = -46; x > -476; x -= 13) {
    if (NJ.cross.some((c) => x > c.x0 - 2 && x < c.x1 + 2)) continue;
    for (const [z, row] of [[NJ.z0 + 1.0, 0], [NJ.z1 - 1.0, 2]]) {
      let best = 0; NX.forEach((nx, i) => { if (Math.abs(nx - x) < Math.abs(NX[best] - x) && by[`N${i}_${row}`]) best = i; });
      if (!by[`N${best}_${row}`]) continue;
      const id = `S${Math.round(-x)}_${row}`; node(id, x, z, 0.5); link(id, `N${best}_${row}`); shops.push(id);
    }
  }
  // Exit 7 (east of Henan Road): the top of the stairs, and the landing at the bottom
  const m7 = METRO[0], m2 = METRO[1];
  node('M7t', m7.top + 1.0, -209.5, 0.6); node('M7b', m7.bottom - 0.6, -209.5, 0.8); link('M7t', 'M7b');
  link('M7t', `N${last - 1}_0`); link('M7t', `N${last - 1}_1`);
  // Henan Road: across on the zebra (its own signal), and along its pavements a little way
  const h = NJ.henan;
  node('HE', h.x1 + 0.45, NJ.zc + 1.5, 1.3); node('HW', h.x0 - 0.45, NJ.zc + 1.5, 1.3);
  link(`N${last}_1`, 'HE'); link('HE', 'HW', 'zebra', 'henan');
  node('HNE0', h.x1 + 0.8, -205, 0.3); node('HNE1', h.x1 + 0.8, -214, 0.3); node('HNE2', h.x1 + 2.2, NJ.z0 - h.walkTo + 2, 0.6);
  link(`N${last}_1`, 'HNE0'); link('HNE0', 'HNE1'); link('HNE1', 'HNE2');
  node('HSE0', h.x1 + 2.0, NJ.z1 + 1, 0.6); node('HSE1', h.x1 + 2.2, NJ.z1 + h.walkTo - 2, 0.6);
  link(`N${last}_2`, 'HSE0'); link(`N${last}_1`, 'HSE0'); link('HSE0', 'HSE1');
  // west of Henan Road: the stub of the street to the hoarding, Exit 2, the west pavements
  node('NW0', -520, -201, 1.6); node('NW1', -520, -193.4, 1.6); node('NW2', -536, -201, 1.6); node('NW3', -536, -193.4, 1.6);
  link('HW', 'NW0'); link('NW0', 'NW1'); link('NW0', 'NW2'); link('NW1', 'NW3'); link('NW2', 'NW3');
  // ... and on, a kilometre, to Xizang Road (three walks down the street, joined every ~24 m); people come in
  // from People's Square at the end (NW4) and from the cross streets' mouths
  const QX = []; for (let x = -556; x > NJ.xWest + 8; x -= 24) QX.push(x);
  const NZW = [-208.6, -202.6, -192.6];                              // (west of Henan Road: clear of the trams' lanes, world/tram.js)
  QX.forEach((x, i) => NZW.forEach((z, j) => {
    node(`Q${i}_${j}`, x, z, 2.2);
    if (i) link(`Q${i - 1}_${j}`, `Q${i}_${j}`); else link(j === 2 ? 'NW3' : 'NW2', `Q0_${j}`);
    if (j) link(`Q${i}_${j - 1}`, `Q${i}_${j}`);
  }));
  const qLast = QX.length - 1;
  node('NW4', NJ.xWest + 4, -199, 2.5); for (let j = 0; j < 3; j++) link(`Q${qLast}_${j}`, 'NW4');
  const qNear = (x) => QX.reduce((b, qx, i) => (Math.abs(qx - x) < Math.abs(QX[b] - x) ? i : b), 0);
  for (const c of NJ.cross) if (c.x1 < -540 && !c.lane) for (const side of c.side ? [c.side] : ['N', 'S']) {
    const id = `X:${c.id}:${side}`, cx = (c.x0 + c.x1) / 2;
    node(id, cx, side === 'N' ? NJ.z0 - 6.5 : NJ.z1 + 6.5, 1.2); link(id, `Q${qNear(cx)}_${side === 'N' ? 0 : 2}`);
  }
  // the shop fronts down the long stretch
  const C = NJ.century;
  for (let x = -527; x > NJ.xWest + 4; x -= 13) {                    // (the street's door spacing: world/nanjingRoad.js)
    if (NJ.cross.some((c) => x > c.x0 - 2 && x < c.x1 + 2)) continue;
    for (const [z, row] of [[NJ.z0 + 1.0, 0], [NJ.z1 - 1.0, 2]]) {
      if (row === 2 && x > C.x0 - 2 && x < C.x1 + 2) continue;                       // (Century Square: no shop front)
      if (row === 0 && wellAt(x, -209)) continue;
      const id = `S${Math.round(-x)}_${row}`, q = x > -548 ? (row === 2 ? 'NW3' : 'NW2') : `Q${qNear(x)}_${row}`;
      node(id, x, z, 0.5); link(id, q); shops.push(id);
    }
  }

  node('M2a', m2.top - 1.4, -205.2, 0.4); node('M2t', m2.top - 1.0, -209.5, 0.5); node('M2b', m2.bottom + 0.6, -209.5, 0.8);
  link('NW0', 'M2a'); link('NW2', 'M2a'); link('M2a', 'M2t'); link('M2t', 'M2b');
  node('HNW0', h.x0 - 0.9, -205, 0.3); node('HNW1', h.x0 - 0.9, -214, 0.3); node('HNW2', h.x0 - 2.2, NJ.z0 - h.walkTo + 2, 0.6);
  link('HW', 'HNW0'); link('HNW0', 'HNW1'); link('HNW1', 'HNW2');
  node('HSW0', h.x0 - 2.0, NJ.z1 + 1, 0.6); node('HSW1', h.x0 - 2.2, NJ.z1 + h.walkTo - 2, 0.6);
  link('HW', 'HSW0'); link('NW1', 'HSW0'); link('HSW0', 'HSW1');
  if (extra) extra({ node, link, by });
  for (const n of nodes) n.kerb = n.links.some((e) => e.kind === 'zebra');   // the ends of a zebra
  return { nodes, edges, by, rail, shops, ends: { E0: Eat(-258), E15: Eat(92), W0: Wat(-258), W16: Wat(92) } };
}

// only the shop fronts that have a door drawn (world/nanjingRoad.js's doors: { x, z, dir }); the rest are
// windows, looked into but not walked into
export function keepShopsWithDoors(net, doors) {
  if (!doors || !doors.length) return net;
  net.shops = net.shops.filter((id) => { const n = net.by[id], north = n.z < NJ.zc; return doors.some((d) => Math.abs(d.x - n.x) < 0.8 && (d.dir > 0) === north); });
  return net;
}
// shortest path (node ids) by Dijkstra; zebra edges carry a small penalty (people avoid crossing for nothing)
export function route(net, from, to) {
  const dist = { [from]: 0 }, prev = {}, open = new Set([from]);
  while (open.size) {
    let u = null; for (const k of open) if (u === null || dist[k] < dist[u]) u = k;
    open.delete(u);
    if (u === to) break;
    for (const e of net.by[u].links) {
      const nd = dist[u] + e.d + (e.kind === 'zebra' ? 25 : 0);
      if (dist[e.to] === undefined || nd < dist[e.to]) { dist[e.to] = nd; prev[e.to] = u; open.add(e.to); }
    }
  }
  if (dist[to] === undefined) return null;
  const out = [to]; while (out[0] !== from) out.unshift(prev[out[0]]);
  return out;
}

// where people come from and go to, and how many (weights)
export const ENDS = [
  { id: 'P0', w: 17, area: 'deck' }, { id: 'P15', w: 14, area: 'deck' }, { id: 'I0', w: 5, area: 'deck' }, { id: 'I15', w: 5, area: 'deck' },   // (the promenade: about a third of everyone, docs/living-city-architecture.md D4)
  { id: 'E0', w: 2, area: 'east' }, { id: 'E15', w: 2, area: 'east' },
  { id: 'W0', w: 2, area: 'west' }, { id: 'W16', w: 2, area: 'west' },
  { id: 'HN4', w: 1, area: 'hankou' }, { id: 'HS4', w: 1, area: 'hankou' },
  { id: 'M7b', w: 24, area: 'nanjing' }, { id: 'M2b', w: 16, area: 'nanjing' }, { id: 'NW4', w: 26, area: 'nanjing' },   // (NW4: People's Square, at Xizang Road)
  ...['shandong:S', 'shanxi:N', 'shanxi:S', 'fujian:N', 'fujian:S', 'zhejiang:N', 'zhejiang:S', 'guangxi:N', 'guangxi:S', 'guizhou:N', 'guizhou:S'].map((k) => ({ id: `X:${k}`, w: 4, area: 'nanjing' })),
  { id: 'HNE2', w: 1.5, area: 'nanjing' }, { id: 'HSE1', w: 1.5, area: 'nanjing' }, { id: 'HNW2', w: 1.5, area: 'nanjing' }, { id: 'HSW1', w: 1.5, area: 'nanjing' },
];

// small things to step round: [x, z, r]
export function obstacles() {
  const o = [];
  for (const z of deckLamps) if (z > L.zNorth - 5 && z < L.zSouth + 5) o.push([DECK_LAMP_X, z, 0.45]);
  for (const b of benches) for (const dz of [-0.8, 0, 0.8]) o.push([b.x, b.z + dz, 0.6]);
  o.push([telescope.x, telescope.z, 0.5]);
  for (const l of lions) for (const dx of [-0.9, 0, 0.9]) o.push([l.x + dx, l.z, 0.8]);
  for (const t of streetTrees) o.push([t.x, t.z, 0.5]);
  for (const t of bundTrees) o.push([t.x, t.z, 0.75]);                     // (the tree and its stakes)
  o.push([stall.x, stall.z, 1.1]);
  for (const z of roadLamps) { o.push([L.westCurbX - 0.5, z + ROAD_LAMP_WEST_OFFSET, 0.35]); o.push([L.eastCurbX + 0.5, z, 0.35]); }
  for (const p of crossing.vehPoles) o.push([p.x, p.z, 0.4]);
  for (const [x, z] of njLamps()) o.push([x, z, 0.35]);                     // Nanjing Road's lamp posts
  for (const p of crossing.pedPoles) o.push([p.x, p.z, 0.3]);
  // the pavement corners of the Customs House portico: walked round, not hugged (a crowd pinned people there)
  for (const b of colliders) if (b.tag === 'portico') for (const z of [b.minZ, b.maxZ]) o.push([b.maxX, z, 0.3]);
  o.push(...dressingObstacles());                                   // bins, bollards, posts (world/dressingData.js)
  return o;
}
// solid things, bucketed on a 10 m grid (rebuilt if colliders are added): a few hundred people check
// every step, so they only look at the boxes near them
let index = null, indexed = -1;
function buildIndex() {
  index = new Map(); indexed = colliders.length;
  for (const b of colliders) {
    if (!BLOCK.has(b.tag)) continue;
    for (let i = Math.floor((b.minX - 1) / 10); i <= Math.floor((b.maxX + 1) / 10); i++) for (let j = Math.floor((b.minZ - 1) / 10); j <= Math.floor((b.maxZ + 1) / 10); j++) {
      const k = i * 100003 + j; let c = index.get(k); if (!c) index.set(k, c = []); c.push(b);
    }
  }
}
export function blocked(x, z, r = 0.25) {
  if (indexed !== colliders.length) buildIndex();
  const c = index.get(Math.floor(x / 10) * 100003 + Math.floor(z / 10));
  if (c) for (const b of c) if (x > b.minX - r && x < b.maxX + r && z > b.minZ - r && z < b.maxZ + r) return true;
  return false;
}
// the carriageway: people only ever on it on the zebra
// Who becomes a full person (world/crowdView.js): the nearest few, but those you can see first. Anyone
// within NEAR_RANK.always m stays a full person whichever way you face (they are the ones you bump into
// and talk to); beyond that, someone outside a cone a little wider than the view counts as `behind` times
// as far. (dx, dz): from the eye to the person; (fx, fz): the view direction on the ground, unit length
// (0, 0 when looking straight up or down: everyone counts as in view); cosHalf: cos of the cone's half-angle;
// d: the distance to rank by (default the distance on the ground; the caller may count height too).
export const NEAR_RANK = { always: 3, behind: 3, margin: 0.5 };   // margin: radians added to the view's half-width
export function nearRank(dx, dz, fx, fz, cosHalf, d = Math.hypot(dx, dz)) {
  const g = Math.hypot(dx, dz);
  if (d <= NEAR_RANK.always || g < 1e-6 || (!fx && !fz)) return d;
  return (dx * fx + dz * fz) / g >= cosHalf ? d : d * NEAR_RANK.behind;
}
// the cone's cos for a camera: vertical field of view (degrees) and aspect -> cos(half the width + margin)
export function viewCos(fovDeg, aspect) {
  const half = Math.atan(Math.tan((fovDeg * Math.PI) / 360) * aspect) + NEAR_RANK.margin;
  return half >= Math.PI ? -1 : Math.cos(half);
}
export const onRoad = (x, z) => (x > L.westCurbX + 0.15 && x < L.eastCurbX - 0.15) || (x < L.westCurbX && x > -100 && Math.abs(z) < L.street.roadHalfW - 0.1 && x < -31.5) || inHenan(x, z);

// ---- who they are ----
// kinds: tourist (domestic or from abroad), local (on their way somewhere), elder, couple, lingerer,
// guide (with a flag) and follower (in a tour group)
const ROLE_POOL = {
  domestic: ['p1', 'p3', 'p2', 'c1', 'c2', 'c3', 'c4', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7', 'n8', 'n9', 'n10', 't1'],
  abroad: ['p4', 'c5', 'c6', 'c7', 'c8', 'n5', 'n7', 'n8'],
  local: ['p1', 'p2', 'p3', 'c1', 'c2', 'c3', 'c4', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7', 'n9', 'n10', 't1'],
  elder: ['p5', 'p4', 'e1', 'e2', 'c4', 'n3'],                     // (the women's bodies greyed and slowed by their look: world/crowdLooks.js)
};
const pick = (a, rnd) => a[Math.floor(rnd() * a.length)];
const SHOP_IN = 0.5;   // of those who stop at a shop front on Nanjing Road, how many go in
// which of the avatars are women: for pairing couples, and for who each one is (engine/streetPeople.js)
const FEMALE = FEMALE_ROLES;

export function createCrowd({ net = buildNet(), density = 1, count = null, rnd = Math.random, roles = null, areaWeights = null, groups = null } = {}) {
  const have = roles ? new Set(roles) : null;
  const grown = roles ? roles.filter((r) => !/^k\d/.test(r)) : null;
  // who plays whom: the body worn least so far, never one of the last few made (a couple, a tour group, people
  // set off together are made one after another), so no avatar crowds the street and neighbours differ
  const used = new Map(), recent = [];
  const pickRole = (pool, rnd) => {
    const r = rnd();
    let best = null, bs = Infinity;
    pool.forEach((role, i) => {
      const sc = (used.get(role) || 0) + (recent.includes(role) ? 1000 : 0) + ((i * 0.618 + r) % 1) * 0.99;   // (the tie-break turns with the draw)
      if (sc < bs) { bs = sc; best = role; }
    });
    return best;
  };
  const rolesFor = (k) => { const a = ROLE_POOL[k].filter((r) => !have || have.has(r)); return a.length ? a : (grown && grown.length ? grown : ['p1']); };
  let cars = [];                              // things that move and stop (the Strale, parked or driven): [{ x, z, r }]
  const ends = ENDS.map((e) => ({ ...e, id: (net.ends && net.ends[e.id]) || e.id })).filter((e) => net.by[e.id]);
  const stops = BUS_STOPS.map((st) => `BS:${st.id}`).filter((id) => net.by[id]);
  const W = ends.reduce((s, e) => s + e.w * ((areaWeights && areaWeights[e.area]) ?? 1), 0);
  const pickEnd = (not) => {
    for (let k = 0; k < 8; k++) {
      let x = rnd() * W;
      for (const e of ends) { x -= e.w * ((areaWeights && areaWeights[e.area]) ?? 1); if (x <= 0) { if (e.id !== not) return e; break; } }
    }
    return ends.find((e) => e.id !== not);
  };
  const agents = [];
  // how many: the preset's population (engine/gfx.js LOD people) where given; 380 x density otherwise (tools, tests)
  const N = count != null ? Math.round(count) : Math.round(380 * density), nGroups = groups ?? Math.max(1, Math.round(2.5 * (count != null ? count / 380 : density)));
  let nextId = 0;
  const make = (kind, extra = {}) => {
    const abroad = kind === 'tourist' && rnd() < 0.22;
    const role = extra.role || (kind === 'elder' ? pickRole(rolesFor('elder'), rnd) : pickRole(rolesFor(abroad ? 'abroad' : kind === 'local' || kind === 'commuter' ? 'local' : 'domestic'), rnd));
    if (extra.role) rnd();                                                    // (the same draws either way: the rest of the crowd unchanged)
    const nth = used.get(role) || 0;                                          // (the how-manyth to wear this body: their clothes follow from it, world/crowdLooks.js)
    used.set(role, nth + 1); recent.push(role); if (recent.length > 5) recent.shift();
    const speed = kind === 'local' || kind === 'commuter' ? 1.25 + rnd() * 0.3 : kind === 'elder' ? 0.72 + rnd() * 0.12 : kind === 'follower' || kind === 'guide' ? 0.88 : 0.95 + rnd() * 0.25;
    const a = {
      id: nextId++, kind, role, abroad, speed, v: 0, x: 0, z: 0, y: CURB, heading: 0, vx: 0, vz: 0,
      path: null, i: 0, off: (rnd() - 0.5) * 2, state: 'walk', act: null, wait: 0, stops: 0, phase: rnd(),
      group: null, slot: null, phone: kind === 'local' && rnd() < 0.45, persona: abroad ? 'visitor' : kind === 'elder' ? 'elder' : kind === 'local' ? (rnd() < 0.5 ? 'office' : 'youngMan') : (rnd() < 0.5 ? 'student' : 'youngMan'),
      gone: false, hold: 0, scale: 0.95 + rnd() * 0.1, rank: rnd(), shot: pick(SHOTS, rnd), nth, ...extra,
    };
    a.persona = personaFor(a.persona, roleSex(a.role));                     // a man's voice for a man
    agents.push(a);
    return a;
  };
  // At the railing: what someone does there and where exactly they stand. Not one file along a line:
  // some lean on the top rail, some stand at it with a phone up, some a step or two back to get more in,
  // a few with their back to the river for a selfie; looking up or down the river, not all straight across.
  // Couples (the leader decides, `scene`): side by side, one photographing the other, or a selfie together.
  // some places along the railing draw people more than others (a gap in the trees, the lamp's light, the
  // best angle on the Pearl): the better of two spots, so the railing has knots of people and gaps between
  const railPop = (id) => { const x = Math.sin(parseFloat(id.slice(1)) * 12.9898) * 43758.5453; return x - Math.floor(x); };
  const railPick = () => { const p = pick(net.rail, rnd), q = pick(net.rail, rnd); return rnd() < 0.5 && railPop(q) > railPop(p) ? q : p; };
  function railSpot(a, n) {
    const r = rnd(), stander = a.kind === 'stander' || a.kind === 'lingerer';
    let act = a.kind === 'guide' ? 'guide' : stander ? (r < 0.3 ? 'lean' : r < 0.55 ? 'look' : r < 0.88 ? 'photo' : 'selfie') : (r < 0.15 ? 'lean' : r < 0.35 ? 'look' : r < 0.82 ? 'photo' : 'selfie');
    let scene = null;
    if (a.partner && !a.leader && act !== 'guide') { const q = rnd(); scene = q < 0.35 ? 'shoot' : q < 0.55 ? 'selfie2' : 'side'; if (scene === 'shoot') act = 'photo'; if (scene === 'selfie2') act = 'selfie'; }
    const z = n.z + (rnd() - 0.5) * 2.6;
    let x, h;
    if (act === 'lean') { x = RAIL.x - RAIL.lean; h = Math.PI / 2; }
    else if (act === 'guide') { x = RAIL.x - 0.9; h = -Math.PI / 2 + (rnd() - 0.5) * 0.6; }   // (facing the group)
    else if (scene === 'shoot') { x = RAIL.x - 2.3 - rnd() * 0.7; h = Math.PI / 2 + (rnd() - 0.5) * 0.3; }
    else if (act === 'selfie') { x = RAIL.x - 0.6 - rnd() * 0.5; h = -Math.PI / 2 + (rnd() - 0.5) * 0.7; }
    else { const back = rnd() < (act === 'photo' ? 0.3 : 0.15); x = RAIL.x - 0.58 - (back ? 0.8 + rnd() * 1.4 : rnd() * 0.45); h = Math.PI / 2 + (rnd() - 0.5) * 1.1; }
    a.act = act; a.scene = scene; a.spot = { x, z, h, done: false }; a.photoAt = null;
  }
  const deckEnds = ['P0', 'P15'].map((id) => ends.find((e) => e.id === ((net.ends && net.ends[id]) || id))).filter(Boolean);
  function trip(a, { midway = false } = {}) {
    a.bags = a.kind === 'jogger' || a.kind === 'stander' ? 0 : rnd() < 0.1 ? 1 : 0;   // shopping bags in hand (more after a shop: below)
    if (a.kind === 'jogger' && deckEnds.length === 2) {             // the length of the promenade and back off it
      const k = rnd() < 0.5 ? 0 : 1, p = route(net, deckEnds[k].id, deckEnds[1 - k].id);
      if (p && p.length > 1) {
        a.path = p; a.i = 1; a.via = null; a.done = false; a.startAt = null;
        const n0 = net.by[p[0]]; a.x = n0.x; a.z = n0.z;
        if (midway) { const j = 1 + Math.floor(rnd() * (p.length - 1)), A = net.by[p[j - 1]], B = net.by[p[j]], f = rnd(); a.x = A.x + (B.x - A.x) * f; a.z = A.z + (B.z - A.z) * f; a.i = j; }
        a.y = groundHeight(a.x, a.z, 9); a.state = 'walk'; a.wait = 0; a.gone = false;
        return;
      }
    }
    const from = a.startAt || pickEnd(null); a.startAt = null;
    if (a.kind === 'commuter' && from.id.startsWith('BS:')) a.kind = 'local';
    let to = pickEnd(from.id);
    if (a.kind === 'commuter' && stops.length && !from.id.startsWith('BS:')) to = { id: pick(stops, rnd) };
    // tourists on the deck often stop at the railing on the way
    let via = null;
    const deck = (id) => /^(P|I|R|ST)/.test(id);
    if ((a.kind === 'tourist' || a.kind === 'guide' || a.kind === 'lingerer' || a.kind === 'stander') && rnd() < (a.kind === 'lingerer' || a.kind === 'stander' ? 1 : 0.75)) via = railPick();
    // ... or a shop window on Nanjing Road, if the trip touches it (locals too, now and then)
    const nanjing = (id) => /^(N|M|NW|S)/.test(id);
    if (net.shops && net.shops.length && (nanjing(from.id) || nanjing(to.id)) && a.kind !== 'guide' && a.kind !== 'stander' && rnd() < (a.kind === 'local' ? 0.3 : a.kind === 'lingerer' ? 0.6 : 0.55)) via = pick(net.shops, rnd);
    let p = via ? [...(route(net, from.id, via) || []), ...(route(net, via, to.id) || []).slice(1)] : route(net, from.id, to.id);
    if (!p || p.length < 2) p = route(net, from.id, pickEnd(from.id).id) || [from.id];
    a.path = p; a.i = 1; a.via = via; a.done = false;
    const n0 = net.by[p[0]];
    a.x = n0.x; a.z = n0.z;
    a.y = deck(p[0]) ? DECK : CURB;
    if (midway && p.length > 2) {                                     // start somewhere along it (so the scene starts full)
      let k = 1 + Math.floor(rnd() * (p.length - 1));
      // A walker joining the simulation has no crossing permission.
      // Start on an approach, including when reactivating after a density
      // change. Preserve the trip and random sequence of the other walkers.
      if (net.by[p[k-1]].links.some(e => e.to === p[k] && e.kind === 'zebra')) {
        k = k > 1 ? k-1 : k+1;
      }
      const A = net.by[p[k - 1]], B = net.by[p[k]], f = rnd();
      a.x = A.x + (B.x - A.x) * f; a.z = A.z + (B.z - A.z) * f; a.i = k;
      if (blocked(a.x, a.z, 0.3)) { a.x = B.x; a.z = B.z; }                    // (never started inside a kiosk or a wall)
      if (via && p.indexOf(via) < k) a.via = null;
      // the scene starts as it would be: those who came for the railing mostly already at it, partway
      // through their stay, spread along it and two deep in places
      const vi = via ? p.indexOf(via) : -1;
      if (vi > 0 && via.startsWith('R') && rnd() < (a.kind === 'stander' ? 0.85 : a.kind === 'lingerer' ? 0.65 : 0.2)) {
        const rn = net.by[via];
        railSpot(a, rn); a.spot.done = true;
        a.x = a.spot.x; a.z = a.spot.z; a.heading = a.spot.h; a.i = vi; a.via = null;
        a.state = 'act'; a.atRail = true; a.stops = 1;
        a.wait = (a.kind === 'stander' ? 180 + rnd() * 420 : a.kind === 'lingerer' ? 90 + rnd() * 210 : 15 + rnd() * 45) * rnd();
        a.y = groundHeight(a.x, a.z, 9); a.flinch = null; a.stuck = 0; a.gone = false;
        return;
      }
    }
    a.y = groundHeight(a.x, a.z, 9);
    a.state = 'walk'; a.wait = 0; a.gone = false; a.flinch = null; a.stuck = 0;
  }
  // tour groups: a guide and 6-11 followers
  const tours = [];
  for (let g = 0; g < nGroups; g++) {
    const guide = make('guide'), size = 6 + Math.floor(rnd() * 6);
    const tour = { guide, members: [], flag: ['#e8302a', '#f4c51b', '#1d6fe0', '#e64ba0'][g % 4], said: 0 };
    guide.group = tour; guide.speed = 0.85;
    for (let k = 0; k < size; k++) { const f = make('follower'); f.group = tour; f.slot = { back: 1.4 + (k % 4) * 0.9 + rnd() * 0.6, side: ((k % 3) - 1) * 0.9 + (rnd() - 0.5) * 0.6 }; tour.members.push(f); }
    tours.push(tour);
  }
  // (most people on the Bund are in company: couples and families; standers fill the railing)
  const kinds = ['tourist', 'tourist', 'tourist', 'local', 'local', 'couple', 'couple', 'couple', 'elder', 'lingerer', 'lingerer', 'stander', 'stander', 'stander', 'stander', 'stander', 'commuter', 'couple', 'family', 'family'];
  // children (in families only): roles flagged as children, if the avatar set has any
  const kids = (roles || []).filter((r) => /^k\d/.test(r));
  while (agents.length < N) {
    const k = pick(kinds, rnd);
    if (k === 'couple' || k === 'family') {
      // a couple are two different people: a man and a woman where the set allows (never the same avatar twice)
      const a = make('tourist'), want = FEMALE.has(a.role) ? (r) => !FEMALE.has(r) : (r) => FEMALE.has(r);
      const pool = [...rolesFor(a.abroad ? 'abroad' : 'domestic'), ...rolesFor('domestic')].filter((r) => r !== a.role);
      const other = pool.filter(want), mate = pickRole(other.length ? other : pool.length ? pool : [a.role], rnd);
      const b = make('tourist', { role: mate, abroad: a.abroad }); a.partner = b; b.partner = a; b.leader = a; b.speed = a.speed = 0.85;
      // a family out on the Bund: the child walks on the other side of a parent, a little slower overall
      if (k === 'family' && kids.length) { const c = make('tourist', { role: pick(kids, rnd), child: true, leader: a, side: -0.8, scale: 1, phone: false }); a.kid = c; a.speed = b.speed = c.speed = 0.78; }
    } else make(k);
  }
  // early-morning runners on the promenade (out only at dawn: setActive)
  const nJog = Math.round(12 * Math.min(1, density));
  for (let k = 0; k < nJog; k++) make('jogger', { speed: 2.5 + rnd() * 0.7, rank: 0, gone: true, hold: rnd() * 30, phone: false, persona: rnd() < 0.5 ? 'office' : 'youngMan' });
  for (const a of agents) if (!a.leader && a.kind !== 'follower' && a.kind !== 'jogger') trip(a, { midway: true });
  // beside someone, but never inside a wall: fall back to their own spot
  const besides = (a, o, dx, dz) => { const x = o.x + dx, z = o.z + dz; if (!blocked(x, z) && !onRoad(x, z)) { a.x = x; a.z = z; } else { a.x = o.x; a.z = o.z; } a.y = o.y; };
  for (const t of tours) for (const f of t.members) besides(f, t.guide, -0.6 - rnd() * 0.8, (rnd() - 0.5) * 1.6);
  for (const a of agents) if (a.leader) besides(a, a.leader, 0.6, 0.3);

  // how close (centre to centre) two people let their paths come when passing: shoulder to shoulder
  // with a little air between; more for you (you don't give way, and you walk faster)
  const PASS = 1.3, PASS_YOU = 1.6;
  // spatial hash for neighbours (numeric keys; the cell arrays are kept and refilled each step)
  const CELL = 4, grid = new Map(), CONTACT = 0.6 - SOCIAL.contact, TURNS = [0.45, 0.9, 1.35, 1.7];
  const key = (i, j) => i * 100003 + j;
  const active = [];
  function rebuild() {
    // Only reset cells occupied on the last tick, not the entire travel history.
    for (const cell of active) cell.length = 0;
    active.length = 0;
    for (const a of agents) {
      if (a.gone || a.out || a.inside) continue;
      const k = key(Math.floor(a.x / CELL), Math.floor(a.z / CELL));
      let cell = grid.get(k);
      if (!cell) grid.set(k, cell = []);
      if (!cell.length) active.push(cell);
      cell.push(a);
    }
  }

  // Static obstacles overlap every cell within steering reach. Insert them
  // in source order so summing repulsion forces stays deterministic.
  const fixed = new Map(), empty = [];
  for (const ob of obstacles()) {
    const [x, z, r] = ob, reach = r + 1;
    for (let i = Math.floor((x - reach) / CELL); i <= Math.floor((x + reach) / CELL); i++) {
      for (let j = Math.floor((z - reach) / CELL); j <= Math.floor((z + reach) / CELL); j++) {
        const k = key(i, j);
        if (!fixed.has(k)) fixed.set(k, []);
        fixed.get(k).push(ob);
      }
    }
  }
  // walking together (a couple, a family, a tour group): they keep close and never count as bumping
  const together = (a, o) => o === a.partner || o === a.leader || o.leader === a || (a.leader && o.leader === a.leader) || (a.group && o.group === a.group);
  // somewhere a companion can stand: not in a wall or street furniture, not on the road unless the
  // one they follow is on it (crossing)
  function freeSpot(x, z, onRd) {
    if (blocked(x, z, 0.3) || (!onRd && onRoad(x, z))) return false;
    const nearby = fixed.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) || empty;
    for (const ob of nearby) {
      const dx = x - ob[0], dz = z - ob[1], reach = ob[2] + 0.3;
      if (Math.abs(dx) < reach && Math.abs(dz) < reach && Math.hypot(dx, dz) < reach) return false;
    }
    return true;
  }
  // where a companion walks: `back` behind the one they follow and `side` to their left; where that
  // spot is in a wall, a planter or the road (a narrow pavement, the kerb side), the other side, then
  // single file behind them
  // side by side: shoulders a hand apart, so the arms swinging between two people miss each other
  // (closer than this the inner arms went through the other's coat: 2026-12-13, blind realism test)
  const SIDE_BY = 0.72;
  const destination = [0, 0]; // callers immediately destructure the result
  function slot(boss, back, side) {
    const fx = Math.sin(boss.heading), fz = Math.cos(boss.heading), onRd = onRoad(boss.x, boss.z);
    for (let i = 0; i < 3; i++) {
      const b = i === 2 ? Math.max(back, 0.75) : back;
      const s = i === 2 ? 0 : i === 1 ? -side : side;
      destination[0] = boss.x - fx * b + fz * s;
      destination[1] = boss.z - fz * b - fx * s;
      if (freeSpot(destination[0], destination[1], onRd)) return destination;
    }
    destination[0] = boss.x - fx * 0.5;
    destination[1] = boss.z - fz * 0.5;
    return destination;
  }
  const bumpMemo = new Map();                          // pair -> when they last touched
  let clock = 0, tick = 0, steerR = 32;
  const stats = { bumps: 0, unstuck: 0 };
  // ---- steering helpers (one walker at a time: `steer` holds who and what so far) ----
  const steer = { a: null, fx: 0, fz: 1, vx: 0, vz: 0, look: 2.8, lat: 0, brake: 0, cap: 1, sx: 0, sz: 0, lead: null, rescue: false, offRoad: true, tx: 0, tz: 0, tk: 1 };
  // someone at (px, pz) from me (relative), moving (ovx, ovz): will we pass closer than `need` in
  // the next few seconds? Then which way to go (lat, + = right), and how much to slow (brake)
  function predict(px, pz, ovx, ovz, need, keepR, w = 1, rear = 0) {
    const P = steer, rvx = P.vx - ovx, rvz = P.vz - ovz, rv2 = rvx * rvx + rvz * rvz;
    if (rv2 < 0.01) return;
    const dd = Math.hypot(px, pz), ahead = (px * P.fx + pz * P.fz) / (dd || 1);
    if (ahead < -0.15 && dd > rear) return;                      // behind me: theirs to avoid (unless close: footsteps)
    const t = (px * rvx + pz * rvz) / rv2;
    if (t <= 0 || t > P.look) return;                            // drawing apart, or not for a while
    const cx = px - rvx * t, cz = pz - rvz * t, miss = Math.hypot(cx, cz);
    if (miss >= need) return;
    const urg = w * (1 - miss / need) * (1 - 0.65 * t / P.look);
    const cl = cx * -P.fz + cz * P.fx;                           // + : they'd pass on my right
    let side = cl > 0 ? -1 : 1;
    if ((ovx * P.fx + ovz * P.fz) < -0.25 && Math.abs(cl) < keepR * need) side = 1;   // head-on: keep right
    P.lat += side * urg;
    if (t < 1.3 && ahead > 0.5) P.brake = Math.max(P.brake, urg * (1 - t / 1.3));
    // close behind someone slower going my way: fall in at their pace (until there's room to pass)
    const along = ovx * P.fx + ovz * P.fz;
    if (along > 0.1 && ahead > 0.85 && dd < 1.1) P.cap = Math.min(P.cap, Math.max(0.25, along));
  }
  // (each zebra has its own green man: Zhongshan Road's at Hankou Road, Henan Road's at Nanjing Road)
  const zebra = (x, z) => (Math.abs(z - 0.5) < 2.9 && x > -28 && x < -4 ? 'bund' : Math.abs(z - NJ.zc - 1.5) < 2.2 && x > NJ.henan.x0 - 0.5 && x < NJ.henan.x1 + 0.5 ? 'henan' : null);
  // may the current walker stand at (x, z)? Not in anything solid; not on a carriageway, unless
  // crossing, being rescued off it, or following someone over the zebra on the green man
  function bad(x, z) {
    if (blocked(x, z)) return true;
    const P = steer;
    if (!P.offRoad || !onRoad(x, z) || P.rescue || P.a.state === 'cross') return false;
    const zb = P.lead && zebra(x, z);
    return !(zb && (P.lead.state === 'cross' || state.sig[zb].aspect === 'walk'));
  }
  // the nearest free direction to (ux, uz), turning first toward `pref` (+1 right): steer.tx/tz, and
  // steer.tk how much of the pace that keeps
  function turnFree(ux, uz, len, pref) {
    const a = steer.a;
    for (const th of TURNS) {
      const c = Math.cos(th), s = Math.sin(th) * pref;
      let qx = ux * c - uz * s, qz = uz * c + ux * s;
      if (bad(a.x + qx * len, a.z + qz * len)) { qx = ux * c + uz * s; qz = uz * c - ux * s; if (bad(a.x + qx * len, a.z + qz * len)) continue; }
      steer.tx = qx; steer.tz = qz; steer.tk = Math.max(0.45, c); return true;
    }
    return false;
  }
  // someone standing still just ahead of a (within `reach`, toward (tx, tz)): at a kerb, you stop
  // behind the people already waiting rather than push in among them
  function queued(a, tx, tz, reach) {
    const dx = tx - a.x, dz = tz - a.z, d = Math.hypot(dx, dz) || 1, fx = dx / d, fz = dz / d;
    const cx0 = Math.floor(a.x / CELL), cz0 = Math.floor(a.z / CELL);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const c = grid.get(key(cx0 + i, cz0 + j)); if (!c) continue;
      for (const o of c) {
        if (o === a || o.gone || o.v > 0.3 || together(a, o)) continue;
        const px = o.x - a.x, pz = o.z - a.z, od = Math.hypot(px, pz);
        if (od < reach && (px * fx + pz * fz) > 0.55 * od) return true;
      }
    }
    return false;
  }
  // two people touching (centres closer than two bodies) and moving into each other: both flinch,
  // glance at each other and carry on; the same two not again for a while
  function touch(a, o, ux, uz) {
    const closing = (a.vx * ux + a.vz * uz) - (o.vx * ux + o.vz * uz);
    if (closing < SOCIAL.closing) return;
    const pk = a.id * 100003 + o.id;
    if (clock - (bumpMemo.get(pk) ?? -1e9) < SOCIAL.pairCooldown) return;
    bumpMemo.set(pk, clock); stats.bumps++;
    crowd.flinch(a, o.x, o.z, closing); crowd.flinch(o, a.x, a.z, closing);
  }


  const state = { pedAspect: 'dont', walkFor: 0, sig: { bund: { aspect: 'dont', walkFor: 0 }, henan: { aspect: 'dont', walkFor: 0 } } };
  // the hour: what share of the crowd is out (each person has a rank), and whether it's the joggers' hour
  const hour = { active: 1, dawn: false };
  const awake = (a) => (a.kind === 'jogger' ? hour.dawn : a.rank <= hour.active);
  // a target point for this agent now: the next node, spread across the lane (keep right)
  function target(a) {
    const n = net.by[a.path[a.i]], p = net.by[a.path[a.i - 1]] || n;
    let dx = n.x - p.x, dz = n.z - p.z; const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
    const right = [-dz, dx];                                         // heading (dx,dz): right-hand side is (-dz, dx)
    // two-way walks: most people on their right-hand half, a few a little left of the middle (so the
    // two directions mostly pass in their own halves instead of meeting head-on)
    // Use the wide stair once clear of the short pavement connectors.
    // Keep each landing and the kerbs within their existing walkable bounds.
    const onSteps = (p.id === 'ST' && n.id === 'SB') || (n.id === 'ST' && p.id === 'SB');
    const width = onSteps ? L.stair.halfW - 1.55 : Math.min(n.w, p.w);
    const spread = width * (onSteps ? .46 + .53 * a.off : .4 + .6 * a.off);
    const keep = Math.min(n.w, p.w) > 0.8 ? 0.25 : 0;                // and a little more on wide walks
    if (a.stuck > 1) return [n.x, n.z, n];                           // hemmed in: back to the middle of the lane
    return [n.x + right[0] * (spread + keep), n.z + right[1] * (spread + keep), n];
  }
  function arrive(a, n, dt) {
    // reached a node: an act at the railing, the zebra, or on to the next
    if (n.id.startsWith('S') && a.via === n.id && !a.leader && !a.partner && !a.kid && a.kind !== 'follower' && rnd() < SHOP_IN) {
      // into the shop: through its doorway (world/nanjingRoad.js draws one at every shop spot), a while
      // inside, and back out the same way to carry on
      const side = n.z < NJ.zc ? -1 : 1;
      a.via = null; a.state = 'shop'; a.shop = { phase: 'in', step: { x: n.x, z: (side < 0 ? NJ.z0 : NJ.z1) - side * 0.45 }, door: { x: n.x, z: (side < 0 ? NJ.z0 : NJ.z1) + side * 1.4 }, out: { x: n.x, z: n.z }, wait: 18 + rnd() * 50 };
      return;
    }
    if (n.id.startsWith('S') && a.via === n.id) {                     // at a shop window: facing it
      a.via = null; a.state = 'act'; a.atRail = true; a.heading = n.z < NJ.zc ? Math.PI : 0;
      a.act = rnd() < 0.3 ? 'photo' : rnd() < 0.4 ? 'phone' : 'look';
      a.wait = a.kind === 'lingerer' ? 25 + rnd() * 50 : 5 + rnd() * 14;
      return;
    }
    if (n.id.startsWith('R') && a.via === n.id) {
      a.via = null; a.state = 'act'; a.atRail = true;
      railSpot(a, n);
      // how long at the railing: those who came for it (standers) 3-10 minutes, lingerers 1.5-5, the rest
      // a photo or two (people stop at the Bund railing for longer than anywhere else)
      a.wait = a.kind === 'stander' ? 180 + rnd() * 420 : a.kind === 'lingerer' ? 90 + rnd() * 210 : a.kind === 'guide' ? 45 + rnd() * 25 : 15 + rnd() * 45;
      a.stops++;
      return;
    }
    if (n.id.startsWith('BS:') && a.i === a.path.length - 1 && a.kind === 'commuter') {
      a.state = 'bus'; a.busStop = n.id.slice(3); a.wait = 90 + rnd() * 150; a.act = rnd() < 0.6 ? 'phone' : 'look';
      return;
    }
    const nxt = a.path[a.i + 1];
    const ze = nxt && net.by[n.id].links.find((e) => e.to === nxt && e.kind === 'zebra');
    if (ze) { a.state = 'kerb'; a.sig = ze.sig; return; }
    a.i++;
    if (a.i >= a.path.length) { a.gone = true; a.hold = 1 + rnd() * 6; }
  }
  const crowd = {
    net, agents, tours, state,
    // the hour (engine/timeOfDay.js): `share` of the crowd out, joggers at dawn. Those beyond their
    // hour finish their walk and don't come back; instant (after a time skip): gone at once, and
    // whoever's hour it is, out at once and already on their way
    setActive(share, { dawn = false, instant = false } = {}) {
      hour.active = share; hour.dawn = dawn;
      if (!instant) return;
      for (const a of agents) {
        if (a.kind === 'follower' || a.leader) continue;
        if (!awake(a)) { a.gone = true; a.hold = 1 + rnd() * 5; }
        else if (a.gone) { a.gone = false; trip(a, { midway: true }); }
      }
      for (const t of tours) for (const f of t.members) if (!t.guide.gone) besides(f, t.guide, -0.6 - rnd() * 0.8, (rnd() - 0.5) * 1.6);
      for (const a of agents) if (a.leader && !a.leader.gone) { a.gone = false; besides(a, a.leader, 0.6, 0.3); }
    },
    get active() { return hour.active; },
    // the signal at Hankou Road (traffic.controller.pedAspect) and how long the green man has been on
    setSignal(aspect, dt, id = 'bund') {
      const sg = state.sig[id] || (state.sig[id] = { aspect: 'dont', walkFor: 0 });
      sg.walkFor = aspect === 'walk' ? (sg.aspect === 'walk' ? sg.walkFor + dt : 0) : 0; sg.aspect = aspect;
      if (id === 'bund') { state.pedAspect = aspect; state.walkFor = sg.walkFor; }
    },
    // focus: where you are (for who steers and who just follows the lane), even when `player` is null
    // (driving, indoors upstairs: nobody has to give way to you then, but the near ones still steer)
    update(dt, { player = null, canSpawnAt = null, others = null, focus = null } = {}) {
      const fp = focus || player;
      if (dt <= 0) return;
      clock += dt; tick++;
      let steered = 0;
      rebuild();
      for (const a of agents) {
        // beyond 120 m from you, a step every fourth frame (four frames' worth) is plenty: 8 cm at a
        // stroll, unseen from there; at the kerb and on the zebra everyone keeps the full rate
        let dta = dt;
        if (fp && !a.gone && a.state !== 'kerb' && a.state !== 'cross') {
          const qx = fp.x - a.x, qz = fp.z - a.z;
          if (qx * qx + qz * qz > 120 * 120) { if (((tick + a.id) & 3) !== 0) continue; dta = dt * 4; }
        }
        if (a.out) continue;                                                // taken out of the scene for now (world/roadReactions.js)
        const boss = a.kind === 'follower' ? a.group.guide : a.leader;
        if (boss && boss.gone && !a.gone) { a.gone = true; continue; }          // they leave together
        if (a.gone) {
          if (a.kind === 'follower' || a.leader) { if (!(a.group || {}).guide?.gone && !(a.leader || {}).gone) { a.gone = false; a.x = (a.leader || a.group.guide).x; a.z = (a.leader || a.group.guide).z; } continue; }
          a.hold -= dta; if (a.hold > 0) continue;
          if (!awake(a)) { a.hold = 2 + rnd() * 4; continue; }                // not their hour
          if (a.kind === 'jogger') { trip(a); continue; }
          const e = pickEnd(null);
          if (canSpawnAt && !canSpawnAt(net.by[e.id])) { a.hold = 0.5; continue; }
          a.startAt = e; trip(a);
          continue;
        }
        let tx, tz, speed = a.speed, n = null, own = false;   // own: walking their own path (not following)
        if (a.kind === 'follower') {
          const g = a.group.guide, h = g.heading;
          if (g.state === 'act') {                                     // gathered round the guide at the railing
            a.state = 'act'; a.act = a.act || (rnd() < 0.6 ? 'photo' : rnd() < 0.5 ? 'selfie' : 'look');
            tx = Math.min(24.1, g.x - 0.4 - a.slot.back * 0.35); tz = g.z + a.slot.side * 2.4 + (a.slot.back - 2.5);
            a.heading = a.act === 'selfie' ? -Math.PI / 2 : Math.PI / 2;
          } else {
            a.state = 'walk'; a.act = null;
            [tx, tz] = slot(g, a.slot.back, a.slot.side);
            // never wait about in the road behind a guide who is already off it
            if ((onRoad(tx, tz) || onRoad(a.x, a.z)) && !onRoad(g.x, g.z)) { tx = g.x; tz = g.z; }
          }
          const d = Math.hypot(tx - a.x, tz - a.z); speed = onRoad(a.x, a.z) ? 1.5 : d > 2 ? g.speed * 1.35 : d > 0.4 ? g.speed : 0;
          if (d > 9 && !onRoad(g.x, g.z)) besides(a, g, -Math.sin(g.heading) * 1.5, -Math.cos(g.heading) * 1.5);
        } else if (a.leader) {
          const l = a.leader, sd = a.side || 1, wasAct = a.state === 'act'; a.state = l.state;
          const ready = l.state === 'act' && (!l.spot || l.spot.done);
          if (l.state !== 'act') { a.act = l.act; a.spot = null; [tx, tz] = slot(l, 0, SIDE_BY * sd); }
          else if (!ready) { a.act = 'look'; [tx, tz] = slot(l, 0, SIDE_BY * sd); }
          else {
            // their own part of the scene the leader chose (railSpot), worked out once
            if (!wasAct || !a.spot) {
              const sc = l.scene, z0 = l.z + (rnd() - 0.5) * 0.8;
              if (a.child) a.spot = sc === 'shoot' ? { x: RAIL.x - 0.62, z: z0 + 0.55, pose: true } : { x: l.x - 0.15, z: l.z - 0.7 * sd, act: 'look' };
              else if (sc === 'shoot') a.spot = { x: RAIL.x - 0.6, z: z0, pose: true };
              else if (sc === 'selfie2') a.spot = { x: l.x + 0.05, z: l.z + 0.5, act: 'pose', h: l.heading };
              else { const q = rnd(); a.spot = { x: l.act === 'lean' || q < 0.3 ? RAIL.x - RAIL.lean : l.x + (rnd() - 0.3) * 0.4, z: l.z - 0.62 * sd, act: q < 0.3 ? 'lean' : q < 0.6 ? 'photo' : 'look', h: Math.PI / 2 + (rnd() - 0.5) * 0.6 }; if (a.spot.act === 'lean') a.spot.h = Math.PI / 2; }
            }
            const sp = a.spot;
            tx = sp.x; tz = sp.z;
            if (sp.pose && l.scene === 'shoot') { a.act = 'pose'; a.heading = Math.atan2(l.x - a.x, l.z - a.z); }   // (facing the camera)
            else { a.act = sp.pose ? 'look' : l.scene || sp.act !== 'pose' ? sp.act : 'look'; a.heading = sp.h ?? l.heading; }
          }
          const d = Math.hypot(tx - a.x, tz - a.z); speed = onRoad(a.x, a.z) ? 1.5 : d > 1.2 ? l.speed * 1.3 : d > 0.15 ? (a.state === 'act' ? 0.6 : l.speed) : 0;
          if (d > 7) besides(a, l, tx - l.x, tz - l.z);
        } else if (a.state === 'act') {
          a.wait -= dta;
          if (a.wait <= 0) { a.state = 'walk'; a.act = null; a.gesture = null; a.faceTo = null; a.photoAt = null; a.spot = null; a.scene = null; if (a.atRail) { a.atRail = false; a.i = Math.min(a.i + 1, a.path.length - 1); } }
          tx = a.x; tz = a.z; speed = 0;
          // the last step or two to their own place at the railing, then turned to the view
          const sp = a.spot;
          if (sp && !sp.done && a.state === 'act') {
            const d = Math.hypot(sp.x - a.x, sp.z - a.z);
            sp.t = (sp.t || 0) + dta;
            if (d < 0.12 || sp.t > 8) { sp.done = true; a.heading = sp.h; }
            else { tx = sp.x; tz = sp.z; speed = 0.7; }
          }
          // the one taking a partner's photo aims at them
          if (a.scene === 'shoot' && a.partner && sp && sp.done) a.photoAt = [a.partner.x, a.partner.z + 0.0];
        } else if (a.state === 'goto') {
          // called over to something (an accident in the road): walk to a spot, then stand and watch
          const g = a.goal; g.t = (g.t || 0) + dta;
          tx = g.x; tz = g.z; speed = a.speed * 1.1;
          if (Math.hypot(tx - a.x, tz - a.z) < 0.55 || g.t > 25) {
            a.state = 'act'; a.act = g.act || 'look'; a.wait = g.wait || 20; a.goal = null;
            if (g.face) { a.faceTo = g.face; a.heading = Math.atan2(g.face[0] - a.x, g.face[1] - a.z); a.photoAt = a.act === 'photo' ? g.face : null; }
            tx = a.x; tz = a.z; speed = 0;
          }
        } else if (a.state === 'shop') {
          const sh = a.shop;
          if (sh.phase === 'inside') { sh.wait -= dta; tx = a.x; tz = a.z; speed = 0; if (sh.wait <= 0) { sh.phase = 'outward'; sh.t = 0; a.x = sh.step.x; a.z = sh.step.z; a.inside = false; if (rnd() < 0.65) a.bags = Math.min(3, (a.bags || 0) + 1 + (rnd() < 0.3 ? 1 : 0)); } }   // (out of the door on to the step)
          else {
            const g = sh.phase === 'in' ? sh.step : sh.out;                // to the doorstep (then through it), or back out
            tx = g.x; tz = g.z; speed = 1.0;
            sh.t = (sh.t || 0) + dta;
            if (Math.hypot(tx - a.x, tz - a.z) < 0.45 || sh.t > 12) {
              if (sh.phase === 'in') { sh.phase = 'inside'; sh.t = 0; a.inside = true; a.x = sh.door.x; a.z = sh.door.z; }   // (through the doorway: out of sight)
              else { a.state = 'walk'; a.shop = null; a.inside = false; a.i = Math.min(a.i + 1, a.path.length - 1); }
            }
          }
        } else if (a.state === 'bus') {
          // waiting at the stop; given up after a while (walk off somewhere)
          a.wait -= dta; tx = a.x; tz = a.z; speed = 0;
          if (a.wait <= 0) { a.kind = 'local'; a.startAt = { id: `BS:${a.busStop}` }; trip(a); }
        } else if (a.state === 'board') {
          tx = a.door.x; tz = a.door.z; speed = 1.25;
          if (Math.hypot(tx - a.x, tz - a.z) < 0.7) { a.gone = true; a.hold = 4 + rnd() * 10; a.kind = rnd() < 0.5 ? 'commuter' : 'local'; continue; }
        } else if (a.state === 'kerb') {
          // the green man, and enough of it left to get across (it lasts ~20 s; 23 m at 1.2 m/s)
          // (waiting at the kerb itself, spread along it, not in the middle of the pavement)
          tx = a.wx ?? a.x; tz = a.wz ?? a.z; speed = Math.hypot(tx - a.x, tz - a.z) > 0.35 && !queued(a, tx, tz, 0.85) ? 0.5 : 0;
          if (!speed) { a.wx = a.x; a.wz = a.z; }
          const sg = state.sig[a.sig || 'bund'];
          if (sg.aspect === 'walk' && sg.walkFor < 4) { a.state = 'cross'; a.i++; }
        } else {
          own = true;
          // walking onto a zebra without having waited at the kerb (started mid-crossing, or nudged back
          // onto the kerb): wait for the green man like everyone else
          if (a.state === 'walk' && a.i > 0) {
            const pv0 = net.by[a.path[a.i - 1]], ze0 = pv0 && pv0.links.find((e) => e.to === a.path[a.i] && e.kind === 'zebra');
            if (ze0) { a.i--; a.state = 'kerb'; a.sig = ze0.sig; tx = a.x; tz = a.z; speed = 0; }
          }
        }
        if (own && (a.state === 'walk' || a.state === 'cross')) {
          [tx, tz, n] = target(a);
          if (a.state === 'cross') speed = Math.max(a.speed, 1.2);
          const d = Math.hypot(tx - a.x, tz - a.z), pv = net.by[a.path[a.i - 1]];
          const passed = pv && ((n.x - a.x) * (n.x - pv.x) + (n.z - a.z) * (n.z - pv.z)) < 0;
          const last = a.i === a.path.length - 1;
          // coming up to a zebra while people wait there for the green man: join them from behind
          if (n.kerb && a.state === 'walk' && d < 3.5 && a.path[a.i + 1] && net.by[n.id].links.some((e) => e.to === a.path[a.i + 1] && e.kind === 'zebra') && queued(a, tx, tz, 1.0)) { a.wx = a.x; a.wz = a.z; arrive(a, n, dta); tx = a.x; tz = a.z; speed = 0; }
          // (the ends of a zebra are reached at the kerb itself: not cut across early, through the people waiting there)
          else if (d < (last ? 2 : n.kerb ? 0.5 : n.w > 0.65 ? 1.2 : 0.45) || passed) { if (a.state === 'cross') a.state = 'walk'; a.wx = freeSpot(tx, tz, false) ? tx : n.x; a.wz = freeSpot(tx, tz, false) ? tz : n.z; arrive(a, n, dta); if (a.state !== 'walk' && a.state !== 'cross') { tx = a.x; tz = a.z; speed = 0; } }
        }
        // on a carriageway without crossing (pushed off the kerb in a crowd, a partner left behind):
        // back to the nearest kerb at once
        const ld = a.kind === 'follower' ? a.group.guide : a.leader;
        let rescue = false;
        if (a.state !== 'cross' && !(ld && ld.state === 'cross') && onRoad(a.x, a.z)) {
          rescue = true; speed = 1.4; tz = a.z;
          if (inHenan(a.x, a.z)) tx = a.x < NJ.henan.xc ? NJ.henan.x0 - 0.4 : NJ.henan.x1 + 0.4;
          else if (a.x < L.westCurbX) tz = a.z < 0 ? -L.street.roadHalfW - 0.4 : L.street.roadHalfW + 0.4, tx = a.x;
          else tx = a.x < (L.westCurbX + L.eastCurbX) / 2 ? L.westCurbX - 0.4 : L.eastCurbX + 0.4;
        }
        // ---- steering ----
        // a bump just now: the half-step away, then slower for a moment (engine/flinch.js)
        const fl = a.flinch ? stepFlinch(a, dta) : null;
        if (a.flinch) speed *= flinchSpeed(a);
        // getting out of a car's way: a quick step or jump aside, their own walking held back meanwhile
        const sh = a.shove && a.shove.t > 0 ? a.shove : null;
        if (sh) { speed *= 0.2; sh.t -= dta; if (sh.t <= 0) a.shove = null; }
        const dx = tx - a.x, dz = tz - a.z, d = Math.hypot(dx, dz);
        const moving = d > 0.05 && speed > 0;
        const fx = d > 0.05 ? dx / d : Math.sin(a.heading), fz = d > 0.05 ? dz / d : Math.cos(a.heading);
        const stuck = a.stuck > 1;
        // Far from you (beyond ~32 m, back within 26 m) nobody can see how people give way to each other:
        // they follow their lane without looking out for anyone. Steering everyone costs ten times as much
        // at Bund densities (docs/living-city-architecture.md D3); close up, everyone steers as before.
        if (fp) { const qx = fp.x - a.x, qz = fp.z - a.z, q2 = qx * qx + qz * qz; a.far = a.far ? q2 > (steerR - 6) ** 2 : q2 > steerR * steerR; } else a.far = false;
        if (!a.far) steered++;
        let farGo = false;
        if (a.far && !rescue && !fl && !sh) {
          steer.a = a; steer.rescue = false; steer.lead = a.kind === 'follower' ? a.group.guide : a.leader; steer.offRoad = !onRoad(a.x, a.z);
          const vx = moving ? fx * speed : 0, vz = moving ? fz * speed : 0, nx = a.x + vx * dta, nz = a.z + vz * dta;
          // (a wall, a corner or the kerb in the way: this step is steered properly, below)
          if (!moving || !bad(nx, nz)) {
            const k = Math.min(1, dta * 4); a.vx += (vx - a.vx) * k; a.vz += (vz - a.vz) * k;
            a.x = nx; a.z = nz; a.y = groundHeight(a.x, a.z, a.y + 0.5); a.v = Math.hypot(a.vx, a.vz); a.stuck = 0;
            if (a.v > 0.15 && (a.state !== 'act' || (a.spot && !a.spot.done))) a.heading = Math.atan2(a.vx, a.vz);
            a.phase = (a.phase + a.v * dta / 1.35) % 1;
            stats.far = (stats.far || 0) + 1;
            farGo = true;
          }
        }
        if (farGo) continue;
        const P = steer;
        P.a = a; P.fx = fx; P.fz = fz; P.vx = moving ? fx * speed : 0; P.vz = moving ? fz * speed : 0;
        P.look = a.phone ? 1.1 : 2.8; P.lat = 0; P.brake = 0; P.cap = speed; P.sx = 0; P.sz = 0;
        // Looking ahead (~3 s; about a second with eyes on a phone) along where I mean to go: anyone I
        // would pass too close to moves me aside early, keeping right when we meet head-on (as people
        // do here), and slows me if it's close; we pass shoulder to shoulder. Close up, personal space.
        const cx0 = Math.floor(a.x / CELL), cz0 = Math.floor(a.z / CELL);
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
          const c = grid.get(key(cx0 + i, cz0 + j)); if (!c) continue;
          for (let q = 0; q < c.length; q++) {
            const o = c[q];
            if (o === a || o.gone || Math.abs(o.y - a.y) > 1) continue;
            const px = o.x - a.x, pz = o.z - a.z, dd2 = px * px + pz * pz;
            if (dd2 > 36) continue;
            const mine = together(a, o), dd = Math.sqrt(dd2);
            const rr = mine ? 0.66 : 0.8;
            if (dd < rr && dd > 1e-4) {
              const k = (rr - dd) / rr * 1.6; P.sx -= px / dd * k; P.sz -= pz / dd * k;
              if (!mine && o.id > a.id && dd < CONTACT) touch(a, o, px / dd, pz / dd);
            }
            if (!mine && moving && !stuck) predict(px, pz, o.vx, o.vz, PASS, 0.4);
          }
        }
        if (others) for (const o of others) {
          const px = o.x - a.x, pz = o.z - a.z; if (Math.abs(px) > 6 || Math.abs(pz) > 6) continue;
          const dd = Math.hypot(px, pz); if (dd < 1.0 && dd > 1e-4) { const k = (1.0 - dd) * 1.8; P.sx -= px / dd * k; P.sz -= pz / dd * k; }
          if (moving && !stuck) predict(px, pz, o.vx || 0, o.vz || 0, PASS, 0.4);
        }
        if (player && Math.abs((player.y ?? a.y) - a.y) < 1.2) {
          // you: a wider berth, seen coming from further off (you walk faster than anyone here)
          const px = player.x - a.x, pz = player.z - a.z, dd = Math.hypot(px, pz);
          if (dd < 10) {
            if (dd < 1.3 && dd > 1e-4) { const k = (1.3 - dd) / 1.3 * 2.4; P.sx -= px / dd * k; P.sz -= pz / dd * k; }
            if (moving) { const lk = P.look; P.look = Math.max(lk, a.phone ? 1.8 : 3.2); predict(px, pz, player.vx || 0, player.vz || 0, PASS_YOU, 0.5, 2.2, 3); P.look = lk; }
          }
        }
        const obs = fixed.get(key(cx0, cz0)) || empty;
        for (let q = 0; q < obs.length; q++) {
          const ob = obs[q], ox = a.x - ob[0], oz = a.z - ob[1], r = ob[2]; if (Math.abs(ox) > r + 1 || Math.abs(oz) > r + 1) continue;
          const od = Math.hypot(ox, oz); if (od < r + 0.4 && od > 1e-4) { const k = (r + 0.4 - od) * 2.2; P.sx += ox / od * k; P.sz += oz / od * k; }
        }
        // a car in the way (on the zebra, at the kerb): seen from a few metres off and walked round
        for (let q = 0; q < cars.length; q++) {
          const ob = cars[q], ox = a.x - ob.x, oz = a.z - ob.z, r = ob.r; if (Math.abs(ox) > r + 3 || Math.abs(oz) > r + 3) continue;
          const od = Math.hypot(ox, oz); if (od < r + 1.2 && od > 1e-4) { const k = (r + 1.2 - od) * 1.6; P.sx += ox / od * k; P.sz += oz / od * k; }
          if (moving) predict(-ox, -oz, 0, 0, r + 0.5, 0.6);
        }
        let vx = P.vx, vz = P.vz;
        if (moving) {
          const att = a.phone ? 0.5 : 1, lat = Math.max(-1.4, Math.min(1.4, P.lat)) * att;
          const wx = fx - fz * lat, wz = fz + fx * lat, wl = Math.hypot(wx, wz) || 1;   // (my right-hand side is (-fz, fx))
          const sp = Math.min(P.cap, speed * (1 - 0.8 * Math.min(1, P.brake) * att));
          vx = wx / wl * sp; vz = wz / wl * sp;
        }
        const sw = stuck ? 0.35 : moving ? 1 : 0.6;
        vx += P.sx * sw; vz += P.sz * sw;
        const vm = Math.hypot(vx, vz), vcap = Math.max(speed * 1.25, 0.6);
        if (vm > vcap) { vx *= vcap / vm; vz *= vcap / vm; }
        // never into a wall, a planter, the railing, a building; never onto the road except crossing
        // (or following your guide / partner over the zebra while the green man is still on). The kerb
        // is one of these edges: seen ahead and walked along, never pushed against.
        P.lead = a.kind === 'follower' ? a.group.guide : a.leader; P.rescue = rescue; P.offRoad = !onRoad(a.x, a.z);
        const vl0 = Math.hypot(vx, vz);
        if (vl0 > 0.05) {
          // feelers: if the way ahead is a wall or the kerb, turn along it (toward my target's side)
          const ux = vx / vl0, uz = vz / vl0, len = 0.3 + vl0 * 0.45;
          if (bad(a.x + ux * len, a.z + uz * len)) {
            if (turnFree(ux, uz, len, (ux * fz - uz * fx) >= 0 ? 1 : -1)) { vx = P.tx * vl0 * P.tk; vz = P.tz * vl0 * P.tk; } else { vx *= 0.2; vz *= 0.2; }
          }
        }
        // smooth: people don't change velocity instantly
        const k = Math.min(1, dta * 4);
        a.vx += (vx - a.vx) * k; a.vz += (vz - a.vz) * k;
        const mx = a.vx + (fl ? fl[0] : 0) + (sh ? sh.vx : 0), mz = a.vz + (fl ? fl[1] : 0) + (sh ? sh.vz : 0);
        let nx = a.x + mx * dta, nz = a.z + mz * dta;
        if (bad(nx, nz)) {
          // slide along whatever it is, keeping the pace (not a crawl into the corner)
          const ml = Math.hypot(mx, mz) || 1e-6, ux = mx / ml, uz = mz / ml;
          if (turnFree(ux, uz, ml * dta, (ux * fz - uz * fx) >= 0 ? 1 : -1)) {
            const wv = Math.hypot(a.vx, a.vz) * P.tk;
            nx = a.x + P.tx * ml * P.tk * dta; nz = a.z + P.tz * ml * P.tk * dta; a.vx = P.tx * wv; a.vz = P.tz * wv;
            if (bad(nx, nz)) { nx = a.x; nz = a.z; }                // (a corner: the shorter step clipped it)
          } else { nx = a.x; nz = a.z; a.vx *= 0.3; a.vz *= 0.3; }
        }
        // and never inside a car, whatever the steering came to (a step out to its side)
        for (let q = 0; q < cars.length; q++) {
          const ob = cars[q], ox = nx - ob.x, oz = nz - ob.z, min = ob.r + 0.3, od = Math.hypot(ox, oz);
          if (od < min) { const k = (min - od) / (od || 1e-3), ex = nx + (od ? ox : 1e-3) * k, ez = nz + oz * k; if (!bad(ex, ez)) { nx = ex; nz = ez; } }
        }
        // stuck (wanting to walk, going nowhere): first stop giving way so much and head straight for
        // the middle of the lane (see target()); after a few seconds, ease through whoever is in the way
        const prog = Math.hypot(nx - a.x, nz - a.z) / dta;
        if (moving && prog < 0.12) a.stuck = (a.stuck || 0) + dta; else a.stuck = Math.max(0, (a.stuck || 0) - dta * 2);
        if (a.stuck > 3 && moving) {
          const ex = a.x + fx * 0.4 * dta, ez = a.z + fz * 0.4 * dta;
          if (!bad(ex, ez)) { nx = ex; nz = ez; }
          if (a.stuck - dta <= 3) stats.unstuck++;
        }
        a.x = nx; a.z = nz;
        a.y = groundHeight(a.x, a.z, a.y + 0.5);
        a.v = Math.hypot(a.vx, a.vz);
        if (a.v > 0.15 && (a.state !== 'act' || (a.spot && !a.spot.done)) && !(a.flinch && a.flinch.t < FLINCH.stepFor)) a.heading = Math.atan2(a.vx, a.vz);
        a.phase = (a.phase + a.v * dta / 1.35) % 1;                     // one stride cycle ~1.35 m
      }
      // how far out people steer round each other: 32 m, drawn in where it's packed so that about 150 do
      // (a dense railing costs no more than a quiet street)
      if (fp) steerR = steered > 160 ? Math.max(16, steerR - 0.5) : steered < 110 ? Math.min(32, steerR + 0.25) : steerR;
      stats.steered = steered; stats.steerR = steerR;
      if (bumpMemo.size > 400) for (const [k2, t2] of bumpMemo) if (clock - t2 > SOCIAL.pairCooldown) bumpMemo.delete(k2);
    },
    // a bump (here, or with you / someone outside the crowd: world/bumps.js): flinch, a half-step
    // away, a glance; not again while still flinching
    flinch(a, ox, oz, hard = 0.6) {
      if (a.flinch && a.flinch.t < a.flinch.dur) return null;
      return startFlinch(a, ox, oz, { hard });
    },
    // pushed aside (dx, dz) over `dur` seconds: out of a car's way (world/roadReactions.js)
    shove(a, dx, dz, dur = 0.4) { a.shove = { vx: dx / dur, vz: dz / dur, t: dur }; },
    // called over to watch something at (fx, fz): walk to (x, z), then stand there (act: 'look' or
    // 'photo', a phone up at it) for `wait` seconds. Only people on their own, on foot, off the road.
    gather(a, x, z, { face = null, act = 'look', wait = 20 } = {}) {
      if (a.gone || a.out || a.kind === 'follower' || a.kind === 'guide' || a.kind === 'jogger' || a.leader || !(a.state === 'walk' || a.state === 'act')) return false;
      if (a.atRail) { a.atRail = false; a.i = Math.min(a.i + 1, a.path.length - 1); }
      a.state = 'goto'; a.goal = { x, z, face, act, wait }; a.act = null; a.gesture = null;
      return true;
    },
    // 22:00, the Bund goes over to its late-night lighting: everyone at the railing lowers the phone and,
    // over the next five minutes, drifts off (most within two). -> how many were at the railing
    lightsOut(r = rnd) {
      let n = 0;
      for (const a of agents) {
        if (a.gone || a.out || !a.atRail || a.state !== 'act') continue;
        n++;
        if (a.act === 'photo' || a.act === 'selfie' || a.act === 'pose') { a.act = 'look'; a.photoAt = null; a.scene = null; }
        const u = r();
        a.wait = Math.min(a.wait, 2.5 + (u < 0.7 ? (u / 0.7) * 110 : 110 + ((u - 0.7) / 0.3) * 190));
      }
      return n;
    },
    // ~17:10, the floods come on: walkers on the promenade stop where they are and photograph the lit
    // Bund behind them (most) or Pudong across the river, for 20-90 s. -> how many stopped
    floodsOn({ share = 0.45, r = rnd } = {}) {
      let n = 0;
      for (const a of agents) {
        if (a.gone || a.out || a.state !== 'walk' || a.x < 9 || a.x > 26) continue;   // (the deck)
        if (r() > share) continue;
        const bund = r() < 0.6, act = r() < 0.75 ? 'photo' : 'selfie', side = (bund ? -1 : 1) * (act === 'selfie' ? -1 : 1);
        if (this.gather(a, a.x, a.z, { face: [a.x + side * 60, a.z + (r() - 0.5) * 40], act, wait: 20 + r() * 70 })) n++;
      }
      return n;
    },
    stats,
    get clock() { return clock; },
    // a bus at this stop with its doors open: who was waiting gets on; some get off
    board(stopId, door) {
      let n = 0;
      for (const a of agents) if (!a.gone && a.state === 'bus' && a.busStop === stopId) { a.state = 'board'; a.door = door; n++; }
      return n;
    },
    alight(stopId, door, count) {
      let n = 0;
      for (const a of agents) {
        if (n >= count) break;
        if (!a.gone || a.kind === 'follower' || a.kind === 'guide' || a.leader || a.partner) continue;
        a.kind = 'local'; a.startAt = { id: `BS:${stopId}` }; trip(a);
        a.x = door.x + (rnd() - 0.5) * 0.6; a.z = door.z + (rnd() - 0.5) * 1.2; a.y = groundHeight(a.x, a.z, 1);
        n++;
      }
      return n;
    },
    // people on or about to step onto the carriageway, for engine/traffic.js
    // a car (parked or driven) as a few circles along its body: people walk round it
    setCars(list) { cars = list || []; },
    onCarriageway() {
      const out = [];
      for (const a of agents) if (!a.gone && !a.out && a.x > L.westCurbX - 1.2 && a.x < L.eastCurbX + 1.2 && Math.abs(a.z) < 6) out.push({ x: a.x, z: a.z, vx: a.vx, vz: a.vz, crossing: a.state === 'cross' || onRoad(a.x, a.z), crowd: a.id, dodging: !!(a.dodge && a.dodge.makes) });
      return out;
    },
    onHenan() {
      const out = [];
      for (const a of agents) if (!a.gone && !a.out && a.x > NJ.henan.x0 - 1.2 && a.x < NJ.henan.x1 + 1.2 && Math.abs(a.z - NJ.zc) < 8) out.push({ x: a.x, z: a.z - NJ.zc, vx: a.vx, vz: a.vz, crossing: a.state === 'cross' || inHenan(a.x, a.z), crowd: a.id });
      return out;
    },
    // for the tests and the minimap
    count() { return agents.filter((a) => !a.gone).length; },
  };
  return crowd;
}
