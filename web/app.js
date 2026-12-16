// Поріг: the courier's day on one screen. The map with the way, the next door, and the list.
import { createEngine, parseLine, splitAddresses, bestOrder, timeline, nextTurn, remaining, lengthM, meters, bearing, clock, SPEEDS } from './engine.js';
import { TEXTS, pickLang } from './i18n.js';

const native = typeof window !== 'undefined' ? window.PorihApp : undefined; // the Android shell, when there is one
const STORE = 'porih-state-v1';
const DOORS = 'porih-doors-v1';

// ---------------------------------------------------------------- state

const saved = (() => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } })();
const state = {
  stops: saved.stops || [],
  settings: { by: 'bike', stopMin: 3, city: '', radius: 35, lang: '', ...(saved.settings || {}) },
};
let doors = (() => { try { return JSON.parse(localStorage.getItem(DOORS)) || {}; } catch { return {}; } })();
const T = TEXTS[pickLang(state.settings.lang)];
document.documentElement.lang = pickLang(state.settings.lang);

function save() {
  try { localStorage.setItem(STORE, JSON.stringify({ stops: state.stops, settings: state.settings })); } catch { /* storage full: keep going */ }
}
const doorKey = (s) => [s.city, s.street, s.number].join('|').toLowerCase();
function rememberDoor(s) {
  const e = s.extras || {};
  if (Object.values(e).some(Boolean)) { doors[doorKey(s)] = e; try { localStorage.setItem(DOORS, JSON.stringify(doors)); } catch { /* full */ } }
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
function toast(text) {
  const el = document.querySelector('.toast');
  el.textContent = text;
  el.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('is-on'), 2600);
}

// ---------------------------------------------------------------- layout

const app = document.getElementById('app');
const mapEl = h('div', { class: 'map', id: 'map' });
const banner = h('div', { class: 'banner', hidden: true, role: 'status', 'aria-live': 'polite' });
const topbar = h('header', { class: 'topbar' },
  h('div', { class: 'brand', 'aria-label': T.appName }, h('span', { class: 'brand-mark', 'aria-hidden': 'true' }), T.appName),
  h('div', { class: 'top-tools' },
    h('button', { class: 'fab', type: 'button', 'aria-label': T.settings, title: T.settings, onclick: () => openSettings() }, icon('gear'))));
const follow = h('button', { class: 'fab follow', type: 'button', hidden: true, 'aria-label': T.locating, onclick: () => { following = true; follow.hidden = true; moveCamera(true); } }, icon('locate'));
const sheet = h('section', { class: 'sheet', 'aria-label': T.appName });
const handle = h('button', { class: 'handle', type: 'button', 'aria-label': T.appName, onclick: () => setTall(!sheet.classList.contains('is-tall')) });
const sheetBody = h('div', { class: 'sheet-body' });
sheet.append(handle, sheetBody);
const layer = h('div', { class: 'layer', hidden: true });
app.append(mapEl, topbar, banner, follow, sheet, layer, h('div', { class: 'toast', role: 'status', 'aria-live': 'polite' }));

function setTall(on) { sheet.classList.toggle('is-tall', on); }

// ---------------------------------------------------------------- the map

const dark = matchMedia('(prefers-color-scheme: dark)').matches;
const COLORS = dark
  ? { route: '#5b9bff', casing: '#0d2a5c', on: '#ffc94d', off: '#7d879e', maybe: '#ff8a3d', unknown: '#4a5470', done: '#3fbf8a', ink: '#0f141f', text: '#f1f4fa' }
  : { route: '#2f6fe8', casing: '#ffffff', on: '#f2ad1d', off: '#8d95a5', maybe: '#e0701a', unknown: '#b9c0ce', done: '#2a9d6e', ink: '#ffffff', text: '#141a28' };
