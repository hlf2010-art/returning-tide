// Peaks in seconds on Lin's Mandarin recordings. Each beat is
// [time, width, brow, smile, downward gaze, lateral glance, nod in radians].
// Keep movement small: the neck has already aimed at the player.
const beats = {
  'm1-offer': [
    [.54,.47,.22,.026,0,0,-.023], [1.46,.35,.14,0,0,.062,-.009],
    [1.98,.39,0,-.018,.26,.033,.031], // searches for the date
    [4.3,.35,.035,0,.07,.06,.021],
    [6.09,.62,-.045,-.04,.32,-.13,.046], // no one has seen Zhou
    [9.82,.62,.018,-.023,.347,.06,.048],
    [10.93,.32,.032,-.015,.13,.12,.022],
    [11.96,.38,.135,.018,0,0,-.024], [12.56,.38,.217,.026,0,0,-.018], [13.26,.35,.186,.012,0,0,-.014],
  ],
  'm1-accept': [[.46,.38,.075,0,.015,-.26,.014],[5.64,.46,.06,0,.1,0,.025],[8.78,.27,.14,-.042,0,0,.032]],
  'm1-remind': [[.7,.4,.058,0,.04,-.136,.01],[4.41,.35,.12,.025,.016,0,.027]],
  'm1-sealed': [[.25,.28,.01,.004,.30,0,.048],[1.25,.49,.038,.043,.23,0,.044],
    [1.85,.49,.091,.108,0,0,-.018],[2.77,.32,.093,.115,.02,0,.069],
    [3.6,.39,.06,.021,.08,.06,-.018],[5.22,.54,.068,.096,.03,0,.022]],
  'm1-sealed-rewound': [[.65,.45,.08,-.025,.34,0,.04],[1.85,.51,.021,-.035,.26,.15,.019],[3.52,.52,.08,.035,.06,0,-.01],[4.92,.28,.055,.11,0,0,.04]],
  'm1-opened': [[.83,.61,-.033,-.048,.4,.02,.061],
    [1.71,.25,.055,-.024,.035,.02,-.012],[2.31,.42,.21,-.046,0,0,-.033],
    [4.39,.44,.026,-.04,.07,.065,.014],[5.56,.36,.04,-.052,.012,0,.043],
    [6.21,.29,-.009,-.056,.018,0,-.009]],
  'm1-after-sealed': [[.65,.48,.13,.11,0,0,-.017],[3.94,.31,.06,.11,.025,0,.036]],
  'm1-after-opened': [[.57,.34,.14,0,.02,.078,-.012],[2.2,.58,0,-.02,.08,-.24,.01],[3.35,.4,.032,.024,0,0,.02]],
};

export function linDelivery(out, cue, dt) {
  const row = cue && beats[cue.id];
  const alpha = 1 - Math.exp(-Math.max(0, dt) * 23);
  // Accumulate in reusable storage. Smooth interruptions when a line is skipped.
  for (let j=0; j<5; j++) out[j+5] = 0;
  if (Array.isArray(row) && Number.isFinite(cue.elapsed)) {
    for (const beat of row) {
      const phase = (cue.elapsed - beat[0]) / beat[1];
      if (Math.abs(phase) > 3) continue;
      const weight = Math.exp(-phase*phase);
      for (let j=0; j<5; j++) out[j+5] += beat[j+2]*weight;
    }
  }
  for (let j=0; j<5; j++) out[j] += alpha*(out[j+5]-out[j]);
}
