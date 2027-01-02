// Radios, in our own terms.
//
// The roadmap is explicit that the source interface must be defined here rather than
// being SoapySDR's interface with our names on it, because a layer you did not choose
// erodes into the layer you cannot leave. So a driver is described by four things: what
// program to run, how to tell it a frequency and a rate, what samples come out, and
// what it is called. Nothing in the rest of the tool knows more than that.
//
// Every one of these programs does the same thing — write raw interleaved IQ to stdout
// — which is not a coincidence. It is the lowest common denominator of every SDR
// toolchain, it needs no bindings, no native module and no `npm install`, and it means
// adding a radio is a row in a table rather than a port. It costs a process and a pipe,
// which at these rates is nothing: 2.4 MS/s of cu8 is 4.8 MB/s down a pipe on the same
// machine.
//
// When one of these turns out not to be enough — Pluto over the network rather than a
// process, or a rate this cannot sustain — the answer is another `kind` here, not a
// different architecture.

import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { Ring } from './ring.js';
import { PlutoSource } from './pluto.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/**
 * `args` builds the command line from a tuning. `format` is what lands on stdout.
 * `probe` is a command that lists what is plugged in, if there is one.
 */
export const DRIVERS = {
  rtl: {
    name: 'RTL-SDR',
    command: 'rtl_sdr',
    format: 'cu8',
    defaults: { sampleRate: 2_048_000, centerHz: 433_920_000, gain: null },
    minRate: 225_001, maxRate: 3_200_000,
    args: ({ centerHz, sampleRate, gain, device }) => [
      '-f', String(Math.round(centerHz)),
      '-s', String(Math.round(sampleRate)),
      ...(device ? ['-d', String(device)] : []),
      // rtl_sdr's -g is tenths of a dB, and omitting it entirely means AGC, which is
      // the right default for someone who has not said otherwise
      ...(gain != null ? ['-g', String(gain)] : []),
      '-',
    ],
    probe: { command: 'rtl_test', args: ['-t'] },
  },

  // The Pluto is a network device: its USB-ethernet gadget answers on 192.168.2.1 and
  // iiod listens on 30431. So this needs no program installed at all — not libiio, not
  // anything — which is what lets it work on a Windows box with nothing on it, in the
  // plain container, and on a phone under Termux.
  //
  // It also retunes without restarting, because a frequency is an attribute write
  // rather than a new command line. Every other driver here loses a second of air to
  // change frequency; this one does not. The recording starts over on all of them.
  pluto: {
    name: 'ADALM-PLUTO',
    native: 'pluto',
    format: 'cs12',          // corrected from what the board declares, on connect
    // The board's own address out of the box. Overridable because it is not always
    // reachable there: behind a WSL port forward, or on a network where it has been
    // given a real address, the Pluto is somewhere else entirely.
    defaults: { sampleRate: 2_400_000, centerHz: 433_920_000, gain: null,
                host: process.env.SDRFLEX_PLUTO_HOST || '192.168.2.1' },
    // The board goes lower only with a FIR filter on, and `reclaim` turns it off; below
    // this the AD9363 refuses the write with "invalid argument".
    minRate: 2_083_334, maxRate: 61_440_000,
    blurb: 'over its own network interface — nothing to install',
  },

  // The same board through libiio's tools, for the cases the socket cannot reach: a
  // Pluto in pure USB mode rather than its ethernet gadget, or one behind a URI the
  // native client does not speak.
  'pluto-libiio': {
    name: 'ADALM-PLUTO (via libiio)',
    command: 'iio_readdev',
    format: 'cs16',
    defaults: { sampleRate: 2_000_000, centerHz: 433_920_000, gain: null,
                uri: 'ip:192.168.2.1' },
    minRate: 520_833, maxRate: 61_440_000,
    args: ({ uri }) => [
      '-u', uri || 'ip:192.168.2.1',
      '-b', '32768',
      'cf-ad9361-lpc', 'voltage0', 'voltage1',
    ],
    tune: ({ uri, centerHz, sampleRate, gain }) => [
      { command: 'iio_attr', args: ['-u', uri || 'ip:192.168.2.1', '-c', 'ad9361-phy', 'altvoltage0', 'frequency', String(Math.round(centerHz))] },
      { command: 'iio_attr', args: ['-u', uri || 'ip:192.168.2.1', '-c', 'ad9361-phy', 'voltage0', 'sampling_frequency', String(Math.round(sampleRate))] },
      { command: 'iio_attr', args: ['-u', uri || 'ip:192.168.2.1', '-c', 'ad9361-phy', 'voltage0',
                                    'gain_control_mode', gain != null ? 'manual' : 'slow_attack'] },
      ...(gain != null ? [{ command: 'iio_attr', args: ['-u', uri || 'ip:192.168.2.1', '-c', 'ad9361-phy', 'voltage0', 'hardwaregain', String(gain)] }] : []),
    ],
    probe: { command: 'iio_info', args: ['-u', 'ip:192.168.2.1'] },
  },

  uhd: {
    name: 'USRP (UHD)',
    command: 'uhd_rx_cfile',
    format: 'cf32',
    defaults: { sampleRate: 2_000_000, centerHz: 433_920_000, gain: 30 },
    minRate: 200_000, maxRate: 60_000_000,
    args: ({ centerHz, sampleRate, gain, device }) => [
      '--freq', String(Math.round(centerHz)),
      '--rate', String(Math.round(sampleRate)),
      ...(gain != null ? ['--gain', String(gain)] : []),
      ...(device ? ['--args', device] : []),
      // uhd_rx_cfile takes a filename, not a stream, so it is pointed at the process's
      // own stdout. There is no /dev/stdout on Windows — this driver is Unix-only
      // until someone with a USRP says what works there.
      '/dev/stdout',
    ],
    unixOnly: true,
    probe: { command: 'uhd_find_devices', args: [] },
  },

  // Anything SoapySDR knows about, for the radios that do not have a row of their own.
  soapy: {
    name: 'SoapySDR',
    command: 'rx_sdr',
    format: 'cs16',
    defaults: { sampleRate: 2_048_000, centerHz: 433_920_000, gain: null },
    minRate: 100_000, maxRate: 60_000_000,
    args: ({ centerHz, sampleRate, gain, device }) => [
      '-f', String(Math.round(centerHz)),
      '-s', String(Math.round(sampleRate)),
      '-F', 'CS16',
      ...(device ? ['-d', device] : []),
      ...(gain != null ? ['-g', String(gain)] : []),
      '-',
    ],
    probe: { command: 'SoapySDRUtil', args: ['--find'] },
  },

  // Not a radio. A signal generator that emits the same synthetic scene the in-tab
  // engine has always drawn, at a real rate in real time, so the whole live path —
  // ring, wraparound, scrubbing back into history, a chain built on a moving source —
  // can be exercised and demonstrated on a machine with nothing plugged into it.
  synthetic: {
    name: 'Synthetic signal',
    command: process.execPath,
    format: 'cf32',
    defaults: { sampleRate: 480_000, centerHz: 433_920_000, gain: null },
    minRate: 8_000, maxRate: 4_000_000,
    args: ({ sampleRate }) => [path.join(HERE, 'synthsource.js'), String(Math.round(sampleRate))],
    alwaysAvailable: true,
  },
};