let map = null, mapReady = false;
const ml = window.maplibregl;
if (ml) {
  map = new ml.Map({
    container: mapEl,
    style: window.PORIH_STYLE || (dark ? 'https://tiles.openfreemap.org/styles/dark' : 'https://tiles.openfreemap.org/styles/positron'),
    center: [33.39, 47.91], zoom: 11.5, attributionControl: { compact: true }, pitchWithRotate: false, dragRotate: false,
  });
  map.on('styleimagemissing', (e) => { if (!map.hasImage(e.id)) map.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) }); });
  map.on('load', () => {
    for (const l of map.getStyle().layers || []) {
      if (l.type === 'symbol' && ['transportation_name', 'place', 'poi'].includes(l['source-layer'])) {
        try { map.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', 'name:uk'], ['get', 'name']]); } catch { /* keep */ }
      }
    }
    const firstLabel = (map.getStyle().layers || []).find((l) => l.type === 'symbol');
    const before = firstLabel && firstLabel.id;
    map.addSource('route', { type: 'geojson', data: empty() });
    map.addSource('nav', { type: 'geojson', data: empty() });
    map.addSource('stops', { type: 'geojson', data: empty() });
    map.addSource('me', { type: 'geojson', data: empty() });
    map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': COLORS.casing, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 4, 17, 11], 'line-opacity': 0.7 } }, before);
    map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': COLORS.route, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2, 17, 6], 'line-opacity': 0.55 } }, before);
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
    map.on('click', 'stops', (e) => { const id = e.features[0] && e.features[0].properties.id; if (id) openStop(id); });
    map.on('mouseenter', 'stops', () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', 'stops', () => { map.getCanvas().style.cursor = ''; });
    map.on('dragstart', () => { if (nav.on) { following = false; follow.hidden = false; } });
    mapReady = true;
    drawMap();
    fitStops();
  });
}
const empty = () => ({ type: 'FeatureCollection', features: [] });

function fitStops() {
  if (!mapReady || nav.on) return;
  const pts = state.stops.filter((s) => !s.done).map((s) => [s.lon, s.lat]);
  if (me) pts.push([me.lon, me.lat]);
  if (!pts.length) return;
  if (pts.length === 1) { map.jumpTo({ center: pts[0], zoom: 15 }); return; }
  const b = pts.reduce((bb, p) => bb.extend(p), new ml.LngLatBounds(pts[0], pts[0]));
  map.fitBounds(b, { padding: { top: 90, bottom: sheet.offsetHeight + 40, left: 50, right: 50 }, maxZoom: 16, duration: 0 });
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
    legs.push(from ? await engine.route(from, s) : { m: 0, coords: [], street: false });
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
}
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

function nextCard() {
  const p = plan.items[0];
  if (!p) return null;
  const s = p.stop;
  const here = nav.on && nav.arrived;
  const card = h('article', { class: 'next' + (here ? ' is-here' : ''), 'data-power': p.power });
  const meta = [s.city, nav.on && nav.left != null ? T.km(nav.left) : p.leg && p.leg.m ? T.km(p.leg.m) : null, p.eta ? T.at(clock(p.eta)) : null].filter(Boolean).join(' · ');
  card.append(
    h('div', { class: 'next-top' },
      h('span', { class: 'badge' }, '1'),
      h('div', { class: 'next-title' },
        h('p', { class: 'eyebrow' }, here ? T.arrived : T.next),
        h('h2', null, addrOf(s)),
        h('p', { class: 'meta' }, meta)),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': T.edit, title: T.edit, onclick: () => openStop(s.id) }, icon('edit', 20))),
    h('p', { class: 'power' }, h('i', { class: 'dot', 'aria-hidden': 'true' }), powerText(p.power) + (p.eta && !here ? ' ' + T.at(clock(p.eta)) : '')),
  );
  const chips = doorChips(s, here);
  if (chips) card.append(chips);
  if (p.power === 'off' && !here) card.append(h('p', { class: 'warn' }, T.powerWarn));
  const actions = h('div', { class: 'actions' });
  if (!nav.on) {
    actions.append(h('button', { class: 'btn btn-primary', type: 'button', onclick: startNav }, T.start));
  } else {
    actions.append(
      h('button', { class: 'btn btn-primary btn-done', type: 'button', onclick: () => markDone(s.id) }, icon('check', 20), T.delivered),
      h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => skip(s.id) }, T.skip),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': T.stop, title: T.stop, onclick: stopNav }, icon('stopNav', 20)));
  }
  card.append(actions);
  return card;
}

function render() {
  sheetBody.replaceChildren();
  const all = state.stops, active = all.filter((s) => !s.done), done = all.length - active.length;
  if (!all.length) {
    sheetBody.append(h('div', { class: 'empty' },
      h('h2', null, T.emptyTitle),
      h('p', null, T.emptyText),
      h('div', { class: 'actions' },
        h('button', { class: 'btn btn-primary', type: 'button', onclick: () => openAdd() }, icon('plus', 20), T.add),
        h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => openAdd('paste') }, icon('paste', 20), T.paste))));
    return;
  }
  // Summary line and the tools.
  const sum = [T.stops(active.length), plan.m ? T.km(plan.m) : null, plan.end ? T.finish(clock(plan.end)) : null].filter(Boolean).join(' · ');
  sheetBody.append(h('div', { class: 'summary' },
    h('div', null, h('b', null, sum), done ? h('span', null, T.doneCount(done, all.length)) : null),
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': T.settings, 'aria-haspopup': 'menu', onclick: (e) => openMenu(e.currentTarget) }, icon('more', 20))));
  const nc = nextCard();
  if (nc) sheetBody.append(nc);
  // The rest of the way.
  const list = h('ol', { class: 'list' });
  active.slice(1).forEach((s, i) => list.append(row(s, i + 2)));
  all.filter((s) => s.done).forEach((s) => list.append(row(s, null)));
  if (list.children.length) sheetBody.append(list);
  sheetBody.append(h('div', { class: 'actions actions-add' },
    h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => openAdd() }, icon('plus', 20), T.addShort),
    h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => openAdd('paste') }, icon('paste', 20), T.paste)));
}

