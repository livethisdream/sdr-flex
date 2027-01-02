// The server: static client, one socket per tab, captures from a directory.
//
// The client and the socket share an origin on purpose. A page served from anywhere
// else has to negotiate CORS, and — the trap that actually bites — a page served over
// HTTPS may not open a `ws://` socket at all, so a perfectly good setup fails with a
// console message about mixed content and no other symptom. Serving both from here
// means there is nothing to configure and nothing to get wrong.
//
// It binds to one address, and that address is not 0.0.0.0 unless someone types it.
// The intended home is a tailnet, where the network is the boundary and there is no
// login: that is a reasonable posture on an interface only your own devices can reach
// and a poor one on a LAN with guests, so the default refuses to guess.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { accept } from './wsserver.js';
import { Session } from './session.js';
import { Library, Browser, browseRoots } from './library.js';
import { Uploads, serveUploads, UPLOAD_MAX } from './uploads.js';
import { PluginDir } from './plugindir.js';
import * as adapters from './adapters.js';
import { version, versionLine } from './version.js';
import { AdapterDir } from './adapterdir.js';
import { SessionStore, MAX_BYTES } from './sessions.js';
import { sceneRecording } from './gr/scene.js';
import { findGnuRadio } from './gr/find.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));

export const CONFIG = {
  port: +(process.env.SDRFLEX_PORT || 8722),
  bind: process.env.SDRFLEX_BIND || 'auto',
  webDir: process.env.SDRFLEX_WEB || path.join(HERE, '..', 'web'),
  captureDir: process.env.SDRFLEX_CAPTURES || path.join(HERE, '..', 'captures'),
  // Folders to look through read-only, in place (library.js, Browser). Off unless set.
  browse: browseRoots(process.env.SDRFLEX_BROWSE),
  // Captures sent from a page, for a box that is not the machine the file is on (ADR-0047).
  uploadDir: process.env.SDRFLEX_UPLOADS || path.join(HERE, '..', 'uploads'),
  uploadMax: +(process.env.SDRFLEX_UPLOAD_MAX || UPLOAD_MAX),
  quiet: process.env.SDRFLEX_QUIET === '1',
  // Ring recordings are scratch: sized up front, deleted when the tab goes away. On a
  // box where /tmp is a small tmpfs, sixty seconds of 2.4 MS/s cu8 is 288 MB of RAM,
  // so this is worth being able to point at a disk.
  ringDir: process.env.SDRFLEX_RINGS || os.tmpdir(),
  // Decoders the box offers every tab: the directory in this repository, so what ships
  // with the tool is actually in the tool, and then yours. `SDRFLEX_PLUGINS` is a list
  // like PATH and adds to the shipped ones rather than replacing them, so a private
  // decoder does not cost you DTMF. A file of yours with a shipped id wins.
  pluginDir: path.join(HERE, '..', 'web', 'plugins'),
  myPluginDirs: (process.env.SDRFLEX_PLUGINS || '').split(path.delimiter).filter(Boolean),
  // Decoders you added (ADR-0026). Unset by default: an adapter is a command line, so
  // this directory only exists because you said where it is.
  adapterDir: process.env.SDRFLEX_ADAPTERS || null,
  // Saved sessions (ADR-0042). Only an override: where they go by default is a
  // subdirectory of whatever capture directory the server was given, which is the
  // directory somebody mounted. A sessions directory beside the source tree is a
  // sessions directory inside the image, and the first rebuild after a week's work
  // would delete exactly the thing this feature exists to keep.
  // Left `undefined` rather than null when it is not set, and that is load-bearing: a
  // property that is undefined takes the destructuring default below, and one that is
  // null does not. Null is how a caller says "keep none"; unset is how it says "wherever
  // the captures are".
  sessionDir: process.env.SDRFLEX_SESSIONS || undefined,
};

