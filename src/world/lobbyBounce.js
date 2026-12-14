// Visibility of a finite emitter from a floor sample. Approximate each
// upright blocker by a cylinder. The penumbra grows with the distance
// between sample and blocker. All lengths and heights are in metres.
export function visibleEmitter(x, z, light, blockers) {
  const dx = light.x - x, dz = light.z - z;
  const d2 = dx * dx + dz * dz;
  if (d2 < 1e-5) return 1;
  let v = 1;
  for (let i = 0; i < blockers.length; i++) {
    const b = blockers[i], bx = b.x - x, bz = b.z - z;
    const t = (bx * dx + bz * dz) / d2;
    if (t <= 0 || t >= 1 || t * light.h > b.h + light.radius * t + b.r) continue;
    const across = bx * dz - bz * dx;
    const width = .055 + t * light.radius;
    const reach = b.r + width;
    if (across * across >= d2 * reach * reach) continue;
    const offset = Math.abs(across) / Math.sqrt(d2);
    const top = Math.max(0, t * light.h - b.h);
    const fraction = Math.min(1, Math.max(0, (reach - Math.hypot(offset, top)) / (2 * width)));
    const coverage = Math.min(1, b.r / width) * fraction * fraction * (3 - 2 * fraction);
    v *= 1 - .91 * coverage;
  }
  return v;
}

// Compute only the low-frequency incident field, once per interior.
// Keep separate daylight and artificial channels for time-of-day blending.
export function bakeEmitters(ctx, lights, blockers) {
  const scratch = document.createElement('canvas');
  const scale = 10;
  for (const l of lights) {
    scratch.width = Math.ceil(2 * l.rx * scale);
    scratch.height = Math.ceil(2 * l.rz * scale);
    const g = scratch.getContext('2d'), data = g.createImageData(scratch.width, scratch.height);
    const candidates = blockers.filter(b => Math.abs(b.x-l.x) < l.rx+b.r && Math.abs(b.z-l.z) < l.rz+b.r);
    for (let j=0;j<scratch.height;j++) for (let i=0;i<scratch.width;i++) {
      const u = 2 * (i + .5) / scratch.width - 1, v = 2 * (j + .5) / scratch.height - 1;
      const d = u*u + v*v;
      if (d >= 1) continue;
      const at = 4*(j*scratch.width + i);
      const sky = visibleEmitter(l.x+u*l.rx, l.z+v*l.rz, l, candidates);
      const energy = l.strength * (1-d)**2 * (.09 + .91*sky);
      data.data[at + (l.daylight ? 2 : 1)] = Math.round(255 * energy);
      data.data[at + 3] = 255;
    }
    g.putImageData(data,0,0);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(scratch,l.x-l.rx,l.z-l.rz,l.rx*2,l.rz*2);
    ctx.restore();
  }
}
