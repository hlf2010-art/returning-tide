// The torso and the split arm share one blend. Three's fadeOut starts at
// full weight, which causes a jump if a second change cuts a fade short.
export function createPoseBlend(base, arm) {
  const umbrella = arm.umbrella;
  const layers = [];
  let current = null, elapsed = 0, duration = 0, cover = 0;

  function weights(t) {
    let umbrellaWeight = cover;
    for (let i = layers.length - 1; i >= 0; i--) {
      const layer = layers[i];
      if (layer !== current && t === 1) {
        layer.body.stop();
        if (layer.arm !== umbrella) layer.arm.stop();
        layers.splice(i, 1);
        continue;
      }
      const w = layer.from * (1 - t) + (layer === current ? t : 0);
      layer.body.setEffectiveWeight(w);
      if (layer.arm === umbrella) umbrellaWeight += w * (1 - cover);
      else layer.arm.setEffectiveWeight(w * (1 - cover));
    }
    umbrella.setEffectiveWeight(umbrellaWeight);
  }

  function play(name, fade = 0.35) {
    if (!base[name]) name = 'idle';
    if (current?.name === name) return;
    for (const layer of layers) layer.from = layer.body.weight;
    let next = layers.find((layer) => layer.name === name);
    if (!next) {
      const body = base[name].reset().play(), limb = arm[name];
      body.timeScale = 1;
      if (limb !== umbrella) {
        limb.timeScale = 1;
        limb.reset().play();
      }
      // Carry the footfall phase over the walk/jog boundary.
      if (current && (name === 'walk' && current.name === 'jog' || name === 'jog' && current.name === 'walk')) {
        body.time = limb.time = current.body.time / current.body.getClip().duration * body.getClip().duration;
      }
      next = { name, body, arm: limb, from: 0 };
      layers.push(next);
    }
    duration = current && fade > 0 ? fade : 0;
    current = next;
    elapsed = 0;
    weights(duration ? 0 : 1);
  }

  return {
    play,
    get state() { return current?.name; },
    get umbrella() { return cover; },
    setUmbrella(value) {
      if (cover === value) return;
      cover = value;
      weights(duration ? elapsed / duration : 1);
    },
    update(dt) {
      if (elapsed >= duration) return;
      elapsed = Math.min(duration, elapsed + dt);
      weights(elapsed / duration);
    },
    setGait(speed, speeds) {
      for (const layer of layers) {
        const { name, body, arm } = layer;
        if (name !== 'walk' && name !== 'jog') continue;
        body.timeScale = arm.timeScale = Math.max(0, Math.min(speed / speeds[name], name === 'walk' ? 1.7 : 1.4));
      }
    },
  };
}