/** Where sessions go for a given capture directory. No captures, no sessions. */
export function sessionDirFor(captureDir) {
  return captureDir ? path.join(captureDir, '.sessions') : null;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

/**
 * The Tailscale address, if there is one.
 *
 * Binding to the tailnet interface rather than every interface means a misconfigured
 * home router cannot expose this by accident: the socket is not listening anywhere
 * else to begin with. Falling back to loopback if there is no tailnet is the same
 * reasoning — the safe default is the one that reaches fewest machines.
 */
/**
 * Which addresses to answer on.
 *
 * Always loopback, and the tailnet too if there is one. Binding to *only* the tailnet
 * address was the obvious reading of "do not expose this on the LAN" and it is wrong:
 * it locks out the machine the server is running on. Under WSL, where Tailscale runs
 * inside the distro and the browser is on Windows, that is not a corner case — it is
 * the normal arrangement, and the symptom is a server you cannot reach from your own
 * desktop.
 *
 * Loopback costs nothing. It reaches no other machine by definition, and Windows
 * forwards its own localhost into WSL, so adding it is what makes the browser on the
 * same computer work without opening anything up.
 */
export function pickAddresses(bind, interfaces = os.networkInterfaces()) {
  if (bind && bind !== 'auto') {
    return String(bind).split(',').map((h) => h.trim()).filter(Boolean)
      .map((host) => ({ host, why: 'SDRFLEX_BIND' }));
  }
  const out = [{ host: '127.0.0.1', why: 'this machine' }];
  for (const [name, addrs] of Object.entries(interfaces)) {
    for (const a of addrs || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      // 100.64.0.0/10 is the CGNAT range Tailscale hands out
      const [o1, o2] = a.address.split('.').map(Number);
      if (o1 === 100 && o2 >= 64 && o2 <= 127) out.push({ host: a.address, why: `tailnet (${name})` });
    }
  }
  return out;
}

/** Kept for the single-address question: what one address would this bind to? */
export function pickAddress(bind, interfaces = os.networkInterfaces()) {
  const all = pickAddresses(bind, interfaces);
  return all[all.length - 1];
}

/** Windows forwards its own localhost into the distro, which is worth saying once. */
function underWSL() {
  try { return /microsoft|wsl/i.test(fs.readFileSync('/proc/version', 'utf8')); } catch { return false; }
}

/** JSON out, with the length set, because a saved session is read back by a program. */
function sendJson(res, code, body) {
  const text = JSON.stringify(body);
  res.writeHead(code, { 'content-type': 'application/json',
                        'content-length': Buffer.byteLength(text),
                        'cache-control': 'no-store' });
  res.end(text);
}

/**
 * The body, or nothing, with a ceiling.
 *
 * Refused by its `content-length` where there is one and by counting where there is not,
 * because a chunked request has no length to check and is the one somebody would use.
 */
function readBody(req, limit = MAX_BYTES) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length'] || 0);
    if (declared > limit) { reject(new Error('that is too large to be a session')); return; }
    let n = 0;
    const parts = [];
    req.on('data', (c) => {
      n += c.length;
      if (n > limit) { reject(new Error('that is too large to be a session')); req.destroy(); return; }
      parts.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
    req.on('error', reject);
  });
}

/**
 * Saved sessions, over HTTP rather than over the socket.
 *
 * A session is a document and the socket's dispatch table is the engine's own calls —
 * see the note at the top of `session.js`, and `web/src/sessions.js` for why that line
 * is worth holding. It also means `curl` can back them up.
 */
async function serveSessions(req, res, store, rel) {
  if (!store) { sendJson(res, 404, { error: 'this box keeps no sessions' }); return true; }
  const id = rel === '/sessions' ? null : decodeURIComponent(rel.slice('/sessions/'.length));
  try {
    if (req.method === 'GET' && !id) { sendJson(res, 200, { sessions: store.list() }); return true; }
    if (req.method === 'GET') {
      const rec = store.read(id);
      if (!rec) { sendJson(res, 404, { error: 'no session by that name' }); return true; }
      sendJson(res, 200, rec);
      return true;
    }
    if (req.method === 'PUT' && id) {
      const rec = JSON.parse(await readBody(req));
      sendJson(res, 200, store.write(id, rec));
      return true;
    }
    if (req.method === 'DELETE' && id) {
      store.remove(id);
      res.writeHead(204).end();
      return true;
    }
  } catch (e) {
    sendJson(res, 400, { error: e.message });
    return true;
  }
  res.writeHead(405).end('no');
  return true;
}

