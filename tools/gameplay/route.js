// If a DOM capture is requested, let Chrome composite this exact frame
// before requesting the next one. The simulation and post passes are unmodified.
const raf = window.requestAnimationFrame.bind(window);
let pending = false,
  afterCapture;
if (opts.ui) {
  window.requestAnimationFrame = (callback) =>
    raf(function wait(now) {
      if (pending) raf(wait);
      else callback(now);
    });
  window.releaseFrame = () => {
    pending = false;
    if (afterCapture) {
      const advance = afterCapture;
      afterCapture = undefined;
      advance();
    }
  };
}
if (location.protocol.startsWith('http'))
  localStorage.setItem(
    'bund.gfx',
    JSON.stringify({
      preset: 'custom',
      scale: 1,
      fps: 0,
      shadows: 1,
      msaa: opts.msaa,
      ao: opts.ao,
      ssr: false,
      bloom: true,
      mirror: opts.mirror,
      refl: opts.refl,
      lod: opts.lod,
      auto: false,
    }),
  );
Object.defineProperty(window, '__bund', {
  configurable: true,
  set(g) {
    Object.defineProperty(window, '__bund', { value: g });
    queueMicrotask(() => {
      let { renderer: r, composer: c } = g.R,
        draw = c.render.bind(c),
        can = r.domElement;
      const points = {
        A: [-48.38, -218.8, 0.16, 0.073],
        B: [-22.8, 2.8, -1.38, 0.084],
        C: [20.5, -20, -1.67, 0.103],
        D: [21.2, -15, -1.235, -0.095],
        E: [0.72, -4.72, -1.57, 0.14],
        F: [-5.04, 2.31, 2.42, -0.115], // walk from the east curb towards the stopped northbound lanes
      };
      // G is optional. Choose a real pedestrian near the route, leaving
      // appearance, traffic, movement and the crowd pool untouched.
      let wearer;
      const pedestrianStart = () => {
        const walkers = g.world.crowd.agents.filter(a => !a.gone && !a.out && !a.inside);
        const candidates = walkers.filter(a =>
          a.look?.acc?.mask &&
          a.x > 11 && a.x < 25.8 && a.z > -245 && a.z < 82);
        const options = [];
        for (const a of candidates) {
          const distance = 3.21 + Math.min(2.9, 1.95 * a.v);
          for (const turn of [0, .45, -.45, 1, -1]) {
            const dir = a.heading + turn;
            const x = a.x + distance*Math.sin(dir), z = a.z + distance*Math.cos(dir);
            if (x < 11 || x > 25.35) continue;
            // Keep the line of sight clear of people and ensure the lens
            // starts on the walkable deck. Never move or redress an actor.
            const dx = x-a.x, dz = z-a.z;
            let obstruction = 0;
            for (const b of walkers) {
              if (a === b) continue;
              const t = ((b.x-a.x)*dx + (b.z-a.z)*dz) / (distance*distance);
              if (t < 0 || t > 1.12) continue;
              const gap = Math.hypot(b.x-a.x-t*dx, b.z-a.z-t*dz);
              obstruction += Math.max(0, 1.2-gap);
            }
            const cost = Math.abs(turn) + a.v + Math.abs(z+10)*.002 + 2*obstruction
              + (a.x > 23 || x > 23 ? 2 : 0) + (a.child ? 1 : 0);
            options.push({a, cost, point: [x,z,dir+.16,-.081]});
          }
        }
        options.sort((a,b) => a.cost - b.cost);
        if (!options.length) return [18, 0, -.5, -.08];
        wearer = options[0].a;
        return options[0].point;
      };
      // Audit submissions after each draw, independently of the ranking
      // code. Several meshes per role share one animation stream. Count
      // partial dissolves once via the still-visible card, never twice.
      function crowdCensus(view) {
        const cards = view.group.getObjectByName('crowd-impostors').geometry;
        const streams = new Set();
        let middle = 0, far = 0;
        for (const m of view.group.children) {
          if (!m.visible || m.name !== 'crowd-mid') continue;
          const anim = m.geometry.attributes.iAnim;
          if (streams.has(anim)) continue;
          streams.add(anim);
          for (let j = 0; j < m.count; j++) if (anim.getW(j) >= 1) middle++;
        }
        for (let j = 0; j < cards.instanceCount; j++) {
          if (cards.attributes.iPos.getY(j) > -999 && cards.attributes.iFade.getX(j) < 1) far++;
        }
        const active = view.nearAgents();
        const near = active.filter(a => view.bodyOf(a)?.person.root.visible).length;
        return { near, middle, far, expected: active.length + cards.instanceCount,
          animationTime: view.stats.animationTime, held: view.stats.held, overflow: view.stats.overflow, recovered: view.stats.recovered };
      }
      let paths = [...opts.paths],
        id = '',
        i = -1,
        f = -1,
        start = false,
        calls = [],
        queued = [],
        angle = 0,
        up = 0;
      const lengthOfRoute = () => (id === 'E' ? opts.longCount : opts.count);
      const key = (code, on = true) => {
        document.body.dispatchEvent(
          new KeyboardEvent(on ? 'keydown' : 'keyup', {
            code,
            key: code.slice(-1).toLowerCase(),
            bubbles: true,
            cancelable: true,
          }),
        );
        calls.push(code + (on ? '+' : '-'));
      };
      const tap = (code) => {
        key(code);
        key(code, false);
      };
      const mouse = (dx, dy) => {
        document.dispatchEvent(
          new MouseEvent('mousemove', { movementX: dx, movementY: dy, buttons: 1, bubbles: true }),
        );
        calls.push([dx, dy]);
      };
      const next = () => {
        if (id) {
          key('KeyW', false);
          key('ShiftLeft', false);
          window.dispatchEvent(new MouseEvent('mouseup'));
          if (g.mode === 'photo') tap('KeyG');
          if (g.mode === 'dialogue' && i + 1 < paths.length) tap('Escape');
        }
        if (++i >= paths.length) {
          r.setAnimationLoop(null);
          Promise.all(queued).then(() => (window.done = true));
          return;
        }
        id = paths[i];
        f = -14;
        angle = up = 0;
        calls = [];
        g.player.teleport(...(id === 'G' ? pedestrianStart() : points[id]));
        console.log('RUN start', id, g.mode, performance.now(), g.R.pixels);
      };
      c.render = (dt) => {
        draw(dt);
        if (!start) {
          if (g.mode === 'entry') {
            g.start();
            start = true;
            next();
          }
          return;
        }
        const p = g.player,
          cam = g.camera;
        if (f >= 0) {
          let row = {
            mode: g.mode,
            drawCalls: r.info.render.calls,
            triangles: r.info.render.triangles,
            dt,
            renderedMs: performance.now(),
            body: [p.body.x, p.body.y, p.body.z],
            eye: cam.position.toArray(),
            yaw: p.yaw,
            pitch: p.pitch,
            fov: cam.fov,
            zoom: cam.zoom,
            effectiveFov: cam.getEffectiveFOV(),
            linClose: !!g.npcs?.byId?.lin?.closeActive,
            target: g.target?.id,
            controls: calls,
          };
          const view = g.world.crowdView;
          if (Number.isInteger(view?.stats?.overflow)) row.crowd = crowdCensus(view);
          if (id === 'G' && wearer) {
            const mask = g.world.crowdView.bodyOf(wearer)?.kit?.mask?.obj;
            row.wearer = { id: wearer.id, role: wearer.role, near: !!mask?.visible,
              distance: Math.hypot(p.body.x - wearer.x, p.body.z - wearer.z),
              wearerXZ: [wearer.x, wearer.z] };
          }
          let name = id + String(f).padStart(3, '0');
          pending = opts.ui.includes(id);
          queued.push(writeFrame(name, can.toDataURL('image/png'), row));
          if (f % 10 === 0 || f === lengthOfRoute() - 1)
            console.log('RUN', name, performance.now(), JSON.stringify(row));
          calls = [];
        }
        if (++f === lengthOfRoute()) {
          if (pending) afterCapture = next;
          else next();
          return;
        }
        if (f < 0) return;
        if (f === 0) {
          can.dispatchEvent(new MouseEvent('mousedown', { buttons: 1, bubbles: true }));
          key('KeyW');
        }
        let t = f / Math.max(1, lengthOfRoute() - 1),
          s = 0.5 - 0.5 * Math.cos(t * Math.PI);
        if (id === 'E') {
          // Run up the central stairs, then steer towards the pair by the
          // railing with mouse motion, stopping within talking distance.
          if (f === 0) key('ShiftLeft');
          // On the extended take, leave the conversation, turn right and
          // continue along the promenade. No changes to the camera pose.
          if (f >= 165 && lengthOfRoute() >= 250) {
            if (f === 167 && g.mode === 'dialogue') tap('Escape');
            if (g.mode !== 'play') return;
            if (f === 171) can.dispatchEvent(new MouseEvent('mousedown', { buttons: 1, bubbles: true }));
            if (f >= 172 && f <= 213) {
              const sweep = Math.sin((f - 171) * Math.PI / 43);
              mouse(Math.round(34 * sweep), Math.round(2 * sweep));
            }
            if (f === 196) key('KeyW');
            if (f === 242) key('KeyW', false);
            return;
          }
          if (g.mode !== 'play') return;
          let x = p.body.x,
            z = p.body.z,
            distance = Math.hypot(23.7 - x, -15 - z);
          let yaw = x < 9.7 ? -Math.PI / 2 + Math.atan2(z + 4.72, 3) : Math.atan2(x - 23.7, z + 15);
          let pitch = x < 8.8 ? 0.16 : x < 15 ? 0.042 : -0.075;
          let drag = (d) => Math.round(Math.max(-22, Math.min(22, d / 0.0021)));
          mouse(drag(p.yaw - yaw), drag(p.pitch - pitch));
          if (distance < 5 && !window.walked) {
            key('ShiftLeft', false);
            window.walked = true;
          }
          if ((distance < 2.7 || (distance < 3.6 && g.target?.id === 'lin')) && !window.arrived) {
            key('KeyW', false);
            window.arrived = f;
          }
          if (window.arrived && f === window.arrived + 6) tap('KeyE');
          return;
        }
        if (id === 'D') {
          if (f === 6) key('KeyW', false);
          if (f === 11) tap('KeyE');
          return;
        }
        if (id === 'G' && wearer) {
          if (f === 24) key('KeyW', false);
          const bearing = Math.atan2(p.body.x-wearer.x, p.body.z-wearer.z);
          const delta = p.yaw - bearing + .42*s - .16;
          mouse(Math.round(Math.max(-32,Math.min(32,Math.atan2(Math.sin(delta),Math.cos(delta))/.0021))),0);
          return;
        }
        let h = id === 'C' ? -155 : id === 'A' ? 155 : 186,
          v = id === 'F' ? 39 : id === 'B' ? -95 : id === 'C' ? -73 : -34;
        let x = Math.round(h * s),
          y = Math.round(v * Math.sin(Math.PI * t * 0.82));
        mouse(x - angle, y - up);
        angle = x;
        up = y;
        if (id === 'G' && f === 24) key('KeyW', false);
        if (id === 'C' && f === 32) {
          key('KeyW', false);
          tap('Space');
        }
      };
    });
  },
});