function row(s, n) {
  const p = planOf(s);
  const li = h('li', { class: 'row' + (s.done ? ' is-done' : ''), 'data-power': s.done ? 'done' : p ? p.power : 'unknown' });
  const e = s.extras || {};
  const bits = s.done ? [T.delivered] : [p && p.eta ? T.at(clock(p.eta)) : null, p ? powerText(p.power) : null, e.entrance ? `${T.entranceShort} ${e.entrance}` : null, e.code ? `${T.codeShort} ${e.code}` : null];
  li.append(
    h('span', { class: 'n', 'aria-hidden': 'true' }, s.done ? icon('check', 16) : String(n)),
    h('button', { class: 'row-main', type: 'button', onclick: () => openStop(s.id) }, h('b', null, addrOf(s)), h('span', null, bits.filter(Boolean).join(' · '))),
  );
  const tools = h('span', { class: 'row-tools' });
  if (s.done) tools.append(h('button', { class: 'icon-btn', type: 'button', 'aria-label': T.undo, title: T.undo, onclick: () => { s.done = false; changed(); } }, icon('back', 18)));
  else tools.append(h('button', { class: 'icon-btn', type: 'button', 'aria-label': T.moveUp, title: T.moveUp, onclick: () => moveUp(s.id) }, icon('up', 18)));
  li.append(tools);
  return li;
}