function serveStatic(req, res, webDir, sessions = null, uploads = null) {
  const url = new URL(req.url, 'http://x');
  let rel = decodeURIComponent(url.pathname);

  if (rel.startsWith('/uploads/')) {
    serveUploads(req, res, uploads, rel, sendJson);
    return;
  }

  if (rel === '/sessions' || rel.startsWith('/sessions/')) {
    serveSessions(req, res, sessions, rel);
    return;
  }

  // `curl -s host:8722/version` — the check that needs no browser, no websocket and no
  // scrolling back through a log. It is the first thing to reach for after a rebuild.
  if (rel === '/version') {
    const body = JSON.stringify({ ...version(), line: versionLine() }, null, 1);
    res.writeHead(200, { 'content-type': 'application/json',
                         'content-length': Buffer.byteLength(body),
                         'cache-control': 'no-store' });
    res.end(body);
    return;
  }

  if (rel === '/') rel = '/index.html';
  const full = path.join(webDir, rel);
  // the client is a directory of static files, and nothing above it is served
  if (!full.startsWith(path.resolve(webDir))) { res.writeHead(403).end('no'); return; }

  fs.stat(full, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, {
      'content-type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream',
      'content-length': st.size,
      // the client changes whenever it is redeployed and is small; never cache it
      'cache-control': 'no-cache',
    });
    fs.createReadStream(full).pipe(res);
  });
}

/** The plugin directories that exist: the shipped one, then yours, marked as yours. */
export function pluginRoots(shipped, mine = [], log = () => {}) {
  const out = shipped && fs.existsSync(shipped) ? [{ root: shipped, local: null }] : [];
  for (const root of mine) {
    if (fs.existsSync(root)) out.push({ root, local: 'from your plugin folder' });
    else log(`SDRFLEX_PLUGINS names ${root}, which is not there`);
  }
  return out;
}

export function createServer({ webDir, captureDir, quiet, ringDir, pluginDir, myPluginDirs = [], browse = [],
                               uploadDir = null, uploadMax = UPLOAD_MAX, uploadFree = null,
                               sessionDir = sessionDirFor(captureDir) } = CONFIG) {
  const log = quiet ? () => {} : (...a) => console.log('[sdr-flex]', ...a);
  const library = captureDir && fs.existsSync(captureDir) ? new Library(captureDir) : null;
  if (!library) log(`no capture directory at ${captureDir} — the synthetic scene only`);
  const browser = new Browser(browse);
  const uploads = Uploads.open(uploadDir, { max: uploadMax, freeBytes: uploadFree }, log);
  for (const r of browser.roots) log(`browsing ${r.path} read-only, as "${r.name}" — anyone who can reach this port can read it`);
  const dir = pluginDir === undefined ? CONFIG.pluginDir : pluginDir;
  const roots = pluginRoots(dir, myPluginDirs, log);
  const plugins = roots.length ? new PluginDir(roots) : null;

  const sessions = sessionDir ? new SessionStore(sessionDir) : null;
  // Started now rather than when the first visitor arrives, who would otherwise get the slow
  // JS scene for the quarter minute it takes.
  if (process.env.SDRFLEX_ENGINE === 'gnuradio') sceneRecording(ringDir || CONFIG.ringDir, { log });

  const server = http.createServer((req, res) => serveStatic(req, res, webDir, sessions, uploads));
  // A malformed request or a client that hangs up mid-header is not news, and is
  // certainly not a reason to stop serving everyone else.
  server.on('clientError', (err, socket) => {
    if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
  });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname !== '/ws') { socket.end('HTTP/1.1 404 Not Found\r\n\r\n'); return; }
    const conn = accept(req, socket, head);
    if (!conn) return;
    conn.on('error', (e) => log(`socket: ${e.message}`));
    log('client connected');
    const s = new Session(conn, { library, browser, uploads, log, pluginDir: plugins, sessions: !!sessions,
                                  ringDir: ringDir || CONFIG.ringDir,
                                  // Recipes saved from the page live with the sessions, which is
                                  // this box's one writable place for a person's own work.
                                  recipeDir: sessionDir ? path.join(sessionDir, 'recipes') : null });
    conn.on('close', () => log('client gone'));
    return s;
  });

  return { server, library, plugins, sessions, log };
}

/**
 * Read `SDRFLEX_ADAPTERS` into the table.
 *
 * A pack that clashes with a decoder that ships with the tool is refused rather than
 * allowed to win: silently shadowing `rtl_433` with something else called `rtl_433`
 * would be a very confusing afternoon.
 */
async function loadLocalAdapters(cfg) {
  if (!cfg.adapterDir) return { adapters: [], problems: [] };
  const { adapters: found, problems } = await new AdapterDir(cfg.adapterDir).load();
  const added = [];
  for (const { id, spec } of found) {
    try { adapters.register(id, spec); added.push(id); }
    catch (e) { problems.push({ pack: spec.local.pack, why: e.message }); }
  }
  return { adapters: added, problems };
}

