// The engine, over a socket.
//
// This class exists to answer one question: can the interface that was designed
// against an in-tab mock carry a real backend without the UI noticing? Everything here
// is in service of keeping that answer honest — the method names, arguments and return
// shapes are the ones `MockEngine` already had, and where something could not be done
// the same way the difference is written down rather than papered over.
//
// There is one real difference, and it is `frame`. The app calls it while it is
// painting, so it cannot wait for anything; a network cannot answer without waiting.
// The resolution is that `frame` is a *reader of the most recent answer* rather than a
// request:
//
//   - Live views: the last frame the server sent for that node and those options,
//     with a new request kicked off while fewer than LIVE_INFLIGHT are out. Latest
//     wins, and the cap keeps a slow link to a lower frame rate instead of a growing
//     queue. `takeFresh` hands the waterfall each arrival once.
//   - Prefill: the waterfall knows all two hundred and sixty of its row times the
//     moment it decides to prefill, so it says so with `prefetch` and the rows arrive
//     in batches of sixty-four. Asking one at a time would be 260 round trips.
//
// The consequence is that a live display is one round trip behind the engine. On a
// tailnet that is a millisecond. It is the correct behavior for a remote engine and
// the reason the frame rate holds when the link gets worse.

import { Graph, LIVE_LAG_S } from './graph.js';
import { encode, decode } from './proto.js';
import * as plugins from './plugins.js';
// The one piece of the mock engine a remote node still needs locally: a plugin node
// lives only in this tab, so its rename never reaches the server and has to be cleaned
// by the same rule the server would have used.
import { cleanName } from './engine.js';

const PREFETCH_BATCH = 64;
// The connection's health (watch). A live view's frame that has not come back in this long is
// given up and asked for again: one lost reply otherwise holds that view on its last frame for
// good, or until the rest of its requests in flight drain. A server quiet for PING_MS is asked
// whether it is there; one that says nothing for DEAD_MS is not, whatever the socket says: a
// phone that slept, or a network that changed under it, leaves a socket that looks open and
// carries nothing.
const STUCK_MS = 5000;
const PING_MS = 4000;
const DEAD_MS = 10000;
const PREFETCH_MAX = 2048;     // rows kept from prefill; a waterfall is ~260
// A live view keeps up to this many requests in flight. One at a time capped a view at one frame
// per round trip: through a tunnel that was 0.4 s, and the waterfall drew each spectrum 24 rows
// tall. Sixteen covers that round trip at about 40 a second; the box answers 8 at once in
// about the time it takes 3 one after another, and a view asks only as often as it paints.
const LIVE_INFLIGHT = 16;
const FRESH_MAX = 16;          // live frames kept for a waterfall that has not taken them yet

export class RemoteEngine extends Graph {
  constructor(url) {
    super();
    this.url = url || defaultUrl();
    this.ready = false;
    this.error = null;

    this._sock = null;
    this._next = 1;
    this._calls = new Map();       // id → { resolve, reject, onProgress, chunks }
    this._live = new Map();        // key → the most recent frame for it
    this._inflight = new Set();    // keys with a request outstanding
    this._livePending = new Map(); // key → live requests outstanding
    this._liveSeq = new Map();     // key → [last sent, last arrived], so a late answer is not shown
    this._fresh = new Map();       // key → live frames not yet taken by takeFresh, oldest first
    this._pre = new Map();         // key|time → frame, from prefetch
    this._rows = new Set();        // key|time with a request outstanding
    this._gen = 0;                 // bumped when the graph changes; older answers are dropped
    this._prefill = 0;             // which prefill is the newest, for the server to drop older ones
    this._queue = [];              // frame requests waiting for the next flush
    this._batching = false;
    this._onStatus = () => {};
    this._heard = 0;               // when anything last arrived from the server
    this._liveAt = 0;              // when a live view's frame last arrived
    this.health = { stuck: 0, pings: 0, dead: false };
  }

  onStatus(fn) { this._onStatus = fn; }