function changed() { save(); render(); replan(); }
function moveUp(id) {
  const i = state.stops.findIndex((s) => s.id === id);
  // Up past done stops too: only the order of what is left matters.
  let j = i - 1;
  while (j >= 0 && state.stops[j].done) j--;
  if (j < 0) return;
  const [s] = state.stops.splice(i, 1);
  state.stops.splice(j, 0, s);
  nav.leg = null;
  changed();
}
function markDone(id) {
  const s = state.stops.find((x) => x.id === id);
  if (!s) return;
  s.done = true;
  rememberDoor(s);
  // Done stops go to the end, in the order they were done.
  state.stops.splice(state.stops.indexOf(s), 1);
  state.stops.push(s);
  nav.leg = null; nav.arrived = false; nav.buzzed = false;
  if (native && native.vibrate) native.vibrate(30);
  if (!state.stops.some((x) => !x.done)) stopNav();
  changed();
}
function skip(id) {
  const i = state.stops.findIndex((s) => s.id === id);
  const s = state.stops.splice(i, 1)[0];
  const lastActive = state.stops.map((x) => !x.done).lastIndexOf(true);
  state.stops.splice(lastActive + 1, 0, s);
  nav.leg = null; nav.arrived = false; nav.buzzed = false;
  changed();
}
function optimize() {
  const active = state.stops.filter((s) => !s.done);
  const order = bestOrder(active, me);
  state.stops = [...order.map((i) => active[i]), ...state.stops.filter((s) => s.done)];
  nav.leg = null;
  changed();
  fitStops();
}

function openMenu(anchor) {
  const close = () => { menu.remove(); document.removeEventListener('pointerdown', outside, true); };
  const outside = (e) => { if (!menu.contains(e.target)) close(); };
  const item = (text, fn) => h('button', { type: 'button', role: 'menuitem', onclick: () => { close(); fn(); } }, text);
  const menu = h('div', { class: 'menu', role: 'menu' },
    item(T.optimize, optimize),
    state.stops.some((s) => s.done) ? item(T.clearDone, () => { state.stops = state.stops.filter((s) => !s.done); changed(); }) : null,
    item(T.clearAll, () => { if (confirm(T.confirmClear)) { stopNav(); state.stops = []; changed(); } }));
  const r = anchor.getBoundingClientRect();
  menu.style.top = (r.bottom + 6) + 'px';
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
    region: house.region, groups: house.groups, est: house.est, extras: { ...known, ...clean(extras) }, done: false, raw: raw || '' });
  // The first address sets the courier's city, so later searches look there first.
  if (!state.settings.city && house.city) state.settings.city = house.city;
  return true;
}
const clean = (e) => Object.fromEntries(Object.entries(e || {}).filter(([, v]) => v));

function panel(title, body, onBack) {
  layer.replaceChildren(h('div', { class: 'panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('header', { class: 'panel-head' },
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': T.back, onclick: onBack || closePanel }, icon('back')),
      h('h2', null, title)),
    h('div', { class: 'panel-body' }, body)));
  layer.hidden = false;
  history.pushState({ panel: true }, '');
}
function closePanel() {
  if (layer.hidden) return false;
  layer.hidden = true;
  layer.replaceChildren();
  return true;
}
addEventListener('popstate', () => { closePanel(); });

