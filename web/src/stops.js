// Saved stops: a name and a center frequency, so a live radio retunes in one tap.
//
// They are kept in the browser, because they are about where this person listens, not
// about any one session. A link carries them to another browser: `?stops=FM:100.1,ADS-B:1090`
// is how a class gets the same tour on every machine without anyone typing seven numbers.

const KEY = 'sdrflex.stops';

/** `FM:100.1,NOAA:162.475,433.72` → stops. A bare number is named by its frequency. */
export function parseStops(text) {
  return String(text || '').split(',').map((s) => s.trim()).filter(Boolean).map((s) => {
    const i = s.lastIndexOf(':');
    const name = i >= 0 ? s.slice(0, i).trim() : '';
    const mhz = Number(i >= 0 ? s.slice(i + 1) : s);
    if (!Number.isFinite(mhz) || mhz <= 0) return null;
    return { name: name || mhzLabel(Math.round(mhz * 1e6)), hz: Math.round(mhz * 1e6) };
  }).filter(Boolean);
}

/** The other direction, for the link that hands these stops to another browser. */
export function formatStops(stops) {
  return stops.map((s) => `${s.name}:${+(s.hz / 1e6).toFixed(6)}`).join(',');
}

export function mhzLabel(hz) { return `${+(hz / 1e6).toFixed(6)} MHz`; }

export function loadStops(store) {
  try {
    const v = JSON.parse(store.getItem(KEY) || '[]');
    return Array.isArray(v) ? v.filter((s) => s && typeof s.name === 'string' && s.hz > 0) : [];
  } catch { return []; }
}

export function saveStops(store, stops) {
  try { store.setItem(KEY, JSON.stringify(stops)); } catch { /* no store */ }
}

/** A stop at a frequency already saved renames that one rather than listing it twice. */
export function addStop(stops, name, hz) {
  const s = { name: String(name || '').trim() || mhzLabel(hz), hz: Math.round(hz) };
  const i = stops.findIndex((x) => x.hz === s.hz);
  return i >= 0 ? stops.map((x, k) => (k === i ? s : x)) : stops.concat([s]);
}

export function removeStop(stops, hz) { return stops.filter((s) => s.hz !== hz); }
