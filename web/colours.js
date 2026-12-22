// Поріг: colour styles of the map, drawn from scratch over the OpenMapTiles data of OpenFreeMap.
// bg ground, green grass and parks, wood, pitch, water, zone (yards, industry), shop, care (hospitals), school;
// road [minor, middle, big] with their edges; rail; text, soft (names of places), halo.
export const THEMES = {
  mint: { bg: '#f5f3f4', green: '#d3f7e1', wood: '#c6f0d6', pitch: '#b2edc6', water: '#78dbf2', zone: '#eeecea', shop: '#f8f0dc', care: '#fce7e5', school: '#f3efdf', build: '#e9e7e8',
    road: ['#ffffff', '#d3dde6', '#c8d4e1'], edge: ['#c9d5df', '#b3c2d0', '#9fb1c4'], rail: '#c3c8d2', text: '#5b6472', soft: '#8d9096', town: '#1f242c', halo: '#ffffff' },
  sun: { bg: '#ffffff', green: '#cdeab9', wood: '#b9dfa2', pitch: '#a8d98c', water: '#7cc4f2', zone: '#ececec', shop: '#ffe9b8', care: '#ffd6d6', school: '#ffefc2', build: '#dcdcdc',
    road: ['#ffffff', '#ffe27a', '#ffb648'], edge: ['#8c8c8c', '#4a4a4a', '#1a1a1a'], rail: '#555555', text: '#000000', soft: '#222222', town: '#000000', halo: '#ffffff' },
  sand: { bg: '#f7f0e3', green: '#dfe6bd', wood: '#cfdaa6', pitch: '#c9d99b', water: '#a6d2d4', zone: '#efe5d3', shop: '#f8dfb6', care: '#f5d5c6', school: '#f3e4bd', build: '#e8dcc6',
    road: ['#fffdf8', '#fbe3b0', '#f0bd78'], edge: ['#ddcfb4', '#d3b783', '#c2904b'], rail: '#b9a98c', text: '#5c4a30', soft: '#8b7757', town: '#3b2d18', halo: '#fbf6ec' },
  night: { bg: '#000000', green: '#071a10', wood: '#06170d', pitch: '#0b2416', water: '#0a2a42', zone: '#0c0c0f', shop: '#17130a', care: '#1c0e10', school: '#15120a', build: '#141418',
    road: ['#2b2d33', '#4a463a', '#7a5f24'], edge: ['#000000', '#000000', '#000000'], rail: '#34343c', text: '#d9cfae', soft: '#958f7c', town: '#f3ead0', halo: '#000000' },
};

const zoom = (...stops) => ['interpolate', ['exponential', 1.5], ['zoom'], ...stops];
const CLASSES = [
  { id: 'minor', classes: ['minor', 'service', 'track', 'busway'], from: 12, w: [12, 0.6, 14, 2, 17, 11, 20, 42] },
  { id: 'middle', classes: ['secondary', 'tertiary'], from: 9, w: [9, 0.5, 12, 1.8, 14, 4, 17, 17, 20, 62] },
  { id: 'big', classes: ['motorway', 'trunk', 'primary'], from: 6, w: [6, 0.6, 10, 1.8, 12, 3, 14, 6, 17, 22, 20, 80] },
];
const isIn = (key, list) => ['in', ['get', key], ['literal', list]];

