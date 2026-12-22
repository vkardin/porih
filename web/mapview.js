// Поріг: the map. Buildings with numbers and power, doors, landmarks, the way and the stops, in several looks;
// a town can be saved to work without a connection.
import { toLonLat, toUnits, meters } from './engine.js';
import { foldSeen } from './doors.js';
import { THEMES, drawStyle } from './colours.js';

const HOST = 'https://tiles.openfreemap.org/';
const CACHE = 'porih-map-v1';
const EMPTY = { type: 'FeatureCollection', features: [] };
const feat = (geometry, properties) => ({ type: 'Feature', geometry, properties });
const point = (p) => ({ type: 'Point', coordinates: [p.lon, p.lat] });

export const LOOKS = ['auto', 'mint', 'full', 'light', 'sun', 'sand', 'dark', 'night'];
const PALETTE = {
  dark: { route: '#5b9bff', casing: '#0d2a5c', on: '#e0a92e', soonOff: '#ff8a3d', off: '#5a6580', soonOn: '#8f9f5c', maybe: '#b8713a', unknown: '#232b3b', edge: '#3a455c', num: '#f4f0e4', yard: '#3a455c', path: '#7fa98f', halo: '#141a26', done: '#3fbf8a', ink: '#0f141f' },
  night: { route: '#5b9bff', casing: '#06162f', on: '#c98f14', soonOff: '#e0702a', off: '#3c4457', soonOn: '#6d7c40', maybe: '#96592a', unknown: '#1b1c21', edge: '#3a3b42', num: '#fff3d0', yard: '#26282e', path: '#6f9a80', halo: '#000000', done: '#3fbf8a', ink: '#000000' },
  sun: { route: '#0047d6', casing: '#ffffff', on: '#ffc21a', soonOff: '#ff7a1f', off: '#8791a5', soonOn: '#b7c94f', maybe: '#e79a55', unknown: '#dcdcdc', edge: '#5a5a5a', num: '#000000', yard: '#9a9a9a', path: '#157a3f', halo: '#ffffff', done: '#147a50', ink: '#ffffff' },
  light: { route: '#2f6fe8', casing: '#ffffff', on: '#ffd873', soonOff: '#ffb07a', off: '#a3acbd', soonOn: '#d3dc9a', maybe: '#f3c39c', unknown: '#e6e8ec', edge: '#cfd4de', num: '#2a3142', yard: '#d3d8e2', path: '#4f9a74', halo: '#ffffff', done: '#2a9d6e', ink: '#ffffff' },
};
export const PLACES = { shop: '🛒', mall: '🏬', cafe: '☕', pharmacy: '✚', bank: '₴', fuel: '⛽', post: '✉', wc: 'WC', water: '💧', bike: '🔧', charge: '⚡', hospital: 'H', school: '🎓', police: '👮', signals: '🚦', shelter: '🛡' };

// ---- tiles of the basemap through the phone's own store ----
const canStore = typeof caches !== 'undefined';
async function stored(url, signal) {
  const c = canStore ? await caches.open(CACHE).catch(() => null) : null;
  const hit = c && await c.match(url).catch(() => null);
  if (hit) return hit;
  const r = await fetch(url, { signal });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r;
}