/**
 * Is the program this driver needs actually on the box?
 *
 * Windows spells its executables `iio_readdev.exe` and has no execute bit, so a
 * straight `accessSync(X_OK)` on the bare name finds nothing and every driver reports
 * itself missing on a machine where they are all installed. Running the server on
 * Windows directly is the shortest path to a Pluto plugged into a Windows box — no
 * WSL, no container, no namespace to cross — so it is worth this much care.
 */
export function available(kind) {
  const d = DRIVERS[kind];
  if (!d) return false;
  // A driver that talks a protocol rather than running a program is always available.
  // Whether the radio answers is a different question, and one only trying can settle.
  if (d.native || d.alwaysAvailable) return true;
  if (path.isAbsolute(d.command)) return executable(d.command);
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  return dirs.some((dir) => candidates(d.command).some((c) => executable(path.join(dir, c))));
}

/** The names one command can have here. On Windows, PATHEXT decides. */
function candidates(command) {
  if (process.platform !== 'win32') return [command];
  if (path.extname(command)) return [command];
  const exts = (process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean);
  return [command, ...exts.map((e) => command + e.toLowerCase()), ...exts.map((e) => command + e)];
}

function executable(p) {
  try {
    // No execute bit on Windows: a file that is there and named right is runnable.
    fs.accessSync(p, process.platform === 'win32' ? fs.constants.F_OK : fs.constants.X_OK);
    return fs.statSync(p).isFile();
  } catch { return false; }
}

/** Every driver, with whether it could actually run here. */
export function list() {
  return Object.entries(DRIVERS).map(([kind, d]) => ({
    kind,
    name: d.name,
    command: d.command,
    format: d.format,
    available: available(kind) && !(d.unixOnly && process.platform === 'win32'),
    native: !!d.native,
    blurb: d.blurb || null,
    defaults: d.defaults,
    minRate: d.minRate,
    maxRate: d.maxRate,
  }));
}

/**
 * Buffers to drop after a retune in place: libiio queues four by default and one more may
 * be on its way, all filled at the old frequency. At 2 MS/s that is 82 ms.
 */
