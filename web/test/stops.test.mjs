// Saved stops for a live radio, and the tutorial's once-per-browser rule.

import test from 'node:test';
import assert from 'node:assert/strict';
import { parseStops, formatStops, loadStops, saveStops, addStop, removeStop } from '../src/stops.js';
import { Tour, STEPS, tourSeen } from '../src/tour.js';

const memory = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };

test('a link\'s list of stops is read as names and frequencies', () => {
  assert.deepEqual(parseStops('FM:100.1, NOAA weather:162.475,433.72'), [
    { name: 'FM', hz: 100_100_000 },
    { name: 'NOAA weather', hz: 162_475_000 },
    { name: '433.72 MHz', hz: 433_720_000 },
  ]);
  assert.deepEqual(parseStops('junk,,x:abc,-5'), [], 'nothing that is not a frequency');
});

test('a list written into a link reads back the same', () => {
  const s = parseStops('FM:100.1,NOAA:162.475,ISM:433.72,TV:751,ADS-B:1090,GPS L1:1575.42,Wi-Fi 6:2437');
  assert.equal(s.length, 7);
  assert.deepEqual(parseStops(formatStops(s)), s);
  assert.equal(s[5].hz, 1_575_420_000, 'a fractional MHz lands on the right hertz');
});

test('stops are kept in the browser and survive a reload', () => {
  const store = memory();
  assert.deepEqual(loadStops(store), []);
  saveStops(store, [{ name: 'FM', hz: 100_100_000 }]);
  assert.deepEqual(loadStops(store), [{ name: 'FM', hz: 100_100_000 }]);
  store.setItem('sdrflex.stops', 'not json');
  assert.deepEqual(loadStops(store), [], 'a damaged store is an empty list, not an error');
});

test('saving a frequency already saved renames it rather than listing it twice', () => {
  let s = addStop([], 'FM', 100_100_000);
  s = addStop(s, '', 433_920_000);
  s = addStop(s, 'Classical', 100_100_000);
  assert.deepEqual(s, [{ name: 'Classical', hz: 100_100_000 }, { name: '433.92 MHz', hz: 433_920_000 }]);
  assert.deepEqual(removeStop(s, 100_100_000), [{ name: '433.92 MHz', hz: 433_920_000 }]);
});

function fakeEl() {
  const el = { hidden: true, innerHTML: '', buttons: {} };
  el.querySelector = (sel) => {
    const k = sel.slice(1);
    if (!el.innerHTML.includes(`class="${k}"`)) return null;
    return (el.buttons[k] = { addEventListener: (_, fn) => { el.buttons[k].click = fn; } });
  };
  return el;
}

test('the tutorial plays once per browser, and again when asked', () => {
  const store = memory(), el = fakeEl();
  assert.equal(tourSeen(store), false, 'a new browser has not seen it');
  const tour = new Tour(el, store);
  tour.show();
  assert.equal(el.hidden, false);
  el.buttons['tour-skip'].click();
  assert.equal(el.hidden, true);
  assert.equal(tourSeen(store), true, 'skipping counts as seen');
  tour.show();
  assert.equal(el.hidden, false, 'the ? button plays it again');
  assert.match(el.innerHTML, /1 of 3/);
});

test('doing a step moves the tutorial on, and finishing it marks it seen', () => {
  const store = memory(), el = fakeEl();
  const tour = new Tour(el, store);
  tour.show();
  tour.saw('added');
  assert.equal(tour.step, 0, 'an event for a later step does not skip ahead');
  tour.saw('menu');
  assert.equal(tour.step, 1);
  tour.saw('added');
  assert.equal(tour.step, 2);
  assert.match(el.innerHTML, new RegExp(STEPS[2].title));
  el.buttons['tour-next'].click();
  assert.equal(tour.open, false);
  assert.equal(tourSeen(store), true);
});
