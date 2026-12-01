// The audio sink's runtime.
//
// The sink itself is a node in the graph (ADR-0027) — this is just the machinery
// that keeps a browser's audio clock fed. One entry per `core.audio` node, each with
// its own gain, which is what makes several audible channels a mixer rather than a
// special case.
//
// Scheduling: the engine is time-indexed, so audio is pulled forward in contiguous
// chunks and queued back-to-back against the AudioContext clock. Pulling one buffer
// per animation frame and playing it immediately is the usual approach and it clicks
// on every frame the browser is late for; keeping a lead of a few hundred
// milliseconds costs that much latency and nothing else.

const CHUNK_S = 0.12;          // one pull
const LEAD_S = 0.32;           // how far ahead of the playhead to stay queued, in a recording
const LIVE_AHEAD_S = 0.25;     // and in a radio, whose newest sample is LIVE_LAG_S ahead of it
const MAX_DELAY_S = 1.2;       // the most a slow link may hold the sound behind the playhead
const MAX_INFLIGHT = 12;       // pulls asked for and not yet answered, per voice
const MAX_DRIFT_S = 0.6;       // beyond this from where it should be, the queue is stale

/** RMS as a 0..1 meter reading over a 60 dB range — a linear bar spends nine tenths
 *  of its travel on the loudest tenth of the signals, which is no meter at all. */
export function meterLevel(rms) {
  if (!(rms > 0)) return 0;
  const db = 20 * Math.log10(rms);
  return Math.max(0, Math.min(1, (db + 60) / 60));
}

export class AudioMixer {
  constructor() {
    this.ctx = null;
    this.voices = new Map();     // nodeId → { gain, next, srcT, reqT, delay, pending, level, muted }
  }

  get count() { return this.voices.size; }
  has(id) { return this.voices.has(id); }
  voice(id) { return this.voices.get(id) || null; }
  level(id) { const v = this.voices.get(id); return v ? v.level : 0; }
  isMuted(id) { const v = this.voices.get(id); return !!(v && v.muted); }

  /**
   * Browsers only open an AudioContext from a gesture. Pressing the speaker on the
   * transport is one, which is the nicest possible answer: the thing that starts the
   * audio is the same thing that says audio should exist. (Adding a Listen block by
   * hand still works and is still a gesture — the button is the short way round.)
   */
  async add(id, atTime, volume = 0.5) {
    if (this.voices.has(id)) return true;
    if (!this.ctx) {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return false;
      this.ctx = new C();
    }
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    gain.connect(this.ctx.destination);
    this.voices.set(id, { gain, next: 0, srcT: atTime, reqT: atTime, delay: 0, pending: [], gen: 0,
                         draining: false, level: 0, muted: false });
    return true;
  }

  remove(id) {
    const v = this.voices.get(id);
    if (!v) return;
    try { v.gain.disconnect(); } catch (e) { /* already gone */ }
    this.voices.delete(id);
  }

  removeAll() { for (const id of [...this.voices.keys()]) this.remove(id); }

  setVolume(id, value) {
    const v = this.voices.get(id);
    if (v) v.gain.gain.value = value;
  }

  /**
   * Keep every voice's queue full. Called once a frame; does nothing most of the time.
   *
   * `timeOf(id)` gives the engine playhead for that node. If a queue has drifted away
   * from it — a scrub, a pause, a pinned clip looping — it is abandoned rather than
   * played out, because audio three seconds behind the waterfall is worse than a gap.
   */
  pump(engine, timeOf) {
    if (!this.ctx) return;
    for (const [id, v] of this.voices) this._pumpOne(engine, id, v, timeOf(id));
  }

  /**
   * Over a slow link one pull at a time cannot keep up: a pull answered in 150 ms that holds
   * 120 ms of audio falls behind by 30 ms on every one. So pulls are asked for several at once
   * and played in the order they were asked for. A radio has nothing to ask for past its newest
   * sample, a fraction of a second ahead of the playhead, so the room comes from the other side:
   * each time the queue runs dry anyway, the sound is held a little further behind the playhead,
   * up to MAX_DELAY_S. Latency where the link needs it, none where it does not.
   */
  _pumpOne(engine, id, v, atTime) {
    if (atTime == null) return;
    const now = this.ctx.currentTime;
    const speed = Math.max(0.05, engine.speed || 1);
    // Where the sound playing now is, against where it should be.
    const playing = v.srcT - Math.max(0, v.next - now) * speed;
    // Not pumped for a while is a pause, or a hidden tab: start again, and do not count it as
    // the link being slow.
    const resumed = v.pumped != null && now - v.pumped > 0.5;
    v.pumped = now;
    if (resumed) {
      this._restart(v, now, atTime);
    } else if (v.next > 0 && v.next < now) {
      // Run dry: the sound is now this far behind the playhead, and a little more. Keep it there
      // rather than jump, so what was already asked for is still used.
      v.delay = Math.min(MAX_DELAY_S, Math.max(v.delay * 1.5, v.delay + 0.1, atTime - v.srcT + 0.15));
      v.next = 0;
    } else if (v.next > 0 && Math.abs(playing - (atTime - v.delay)) > MAX_DRIFT_S) {
      this._restart(v, now, atTime);
    }
    const n = engine.node(id);
    const src = n && engine.node(n.parent);
    if (!src || src.out.kind !== 'real') { this.remove(id); return; }
    const fs = src.out.sampleRate;
    const count = Math.max(256, Math.round(fs * CHUNK_S));
    const edge = atTime + (engine.isLive && engine.isLive() ? LIVE_AHEAD_S : LEAD_S);
    while (v.pending.length < MAX_INFLIGHT && v.reqT + count / fs <= edge) {
      v.pending.push(engine.readAudio(src.id, v.reqT, count).catch(() => null));
      v.reqT += count / fs;
    }
    this._drain(engine, id, v);
  }

