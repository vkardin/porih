// Поріг: the courier's day on one screen. The map with the way, the next door, and the list.
import { createEngine, parseLine, splitAddresses, timeline, nextTurn, remaining, lengthM, meters, bearing, clock, SPEEDS } from './engine.js';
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
  settings: { by: 'bike', stopMin: 3, city: '', radius: 35, lang: '', ...(saved.settings || {}) },
};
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
  plus: '<path d="M12 5v14M5 12h14"/>',
  paste: '<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4h6v3H9zM9 12h6M9 16h4"/>',
  back: '<path d="M15 5 8 12l7 7"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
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
sheet.append(handle, sheetBody, dock);
const layer = h('div', { class: 'layer', hidden: true });
app.append(mapEl, banner, follow, sheet, layer, h('div', { class: 'toast', role: 'status', 'aria-live': 'polite' }));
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

const scheme = matchMedia('(prefers-color-scheme: dark)');
const palette = () => (scheme.matches
  ? { route: '#5b9bff', casing: '#0d2a5c', on: '#ffc94d', off: '#7d879e', maybe: '#ff8a3d', unknown: '#4a5470', done: '#3fbf8a', ink: '#0f141f' }
  : { route: '#2f6fe8', casing: '#ffffff', on: '#f2ad1d', off: '#8d95a5', maybe: '#e0701a', unknown: '#b9c0ce', done: '#2a9d6e', ink: '#ffffff' });