  // ── connection ───────────────────────────────────────────────────────────
  connect() {
    return new Promise((resolve, reject) => {
      let opened = false;
      const s = new WebSocket(this.url);
      s.binaryType = 'arraybuffer';
      this._sock = s;
      s.onmessage = (ev) => this._onMessage(ev.data);
      s.onerror = () => {};
      s.onclose = () => {
        clearInterval(this._watch);
        // Closing before it ever opened means nothing is listening. Saying so now
        // rather than at the timeout is the difference between a static host loading
        // instantly on the in-tab engine and appearing to hang for eight seconds.
        if (!opened) { this.error = 'nothing listening'; reject(new Error(`nothing listening at ${this.url}`)); return; }
        this.ready = false;
        this._onStatus({ connected: false });
        for (const c of this._calls.values()) c.reject(new Error('connection closed'));
        this._calls.clear();
        this._inflight.clear();
        this._livePending.clear();
      };
      s.onopen = async () => {
        opened = true;
        this.ready = true;
        this._heard = performance.now();
        this._watch = setInterval(() => this._check(), 1000);
        this._onStatus({ connected: true });
        try {
          const hello = await this.call('hello');
          this.server = hello;
          // The adapter table lives on the engine object here exactly as it does on the
          // server's, so everything that reads `engine.adapters` — the palette merge,
          // the Identify plan — does not have to know which engine it is talking to.
          this.adapters = hello.adapterTable || [];
          // And the recipes on the box (ADR-0043), for the same menu.
          this.recipes = hello.recipes || [];
          // Present only when the box has an API key (ADR-0022).
          this.assistant = hello.assistant || null;
          resolve(hello);
        } catch (e) { reject(e); }
      };
      // A socket that never opens has to fail visibly; a tab waiting forever on a
      // server that is not there looks exactly like a tab that is loading slowly.
      setTimeout(() => { if (!this.ready) { this.error = 'no answer'; reject(new Error(`no answer from ${this.url}`)); } }, 4000);
    });
  }

  call(m, a, onProgress) {
    return new Promise((resolve, reject) => {
      if (!this._sock || this._sock.readyState !== 1) { reject(new Error('not connected')); return; }
      const id = this._next++;
      this._calls.set(id, { resolve, reject, onProgress, chunks: null, m, t: performance.now(),
                            live: m === 'frames' && a && a.reqs && a.reqs.some((r) => r.live) });
      this._sock.send(encode({ id, m, a }));
    });
  }

  /**
   * Once a second: give up on a live frame that is not coming, ask a quiet server whether it is
   * there, and close a connection that has stopped answering, so the page knows it has.
   */
  _check() {
    const now = performance.now();
    for (const [id, c] of this._calls) {
      if (c.live && now - c.t > STUCK_MS) {
        this._calls.delete(id);
        this.health.stuck++;
        c.reject(new Error('no answer'));   // which frees its place, so it is asked again
      }
    }
    // Dead is a ping with nothing heard since it went, not a long silence: a hidden tab's timers
    // run once a minute, and a quiet minute there is the browser, not the server.
    if (this._pingAt && this._heard < this._pingAt && now - this._pingAt > DEAD_MS - PING_MS) {
      this.health.dead = true;
      try { this._sock.close(); } catch { /* already going */ }
      return;
    }
    if (now - this._heard > PING_MS && !(this._pingAt && this._heard < this._pingAt)) {
      this.health.pings++;
      this._pingAt = now;
      this.call('ping').catch(() => {});
    }
  }

  /** What the diagnostic readout shows: the socket, the calls waiting, and how stale things are. */
  status() {
    const now = performance.now();
    let oldest = null;
    for (const c of this._calls.values()) if (!oldest || c.t < oldest.t) oldest = c;
    return {
      socket: ['connecting', 'open', 'closing', 'closed'][this._sock ? this._sock.readyState : 3],
      heardS: (now - this._heard) / 1000,
      liveS: this._liveAt ? (now - this._liveAt) / 1000 : null,
      calls: this._calls.size,
      oldest: oldest ? { m: oldest.m, s: (now - oldest.t) / 1000 } : null,
      views: this._inflight.size + this._livePending.size,
      ...this.health,
    };
  }