function openAdd(mode) {
  const input = h('input', { type: 'search', class: 'field-input', placeholder: T.searchPlaceholder, autocomplete: 'off', enterkeyhint: 'search', 'aria-label': T.searchPlaceholder });
  const results = h('ul', { class: 'results', role: 'listbox' });
  const hint = h('p', { class: 'hint' }, T.searchHint);
  const area = h('textarea', { class: 'field-input area', rows: '6', placeholder: T.pastePlaceholder, 'aria-label': T.paste });
  const parsed = h('div', { class: 'parsed' });
  let seq = 0, timer = 0;
  async function run() {
    const q = input.value.trim();
    const my = ++seq;
    if (q.length < 3) { results.replaceChildren(); hint.hidden = false; return; }
    hint.hidden = true;
    let found = [];
    try { found = await engine.search(q, state.settings.city, me); } catch { /* offline */ }
    if (my !== seq) return;
    results.replaceChildren();
    if (!found.length) { results.append(h('li', { class: 'res-note' }, T.searchNone)); return; }
    const { number } = parseLine(q);
    for (const f of found) {
      const li = h('li', { class: 'res' + (f.house ? '' : ' is-street'), role: 'option', tabindex: '0' },
        h('b', null, f.street + (number ? ', ' + number : '')),
        h('span', null, [f.city, !number ? T.noNumber : !f.house ? T.notFoundHouse : null].filter(Boolean).join(' · ')));
      const pick = () => {
        if (f.house) {
          if (addHouse(f.house, parseLine(q).extras, q)) { toast(T.added); input.value = ''; results.replaceChildren(); hint.hidden = false; changed(); }
        } else { input.value = f.street + ', '; input.focus(); }
      };
      li.addEventListener('click', pick);
      li.addEventListener('keydown', (e) => { if (e.key === 'Enter') pick(); });
      results.append(li);
    }
  }
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 180); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const f = results.querySelector('.res'); if (f) f.click(); } });

  async function recognize(text) {
    const lines = splitAddresses(text);
    parsed.replaceChildren();
    if (!lines.length) { parsed.append(h('p', { class: 'hint' }, T.searchNone)); return; }
    const list = h('ul', { class: 'parsed-list' });
    const hits = [];
    parsed.append(list);
    for (const line of lines) {
      const li = h('li', null, h('b', null, line), h('span', null, '…'));
      list.append(li);
      let g = null;
      try { g = await engine.geocode(line, state.settings.city, me); } catch { /* offline */ }
      li.classList.toggle('is-miss', !g || !g.house);
      li.lastChild.textContent = g && g.house ? `${T.found}: ${addrOf(g.house)}, ${g.house.city}` : T.notFound;
      if (g && g.house) hits.push(g);
    }
    if (hits.length) {
      parsed.append(h('button', { class: 'btn btn-primary', type: 'button', onclick: () => {
        let n = 0;
        for (const g of hits) if (addHouse(g.house, g.extras, g.raw)) n++;
        history.back(); changed(); toast(T.shared(n)); fitStops();
      } }, T.addFound(hits.length)));
    }
  }
  const pasteBtn = h('button', { class: 'btn btn-quiet', type: 'button', onclick: async () => {
    let text = '';
    try { text = native && native.readClipboard ? native.readClipboard() : await navigator.clipboard.readText(); } catch { /* not allowed: the box is there */ }
    if (text) { area.value = text; recognize(text); } else area.focus();
  } }, icon('paste', 20), T.paste);
  panel(T.add, [
    h('label', { class: 'search' }, icon('search', 20), input),
    hint, results,
    h('div', { class: 'divider' }),
    h('h3', { class: 'sub' }, T.paste),
    h('p', { class: 'hint' }, T.pasteHint),
    area,
    h('div', { class: 'actions' }, pasteBtn, h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => recognize(area.value) }, T.recognize)),
    parsed,
  ]);
  if (mode === 'paste') { area.focus(); pasteBtn.click(); } else setTimeout(() => input.focus(), 50);
}