  _restart(v, now, atTime) {
    v.gen++;
    v.pending = [];
    v.next = 0;
    v.srcT = v.reqT = Math.max(0, atTime - v.delay);
  }

  /** Plays what has come back, strictly in the order it was asked for. */
  async _drain(engine, id, v) {
    if (v.draining) return;
    v.draining = true;
    try {
      while (v.pending.length) {
        const gen = v.gen;
        const got = await v.pending[0];
        if (!this.voices.has(id)) break;
        if (gen !== v.gen) continue;
        v.pending.shift();
        if (got) this._play(engine, id, v, got);
      }
    } finally {
      v.draining = false;
    }
  }

  _play(engine, id, v, got) {
    const n = engine.node(id);
    if (!n) return;
    // A browser will resample an arbitrary rate for us, which is exactly the
    // conversion we would otherwise write — and it is allowed to do it in the
    // audio thread.
    const rate = Math.max(3000, Math.min(768000, got.sampleRate));
    // Two channels when the node upstream produces two (ADR-0037). This was
    // `createBuffer(1, …)` for as long as there was nothing that could produce a
    // pair — which is why two Listen blocks made a mixer and never a stereo image.
    let nch = Math.max(1, Math.min(2, got.channels || 1));
    // What a pair goes to the ears as. Stereo by default; the others put one signal in
    // both ears — a channel on its own, the sum, or the difference, which is where
    // anything carried only in the stereo subcarrier is, with the program cancelled out.
    const mix = (n.params.mix && n.params.mix.value) || 'stereo';
    if (nch === 2 && mix !== 'stereo') {
      const m = Math.floor(got.data.length / 2), one = new Float32Array(m);
      for (let i = 0; i < m; i++) {
        const l = got.data[2 * i], r = got.data[2 * i + 1];
        one[i] = mix === 'left' ? l : mix === 'right' ? r : mix === 'difference' ? (l - r) / 2 : (l + r) / 2;
      }
      got.data = one;
      nch = 1;
    }
    // De-emphasis, carried across chunks: a one-pole filter restarted every 120 ms
    // would click on every chunk.
    const tau = Number(n.params.deemphasisUs && n.params.deemphasisUs.value) * 1e-6;
    if (tau > 0) {
      const a = 1 - Math.exp(-1 / (got.sampleRate * tau));
      if (!v.de || v.de.length !== nch) v.de = new Float64Array(nch);
      const x = got.data = Float32Array.from(got.data);
      for (let i = 0; i < x.length; i += nch) {
        for (let c = 0; c < nch; c++) { v.de[c] += a * (x[i + c] - v.de[c]); x[i + c] = v.de[c]; }
      }
    }
    const frames = Math.floor(got.data.length / nch);
    const buf = this.ctx.createBuffer(nch, frames, rate);
    const chans = [];
    for (let c = 0; c < nch; c++) chans.push(buf.getChannelData(c));

    // The DC offset and the level are measured across the pair, not per channel. Both
    // feed things that have to stay common: a pedestal removed unevenly is a shift in
    // the stereo image, and one AGC per channel is an AGC that would quietly pull a
    // loud left and a quiet right toward the middle — which is the one thing a stereo
    // decoder exists not to do.
    let dc = 0;
    for (let i = 0; i < got.data.length; i++) dc += got.data[i];
    dc /= got.data.length || 1;
    let sum = 0;
    for (let i = 0; i < frames; i++) {
      for (let c = 0; c < nch; c++) {
        const x = got.data[i * nch + c] - dc;   // AM sits on a pedestal; a speaker cannot use it
        chans[c][i] = x;
        sum += x * x;
      }
    }
    v.level = Math.sqrt(sum / (got.data.length || 1));
    const squelch = (n.params.squelch && n.params.squelch.value) || 0;
    v.muted = squelch > 0 && v.level < squelch;

    // A detector's output scale varies by orders of magnitude between signals — FM
    // comes out normalized to its deviation, SSB comes out at whatever the antenna
    // gave it. One AGC at the sink, bringing everything to the same loudness and
    // soft-clipping what is left, beats a gain control on every detector and a
    // surprise at every channel change.
    const TARGET = 0.25, MAX_GAIN = 400;
    const g = v.muted ? 0 : Math.min(MAX_GAIN, TARGET / Math.max(v.level, 1e-6));
    for (const c of chans) for (let i = 0; i < c.length; i++) c[i] = Math.tanh(c[i] * g);

    const node = this.ctx.createBufferSource();
    node.buffer = buf;
    // Slowed the way a tape is slowed: the same samples, read out more slowly, so the
    // pitch comes down with the speed. That is the point rather than a side effect —
    // a voice at half speed is an octave down and *easier* to follow through noise,
    // and a pitch-preserving stretch would throw away the thing being listened for.
    //
    // `playbackRate` rather than a lower buffer rate, because a buffer's rate has a
    // floor a browser will refuse below (3 kHz here) and a quarter-speed 8 kHz channel
    // is under it. This has no floor and is done in the audio thread either way.
    const speed = Math.max(0.05, engine.speed || 1);
    node.playbackRate.value = speed;
    node.connect(v.gain);
    if (v.next < this.ctx.currentTime) v.next = this.ctx.currentTime + 0.05;
    node.start(v.next);
    // Real seconds this chunk will occupy, which is what the queue is measured in.
    // `srcT` is *capture* seconds and does not change: the clock is slowed by the same
    // factor, so the two still advance together and the drift check stays meaningful.
    v.next += buf.duration / speed;
    v.srcT += frames / got.sampleRate;
  }
}
