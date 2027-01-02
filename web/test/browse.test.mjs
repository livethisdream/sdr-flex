// Folders a box may look through read-only (SDRFLEX_BROWSE): a capture is opened where it
// sits, nothing is copied, and no request can read outside the folders named.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RemoteEngine } from '../src/remote.js';
import { createServer } from '../../server/main.js';
import { Browser, browseRoots } from '../../server/library.js';

/** A home folder with a SigMF pair two levels down, a hidden folder, and a link out. */
function tree(t) {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), 'sdrflex-browse-'));
  const home = path.join(top, 'home');
  const deep = path.join(home, 'radio', 'jan');
  fs.mkdirSync(deep, { recursive: true });
  fs.mkdirSync(path.join(home, '.secret'));
  fs.mkdirSync(path.join(top, 'outside'));
  const iq = new Float32Array(2 * 4096).map((_, i) => Math.sin(i / 7) * 0.5);
  fs.writeFileSync(path.join(deep, 'fm.sigmf-data'), Buffer.from(iq.buffer));
  fs.writeFileSync(path.join(deep, 'fm.sigmf-meta'), JSON.stringify({
    global: { 'core:datatype': 'cf32_le', 'core:sample_rate': 250000 },
    captures: [{ 'core:sample_start': 0, 'core:frequency': 100100000 }],
  }));
  fs.writeFileSync(path.join(home, '.secret', 'x.cf32'), Buffer.alloc(64));
  fs.writeFileSync(path.join(top, 'outside', 'y.cf32'), Buffer.alloc(64));
  fs.symlinkSync(path.join(top, 'outside'), path.join(home, 'escape'));
  t.after(() => fs.rmSync(top, { recursive: true, force: true }));
  return { top, home };
}

test('SDRFLEX_BROWSE names folders, with or without a name of their own', () => {
  assert.deepEqual(browseRoots('home=/browse'), [{ name: 'home', path: '/browse' }]);
  assert.deepEqual(browseRoots('/data/caps'), [{ name: 'caps', path: '/data/caps' }]);
  assert.deepEqual(browseRoots('a=/x,b=/y').map((r) => r.name), ['a', 'b']);
  assert.deepEqual(browseRoots(''), []);
  // A root that is not there is not offered, so an image that sets it browses nothing
  // until a folder is mounted.
  assert.equal(new Browser([{ name: 'gone', path: '/no/such/folder' }]).enabled, false);
});

test('a folder lists its subfolders and captures, and hides what it should', (t) => {
  const { home } = tree(t);
  const b = new Browser([{ name: 'home', path: home }]);
  const top = b.list('@home');
  assert.deepEqual(top.folders.map((f) => f.name), ['radio']);      // not .secret, not escape
  assert.equal(top.parent, null);
  const jan = b.list('@home/radio/jan');
  assert.equal(jan.parent, '@home/radio');
  assert.equal(jan.captures.length, 1);
  const c = jan.captures[0];
  assert.equal(c.id, '@home/radio/jan/fm.sigmf-data');
  assert.equal(c.sampleRate, 250000);
  assert.equal(c.centerHz, 100100000);
  assert.equal(c.sigmf, true);
  assert.deepEqual(b.list(null).folders, [{ name: 'home', path: '@home' }]);
});

test('no request reads outside the browsed folders', (t) => {
  const { home } = tree(t);
  const b = new Browser([{ name: 'home', path: home }]);
  for (const where of ['@home/..', '@home/../outside', '@home/escape', '@home/.secret', '@other', 'home', '@home/radio/../../outside']) {
    assert.throws(() => b.list(where), `${where} should be refused`);
  }
  for (const id of ['@home/escape/y.cf32', '@home/.secret/x.cf32', '@home/../outside/y.cf32']) {
    assert.throws(() => b.open(id), `${id} should be refused`);
  }
});

test('a browsed capture opens in place through the box, and the box reports browsing', async (t) => {
  const { top, home } = tree(t);
  const { server } = createServer({ webDir: top, captureDir: null, quiet: true, ringDir: top,
                                    browse: [{ name: 'home', path: home }] });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const e = new RemoteEngine(`ws://127.0.0.1:${server.address().port}/ws`);
  const hello = await e.connect();
  t.after(() => { e._sock.close(); server.close(); });
  assert.equal(hello.browse, true);
  await e.createSession();
  const d = await e.browseFolder('@home/radio/jan');
  assert.equal(d.captures[0].label, 'fm');
  await e.openCapture(d.captures[0].id);
  assert.equal(e.capture.sampleRate, 250000);
  assert.equal(e.capture.centerHz, 100100000);
  await assert.rejects(() => e.browseFolder('@home/escape'));
});

test('a box with no browse folders says so and refuses', async (t) => {
  const { top } = tree(t);
  const { server } = createServer({ webDir: top, captureDir: null, quiet: true, ringDir: top });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const e = new RemoteEngine(`ws://127.0.0.1:${server.address().port}/ws`);
  const hello = await e.connect();
  t.after(() => { e._sock.close(); server.close(); });
  assert.equal(hello.browse, false);
  await e.createSession();
  await assert.rejects(() => e.browseFolder(null), /browses no folders/);
  await assert.rejects(() => e.openCapture('@home/x.cf32'), /browses no folders/);
});