const STALE_BUFFERS = 5;

/**
 * A running radio: a process, a ring it fills, and the tuning it was started with.
 *
 * Retuning restarts the process. Every one of these programs takes its frequency on
 * the command line and none of them can be retuned in flight, which is a real cost —
 * about a second of dead air on an RTL — and the honest way to present it is a source
 * that says it is restarting rather than a UI that pretends the knob is continuous.
 */
export class Radio extends EventEmitter {
  constructor({ kind, ringSeconds = 60, ringDir = os.tmpdir(), log = () => {} }) {
    super();
    this.driver = DRIVERS[kind];
    if (!this.driver) throw new Error(`no driver ${kind}`);
    this.kind = kind;
    this.ringSeconds = ringSeconds;
    this.ringDir = ringDir;
    this.log = log;
    this.proc = null;
    this.ring = null;
    this.tuning = null;
    this.status = 'stopped';
    this.lastError = null;
  }

  get label() { return `${this.driver.name} @ ${(this.tuning.centerHz / 1e6).toFixed(4)} MHz`; }
  get format() { return this.formatOverride || this.driver.format; }
  get sampleRate() { return this.tuning.sampleRate; }
  get centerHz() { return this.tuning.centerHz; }
  get durationS() { return this.ring ? this.ring.durationS : 0; }
  get samples() { return this.ring ? this.ring.head : 0; }

  get live() { return true; }
  windowS() { return this.ring ? this.ring.windowS() : [0, 0]; }

  /**
   * What the radio still has, nearest to what was asked for.
   *
   * The ring throws when a moment has been overwritten, which is right for it — the
   * samples are gone and pretending otherwise draws a confident picture of a signal
   * that was never like that. But a display can lose that race honestly: between the
   * client deciding which moment to draw and this read happening, a few milliseconds
   * of history can expire. Clamping to the oldest surviving sample shows a moment
   * slightly newer than the one asked for, which is the truthful answer to "show me as
   * far back as you can", and the clock is clamped to the same window anyway.
   */
  read(start, count) {
    if (!this.ring) return new Float32Array(count * 2);
    const [first] = this.ring.window();
    return this.ring.read(Math.max(start, first), count);
  }

