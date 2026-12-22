// Run: node --test web/test/  (uses a local copy of the «Коли Є» data when PORIH_DATA is set)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compactNum, parseLine, splitAddresses, bestOrder, timeline, nextTurn, remaining, meters, createEngine } from '../engine.js';

test('parseLine reads the address and the door details', () => {
  const p = parseLine("вул. Миру 50, під'їзд 3, кв 45, поверх 7, код 45#");
  assert.equal(p.name, 'вул. Миру');
  assert.equal(p.number, '50');
  assert.deepEqual(p.extras, { entrance: '3', floor: '7', flat: '45', code: '45#' });
  assert.equal(parseLine('проспект Гагаріна, буд. 12-А').number, '12-А');
  assert.equal(parseLine('ул. Шевченко, д. 5/2, кв. 10').number, '5/2');
  assert.equal(parseLine('Миру 50, 3 поверх').extras.floor, '3');
});

test('splitAddresses keeps only lines that look like addresses', () => {
  const t = 'Замовлення #1234\nвул. Миру, 50\nтел 0671234567\nпр. Металургів 21; Соборна 3';
  assert.deepEqual(splitAddresses(t), ['вул. Миру, 50, тел 0671234567', 'пр. Металургів 21', 'Соборна 3']);
});

test('bestOrder visits points along a line in order', () => {
  const pts = [5, 1, 4, 2, 3].map((k) => ({ lon: 33 + k * 0.01, lat: 47.9 }));
  const order = bestOrder(pts, { lon: 33, lat: 47.9 });
  assert.deepEqual(order.map((i) => pts[i].lon), [1, 2, 3, 4, 5].map((k) => 33 + k * 0.01));
});

test('timeline adds the time at each door', () => {
  const t0 = new Date('2026-12-16T10:00:00Z');
  const tl = timeline([1000, 1000], t0, 6, 5);
  assert.equal(tl[0].eta.getTime() - t0.getTime(), 10 * 60000);
  assert.equal(tl[1].eta.getTime() - t0.getTime(), 25 * 60000);
});

test('nextTurn finds a right turn', () => {
  const c = [[33, 47.9], [33, 47.901], [33.0015, 47.901]];
  const t = nextTurn(c);
  assert.equal(t.turn, 'right');
  assert.ok(Math.abs(t.m - 111) < 5);
  const r = remaining(c, { lon: 33.00001, lat: 47.9005 });
  assert.ok(r.off < 5);
});

const DATA = process.env.PORIH_DATA;
test('finds a real building and routes along the streets', { skip: !DATA }, async () => {
  const fetchImpl = async (url) => {
    const path = DATA + url.replace('https://vkardin.github.io/koly/v1/', '/');
    try { const body = await readFile(path, 'utf8'); return { ok: true, status: 200, text: async () => body }; } catch { return { ok: false, status: 404, text: async () => '' }; }
  };
  const e = createEngine({ fetchImpl });
  const g = await e.geocode('проспект Миру 50', 'Кривий Ріг');
  assert.ok(g.house, 'house found');
  assert.equal(g.house.city, 'Кривий Ріг');
  const g2 = await e.geocode('вул. Незабудок 5', 'Кривий Ріг');
  assert.ok(g2.house);
  const r = await e.route(g.house, g2.house);
  console.log('route', Math.round(r.m), 'm, along streets:', r.street, 'straight', Math.round(meters(g.house, g2.house)));
  assert.ok(r.m >= meters(g.house, g2.house));
  await e.loadSchedules();
  console.log('state now', e.houseState(g.house, new Date()), g.house.groups);
});

test('parseLine drops list numbers and order labels', () => {
  assert.equal(parseLine("Замовлення 1: проспект Миру 50, під'їзд 3").name, 'проспект Миру');
  assert.equal(parseLine('2) вул. Шевченка 4').name, 'вул. Шевченка');
  assert.equal(parseLine('Order #12: Myru 5').number, '5');
  assert.equal(parseLine('вул. Лісова, 7, Кривий Ріг, Дніпропетровська область, 50000').tail, 'Кривий Ріг');
});

test('parseLine: numbers inside names, letters, flats, phones', () => {
  const at = (t) => { const p = parseLine(t); return [p.name, p.number]; };
  assert.deepEqual(at('вул. 8 Березня 3'), ['вул. 8 Березня', '3']);
  assert.deepEqual(at('5-й Зарічний 12'), ['5-й Зарічний', '12']);
  assert.deepEqual(at('Героев АТО 81 а'), ['Героев АТО', '81а']);
  assert.deepEqual(at('вул. Миру 50, код: 45#'), ['вул. Миру', '50']);
  assert.deepEqual(parseLine('Миру 50 3 подъезд 5 этаж 41 кв домофон 41к1234 тел 067 123-45-67').extras,
    { phone: '+380671234567', code: '41К1234', entrance: '3', floor: '5', flat: '41' });
  assert.notEqual(compactNum('12-3'), compactNum('123'));
  assert.equal(compactNum('50 - А'), compactNum('50a'));
});

test('splitAddresses joins the details written below an address', () => {
  assert.deepEqual(splitAddresses("вул. Миру 50\nпід'їзд 3\nкод 45\nСоборна 3"), ["вул. Миру 50, під'їзд 3, код 45", 'Соборна 3']);
});

