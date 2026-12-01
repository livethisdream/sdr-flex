// Recipes read from their .grc files, and the chain a chain recipe becomes (ADR-0043).
//
//   node --test web/test/recipes.test.mjs
//
// Reading a recipe needs GNU Radio's Python (for its YAML); skipped where it is not installed.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chainOf, settingsFor, STEPS } from '../src/recipes.js';
import { MockEngine } from '../src/engine.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(here, '..', '..', 'server', 'gr', 'recipes.py');
const python = process.env.SDRFLEX_GR_PYTHON || 'python3';
const hasYaml = spawnSync(python, ['-c', 'import yaml'], { stdio: 'ignore' }).status === 0;
const skip = !hasYaml && 'no Python with YAML here';

const read = (dir) => JSON.parse(spawnSync(python, [SCRIPT, ...(dir ? [dir] : [])], { encoding: 'utf8' }).stdout);

test('the shipped recipes load, each from its own .grc and nothing else', { skip }, () => {
  const { recipes, errors } = read();
  assert.deepEqual(errors, []);
  const cw = recipes.find((r) => r.name === 'cw'), wbfm = recipes.find((r) => r.name === 'wbfm');
  assert.equal(cw.kind, 'node');
  assert.equal(cw.node, 'core.cw');
  assert.deepEqual(cw.derived, { offsetHz: 'strongest-carrier' });
  assert.equal(cw.history, 'history');
  assert.ok(cw.params.samp_rate.fromStream && cw.params.start_index.fromStream);
  assert.equal(wbfm.kind, 'chain');
  assert.equal(wbfm.title, 'WBFM broadcast');
  assert.equal(wbfm.output, 'stereo');
  assert.equal(wbfm.listen, true);
  assert.deepEqual(fs.readdirSync(path.join(here, '..', '..', 'recipes')).filter((f) => !f.endsWith('.grc')), [],
                   'no file beside a recipe');
});

test("WBFM becomes an FM demod and a stereo decode, given the recipe's settings by name", { skip }, async () => {
  const wbfm = read().recipes.find((r) => r.name === 'wbfm');
  assert.deepEqual(chainOf(wbfm), ['core.fm_discriminator', 'core.stereo']);
  // Against real nodes, so a renamed setting on either side shows up here.
  const e = new MockEngine({ latency: false });
  await e.createSession();
  const c = e.root.out.centerHz;
  const t = await e.addNode({ parent: e.root.id, op: 'core.tuner', selection: { f0: c - 40e3, f1: c + 40e3 } });
  const fm = e.node((await e.addNode({ parent: t.id, op: 'core.fm_discriminator' })).id);
  const st = e.node((await e.addNode({ parent: fm.id, op: 'core.stereo' })).id);
  assert.deepEqual(settingsFor(wbfm, fm), { deviationHz: 75000 });
  assert.deepEqual(settingsFor(wbfm, st), { deemphasisUs: 75 });
  assert.deepEqual(settingsFor(wbfm, e.node(t.id)), { widthHz: 240000 });
});

test('a recipe that is broken says what is wrong, and the others still load', { skip }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'recipes-'));
  try {
    fs.copyFileSync(path.join(here, '..', '..', 'recipes', 'wbfm.grc'), path.join(dir, 'wbfm.grc'));
    const cw = fs.readFileSync(path.join(here, '..', '..', 'recipes', 'cw.grc'), 'utf8');
    fs.writeFileSync(path.join(dir, 'broken.grc'), cw.replace('derived: offsetHz=strongest-carrier', 'derived: nope=strongest-carrier'));
    const { recipes, errors } = read(dir);
    assert.deepEqual(recipes.map((r) => r.name), ['wbfm']);
    assert.match(errors[0], /broken: derives 'nope', which is not one of its parameters/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a chain with a block SDR Flex has no step for is refused, naming the block', () => {
  const r = { title: 'Odd', blocks: [{ id: 'blocks_vector_sink_f', name: 'b0', params: {} }],
              connections: [['pad_source_0', '0', 'b0', '0'], ['b0', '0', 'pad_sink_0', '0']], params: {} };
  assert.throws(() => chainOf(r), /no step for the GNU Radio block blocks_vector_sink_f/);
  assert.ok(STEPS.analog_wfm_rcv_pll);
});

// A static host has no Python, so the tab reads web/recipes.json instead: what recipes.py printed.
const STATIC = path.join(here, '..', 'recipes.json');

test('web/recipes.json is what the .grc files say, so a tab with no box has the same recipes', { skip }, () => {
  const { recipes } = read(path.join(here, '..', '..', 'recipes'));
  assert.deepEqual(JSON.parse(fs.readFileSync(STATIC, 'utf8')), recipes,
    'stale: regenerate with  python3 server/gr/recipes.py recipes | python3 -c "import json,sys; ' +
    'json.dump(json.load(sys.stdin)[\'recipes\'], open(\'web/recipes.json\',\'w\'), indent=1)"');
});

test('the in-tab engine builds every chain recipe web/recipes.json carries', async () => {
  const recipes = JSON.parse(fs.readFileSync(STATIC, 'utf8'));
  const chains = recipes.filter((r) => r.kind === 'chain');
  assert.ok(chains.some((r) => r.name === 'wbfm'), 'WBFM is there');
  for (const r of chains) {
    const e = new MockEngine({ latency: false });
    await e.createSession();
    let parent = e.root.id;
    if (r.input === 'iq') {
      const c = e.root.out.centerHz;
      parent = (await e.addNode({ parent, op: 'core.tuner', selection: { f0: c - 100e3, f1: c + 100e3 }, at: 0.5 })).id;
    }
    for (const op of chainOf(r)) parent = (await e.addNode({ parent, op, at: 0.5 })).id;
    assert.equal(e.node(parent).out.kind === 'real' || e.node(parent).out.kind === 'iq', true, `${r.name} ends in a signal`);
  }
});