const styleUrl = () => window.PORIH_STYLE || (scheme.matches ? 'https://tiles.openfreemap.org/styles/dark' : 'https://tiles.openfreemap.org/styles/positron');
let map = null, mapReady = false;
const ml = window.maplibregl;
function setupMap() {
    const COLORS = palette();
    for (const l of map.getStyle().layers || []) {
      if (l.type === 'symbol' && ['transportation_name', 'place', 'poi'].includes(l['source-layer'])) {
        try { map.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', 'name:uk'], ['get', 'name']]); } catch { /* keep */ }
      }
    }
    // The dark basemap is made for looking at, not for finding a street from the saddle: lift the streets.
    if (scheme.matches) for (const l of map.getStyle().layers || []) {
      if (l.type === 'line' && l['source-layer'] === 'transportation') try { map.setPaintProperty(l.id, 'line-color', /casing/.test(l.id) ? '#10151f' : '#3b465e'); } catch { /* keep */ }
      if (l.type === 'background') map.setPaintProperty(l.id, 'background-color', '#141a26');
      if (l.type === 'symbol') try { map.setPaintProperty(l.id, 'text-color', '#aab4c8'); } catch { /* an icon */ }
    }
    const firstLabel = (map.getStyle().layers || []).find((l) => l.type === 'symbol');
    const before = firstLabel && firstLabel.id;
    map.addSource('route', { type: 'geojson', data: empty() });
    map.addSource('nav', { type: 'geojson', data: empty() });
    map.addSource('stops', { type: 'geojson', data: empty() });
    map.addSource('me', { type: 'geojson', data: empty() });
    map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': COLORS.casing, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 4, 17, 11], 'line-opacity': 0.7 } }, before);
    map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': COLORS.route, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 3, 17, 7], 'line-opacity': 0.85 } }, before);
    map.addLayer({ id: 'nav-casing', type: 'line', source: 'nav', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': COLORS.casing, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 6, 17, 15] } });
    map.addLayer({ id: 'nav-line', type: 'line', source: 'nav', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': COLORS.route, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 4, 17, 9] } });
    map.addLayer({
      id: 'stops', type: 'circle', source: 'stops',
      paint: {
        'circle-radius': ['case', ['get', 'next'], 15, 12],
        'circle-color': ['match', ['get', 'p'], 'on', COLORS.on, 'off', COLORS.off, 'maybe', COLORS.maybe, 'done', COLORS.done, COLORS.unknown],
        'circle-stroke-color': ['case', ['get', 'next'], COLORS.route, COLORS.ink], 'circle-stroke-width': ['case', ['get', 'next'], 4, 2.5],
      },
    });
    map.addLayer({ id: 'stops-n', type: 'symbol', source: 'stops', layout: { 'text-field': ['get', 'n'], 'text-size': 13, 'text-font': ['Noto Sans Bold'], 'text-allow-overlap': true }, paint: { 'text-color': '#141a28' } });
    map.addLayer({ id: 'me-halo', type: 'circle', source: 'me', paint: { 'circle-radius': 22, 'circle-color': COLORS.route, 'circle-opacity': 0.18 } });
    map.addLayer({ id: 'me', type: 'circle', source: 'me', paint: { 'circle-radius': 8, 'circle-color': COLORS.route, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 3 } });
    mapReady = true;
    drawMap();
}
if (ml) {
  try {
    map = new ml.Map({
      container: mapEl, style: styleUrl(), center: [33.39, 47.91], zoom: 11.5,
      attributionControl: { compact: true }, pitchWithRotate: false, dragRotate: false,
    });
  } catch { map = null; /* no WebGL: the list, the turns and the codes still work */ }
}
if (map) {
  map.on('styleimagemissing', (e) => { if (!map.hasImage(e.id)) map.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) }); });
  let first = true;
  map.once('load', () => { const c = mapEl.querySelector('.maplibregl-ctrl-attrib'); if (c) { c.classList.remove('maplibregl-compact-show'); c.removeAttribute('open'); } });
  map.on('style.load', () => { setupMap(); if (first) { first = false; fitStops(); } });
  const reload = () => { mapReady = false; map.setStyle(styleUrl(), { diff: false }); };
  scheme.addEventListener('change', reload);
  addEventListener('online', () => { if (!mapReady) reload(); });
  map.on('click', (e) => {
    if (!mapReady) return;
    const r = 14, hit = map.queryRenderedFeatures([[e.point.x - r, e.point.y - r], [e.point.x + r, e.point.y + r]], { layers: ['stops'] })[0];
    if (hit) openStop(hit.properties.id);
  });
  map.on('dragstart', () => { if (nav.on) setFollowing(false); });
  // A long press offers the building there: for addresses the search does not know.
  let press = 0;
  const cancel = () => clearTimeout(press);
  map.on('touchstart', (e) => { cancel(); if (e.originalEvent.touches.length === 1) press = setTimeout(() => offerHouse(e.lngLat), 550); });
  for (const ev of ['touchend', 'touchmove', 'touchcancel', 'dragstart', 'zoomstart']) map.on(ev, cancel);
  map.on('contextmenu', (e) => { if (!('ontouchstart' in window)) offerHouse(e.lngLat); });
}
async function offerHouse(ll) {
  if (native && native.vibrate) native.vibrate(20);
  let hs = null;
  try { [hs] = await engine.housesNear(ll.lng, ll.lat, 60); } catch { toast(T.offline); return; }
  if (!hs) { toast(T.noHouseHere); return; }
  toast(addrOf(hs), T.addShort, () => { if (addHouse(hs)) changed(); });
}
const empty = () => ({ type: 'FeatureCollection', features: [] });

function fitStops() {
  if (!mapReady || nav.on) return;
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
async function replan() {
  const seq = ++planSeq;
  const active = state.stops.filter((s) => !s.done);
  const legs = [];
  let from = me;
  for (const s of active) {
    legs.push(from ? await engine.route(from, s, state.settings.by) : { m: 0, coords: [], street: false });
    from = s;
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
  if (nav.on) steer().then(drawMap);
}
const nextStop = () => state.stops.find((s) => !s.done);
const planOf = (s) => plan.items.find((p) => p.stop.id === s.id);

function drawMap() {
  if (!mapReady) return;
  const feats = [];
  const active = state.stops.filter((s) => !s.done);
  state.stops.forEach((s) => {
    const p = planOf(s);
    feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
      properties: { id: s.id, n: s.done ? '✓' : String(active.indexOf(s) + 1), p: s.done ? 'done' : p ? p.power : 'unknown', next: active[0] === s } });
  });
  // Done stops under the rest.
  feats.sort((a, b) => (a.properties.p === 'done' ? -1 : 0) - (b.properties.p === 'done' ? -1 : 0));
  map.getSource('stops').setData({ type: 'FeatureCollection', features: feats });
  const line = [];
  plan.items.forEach((p, i) => { if (i === 0 && nav.on) return; if (p.leg && p.leg.coords.length) line.push(...p.leg.coords); });
  map.getSource('route').setData(line.length > 1 ? { type: 'Feature', geometry: { type: 'LineString', coordinates: line }, properties: {} } : empty());
  map.getSource('nav').setData(nav.on && nav.ahead && nav.ahead.length > 1 ? { type: 'Feature', geometry: { type: 'LineString', coordinates: nav.ahead }, properties: {} } : empty());
  map.getSource('me').setData(me ? { type: 'Feature', geometry: { type: 'Point', coordinates: [me.lon, me.lat] }, properties: {} } : empty());
}

// ---------------------------------------------------------------- the sheet: next door and the list

const powerText = (p) => (T.power[p] || T.power.unknown);
function doorChips(s, big) {
  const e = s.extras || {};
  const wrap = h('div', { class: big ? 'door door-big' : 'door' });
  if (e.code) wrap.append(h('span', { class: 'chip chip-code' }, h('small', null, T.codeShort), h('b', null, e.code)));
  if (e.entrance) wrap.append(h('span', { class: 'chip' }, h('small', null, T.entranceShort), h('b', null, e.entrance)));
  if (e.floor) wrap.append(h('span', { class: 'chip' }, h('small', null, T.floorShort), h('b', null, e.floor)));
  if (e.flat) wrap.append(h('span', { class: 'chip' }, h('small', null, T.flatShort), h('b', null, e.flat)));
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
    h('button', { class: 'next-title', type: 'button', 'aria-label': `${addrOf(s)}. ${T.edit}`, onclick: () => openStop(s.id) },
      h('span', { class: 'eyebrow' }, here ? T.arrived : T.next),
      h('span', { class: 'next-addr' }, addrOf(s)),
      h('span', { class: 'meta' }, nextMeta(s, p))),
    icon('edit', 20));
  if (s.by) card.append(h('p', { class: 'warn' }, T.approx(s.by)));
  const chips = doorChips(s, here);
  if (chips) card.append(chips);
  if (!(here && power === 'off')) card.append(h('p', { class: 'power' }, h('i', { class: 'dot', 'aria-hidden': 'true' }), powerLine(s, p)));
  if (power === 'off') card.append(h('p', { class: 'warn' }, here ? T.powerWarnHere : T.powerWarn));
  return card;
}

/** The buttons under the thumb: what the courier does next is always the wide one. */
function renderDock() {
  const s = nextStop();
  const small = (name, label, fn, attrs) => h('button', { class: 'dock-btn', type: 'button', onclick: fn, ...attrs }, icon(name, 24), h('span', null, label));
  const kids = [];
  if (!state.stops.length) {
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
  const sig = kids.map((k) => k.textContent + (k.href || '')).join('|') + (s ? s.id : '');
  if (dock.dataset.sig === sig) return;
  dock.dataset.sig = sig;
  dock.replaceChildren(...kids);
}

function render() {
  renderDock();
  const all = state.stops, active = all.filter((s) => !s.done), done = all.length - active.length;
  const out = [];
  if (!all.length) {
    out.push(h('div', { class: 'empty' }, h('h2', null, T.emptyTitle), h('p', null, T.emptyText)));
  } else {
    const nc = nextCard();
    if (nc) out.push(nc); else out.push(h('div', { class: 'empty' }, h('h2', null, T.allDone), h('p', null, T.doneCount(done, all.length))));
    if (nc) {
      const sum = [T.stops(active.length), plan.m ? T.km(plan.m) : null, plan.end ? T.finish(clock(plan.end)) : null].filter(Boolean).join(' · ');
      out.push(h('div', { class: 'summary' },
        h('div', null, h('b', null, sum), done ? h('span', null, T.doneCount(done, all.length)) : null),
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
  const bits = s.done ? [T.delivered] : [p && p.eta ? T.at(clock(p.eta)) : null, p ? powerText(p.power) : null, s.by ? '≈ ' + s.by : null, e.entrance ? `${T.entranceShort} ${e.entrance}` : null, e.code ? `${T.codeShort} ${e.code}` : null];
  li.append(
    h('span', { class: 'n', 'aria-hidden': 'true' }, s.done ? icon('check', 16) : String(n)),
    h('button', { class: 'row-main', type: 'button', onclick: () => openStop(s.id) }, h('b', null, addrOf(s)), h('span', null, bits.filter(Boolean).join(' · '))),
  );
  const tools = h('span', { class: 'row-tools' });
  if (s.done) tools.append(h('button', { class: 'icon-btn', type: 'button', 'aria-label': T.undo, title: T.undo, onclick: () => { s.done = false; const i = state.stops.indexOf(s); state.stops.splice(i, 1); const at = state.stops.findIndex((x) => x.done); state.stops.splice(at < 0 ? state.stops.length : at, 0, s); resetLeg(); changed(); } }, icon('back', 18)));
  else tools.append(h('button', { class: 'icon-btn', type: 'button', 'aria-label': T.moveUp, title: T.moveUp, onclick: () => moveUp(s.id) }, icon('up', 18)));
  li.append(tools);
  return li;
}

function changed() { save(); render(); replan(); }
/** The next stop may be another one now: the way to it is found again. */
function resetLeg() { nav.leg = null; nav.left = null; nav.ahead = null; nav.arrived = false; nav.buzzed = false; nav.turnAt = ''; }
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
function markDone(id) {
  const s = state.stops.find((x) => x.id === id);
  if (!s) return;
  rememberDoor(s);
  if (native && native.vibrate) native.vibrate(30);
  undoable(`${T.delivered}: ${addrOf(s)}`, () => {
    s.done = true;
    // Done stops go to the end, in the order they were done.
    state.stops.splice(state.stops.indexOf(s), 1);
    state.stops.push(s);
    resetLeg();
    if (!nextStop()) stopNav();
    changed();
  });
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
  try { order = await engine.order(active, me, state.settings.by); } finally { sorting = false; }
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
    item(T.paste, () => openAdd('paste')),
    nav.on ? item(T.add, () => openAdd()) : null,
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

function addHouse(house, extras, raw) {
  const k = doorKey(house);
  if (state.stops.some((s) => !s.done && doorKey(s) === k)) { toast(T.alreadyIn); return false; }
  const known = doors[k] || {};
  state.stops.push({ id: uid(), lon: house.lon, lat: house.lat, city: house.city, street: house.street, number: house.number,
    region: house.region, groups: house.groups, est: house.est, home: house.home, by: house.by, extras: { ...known, ...clean(extras) }, done: false, raw: raw || '' });
  state.sorted = false;
  // The first address sets the courier's city, so later searches look there first.
  if (!state.settings.city && house.city) state.settings.city = house.city;
  return true;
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
function closePanel() {
  if (layer.hidden) return;
  layer.hidden = true;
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
    panel(T.add, out, input);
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
  panel(T.paste, [area, out], go);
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
  const e = { ...(s.extras || {}) };
  const p = planOf(s);
  const field = (key, label, attrs) => h('label', { class: 'field' + (key === 'note' ? ' field-wide' : '') }, h('span', null, label),
    key === 'note'
      ? h('textarea', { class: 'field-input', rows: '2', oninput: (ev) => { e[key] = ev.target.value.trim(); } }, e[key] || '')
      : h('input', { class: 'field-input', autocomplete: 'off', value: e[key] || '', ...attrs, oninput: (ev) => { e[key] = ev.target.value.trim(); } }));
  const now = engine.houseState(s, new Date()), change = engine.nextChange(s, new Date());
  const store = () => { s.extras = clean(e); rememberDoor(s); changed(); };
  const other = (name, label, fn, cls) => h('button', { class: 'btn ' + (cls || 'btn-quiet'), type: 'button', onclick: fn }, icon(name, 20), label);
  panel(addrOf(s), [
    s.city ? h('p', { class: 'meta' }, s.city) : null,
    s.by ? h('p', { class: 'warn' }, T.approx(s.by)) : null,
    h('div', { class: 'power-grid' },
      h('p', { class: 'power', 'data-power': now }, h('i', { class: 'dot' }), T.nowLabel + ': ' + powerText(now) + (change ? ' ' + T.until(clock(change)) : '')),
      p && p.eta ? h('p', { class: 'power', 'data-power': p.power }, h('i', { class: 'dot' }), T.arrivalLabel(clock(p.eta)) + ': ' + powerText(p.power)) : null),
    h('div', { class: 'actions actions-quiet' },
      h('button', { class: 'btn btn-danger', type: 'button', onclick: () => {
        onClose = null; goBack();
        undoable(`${T.removed}: ${addrOf(s)}`, () => { const was = nextStop(); state.stops.splice(state.stops.indexOf(s), 1); if (was === s) resetLeg(); if (!nextStop()) stopNav(); changed(); });
      } }, T.remove),
      other('maps', T.openMaps, () => openMaps(s)),
      !s.done && nextStop() !== s ? other('straight', T.goHere, () => {
        state.stops.splice(state.stops.indexOf(s), 1); state.stops.unshift(s); state.sorted = true; resetLeg(); goBack();
      }) : null),
    h('div', { class: 'fields' },
      field('note', T.note),
      field('phone', T.phone, { inputmode: 'tel' }),
      field('flat', T.flat, {}),
      field('floor', T.floor, { inputmode: 'numeric' }),
      field('entrance', T.entrance, { inputmode: 'numeric' }),
      field('code', T.code, { inputmode: 'text', autocapitalize: 'off', class: 'field-input field-code' })),
  ], [h('button', { class: 'btn btn-primary', type: 'button', onclick: goBack }, T.ready),
    e.phone ? callLink(s, 'dock-btn', icon('phone', 24), h('span', null, T.callShort)) : null], store); // what is typed is kept however the page is closed
  layer.querySelector('.panel-body').classList.add('from-bottom');
}
function openMaps(s) {
  if (native && native.openMaps) native.openMaps(s.lat, s.lon, addrOf(s) + ', ' + s.city);
  else window.open(`https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lon}`, '_blank');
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
  panel(T.settings, [
    h('p', { class: 'about' }, T.about + (native && native.version ? ' · ' + native.version() : '')),
    h('section', { class: 'set' }, h('h3', null, T.language), h('div', { class: 'seg', role: 'radiogroup' }, [['uk', 'Українська'], ['ru', 'Русский'], ['en', 'English']].map(([v, label]) =>
      h('button', { type: 'button', role: 'radio', 'aria-checked': String(pickLang(st.lang) === v), onclick: () => { st.lang = v; save(); location.reload(); } }, label)))),
    h('section', { class: 'set' }, h('h3', null, T.transport), seg('by', [['walk', T.walk], ['bike', T.bike], ['car', T.car]])),
    h('section', { class: 'set' }, h('h3', null, T.stopMin), stepper),
    h('section', { class: 'set' }, h('h3', null, T.arriveRadius), seg('radius', [[20, T.meters(20)], [35, T.meters(35)], [60, T.meters(60)]])),
    h('section', { class: 'set' }, h('h3', null, T.city), h('p', { class: 'hint' }, T.cityHint),
      h('input', { class: 'field-input', value: st.city, placeholder: 'Кривий Ріг', oninput: (ev) => { st.city = ev.target.value.trim(); save(); } })),
  ], h('button', { class: 'btn btn-primary', type: 'button', onclick: goBack }, T.ready));
  layer.querySelector('.panel-body').classList.add('from-bottom');
}

// ---------------------------------------------------------------- navigation

const nav = { on: false, leg: null, legFor: null, ahead: null, left: null, arrived: false, buzzed: false, routing: false, lastRoute: 0, turnAt: '' };
let following = true, watchId = null;
function setFollowing(on) { following = on; follow.classList.toggle('is-off', nav.on && !on); }

function startNav() {
  if (!navigator.geolocation) { toast(T.noLocation); return; }
  nav.on = true;
  resetLeg();
  setFollowing(true);
  if (native && native.keepScreenOn) native.keepScreenOn(true);
  setTall(false);
  document.body.classList.add('is-nav');
  watch();
  render();
  if (me) steer().then(() => { drawMap(); moveCamera(true); }); else toast(T.locating);
}
function stopNav() {
  const was = nav.on;
  nav.on = false;
  try { localStorage.removeItem(TRIP); } catch { /* full */ }
  resetLeg();
  banner.hidden = true;
  setFollowing(true);
  document.body.classList.remove('is-nav');
  if (native && native.keepScreenOn) native.keepScreenOn(false);
  if (was && mapReady) { map.easeTo({ pitch: 0, bearing: 0, duration: 0 }); fitStops(); }
  render(); drawMap();
}
function locateMe() {
  watch();
  if (nav.on) { setFollowing(true); moveCamera(true); return; }
  if (!me) { toast(T.locating); wantMe = true; return; }
  if (mapReady) map.easeTo({ center: [me.lon, me.lat], zoom: Math.max(map.getZoom(), 15.5), padding: { top: 0, bottom: sheet.offsetHeight, left: 0, right: 0 }, duration: 500 });
}
let wantMe = false, lastFix = 0;
// The phone sometimes stops sending the position without an error (after another app was on top):
// when nothing comes for a while, ask for it anew.
setInterval(() => {
  if (watchId == null || document.hidden || Date.now() - lastFix < (nav.on ? 8000 : 30000)) return;
  navigator.geolocation.clearWatch(watchId);
  watchId = null;
  watch();
}, 4000);
function watch() {
  if (watchId != null || !navigator.geolocation) return;
  lastFix = Date.now();
  watchId = navigator.geolocation.watchPosition(onPosition, (err) => {
    // Refused: forget the watch, so that the next press asks again.
    if (err.code === 1) { navigator.geolocation.clearWatch(watchId); watchId = null; }
    if (nav.on && !me) toast(T.noLocation);
  }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 30000 });
}
async function onPosition(pos) {
  const c = pos.coords, prev = me, now = Date.now();
  lastFix = now;
  // A rough fix (cell towers, a cold start) does not replace a fresh good one: it would look like a detour.
  if (prev && c.accuracy > 80 && c.accuracy > prev.acc * 2 && now - prev.at < 20000) return;
  const here = { lon: c.longitude, lat: c.latitude };
  const moving = c.heading != null && !Number.isNaN(c.heading) && (c.speed || 0) > 1;
  const heading = moving ? c.heading : prev && meters(prev, here) > Math.max(6, c.accuracy / 3) ? bearing(prev, here) : prev ? prev.heading : null;
  me = { ...here, acc: c.accuracy, at: now, heading };
  if (!prev) replan();
  if (nav.on) await steer();
  drawMap();
  moveCamera();
  if (wantMe) { wantMe = false; locateMe(); }
}
async function steer() {
  const s = nextStop();
  if (!s || !me || !nav.on) return;
  try { localStorage.setItem(TRIP, String(Date.now())); } catch { /* full */ }
  if (nav.legFor !== s.id) { resetLeg(); nav.legFor = s.id; }
  const d = meters(me, s);
  // A new way when there is none, or the courier left it: further than 40 m, or than the GPS is sure of.
  const off = nav.leg ? remaining(nav.leg.coords, me).off : Infinity;
  if ((!nav.leg || (off > Math.max(40, me.acc) && Date.now() - nav.lastRoute > 4000)) && !nav.routing) {
    nav.routing = true; nav.lastRoute = Date.now();
    if (nav.leg) toast(T.offRoute);
    let leg = null;
    try { leg = await engine.route({ lon: me.lon, lat: me.lat }, s, state.settings.by); } finally { nav.routing = false; }
    // "Delivered" may have been pressed meanwhile: this way leads to the stop before.
    if (nextStop() !== s || !nav.on) return;
    nav.leg = leg;
  }
  const rest = nav.leg ? remaining(nav.leg.coords, me) : { coords: [[me.lon, me.lat], [s.lon, s.lat]], ahead: [[me.lon, me.lat], [s.lon, s.lat]] };
  nav.ahead = rest.coords;
  nav.left = lengthM(rest.ahead);
  const radius = state.settings.radius;
  const arrived = d <= (nav.arrived ? radius + 25 : radius); // no flicker at the edge
  if (arrived && !nav.buzzed) { nav.buzzed = true; buzz(250); setTall(false); }
  if (arrived !== nav.arrived) { nav.arrived = arrived; render(); } else updateNextMeta(s);
  // The banner: the next turn, or "you are here".
  const t = arrived ? { turn: 'arrive', m: 0 } : nextTurn(rest.ahead);
  if (t.turn !== 'arrive' && t.m < (state.settings.by === 'walk' ? 25 : 60)) {
    const key = s.id + Math.round((nav.left - t.m) / 25); // one short buzz before each turn
    if (key !== nav.turnAt) { nav.turnAt = key; buzz(70); }
  }
  const speed = SPEEDS[state.settings.by] || SPEEDS.bike;
  const left = T.remaining(T.km(nav.left), T.min(nav.left / 1000 / speed * 60));
  banner.replaceChildren(
    h('span', { class: 'turn' }, icon(t.turn, 48)),
    h('div', { class: 'turn-text' },
      h('b', null, arrived ? T.arrived : t.turn === 'arrive' ? `${T.km(t.m)} ${T.turn.arrive}` : `${T.km(t.m)} ${T.turn[t.turn]}`),
      h('span', null, arrived ? addrOf(s) : nav.leg && !nav.leg.street ? T.noStreets : left)));
  banner.classList.toggle('is-here', arrived);
  banner.hidden = false;
}
function buzz(ms) { if (native && native.vibrate) native.vibrate(ms); else if (navigator.vibrate) navigator.vibrate(ms); }
function updateNextMeta(s) {
  const meta = sheetBody.querySelector('.next .meta');
  if (meta) meta.textContent = nextMeta(s, planOf(s));
}
function moveCamera(force) {
  if (!mapReady || !me || !nav.on || (!following && !force)) return;
  map.easeTo({ center: [me.lon, me.lat], zoom: force ? 16.8 : Math.max(map.getZoom(), 15), bearing: me.heading ?? map.getBearing(), pitch: 45,
    padding: { top: 200, bottom: sheet.offsetHeight + 10, left: 0, right: 0 }, duration: force ? 600 : 900 });
}
// ETA and power at each stop move with the courier: refresh the plan every half minute.
setInterval(() => { if (state.stops.length && !document.hidden) replan(); }, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && state.stops.length) replan(); });
/** Saved stops take their groups from the data again: operators renumber them. */
async function refreshStops() {
  let any = false;
  for (const s of [...state.stops]) { if (!s.done) try { any = (await engine.refresh(s)) || any; } catch { return; } }
  if (any) changed();
}

// ---------------------------------------------------------------- the Android shell talks to us here

window.porih = {
  receiveShare,
  /** The back button: closes what is open; false when there is nothing to close. */
  back() {
    if (document.querySelector('.menu')) { document.querySelector('.menu').remove(); return true; }
    if (!layer.hidden) { history.back(); return true; }
    if (sheet.classList.contains('is-tall')) { setTall(false); return true; }
    if (nav.on) { stopNav(); return true; }
    return false;
  },
};

// ---------------------------------------------------------------- start

render();
replan();
refreshStops();
if (native) watch(); // the app: location is the point of it, and the system asks once
else if (navigator.geolocation && navigator.permissions) {
  // Show where the courier is when location is already allowed; ask only on "Start".
  navigator.permissions.query({ name: 'geolocation' }).then((r) => { if (r.state === 'granted') watch(); }).catch(() => {});
}
if (nextStop() && Date.now() - Number(localStorage.getItem(TRIP) || 0) < 20 * 60000) startNav();
const pending = native && native.takeShared ? native.takeShared() : null;
if (pending) receiveShare(pending);
