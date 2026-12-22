import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../../tools/base/worker.js';
import { createStreets, doorOfFlat, ranges, weight } from '../streets.js';
import { planOrder, turnsOf, parseLine } from '../engine.js';

const kv = () => { const m = new Map(); return { get: async (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), put: async (k, v) => { m.set(k, v); } }; };
const call = (env, path, body) => worker.fetch(new Request('https://x.dev' + path, body ? { method: 'POST', body: JSON.stringify(body) } : {}), env).then(async (r) => [r.status, await r.json()]);

test('the base keeps doors, not codes, and lets people change only their own', async () => {
  const env = { BASE: kv() }, by = 'abcdefgh12', item = { id: by + '-1', lon: 33.39, lat: 47.91, kind: 'door', ref: '2', flats: '21-40', facing: 90, code: '45#', note: 'x' };
  assert.deepEqual((await call(env, '/add', { by, items: [item] }))[1], { ok: true, taken: 1 });
  const [, near] = await call(env, '/near?lon=33.41&lat=47.92');
  assert.equal(near.items.length, 1);
  assert.equal(near.items[0].flats, '21-40');
  assert.ok(!('code' in near.items[0]) && !('note' in near.items[0]) && !('by' in near.items[0]));
  assert.equal((await call(env, '/add', { by: 'zzzzzzzz99', items: [{ ...item, gone: true }] }))[1].taken, 0);
  await call(env, '/add', { by, items: [{ ...item, gone: true }] });
  assert.equal((await call(env, '/near?lon=33.39&lat=47.91'))[1].items.length, 0);
  assert.equal((await call(env, '/add', { by, items: [{ ...item, lon: 2 }] }))[1].taken, 0);
});

test('the door of a flat: from its range, from one neighbour, from the height', () => {
  assert.deepEqual(ranges('1-36; 73–80'), [[1, 36], [73, 80]]);
  const doors = [{ ref: '1', flats: '1-36' }, { ref: '2', flats: '' }, { ref: '3', flats: '' }];
  assert.equal(doorOfFlat('10', doors, 9).sure, true);
  assert.equal(doorOfFlat('10', doors, 9).floor, 3);
  const d = doorOfFlat('80', doors, 9);
  assert.deepEqual([d.ref, d.sure, d.floor], ['3', false, 2]);
  assert.equal(doorOfFlat('41', [], 9).ref, '2');
  assert.equal(doorOfFlat('70', [], 5).ref, '4–5');
  assert.equal(doorOfFlat('5', [], 1), null);
});

test('one-way streets close for cars, slow down bikes, do not concern walkers', () => {
  assert.equal(weight('car', 3, 1, true), 0);
  assert.ok(weight('bike', 3, 1, true) > weight('bike', 3, 1, false));
  assert.equal(weight('bike', 3, 1 | 16, true), weight('bike', 3, 1 | 16, false));
  assert.equal(weight('walk', 3, 1, true), 1);
  assert.equal(weight('car', 5, 2, false), 0);
});

test('the order keeps deadlines, takes before giving, and comes before the dark', () => {
  const at = Date.now(), pos = [0, 1, 2, 3], D = pos.map((a) => pos.map((b) => Math.abs(a - b) * 1000)), S = pos.map((a) => (a + 1) * 1000);
  const stops = pos.map((i) => ({ id: 's' + i }));
  assert.deepEqual(planOrder(stops, D, S, { mPerMin: 200, at }), [0, 1, 2, 3]);
  const due = stops.map((s, i) => (i === 3 ? { ...s, due: at + 21 * 60000 } : s));
  assert.equal(planOrder(due, D, S, { mPerMin: 200, at })[0], 3);
  const pick = stops.map((s, i) => (i === 0 ? { ...s, after: 's2' } : s)), o = planOrder(pick, D, S, { mPerMin: 200, at });
  assert.ok(o.indexOf(2) < o.indexOf(0));
  // From the middle of the line: the side that goes dark sooner comes first.
  const M = [2000, 1000, 1000, 2000], soon = (...ids) => (x, t) => ids.includes(x.id) && t > at + 14 * 60000;
  assert.deepEqual(planOrder(stops, D, M, { mPerMin: 200, at, dark: soon('s2', 's3') }).slice(0, 2), [2, 3]);
  assert.deepEqual(planOrder(stops, D, M, { mPerMin: 200, at, dark: soon('s0', 's1') }).slice(0, 2), [1, 0]);
});

