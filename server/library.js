// What captures are on the box.
//
// Drag and drop was the right answer when the engine lived in the tab: the file was
// already on the machine doing the work. With the engine on a server the file is on
// the server, and pushing 360 MB up a socket to hand it back a window at a time would
// be a strange way to use a network. So the client asks what is there and names one.
//
// The listing is a directory scan and nothing else — no database, no import step, no
// state that can disagree with the disk. Drop a file in the directory and it is there.

import fs from 'node:fs';
import path from 'node:path';
import { guessFormat, guessFromName } from '../web/src/capture.js';
import { FileCapture } from './filecapture.js';

const SIGMF_TYPES = {
  cf32_le: 'cf32', ci16_le: 'cs16', ci8: 'cs8', cu8: 'cu8', ci8_le: 'cs8', cu8_le: 'cu8',
};

export const SAMPLE_EXT = /\.(sigmf-data|cf32|fc32|cfile|cu8|cs16|cs8|sc16|sc8|iq|raw|bin|dat|complex)$/i;

/**
 * A path is inside the library or it is not readable at all.
 *
 * The client names a capture by id, and an id is a relative path, so this is the one
 * place a request from the network turns into a path on the disk. `..` and absolute
 * paths and symlinks that leave the tree all resolve to somewhere outside `root`, and
 * anything outside `root` is refused — the library is what the operator put in one
 * directory, not everything the server process can open.
 */
export function resolveInside(root, id) {
  const base = fs.realpathSync(root);
  const full = path.resolve(base, id);
  const real = fs.realpathSync(full);
  if (real !== base && !real.startsWith(base + path.sep)) {
    throw new Error('that capture is not in the library');
  }
  return real;
}

/** The captures in one directory, as list entries; `idOf(name)` says what to call each. */
function scan(dir, idOf) {
  let names;
  try { names = fs.readdirSync(dir); } catch { return []; }
  const metas = new Set(names.filter((n) => /\.sigmf-meta$/i.test(n)));
  const out = [];

  for (const name of names) {
    if (!SAMPLE_EXT.test(name)) continue;
    const full = path.join(dir, name);
    let st;
    try { st = fs.statSync(full); } catch { continue; }
    if (!st.isFile()) continue;

    const stem = name.replace(/\.sigmf-data$/i, '');
    const metaName = metas.has(`${stem}.sigmf-meta`) ? `${stem}.sigmf-meta` : null;
    const known = metaName ? readMeta(path.join(dir, metaName)) : {};
    const named = guessFromName(name);

    const format = known.format || guessFormat(name) || 'cu8';
    const sampleRate = known.sampleRate || named.sampleRate || 2_048_000;
    const bps = { cf32: 8, cs16: 4, cu8: 2, cs8: 2 }[format] || 2;
    out.push({
      id: idOf(name),
      label: name.replace(SAMPLE_EXT, ''),
      bytes: st.size,
      modified: st.mtimeMs,
      format,
      sampleRate,
      centerHz: known.centerHz != null ? known.centerHz : (named.centerHz != null ? named.centerHz : 0),
      durationS: Math.floor(st.size / bps) / sampleRate,
      sigmf: !!metaName,
      // a guess is worth showing as a guess; SigMF is worth showing as fact
      derived: metaName ? 'its SigMF metadata' : 'its filename',
    });
  }
  return out.sort((a, b) => b.modified - a.modified);
}

/** One capture file, opened where it is. */
function openFile(full) {
  const name = path.basename(full);
  const stem = full.replace(/\.sigmf-data$/i, '');
  const metaPath = `${stem}.sigmf-meta`;
  const known = fs.existsSync(metaPath) ? readMeta(metaPath) : {};
  const named = guessFromName(name);

  return new FileCapture({
    path: full,
    format: known.format || guessFormat(name) || 'cu8',
    sampleRate: known.sampleRate || named.sampleRate || 2_048_000,
    centerHz: known.centerHz != null ? known.centerHz
      : (named.centerHz != null ? named.centerHz : 0),
    label: name.replace(SAMPLE_EXT, ''),
    meta: known.meta || null,
  });
}

