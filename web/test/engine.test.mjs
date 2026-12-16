// Run: node --test web/test/  (uses a local copy of the «Коли Є» data when PORIH_DATA is set)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseLine, splitAddresses, bestOrder, timeline, nextTurn, remaining, meters, createEngine } from '../engine.js';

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
  assert.deepEqual(splitAddresses(t), ['вул. Миру, 50', 'пр. Металургів 21', 'Соборна 3']);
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
    try { const body = await readFile(path, 'utf8'); return { ok: true, status: 200, json: async () => JSON.parse(body) }; } catch { return { ok: false, status: 404, json: async () => ({}) }; }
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
  assert.equal(parseLine('м. Кривий Ріг, вул. Лісова 7').name, 'вул. Лісова');
});
