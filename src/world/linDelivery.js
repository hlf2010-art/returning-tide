// Peaks in seconds on Lin's Mandarin recordings. Each beat is
// [time, width, brow, smile, downward gaze, lateral glance, nod in radians].
// Keep movement small: the neck has already aimed at the player.
const beats = {
  'm1-offer': [
    [.54,.47,.22,.026,0,0,-.023], [1.46,.35,.14,0,0,.062,-.009],
    [1.835,.23,0,-.018,.21,.24,.021], // searches for the date
    [4.38,.32,.035,0,.07,.06,.021],
    [6.26,.65,-.045,-.04,.27,-.19,.043], // no one has seen Zhou
    [9.7,.58,.018,-.023,.31,.06,.047],
    [10.93,.32,.032,-.015,.13,.12,.022],
    [11.55,.39,.13,.018,0,0,-.024], [12.46,.28,.19,.026,0,0,-.018],
  ],
  'm1-accept': [[.46,.38,.075,0,.015,-.26,.014],[5.64,.46,.06,0,.1,0,.025],[8.78,.27,.14,-.042,0,0,.032]],
  'm1-remind': [[.7,.4,.058,0,.04,-.136,.01],[4.41,.35,.12,.025,.016,0,.027]],
  'm1-sealed': [[.53,.42,.014,.03,.34,0,.048],[1.78,.49,.135,.128,0,0,.041],[2.31,.32,.1,.082,.02,0,-.012],[4.5,.47,.043,.075,.03,0,.02]],
  'm1-sealed-rewound': [[.65,.45,.08,-.025,.34,0,.04],[1.85,.51,.021,-.035,.26,.15,.019],[3.52,.52,.08,.035,.06,0,-.01],[4.92,.28,.055,.11,0,0,.04]],
  'm1-opened': [[.83,.61,-.033,-.048,.4,.02,.061],[1.61,.33,.055,-.024,.21,.02,.022],[2.43,.42,.16,-.046,0,0,-.028],[4.79,.38,.026,-.04,.05,.32,.011],[5.76,.44,.04,-.052,.012,0,.022]],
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