/**
 * GNU Radio when the box has it, the JS engine when it does not (ADR-0044). Settled before
 * anything else starts, because everything after — the workers, the recipes, the decoder
 * feed, the LoRa adapter — starts the interpreter this picks. Returns the banner line.
 */
function chooseEngine() {
  const want = process.env.SDRFLEX_ENGINE;
  if (want && want !== 'gnuradio') return `${want} engine, because SDRFLEX_ENGINE says so`;
  const found = findGnuRadio();
  if (found.python) {
    process.env.SDRFLEX_ENGINE = 'gnuradio';
    process.env.SDRFLEX_GR_PYTHON = found.python;
    return `GNU Radio ${found.version} engine, through ${found.python}`;
  }
  const tried = found.tried.map((t) => `${t.python}: ${t.why}`);
  if (want === 'gnuradio') {
    // Asked for by name, so falling back would be a different program than the one asked for.
    console.error('[sdr-flex] SDRFLEX_ENGINE=gnuradio, but no Python here has GNU Radio:');
    for (const t of tried) console.error(`[sdr-flex]   ${t}`);
    console.error('[sdr-flex] set SDRFLEX_GR_PYTHON to the Python that does');
    process.exit(1);
  }
  return `no GNU Radio found (${tried.join('; ')}), so the JS engine. ` +
         'Set SDRFLEX_GR_PYTHON to the Python that has it';
}

export async function start(cfg = CONFIG) {
  const engine = chooseEngine();

  // Decoders the operator added, before anything is probed — they are adapters like any
  // other once they are in the table, and one that fails to load says why rather than
  // simply not appearing.
  const local = await loadLocalAdapters(cfg);

  // Then ask every decoder whether it is here, rather than on somebody's first click.
  // Most answer instantly — a name on PATH — but a GNU Radio flowgraph has to be probed
  // by asking an interpreter to import a module, which is half a second each, and the
  // palette asks for this synchronously.
  const decoders = adapters.warm();
  const hosts = pickAddresses(cfg.bind);
  // One listener per address, sharing one set of handlers. Node binds a server to a
  // single address, and the alternative — 0.0.0.0 — is every interface on the machine,
  // which is the thing this is avoiding.
  const servers = hosts.map(() => createServer(cfg));
  const { library, log } = servers[0];
  let listening = 0;

  const banner = () => {
    if (++listening < servers.length) return;
    for (const { host, why } of hosts) log(`http://${host}:${cfg.port}  — ${why}`);
    if (underWSL() && hosts.some((h) => h.host === '127.0.0.1')) {
      log('under WSL: Windows reaches that first address as http://localhost:' + cfg.port);
    }
    // Before the capabilities, because "which build is this" is the question somebody
    // has after a rebuild and the decoder count cannot answer it — that line reads the
    // same before and after any change that is not about decoders.
    log(versionLine());
    log(engine);
    if (library) {
      const n = library.list().length;
      log(`${n} capture${n === 1 ? '' : 's'} in ${cfg.captureDir}`);
    }
    for (const r of pluginRoots(cfg.pluginDir, cfg.myPluginDirs)) {
      const n = new PluginDir([r]).list().length;
      log(`${n} plugin${n === 1 ? '' : 's'} in ${r.root}${r.local ? ' (yours)' : ''}`);
    }
    const table = adapters.list();
    log(`${decoders} of ${table.length} external decoders installed: ` +
        (table.filter((a) => a.available).map((a) => a.name).join(', ') || 'none'));
    if (cfg.adapterDir) {
      log(`${local.adapters.length} of those are yours, from ${cfg.adapterDir}`);
      for (const p of local.problems) log(`  ${p.pack} did not load: ${p.why}`);
    }
    const host = hosts[0].host;
    if (hosts.some((h) => h.host === '0.0.0.0')) {
      // Inside a container this is correct and says nothing about the host: what the
      // host exposes is the port publish, and compose scopes that to one address.
      // Outside one it means every interface on the machine, which is a different
      // thing entirely and worth saying out loud.
      if (fs.existsSync('/.dockerenv')) {
        log('listening on all interfaces inside the container — what the host exposes');
        log('is the port publish, so keep it scoped to the tailnet address');
      } else {
        log('WARNING: bound to every interface on this machine. There is no');
        log('         authentication in front of this. Leaving SDRFLEX_BIND unset');
        log('         answers on loopback and the tailnet only.');
      }
    }
  };

  servers.forEach((s, i) => s.server.listen(cfg.port, hosts[i].host, banner));
  return servers[0].server;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) start();
