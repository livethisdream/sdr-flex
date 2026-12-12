// A live view over a slow link: several requests in flight, and each answer drawn once.
// The server is a stub that answers after a fixed delay, the way a tunnel does.

import test from 'node:test';
import assert from 'node:assert/strict';
import { RemoteEngine } from '../src/remote.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function slowEngine(delayMs) {
  const e = new RemoteEngine('ws://unused/ws');
  e.ready = true;
  e.node = () => ({ out: { kind: 'iq' }, params: {} });
  e.effectiveTime = () => performance.now() / 1000;
  let n = 0;
  e.sent = 0;
  e.call = (m, a) => {
    e.sent++;
    return wait(delayMs).then(() => ({ frames: a.reqs.map(() => ({ kind: 'spectrum', data: [++n] })) }));
  };
  return e;
}

/** Paint the way the app does, 60 times a second, and count the distinct frames that came back. */
async function paint(e, ms) {
  const seen = [];
  for (const until = Date.now() + ms; Date.now() < until;) {
    e.frame('n', { bins: 256 });
    for (const f of e.takeFresh('n', { bins: 256 }, 8)) seen.push(f.data[0]);
    await wait(16);
  }
  return seen;
}

test('a slow link still brings frames at the paint rate, not one per round trip', async () => {
  const e = slowEngine(400);
  const seen = await paint(e, 2000);
  // One at a time through a 0.4 s round trip is 5 in 2 s. Sixteen in flight is up to 40 a second,
  // less the first round trip, and capped by painting at 60.
  assert.ok(seen.length >= 45, `only ${seen.length} frames in 2 s`);
});

test('each arrival is handed over once, in order', async () => {
  const e = slowEngine(100);
  const seen = await paint(e, 800);
  assert.ok(seen.length > 0);
  assert.equal(new Set(seen).size, seen.length, 'a frame was handed over twice');
  assert.deepEqual([...seen].sort((a, b) => a - b), seen, 'frames came out of order');
});

test('requests in flight stay capped', async () => {
  const e = slowEngine(1000);
  for (let i = 0; i < 100; i++) { e.frame('n', { bins: 256 }); await wait(1); }
  assert.equal(e.sent, 16);
});

test('a late answer does not replace a newer one', async () => {
  const e = slowEngine(0);
  const order = [];
  // The first request takes longer than the second.
  e.call = (m, a) => {
    const k = e.sent++;
    return wait(k === 0 ? 60 : 10).then(() => { order.push(k); return { frames: [{ kind: 'spectrum', data: [k] }] }; });
  };
  e.frame('n', { bins: 256 });
  await wait(1);
  e.frame('n', { bins: 256 });
  await wait(100);
  assert.deepEqual(order, [1, 0]);
  assert.equal(e.frame('n', { bins: 256 }).data[0], 1, 'the newer frame is still the one shown');
  assert.deepEqual(e.takeFresh('n', { bins: 256 }, 8).map((f) => f.data[0]), [1]);
});

test('only the newest few are handed over, so the waterfall never falls behind for good', async () => {
  const e = slowEngine(5);
  for (let i = 0; i < 6; i++) { e.frame('n', { bins: 256 }); await wait(1); }
  await wait(50);
  const got = e.takeFresh('n', { bins: 256 }, 2).map((f) => f.data[0]);
  assert.equal(got.length, 2);
  assert.deepEqual(e.takeFresh('n', { bins: 256 }, 8), [], 'the older ones are gone, not waiting');
});
