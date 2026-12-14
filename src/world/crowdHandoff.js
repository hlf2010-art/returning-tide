// A requested LOD can differ from the one actually drawn. A full-body pool
// can be at capacity with no free instance of a particular role, and the
// skinned batch can itself reject an instance. Never hide a billboard on
// the strength of last frame's opacity or an unsuccessful reservation.
export function crowdHandoff(size, stats) {
  const coverage = new Float32Array(size);
  function begin() {
    coverage.fill(0);
    stats.held = stats.overflow = stats.recovered = 0;
  }
  function hold(id, eligible, near, pending, middle, fading, fades) {
    near.delete(id);
    pending.delete(id);
    fading.delete(id);
    if (eligible) {
      middle.add(id);
      fades[id] = 1;
      stats.held++;
    } else {
      fades[id] = 0;
    }
  }
  function submitted(id, opacity, accepted) {
    if (accepted) coverage[id] = opacity;
    else stats.overflow++;
  }
  function opacity(id, requested) {
    if (requested > 0 && !coverage[id]) stats.recovered++;
    return coverage[id];
  }
  return { begin, hold, submitted, opacity };
}
