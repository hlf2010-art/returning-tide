import assert from 'node:assert/strict';
import { createLife, drain, load, save } from '../src/engine/life.js';
import { setupThreads, runAgenda } from '../src/world/agenda.js';
import { createSaves, readSlot, slotKey } from '../src/ui/saves.js';

const db = new Map();
let full = false;
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (k) => db.get(k) ?? null,
  removeItem(k) { db.delete(k); },
  setItem(k, v) { if (full) throw new Error('quota'); db.set(k, v); },
} });
globalThis.document = {
  body: { appendChild() {} },
  createElement: () => ({ style: {}, setAttribute() {}, addEventListener() {} }),
};

const live = createLife(), incoming = createLife();
incoming.clock.day = 9;
const loads = [], key = slotKey(1);
const panel = createSaves({
  getLife: () => live, serialize: save, deserialize: load,
  describe: (L) => String(L.clock.day), onLoad: (n) => loads.push(n),
});
assert.ok(panel.autosave());
const original = db.get(key);
for (const text of ['bad', '{"v":1}', save(createLife({ clock: {} })),
  save(createLife({ wallet: {} })), save(createLife({ threads: { dad: {} } })),
  save(createLife({ pendingCalls: [null] }))]) {
  assert.equal(panel.importText(1, text), false);
  assert.equal(db.get(key), original);
}
assert.ok(panel.importText(2, save(incoming)));
assert.deepEqual(loads, []);
live.clock.day = 2;
full = true;
assert.equal(panel.autosave(), false);
assert.equal(panel.importText(1, save(incoming)), false);
assert.equal(db.get(key), original);
assert.deepEqual(loads, []);
full = false;
live.clock.day = 1;
assert.ok(panel.autosave());
assert.ok(panel.importText(1, save(incoming)));
assert.deepEqual(loads, [1]);
panel.autosave();
assert.equal(readSlot(1, load).life.clock.day, 9);
assert.equal(db.get(key + ':backup'), original);
db.set(key, 'corrupt');
assert.equal(readSlot(1, load).life.clock.day, live.clock.day);
db.delete(key);
assert.equal(readSlot(1, load).life, null);
db.set(key, 'corrupt');
db.delete(key + ':backup');
assert.equal(readSlot(1, load).damaged, true);

const session = (initialRaw) => createSaves({
  playingSlot: 1, initialRaw, getLife: () => live, serialize: save, deserialize: load,
  describe: () => '', onLoad: (n) => loads.push(n),
});
db.set(key, original);
const stale = session(original);
db.set(key, save(incoming));
assert.equal(stale.autosave(), false);
assert.equal(stale.resetCurrent(), false);
assert.equal(session(null).autosave(), false); // fresh tools session with an occupied slot
assert.equal(db.get(key), save(incoming));
const current = session(save(incoming));
live.clock.minute = NaN;
assert.equal(current.autosave(), false);
assert.equal(db.get(key), save(incoming));
live.clock.minute = load(original).clock.minute;
full = true;
assert.equal(current.resetCurrent(), false);
assert.equal(db.get(key), save(incoming));
assert.deepEqual(loads, [1]);
full = false;
assert.ok(current.resetCurrent());
assert.deepEqual(loads, [1, 1]);
current.autosave(); // outgoing pagehide after a deliberate reset
assert.equal(db.has(key), false);
assert.equal(db.get(key + ':backup'), save(incoming));
assert.equal(db.has(key + ':meta'), false);
assert.equal(stale.autosave(), false);
assert.equal(db.has(key), false);

setupThreads(live);
live.flags.sawRiver = true;
runAgenda(live);
live.pendingCalls = drain(live).filter((e) => e.type === 'call');
const resumed = load(save(live));
runAgenda(resumed);
assert.equal(drain(resumed).filter((e) => e.type === 'call').length, 0);
assert.equal(resumed.pendingCalls.length, 1);
const ringing = resumed.pendingCalls.shift().script;
assert.equal(ringing, 'dad-arrival');
resumed.pendingCalls.push({ script: 'dad-plans' });
assert.deepEqual(load(save(resumed, ringing)).pendingCalls.map((c) => c.script), ['dad-arrival', 'dad-plans']);
assert.deepEqual(load(save(resumed)).pendingCalls, [{ script: 'dad-plans' }]);
console.log('PASS  save validation, imports, storage failures, recovery and pending calls');