  _onMessage(buf) {
    this._heard = performance.now();
    const msg = decode(buf);
    const c = this._calls.get(msg.id);
    if (!c) return;

    if (msg.t === 'progress') { c.onProgress && c.onProgress(msg.v); return; }
    if (msg.t === 'chunk') {
      // a span arrives in pieces; hold them until the reply says how many there were
      (c.chunks || (c.chunks = [])).push(msg.v);
      return;
    }
    this._calls.delete(msg.id);
    if (msg.g) this._adopt(msg.g);
    // A live source moves without anyone asking it to, so every frame reply carries
    // where its history now starts and ends. This is the one piece of state the client
    // cannot derive from its own clock (ADR-0030).
    if (msg.live && this.capture) {
      this.capture.windowS = msg.live;
      this.capture.durationS = msg.live[1];
    }
    if (msg.radio && this.capture) {
      this.capture.status = msg.radio.status;
      this.capture.dropped = msg.radio.dropped;
    }
    if (msg.t === 'err') { c.reject(new Error(msg.e)); return; }

    if (c.chunks && msg.v && msg.v.floats != null) {
      const data = new Float32Array(msg.v.floats);
      for (const ch of c.chunks) data.set(ch.data, ch.off);
      const { floats, ...rest } = msg.v;
      c.resolve({ ...rest, data });
      return;
    }
    c.resolve(msg.v);
  }

  // ── session ──────────────────────────────────────────────────────────────
  async createSession() {
    await this.call('createSession');
    return this.root;
  }

  /** What captures are on the box. The tab no longer holds the file (ADR-0029). */
  async listCaptures() {
    const r = await this.call('listCaptures');
    return r.captures;
  }

  /** One folder the box may browse read-only (SDRFLEX_BROWSE); no path, its roots. */
  async browseFolder(path) {
    return this.call('browseFolder', { path: path || null });
  }

  /** The decoder sources the box keeps, for this tab to load and run. */
  async listPlugins() {
    const r = await this.call('listPlugins');
    return r.plugins;
  }

  /** Every radio driver this build knows, and whether its program is installed. */
  async listRadios() {
    const r = await this.call('listRadios');
    return r.drivers;
  }

  /**
   * Start a radio and point the session at it.
   *
   * From here down nothing distinguishes this from opening a file: the source is a
   * medium either way (ADR-0005), and the only difference the client carries is that
   * its span moves.
   */
  async openRadio(kind, tuning) {
    this._forget();
    const r = await this.call('openRadio', { kind, tuning });
    this.ended = false;
    // A little behind the newest sample, as `tick` keeps it (LIVE_LAG_S).
    this.t = this.capture ? Math.max(0, this.capture.durationS - LIVE_LAG_S) : 0;
    return r;
  }

  async stopRadio() {
    this._forget();
    await this.call('stopRadio');
    return this.root;
  }

  /**
   * Open one by the id `listCaptures` gave. Not a file object: the samples live on the
   * server and a display asks for windows of them, so shipping the file to the browser
   * to ship windows of it back would be a strange use of a network.
   */
  async openCapture(id) {
    if (id && typeof id === 'object') {
      throw new Error('this engine reads captures from the server — choose one from the library');
    }
    this._forget();
    await this.call('openCapture', { id });
    this.t = 0;
    this.ended = false;
    return this.root;
  }

  // ── graph ────────────────────────────────────────────────────────────────
  async palette(nodeId) {
    const r = await this.call('palette', { nodeId });
    // A plugin loaded in this tab is an operation the server has never heard of, so
    // the two lists are merged here rather than there (see `runPlugin`).
    //
    // The node can be gone by the time the reply lands — a snapshot arrived with it
    // removed, or it was never the server's to begin with — and a menu is not worth
    // throwing over.
    const n = this.node(nodeId);
    if (!n) return r.ops;
    const ext = plugins.forKind(n.out.kind)
      .map((p) => ({ id: p.id, name: p.name, group: p.group || 'Decode',
                     in: p.in, out: p.out, external: true,
                     ...(p.local ? { local: p.local, localWhy: p.local } : {}) }));
    const have = new Set(r.ops.map((o) => o.id));
    return r.ops.concat(ext.filter((o) => !have.has(o.id)));
  }