export function createMap(el, ml, { engine, look = 'auto', three = false, lang = 'uk', center = [33.39, 47.91], on = {}, palette: forced } = {}) {
  const scheme = matchMedia('(prefers-color-scheme: dark)');
  const isDark = () => (look === 'dark' || look === 'night' ? true : look === 'auto' ? scheme.matches : false);
  const base = () => (look === 'full' || THEMES[look] ? 'liberty' : isDark() ? 'dark' : 'positron');
  const P = () => forced || PALETTE[look] || PALETTE[isDark() ? 'dark' : 'light'];
  let ready = false, first = true;
  if (!ml.porihProtocol) {
    ml.porihProtocol = true;
    ml.addProtocol('kept', async (p, abort) => {
      const r = await stored('https://' + p.url.slice(7), abort && abort.signal);
      return { data: p.type === 'json' ? await r.json() : await r.arrayBuffer() };
    });
  }
  const kept = (u) => (typeof u === 'string' && u.startsWith('https://tiles.openfreemap.org/') ? 'kept://' + u.slice(8) : u);
  /** The style with its tiles and letters taken through the store; the source description is unfolded for that. */
  async function styleOf(name) {
    if (window.PORIH_STYLE) return JSON.parse(JSON.stringify(window.PORIH_STYLE));
    const s = await (await stored(HOST + 'styles/' + name)).json();
    for (const src of Object.values(s.sources)) {
      if (src.url) { const j = await (await stored(src.url)).json(); delete src.url; Object.assign(src, { tiles: j.tiles.map(kept), minzoom: j.minzoom, maxzoom: j.maxzoom, bounds: j.bounds, attribution: j.attribution || '© OpenMapTiles © OpenStreetMap' }); } else if (src.tiles) src.tiles = src.tiles.map(kept);
    }
    if (s.glyphs) s.glyphs = kept(s.glyphs);
    return s;
  }
  const map = new ml.Map({ container: el, style: { version: 8, sources: {}, layers: [{ id: 'blank', type: 'background', paint: { 'background-color': THEMES[look] ? THEMES[look].bg : isDark() ? '#141a26' : '#eef0f3' } }] },
    center, zoom: 12, pitch: three ? 55 : 0, attributionControl: { compact: true }, pitchWithRotate: false, dragRotate: false, maxPitch: 65, fadeDuration: 0 });
  map.on('styleimagemissing', (e) => { if (!map.hasImage(e.id)) map.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) }); });
  let wanted = 0;
  async function setStyle() {
    const my = ++wanted;
    ready = false;
    try {
      let s = await styleOf(base());
      if (my !== wanted) return;
      const own = THEMES[look];
      if (own) s = drawStyle(own, Object.values(s.sources).find((x) => x.type === 'vector'), s.glyphs, lang); else tune(s);
      map.setStyle(s, { diff: false });
      map.once('style.load', () => { if (my === wanted) setup(); });
    } catch { if (my === wanted) setTimeout(() => { if (!ready && my === wanted) setStyle(); }, 6000); }
  }
  function tune(s) {
    s.layers = s.layers.filter((l) => !(l['source-layer'] === 'building' || l['source-layer'] === 'housenumber'));
    for (const l of s.layers) {
      if (l.type === 'symbol' && ['transportation_name', 'place', 'poi', 'water_name'].includes(l['source-layer']) && l.layout && l.layout['text-field']) l.layout['text-field'] = ['coalesce', ['get', 'name:' + (lang === 'en' ? 'en' : 'uk')], ['get', 'name']];
      if (base() !== 'dark') continue;
      // The dark basemap is made for looking at, not for finding a street from the saddle.
      if (l.type === 'line' && l['source-layer'] === 'transportation') l.paint['line-color'] = /casing/.test(l.id) ? '#10151f' : '#46526c';
      if (l.type === 'background') l.paint['background-color'] = '#141a26';
      if (l.type === 'symbol') { l.paint = { ...l.paint, 'text-color': '#b4bed1', 'text-halo-color': '#141a26', 'text-halo-width': 1.2 }; }
    }
  }
  function arrow(color) { // a door sign that points at the wall
    const c = document.createElement('canvas'); c.width = c.height = 44;
    const g = c.getContext('2d');
    g.translate(22, 22); g.fillStyle = color; g.strokeStyle = '#fff'; g.lineWidth = 3; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(0, -17); g.lineTo(13, 6); g.lineTo(4, 3); g.lineTo(4, 16); g.lineTo(-4, 16); g.lineTo(-4, 3); g.lineTo(-13, 6); g.closePath(); g.stroke(); g.fill();
    return g.getImageData(0, 0, 44, 44);
  }
  const data = { ways: EMPTY, route: EMPTY, nav: EMPTY, stops: EMPTY, me: EMPTY, houses: EMPTY, doors: EMPTY, places: EMPTY, picked: EMPTY };
  const put = (id, d) => { data[id] = d; if (ready) map.getSource(id).setData(d); };
  function setup() {
    const C = P();
    for (const id of Object.keys(data)) map.addSource(id, { type: 'geojson', data: data[id] });
    map.addImage('door', arrow(C.route), { pixelRatio: 2 });
    map.addImage('door-guess', arrow(isDark() ? '#7d8aa6' : '#8b95a8'), { pixelRatio: 2 });
    map.addImage('door-own', arrow('#d6457a'), { pixelRatio: 2 });
    const label = (map.getStyle().layers.find((l) => l.type === 'symbol') || {}).id;
    const line = (id, source, color, width, opacity, before) => map.addLayer({ id, type: 'line', source, layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': color, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, width[0], 17, width[1]], 'line-opacity': opacity } }, before);
    // Yards and paths, the same ones the routes go along: the light basemaps leave most of them out.
    const kind = (ks) => ['in', ['get', 'k'], ['literal', ks]], wide = (a, b) => ['interpolate', ['linear'], ['zoom'], 14, a, 18, b];
    const waysOf = (id, ks, color, w, dash) => map.addLayer({ id, type: 'line', source: 'ways', minzoom: 14, filter: kind(ks), layout: { 'line-join': 'round', 'line-cap': dash ? 'butt' : 'round' }, paint: { 'line-color': color, 'line-width': w, ...(dash ? { 'line-dasharray': dash } : {}) } }, label);
    waysOf('ways-yard', [4], C.yard, wide(1, 7));
    waysOf('ways-path', [5, 6, 8], C.path, wide(1, 3.5), [2.5, 1.2]);
    waysOf('ways-steps', [7], C.path, wide(2, 7), [0.4, 0.4]);
    waysOf('ways-own', [10], '#d6457a', wide(2, 5));
    if (three) map.addLayer({ id: 'houses', type: 'fill-extrusion', source: 'houses', minzoom: 14, paint: { 'fill-extrusion-color': C.unknown, 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-opacity': 0.88 } }, label);
    else {
      map.addLayer({ id: 'houses', type: 'fill', source: 'houses', minzoom: 14, paint: { 'fill-color': C.unknown, 'fill-outline-color': C.edge } }, label);
    }
    line('route-casing', 'route', C.casing, [4, 11], 0.7, three ? undefined : label);
    line('route-line', 'route', C.route, [3, 7], 0.8, three ? undefined : label);
    map.addLayer({ id: 'picked', type: 'line', source: 'picked', paint: { 'line-color': C.route, 'line-width': 4 } });
    map.addLayer({ id: 'numbers', type: 'symbol', source: 'houses', minzoom: 15.6, layout: { 'text-field': ['get', 'n'], 'text-font': ['Noto Sans Regular'], 'text-size': ['interpolate', ['linear'], ['zoom'], 15.6, 11, 18, 17], 'text-padding': 1 }, paint: { 'text-color': C.num, 'text-halo-color': C.halo, 'text-halo-width': 1.4 } });
    map.addLayer({ id: 'places', type: 'symbol', source: 'places', minzoom: 15.3, layout: { 'text-field': ['step', ['zoom'], ['get', 'i'], 17, ['case', ['==', ['get', 't'], ''], ['get', 'i'], ['concat', ['get', 'i'], '\n', ['get', 't']]]], 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-max-width': 8, 'text-padding': 6 }, paint: { 'text-color': C.num, 'text-halo-color': C.halo, 'text-halo-width': 1.4 } });
    line('nav-casing', 'nav', C.casing, [6, 15], 1); line('nav-line', 'nav', C.route, [4, 9], 1);
    map.addLayer({ id: 'doors', type: 'symbol', source: 'doors', minzoom: 16.4, layout: { 'icon-image': ['get', 'im'], 'icon-rotate': ['get', 'r'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-size': ['interpolate', ['linear'], ['zoom'], 16.4, 0.6, 18, 1.1],
      'text-field': ['step', ['zoom'], ['get', 'ref'], 17.6, ['case', ['==', ['get', 'flats'], ''], ['get', 'ref'], ['concat', ['get', 'ref'], '\n', ['get', 'flats']]]], 'text-font': ['Noto Sans Bold'], 'text-size': 14, 'text-offset': [0, 1.3], 'text-anchor': 'top', 'text-optional': true }, paint: { 'text-color': ['case', ['==', ['get', 'im'], 'door-guess'], C.num, C.route], 'text-halo-color': C.halo, 'text-halo-width': 2 } });
    map.addLayer({ id: 'stops', type: 'circle', source: 'stops', paint: { 'circle-radius': ['case', ['get', 'next'], 16, 13],
      'circle-color': ['match', ['get', 'p'], 'on', '#ffc94d', 'off', '#8d95a5', 'maybe', '#ff8a3d', 'done', C.done, '#c3cad8'], 'circle-stroke-color': ['case', ['get', 'next'], C.route, C.ink], 'circle-stroke-width': ['case', ['get', 'next'], 4, 2.5] } });
    map.addLayer({ id: 'stops-n', type: 'symbol', source: 'stops', layout: { 'text-field': ['get', 'n'], 'text-size': 14, 'text-font': ['Noto Sans Bold'], 'text-allow-overlap': true }, paint: { 'text-color': '#141a28' } });
    map.addLayer({ id: 'me-halo', type: 'circle', source: 'me', paint: { 'circle-radius': 22, 'circle-color': ['case', ['get', 'lost'], '#ff8a3d', C.route], 'circle-opacity': 0.2 } });
    map.addLayer({ id: 'me', type: 'circle', source: 'me', paint: { 'circle-radius': 9, 'circle-color': ['case', ['get', 'lost'], '#ff8a3d', C.route], 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 3 } });
    ready = true;
    drawn = '';
    colour();
    refresh();
    if (first) { first = false; if (on.ready) on.ready(); }
    const c = el.querySelector('.maplibregl-ctrl-attrib');
    if (c) { c.classList.remove('maplibregl-compact-show'); c.removeAttribute('open'); }
  }

  // ---- buildings in view ----
  let drawn = '', groups = new Map(), when = null, seq = 0;
  const groupKey = (hs) => (hs.groups && hs.groups.length ? hs.region + '|' + hs.groups.join() : '~' + (hs.home || ''));
  function stateOf(k, at) {
    const [region, gs] = k.split('|');
    const ask = (t) => (k[0] === '~' ? engine.houseStateOf(null, [], k.slice(1) || null, t) : engine.houseStateOf(region, gs.split(','), null, t));
    const s = ask(at);
    if (s !== 'on' && s !== 'off') return s;
    const later = ask(new Date(at.getTime() + 45 * 60000));
    return s === 'on' && later === 'off' ? 'soonOff' : s === 'off' && later === 'on' ? 'soonOn' : s;
  }
  function colour() {
    if (!ready || !map.getLayer('houses')) return;
    const C = P(), at = when || new Date(), by = new Map();
    for (const k of groups.keys()) { const s = stateOf(k, at); if (s !== 'unknown') (by.get(s) || by.set(s, []).get(s)).push(k); }
    const expr = ['match', ['get', 'g']];
    for (const [s, ks] of by) expr.push(ks, C[s]);
    expr.push(C.unknown);
    map.setPaintProperty('houses', three ? 'fill-extrusion-color' : 'fill-color', by.size ? expr : C.unknown);
  }
  async function refresh() {
    if (!ready || map.getZoom() < 14) return;
    const my = ++seq, b = map.getBounds(), a = toUnits(b.getWest(), b.getNorth()), z = toUnits(b.getEast(), b.getSouth());
    try {
      await engine.loadIndex();
      const s = engine.houses.tileSize, keys = [];
      for (let x = Math.floor(a.x / s); x <= Math.floor(z.x / s); x++) for (let y = Math.floor(a.y / s); y <= Math.floor(z.y / s); y++) if (engine.houses.tiles[x + '_' + y]) keys.push(x + '_' + y);
      const ts = (await Promise.all(keys.map((k) => engine.loadTile(k).catch(() => null)))).filter(Boolean);
      const things = await engine.streets.things(a.x, a.y, z.x, z.y).catch(() => ({ key: '', entrances: [], blocks: [], barriers: [], places: [], ways: [], guesses: [] }));
      if (my !== seq || !ready) return;
      const sig = ts.map((t) => t.key).join() + '#' + things.key + '#' + ownSeq + look + three;
      if (sig === drawn) return;
      drawn = sig;
      const q = engine.houses.q, feats = [], high = new Map();
      for (const k of things.blocks) if (k.levels) high.set(k.lon.toFixed(3) + k.lat.toFixed(3), k.levels);
      groups = new Map();
      for (const t of ts) {
        for (let i = 0; i < t.xs.length; i++) {
          const hs = engine.houseAt(t, i), g = groupKey(hs), p = t.p && t.p[i], ring = [];
          groups.set(g, 1);
          if (p) for (let j = 0; j < p.length; j += 2) ring.push(toLonLat(t.xs[i] + p[j] / q, t.ys[i] + p[j + 1] / q));
          else for (const [dx, dy] of [[-5, -5], [5, -5], [5, 5], [-5, 5]]) ring.push(toLonLat(t.xs[i] + dx / 1357, t.ys[i] + dy / 1357));
          ring.push(ring[0]);
          feats.push(feat({ type: 'Polygon', coordinates: [ring] }, { k: t.key + ':' + i, g, n: hs.number, h: 3 * (high.get(hs.lon.toFixed(3) + hs.lat.toFixed(3)) || 2) }));
        }
      }
      put('houses', { type: 'FeatureCollection', features: feats });
      put('ways', { type: 'FeatureCollection', features: [...things.ways.map((w) => feat({ type: 'LineString', coordinates: w.c }, { k: w.cls })), ...own.filter((x) => x.pts).map((x) => feat({ type: 'LineString', coordinates: x.pts }, { k: 10, id: x.id }))] });
      put('doors', { type: 'FeatureCollection', features: [...things.entrances.filter((d) => d.kind < 3), ...foldSeen(own.filter((x) => !x.pts)), ...guessesLeft(things.guesses)].map((d) => feat(point(d), { im: d.guess ? 'door-guess' : d.own && !d.learned ? 'door-own' : 'door', r: d.facing >= 0 ? (d.facing + 180) % 360 : 0, ref: d.ref || (d.n ? '≈' + d.n : ''), flats: d.guess ? '' : d.flats || '' })) });
      put('places', { type: 'FeatureCollection', features: [...things.places.map((x) => feat(point(x), { i: PLACES[x.kind] || '•', t: x.name })), ...things.barriers.filter((x) => x.kind < 3).map((x) => feat(point(x), { i: x.kind === 2 ? '🚧' : '🚪', t: '' }))] });
      colour();
    } catch { /* offline and not saved: the basemap alone */ }
  }
  let own = [], ownSeq = 0;
  /** Worked out doors give way to what people know: to a door nearby, and all of a building once half of it is known. */
  function guessesLeft(list) {
    const mine = own.filter((x) => x.kind === 'door'), by = new Map();
    if (!mine.length) return list;
    for (const g of list) { if (!by.has(g.run)) by.set(g.run, []); by.get(g.run).push(g); }
    return [...by.values()].flatMap((l) => { const left = l.filter((g) => !mine.some((d) => Math.abs(d.lat - g.lat) < 0.0003 && meters(d, g) < 14)); return (l.length - left.length) * 2 >= l.length ? [] : left; });
  }
  map.on('moveend', refresh);

  // ---- taps ----
  map.on('click', (e) => {
    if (!ready) return;
    const near = (r, layers) => map.queryRenderedFeatures([[e.point.x - r, e.point.y - r], [e.point.x + r, e.point.y + r]], { layers })[0];
    const stop = near(12, ['stops']);
    if (stop) { on.stop && on.stop(stop.properties.id); return; }
    const path = near(10, ['ways-own']);
    if (path && on.path) { on.path(path.properties.id); return; }
    const hit = map.queryRenderedFeatures(e.point, { layers: ['houses'] })[0] || near(8, ['houses']);
    if (hit) { const [key, i] = hit.properties.k.split(':'); engine.loadTile(key).then((t) => on.house && on.house(engine.houseAt(t, Number(i)))); } else if (on.empty) on.empty(e.lngLat, map.getZoom());
  });
  let press = 0;
  const cancel = () => clearTimeout(press);
  map.on('touchstart', (e) => { cancel(); if (e.originalEvent.touches.length === 1) press = setTimeout(() => on.long && on.long({ lon: e.lngLat.lng, lat: e.lngLat.lat }), 550); });
  for (const ev of ['touchend', 'touchmove', 'touchcancel', 'dragstart', 'zoomstart']) map.on(ev, cancel);
  map.on('dragstart', () => on.drag && on.drag());
  scheme.addEventListener('change', () => { if (look === 'auto') setStyle(); });
  addEventListener('online', () => { if (!ready) setStyle(); });
  setStyle();

  // ---- saving a town ----
  const tileX = (lon, z) => Math.floor((lon + 180) / 360 * 2 ** z);
  const tileY = (lat, z) => { const r = lat * Math.PI / 180; return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z); };
  /** Everything for a box { w, s, e, n }: basemap, buildings, streets, search. Calls progress(done, all). */
  async function save(box, progress) {
    const c = await caches.open(CACHE), jobs = [];
    const keep = (u) => async () => { if (await c.match(u)) return; const r = await fetch(u); if (r.ok) await c.put(u, r); };
    for (const name of ['dark', 'positron', 'liberty']) {
      await keep(HOST + 'styles/' + name)();
      const s = await (await stored(HOST + 'styles/' + name)).json();
      for (const src of Object.values(s.sources)) {
        if (!src.url || src.type === 'raster') continue;
        await keep(src.url)();
        const j = await (await stored(src.url)).json();
        for (let z = 6; z <= Math.min(14, j.maxzoom); z++) for (let x = tileX(box.w, z); x <= tileX(box.e, z); x++) for (let y = tileY(box.n, z); y <= tileY(box.s, z); y++) jobs.push(keep(j.tiles[0].replace('{z}', z).replace('{x}', x).replace('{y}', y)));
      }
      if (s.glyphs) for (const f of ['Noto Sans Regular', 'Noto Sans Bold', 'Noto Sans Italic']) for (const r of ['0-255', '1024-1279', '8192-8447', '8448-8703']) jobs.push(keep(s.glyphs.replace('{fontstack}', encodeURIComponent(f)).replace('{range}', r)));
    }
    await engine.loadStreets(); await engine.streets.loadIndex();
    const a = toUnits(box.w, box.n), z = toUnits(box.e, box.s), hs = engine.houses.tileSize, ss = engine.streets.index.tileSize;
    for (let x = Math.floor(a.x / hs); x <= Math.floor(z.x / hs); x++) for (let y = Math.floor(a.y / hs); y <= Math.floor(z.y / hs); y++) if (engine.houses.tiles[x + '_' + y]) jobs.push(() => engine.loadTile(x + '_' + y));
    for (let x = Math.floor(a.x / ss); x <= Math.floor(z.x / ss); x++) for (let y = Math.floor(a.y / ss); y <= Math.floor(z.y / ss); y++) jobs.push(() => engine.streets.things(x * ss + 1, y * ss + 1, x * ss + 1, y * ss + 1));
    const unique = jobs;
    let done = 0, failed = 0;
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (unique.length) { const j = unique.pop(); try { await j(); } catch { failed++; } done++; if (done % 20 === 0) progress(done, done + unique.length); }
    }));
    progress(done, done);
    return failed < done * 0.05;
  }

  return {
    map, put, refresh, colour, save, meters,
    /** Whether anything is really drawn: the ground is never see-through. Some phones hand out a dead canvas. */
    seen: () => new Promise((ok) => {
      const t = setTimeout(() => ok(true), 4000), c = map.painter && map.painter.context, g = c && c.gl;
      if (!g) { clearTimeout(t); ok(true); return; }
      map.once('render', () => { clearTimeout(t); const b = new Uint8Array(4); g.readPixels(g.drawingBufferWidth >> 1, g.drawingBufferHeight >> 1, 1, 1, g.RGBA, g.UNSIGNED_BYTE, b); ok(b[3] > 0); });
      map.triggerRepaint();
    }),
    destroy() { ready = false; wanted++; try { map.remove(); } catch { /* it was dead */ } },
    get ready() { return ready; }, get look() { return look; }, get three() { return three; },
    setLook(l) { look = l; setStyle(); },
    setThree(v) { three = v; map.jumpTo(v ? { pitch: 55, zoom: Math.max(map.getZoom(), 15.5) } : { pitch: 0 }); setStyle(); },
    setTime(d) { when = d; colour(); },
    setOwn(list) { own = list; ownSeq++; drawn = ''; refresh(); },
    pick(outline) { put('picked', outline ? feat({ type: 'LineString', coordinates: outline }, {}) : EMPTY); },
    empty: EMPTY, feat, point,
    states: () => { const s = new Set(); for (const k of groups.keys()) s.add(stateOf(k, when || new Date())); return s; }, colours: P,
  };
}
