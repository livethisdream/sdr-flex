// Captures sent to a box from a page (ADR-0047): in pieces, never over a file already
// there, inside the size and space limits, and listed and opened like any other.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RemoteEngine } from '../src/remote.js';
import { createServer } from '../../server/main.js';
import { checkName } from '../../server/uploads.js';
import { pickPair, safeName, uploadCapture } from '../src/upload.js';

const META = JSON.stringify({
  global: { 'core:datatype': 'cf32_le', 'core:sample_rate': 250000 },
  captures: [{ 'core:sample_start': 0, 'core:frequency': 162475000 }],
});
const samples = (n) => Buffer.from(new Float32Array(2 * n).map((_, i) => Math.sin(i / 5) * 0.4).buffer);

async function box(t, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdrflex-upload-'));
  const uploadDir = path.join(dir, 'up');
  const { server } = createServer({ webDir: dir, captureDir: null, quiet: true, ringDir: dir, uploadDir, ...opts });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return { base, uploadDir, port: server.address().port };
}

const file = (name, buf) => new File([buf], name);

test('names: what the box stores, and what the page sends', () => {
  assert.equal(checkName('fm.sigmf-data'), null);
  assert.equal(checkName('fm.sigmf-meta'), null);
  for (const bad of ['../x.cf32', '.hidden.cf32', 'a/b.cf32', 'notes.txt', '', 'x y.cf32']) assert.ok(checkName(bad), bad);
  assert.equal(safeName('my capture (1).sigmf-data'), 'my_capture__1_.sigmf-data');
  assert.equal(safeName('../../etc.cf32'), 'etc.cf32');
});

test('a pair is found in either order, and half a pair is refused', () => {
  const d = file('fm.sigmf-data', samples(8)), m = file('fm.sigmf-meta', META);
  for (const order of [[d, m], [m, d]]) {
    const p = pickPair(order);
    assert.equal(p.data, d); assert.equal(p.meta, m);
  }
  assert.match(pickPair([m]).error, /only the .sigmf-meta/);
  assert.match(pickPair([file('x.txt', 'hi')]).error, /drop a capture/);
  assert.equal(pickPair([file('x.cu8', 'ab')]).meta, null);
});

test('a dropped pair is sent in pieces, listed as sent, and opens at its SigMF rate', async (t) => {
  const { base, uploadDir, port } = await box(t);
  const pieces = [];
  const fetchFn = (url, opts) => { if (opts && opts.method === 'PUT') pieces.push(url); return fetch(url, opts); };
  const data = file('fm.sigmf-data', samples(50_000));
  // A small piece size is not configurable, so send enough for two at the real size
  // only in the big test below; here one piece each.
  const name = await uploadCapture({ data, meta: file('fm.sigmf-meta', META) }, { base, fetchFn });
  assert.equal(name, 'fm.sigmf-data');
  assert.equal(fs.statSync(path.join(uploadDir, 'fm.sigmf-data')).size, data.size);
  assert.ok(pieces[0].includes('fm.sigmf-meta'), 'metadata goes first');
  assert.equal(fs.readdirSync(uploadDir).filter((n) => n.endsWith('.partial')).length, 0);

  const e = new RemoteEngine(`ws://127.0.0.1:${port}/ws`);
  const hello = await e.connect();
  t.after(() => e._sock.close());
  assert.equal(hello.upload, true);
  await e.createSession();
  const c = (await e.listCaptures()).find((k) => k.id === '+fm.sigmf-data');
  assert.ok(c && c.uploaded && c.sigmf);
  await e.openCapture(c.id);
  assert.equal(e.capture.sampleRate, 250000);
  assert.equal(e.capture.centerHz, 162475000);
});

test('the same file again is not sent again; a different one gets a new name', async (t) => {
  const { base, uploadDir } = await box(t);
  const a = file('x.cf32', samples(1000));
  assert.equal(await uploadCapture({ data: a, meta: null }, { base }), 'x.cf32');
  let puts = 0;
  const fetchFn = (url, opts) => { if (opts && opts.method === 'PUT') puts++; return fetch(url, opts); };
  assert.equal(await uploadCapture({ data: a, meta: null }, { base, fetchFn }), 'x.cf32');
  assert.equal(puts, 0);
  const b = file('x.cf32', samples(2000));
  assert.equal(await uploadCapture({ data: b, meta: null }, { base }), 'x-2.cf32');
  assert.equal(fs.statSync(path.join(uploadDir, 'x.cf32')).size, a.size, 'the first is untouched');
});

test('the box refuses an overwrite, a wrong offset, too much, and a full disk', async (t) => {
  const { base } = await box(t, { uploadMax: 1000 });
  const put = (name, q, body) => fetch(`${base}/uploads/${name}?${q}`, { method: 'PUT', body });
  let r = await put('a.cu8', 'offset=0&total=4&done=1', 'abcd');
  assert.equal(r.status, 200);
  r = await put('a.cu8', 'offset=0&total=4&done=1', 'wxyz');
  assert.equal(r.status, 409);
  r = await put('b.cu8', 'offset=2&total=4', 'ab');
  assert.equal(r.status, 409);
  assert.equal((await r.json()).partial, 0);
  r = await put('c.cu8', 'offset=0&total=5000', 'ab');
  assert.equal(r.status, 413);
  r = await put('d.cu8', 'offset=0&total=2', 'abcdef');
  assert.equal(r.status, 413);
  r = await put('..%2Fescape.cu8', 'offset=0&total=2&done=1', 'ab');
  assert.equal(r.status, 400);
  r = await put('e.cu8', 'offset=0&total=4', 'ab');           // half, then cut off
  assert.equal((await r.json()).partial, 2);
  r = await put('e.cu8', 'offset=2&total=4&done=1', 'cd');    // and carried on
  assert.equal(r.status, 200);
  assert.equal((await r.json()).bytes, 4);

  const full = await box(t, { uploadFree: 10 });
  r = await fetch(`${full.base}/uploads/f.cu8?offset=0&total=4&done=1`, { method: 'PUT', body: 'abcd' });
  assert.equal(r.status, 507);
});

test('a big capture goes in more than one piece and resumes after a cut', async (t) => {
  const { base, uploadDir } = await box(t);
  const big = Buffer.alloc(32 * 1024 ** 2 + 12345, 7);
  // Cut off after the first piece, as a dropped connection would.
  let n = 0;
  const cutting = (url, opts) => {
    if (opts && opts.method === 'PUT' && ++n === 2) return Promise.reject(new Error('connection lost'));
    return fetch(url, opts);
  };
  await assert.rejects(() => uploadCapture({ data: file('big.cu8', big), meta: null }, { base, fetchFn: cutting }));
  const seen = [];
  await uploadCapture({ data: file('big.cu8', big), meta: null },
    { base, onProgress: (s, tot) => seen.push([s, tot]) });
  assert.equal(fs.statSync(path.join(uploadDir, 'big.cu8')).size, big.length);
  assert.equal(seen.length, 1, 'only the second piece was sent again');
  assert.deepEqual(seen[0], [big.length, big.length]);
});

test('a box with nowhere writable takes no uploads', async (t) => {
  const { base } = await box(t, { uploadDir: null });
  const r = await fetch(`${base}/uploads/x.cu8`);
  assert.equal(r.status, 404);
});