  async addNode({ parent, op, selection, at, withNode = null, recipe = null }) {
    const spec = plugins.get(op);
    if (spec) return this._addPluginNode({ parent, op, spec });
    const r = await this.call('addNode', {
      // Which recipe made it, when one did, so the tabs can fold its steps together.
      ...(recipe ? { recipe } : {}),
      // `withNode` travels. A Math node made from the menu already carries its second
      // input at creation (ADR-0038) and this call used to drop it, so on a server engine
      // it arrived with one — which reads as the node having forgotten what you told it.
      parent, op, selection, withNode,
      at: at != null ? at : this.effectiveTime(parent),
    });
    this._forget();
    return this.node(r.id);
  }

  /**
   * A plugin node exists only in this tab.
   *
   * Plugins are JavaScript somebody dropped on the window. In a browser that is a
   * sandbox; on the server it would be arbitrary code running as the server, against
   * every capture on the box, at the invitation of anything that can reach the port.
   * That is a real change in posture and not one to make as a side effect of moving
   * the engine, so the boundary stays where it was: the server produces bytes, this
   * tab runs the decoder over them (ADR-0029).
   */
  _addPluginNode({ parent, op, spec }) {
    const p = this.node(parent);
    const id = `p${this._next++}`;
    const params = {};
    for (const pm of spec.params || []) {
      params[pm.id] = { value: pm.default, mode: pm.auto ? 'auto' : 'manual',
        auto: pm.auto ? { from: 'the default this decoder ships with', confident: false } : null };
    }
    const node = { id, parent, op, label: spec.name, params, plugin: op, local: true,
                   letter: null, stub: false,
                   out: { kind: spec.out, sampleRate: p.out.sampleRate, centerHz: p.out.centerHz } };
    this.nodes.set(id, node);
    return node;
  }

  async removeNode(id) {
    const local = [];
    const walk = (x) => { for (const c of this.children(x)) { walk(c.id); if (c.local) local.push(c.id); } };
    walk(id);
    const n = this.node(id);
    if (n && n.local) { for (const c of local) this.nodes.delete(c); this.nodes.delete(id); return; }
    await this.call('removeNode', { id });
    for (const c of local) this.nodes.delete(c);
    this._forget();
  }

  async setParam(nodeId, key, value, mode = 'manual', extra = {}) {
    const n = this.node(nodeId);
    if (n && n.local) {
      n.params[key] = { ...n.params[key], value, mode };
      n._records = null;
      return { node: n, rebuilt: false };
    }
    const r = await this.call('setParam', { nodeId, key, value, mode, extra });
    this._forget();
    return { node: this.node(nodeId), rebuilt: r.rebuilt };
  }

  async setMode(nodeId, key, mode) {
    const n = this.node(nodeId);
    if (n && n.local) { n.params[key] = { ...n.params[key], mode }; return n; }
    await this.call('setMode', { nodeId, key, mode });
    return this.node(nodeId);
  }

  /**
   * A rename is the one graph edit that does not invalidate a single sample.
   *
   * So it deliberately does not `_forget()`, where every other mutation here does. The
   * spectrum, the pre-fetched spans and the frames in flight are all still correct and
   * still about the same node; throwing them away to change a word would put a visible
   * stutter on the cheapest edit in the tool.
   *
   * The name comes back the same way every other graph change does — every reply carries
   * the snapshot — so there is nothing to apply here by hand.
   */
  async renameNode(nodeId, name) {
    const n = this.node(nodeId);
    if (n && n.local) {
      const clean = cleanName(name);
      if (clean) n.name = clean; else delete n.name;
      return n;
    }
    await this.call('renameNode', { nodeId, name });
    return this.node(nodeId);
  }

  // ── bulk reads ───────────────────────────────────────────────────────────
  async readSpan(nodeId, t0, t1, onProgress) {
    return await this.call('readSpan', { nodeId, t0, t1 }, onProgress);
  }

