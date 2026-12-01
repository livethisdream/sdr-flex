// The audio sink over a slow link: pulls asked for ahead, several at once, played in the order
// they were asked for, and the sound held behind the playhead rather than left to run dry.

import test from 'node:test';
import assert from 'node:assert/strict';
import { AudioMixer } from '../src/audio.js';

const RATE = 48_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Just enough of an AudioContext: a clock, and a record of what was started when.
class FakeContext {
  constructor() { this.t0 = performance.now(); this.state = 'running'; this.started = []; }
  get currentTime() { return (performance.now() - this.t0) / 1000; }
  createGain() { return { gain: { value: 1 }, connect() {}, disconnect() {} }; }
  createBuffer(nch, frames, rate) {
    const ch = Array.from({ length: nch }, () => new Float32Array(frames));
    return { duration: frames / rate, getChannelData: (c) => ch[c] };
  }
  createBufferSource() {
    const ctx = this;
    return { playbackRate: { value: 1 }, connect() {}, start(at) { ctx.started.push({ at, buffer: this.buffer }); } };
  }
}

// A box that answers every pull after `rttMs`, each pull carrying where in the capture it began.
function slowEngine(rttMs, live) {
  const nodes = new Map([
    ['src', { id: 'src', out: { kind: 'real', sampleRate: RATE } }],
    ['sink', { id: 'sink', parent: 'src', params: {} }],
  ]);
  const e = { speed: 1, asked: [], inflight: 0, most: 0,
    node: (id) => nodes.get(id), isLive: () => live,
    async readAudio(_id, t0, count) {
      e.asked.push(t0);
      e.most = Math.max(e.most, ++e.inflight);
      await sleep(rttMs);
      e.inflight--;
      const data = new Float32Array(count).fill(0.1);
      data.t0 = t0;
      return { data, sampleRate: RATE, channels: 1 };
    } };
  return e;
}

async function run(rttMs, live, seconds) {
  globalThis.window = { AudioContext: FakeContext };
  const m = new AudioMixer();
  const e = slowEngine(rttMs, live);
  const w0 = performance.now();
  const playhead = () => 10 + (performance.now() - w0) / 1000;
  await m.add('sink', playhead());
  const timer = setInterval(() => m.pump(e, playhead), 50);
  await sleep(seconds * 1000);
  clearInterval(timer);
  return { m, e, started: m.ctx.started };
}

test('a link slower than the audio it carries keeps up by asking ahead, and plays in order', async () => {
  // 200 ms a pull, each holding 120 ms: one at a time, this falls behind on every pull.
  const { e, started } = await run(200, true, 3);
  assert.ok(e.most >= 2, `pulls overlap (at most ${e.most} at once)`);
  for (let i = 1; i < e.asked.length; i++) assert.ok(e.asked[i] > e.asked[i - 1], 'asked for in order');
  // Played back to back once it has settled: no gap between one chunk's end and the next's start.
  const late = started.filter((s) => s.at > 1.2);
  assert.ok(late.length >= 8, `${late.length} chunks played in the last stretch`);
  for (let i = 1; i < late.length; i++) {
    const prev = late[i - 1];
    assert.ok(Math.abs(late[i].at - (prev.at + prev.buffer.duration)) < 1e-6, `chunk ${i} follows the one before it`);
  }
});

test('a radio is never asked for audio past its newest sample', async () => {
  const { e } = await run(200, true, 2);
  // The playhead rides LIVE_LAG_S (0.3 s) behind the newest sample; nothing is asked for past it.
  const newest = 10 + 2 + 0.3;
  for (const t0 of e.asked) assert.ok(t0 + 0.12 <= newest + 1e-6, `asked for ${t0.toFixed(3)} s`);
});

test('a fast link holds the sound no further behind than it was', async () => {
  const { m } = await run(5, false, 1.5);
  assert.equal(m.voice('sink').delay, 0);
});

test('a pause is not taken for a slow link', async () => {
  globalThis.window = { AudioContext: FakeContext };
  const m = new AudioMixer();
  const e = slowEngine(5, false);
  let t = 10;
  await m.add('sink', t);
  for (let i = 0; i < 10; i++) { m.pump(e, () => t); t += 0.05; await sleep(50); }
  await sleep(1200);                       // paused: nothing pumps, the clock runs on
  for (let i = 0; i < 6; i++) { m.pump(e, () => t); t += 0.05; await sleep(50); }
  assert.equal(m.voice('sink').delay, 0);
});
