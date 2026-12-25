// Поріг: the courier's day on one screen. The map with the way, the next door, and the list.
import { createEngine, parseLine, splitAddresses, timeline, nextTurn, remaining, lengthM, meters, bearing, clock, kyivNow, hm, SPEEDS } from './engine.js';
import { doorOfFlat, ranges } from './streets.js';
import { createMap, LOOKS } from './mapview.js';
import { axes, houseKey, rangeOf, refNo, walked } from './doors.js';
import { createWork, dayOf } from './work.js';
import { TEXTS, pickLang } from './i18n.js';

const native = typeof window !== 'undefined' ? window.PorihApp : undefined; // the Android shell, when there is one
const STORE = 'porih-state-v1';
const DOORS = 'porih-doors-v1';
const TRIP = 'porih-trip-v1'; // when the navigation was last on: a restarted app goes on with it

// ---------------------------------------------------------------- state

const saved = (() => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } })();
const state = {
  stops: saved.stops || [],
  sorted: saved.sorted !== false,
  settings: { by: 'bike', stopMin: 3, city: '', radius: 35, lang: '', look: 'auto', voice: true, light: true, alerts: true, share: true, fee: '', fuel: '', fuelPrice: '', ...(saved.settings || {}) },
};
if (state.settings.look === '3d') { state.settings.look = 'full'; state.settings.three = true; } // before 1.1 the volume was a look of its own
let doors = (() => { try { return JSON.parse(localStorage.getItem(DOORS)) || {}; } catch { return {}; } })();
const T = TEXTS[pickLang(state.settings.lang)];
document.documentElement.lang = pickLang(state.settings.lang);

function save() {
  try { localStorage.setItem(STORE, JSON.stringify({ stops: state.stops, sorted: state.sorted, settings: state.settings })); } catch { /* storage full: keep going */ }
}
const doorKey = (s) => [s.city, s.street, s.number].join('|').toLowerCase();
function rememberDoor(s) {
  // The code, the entrance and the note belong to the building; the flat, floor and phone to one order.
  const { entrance, code, note } = s.extras || {};
  const e = clean({ entrance, code, note });
  if (Object.keys(e).length) { doors[doorKey(s)] = e; try { localStorage.setItem(DOORS, JSON.stringify(doors)); } catch { /* full */ } }
}

const engine = createEngine();
const work = createWork();
const uid = () => Math.random().toString(36).slice(2, 10);
const addrOf = (s) => [s.street, s.number].filter(Boolean).join(', ');

// ---------------------------------------------------------------- dom helpers