  async sliceBytes(nodeId, onProgress) {
    const n = this.node(nodeId);
    if (!n) return null;
    const r = await this.call('sliceBytes',
      { nodeId, at: this.effectiveTime(nodeId) }, onProgress);
    if (!r) return null;
    // Re-resolve: the reply carried a snapshot, so the node this started on is not the
    // node in the graph any more. Stashing on the old object loses it silently.
    const live = this.node(nodeId);
    if (!live) return null;
    live._sliced = r.sliced;
    return live._sliced;
  }

  /**
   * Whatever produces records for this node.
   *
   * A plugin runs in this tab and always has (ADR-0029). A built-in like the framer
   * runs on the server, where the bytes already are — the split is not "local versus
   * remote", it is "code somebody dropped versus code that shipped".
   */
  /**
   * The decoders run on the box; only the report comes back.
   *
   * Rows arrive on the per-call progress channel as each decoder finishes, which is
   * what `onResult` is for — the final reply carries the same rows again, sorted, so a
   * caller that does not want the running commentary can ignore it and still be right.
   */
  async identify(nodeId, { at = null, onResult = null } = {}) {
    return await this.call('identify',
      { nodeId, at: at != null ? at : this.effectiveTime(nodeId) },
      onResult ? (row) => { if (row && row.id) onResult(row); } : null);
  }

  /** The grid is built where the samples are; only the picture crosses the wire. */
  async sliceGrid(nodeId, at = null) {
    const r = await this.call('sliceGrid', { nodeId, at: at != null ? at : this.effectiveTime(nodeId) });
    const n = this.node(nodeId);
    if (n && r) n._grid = r.grid;
    return r ? r.grid : null;
  }

  /** A question for the assistant, answered on the box; `onStep` hears each tool it runs. */
  async ask(question, { nodeId = null, at = null, onStep = null } = {}) {
    return await this.call('ask', { question, nodeId, at }, onStep);
  }

  async askReset() { return await this.call('askReset', {}); }

  async runRecords(nodeId, at) {
    const n = this.node(nodeId);
    if (!n) return null;
    if (n.plugin) return this.runPlugin(nodeId);
    const r = await this.call('runRecords', { nodeId, at: at != null ? at : this.effectiveTime(nodeId) });
    const live = this.node(nodeId);
    if (r && live) live._records = r;
    return r;
  }

  /**
   * Push one chunk of a sink's parent out to the network. Server-side by necessity —
   * a browser cannot open a UDP socket — and client-driven by choice, because the
   * clock is the client's (ADR-0029).
   */
  async streamPush(nodeId, t0, seconds) {
    return await this.call('streamPush', { nodeId, t0, seconds });
  }

  async streamStop(nodeId) {
    return await this.call('streamStop', { nodeId });
  }

  /** One block of it. The node keeps nothing: the caller is accumulating. */
  async runRecordsSpan(nodeId, t0, t1) {
    const n = this.node(nodeId);
    if (!n || !(t1 > t0)) return null;
    if (n.plugin) return this.runPlugin(nodeId);
    return await this.call('runRecordsSpan', { nodeId, t0, t1 });
  }

  /** The chain down to a node as GNU Radio Companion, written by the server (server/grc.js). */
  async exportGrc(nodeId, title, as = 'recipe', keep = false) {
    const out = await this.call('exportGrc', { nodeId, title, as, keep });
    // A recipe kept on the box is in the menu from now on.
    if (out && out.recipes) this.recipes = out.recipes;
    return out;
  }

  /** A decoder fed continuously up to `t` on the server; null if it is not one that can be. */
  async decodeTo(nodeId, t) {
    return await this.call('decodeTo', { nodeId, t });
  }

  /** The decoder runs here; only its input crosses the wire, and that is kilobytes. */
  async runPlugin(nodeId) {
    const n = this.node(nodeId);
    if (!n || !n.plugin) return null;
    const p = this.node(n.parent);
    // Samples or bytes by the parent's kind, as the in-tab engine does. This read bytes
    // whatever the manifest said, so on a box a decoder on `real` built and found nothing.
    const src = await this.pluginFeed(p.id);
    if (!src) return { records: [], error: `nothing upstream has produced ${p.out.kind} yet` };
    const args = {};
    for (const [k, v] of Object.entries(n.params)) args[k] = v.value;
    const out = plugins.run(n.plugin, src.data, args, { ...src.info, grid: this.gridFor(nodeId) });
    n._records = out;
    return out;
  }