export class Library {
  constructor(root) { this.root = root; }

  /** Every capture in the directory, newest first, with what is known without opening it. */
  list() { return scan(this.root, (name) => name); }

  /** Open one by the id `list` gave out. */
  open(id) { return openFile(resolveInside(this.root, id)); }
}

/**
 * Folders the operator has said may be looked through, read-only, in place.
 *
 * The library is one directory someone filled on purpose; this is for a laptop where
 * the captures are wherever they were saved, and copying a few GB into the library
 * first is the thing being avoided. Off unless SDRFLEX_BROWSE names a folder. An id is
 * `@root/relative/path`, so it survives in a saved session like a library id does, and
 * every one goes through `resolveInside` on the way to the disk.
 */
export class Browser {
  /** roots: [{ name, path }] */
  constructor(roots) {
    this.roots = roots.filter((r) => { try { return fs.statSync(r.path).isDirectory(); } catch { return false; } });
  }

  get enabled() { return this.roots.length > 0; }

  static isId(id) { return typeof id === 'string' && id.startsWith('@'); }

  /** `@name/a/b` → the real path, or a refusal. */
  _resolve(where) {
    const m = /^@([^/]+)(?:\/(.*))?$/.exec(where || '');
    const root = m && this.roots.find((r) => r.name === m[1]);
    if (!root) throw new Error('that folder is not one this box may browse');
    const rel = m[2] || '';
    if (rel.split('/').some((part) => part.startsWith('.'))) throw new Error('hidden folders are not browsed');
    return { root, rel, full: resolveInside(root.path, rel || '.') };
  }

  /** The folders and captures directly inside `where`; with no `where`, the roots. */
  list(where) {
    if (!where) {
      return { path: null, parent: null, folders: this.roots.map((r) => ({ name: r.name, path: `@${r.name}` })), captures: [] };
    }
    const { root, rel, full } = this._resolve(where);
    const here = `@${root.name}${rel ? `/${rel}` : ''}`;
    let names = [];
    try { names = fs.readdirSync(full); } catch (err) { throw new Error(`could not read that folder: ${err.code || err.message}`); }
    const base = fs.realpathSync(root.path);
    const folders = [];
    for (const name of names) {
      if (name.startsWith('.')) continue;
      try {
        const real = fs.realpathSync(path.join(full, name));
        if (real !== base && !real.startsWith(base + path.sep)) continue;
        if (fs.statSync(real).isDirectory()) folders.push({ name, path: `${here}/${name}` });
      } catch { /* unreadable or dangling: not offered */ }
    }
    folders.sort((a, b) => a.name.localeCompare(b.name));
    const parent = rel ? here.slice(0, here.lastIndexOf('/')) : null;
    return { path: here, parent, roots: this.roots.length, folders, captures: scan(full, (name) => `${here}/${name}`) };
  }

  open(id) {
    const { full } = this._resolve(id);
    if (!fs.statSync(full).isFile()) throw new Error('that is not a capture file');
    return openFile(full);
  }
}

/** SDRFLEX_BROWSE: `name=/path` or `/path` entries, separated by colons or commas. */
export function browseRoots(spec) {
  if (!spec) return [];
  return spec.split(/[,:](?=[^,:]*(?:=|\/))/).map((e) => e.trim()).filter(Boolean).map((e) => {
    const eq = e.indexOf('=');
    const p = eq > 0 ? e.slice(eq + 1) : e;
    const name = (eq > 0 ? e.slice(0, eq) : path.basename(p) || 'root').replace(/[^\w.-]/g, '_');
    return { name, path: p };
  });
}

function readMeta(p) {
  try {
    const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
    const g = parsed.global || {};
    const cap = (parsed.captures || [])[0] || {};
    return {
      meta: parsed,
      format: SIGMF_TYPES[g['core:datatype']] || null,
      sampleRate: g['core:sample_rate'] || null,
      centerHz: cap['core:frequency'] != null ? cap['core:frequency'] : null,
    };
  } catch {
    return {};
  }
}
