import assert from 'node:assert/strict';
import { guardFrames } from '../src/ui/recovery.js';
import { retryAsset } from '../src/engine/assetRetry.js';

const http = (status) => Object.assign(new Error('request failed'), { response: { status } });
await Promise.all([new TypeError('fetch failed'), http(408), http(429), http(503)].map(async (error) => {
  let count = 0;
  assert.equal(await retryAsset(async () => { if (++count === 1) throw error; return 'loaded'; }), 'loaded');
  assert.equal(count, 2);
}));
for (const error of [http(404), new SyntaxError('manifest'), new Error('invalid GLB'), http(500)]) {
  let count = 0;
  await assert.rejects(retryAsset(async () => { count++; throw error; }), (e) => e === error);
  assert.equal(count, error.response?.status === 500 ? 2 : 1);
}
console.log('PASS  bounded asset retries and permanent errors');

for (const first of ['context', 'frame']) {
  const canvas = new EventTarget(), failures = [];
  let frames = 0;
  const guarded = guardFrames(canvas, () => {
    if (++frames > 1) throw new Error('injected failure');
  }, (reason) => failures.push(reason));
  guarded(0);
  const log = console.error;
  try {
    console.error = () => {};
    if (first === 'frame') guarded(16);
    for (let i = 0; i < 2; i++) {
      const event = new Event('webglcontextlost', { cancelable: true });
      canvas.dispatchEvent(event);
      assert.equal(event.defaultPrevented, true);
    }
    guarded(32);
    assert.deepEqual(failures, [first]);
    assert.equal(frames, first === 'context' ? 1 : 2);
  } finally { console.error = log; }
}
console.log('PASS  a single recovery after context loss or frame errors');