  async readAudio(nodeId, t0, count) {
    return await this.call('readAudio', { nodeId, t0, count });
  }

  // ── frames ───────────────────────────────────────────────────────────────
  /**
   * The most recent frame for this node, and a request for the next one.
   *
   * Returns `{ kind: 'pending' }` before the first has arrived. Every caller already
   * checks `kind` before using a frame, because the engine has always been able to
   * answer `stub` or `none`.
   */
  frame(nodeId, opts = {}) {
    const n = this.node(nodeId);
    if (!n) return { kind: 'none' };
    if (n.stub) return { kind: 'stub' };
    // A plugin node's records never left this tab, so neither does its frame.
    if (n.local) return { kind: 'events', run: n._records || null };
    if (n.out.kind === 'bytes') return { kind: 'bytes', sliced: n._sliced || null };

    const key = frameKey(nodeId, opts);
    if (opts.at != null) {
      const row = `${key}@${opts.at.toFixed(6)}`;
      const hit = this._pre.get(row);
      if (hit) return hit;
      // Asked for every paint until it lands, and asking again each time is how a slow server
      // got the same row dozens of times over.
      if (!this._rows.has(row)) { this._rows.add(row); this._want(nodeId, opts, opts.at, key); }
      return { kind: 'pending' };
    }
    if ((this._livePending.get(key) || 0) < LIVE_INFLIGHT) this._wantLive(nodeId, opts, key);
    return this._live.get(key) || { kind: 'pending' };
  }

  /**
   * The newest `n` live frames for this view that arrived since it last asked, oldest first.
   *
   * The waterfall draws each spectrum once. Repeating the newest until the next one came
   * is what turned a slow link into tall blocks of the same row. Any older than those are
   * dropped: kept, they would hold the waterfall behind for good.
   */
  takeFresh(nodeId, opts, n) {
    const q = this._fresh.get(frameKey(nodeId, opts));
    if (!q) return [];
    const out = q.slice(Math.max(0, q.length - n));
    q.length = 0;
    return out;
  }

  /**
   * "I am about to ask for frames at all of these moments."
   *
   * The waterfall settles its whole prefill plan before it draws the first row, so it
   * can say so, and 260 round trips become four. `MockEngine` does not implement this
   * and does not need to — it answers in microseconds.
   */
  prefetch(nodeId, opts, times) {
    const key = frameKey(nodeId, opts);
    const want = times.filter((t) => !this._pre.has(`${key}@${t.toFixed(6)}`));
    // A new prefill for the same view makes any older one moot — a retune restarts the
    // waterfall — so it carries a number and the server stops computing the older ones.
    const prefill = ++this._prefill, gen = this._gen;
    for (let i = 0; i < want.length; i += PREFETCH_BATCH) {
      const batch = want.slice(i, i + PREFETCH_BATCH);
      for (const at of batch) this._rows.add(`${key}@${at.toFixed(6)}`);
      this.call('frames', { reqs: batch.map((at) => ({ nodeId, opts: { ...opts, at } })), prefill, prefillKey: key })
        .then((r) => {
          if (gen !== this._gen) return;
          // A stopped prefill answers only the rows it got to.
          r.frames.forEach((f, k) => this._pre.set(`${key}@${batch[k].toFixed(6)}`, f));
          this._trim();
        })
        .catch(() => {})
        .finally(() => { if (gen === this._gen) for (const at of batch) this._rows.delete(`${key}@${at.toFixed(6)}`); });
    }
  }

  _wantLive(nodeId, opts, key) {
    this._livePending.set(key, (this._livePending.get(key) || 0) + 1);
    const seq = this._liveSeq.get(key) || [0, 0];
    this._liveSeq.set(key, seq);
    this._queue.push({ nodeId, opts: { ...opts, at: this.effectiveTime(nodeId) }, key, live: true, seq: ++seq[0] });
    this._schedule();
  }

