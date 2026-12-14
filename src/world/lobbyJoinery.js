// The front desk, lift surrounds and rails are all fixed. Feed the same
// metre-UV batches as the cabinet work in interiors.js, keeping openings
// clear so neither the revolving door nor the lift slides through trim.
export function hotelJoinery({ box, room, y, bar, wood, dark, stone, bronze, gold, plaster, light }) {
  const { x0, x1, z0, z1, door } = room;
  function wall(x, z, theta) {
    const sx = Math.sin(theta), sz = Math.cos(theta);
    return (u, v, depth, width, h, thickness, mat) => {
      box(width, h, thickness, mat, x + u * sz + depth * sx, y + v, z - u * sx + depth * sz, theta);
    };
  }
  // Half-round dado with a recessed panel and two returns to the marble foot.
  const panels = (run, a, b) => {
    const mid = (a + b) * .5, w = b - a;
    run(mid, 0, .041, w, .164, .082, stone);
    run(mid, .157, .052, w, .018, .066, bronze);
    run(mid, 1.185, .034, w, .105, .068, wood);
    run(mid, 1.276, .038, w, .038, .086, gold);
    run(mid, 1.314, .031, w, .038, .064, wood);
    const n = Math.max(1, Math.round(w / 1.22)), pitch = w / n;
    for (let i = 0; i < n; i++) {
      const c = a + (i + .5) * pitch;
      for (const j of [-1, 1]) run(c + j * (pitch / 2 - .057), .196, .017, .044, .96, .042, bronze);
      for (const h of [.204, 1.124]) run(c, h, .018, pitch - .152, .039, .03, bronze);
    }
  };
  const north = wall(0, z0, 0), south = wall(0, z1, Math.PI);
  const west = wall(x0, 0, Math.PI / 2), east = wall(x1, 0, -Math.PI / 2);
  panels(north, x0, -52.86); panels(north, -43.14, x1);
  for (const x of [-50, -46]) panels(north, x - 1.13, x + 1.13);
  panels(south, -door[0], -x0);
  if (bar > door[1] + .1) panels(south, -bar, -door[1]);
  panels(west, -z1, 232.96); panels(west, 234.44, -z0);
  panels(east, z1 - 16, z1);
  // Hammered bronze pilaster strips either side of each moving leaf.
  for (const x of [-52, -48, -44]) {
    for (const sign of [-1, 1]) {
      north(x + sign * .776, 0, .067, .118, 2.64, .143, bronze);
      north(x + sign * .738, .06, .149, .018, 2.52, .012, gold);
      north(x + sign * .822, 0, .081, .033, 2.64, .142, gold);
      north(x + sign * .781, .012, .065, .136, .174, .18, stone);
    }
    north(x, 2.573, .073, 1.77, .094, .167, bronze);
    north(x, 2.665, .101, 1.83, .031, .149, gold);
    north(x, 2.696, .083, 1.67, .068, .168, wood);
    north(x, 2.766, .112, 1.47, .027, .103, gold);
  }
  // Stepped velvet-brown surrounds and a central strip of light over the sign.
  for (const z of [225.6, 232.2]) {
    west(z, 2.62, .048, .192, 1.63, .094, wood);
    west(z, 2.62, .091, .052, 1.63, .026, gold);
  }
  for (const h of [2.752, 3.982]) {
    west(228.9, h, .032, 6.53, .11, .106, wood);
    west(228.9, h + .044, .094, 6.57, .023, .03, gold);
  }
  west(228.9, 4.182, .096, 6.78, .088, .196, bronze);
  west(228.9, 4.162, .122, 6.43, .024, .084, light);
  // The other arcades also have panel mouldings. The east rail ends at
  // the first window reveal and the west panels flank the brass door.
  for (const [run, bays] of [[west, [216.6, 220.6, 240.6]], [east, [-226.15]]]) {
    for (const c of bays) {
      for (const s of [-1, 1]) {
        run(c + s * 1.76, 0, .075, .218, 5.16, .15, wood);
        run(c + s * 1.76, .2, .155, .02, 4.79, .029, gold);
        run(c + s * 1.40, 1.68, .037, .049, 2.96, .067, plaster);
        run(c + s * 1.352, 1.70, .029, .018, 2.92, .04, gold);
      }
      for (const h of [1.68, 4.58]) run(c, h, .037, 2.8, .064, .068, plaster);
    }
  }
  // Front panel joints and lower kick plate. Carved ribs are in the same
  // batch as the front desk. The stationery sits clear of the lamps.
  for (const [x, z, span] of [[x0 + 3.5, -228.9, 8.06], [x0 + 3.1, -237.5, 3.88]]) {
    const run = wall(x, z, Math.PI / 2), n = Math.round(span / 1.31);
    run(0, .01, .022, span, .12, .059, stone);
    run(0, .132, .034, span, .026, .061, gold);
    run(0, .937, .05, span, .064, .04, bronze);
    run(0, 1.041, .043, span + .12, .061, .054, wood);
    for (let i = 0; i <= n; i++) {
      const u = span * (i / n - .5);
      run(u, .16, .028, .092, .775, .06, bronze);
      run(u, .164, .06, .018, .763, .012, gold);
    }
    for (let i = 0; i < n; i++) {
      const u = span * ((i + .5) / n - .5);
      for (const h of [.234, .85]) run(u, h, .013, span / n - .27, .026, .03, bronze);
      for (const s of [-1, 1]) run(u + s * (span / n / 2 - .137), .259, .013, .026, .59, .03, bronze);
    }
    run(.21, 1.16, -.275, .42, .017, .31, dark);
    run(.21, 1.177, -.275, .36, .008, .267, plaster);
    run(.423, 1.181, -.26, .012, .012, .146, gold);
    run(-.27, 1.16, -.19, .218, .03, .071, bronze);
    run(-.27, 1.19, -.19, .193, .094, .019, gold);
  }
}
