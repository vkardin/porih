import test from 'node:test';
import assert from 'node:assert/strict';
import { axes, doorsOf, foldSeen, rangeOf, walked } from '../doors.js';
import { doorOfFlat } from '../streets.js';
import { meters } from '../engine.js';

// A block 96 by 12 m along the parallel, the south wall at 47.9.
const kx = 111200 * Math.cos(47.9 * Math.PI / 180), P = (x, y) => ({ lon: 33.4 + x / kx, lat: 47.9 + y / 111200 }), arr = (p) => [p.lon, p.lat];
const ring = [P(0, 0), P(96, 0), P(96, 12), P(0, 12), P(0, 0)].map(arr);

test('a walk along the building sets the doors evenly on the wall one walks by', () => {
  // South of the block, from the left to the right for one who faces it, with the errors of a phone.
  const taps = [P(17, -9), P(30, -3), P(66, -12), P(80, -6)], d = walked(ring, taps, 1, 36);
  assert.deepEqual(d.map((x) => x.ref + ':' + x.flats), ['1:1-36', '2:37-72', '3:73-108', '4:109-144']);
  d.forEach((x, i) => assert.ok(meters(x, P(12 + 24 * i, 0)) < 0.5));
  assert.equal(d[0].facing, 180);
  const back = walked(ring, [...taps].reverse(), 5);
  assert.ok(meters(back[0], P(84, 0)) < 0.5 && back[0].ref === '5' && back[0].flats === '');
  assert.ok(meters(walked(ring, [P(40, 20)], 2)[0], P(40, 12)) < 0.5);
});

test('flats of an entrance follow from deliveries once only one answer fits', () => {
  assert.equal(rangeOf([{ ref: 2, flat: 40 }], 2, 9), '');
  assert.equal(rangeOf([{ ref: 2, flat: 40 }, { ref: 3, flat: 107 }], 3, 9), '73-108');
  assert.equal(rangeOf([{ ref: 1, flat: 90 }, { ref: 3, flat: 5 }], 1, 9), '');
});

test('two people make a door certain, one does not', () => {
  const d = (id, x, seen) => ({ id, kind: 'door', b: 'h', ref: '2', seen, flats: '', ...P(x, 0) });
  assert.equal(foldSeen([d('a', 36, 1)])[0].guess, true);
  assert.equal(foldSeen([d('a', 36, 3)])[0].guess, false);
  const [one] = foldSeen([d('a', 35, 1), d('b', 37, 1)]);
  assert.ok(!one.guess && one.learned);
});

const guesses = [1, 2, 3, 4].map((n) => ({ ...P(24 * n - 12, 0), ref: String(n), flats: `${n * 36 - 35}-${n * 36}`, guess: true }));
test('what is worked out gives way to what is known', () => {
  assert.deepEqual(doorsOf([], [], guesses).map((d) => d.ref + !!d.guess), ['1true', '2true', '3true', '4true']);
  const agree = doorsOf([{ ...P(37, 0), ref: '2', own: true }], [], guesses);
  assert.deepEqual(agree.map((d) => d.ref + !!d.guess), ['1true', '2false', '3true', '4true']);
  assert.equal(doorsOf([{ ...P(84, 0), ref: '1', own: true }], [], guesses).length, 1); // counted from the other end
  assert.deepEqual(doorsOf([], [{ ...P(12, 0), ref: '', n: 1 }, { ...P(36, 0), ref: '', n: 2 }], []).map((d) => d.ref + d.guess), ['1true', '2true']);
});

test('a flat finds a worked out entrance and never calls it certain', () => {
  const est = { count: 4, per: 36 }, d = doorOfFlat('80', guesses, 9, 0, est);
  assert.deepEqual([d.ref, d.sure, d.floor, d.door.ref], ['3', false, 2, '3']);
  assert.equal(doorOfFlat('80', [{ ...guesses[1], guess: false, flats: '73-90' }, guesses[0]], 9, 0, est).sure, true);
  assert.equal(doorOfFlat('500', guesses, 9, 0, est).ref, '4');
});

test('axes stay the same however the outline is drawn', () => {
  const a = axes(ring), b = axes([...ring].reverse());
  assert.ok(Math.abs(a.length - 96) < 0.2 && Math.abs(b.width - 12) < 0.2 && a.plain && b.plain);
});