  _liveDone(key) {
    const n = (this._livePending.get(key) || 1) - 1;
    if (n > 0) this._livePending.set(key, n); else this._livePending.delete(key);
  }

  _want(nodeId, opts, at, key) {
    this._inflight.add(key);
    this._queue.push({ nodeId, opts: { ...opts, at }, key, live: opts.at == null });
    this._schedule();
  }

  /**
   * Everything the app asked for while painting one frame goes in one message.
   *
   * `frame` is called several times per animation frame — the spectrum, the trace,
   * sometimes a second view — and a microtask fires once the whole paint has run, so
   * the batch is complete by the time it flushes without anyone having to say so.
   */
  _schedule() {
    if (this._batching) return;
    this._batching = true;
    queueMicrotask(() => { this._batching = false; this._flush(); });
  }

  _flush() {
    if (!this._queue.length || !this.ready) return;
    const batch = this._queue;
    this._queue = [];
    // Each live view on its own call, and the rest together. One batch for everything meant a
    // quick spectrum waited for the slowest view in it: after a retune, the stereo scope's
    // second of fresh history held the tuner's spectrum back by most of a second. A view
    // still has one request in flight at a time (`_inflight`), so this does not flood.
    const groups = batch.filter((b) => b.live).map((b) => [b]);
    const rows = batch.filter((b) => !b.live);
    if (rows.length) groups.push(rows);
    for (const group of groups) this._send(group);
  }

  _send(group) {
    // `live` says this is what a view is showing now, not a row being filled in behind it,
    // which the server cannot tell from the request: every request carries its moment.
    const gen = this._gen;
    this.call('frames', { reqs: group.map((b) => ({ nodeId: b.nodeId, opts: b.opts, live: b.live })) })
      .then((r) => {
        if (gen !== this._gen) return;
        r.frames.forEach((f, i) => {
          const b = group[i];
          if (b.live) {
            this._liveDone(b.key);
            const seq = this._liveSeq.get(b.key);
            if (!seq || b.seq <= seq[1]) return;
            seq[1] = b.seq;
            this._live.set(b.key, f);
            this._liveAt = performance.now();
            const q = this._fresh.get(b.key) || [];
            q.push(f);
            if (q.length > FRESH_MAX) q.splice(0, q.length - FRESH_MAX);
            this._fresh.set(b.key, q);
          } else {
            this._pre.set(`${b.key}@${b.opts.at.toFixed(6)}`, f);
            this._inflight.delete(b.key);
          }
        });
        this._trim();
      })
      .catch(() => {
        if (gen === this._gen) for (const b of group) { if (b.live) this._liveDone(b.key); else this._inflight.delete(b.key); }
      })
      .finally(() => {
        if (gen === this._gen) for (const b of group) if (!b.live) this._rows.delete(`${b.key}@${b.opts.at.toFixed(6)}`);
      });
  }

  _trim() {
    if (this._pre.size <= PREFETCH_MAX) return;
    const drop = this._pre.size - PREFETCH_MAX;
    let i = 0;
    for (const k of this._pre.keys()) { if (i++ >= drop) break; this._pre.delete(k); }
  }

  /** Anything cached describes a graph that just changed. */
  _forget() {
    this._live.clear();
    this._pre.clear();
    this._inflight.clear();
    this._livePending.clear();
    this._liveSeq.clear();
    this._fresh.clear();
    this._rows.clear();
    this._queue.length = 0;
    this._gen++;
  }
}

/** Options that change what is computed. `at` is not one — it keys the cache instead. */
function frameKey(nodeId, o) {
  // `domain` and `channel` are in here because a real stream answers several different
  // frames to the same node and the same bin count — two axes and, since ADR-0037, up to
  // three channels. Leaving `domain` out served the waveform to the spectrum view, from
  // the cache, forever; leaving `channel` out would serve the left to the right.
  return `${nodeId}|${o.bins || ''}|${o.window || ''}|${o.spanS || ''}|${o.trigger || ''}|${o.avg || ''}|${o.domain || ''}|${o.channel || ''}|${o.holdS || ''}|${o.quantity || ''}`;
}

function defaultUrl() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}/ws`;
}
