// Captures sent to the box from a page (ADR-0047).
//
// For a box that is somewhere else: the phone on the tunnel, a laptop talking to hermes.
// A browser never tells a page where a dropped file lives, so the only way to open it on
// a box that is not this machine is to send it there. On the same machine, browsing
// (library.js, Browser) opens it in place instead, with no copy.
//
// Over HTTP in pieces, not over the socket: a piece at a time keeps memory flat for a
// file of gigabytes, stays under a proxy's request-size limit (Cloudflare's is 100 MB),
// and lets an upload that was cut off carry on from where it stopped.
//
//   GET /uploads/<name>                              → { exists, bytes, partial }
//   PUT /uploads/<name>?offset=N&total=T[&done=1]    → the piece at N of a file of T bytes
//
// Nothing here ever overwrites or removes a finished upload. A name that is taken is
// refused, and the page picks another.

import fs from 'node:fs';
import path from 'node:path';
import { Library, SAMPLE_EXT } from './library.js';

export const UPLOAD_MAX = 4 * 1024 ** 3;
const META_MAX = 1024 ** 2;
// What an upload must leave free on the disk, so a capture cannot fill it.
const FREE_MARGIN = 1024 ** 3;
const NAME = /^[\w][\w.-]{0,200}$/;

/** A name this box will store, or why not. */
export function checkName(name) {
  if (!NAME.test(name || '')) return 'a file name of letters, digits, dot, dash and underscore';
  if (!SAMPLE_EXT.test(name) && !/\.sigmf-meta$/i.test(name)) return 'a capture file or a .sigmf-meta';
  return null;
}

export class Uploads {
  constructor(dir, { max = UPLOAD_MAX, freeBytes = null } = {}) {
    this.dir = dir;
    this.max = max;
    // For the tests: what the disk has free, in place of asking it.
    this._free = freeBytes;
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
    this.library = new Library(dir);
  }

  /** Make one, or say in one line why this box takes no uploads. */
  static open(dir, opts, log = () => {}) {
    if (!dir) return null;
    try { return new Uploads(dir, opts); }
    catch (err) { log(`no uploads: ${dir} is not writable (${err.code || err.message})`); return null; }
  }

  free() {
    if (this._free != null) return this._free;
    const s = fs.statfsSync(this.dir);
    return s.bavail * s.bsize;
  }

  _paths(name) {
    return { full: path.join(this.dir, name), part: path.join(this.dir, `.${name}.partial`) };
  }

  status(name) {
    const why = checkName(name);
    if (why) throw Object.assign(new Error(`expected ${why}`), { status: 400 });
    const { full, part } = this._paths(name);
    const size = (p) => { try { return fs.statSync(p).size; } catch { return null; } };
    const bytes = size(full);
    return { exists: bytes != null, bytes, partial: size(part) || 0 };
  }

  /** Append one piece. Resolves with the status after it. */
  async put(name, { offset, total, done }, req) {
    const st = this.status(name);
    const fail = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });
    if (st.exists) throw fail(409, 'a file by that name is already here', { exists: true, bytes: st.bytes });
    const limit = /\.sigmf-meta$/i.test(name) ? META_MAX : this.max;
    if (!(total >= 0) || total > limit) throw fail(413, `larger than this box takes (${limit} bytes)`);
    if (offset !== st.partial) throw fail(409, `expected the piece at ${st.partial}`, { partial: st.partial });
    if (offset === 0 && this.free() - total < FREE_MARGIN) throw fail(507, 'not enough free space on the box');

    const { full, part } = this._paths(name);
    let got = 0, over = false;
    await new Promise((resolve, reject) => {
      const out = fs.createWriteStream(part, { flags: 'a' });
      let settled = false;
      const end = (err) => { if (!settled) { settled = true; out.end(() => (err ? reject(err) : resolve())); } };
      req.on('data', (c) => {
        if (over) return;
        if (offset + got + c.length > total) { over = true; return; }
        got += c.length;
        if (!out.write(c)) { req.pause(); out.once('drain', () => req.resume()); }
      });
      // Read to the end even past the limit, so the answer is a 413 and not a reset.
      req.on('end', () => end(over ? fail(413, 'more bytes than the total') : null));
      // Cut off: what arrived stays in the partial, and the next piece starts after it.
      req.on('error', (err) => end(err));
      req.on('aborted', () => end(new Error('the upload was cut off')));
      out.on('error', (err) => { settled = true; reject(err); });
    });
    const now = offset + got;
    if (done) {
      if (now !== total) throw fail(400, `finished at ${now} of ${total} bytes`, { partial: now });
      // Taken while this piece was arriving: keep both, and say so.
      if (fs.existsSync(full)) throw fail(409, 'a file by that name arrived meanwhile', { exists: true });
      fs.renameSync(part, full);
    }
    return this.status(name);
  }
}

/** The HTTP side: `/uploads/<name>`. */
export async function serveUploads(req, res, uploads, rel, sendJson) {
  if (!uploads) { sendJson(res, 404, { error: 'this box takes no uploads' }); return; }
  const url = new URL(req.url, 'http://x');
  const name = decodeURIComponent(rel.slice('/uploads/'.length));
  try {
    if (req.method === 'GET') { sendJson(res, 200, uploads.status(name)); return; }
    if (req.method === 'PUT') {
      const num = (k) => (url.searchParams.has(k) ? Number(url.searchParams.get(k)) : NaN);
      const st = await uploads.put(name, { offset: num('offset'), total: num('total'),
                                           done: url.searchParams.get('done') === '1' }, req);
      sendJson(res, 200, st);
      return;
    }
    res.writeHead(405).end('no');
  } catch (e) {
    const { status = 500, message, ...extra } = e;
    if (!res.headersSent) sendJson(res, status, { error: message, ...extra });
    // Whatever the client was still sending is not going to be read.
    req.resume();
  }
}