test('two bends within a few steps are one turn or none', () => {
  const m = (x, y) => [33 + x / 74600, 47.9 + y / 111200, 1];
  assert.deepEqual(turnsOf([m(0, 0), m(0, 100), m(8, 100), m(8, 200)], []), []);
  const t = turnsOf([m(0, 0), m(0, 100), m(100, 100)], ['', 'А', 'Б']);
  assert.deepEqual([t.length, t[0].turn, t[0].name], [1, 'right', 'Б']);
});

test('the money and the hour are read from the text', () => {
  const p = parseLine('вул. Миру 50 кв 5 до 14:30 сума 450 грн готівка');
  assert.deepEqual([p.number, p.extras.due, p.extras.sum, p.extras.pay], ['50', '14:30', '450', 'cash']);
  assert.equal(parseLine('Соборна 3 оплачено').extras.pay, 'paid');
});

test('the base takes a drawn path and drops a broken one', async () => {
  const env = { BASE: kv() }, by = 'abcdefgh12', path = { id: by + '-p', lon: 33.39, lat: 47.91, kind: 'path', pts: [[33.39, 47.91], [33.391, 47.911]] };
  assert.equal((await call(env, '/add', { by, items: [path, { ...path, id: by + '-q', pts: [[33.39, 47.91], [35, 47]] }] }))[1].taken, 1);
  assert.deepEqual((await call(env, '/near?lon=33.39&lat=47.91'))[1].items[0].pts, path.pts);
});

// A made-up town: a grid of streets 200 m apart in one tile. Steps of the grid are 1357 / 2048 m.
const town = (extra = []) => {
  const S = 302, roads = [];
  for (let i = 0; i < 20; i++) { const row = [3, 0, i + 1, 500, 500 + i * S], col = [3, 0, 0, 500 + i * S, 500]; for (let k = 1; k < 20; k++) { row.push(S, 0); col.push(0, S); } roads.push(row, col); }
  const tile = { tile: [155, 93], names: ['', ...Array.from({ length: 20 }, (_, i) => 'Street ' + i)], roads: [...roads, ...extra], entrances: [], blocks: [], barriers: [], places: [] };
  const index = { tileSize: 4, q: 2048, tiles: { '155_93': [1, 0] } };
  return createStreets(async (u) => (u.endsWith('index.json') ? index : tile));
};
const at = async (gx, gy) => { const { toLonLat } = await import('../engine.js'); const [lon, lat] = toLonLat(620 + gx / 2048, 372 + gy / 2048); return { lon, lat }; };

test('a way with fewer bends wins over an equal one with many', async () => {
  const r = await town().route(await at(500 + 5, 500), await at(500 + 302 * 6, 500 + 302 * 6 - 5), 'bike');
  assert.equal(r.turns.length, 1);
});

test('a drawn path joins the streets, is used at once and goes away when removed', async () => {
  const s = town(), a = await at(500 + 302 * 2, 500 + 302 * 2 + 20), b = await at(500 + 302 * 6, 500 + 302 * 6 - 20), before = await s.route(a, b, 'bike');
  const p = await at(500 + 302 * 2 + 3, 500 + 302 * 2 + 3), q = await at(500 + 302 * 6 - 3, 500 + 302 * 6 - 3);
  s.setOwn([{ id: 'x', pts: [[p.lon, p.lat], [q.lon, q.lat]] }]);
  const after = await s.route(a, b, 'bike');
  assert.ok(after.m < before.m * 0.8, `${after.m} of ${before.m}`);
  s.setOwn([]);
  assert.ok(Math.abs((await s.route(a, b, 'bike')).m - before.m) < 2);
});

test('a house is reached from its own street', async () => {
  const s = town(), house = { ...(await at(500 + 302 * 8 + 150, 500 + 302 * 8 + 140)), street: 'Street 9' }, r = await s.route(await at(500, 500 + 302 * 8 + 151), house, 'walk');
  assert.ok(Math.abs(r.coords.at(-2)[1] - (await at(0, 500 + 302 * 9)).lat) < 1e-5);
});

test('a door is reached from the side it looks to, not through the building', async () => {
  const s = town(), row = 500 + 302 * 8, p = await at(row + 150, row + 100), from = await at(row + 20, 500), behind = (await at(0, row)).lat;
  const end = async (facing) => (await s.route(from, { ...p, facing }, 'walk')).coords.at(-2)[1];
  assert.ok(Math.abs(await end(0) - behind) < 1e-5 && Math.abs(await end(180) - behind) > 1e-4);
});