/** Text shared to the app from another one (a delivery app, a chat, Maps). */
async function receiveShare(text) {
  const lines = splitAddresses(text);
  const one = lines.length ? lines : [text];
  let n = 0;
  for (const line of one) {
    try {
      const g = await engine.geocode(line, state.settings.city, me);
      if (g.house && addHouse(g.house, g.extras, line)) n++;
    } catch { /* offline */ }
  }
  if (n) { changed(); fitStops(); toast(T.shared(n)); } else { openAdd('paste'); document.querySelector('.area').value = text; }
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
      : h('input', { class: 'field-input', value: e[key] || '', ...attrs, oninput: (ev) => { e[key] = ev.target.value.trim(); } }));
  const now = engine.houseState(s, new Date());
  panel(addrOf(s), [
    h('p', { class: 'meta' }, s.city),
    h('div', { class: 'power-grid' },
      h('p', { class: 'power', 'data-power': now }, h('i', { class: 'dot' }), T.nowLabel + ': ' + powerText(now)),
      p && p.eta ? h('p', { class: 'power', 'data-power': p.power }, h('i', { class: 'dot' }), T.arrivalLabel(clock(p.eta)) + ': ' + powerText(p.power)) : null),
    p && p.power === 'off' ? h('p', { class: 'warn' }, T.powerWarn) : null,
    h('div', { class: 'fields' },
      field('entrance', T.entrance, { inputmode: 'numeric' }),
      field('floor', T.floor, { inputmode: 'numeric' }),
      field('flat', T.flat, {}),
      field('code', T.code, { inputmode: 'text', autocapitalize: 'off' }),
      field('note', T.note)),
    h('div', { class: 'actions' },
      h('button', { class: 'btn btn-primary', type: 'button', onclick: () => { s.extras = clean(e); rememberDoor(s); history.back(); changed(); } }, T.save)),
    h('div', { class: 'actions actions-quiet' },
      !s.done ? h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => {
        state.stops.splice(state.stops.indexOf(s), 1); state.stops.unshift(s); nav.leg = null; history.back(); changed();
      } }, T.goHere) : null,
      h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => openMaps(s) }, icon('maps', 20), T.openMaps),
      h('button', { class: 'btn btn-danger', type: 'button', onclick: () => { state.stops.splice(state.stops.indexOf(s), 1); history.back(); changed(); } }, T.remove)),
  ]);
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
    h('section', { class: 'set' }, h('h3', null, T.transport), seg('by', [['walk', T.walk], ['bike', T.bike], ['car', T.car]])),
    h('section', { class: 'set' }, h('h3', null, T.stopMin), stepper),
    h('section', { class: 'set' }, h('h3', null, T.arriveRadius), seg('radius', [[20, T.meters(20)], [35, T.meters(35)], [60, T.meters(60)]])),
    h('section', { class: 'set' }, h('h3', null, T.city), h('p', { class: 'hint' }, T.cityHint),
      h('input', { class: 'field-input', value: st.city, placeholder: 'Кривий Ріг', oninput: (ev) => { st.city = ev.target.value.trim(); save(); } })),
    h('p', { class: 'about' }, T.about + (native && native.version ? ' · ' + native.version() : '')),
  ]);
}

// ---------------------------------------------------------------- navigation

const nav = { on: false, leg: null, ahead: null, left: null, arrived: false, buzzed: false, routing: false, lastRoute: 0 };
let following = true, watchId = null;

