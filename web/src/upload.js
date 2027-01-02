// Sending a dropped capture to the box (ADR-0047, server/uploads.js).
//
// In pieces, so a file of gigabytes is never in memory at once and each request stays
// under a proxy's size limit, and so an upload cut off halfway carries on from where it
// stopped instead of starting over. Nothing the box already has is overwritten: a name
// that is taken by the same number of bytes is taken to be the same file and not sent
// again, and one taken by something else gets a `-2`, `-3`, … on its stem.

export const PIECE = 32 * 1024 ** 2;
const SAMPLE = /\.(sigmf-data|cf32|fc32|cfile|cu8|cs16|cs8|sc16|sc8|iq|raw|bin|dat|complex)$/i;
const META = /\.sigmf-meta$/i;

/** A file name the box will take: letters, digits, dot, dash, underscore. */
export function safeName(name) {
  const s = String(name).split(/[\\/]/).pop().replace(/[^\w.-]/g, '_').replace(/^[^\w]+/, '');
  return s.slice(-200) || 'capture';
}

/**
 * Which dropped files are one capture: the samples, and its SigMF metadata if that was
 * dropped too. Either order, and other files alongside are left out.
 */
export function pickPair(files) {
  const list = [...files];
  const data = list.find((f) => SAMPLE.test(f.name));
  if (!data) {
    return { error: list.some((f) => META.test(f.name))
      ? 'that is only the .sigmf-meta — drop its .sigmf-data with it'
      : 'drop a capture file (and its .sigmf-meta, for SigMF)' };
  }
  const stem = data.name.replace(/\.sigmf-data$/i, '');
  const meta = /\.sigmf-data$/i.test(data.name) ? list.find((f) => f.name === `${stem}.sigmf-meta`) || null : null;
  return { data, meta };
}

/**
 * Send one capture. `onProgress(sent, total)` as pieces land. Resolves with the name the
 * samples were stored under, which is the library id without its `+`.
 */
export async function uploadCapture({ data, meta }, { fetchFn = fetch, base = '', onProgress = () => {} } = {}) {
  const status = async (name) => {
    const r = await fetchFn(`${base}/uploads/${encodeURIComponent(name)}`);
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || `the box said ${r.status}`);
    return j;
  };
  // The name to store under: the file's own, or the first free one after it.
  const ext = META.test(data.name) ? '' : (/\.sigmf-data$/i.test(data.name) ? '.sigmf-data' : (data.name.match(/\.[^.]+$/) || [''])[0]);
  const stem = safeName(data.name).slice(0, safeName(data.name).length - ext.length) || 'capture';
  let name = null, same = false;
  for (let i = 1; i < 100 && !name; i++) {
    const n = `${stem}${i > 1 ? `-${i}` : ''}${ext}`;
    const st = await status(n);
    if (!st.exists) name = n;
    else if (st.bytes === data.size) { name = n; same = true; }
  }
  if (!name) throw new Error('every name for that capture is taken on the box');
  const total = (meta ? meta.size : 0) + (same ? 0 : data.size);
  let sent = 0;

  const send = async (file, as) => {
    let st = await status(as);
    if (st.exists) return;
    let offset = st.partial;
    sent += offset;
    do {
      const piece = file.slice(offset, Math.min(file.size, offset + PIECE));
      const done = offset + piece.size >= file.size;
      const r = await fetchFn(`${base}/uploads/${encodeURIComponent(as)}?offset=${offset}&total=${file.size}${done ? '&done=1' : ''}`,
                              { method: 'PUT', body: piece });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `the box said ${r.status}`);
      offset += piece.size;
      sent += piece.size;
      onProgress(sent, total);
    } while (offset < file.size);
  };

  // The metadata first: it is small, and the samples without it would be listed with a
  // guessed rate for as long as the upload takes.
  if (meta) await send(meta, name.replace(/\.sigmf-data$/i, '.sigmf-meta'));
  if (!same) await send(data, name);
  return name;
}
