// Remote interiors have always-on floor and collision data. Only construct
// their visual scene, local actors and controls on the first visit.
export function regionalInterior(build, registerLights, { near, destination, onBuilt } = {}) {
  let room;
  const enter = () => {
    if (!room) {
      room = build();
      registerLights(room.lights);
      if (onBuilt) onBuilt(room);
    }
    return room;
  };
  return {
    get built() { return !!room; },
    get group() { return room?.group; },
    get here() { return room?.here ?? false; },
    get inRoom() { return room?.inRoom ?? false; },
    get open() { return room?.open ?? false; },
    get step() { return room?.step ?? null; },
    goUp() { return enter().goUp(); },
    arrive(id, info) { return id === destination && enter().arrive(id, info); },
    update(dt, body) {
      if (!room && near?.(body)) enter();
      room?.update(dt, body);
    },
    candidates() { return room?.candidates() ?? []; },
    talkables() { return room?.talkables?.() ?? []; },
    owns(id) { return room?.owns(id) ?? false; },
    prompt(id) { return room?.prompt(id); },
    interact(id) { return room?.interact(id); },
    key(code) { return room?.key(code); },
  };
}