/** A whole map style in the colours `c`; `source` and `glyphs` come from the published style. */
export function drawStyle(c, source, glyphs, lang) {
  const name = ['coalesce', ['get', 'name:' + (lang === 'en' ? 'en' : 'uk')], ['get', 'name']];
  const layers = [{ id: 'bg', type: 'background', paint: { 'background-color': c.bg } }];
  const add = (id, type, from, filter, paint, layout, minzoom) => layers.push({ id, type, source: 'base', 'source-layer': from, ...(filter ? { filter } : {}), ...(minzoom ? { minzoom } : {}), ...(layout ? { layout } : {}), paint });
  const area = (id, from, key, list, colour) => add(id, 'fill', from, key ? isIn(key, list) : null, { 'fill-color': colour });
  area('zone', 'landuse', 'class', ['industrial', 'garages', 'railway', 'quarry', 'military'], c.zone);
  area('shop', 'landuse', 'class', ['commercial', 'retail'], c.shop);
  area('school', 'landuse', 'class', ['school', 'college', 'university', 'kindergarten'], c.school);
  area('care', 'landuse', 'class', ['hospital'], c.care);
  area('grass', 'landcover', 'class', ['grass', 'farmland', 'wetland'], c.green);
  add('park', 'fill', 'park', null, { 'fill-color': c.green });
  area('wood', 'landcover', 'class', ['wood'], c.wood);
  area('burial', 'landuse', 'class', ['cemetery', 'zoo'], c.green);
  area('pitch', 'landuse', 'class', ['pitch', 'stadium', 'playground', 'track'], c.pitch);
  add('water', 'fill', 'water', ['!=', ['get', 'brunnel'], 'tunnel'], { 'fill-color': c.water });
  add('stream', 'line', 'waterway', ['!=', ['get', 'brunnel'], 'tunnel'], { 'line-color': c.water, 'line-width': zoom(8, 0.6, 14, 2, 18, 9) }, { 'line-cap': 'round' });
  const round = { 'line-cap': 'round', 'line-join': 'round' }, wider = (w, by) => zoom(...w.map((v, i) => (i % 2 ? v + (w[i - 1] < 12 ? by / 2 : by) : v)));
  CLASSES.forEach((k, i) => add('edge-' + k.id, 'line', 'transportation', isIn('class', k.classes), { 'line-color': c.edge[i], 'line-width': wider(k.w, i ? 2 : 1.6) }, round, Math.max(k.from, 11)));
  CLASSES.forEach((k, i) => add('road-' + k.id, 'line', 'transportation', isIn('class', k.classes), { 'line-color': c.road[i], 'line-width': zoom(...k.w) }, round, k.from));
  add('rail', 'line', 'transportation', isIn('class', ['rail', 'transit']), { 'line-color': c.rail, 'line-width': zoom(10, 0.7, 14, 1.5, 18, 4) }, null, 10);
  add('sleepers', 'line', 'transportation', isIn('class', ['rail', 'transit']), { 'line-color': c.rail, 'line-width': zoom(13, 3, 18, 12), 'line-dasharray': [0.2, 6] }, null, 13);
  const text = (id, from, filter, size, colour, more, minzoom, font = 'Noto Sans Regular') => add(id, 'symbol', from, filter, { 'text-color': colour, 'text-halo-color': c.halo, 'text-halo-width': 1.6 },
    { 'text-field': name, 'text-font': [font], 'text-size': size, 'text-max-width': 8, ...more }, minzoom);
  text('water-name', 'water_name', null, 13, c.text, {}, 12, 'Noto Sans Italic');
  const along = { 'symbol-placement': 'line', 'text-rotation-alignment': 'map', 'text-pitch-alignment': 'viewport', 'symbol-spacing': 320 };
  text('street-minor', 'transportation_name', isIn('class', ['minor', 'service', 'track']), zoom(14, 11, 18, 16), c.text, along, 14.3);
  text('street-big', 'transportation_name', isIn('class', ['motorway', 'trunk', 'primary', 'secondary', 'tertiary']), zoom(12, 11, 18, 17), c.text, along, 12);
  text('quarter', 'place', isIn('class', ['suburb', 'quarter', 'neighbourhood', 'hamlet', 'isolated_dwelling']), zoom(11, 11, 16, 15), c.town, { 'text-transform': 'uppercase', 'text-letter-spacing': 0.1 }, 11.5, 'Noto Sans Bold');
  text('town', 'place', isIn('class', ['city', 'town', 'village']), zoom(6, 12, 13, 20), c.town, {}, 5, 'Noto Sans Bold');
  layers[layers.length - 1].maxzoom = 14.5;
  return { version: 8, glyphs, sources: { base: source }, layers };
}