function startNav() {
  if (!navigator.geolocation) { toast(T.noLocation); return; }
  nav.on = true; following = true; follow.hidden = true;
  if (native && native.keepScreenOn) native.keepScreenOn(true);
  setTall(false);
  document.body.classList.add('is-nav');
  watch();
  render();
  if (me) { steer().then(() => { drawMap(); moveCamera(true); }); } else toast(T.locating);
}
function stopNav() {
  nav.on = false; nav.leg = null; nav.ahead = null; nav.arrived = false;
  banner.hidden = true;
  document.body.classList.remove('is-nav');
  if (native && native.keepScreenOn) native.keepScreenOn(false);
  if (map && mapReady) map.easeTo({ pitch: 0, bearing: 0, duration: 400 });
  render(); drawMap();
}
function watch() {
  if (watchId != null || !navigator.geolocation) return;
  watchId = navigator.geolocation.watchPosition(onPosition, () => { if (nav.on && !me) toast(T.noLocation); },
    { enableHighAccuracy: true, maximumAge: 2000, timeout: 30000 });
}
async function onPosition(pos) {
  const prev = me;
  me = { lon: pos.coords.longitude, lat: pos.coords.latitude, acc: pos.coords.accuracy,
    heading: pos.coords.heading != null && !Number.isNaN(pos.coords.heading) && (pos.coords.speed || 0) > 1 ? pos.coords.heading : (prev && meters(prev, { lon: pos.coords.longitude, lat: pos.coords.latitude }) > 4 ? bearing(prev, { lon: pos.coords.longitude, lat: pos.coords.latitude }) : prev && prev.heading) };
  if (!prev) replan();
  if (nav.on) await steer();
  drawMap();
  moveCamera();
}
async function steer() {
  const p = plan.items[0];
  if (!p || !me) return;
  const s = p.stop;
  const d = meters(me, s);
  // A new way to the stop when there is none, or the courier left it by more than 40 m.
  const off = nav.leg ? remaining(nav.leg.coords, me).off : Infinity;
  if ((!nav.leg || off > 40) && !nav.routing && Date.now() - nav.lastRoute > 4000) {
    nav.routing = true; nav.lastRoute = Date.now();
    if (nav.leg) toast(T.offRoute);
    try { nav.leg = await engine.route(me, s); } finally { nav.routing = false; }
  }
  const rest = nav.leg ? remaining(nav.leg.coords, me).coords : [[me.lon, me.lat], [s.lon, s.lat]];
  nav.ahead = rest;
  nav.left = lengthM(rest);
  const arrived = d <= state.settings.radius;
  if (arrived && !nav.buzzed) { nav.buzzed = true; if (native && native.vibrate) native.vibrate(250); else if (navigator.vibrate) navigator.vibrate(250); setTall(false); }
  if (arrived !== nav.arrived) { nav.arrived = arrived; render(); }
  else updateNextMeta();
  // The banner: the next turn, or "you are here".
  const t = arrived ? { turn: 'arrive', m: 0 } : nextTurn(rest);
  const speed = SPEEDS[state.settings.by] || SPEEDS.bike;
  banner.replaceChildren(
    h('span', { class: 'turn' }, icon(t.turn, 40)),
    h('div', { class: 'turn-text' },
      h('b', null, arrived ? T.arrived : t.turn === 'arrive' ? T.km(t.m) : T.inM(T.km(t.m))),
      h('span', null, arrived ? addrOf(s) : (t.turn === 'arrive' ? T.turn.arrive + ' · ' : T.turn[t.turn] + ' · ') + T.remaining(T.km(nav.left), T.min(nav.left / 1000 / speed * 60)))));
  banner.hidden = false;
}
function updateNextMeta() {
  const meta = sheetBody.querySelector('.next .meta');
  const p = plan.items[0];
  if (meta && p) meta.textContent = [p.stop.city, nav.left != null ? T.km(nav.left) : null, p.eta ? T.at(clock(p.eta)) : null].filter(Boolean).join(' · ');
}
function moveCamera(force) {
  if (!mapReady || !me || !nav.on || (!following && !force)) return;
  map.easeTo({ center: [me.lon, me.lat], zoom: Math.max(map.getZoom(), 16.5), bearing: me.heading || map.getBearing(), pitch: 45,
    padding: { top: 140, bottom: sheet.offsetHeight + 20, left: 0, right: 0 }, duration: force ? 600 : 900 });
}
// ETA and power at each stop move with the courier: refresh the plan every half minute.
setInterval(() => { if (state.stops.length) replan(); }, 30000);

// ---------------------------------------------------------------- the Android shell talks to us here

window.porih = {
  receiveShare,
  /** The back button: closes what is open; false when there is nothing to close. */
  back() {
    if (document.querySelector('.menu')) { document.querySelector('.menu').remove(); return true; }
    if (!layer.hidden) { history.back(); return true; }
    if (sheet.classList.contains('is-tall')) { setTall(false); return true; }
    return false;
  },
};

// ---------------------------------------------------------------- start

render();
replan();
if (native) watch(); // the app: location is the point of it, and the system asks once
else if (navigator.geolocation && navigator.permissions) {
  // Show where the courier is when location is already allowed; ask only on "Start".
  navigator.permissions.query({ name: 'geolocation' }).then((r) => { if (r.state === 'granted') watch(); }).catch(() => {});
}
const pending = native && native.takeShared ? native.takeShared() : null;
if (pending) receiveShare(pending);