  async start(tuning = {}) {
    const d = this.driver;
    const t = { ...d.defaults, ...tuning };
    if (t.sampleRate < d.minRate || t.sampleRate > d.maxRate) {
      throw new Error(`${d.name} does not do ${(t.sampleRate / 1e6).toFixed(3)} MS/s ` +
                      `(it does ${(d.minRate / 1e6).toFixed(3)}–${(d.maxRate / 1e6).toFixed(1)})`);
    }
    this.stop();
    this.tuning = t;
    if (d.native) return this._startNative(t);

    // Devices that are configured before they are read from, rather than by flags.
    for (const step of (d.tune ? d.tune(t) : [])) {
      await run(step.command, step.args, 5000).catch((e) => {
        throw new Error(`could not set up the ${d.name}: ${e.message}`);
      });
    }

    this.ring = new Ring({
      path: path.join(this.ringDir, `sdrflex-ring-${process.pid}-${Date.now()}.iq`),
      format: d.format, sampleRate: t.sampleRate, centerHz: t.centerHz,
      seconds: this.ringSeconds, label: this.label,
    });

    const args = d.args(t);
    this.log(`${d.command} ${args.join(' ')}`);
    const proc = spawn(d.command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    this.proc = proc;
    this.status = 'starting';

    proc.stdout.on('data', (b) => {
      // Bytes already in the pipe keep arriving after the ring has been closed, so the
      // teardown order is not something this handler can assume.
      if (!this.ring || this.proc !== proc) return;
      if (this.status !== 'running') { this.status = 'running'; this.emit('status', this.status); }
      this.ring.write(b);
    });
    // These programs say useful things on stderr — overruns, gain settings, what device
    // they found — and the first line of it is usually the reason a radio did not start.
    proc.stderr.on('data', (b) => {
      const s = b.toString().trim();
      if (s) { this.lastError = s.split('\n').pop(); this.log(`${d.command}: ${s}`); }
    });
    // Both handlers belong to this process only. A restart stops the old one and starts
    // the new one at once, and the old one's exit arrives afterward: read as the new one's,
    // it failed every retune of a radio driven by a command line with "exited (SIGTERM)".
    proc.on('error', (e) => {
      if (this.proc !== proc) return;
      this.status = 'failed';
      this.lastError = e.code === 'ENOENT'
        ? `${d.command} is not installed on this machine`
        : e.message;
      this.emit('status', this.status);
    });
    proc.on('exit', (code, signal) => {
      if (this.proc !== proc || this.status === 'stopped') return;          // we asked it to
      this.status = 'failed';
      this.lastError = this.lastError || `${d.command} exited (${signal || code})`;
      this.emit('status', this.status);
    });

    // Give it long enough to either produce a sample or fail to start. Reporting "it
    // is running" before anything has come out is how you end up staring at an empty
    // waterfall wondering whether the antenna is connected.
    await new Promise((resolve) => {
      const done = () => { clearInterval(iv); clearTimeout(to); resolve(); };
      const iv = setInterval(() => { if (this.status !== 'starting') done(); }, 20);
      const to = setTimeout(done, 3000);
    });
    if (this.status === 'failed') {
      const why = this.lastError;
      this.stop();
      throw new Error(why);
    }
    if (this.status === 'starting') {
      // it did not crash but has produced nothing; let it keep trying and say so
      this.log(`${d.name} has not produced samples yet`);
    }
    return this;
  }

  /**
   * A driver that speaks a protocol instead of running a program.
   *
   * The ring, the status and the error reporting are the same; only where the bytes
   * come from differs. That is the whole reason the driver table has a shape rather
   * than being four copies of `spawn`.
   */
  async _startNative(t) {
    const d = this.driver;
    const src = new PlutoSource({ host: t.host, port: t.port, log: this.log });
    this.native = src;
    this.status = 'starting';

    let started;
    try {
      started = await src.start(t, (buf) => {
        if (!this.ring || this.native !== src) return;
        if (this.status !== 'running') { this.status = 'running'; this.emit('status', this.status); }
        if (this._stale > 0) { this._stale--; return; }
        this.ring.write(buf);
      });
    } catch (err) {
      this.native = null;
      this.status = 'failed';
      this.lastError = err.message;
      throw err;
    }

    // The board tells us its format; the ring has to be made with that rather than with
    // what the table guessed, or a twelve-bit sample is read as a sixteen-bit one.
    this.formatOverride = started.format;
    this.ring = this._newRing(started.format, t);
    this.log(`${d.name} streaming at ${(t.sampleRate / 1e6).toFixed(3)} MS/s, ${started.format}`);
    return this;
  }

  /** A fresh recording for a native driver. The count keeps two in one millisecond apart. */
  _newRing(format, t) {
    this._rings = (this._rings || 0) + 1;
    return new Ring({
      path: path.join(this.ringDir, `sdrflex-ring-${process.pid}-${Date.now()}-${this._rings}.iq`),
      format, sampleRate: t.sampleRate, centerHz: t.centerHz,
      seconds: this.ringSeconds, label: this.label,
    });
  }

  /** Retune in place, when the driver can. Only the native ones can. */
  async retuneInPlace(changes) {
    if (!this.native) return false;
    const t = { ...this.tuning, ...changes };
    await this.native.tune(t);
    this.tuning = t;
    // The stream keeps running and the recording starts over (ADR-0030). One recording has
    // one center frequency, so samples taken at the old one would be drawn under the new
    // label, and the client opens a retuned radio at the start of what it holds.
    // Gain is not one of those: the same air, louder or quieter, and the history stays.
    const old = this.ring;
    const moved = ['centerHz', 'sampleRate'].some((k) => k in changes);
    if (old && moved) {
      this.ring = this._newRing(old.format, t);
      old.close();
      this._stale = STALE_BUFFERS;
    }
    return true;
  }

  stop() {
    if (this.native) { try { this.native.stop(); } catch { /* gone */ } this.native = null; }
    const proc = this.proc;
    this.status = 'stopped';
    this.proc = null;
    if (proc) {
      proc.stdout.removeAllListeners('data');
      proc.stderr.removeAllListeners('data');
      try { proc.kill('SIGTERM'); } catch { /* already gone */ }
    }
    if (this.ring) { this.ring.close(); this.ring = null; }
  }

  /**
   * Retune. In place where the driver allows it, by restarting where it does not.
   *
   * Either way the recording starts over. The difference is the gap: a Pluto changes
   * frequency with its stream still running, and a dongle driven by a command line loses
   * a second of air, because that is what killing and respawning costs.
   */
  async retune(changes) {
    if (await this.retuneInPlace(changes)) return this;
    return this.start({ ...this.tuning, ...changes });
  }
}

function run(command, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    const p = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '';
    p.stderr.on('data', (b) => { err += b.toString(); });
    p.on('error', (e) => reject(new Error(e.code === 'ENOENT' ? `${command} is not installed` : e.message)));
    p.on('exit', (code) => code === 0 ? resolve() : reject(new Error(err.trim().split('\n').pop() || `${command} exited ${code}`)));
    setTimeout(() => { p.kill(); reject(new Error(`${command} timed out`)); }, timeoutMs);
  });
}