test('nextTurn ignores bends without a crossing and the step from the pavement to the street', () => {
  const bend = [[33, 47.9], [33, 47.901], [33.0015, 47.901], [33.0015, 47.902, 1], [33.003, 47.902]];
  const t = nextTurn(bend);
  assert.equal(t.turn, 'right');
  assert.ok(t.m > 300);
  const r = remaining(bend, { lon: 33.0002, lat: 47.9005 });
  assert.ok(nextTurn(r.ahead).m > 250);
});

test('bestOrder is exact for a short list and sane for a long one', () => {
  let seed = 3;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const n of [9, 25]) {
    const pts = Array.from({ length: n }, () => ({ lon: 33 + rnd() * 0.05, lat: 47.9 + rnd() * 0.03 }));
    const start = { lon: 33, lat: 47.9 }, len = (o) => o.reduce((m, i, k) => m + meters(k ? pts[o[k - 1]] : start, pts[i]), 0);
    const order = bestOrder(pts, start);
    assert.deepEqual([...order].sort((a, b) => a - b), pts.map((_, i) => i));
    assert.ok(len(order) <= len(pts.map((_, i) => i)));
  }
});

// A tiny copy of the published data: one tile, two crossing streets, one house in each schedule case.
const NOW = '2026-12-22', noon = new Date('2026-12-22T12:00:00+02:00');
function tiny() {
  const day = (groups) => ({ days: [{ date: NOW, groups }], emergency: { active: false } });
  const files = {
    'index.json': { regions: [{ id: 'dn', area: null }, { id: 'em', area: null }, { id: 'lit', area: null }] },
    'regions/dn.json': day({ 1.1: [{ from: '10:00', to: '14:00', type: 'off' }], 2.1: [] }),
    'regions/em.json': { status: 'no_schedules', days: [], emergency: { active: true } },
    'regions/lit.json': day({ 1.1: [], 2.1: [] }),
    'houses/index.json': { tileSize: 8, q: 1024, qRoads: 256, tiles: { '77_47': 6 }, towns: [['Кривий Ріг', 'dn', 33.39, 47.91, 28000, {}], ['Дніпро', 'dn', 35, 48.4, 48000, {}]] },
    'houses/streets.json': { regions: ['dn'], items: [[0, 'Кривий Ріг', 'проспект Миру', ['77_47']], [0, 'Дніпро', 'вулиця Миру', ['88_41']]] },
    'houses/77_47.json': { tile: [77, 47], in: ['dn', 'lit'], ri: [0, 0, 0, 0, 1], regions: ['dn', 'em'], groups: [[0, '1.1'], [0, '9.9'], [1, '1.1']], cities: ['Кривий Ріг'], streets: ['проспект Миру'],
      x: [1000, 100, 100, 100, 100], y: [1000, 0, 0, 0, 0], g: [0, 1, 2, -1, -1], c: [0, 0, 0, 0, 0], s: [0, 0, 0, 0, 0], n: ['50', '52', '54', '56', '58'],
      // A long straight street and two that cross it away from its points.
      roads: [[2, 100, 300, 800, 0], [3, 300, 100, 0, 400], [3, 600, 100, 0, 400]] },
  };
  const fetchImpl = async (u) => { const f = files[u.replace('https://vkardin.github.io/koly/v1/', '')]; return { ok: !!f, status: f ? 200 : 404, text: async () => JSON.stringify(f) }; };
  return createEngine({ fetchImpl });
}

test('an address is never sent to another town', async () => {
  const e = tiny();
  assert.equal((await e.geocode('ул. Мира 50', 'Кривой Рог')).house.street, 'проспект Миру');
  assert.equal((await e.geocode('Кривий Ріг, Миру 50', 'Дніпро').catch(() => ({ house: {} }))).house.city, 'Кривий Ріг');
  const near = await e.geocode('Миру 51', 'Кривий Ріг');
  assert.equal(near.house, null); // no number near it on its side of the street
  const by = await e.geocode('Миру 60', 'Кривий Ріг');
  assert.deepEqual([by.house.number, by.house.by], ['60', '58']);
});

test('power is on only when the schedule says so', async () => {
  const e = tiny();
  await e.loadSchedules();
  const state = async (n) => e.houseState((await e.geocode('Миру ' + n, 'Кривий Ріг')).house, noon);
  assert.equal(await state(50), 'off');
  assert.equal(await state(52), 'unknown'); // the group was renumbered away
  assert.equal(await state(54), 'unknown'); // emergency outages
  assert.equal(await state(56), 'unknown'); // no group, and the region is not all on
  assert.equal(await state(58), 'on'); // no group, but nobody in the region is off
});

test('the way turns at crossings between the points of a street', async () => {
  const e = tiny();
  await e.loadIndex();
  const at = (x, y) => { const K = 82, C = Math.cos(48.4 * Math.PI / 180), u = 77 * 8 + x / 256, v = 47 * 8 + y / 256; return { lon: u / (C * K) + 22, lat: 52.5 - v / K }; };
  const a = at(300, 120), b = at(600, 480), r = await e.route(a, b, 'walk');
  assert.ok(r.street);
  assert.ok(Math.abs(r.m / (meters(a, at(300, 300)) + meters(at(300, 300), at(600, 300)) + meters(at(600, 300), b)) - 1) < 0.02, String(r.m));
  assert.equal(nextTurn(r.coords).turn, 'left');
});