function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'html') e.innerHTML = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return e;
}
const ICON = {
  undo: '<path d="M8 6 4 10l4 4M4 10h10a5 5 0 0 1 0 10h-3"/>',
  walk: '<circle cx="13" cy="4.5" r="1.8"/><path d="m10 21 2.500-6-2-3 1-4.500 3.500 2.500 3 1M12.500 15l3 6M11.500 7.500 8 10v3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  paste: '<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4h6v3H9zM9 12h6M9 16h4"/>',
  back: '<path d="M15 5 8 12l7 7"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5zM3.500 12.500 12 17l8.500-4.500M3.500 16.500 12 21l8.500-4.500"/>',
  clock: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7v5l3.500 2"/>',
  bubble: '<path d="M4 5h16v11H10l-4 4v-4H4z"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.500"/>',
  fail: '<circle cx="12" cy="12" r="8.500"/><path d="m9 9 6 6M15 9l-6 6"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3"/>',
  door: '<path d="M7 20V6a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v14M4 20h16M14 12v1"/>',
  wallet: '<rect x="3.500" y="6" width="17" height="13" rx="2.500"/><path d="M15 12.500h2M3.500 9.500h17"/>',
  shield: '<path d="M12 3l7 3v5c0 5-3 8.500-7 10-4-1.500-7-5-7-10V6z"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  locate: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  maps: '<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  phone: '<path d="M6.5 3.5h3l1.5 4.5-2 1.5a12 12 0 0 0 5.5 5.5l1.5-2 4.5 1.5v3a2 2 0 0 1-2.2 2A17 17 0 0 1 4.5 5.7a2 2 0 0 1 2-2.2z"/>',
  skip: '<path d="M5 6l8 6-8 6zM18 6v12"/>',
  sort: '<circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M8.5 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.5"/>',
  stopNav: '<rect x="7" y="7" width="10" height="10" rx="2"/>',
  left: '<path d="M14 19V11a3 3 0 0 0-3-3H5m4-4L5 8l4 4"/>',
  right: '<path d="M10 19V11a3 3 0 0 1 3-3h6m-4-4 4 4-4 4"/>',
  sharpLeft: '<path d="M17 19V9.5A3.5 3.5 0 0 0 10.5 8L6 14m0-5v5h5"/>',
  sharpRight: '<path d="M7 19V9.5A3.5 3.5 0 0 1 13.5 8L18 14m0-5v5h-5"/>',
  straight: '<path d="M12 20V5m-5 5 5-5 5 5"/>',
  arrive: '<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
};
const icon = (name, size = 22) => {
  const s = h('span', { class: 'ic', 'aria-hidden': 'true' });
  s.innerHTML = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON[name]}</svg>`;
  return s;
};

let toastTimer = 0;
/** A short message above the buttons; with an action ("Undo") it stays longer. */
function toast(text, action, fn) {
  const el = document.querySelector('.toast');
  const hide = () => el.classList.remove('is-on');
  el.replaceChildren(h('span', null, text));
  if (action) el.append(h('button', { type: 'button', onclick: () => { hide(); fn(); } }, action));
  el.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hide, action ? 7000 : 2600);
}
/** Changes the route in a way that can be taken back. */
function undoable(text, fn) {
  const before = JSON.stringify(state.stops), sorted = state.sorted;
  fn();
  toast(text, T.undoShort, () => { state.stops = JSON.parse(before); state.sorted = sorted; resetLeg(); changed(); });
}

// ---------------------------------------------------------------- layout

// Everything to press is at the bottom, under the thumb; the top only tells the next turn.
const app = document.getElementById('app');
const mapEl = h('div', { class: 'map', id: 'map' });
const banner = h('div', { class: 'banner', hidden: true, role: 'status', 'aria-live': 'polite' });
const follow = h('button', { class: 'fab follow', type: 'button', 'aria-label': T.whereAmI, title: T.whereAmI, onclick: () => locateMe() }, icon('locate'));
const sheet = h('section', { class: 'sheet', 'aria-label': T.appName });
const handle = h('button', { class: 'handle', type: 'button', 'aria-label': T.list });
const sheetBody = h('div', { class: 'sheet-body' });
const dock = h('div', { class: 'dock' });
const lookBtn = h('button', { class: 'fab', type: 'button', 'aria-label': T.looks, title: T.looks, onclick: () => openLooks() }, icon('layers'));
const timeBtn = h('button', { class: 'fab', type: 'button', 'aria-label': T.timeOnMap, title: T.timeOnMap, onclick: () => toggleTime() }, icon('clock'));
const tools = h('div', { class: 'tools' }, lookBtn, timeBtn, follow);
const siren = h('button', { class: 'siren', type: 'button', hidden: true, onclick: () => openShelter() });
const timeBar = h('div', { class: 'timebar', hidden: true });
sheet.append(handle, sheetBody, dock);
const layer = h('div', { class: 'layer', hidden: true });
app.append(mapEl, h('div', { class: 'top' }, siren, banner), timeBar, tools, sheet, layer, h('div', { class: 'toast', role: 'status', 'aria-live': 'polite' }));
const measure = () => document.documentElement.style.setProperty('--sheet-h', sheet.offsetHeight + 'px');
new ResizeObserver(measure).observe(sheet);

function setTall(on) { sheet.classList.toggle('is-tall', on); if (!on) sheetBody.scrollTop = 0; }
// The handle: a tap or a short pull opens and closes the list.
let pullY = null, pulled = false;
handle.addEventListener('pointerdown', (e) => { pullY = e.clientY; pulled = false; handle.setPointerCapture(e.pointerId); });
handle.addEventListener('pointermove', (e) => { if (pullY != null && !pulled && Math.abs(e.clientY - pullY) > 24) { pulled = true; setTall(e.clientY < pullY); } });
handle.addEventListener('pointerup', () => { pullY = null; });
handle.addEventListener('click', () => { if (!pulled) setTall(!sheet.classList.contains('is-tall')); pulled = false; });

// ---------------------------------------------------------------- the map

const ml = window.maplibregl;
let view = null, map = null;
const mapOk = () => view && view.ready;
function makeMap() {
  if (!ml) return;
  try {
    view = createMap(mapEl, ml, { engine, look: state.settings.look, three: state.settings.three, lang: pickLang(state.settings.lang), on: {
      ready: () => { setTimeout(checkMap, 1200); ownChanged(); drawMap(); fitStops(); },
      stop: (id) => { if (!placing) openStop(id); },
      path: (id) => { if (!placing) openPath(id); },
      house: (hs) => { if (!placing) showHouse(hs); },
      empty: () => { if (focus && !placing) closeHouse(); },
      long: (p) => { if (placing) return; if (native && native.vibrate) native.vibrate(20); openHere(p); },
      drag: () => { if (nav.on) setFollowing(false); },
    } });
    map = view.map;
  } catch { view = null; /* no WebGL: the list, the turns and the codes still work */ }
}
makeMap();
let anew = 0;
/** A map that draws nothing is made anew. */
async function checkMap() {
  const v = view;
  if (!mapOk() || document.hidden || !layer.hidden || placing) return;
  if (await v.seen()) { anew = 0; return; }
  if (v !== view || anew > 4) return;
  anew++;
  console.warn('map: nothing is drawn, made anew');
  v.destroy(); mapEl.replaceChildren(); makeMap();
}
setInterval(checkMap, 12000);
const empty = () => ({ type: 'FeatureCollection', features: [] });

function fitStops() {
  if (!mapOk() || nav.on || focus) return;
  const pts = state.stops.filter((s) => !s.done).map((s) => [s.lon, s.lat]);
  if (me) pts.push([me.lon, me.lat]);
  if (!pts.length) return;
  const padding = { top: 60, bottom: sheet.offsetHeight + 40, left: 50, right: 50 };
  if (pts.length === 1) { map.easeTo({ center: pts[0], zoom: 15, padding, duration: 0 }); return; }
  const b = pts.reduce((bb, p) => bb.extend(p), new ml.LngLatBounds(pts[0], pts[0]));
  map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 }); // left over from the navigation view
  map.fitBounds(b, { padding, maxZoom: 16, duration: 0 });
}

// ---------------------------------------------------------------- the plan: order, ways, times, power

let me = null; // { lon, lat, heading, acc }
let plan = { items: [], m: 0, end: null };
let planSeq = 0;
/** Where the way ends: the known door of the stop, else the building. */
const doorPoint = (s) => (s.door && Number.isFinite(s.door.lon) ? { lon: s.door.lon, lat: s.door.lat, facing: s.door.facing ?? -1 } : { lon: s.lon, lat: s.lat, street: s.number ? s.street : '' });
const dueMs = (s) => { if (!s.due) return 0; const [a, b] = s.due.split(':').map(Number); return Date.now() + (a * 60 + b - kyivNow().minute) * 60000; };
const lateBy = (s, eta) => (s.due && eta ? Math.round((eta - dueMs(s)) / 60000) : 0);
async function replan() {
  const seq = ++planSeq;
  const active = state.stops.filter((s) => !s.done);
  const legs = [];
  let from = me;
  for (const s of active) {
    const to = doorPoint(s);
    legs.push(from ? await engine.route(from, to, state.settings.by) : { m: 0, coords: [], street: false });
    from = to;
    if (seq !== planSeq) return;
  }
  const speed = SPEEDS[state.settings.by] || SPEEDS.bike;
  const tl = timeline(legs.map((l) => l.m), new Date(), speed, state.settings.stopMin);
  try { await engine.loadSchedules(); } catch { /* offline: power stays unknown */ }
  if (seq !== planSeq) return;
  plan = {
    items: active.map((s, i) => ({ stop: s, eta: tl[i].eta, m: tl[i].m, leg: legs[i], power: engine.houseState(s, tl[i].eta) })),
    m: tl.length ? tl[tl.length - 1].m : 0,
    end: tl.length ? tl[tl.length - 1].eta : null,
  };
  render();
  drawMap();
  if (nav.on) steer().then(drawMap); else tell();
}
const nextStop = () => state.stops.find((s) => !s.done);
const planOf = (s) => plan.items.find((p) => p.stop.id === s.id);

function drawMap() {
  if (!mapOk()) return;
  const { feat, point } = view, fc = (features) => ({ type: 'FeatureCollection', features });
  const active = state.stops.filter((s) => !s.done);
  const feats = state.stops.map((s) => {
    const p = planOf(s);
    return feat(point(doorPoint(s)), { id: s.id, n: s.done ? '✓' : s.kind === 'pickup' ? '↑' : String(active.indexOf(s) + 1), p: s.done ? 'done' : p ? p.power : 'unknown', next: active[0] === s });
  }).sort((a, b) => (b.properties.p === 'done') - (a.properties.p === 'done'));
  view.put('stops', fc(feats));
  const line = [];
  plan.items.forEach((p, i) => { if (i === 0 && nav.on) return; if (p.leg && p.leg.coords.length) line.push(...p.leg.coords); });
  const way = (c) => (c && c.length > 1 ? feat({ type: 'LineString', coordinates: c }, {}) : empty());
  view.put('route', way(line));
  view.put('nav', way(nav.on ? nav.ahead : null));
  view.put('me', me ? fc([feat(point(me), { lost: !!nav.lost })]) : empty());
}

// ---------------------------------------------------------------- the sheet: next door and the list

/** The address as the plate on the wall: the street, and the number large. */
const plateOf = (s, tag, attrs, before) => h(tag, { ...attrs, class: 'plate' }, before ? h('span', { class: 'plate-kind' }, before) : null, h('span', { class: 'plate-street' }, s.street || s.number || ''), s.street && s.number ? h('span', { class: 'plate-n' + (String(s.number).length > 4 ? ' is-long' : '') }, String(s.number)) : null);
/** A code as the keys to press; a long one with words in it stays plain text. */
const keysOf = (code) => { const c = String(code).trim(); return c.length <= 10 && !/\s/.test(c) ? h('span', { class: 'keys', role: 'img', 'aria-label': c }, [...c].map((x) => h('i', { 'aria-hidden': 'true' }, x))) : h('b', null, c); };
const powerText = (p) => (T.power[p] || T.power.unknown);
function doorChips(s, big) {
  const e = s.extras || {};
  const wrap = h('div', { class: big ? 'door door-big' : 'door' });
  if (e.code) wrap.append(h('span', { class: 'chip chip-code' }, h('small', null, T.codeShort), keysOf(e.code)));
  const g = s.guess || {};
  if (!e.entrance && g.ref && !g.sure && s.id && !s.done) wrap.append(h('button', { class: 'chip chip-guess', type: 'button', 'aria-label': T.entrancePick, onclick: () => pickEntrance(s) }, h('small', null, T.entranceShort), h('b', null, '≈ ' + g.ref), icon('edit', 16)));
  else if (e.entrance || g.ref) wrap.append(h('span', { class: 'chip' }, h('small', null, T.entranceShort), h('b', null, e.entrance || g.ref)));
  if (!e.floor && g.floor) wrap.append(h('span', { class: 'chip' }, h('small', null, T.floorShort), h('b', null, '≈ ' + g.floor)));
  if (e.floor) wrap.append(h('span', { class: 'chip' }, h('small', null, T.floorShort), h('b', null, e.floor)));
  if (e.flat) wrap.append(h('span', { class: 'chip' }, h('small', null, T.flatShort), h('b', null, e.flat)));
  if (s.sum || s.pay) wrap.append(h('span', { class: 'chip chip-sum' }, h('small', null, T.pays[s.pay] || T.sum), s.sum ? h('b', null, T.uah(s.sum)) : null));
  if (big && s.pay === 'cash' && Number(s.sum) > 0) { const bill = [100, 200, 500, 1000, 2000, 5000].find((x) => x > s.sum); if (bill) wrap.append(h('span', { class: 'chip' }, h('small', null, T.changeFrom(bill)), h('b', null, T.uah(bill - s.sum)))); }
  if (e.note) wrap.append(h('p', { class: 'door-note' }, e.note));
  return wrap.children.length ? wrap : null;
}

/** "світло є до 14:00": the state on arrival and how long it lasts. */
function powerLine(s, p) {
  if (!p) return powerText('unknown');
  const next = engine.nextChange(s, p.eta);
  return powerText(p.power) + (next ? ' ' + T.until(clock(next)) : '');
}
function nextMeta(s, p) {
  const left = nav.on && nav.left != null ? nav.left : p && p.leg ? p.leg.m : 0;
  const speed = SPEEDS[state.settings.by] || SPEEDS.bike;
  const eta = nav.on && nav.left != null ? new Date(Date.now() + left / 1000 / speed * 3600000) : p && p.eta;
  return [left ? T.km(left) : null, eta ? T.at(clock(eta)) : null, s.city !== state.settings.city ? s.city : null].filter(Boolean).join(' · ');
}
const callLink = (s, cls, ...kids) => h('a', { class: cls, href: 'tel:' + s.extras.phone, 'aria-label': T.call, title: T.call }, ...kids);

function nextCard() {
  const s = nextStop();
  if (!s) return null;
  const p = planOf(s), power = p ? p.power : 'unknown', here = nav.on && nav.arrived;
  const card = h('article', { class: 'next' + (here ? ' is-here' : ''), 'data-power': power });
  card.append(
    plateOf(s, 'button', { type: 'button', 'aria-label': `${addrOf(s)}. ${T.edit}`, onclick: () => openStop(s.id) }, s.kind === 'pickup' ? T.pickupNext : null),
    h('div', { class: 'way' }, h('p', { class: 'meta' }, here ? T.arrived : nextMeta(s, p)), h('button', { class: 'icon-btn', type: 'button', 'aria-label': T.edit, onclick: () => openStop(s.id) }, icon('edit', 20))));
  if (nav.on && nav.lost && !here) card.append(h('div', { class: 'lost' }, h('p', null, T.lostText), h('button', { class: 'btn btn-quiet', type: 'button', onclick: passedTurn }, T.passedTurn)));
  const late = p && s.due ? lateBy(s, p.eta) : 0;
  if (s.due || s.urgent || s.kind === 'pickup') card.append(h('div', { class: 'tags' }, s.kind === 'pickup' ? h('span', { class: 'tag' }, T.pickup) : null, s.urgent ? h('span', { class: 'tag tag-hot' }, T.urgent) : null,
    s.due ? h('span', { class: 'tag' + (late > 0 ? ' tag-hot' : '') }, T.dueTag(s.due) + (late > 0 ? ' · ' + T.late(late) : '')) : null));
  if (s.by) card.append(h('p', { class: 'warn' }, T.approx(s.by)));
  const chips = doorChips(s, here);
  if (chips) card.append(chips);
  if (here) card.append(h('div', { class: 'quick' }, quick('bubble', T.message, () => openMessages(s)), quick('camera', T.photo, () => takePhoto(s)), quick('fail', T.failed, () => openFailed(s))));
  if (!(here && power === 'off')) card.append(h('p', { class: 'power' }, h('i', { class: 'dot', 'aria-hidden': 'true' }), powerLine(s, p)));
  if (power === 'off') card.append(h('p', { class: 'warn' }, here ? T.powerWarnHere : T.powerWarn));
  else if (p && !here && power === 'on') { const n = engine.nextChange(s, p.eta); if (n && n - p.eta < 25 * 60000) card.append(h('p', { class: 'warn' }, T.soonDark(clock(n)))); }
  return card;
}

const quick = (name, label, fn) => h('button', { class: 'quick-btn', type: 'button', onclick: fn }, icon(name, 22), label);
/** The buttons under the thumb: what the courier does next is always the wide one. */
function renderDock() {
  const s = nextStop();
  const small = (name, label, fn, attrs) => h('button', { class: 'dock-btn', type: 'button', onclick: fn, ...attrs }, icon(name, 24), h('span', null, label));
  const kids = [];
  if (placing) {
    if (placing.kind === 'walk') {
      const n = placing.taps.length;
      kids.push(n ? small('undo', T.undo, () => { placing.taps.pop(); showWalk(); }) : small('close', T.cancel, () => endPlacing()), h('button', { class: 'btn btn-primary', type: 'button', onclick: walkTap }, icon('door', 24), T.walkHere(placing.first + n)),
        n ? small('check', T.ready, finishWalk) : h('span'));
    } else if (placing.kind === 'path') {
      const n = placing.pts.length;
      kids.push(n ? small('undo', T.undo, () => { placing.pts.pop(); drawPath(); }) : small('close', T.cancel, () => endPlacing()), h('button', { class: 'btn btn-primary', type: 'button', onclick: pathPoint }, icon('plus', 24), T.pathPoint),
        n > 1 ? small('check', T.ready, savePath) : h('span'));
    } else kids.push(small('close', T.cancel, () => endPlacing()), h('button', { class: 'btn btn-primary', type: 'button', onclick: placeHere }, icon('check', 24), T.placeHere), h('span'));
  } else if (focus) {
    kids.push(small('close', T.close, closeHouse), h('button', { class: 'btn btn-primary', type: 'button', onclick: () => addFocus(false) }, icon('plus', 24), T.toRoute), small('straight', T.goNow, () => addFocus(true)));
  } else if (!state.stops.length) {
    kids.push(small('paste', T.pasteShort, () => openAdd('paste')),
      h('button', { class: 'btn btn-primary', type: 'button', onclick: () => openAdd() }, icon('plus', 24), T.add),
      small('gear', T.settingsShort, openSettings));
  } else if (nav.on && s) {
    kids.push(state.stops.filter((x) => !x.done).length > 1 ? small('skip', T.skipShort, () => skip(s.id)) : small('stopNav', T.stop, stopNav),
      h('button', { class: 'btn btn-primary btn-done', type: 'button', onclick: () => markDone(s.id) }, icon('check', 24), T.delivered));
    kids.push(s.extras && s.extras.phone ? callLink(s, 'dock-btn', icon('phone', 24), h('span', null, T.callShort)) : small('more', T.more, (e) => openMenu(e.currentTarget), { 'aria-haspopup': 'menu' }));
  } else {
    kids.push(small('plus', T.addShort, () => openAdd()),
      s ? h('button', { class: 'btn btn-primary', type: 'button', onclick: startNav }, T.start)
        : h('button', { class: 'btn btn-primary', type: 'button', onclick: () => undoable(T.cleared, () => { state.stops = []; changed(); }) }, T.newRoute),
      small('more', T.more, (e) => openMenu(e.currentTarget), { 'aria-haspopup': 'menu' }));
  }
  // Same buttons as before: leave them, so a tap in progress is not lost to the half-minute refresh.
  const sig = kids.map((k) => k.textContent + (k.href || '')).join('|') + (s ? s.id : '') + (focus ? doorKey(focus.hs) + focus.flat : '') + !!placing + (placing && placing.pts ? placing.pts.length : placing && placing.taps ? 'w' + placing.taps.length : '');
  if (dock.dataset.sig === sig) return;
  dock.dataset.sig = sig;
  dock.replaceChildren(...kids);
}

function render() {
  renderDock();
  if (placing) { sheetBody.replaceChildren(h('div', { class: 'empty' }, h('h2', null, placing.kind === 'walk' ? addrOf(placing.hs) : placing.kind === 'path' ? T.addPath : T.placeTitle), h('p', null, placing.kind === 'walk' ? T.walkText(placing.taps.length) : placing.kind === 'path' ? T.pathText(placing.pts.length) : T.placeText))); return; }
  if (focus) { if (!sheetBody.contains(document.activeElement) || document.activeElement.tagName !== 'INPUT') sheetBody.replaceChildren(houseCard()); return; }
  const all = state.stops, active = all.filter((s) => !s.done), done = all.length - active.length;
  const out = [];
  if (!all.length) {
    out.push(h('div', { class: 'empty' }, h('h2', null, T.emptyTitle), h('p', null, T.emptyText), todayLine()));
  } else {
    const nc = nextCard();
    if (nc) out.push(nc); else out.push(h('div', { class: 'empty' }, h('h2', null, T.allDone), h('p', null, T.doneCount(done, all.length)), todayLine()));
    if (nc) {
      const sum = [T.stops(active.length), plan.m ? T.km(plan.m) : null, plan.end ? T.finish(clock(plan.end)) : null].filter(Boolean);
      out.push(h('div', { class: 'summary' },
        h('div', null, ...sum.map((x) => h('b', null, x)), done ? h('span', null, T.doneCount(done, all.length)) : null),
        nav.on ? h('button', { class: 'pill', type: 'button', onclick: stopNav }, icon('stopNav', 20), T.stop)
          : !state.sorted && active.length > 2 ? h('button', { class: 'pill', type: 'button', onclick: optimize }, icon('sort', 20), T.optimizeShort) : null));
    }
    const list = h('ol', { class: 'list' });
    active.slice(1).forEach((s, i) => list.append(row(s, i + 2)));
    all.filter((s) => s.done).forEach((s) => list.append(row(s, null)));
    if (list.children.length) out.push(list);
  }
  sheetBody.replaceChildren(...out);
}

function row(s, n) {
  const p = planOf(s);
  const li = h('li', { class: 'row' + (s.done ? ' is-done' : ''), 'data-power': s.done ? 'done' : p ? p.power : 'unknown' });
  const e = s.extras || {};
  const bits = s.done ? [s.why ? `${T.failed}: ${T.whys[s.why] || s.why}` : s.kind === 'pickup' ? T.taken : T.delivered] : [s.kind === 'pickup' ? T.pickup : null, p && p.eta ? T.at(clock(p.eta)) : null, p && s.due && lateBy(s, p.eta) > 0 ? T.late(lateBy(s, p.eta)) : s.due ? T.dueTag(s.due) : null, p ? powerText(p.power) : null, s.by ? '≈ ' + s.by : null, e.entrance ? `${T.entranceShort} ${e.entrance}` : null, e.code ? `${T.codeShort} ${e.code}` : null];
  li.append(
    h('span', { class: 'n', 'aria-hidden': 'true' }, s.done ? icon('check', 16) : String(n)),
    h('button', { class: 'row-main', type: 'button', onclick: () => openStop(s.id) }, h('b', null, addrOf(s)), h('span', null, bits.filter(Boolean).join(' · '))),
  );
  const tools = h('span', { class: 'row-tools' });
  if (s.done) tools.append(h('button', { class: 'icon-btn', type: 'button', 'aria-label': T.undo, title: T.undo, onclick: () => { s.done = false; delete s.why; work.undo(s.id); const i = state.stops.indexOf(s); state.stops.splice(i, 1); const at = state.stops.findIndex((x) => x.done); state.stops.splice(at < 0 ? state.stops.length : at, 0, s); resetLeg(); changed(); } }, icon('back', 18)));
  else tools.append(h('button', { class: 'icon-btn', type: 'button', 'aria-label': T.moveUp, title: T.moveUp, onclick: () => moveUp(s.id) }, icon('up', 18)));
  li.append(tools);
  return li;
}

function changed() { save(); render(); replan(); }
/** The next stop may be another one now: the way to it is found again. */
function resetLeg() { nav.leg = null; nav.said = ''; nav.at = 0; nav.left = null; nav.ahead = null; nav.arrived = false; nav.buzzed = false; nav.turnAt = ''; }
function moveUp(id) {
  const i = state.stops.findIndex((s) => s.id === id);
  // Up past done stops too: only the order of what is left matters.
  let j = i - 1;
  while (j >= 0 && state.stops[j].done) j--;
  if (j < 0) return;
  const [s] = state.stops.splice(i, 1);
  state.stops.splice(j, 0, s);
  if (nextStop() === s) resetLeg();
  changed();
}
function markDone(id, why) {
  const s = state.stops.find((x) => x.id === id);
  if (!s) return;
  rememberDoor(s);
  if (!why) learnDoor(s, me);
  if (native && native.vibrate) native.vibrate(30);
  const before = JSON.stringify(state.stops), sorted = state.sorted;
  s.done = true;
  if (why) s.why = why;
  // Done stops go to the end, in the order they were done.
  state.stops.splice(state.stops.indexOf(s), 1);
  state.stops.push(s);
  work.done(s, why ? { why } : {});
  resetLeg();
  if (!nextStop()) stopNav();
  changed();
  const undo = () => { state.stops = JSON.parse(before); state.sorted = sorted; work.undo(id); resetLeg(); changed(); };
  toast(`${why ? T.failed : s.kind === 'pickup' ? T.taken : T.delivered}: ${addrOf(s)}`, T.undoShort, undo);
}
function skip(id) {
  undoable(T.skipped, () => {
    const s = state.stops.splice(state.stops.findIndex((x) => x.id === id), 1)[0];
    const lastActive = state.stops.map((x) => !x.done).lastIndexOf(true);
    state.stops.splice(lastActive + 1, 0, s);
    resetLeg();
    changed();
  });
}
let sorting = false;
async function optimize() {
  if (sorting) return;
  sorting = true;
  const active = state.stops.filter((s) => !s.done), was = active.map((s) => s.id).join();
  let order = null;
  try { order = await engine.order(active.map((s) => ({ ...s, ...doorPoint(s), due: dueMs(s) })), me, { by: state.settings.by, stopMin: state.settings.stopMin, light: state.settings.light }); } finally { sorting = false; }
  // The list changed while the ways were counted: this order is for another list.
  if (!order || state.stops.filter((s) => !s.done).map((s) => s.id).join() !== was) return;
  undoable(T.optimized, () => {
    state.stops = [...order.map((i) => active[i]), ...state.stops.filter((s) => s.done)];
    state.sorted = true;
    if (nextStop() !== active[0]) resetLeg();
    changed();
    fitStops();
  });
}

function openMenu(anchor) {
  const close = () => { menu.remove(); document.removeEventListener('pointerdown', outside, true); };
  const outside = (e) => { if (!menu.contains(e.target)) close(); };
  const item = (text, fn) => h('button', { type: 'button', role: 'menuitem', onclick: () => { close(); fn(); } }, text);
  const active = state.stops.filter((x) => !x.done);
  const menu = h('div', { class: 'menu', role: 'menu' },
    active.length > 1 ? item(T.clearAll, () => undoable(T.cleared, () => { stopNav(); state.stops = []; changed(); })) : null,
    active.length < state.stops.length ? item(T.clearDone, () => undoable(T.clearDone, () => { state.stops = state.stops.filter((x) => !x.done); changed(); })) : null,
    item(T.settings, openSettings),
    item(T.shift, () => openShift()),
    item(T.paste, () => openAdd('paste')),
    nav.on ? item(T.add, () => openAdd()) : null,
    mapOk() ? item(T.addPath, startPath) : null,
    active.length > 2 ? item(T.optimize, optimize) : null,
    nav.on ? item(T.stopNav, stopNav) : null);
  // Opens upwards from the button, next to the thumb.
  const r = anchor.getBoundingClientRect();
  menu.style.bottom = (innerHeight - r.top + 10) + 'px';
  menu.style.right = (innerWidth - r.right) + 'px';
  document.body.append(menu);
  setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
  menu.querySelector('button').focus();
}

// ---------------------------------------------------------------- adding addresses

const ORDER = ['due', 'sum', 'pay'];
function addHouse(house, extras, raw, first) {
  const k = doorKey(house), x = { ...(doors[k] || {}), ...clean(extras) }, order = {};
  for (const f of ORDER) { if (x[f]) order[f] = x[f]; delete x[f]; }
  // Two orders to one building are fine; the same flat twice is a mistake.
  if (state.stops.some((s) => !s.done && doorKey(s) === k && (s.extras.flat || '') === (x.flat || ''))) { toast(T.alreadyIn); return false; }
  const s = { id: uid(), lon: house.lon, lat: house.lat, city: house.city, street: house.street, number: house.number,
    region: house.region, groups: house.groups, est: house.est, home: house.home, by: house.by, extras: x, done: false, raw: raw || '', ...order };
  if (first) state.stops.unshift(s); else state.stops.push(s);
  state.sorted = false;
  findDoor(s);
  // The first address sets the courier's city, so later searches look there first.
  if (!state.settings.city && house.city) state.settings.city = house.city;
  return true;
}
/** Which door it is: named in the order, or found by the flat. The way then ends at that door. */
async function findDoor(s) {
  const e = s.extras || {};
  let door = null, guess = null;
  try {
    const b = await engine.building(s, work.base().filter((x) => x.kind === 'door' && !x.gone));
    if (e.flat) guess = doorOfFlat(e.flat, b.doors, b.levels, b.total, b.est);
    const ref = e.entrance || (guess && guess.ref);
    door = (ref && b.doors.find((d) => String(parseInt(d.ref, 10)) === String(parseInt(ref, 10)) && !/–/.test(ref))) || (guess && guess.door) || (b.doors.length === 1 ? b.doors[0] : null);
  } catch { return; }
  const was = JSON.stringify([s.door, s.guess]);
  s.door = door ? { lon: door.lon, lat: door.lat, ref: door.ref, facing: door.facing ?? -1 } : null;
  s.guess = guess ? { ref: guess.ref, floor: guess.floor, sure: guess.sure } : null;
  if (JSON.stringify([s.door, s.guess]) !== was) { if (nextStop() === s) resetLeg(); changed(); }
}
/** The number read on the door, when the app only supposed it. */
function pickEntrance(s) {
  const many = Math.max(8, refNo(s.guess && s.guess.ref) + 3);
  panel(`${addrOf(s)}: ${T.entrance.toLowerCase()}`, [h('p', { class: 'hint' }, T.entranceWhy), h('div', { class: 'numbers' }, Array.from({ length: many }, (_, i) => String(i + 1)).map((n) =>
    h('button', { type: 'button', 'aria-pressed': String(s.guess && s.guess.ref === n), onclick: () => { s.extras = { ...s.extras, entrance: n }; goBack(); findDoor(s); changed(); } }, n)))], null);
  layer.querySelector('.panel-body').classList.add('from-bottom');
}
/**
 * A delivery teaches where an entrance is: the phone is by the door, the number is in the order. Without a number
 * it counts only when the place agrees with the entrance worked out for the flat.
 */
async function learnDoor(s, at) {
  if (!at || at.guess || !(at.acc <= 25) || !s.number || s.kind === 'pickup') return;
  try {
    const b = await engine.building(s, doorsAdded()), ax = axes(b.outline), e = s.extras || {}, ref = refNo(e.entrance), flat = parseInt(e.flat, 10) || 0;
    if (!ax) return;
    const known = b.doors.find((d) => refNo(d.ref) === (ref || refNo(s.guess && s.guess.ref)));
    if (known && !known.guess && !known.learned) return;
    const p = ax.uv(at), off = Math.max(Math.abs(p.v) - ax.width / 2, -p.u, p.u - ax.length);
    if (off > 20 || (ax.plain && Math.abs(p.v) < 1)) return;
    const n = b.est ? b.est.count : 0, w = n ? ax.length / n : 0, u = Math.max(1, Math.min(ax.length - 1, w ? (Math.min(n - 1, Math.max(0, Math.floor(p.u / w))) + 0.5) * w : p.u));
    if (!ref) {
      if (!known || !known.guess || !(at.acc <= 15) || meters(known, at) > Math.max(12, w * 0.6)) return;
      work.see(houseKey(s), refNo(known.ref), known, flat, rangeOf, b.levels);
    } else work.see(houseKey(s), ref, known && known.guess && meters(known, at) < 25 ? known : ax.plain ? ax.wall(u, p.v) : { lon: at.lon, lat: at.lat, facing: -1 }, flat, rangeOf, b.levels);
    ownChanged(); sendBase();
  } catch { /* no data of the building: nothing is learnt */ }
}
const clean = (e) => Object.fromEntries(Object.entries(e || {}).filter(([, v]) => v));

const goBack = () => { if (!layer.hidden) history.back(); };
let onClose = null;
/** A full-screen page. Its buttons are in the foot: `foot` nodes beside the back button. */
function panel(title, body, foot, closed) {
  document.querySelector('.toast').classList.remove('is-on');
  layer.replaceChildren(h('div', { class: 'panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('header', { class: 'panel-head' }, h('h2', null, title)),
    h('div', { class: 'panel-body' }, body),
    h('footer', { class: 'panel-foot' }, h('button', { class: 'dock-btn', type: 'button', onclick: goBack }, icon('back', 24), h('span', null, T.back)), foot)));
  if (layer.hidden) history.pushState({ panel: true }, '');
  layer.hidden = false;
  onClose = closed || null;
}
// The WebView drops the picture of a map that was covered or in the background and does not ask for a new one.
const redraw = () => { for (const ms of [0, 120, 500]) setTimeout(() => { if (view) view.map.triggerRepaint(); }, ms); setTimeout(checkMap, 900); };
document.addEventListener('visibilitychange', () => { if (!document.hidden) redraw(); });
window.addEventListener('resize', redraw);
function closePanel() {
  if (layer.hidden) return;
  layer.hidden = true;
  redraw();
  layer.replaceChildren();
  const fn = onClose;
  onClose = null;
  if (fn) fn();
}
addEventListener('popstate', closePanel);

const cityOf = (hs) => (hs.city && hs.city !== state.settings.city ? hs.city : '');
function openAdd(mode) {
  const single = mode !== 'paste';
  let seq = 0, timer = 0;
  const out = h('div', { class: 'found' });
  const note = (text) => h('p', { class: 'hint' }, text);

  if (single) {
    const input = h('input', { type: 'text', class: 'field-input', placeholder: T.searchPlaceholder, autocomplete: 'off', autocapitalize: 'words', enterkeyhint: 'go', 'aria-label': T.searchPlaceholder });
    let added = 0;
    const hint = () => out.replaceChildren(note(added ? T.addedCount(added) : T.searchHint));
    const run = async () => {
      const q = input.value.trim(), my = ++seq;
      if (q.length < 3) { hint(); return; }
      let found = [];
      try { found = await engine.search(q, state.settings.city, me); } catch { if (my === seq) out.replaceChildren(note(T.offline)); return; }
      if (my !== seq) return;
      if (!found.length) { out.replaceChildren(note(T.searchNone)); return; }
      const list = h('ul', { class: 'results' });
      // The best match first in the page and lowest on the screen, next to the keyboard.
      for (const f of found) {
        const pick = () => {
          if (f.house) {
            if (addHouse(f.house, f.extras, q)) { added++; changed(); fitStops(); toast(`${T.added}: ${addrOf(f.house)}`); input.value = ''; hint(); }
          } else if (!f.number) { input.value = f.street + ' '; run(); }
          input.focus();
        };
        const sub = [f.city, !f.number ? T.noNumber : !f.house ? T.notFoundHouse : f.house.by ? T.approx(f.house.by) : null].filter(Boolean).join(' · ');
        list.append(h('li', null, h('button', { class: 'res' + (f.house && !f.house.by ? '' : ' is-street'), type: 'button', onclick: pick },
          h('b', null, f.street + (f.number ? ', ' + f.number : '')), h('span', null, sub))));
      }
      out.replaceChildren(list);
    };
    input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 160); });
    input.addEventListener('keydown', async (e) => { if (e.key !== 'Enter') return; clearTimeout(timer); await run(); const f = out.querySelector('.res'); if (f) f.click(); });
    // A pasted list would lose its lines in a one-line field.
    input.addEventListener('paste', (e) => { const text = e.clipboardData.getData('text'); if (/\n/.test(text.trim())) { e.preventDefault(); openList(text); } });
    panel(T.add, out, h('div', { class: 'with-mic' }, input, h('button', { class: 'dock-btn', type: 'button', 'aria-label': T.speak, onclick: async () => { const t = await hear(); if (t) { input.value = t; run(); } } }, icon('mic', 26))));
    layer.querySelector('.panel-body').classList.add('from-bottom');
    hint();
    engine.loadStreets().catch(() => {});
    setTimeout(() => input.focus(), 50);
    return;
  }

  const area = h('textarea', { class: 'field-input area', rows: '5', placeholder: T.pastePlaceholder, 'aria-label': T.paste });
  const go = h('button', { class: 'btn btn-primary', type: 'button' });
  let hits = [];
  const setGo = () => {
    go.textContent = hits.length ? T.addFound(hits.length) : T.pasteNow;
  };
  const recognize = async () => {
    const my = ++seq, lines = splitAddresses(area.value);
    hits = []; setGo();
    if (!lines.length) { out.replaceChildren(area.value.trim() ? note(T.searchNone) : note(T.pasteHint)); return; }
    const list = h('ul', { class: 'parsed-list' });
    out.replaceChildren(list);
    const rows = lines.map((line) => { const li = h('li', null, h('b', null, line), h('span', null, '…')); list.append(li); return li; });
    for (let i = 0; i < lines.length; i++) {
      let g = null, failed = false;
      try { g = await engine.geocode(lines[i], state.settings.city, me); } catch { failed = true; }
      if (my !== seq) return;
      const hs = g && g.house;
      rows[i].classList.toggle('is-miss', !hs || !!hs.by);
      rows[i].lastChild.textContent = failed ? T.offline : hs ? [`${T.found}: ${addrOf(hs)}`, cityOf(hs), hs.by ? T.approx(hs.by) : ''].filter(Boolean).join(', ')
        : T.notFound + (g.elsewhere ? `. ${T.elsewhere(g.elsewhere)}` : g.street ? `. ${T.noSuchNumber(g.street, g.number)}` : '');
      if (hs) { hits.push(g); setGo(); }
    }
  };
  const readClip = async () => {
    let text = '';
    try { text = native && native.readClipboard ? native.readClipboard() : await navigator.clipboard.readText(); } catch { /* not allowed: the box is there */ }
    if (text) { area.value = text; recognize(); } else area.focus();
  };
  go.addEventListener('click', () => {
    if (!hits.length) { readClip(); return; }
    let n = 0;
    for (const g of hits) if (addHouse(g.house, g.extras, g.raw)) n++;
    goBack(); changed(); fitStops();
    if (n) toast(T.shared(n));
  });
  area.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(recognize, 500); });
  setGo();
  out.append(note(T.pasteHint));
  const fromImage = h('button', { class: 'btn btn-quiet', type: 'button', onclick: async () => {
    if (native && native.pickImage) { const url = await ask('pickImage'); if (url) receiveImage(url); return; }
    const i = h('input', { type: 'file', accept: 'image/*', onchange: () => { if (i.files[0]) receiveImage(URL.createObjectURL(i.files[0])); } }); i.click();
  } }, icon('camera', 20), T.fromImage);
  panel(T.paste, [area, fromImage, out], go);
  fill = (text) => { area.value = text; recognize(); };
  if (mode === 'paste' && !filling) readClip();
}
let fill = () => {}, filling = false;
/** Opens the list page with this text instead of the clipboard. */
function openList(text) { filling = true; openAdd('paste'); filling = false; fill(text); }

/** Text shared to the app from another one (a delivery app, a chat, Maps). */
async function receiveShare(text) {
  const lines = splitAddresses(text);
  toast(T.reading);
  let n = 0, missed = !lines.length;
  for (const line of lines) {
    try {
      const g = await engine.geocode(line, state.settings.city, me);
      if (g.house) { if (addHouse(g.house, g.extras, line)) n++; } else missed = true;
    } catch { missed = true; }
  }
  if (n) { changed(); fitStops(); toast(T.shared(n)); }
  // What was not understood is shown, not dropped: the courier sees which line to fix.
  if (missed) openList(text);
}

// ---------------------------------------------------------------- one stop: its door

function openStop(id) {
  const s = state.stops.find((x) => x.id === id);
  if (!s) return;
  const e = { ...(s.extras || {}) }, o = { due: s.due || '', sum: s.sum || '', pay: s.pay || '', fee: s.fee || '', tip: s.tip || '', urgent: !!s.urgent, kind: s.kind || '', after: s.after || '' };
  const p = planOf(s);
  const field = (key, label, attrs) => h('label', { class: 'field' + (key === 'note' ? ' field-wide' : '') }, h('span', null, label),
    key === 'note'
      ? h('textarea', { class: 'field-input', rows: '2', oninput: (ev) => { e[key] = ev.target.value.trim(); } }, e[key] || '')
      : h('input', { class: 'field-input', autocomplete: 'off', value: e[key] || '', ...attrs, oninput: (ev) => { e[key] = ev.target.value.trim(); } }));
  const now = engine.houseState(s, new Date()), change = engine.nextChange(s, new Date());
  const store = () => {
    s.extras = clean(e); for (const k of Object.keys(o)) { if (o[k]) s[k] = o[k]; else delete s[k]; }
    if (s.done) work.patch(s.id, { sum: s.sum, pay: s.pay, fee: s.fee, tip: s.tip, ex: s.extras });
    rememberDoor(s); findDoor(s); changed();
  };
  const of = (key, label, attrs) => h('label', { class: 'field' }, h('span', null, label), h('input', { class: 'field-input', autocomplete: 'off', value: o[key], ...attrs, oninput: (ev) => { o[key] = ev.target.value.trim(); } }));
  const pick = (key, options) => { const box = h('div', { class: 'seg', role: 'radiogroup' }, options.map(([v, label]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(o[key] === v), onclick: (ev) => { o[key] = v; for (const b of box.children) b.setAttribute('aria-checked', String(b === ev.currentTarget)); } }, label))); return box; };
  const pickups = state.stops.filter((x) => x.kind === 'pickup' && x !== s && !x.done);
  const other = (name, label, fn, cls) => h('button', { class: 'btn ' + (cls || 'btn-quiet'), type: 'button', onclick: fn }, icon(name, 20), label);
  panel(addrOf(s), [
    s.city ? h('p', { class: 'meta' }, s.city) : null,
    s.by ? h('p', { class: 'warn' }, T.approx(s.by)) : null,
    h('div', { class: 'power-grid' },
      h('p', { class: 'power', 'data-power': now }, h('i', { class: 'dot' }), T.nowLabel + ': ' + powerText(now) + (change ? ' ' + T.until(clock(change)) : '')),
      p && p.eta ? h('p', { class: 'power', 'data-power': p.power }, h('i', { class: 'dot' }), T.arrivalLabel(clock(p.eta)) + ': ' + powerText(p.power)) : null),
    h('h3', { class: 'part' }, T.doorPart),
    s.guess && !e.entrance ? h('p', { class: 'hint' }, T.guessText(s.guess)) : null,
    h('div', { class: 'fields' },
      field('note', T.note),
      field('phone', T.phone, { inputmode: 'tel' }),
      field('flat', T.flat, {}),
      field('floor', T.floor, { inputmode: 'numeric' }),
      field('entrance', T.entrance, { inputmode: 'numeric' }),
      field('code', T.code, { inputmode: 'text', autocapitalize: 'off', class: 'field-input field-code' })),
    h('h3', { class: 'part' }, T.orderPart),
    pick('kind', [['', T.dropoff], ['pickup', T.pickup]]),
    pickups.length && s.kind !== 'pickup' ? h('label', { class: 'field' }, h('span', null, T.takeFrom), h('select', { class: 'field-input', onchange: (ev) => { o.after = ev.target.value; } }, h('option', { value: '' }, '—'), pickups.map((x) => h('option', { value: x.id, selected: x.id === o.after }, addrOf(x))))) : null,
    pick('urgent', [[false, T.usual], [true, T.urgent]]),
    h('div', { class: 'fields' }, of('due', T.due, { type: 'time' }), of('sum', T.sumTake, { inputmode: 'decimal' }), of('fee', T.fee, { inputmode: 'decimal', placeholder: state.settings.fee || '' }), of('tip', T.tip, { inputmode: 'decimal' })),
    pick('pay', [['', '—'], ['cash', T.pays.cash], ['card', T.pays.card], ['paid', T.pays.paid]]),
    h('div', { class: 'actions actions-quiet' },
      other('bubble', T.message, () => openMessages(s)),
      s.photo ? other('camera', T.photoOpen, () => native && native.openUri(s.photo)) : null,
      h('button', { class: 'btn btn-danger', type: 'button', onclick: () => {
        onClose = null; goBack();
        undoable(`${T.removed}: ${addrOf(s)}`, () => { const was = nextStop(); state.stops.splice(state.stops.indexOf(s), 1); if (was === s) resetLeg(); if (!nextStop()) stopNav(); changed(); });
      } }, T.remove),
      other('maps', T.openMaps, () => openMaps(s)),
      !s.done && nextStop() !== s ? other('straight', T.goHere, () => {
        state.stops.splice(state.stops.indexOf(s), 1); state.stops.unshift(s); state.sorted = true; resetLeg(); goBack();
      }) : null),
  ], [h('button', { class: 'btn btn-primary', type: 'button', onclick: goBack }, T.ready),
    e.phone ? callLink(s, 'dock-btn', icon('phone', 24), h('span', null, T.callShort)) : null], store); // what is typed is kept however the page is closed
  layer.querySelector('.panel-body').classList.add('from-bottom');
}
function openMaps(s) {
  if (native && native.openMaps) native.openMaps(s.lat, s.lon, addrOf(s) + ', ' + s.city);
  else window.open(`https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lon}`, '_blank');
}

// ---------------------------------------------------------------- what the phone can do for the page

const asked = new Map();
/** Asks the Android shell for something that takes time: ask('get', url) -> text, or null. */
const ask = (what, ...args) => new Promise((ok) => {
  if (!native || !native[what]) { ok(null); return; }
  const id = uid();
  asked.set(id, ok);
  native[what](id, ...args);
});

// ---------------------------------------------------------------- a building on the map: its doors and its power

let focus = null, placing = null; // { hs, info, flat, find } ; { hs, item }
const doorsAdded = () => work.base().filter((x) => x.kind === 'door' && !x.gone);
function ownChanged() {
  const list = work.base().filter((x) => !x.gone), paths = list.filter((x) => x.kind === 'path');
  engine.setPaths(paths);
  if (view) view.setOwn(list);
}
ownChanged(); // the drawn paths count from the first route on
async function showHouse(hs) {
  focus = { hs, info: null, flat: '', find: null };
  setTall(false);
  render();
  if (mapOk()) { map.easeTo({ center: [hs.lon, hs.lat], zoom: Math.max(map.getZoom(), 17), padding: { top: 40, bottom: sheet.offsetHeight + 10, left: 0, right: 0 }, duration: 350 }); }
  const f = focus;
  try { await engine.loadSchedules(); } catch { /* offline */ }
  try { f.info = await engine.building(hs, doorsAdded()); } catch { f.info = { doors: [], levels: 0, total: 0, outline: null }; }
  if (focus !== f) return;
  if (view) view.pick(f.info.outline);
  render();
}
function closeHouse() { if (!focus) return; focus = null; if (view) view.pick(null); render(); fitStops(); if (nav.on) moveCamera(true); }
async function openHere(p) {
  let hs = null;
  try { [hs] = await engine.housesNear(p.lon, p.lat, 60); } catch { toast(T.offline); return; }
  if (hs) showHouse(hs); else showHouse({ lon: p.lon, lat: p.lat, city: '', street: `${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}`, number: '', region: null, groups: [], home: null });
}
function addFocus(now) {
  const { hs, flat } = focus;
  if (!addHouse(hs, { flat }, '', now)) return;
  closeHouse(); changed();
  toast(`${T.added}: ${addrOf(hs)}`);
  if (now) { resetLeg(); if (!nav.on) startNav(); }
}
/** Today and tomorrow as bars of 24 hours. */
function dayBars(hs) {
  const f = engine.schedules && engine.schedules.files[hs.region];
  if (!f || !hs.groups || !hs.groups.length) return null;
  const now = kyivNow(), min = (t) => { const [a, b] = t.split(':').map(Number); return Math.min(1440, a * 60 + (b || 0)); };
  const rows = (f.days || []).filter((d) => d.date >= now.date).slice(0, 2).map((d) => {
    const parts = hs.groups.flatMap((g) => d.groups[g] || []).sort((a, b) => min(a.from) - min(b.from)), today = d.date === now.date;
    const text = [...new Set(parts.filter((x) => x.type === 'off').map((x) => `${x.from}–${x.to}`))].join(', ');
    return h('div', { class: 'bars' }, h('p', null, h('b', null, today ? T.today : T.tomorrow), ' ', text ? T.offAt(text) : T.noOff),
      h('div', { class: 'bar' }, parts.map((x) => h('i', { class: x.type === 'off' ? 'off' : 'maybe', style: `left:${min(x.from) / 14.4}%;width:${(min(x.to) - min(x.from)) / 14.4}%` })), today ? h('u', { style: `left:${now.minute / 14.4}%` }) : null),
      h('div', { class: 'hours', 'aria-hidden': 'true' }, ['0', '6', '12', '18', '24'].map((x) => h('span', null, x))));
  });
  return rows.length ? h('div', { class: 'sched' }, rows) : null;
}
function houseCard() {
  const { hs, info } = focus, now = engine.houseState(hs, new Date()), change = engine.nextChange(hs, new Date());
  const known = doors[doorKey(hs)] || {};
  const result = h('p', { class: 'find' });
  const find = () => {
    const f = focus.flat && info ? doorOfFlat(focus.flat, info.doors, info.levels, info.total, info.est) : null;
    result.textContent = f ? T.findText(f) : focus.flat && info ? T.findNone : '';
    result.classList.toggle('is-sure', !!(f && f.sure));
  };
  const flat = h('input', { class: 'field-input', inputmode: 'numeric', autocomplete: 'off', placeholder: T.flat, 'aria-label': T.flat, value: focus.flat, oninput: (e) => { focus.flat = e.target.value.trim(); find(); renderDock(); } });
  find();
  return h('article', { class: 'house' },
    h('div', { class: 'house-top' }, h('h2', { 'aria-label': addrOf(hs) }, plateOf(hs, 'span')), h('p', { class: 'meta' }, [hs.city, info && info.levels ? T.levels(info.levels) : null, hs.groups && hs.groups.length ? T.group(hs.groups.join(', ')) : null].filter(Boolean).join(' · '))),
    h('p', { class: 'power', 'data-power': now }, h('i', { class: 'dot' }), powerText(now) + (change ? ' ' + T.until(clock(change)) : '')),
    known.code || known.note ? doorChips({ extras: known }) : null,
    h('div', { class: 'flat-row' }, flat, result),
    dayBars(hs),
    !info ? h('p', { class: 'hint' }, '…') : info.doors.length ? h('ul', { class: info.doors.some((d) => d.guess) ? 'doors has-guess' : 'doors' }, info.doors.map((d) => h('li', null, icon('door', 20), h('b', null, d.ref ? `${T.entrance} ${d.guess ? '≈ ' : ''}${d.ref}` : T.entranceNoNumber), h('span', null, d.flats ? `${T.flatShort} ${d.guess ? '≈ ' : ''}${d.flats}` : d.others ? T.byOthers : ''),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': T.edit, onclick: () => openDoor(hs, d) }, icon('edit', 18))))) : h('p', { class: 'hint' }, T.noDoors),
    h('div', { class: 'actions' }, h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => startPlacing('door') }, icon('door', 20), T.addDoor),
      h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => startWalk(hs) }, icon('walk', 20), T.walkDoors),
      h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => openCode(hs) }, T.addCode),
      h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => startPlacing('gate') }, T.addGate)));
}
/** The code and the note of a building, without an order. They stay on this phone. */
function openCode(hs) {
  const k = doorKey(hs), e = { ...(doors[k] || {}) };
  const f = (key, label, attrs) => h('label', { class: 'field field-wide' }, h('span', null, label), h('input', { class: 'field-input', autocomplete: 'off', value: e[key] || '', ...attrs, oninput: (ev) => { e[key] = ev.target.value.trim(); } }));
  panel(addrOf(hs), [h('p', { class: 'hint' }, T.codeStays), h('div', { class: 'fields' }, f('note', T.note), f('code', T.code, { autocapitalize: 'off', class: 'field-input field-code' }))],
    h('button', { class: 'btn btn-primary', type: 'button', onclick: goBack }, T.ready), () => { doors[k] = clean(e); try { localStorage.setItem(DOORS, JSON.stringify(doors)); } catch { /* full */ } render(); });
  layer.querySelector('.panel-body').classList.add('from-bottom');
}
function startPlacing(kind, item) {
  placing = { hs: focus && focus.hs, kind, item };
  document.body.classList.add('is-placing');
  if (mapOk()) map.easeTo({ center: item ? [item.lon, item.lat] : [placing.hs.lon, placing.hs.lat], zoom: 19, padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 300 });
  render();
}
/** Walking along a building: a tap at every entrance, the number goes up by itself. */
function startWalk(hs) {
  if (!me || me.guess) { toast(T.locating); return; }
  setTall(false);
  placing = { kind: 'walk', hs, taps: [], first: 1 };
  document.body.classList.add('is-placing', 'is-walking');
  showWalk();
}
function showWalk() {
  if (view) view.pick(focus && focus.info ? focus.info.outline : null);
  if (mapOk()) { map.easeTo({ center: [me.lon, me.lat], zoom: 18.5, pitch: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 300 }); view.setOwn([...work.base().filter((x) => !x.gone), ...placing.taps.map((t, i) => ({ ...t, kind: 'door', own: true, facing: -1, ref: String(placing.first + i) }))]); }
  render();
}
function walkTap() {
  if (!me || me.guess || me.acc > 40) { toast(T.locating); return; }
  const ax = focus && focus.info && axes(focus.info.outline);
  if (meters(me, placing.hs) > (ax ? ax.length / 2 : 0) + 45) { toast(T.walkFar); return; }
  placing.taps.push({ lon: me.lon, lat: me.lat });
  buzz(40);
  showWalk();
}
function finishWalk() {
  const { hs, taps } = placing, info = focus && focus.info, ring = info && info.outline, lv = info ? info.levels : 0;
  let first = 1, last = info && info.est && info.est.per && info.est.count === taps.length ? String(info.est.per) : '';
  const word = h('b', null, '1');
  const step = (n) => { first = Math.max(1, Math.min(39, first + n)); word.textContent = first; };
  panel(`${addrOf(hs)}: ${T.entrances(taps.length)}`, [
    h('p', { class: 'hint' }, T.walkFlats),
    h('div', { class: 'fields' }, h('label', { class: 'field' }, h('span', null, T.walkLast), h('input', { class: 'field-input', inputmode: 'numeric', autocomplete: 'off', placeholder: lv ? String(lv * 4) : '36', value: last, oninput: (ev) => { last = ev.target.value.trim(); } }))),
    h('div', { class: 'set' }, h('h3', null, T.walkFirst), h('div', { class: 'stepper' }, h('button', { type: 'button', 'aria-label': '−', onclick: () => step(-1) }, '−'), word, h('button', { type: 'button', 'aria-label': '+', onclick: () => step(1) }, '+'))),
  ], h('button', { class: 'btn btn-primary', type: 'button', onclick: () => {
    const per = parseInt(last, 10) || 0, b = houseKey(hs);
    // A new walk replaces what this phone had for the building.
    for (const x of work.base().filter((y) => y.kind === 'door' && y.b === b && !y.others && !y.gone && !y.seen)) work.remove(x.id);
    walked(ring, taps, first, per > 1 && per < 400 ? per : 0).forEach((d, i) => work.add({ id: `${work.id}-${Date.now().toString(36)}${i}`, kind: 'door', b, ...d }));
    goBack(); endPlacing(); ownChanged(); sendBase(); toast(T.walkSaved(taps.length));
    for (const s of state.stops) if (!s.done && doorKey(s) === doorKey(hs)) findDoor(s);
  } }, T.save));
  layer.querySelector('.panel-body').classList.add('from-bottom');
}
/** A path that is not on the map: the cross is moved along it, every bend is a point. */
function startPath() {
  placing = { kind: 'path', pts: [] };
  document.body.classList.add('is-placing');
  if (mapOk()) { const c = me && !focus ? [me.lon, me.lat] : map.getCenter(); map.easeTo({ center: c, zoom: Math.max(18, map.getZoom()), pitch: 0, bearing: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 300 }); }
  render();
}
function pathPoint() {
  const c = map.getCenter(), l = placing.pts[placing.pts.length - 1];
  if (!l || meters({ lon: l[0], lat: l[1] }, { lon: c.lng, lat: c.lat }) > 1.5) placing.pts.push([Number(c.lng.toFixed(6)), Number(c.lat.toFixed(6))]);
  drawPath();
}
function drawPath() { view.pick(placing && placing.pts.length > 1 ? placing.pts : null); render(); }
function savePath() {
  const { pts } = placing;
  view.pick(null);
  endPlacing();
  const x = work.add({ kind: 'path', lon: pts[0][0], lat: pts[0][1], pts });
  ownChanged(); sendBase(); resetLeg(); replan();
  toast(T.pathSaved, T.undoShort, () => dropPath(x.id));
}
function dropPath(id) { work.remove(id); ownChanged(); sendBase(); resetLeg(); replan(); }
function openPath(id) {
  const x = work.base().find((y) => y.id === id);
  if (!x) return;
  panel(T.path, [h('p', { class: 'hint' }, x.others ? T.byOthers : T.pathOwn), h('button', { class: 'btn btn-danger', type: 'button', onclick: () => { dropPath(id); goBack(); toast(T.pathGone); } }, T.remove)],
    h('button', { class: 'btn btn-primary', type: 'button', onclick: goBack }, T.ready));
  layer.querySelector('.panel-body').classList.add('from-bottom');
}
function endPlacing() { const walk = placing && placing.kind === 'walk'; placing = null; document.body.classList.remove('is-placing', 'is-walking'); if (walk) ownChanged(); render(); if (focus) showHouse(focus.hs); }
async function placeHere() {
  const { hs, kind, item } = placing, c = map.getCenter();
  let spot = { lon: c.lng, lat: c.lat, facing: -1 };
  if (kind === 'door' && hs) {
    // A door is in a wall: move it to the nearest one and turn it outwards.
    const ring = await engine.outline(hs).catch(() => null);
    if (ring) {
      let best = null;
      for (let i = 1; i < ring.length; i++) { const q = remaining([ring[i - 1], ring[i]], { lon: c.lng, lat: c.lat }); if (!best || q.off < best.off) best = { off: q.off, at: q.ahead[0], a: ring[i - 1], b: ring[i] }; }
      if (best && best.off < 25) {
        const area = ring.slice(1).reduce((x, q, i) => x + ring[i][0] * q[1] - q[0] * ring[i][1], 0); // which way round the outline goes
        const along = bearing({ lon: best.a[0], lat: best.a[1] }, { lon: best.b[0], lat: best.b[1] });
        spot = { lon: best.at[0], lat: best.at[1], facing: Math.round(along + (area > 0 ? 90 : 270)) % 360 };
      }
    }
  }
  endPlacing();
  if (kind === 'gate') { work.add({ kind: 'gate', ref: '🚧', flats: '', ...spot }); ownChanged(); toast(T.saved); sendBase(); } else openDoor(hs, { ...(item || {}), ...spot, ref: item ? item.ref : '', flats: item ? item.flats : '' }, true);
}
function openDoor(hs, d, fresh) {
  const v = { ref: d.ref || '', flats: d.flats || '' };
  const f = (key, label, attrs) => h('label', { class: 'field' }, h('span', null, label), h('input', { class: 'field-input', autocomplete: 'off', inputmode: 'numeric', value: v[key], ...attrs, oninput: (ev) => { v[key] = ev.target.value.trim(); } }));
  panel(`${addrOf(hs)}: ${T.entrance.toLowerCase()}`, [
    h('p', { class: 'hint' }, T.doorHint),
    !fresh && d.own && !d.others && !d.learned ? h('button', { class: 'btn btn-danger', type: 'button', onclick: () => { work.remove(d.id); goBack(); ownChanged(); sendBase(); showHouse(hs); } }, T.remove) : null,
    !fresh ? h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { goBack(); startPlacing('door', d); } }, T.moveDoor) : null,
    h('div', { class: 'fields' }, f('ref', T.doorNumber), f('flats', T.doorFlats, { placeholder: '1-36', inputmode: 'text' }))],
  h('button', { class: 'btn btn-primary', type: 'button', onclick: () => {
    if (v.flats && !ranges(v.flats).length) { toast(T.flatsBad); return; }
    work.add({ ...(d.own && !d.others && !d.learned ? { id: d.id } : {}), kind: 'door', b: houseKey(hs), lon: d.lon, lat: d.lat, facing: d.facing ?? -1, ref: v.ref, flats: v.flats, sent: false });
    goBack(); ownChanged(); toast(T.doorSaved); sendBase(); showHouse(hs);
    for (const s of state.stops) if (!s.done && doorKey(s) === doorKey(hs)) findDoor(s);
  } }, T.save));
  layer.querySelector('.panel-body').classList.add('from-bottom');
}
const sendBase = () => { if (state.settings.share) work.sync().then(ownChanged); };

// ---------------------------------------------------------------- looks of the map, the hour on it, saving a town

function openLooks() {
  const progress = h('p', { class: 'hint' }, T.saveTownText);
  const town = state.settings.city;
  const list = h('div', { class: 'looks' }, LOOKS.map((l) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(state.settings.look === l), onclick: () => { state.settings.look = l; save(); goBack(); if (view) view.setLook(l); } }, h('i', { class: 'look look-' + l, 'aria-hidden': 'true' }), T.lookNames[l])));
  const go = h('button', { class: 'btn btn-quiet', type: 'button', onclick: async () => {
    if (!view) return;
    go.disabled = true;
    try {
      const box = await townBox(town);
      const ok = await view.save(box, (d, n) => { progress.textContent = T.saving(Math.round(d / n * 100)); });
      progress.textContent = ok ? T.savedTown(town || T.here) : T.savedPart;
    } catch { progress.textContent = T.offline; }
    go.disabled = false;
  } }, T.saveTown(town || T.here));
  const C = view ? view.colours() : {};
  panel(T.looks, [
    h('section', { class: 'set' }, h('h3', null, T.offlineTitle), progress, go),
    h('section', { class: 'set' }, h('h3', null, T.legend), h('div', { class: 'legend' }, ['on', 'soonOff', 'off', 'soonOn', 'maybe', 'unknown'].map((k) => h('span', null, h('i', { style: `background:${C[k]}` }), T.states[k])))),
    h('section', { class: 'set' }, h('h3', null, T.addPath), h('p', { class: 'hint' }, T.pathWhy), h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { goBack(); setTimeout(startPath, 150); } }, icon('plus', 20), T.addPath)),
    h('section', { class: 'set' }, h('h3', null, T.looks), h('button', { class: 'flip', type: 'button', role: 'switch', 'aria-checked': String(!!state.settings.three), onclick: () => { state.settings.three = !state.settings.three; save(); goBack(); if (view) view.setThree(state.settings.three); } }, h('span', null, T.three), h('i', { 'aria-hidden': 'true' })), list)], h('button', { class: 'btn btn-primary', type: 'button', onclick: goBack }, T.ready));
  layer.querySelector('.panel-body').classList.add('from-bottom'); layer.querySelector('.panel-body').scrollTop = 1e5;
}
/** The box of the courier's town, by where its streets are; around the courier when no town is chosen. */
async function townBox(city) {
  await engine.loadIndex();
  const t = (engine.houses.towns || []).find((x) => x[0] === city) || null;
  const at = t ? { lon: t[2], lat: t[3], n: t[4] } : me ? { ...me, n: 3000 } : { lon: map.getCenter().lng, lat: map.getCenter().lat, n: 3000 };
  const r = at.n > 40000 ? 0.16 : at.n > 15000 ? 0.13 : 0.07;
  return { w: at.lon - r * 1.45, e: at.lon + r * 1.45, s: at.lat - r, n: at.lat + r };
}
function toggleTime() {
  const show = timeBar.hidden;
  timeBar.hidden = !show;
  timeBtn.classList.toggle('is-off', show);
  if (!show) { if (view) view.setTime(null); return; }
  const now = kyivNow().minute, last = engine.schedules && Object.values(engine.schedules.files).some((f) => (f.days || []).length > 1) ? 2880 : 1440;
  const label = h('b', null, T.nowLabel);
  const range = h('input', { type: 'range', min: '0', max: String(last - now - 1), step: '15', value: '0', 'aria-label': T.timeOnMap, oninput: (e) => {
    const v = Number(e.target.value), m = now + v;
    label.textContent = v ? `${m >= 1440 ? T.tomorrow : T.today} ${T.at(hm(m % 1440))}` : T.nowLabel;
    if (view) view.setTime(v ? new Date(Date.now() + v * 60000) : null);
  } });
  timeBar.replaceChildren(label, range);
}

// ---------------------------------------------------------------- the air raid alert and shelters

const OBLAST = { cherkasy: 'Черкаська', chernihiv: 'Чернігівська', chernivtsi: 'Чернівецька', dnipropetrovsk: 'Дніпропетровська', 'dnipropetrovsk-cek': 'Дніпропетровська', 'ivano-frankivsk': 'Івано-Франківська', kharkiv: 'Харківська', khmelnytskyi: 'Хмельницька', kirovohrad: 'Кіровоградська', kyiv: 'Київська', 'kyiv-city': 'м. Київ', lviv: 'Львівська', mykolaiv: 'Миколаївська', odesa: 'Одеська', poltava: 'Полтавська', rivne: 'Рівненська', sumy: 'Сумська', ternopil: 'Тернопільська', vinnytsia: 'Вінницька', volyn: 'Волинська', zakarpattia: 'Закарпатська', zaporizhzhia: 'Запорізька', zhytomyr: 'Житомирська' };
const getText = async (url) => (native && native.get ? ask('get', url) : fetch(url).then((r) => (r.ok ? r.text() : null)).catch(() => null));
let raid = false, raidIds = null, raidFor = '', raidLogged = false;
async function checkAlert() {
  if (!state.settings.alerts) { siren.hidden = true; raid = false; return; }
  const s = nextStop() || state.stops[0];
  let region = s && s.home, city = (s && s.city) || state.settings.city;
  if (!region && me) { try { const [hs] = await engine.housesNear(me.lon, me.lat, 400); if (hs) { region = hs.home; city = hs.city; } } catch { /* offline */ } }
  const name = OBLAST[region];
  if (!name) return;
  try {
    if (raidFor !== region + city) {
      const tree = JSON.parse(await getText('https://siren.pp.ua/api/v3/regions'));
      const st = tree.states.find((x) => x.regionName.startsWith(name)), ids = new Set([String(st.regionId)]);
      // The district and the community of the town; without a town only the whole region counts.
      const walk = (kids, up) => { for (const k of kids || []) { if (city && k.regionName.includes(city)) { ids.add(String(k.regionId)); up.forEach((u) => ids.add(u)); } walk(k.regionChildIds, [...up, String(k.regionId)]); } };
      walk(st.regionChildIds, []);
      raidIds = ids; raidFor = region + city;
    }
    const list = JSON.parse(await getText('https://siren.pp.ua/api/v3/alerts'));
    const red = (a) => !a.activeAlertLevels || !a.activeAlertLevels.length || a.activeAlertLevels.some((l) => l.alertLevel === 'Red');
    const on = list.some((x) => (x.activeAlerts || []).some((a) => red(a) && raidIds.has(String(a.regionId))));
    if (on !== raid) { raid = on; if (on) { buzz(600); say(T.raid); if (native && native.notify) native.notify(T.raid, T.raidText); } else say(T.raidOver); }
    if (raidFor && !raidLogged) { raidLogged = true; console.info(`alerts: watching ${raidIds.size} areas`); }
    siren.hidden = !raid;
    if (raid) siren.replaceChildren(icon('shield', 24), h('span', null, h('b', null, T.raid), h('small', null, T.raidText)));
  } catch (e) { console.warn('alerts: ' + e.message); /* no answer: nothing is claimed */ }
}
setInterval(() => { if (!document.hidden || nav.on) checkAlert(); }, 30000);
async function openShelter() {
  if (!me) { toast(T.locating); return; }
  const u = 2.6;
  let list = [];
  try {
    const { toUnits } = await import('./engine.js'), c = toUnits(me.lon, me.lat);
    list = (await engine.streets.things(c.x - u, c.y - u, c.x + u, c.y + u)).places.filter((x) => x.kind === 'shelter').map((x) => ({ ...x, d: meters(me, x) })).sort((a, b) => a.d - b.d).slice(0, 8);
  } catch { /* offline */ }
  panel(T.shelters, [h('p', { class: 'hint' }, list.length ? T.sheltersText : T.noShelters), h('ul', { class: 'results' }, list.map((x) => h('li', null, h('button', { class: 'res', type: 'button', onclick: () => {
    state.stops.unshift({ id: uid(), lon: x.lon, lat: x.lat, city: '', street: x.name || T.shelter, number: '', region: null, groups: [], home: null, extras: {}, done: false, kind: 'pickup' });
    resetLeg(); goBack(); changed(); if (!nav.on) startNav();
  } }, h('b', null, x.name || T.shelter), h('span', null, T.km(x.d))))))], h('button', { class: 'btn btn-primary', type: 'button', onclick: goBack }, T.ready));
  layer.querySelector('.panel-body').classList.add('from-bottom');
}

// ---------------------------------------------------------------- at the door: messages, a photo, not delivered

function openMessages(s) {
  const p = planOf(s), eta = p && p.eta ? Math.max(1, Math.round((p.eta - Date.now()) / 60000)) : 5, e = s.extras || {};
  const list = [T.msgHere(addrOf(s), e.entrance), T.msgSoon(eta), T.msgCode, T.msgDark, T.msgLeft, T.msgCall];
  const body = h('div', { class: 'msgs' }, list.map((text) => h('div', { class: 'msg' }, h('p', null, text), h('div', { class: 'actions' },
    e.phone ? h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { if (native && native.sms) native.sms(e.phone, text); else location.href = `sms:${e.phone}?body=${encodeURIComponent(text)}`; } }, 'SMS') : null,
    h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { if (native && native.share) native.share(text); else if (navigator.share) navigator.share({ text }).catch(() => {}); else navigator.clipboard.writeText(text); } }, T.sendTo)))));
  panel(T.message, body, h('button', { class: 'btn btn-primary', type: 'button', onclick: goBack }, T.ready));
  layer.querySelector('.panel-body').classList.add('from-bottom');
}
async function takePhoto(s) {
  if (!native || !native.photo) { toast(T.onlyApp); return; }
  const uri = await ask('photo', addrOf(s));
  if (uri) { s.photo = uri; save(); work.patch(s.id, { photo: uri }); toast(T.photoSaved); }
}
function openFailed(s) {
  panel(T.failed, h('ul', { class: 'results' }, Object.entries(T.whys).map(([k, label]) => h('li', null, h('button', { class: 'res', type: 'button', onclick: () => { goBack(); markDone(s.id, k); } }, h('b', null, label))))));
  layer.querySelector('.panel-body').classList.add('from-bottom');
}

// ---------------------------------------------------------------- the shift: money, kilometres, other days

const todayLine = () => { const d = work.day(dayOf(), state.settings); return d.list.length ? h('button', { class: 'pill', type: 'button', onclick: () => openShift() }, icon('wallet', 20), `${T.today}: ${T.uah(Math.round(d.income))}`) : null; };
function openShift(day = dayOf()) {
  const d = work.day(day, state.settings), title = day === dayOf() ? T.shift : new Date(day + 'T12:00').toLocaleDateString(pickLang(state.settings.lang) === 'en' ? 'en-GB' : pickLang(state.settings.lang), { day: 'numeric', month: 'long' });
  const cell = (label, value) => h('div', null, h('span', null, label), h('b', null, value));
  const others = work.days().filter((x) => x !== day).slice(0, 60);
  panel(title, [
    h('div', { class: 'big' }, h('span', null, T.income), h('b', null, T.uah(Math.round(d.income))), !state.settings.fee && d.ok ? h('small', null, T.setFee) : null),
    h('div', { class: 'cells' }, cell(T.delivered, String(d.ok)), cell(T.failed, String(d.failed)), cell(T.tips, T.uah(d.tips)), cell(T.cashNow, T.uah(d.cash)), cell(T.way, T.km(d.km * 1000)), cell(T.time, T.min(d.ms / 60000)),
      d.fuel ? cell(T.fuelCost, T.uah(Math.round(d.fuel))) : null, d.ok && d.ms > 600000 ? cell(T.perHour, T.uah(Math.round(d.income / (d.ms / 3600000)))) : null),
    d.list.length ? h('ol', { class: 'list' }, d.list.map((x) => h('li', { class: 'row', 'data-power': x.why ? 'off' : 'done' }, h('span', { class: 'n' }, icon(x.why ? 'close' : 'check', 16)), h('div', { class: 'row-main' }, h('b', null, addrOf(x)), h('span', null, [clock(new Date(x.t)), x.why ? T.whys[x.why] : null, x.tip ? `${T.tip} ${T.uah(x.tip)}` : null].filter(Boolean).join(' · '))),
      x.photo ? h('button', { class: 'icon-btn', type: 'button', 'aria-label': T.photoOpen, onclick: () => native && native.openUri(x.photo) }, icon('camera', 20)) : h('span')))) : h('p', { class: 'hint' }, T.noOrders),
    d.list.length ? h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { let n = 0; for (const x of d.list) if (x.street && addHouse(x, x.ex, '')) n++; goBack(); changed(); fitStops(); toast(T.shared(n)); } }, T.repeat) : null,
    others.length ? h('h3', { class: 'part' }, T.otherDays) : null,
    h('ul', { class: 'results' }, others.reverse().map((x) => { const y = work.day(x, state.settings); return h('li', null, h('button', { class: 'res', type: 'button', onclick: () => openShift(x) }, h('b', null, x.split('-').reverse().slice(0, 2).join('.')), h('span', null, `${T.delivered.toLowerCase()} ${y.ok} · ${T.km(y.km * 1000)} · ${T.uah(Math.round(y.income))}`))); })),
  ], h('button', { class: 'btn btn-primary', type: 'button', onclick: goBack }, T.ready));
}

// ---------------------------------------------------------------- a copy of everything in a file

async function saveCopy() {
  const text = work.dump({ stops: state.stops, settings: state.settings, codes: doors }), name = `porih-${dayOf()}.json`;
  if (native && native.saveFile) { if (await ask('saveFile', name, text)) toast(T.copySaved); return; }
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: name }); a.click();
}
async function loadCopy() {
  let text = null;
  if (native && native.openFile) text = await ask('openFile');
  else text = await new Promise((ok) => { const i = h('input', { type: 'file', accept: '.json', onchange: () => i.files[0].text().then(ok) }); i.click(); });
  if (!text) return;
  try {
    const d = work.restore(text);
    doors = { ...(d.codes || {}), ...doors };
    try { localStorage.setItem(DOORS, JSON.stringify(doors)); } catch { /* full */ }
    if (!state.stops.length && Array.isArray(d.stops)) state.stops = d.stops;
    if (d.settings) state.settings = { ...state.settings, ...d.settings };
    save(); location.reload();
  } catch { toast(T.copyBad); }
}

// ---------------------------------------------------------------- addresses from a picture and by voice

const OCR = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/';
let reader = null;
async function readImage(url, progress) {
  if (!window.Tesseract) await new Promise((ok, no) => { document.head.append(h('script', { src: OCR + 'tesseract.min.js', onload: ok, onerror: no })); });
  reader ||= await window.Tesseract.createWorker(['ukr', 'rus'], 1, { workerPath: OCR + 'worker.min.js', corePath: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1', logger: (m) => { if (m.status === 'recognizing text') progress(Math.round(m.progress * 100)); } });
  return (await reader.recognize(url)).data.text;
}
/** A screenshot of an order: its text goes to the list page, where every line can be checked. */
async function receiveImage(url) {
  if (!url) { toast(T.imageFailed); return; }
  toast(T.readingImage(0));
  try {
    const text = await readImage(url, (p) => toast(T.readingImage(p)));
    openList(text.split('\n').map((x) => x.trim()).filter((x) => x.length > 2).join('\n'));
  } catch (e) { console.warn('picture: ' + (e && e.message || e)); toast(T.imageFailed); }
}
async function hear() {
  if (native && native.listen) return ask('listen', pickLang(state.settings.lang));
  toast(T.onlyApp);
  return null;
}

// ---------------------------------------------------------------- settings

function openSettings() {
  const st = state.settings;
  const seg = (key, options) => h('div', { class: 'seg', role: 'radiogroup' }, options.map(([v, label]) =>
    h('button', { type: 'button', role: 'radio', 'aria-checked': String(st[key] === v), onclick: (ev) => {
      st[key] = v; save();
      for (const b of ev.currentTarget.parentElement.children) b.setAttribute('aria-checked', String(b === ev.currentTarget));
      replan();
    } }, label)));
  const stepper = h('div', { class: 'stepper' },
    h('button', { type: 'button', 'aria-label': '−', onclick: () => { st.stopMin = Math.max(0, st.stopMin - 1); val.textContent = st.stopMin; save(); replan(); } }, '−'),
    h('output', null, String(st.stopMin)),
    h('button', { type: 'button', 'aria-label': '+', onclick: () => { st.stopMin = Math.min(30, st.stopMin + 1); val.textContent = st.stopMin; save(); replan(); } }, '+'));
  const val = stepper.querySelector('output');
  const num = (key, label) => h('label', { class: 'field' }, h('span', null, label), h('input', { class: 'field-input', inputmode: 'decimal', value: st[key] || '', oninput: (ev) => { st[key] = ev.target.value.replace(',', '.').trim(); save(); } }));
  const flip = (key, label) => h('button', { class: 'flip', type: 'button', role: 'switch', 'aria-checked': String(!!st[key]), onclick: (ev) => { st[key] = !st[key]; save(); ev.currentTarget.setAttribute('aria-checked', String(st[key])); if (key === 'alerts') checkAlert(); } }, h('span', null, label), h('i', { 'aria-hidden': 'true' }));
  const autoSwitch = () => {
    const now = native.autoUpdate();
    return now === '' ? null : h('button', { class: 'flip', type: 'button', role: 'switch', 'aria-checked': now, onclick: (ev) => { const on = ev.currentTarget.getAttribute('aria-checked') !== 'true'; native.setAutoUpdate(on); ev.currentTarget.setAttribute('aria-checked', String(on)); } }, h('span', null, T.autoUpdate), h('i', { 'aria-hidden': 'true' }));
  };
  panel(T.settings, [
    h('p', { class: 'about' }, T.about + (native && native.version ? ' · ' + native.version() : '')),
    h('section', { class: 'set' }, h('h3', null, T.language), h('div', { class: 'seg', role: 'radiogroup' }, [['uk', 'Українська'], ['ru', 'Русский'], ['en', 'English']].map(([v, label]) =>
      h('button', { type: 'button', role: 'radio', 'aria-checked': String(pickLang(st.lang) === v), onclick: () => { st.lang = v; save(); location.reload(); } }, label)))),
    native && native.checkUpdate ? h('section', { class: 'set' }, h('h3', null, T.updates), autoSwitch(), h('div', { class: 'actions' }, h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => native.checkUpdate() }, T.checkUpdate))) : null,
    h('section', { class: 'set' }, h('h3', null, T.copyTitle), h('p', { class: 'hint' }, T.copyText), h('div', { class: 'actions' }, h('button', { class: 'btn btn-quiet', type: 'button', onclick: saveCopy }, T.copySave), h('button', { class: 'btn btn-quiet', type: 'button', onclick: loadCopy }, T.copyLoad))),
    h('section', { class: 'set' }, h('h3', null, T.money), h('div', { class: 'fields' }, num('fee', T.feeEach), st.by === 'car' ? num('fuel', T.fuel) : null, st.by === 'car' ? num('fuelPrice', T.fuelPrice) : null)),
    h('section', { class: 'set' }, h('h3', null, T.helpers), flip('voice', T.voice), flip('light', T.lightOrder), flip('alerts', T.alerts), flip('share', T.shareDoors)),
    h('section', { class: 'set' }, h('h3', null, T.transport), seg('by', [['walk', T.walk], ['bike', T.bike], ['car', T.car]])),
    h('section', { class: 'set' }, h('h3', null, T.stopMin), stepper),
    h('section', { class: 'set' }, h('h3', null, T.arriveRadius), seg('radius', [[20, T.meters(20)], [35, T.meters(35)], [60, T.meters(60)]])),
    h('section', { class: 'set' }, h('h3', null, T.city), h('p', { class: 'hint' }, T.cityHint),
      h('input', { class: 'field-input', value: st.city, placeholder: 'Кривий Ріг', oninput: (ev) => { st.city = ev.target.value.trim(); save(); } })),
  ], h('button', { class: 'btn btn-primary', type: 'button', onclick: goBack }, T.ready));
  layer.querySelector('.panel-body').classList.add('from-bottom');
}

// ---------------------------------------------------------------- navigation

const nav = { on: false, leg: null, legFor: null, ahead: null, left: null, arrived: false, buzzed: false, routing: false, lastRoute: 0, said: '', at: 0, lost: false, pace: 0 };
let following = true, watchId = null;
function setFollowing(on) { following = on; follow.classList.toggle('is-off', nav.on && !on); }
const speedOf = () => SPEEDS[state.settings.by] || SPEEDS.bike;

function startNav() {
  if (!native && !navigator.geolocation) { toast(T.noLocation); return; }
  closeHouse();
  nav.on = true;
  resetLeg();
  setFollowing(true);
  work.start();
  if (native && native.keepScreenOn) native.keepScreenOn(true);
  setTall(false);
  document.body.classList.add('is-nav');
  watch();
  tell();
  render();
  if (me) steer().then(() => { drawMap(); moveCamera(true); }); else toast(T.locating);
}
function stopNav() {
  const was = nav.on;
  nav.on = false; nav.lost = false;
  try { localStorage.removeItem(TRIP); } catch { /* full */ }
  resetLeg();
  banner.hidden = true;
  setFollowing(true);
  document.body.classList.remove('is-nav');
  if (native && native.keepScreenOn) native.keepScreenOn(false);
  if (native && native.hush) native.hush();
  if (native && native.location) native.location(false);
  tell();
  if (was && mapOk()) { map.easeTo({ pitch: view.three ? 55 : 0, bearing: 0, duration: 0 }); fitStops(); }
  render(); drawMap();
}
function locateMe() {
  watch();
  if (nav.on) { setFollowing(true); moveCamera(true); return; }
  if (!me) { toast(T.locating); wantMe = true; return; }
  if (mapOk()) map.easeTo({ center: [me.lon, me.lat], zoom: Math.max(map.getZoom(), 16.5), padding: { top: 0, bottom: sheet.offsetHeight, left: 0, right: 0 }, duration: 500 });
}
let wantMe = false, lastFix = 0;
// The position comes from the phone itself in the app (it goes on in the background), from the browser on the web.
function watch() {
  if (native && native.location) { native.location(nav.on); return; }
  if (watchId != null || !navigator.geolocation) return;
  lastFix = Date.now();
  watchId = navigator.geolocation.watchPosition((p) => onFix({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, speed: p.coords.speed, heading: p.coords.heading }), (err) => {
    // Refused: forget the watch, so that the next press asks again.
    if (err.code === 1) { navigator.geolocation.clearWatch(watchId); watchId = null; }
    if (nav.on && !me) toast(T.noLocation);
  }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 30000 });
}
let odd = null; // a far jump waiting to be believed
async function onFix(f) {
  const prev = me, now = Date.now(), here = { lon: f.lon, lat: f.lat };
  if (!Number.isFinite(f.lon) || !Number.isFinite(f.lat)) return;
  // A rough fix (cell towers, a cold start) does not replace a fresh good one: it would look like a detour.
  if (prev && !prev.guess && f.acc > 80 && f.acc > prev.acc * 2 && now - prev.at < 20000) return;
  if (nav.on && nav.lost && f.acc > 60) return;
  // Jamming moves the phone kilometres away at once. Such a place is believed only after half a minute of agreement.
  const last = prev && (prev.guess ? prev.real || prev : prev);
  if (last && now - last.at < 600000) {
    const d = meters(last, here), can = Math.max(250, (now - last.at) / 1000 * 45);
    if (d > can) {
      if (!odd || meters(odd, here) > 300) odd = { ...here, at: now };
      if (now - odd.at < 30000 || d > 60000) return;
    }
  }
  odd = null; lastFix = now;
  if (nav.lost) { nav.lost = false; say(T.sayFound); render(); }
  const step = prev && !prev.guess ? meters(prev, here) : 0;
  if (nav.on && step > Math.max(4, Math.min(f.acc, 15) * 0.5) && step < 400) work.moved(step);
  const moving = f.heading != null && !Number.isNaN(f.heading) && (f.speed || 0) > 1;
  const heading = moving ? f.heading : prev && step > Math.max(6, f.acc / 3) ? bearing(prev, here) : prev ? prev.heading : null;
  if ((f.speed || 0) > 1) nav.pace = nav.pace ? nav.pace * 0.9 + f.speed * 0.1 : f.speed;
  me = { ...here, acc: f.acc || 20, at: now, heading };
  if (!prev) { replan(); work.sync(here.lon, here.lat).then(ownChanged); }
  if (nav.on) await steer();
  drawMap();
  moveCamera();
  if (wantMe) { wantMe = false; locateMe(); }
}
/** Without GPS the dot goes on along the way at the usual pace; the courier corrects it at each turn. */
function dead() {
  if ((!native && !window.PORIH_TEST) || !nav.on || !me || !nav.leg || nav.arrived || Date.now() - lastFix < 9000) return;
  const real = me.guess ? me.real : { ...me }, dt = Math.min(3, (Date.now() - (me.moved || Date.now() - 1000)) / 1000);
  if (!nav.lost) { nav.lost = true; say(T.sayLost); render(); }
  const rest = remaining(nav.leg.coords, me).ahead;
  let left = Math.min(nav.pace || speedOf() / 3.6, speedOf() / 3.6) * dt * 0.9;
  putOn(rest, left, real);
}
function putOn(rest, m, real) {
  let i = 1, left = m, pt = rest[0];
  for (; i < rest.length; i++) {
    const a = { lon: rest[i - 1][0], lat: rest[i - 1][1] }, b = { lon: rest[i][0], lat: rest[i][1] }, d = meters(a, b);
    if (d >= left) { const t = d ? left / d : 0; pt = [a.lon + (b.lon - a.lon) * t, a.lat + (b.lat - a.lat) * t]; me = { lon: pt[0], lat: pt[1], acc: 40, at: Date.now(), heading: d > 1 ? bearing(a, b) : me.heading, guess: true, real, moved: Date.now() }; break; }
    left -= d; pt = rest[i];
  }
  if (i >= rest.length) me = { ...me, lon: pt[0], lat: pt[1], guess: true, real, moved: Date.now() };
  steer().then(() => { drawMap(); moveCamera(); });
}
/** "I have just turned": the dot moves to the next turn. */
function passedTurn() {
  if (!nav.leg) return;
  const rest = remaining(nav.leg.coords, me), t = (nav.leg.turns || []).find((x) => x.at > rest.done + 3);
  putOn(rest.ahead, (t ? t.at - rest.done : lengthM(rest.ahead)) + 4, me.real || { ...me });
  if (native && native.vibrate) native.vibrate(40);
}
setInterval(dead, 1000);

function say(text) {
  if (!state.settings.voice || !text) return;
  if (native && native.speak) native.speak(text, pickLang(state.settings.lang));
  else if (window.speechSynthesis) { const u = new SpeechSynthesisUtterance(text); u.lang = pickLang(state.settings.lang); speechSynthesis.speak(u); }
}
/** The notification of the trip, the widget and the tile: what is next, also when another app is on the screen. */
let told = '';
function tell(title, text) {
  if (!native || !native.trip) return;
  const s = nextStop(), p = s && planOf(s), e = (s && s.extras) || {};
  const door = s ? [e.entrance ? `${T.entranceShort} ${e.entrance}` : '', e.floor ? `${T.floorShort} ${e.floor}` : '', e.flat ? `${T.flatShort} ${e.flat}` : '', e.code ? `${T.codeShort} ${e.code}` : ''].filter(Boolean).join(' · ') : '';
  const json = JSON.stringify({ on: nav.on, title: title || (s ? addrOf(s) : T.allDone), text: text || door, addr: s ? addrOf(s) : '', door, left: state.stops.filter((x) => !x.done).length, eta: p && p.eta ? T.at(clock(p.eta)) : '', power: p ? powerText(p.power) : '', done: T.delivered, none: T.emptyTitle });
  if (json !== told) { told = json; native.trip(json); }
}

async function steer() {
  const s = nextStop();
  if (!s || !me || !nav.on) return;
  try { localStorage.setItem(TRIP, String(Date.now())); } catch { /* full */ }
  if (nav.legFor !== s.id) { resetLeg(); nav.legFor = s.id; }
  const to = doorPoint(s), d = Math.min(meters(me, to), meters(me, s));
  // A new way when there is none, or the courier left it: further than 40 m, or than the GPS is sure of.
  const off = nav.leg ? remaining(nav.leg.coords, me).off : Infinity;
  if ((!nav.leg || (!nav.lost && off > Math.max(40, me.acc * 1.2) && Date.now() - nav.lastRoute > 4000)) && !nav.routing) {
    nav.routing = true; nav.lastRoute = Date.now();
    if (nav.leg) { toast(T.offRoute); nav.said = ''; }
    let leg = null;
    try { leg = await engine.route({ lon: me.lon, lat: me.lat }, to, state.settings.by); } finally { nav.routing = false; }
    // "Delivered" may have been pressed meanwhile: this way leads to the stop before.
    if (nextStop() !== s || !nav.on) return;
    nav.leg = leg;
  }
  const straight = [[me.lon, me.lat], [to.lon, to.lat]];
  const rest = nav.leg ? remaining(nav.leg.coords, me) : { coords: straight, ahead: straight, done: 0 };
  nav.ahead = rest.coords;
  nav.left = lengthM(rest.ahead);
  const radius = state.settings.radius;
  const arrived = d <= (nav.arrived ? radius + 25 : radius); // no flicker at the edge
  const e = s.extras || {}, ref = e.entrance || (s.guess && s.guess.ref) || '', floor = e.floor || (s.guess && s.guess.floor) || '';
  if (arrived && !nav.buzzed) { nav.buzzed = true; buzz(250); setTall(false); say([T.arrived, ref ? `${!e.entrance && s.guess && !s.guess.sure ? T.probably + ' ' : ''}${T.entrance} ${ref}` : '', floor ? `${T.floor} ${floor}` : ''].filter(Boolean).join('. ')); }
  if (arrived !== nav.arrived) { nav.arrived = arrived; render(); } else updateNextMeta(s);
  // The banner: the next turn, or "you are here".
  const turn = nav.leg && nav.leg.turns && nav.leg.turns.find((t) => t.at > rest.done + 2);
  const t = arrived ? { turn: 'arrive', m: 0 } : turn ? { ...turn, m: turn.at - rest.done } : { turn: 'arrive', m: nav.left };
  if (!arrived && t.turn !== 'arrive') {
    const quickly = { walk: [0, 20], bike: [140, 38], car: [250, 70] }[state.settings.by], key = s.id + Math.round(t.at);
    const stage = t.m < quickly[1] ? 2 : t.m < quickly[0] ? 1 : 0;
    if (stage && nav.said !== key + stage && nav.said !== key + 2) {
      nav.said = key + stage;
      say(stage === 2 ? `${T.sayTurn[t.turn]}. ${t.name || ''}` : `${T.sayIn(Math.max(20, Math.round(t.m / 10) * 10))} ${T.sayTurn[t.turn].toLowerCase()}. ${t.name || ''}`);
      if (stage === 2) buzz(70);
    }
  }
  const left = T.remaining(T.km(nav.left), T.min(nav.left / 1000 / speedOf() * 60));
  const head = arrived ? T.arrived : t.turn === 'arrive' ? `${T.km(t.m)} ${T.turn.arrive}` : `${T.km(t.m)} ${T.turn[t.turn]}`;
  const sub = arrived ? addrOf(s) : nav.lost ? T.lostShort : nav.leg && !nav.leg.street ? T.noStreets : t.name;
  banner.replaceChildren(h('span', { class: 'turn' }, icon(t.turn, 48)), h('div', { class: 'turn-text' }, h('b', null, head), sub ? h('span', null, sub) : null, !arrived && !nav.lost && nav.leg && nav.leg.street ? h('span', { class: 'turn-left' }, left) : null));
  banner.classList.toggle('is-here', arrived);
  banner.classList.toggle('is-lost', nav.lost && !arrived);
  banner.hidden = false;
  tell(arrived ? `${T.arrived}: ${addrOf(s)}` : head, arrived ? '' : [t.name, addrOf(s), left].filter(Boolean).join(' · '));
}
function buzz(ms) { if (native && native.vibrate) native.vibrate(ms); else if (navigator.vibrate) navigator.vibrate(ms); }
function updateNextMeta(s) {
  const meta = sheetBody.querySelector('.next .meta');
  if (meta) meta.textContent = nextMeta(s, planOf(s));
}
function moveCamera(force) {
  if (!mapOk() || !me || !nav.on || focus || placing || (!following && !force)) return;
  map.easeTo({ center: [me.lon, me.lat], zoom: force ? 17 : Math.max(map.getZoom(), 15), bearing: me.heading ?? map.getBearing(), pitch: 45,
    padding: { top: 200, bottom: sheet.offsetHeight + 10, left: 0, right: 0 }, duration: force ? 600 : 900 });
}
// ETA and power at each stop move with the courier: refresh the plan every half minute.
setInterval(() => { if (state.stops.length && (!document.hidden || nav.on)) replan(); if (view) view.colour(); }, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && state.stops.length) replan(); });
/** Saved stops take their groups from the data again: operators renumber them. */
async function refreshStops() {
  let any = false;
  for (const s of [...state.stops]) { if (!s.done) try { any = (await engine.refresh(s)) || any; } catch { return; } }
  if (any) changed();
}

// ---------------------------------------------------------------- the Android shell talks to us here

let ticked = Date.now();
window.porih = {
  receiveShare, receiveImage,
  fix: (lat, lon, acc, speed, heading) => { onFix({ lat, lon, acc, speed, heading: heading < 0 ? null : heading }); },
  answer: (id, ok, value) => { const f = asked.get(id); asked.delete(id); if (f) f(ok ? value : null); },
  /** The trip service ticks here: a page behind another app has its own timers slowed down. */
  tick() { dead(); if (Date.now() - ticked > 30000) { ticked = Date.now(); replan(); checkAlert(); } },
  image: (url) => receiveImage(url),
  get map() { return map; },
  view: () => (view ? { look: view.look, three: view.three, ready: view.ready, zoom: view.map.getZoom(), at: view.map.getCenter().toArray(), layers: (view.map.getStyle() || { layers: [] }).layers.length, loaded: view.map.loaded() } : null),
  /** Buttons of the notification and the widget. */
  press: (what) => { const s = nextStop(); if (what === 'done' && s) markDone(s.id); else if (what === 'go' && s && !nav.on) startNav(); else if (what === 'stop') stopNav(); },
  /** The back button: closes what is open; false when there is nothing to close. */
  back() {
    if (placing) { endPlacing(); return true; }
    if (document.querySelector('.menu')) { document.querySelector('.menu').remove(); return true; }
    if (!layer.hidden) { history.back(); return true; }
    if (sheet.classList.contains('is-tall')) { setTall(false); return true; }
    if (focus) { closeHouse(); return true; }
    if (!timeBar.hidden) { toggleTime(); return true; }
    if (nav.on) return false; // the trip goes on in the background
    return false;
  },
};

// ---------------------------------------------------------------- start

render();
replan();
refreshStops();
for (const x of state.stops) if (!x.done && !x.door) findDoor(x);
setTimeout(checkAlert, 4000);
if (native) watch(); // the app: location is the point of it, and the system asks once
else if (navigator.geolocation && navigator.permissions) {
  // Show where the courier is when location is already allowed; ask only on "Start".
  navigator.permissions.query({ name: 'geolocation' }).then((r) => { if (r.state === 'granted') watch(); }).catch(() => {});
}
if (nextStop() && Date.now() - Number(localStorage.getItem(TRIP) || 0) < 20 * 60000) startNav();
const pending = native && native.takeShared ? native.takeShared() : null;
if (pending) receiveShare(pending);
if (native && native.ready) native.ready(); // a shared picture and presses made before the page was up come now
