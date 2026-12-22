// Поріг: the shared base of doors. A Cloudflare Worker with one KV store (binding BASE).
//
// POST /add   {"by": "device id", "items": [{"id", "lon", "lat", "kind": "door"|"gate"|"path", "pts", "ref", "flats", "facing", "gone"}]}
// GET  /near?lon=33.39&lat=47.91   doors around the point: {"items": [...]}
//
// One KV record is a cell of 0.05 degrees (about 4 by 5 km). Door codes and notes are never sent by the app
// and are not accepted here: only the place, the number and the flats of an entrance.

const CELL = 0.05, MAX_CELL = 6000, PER_HOUR = 300;
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'content-type' };
const reply = (status, body, extra) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json', ...extra } });
const recent = new Map(); // address -> [time, items]; per instance, enough against floods

const cellOf = (lon, lat) => Math.floor(lon / CELL + 1e-9) + '_' + Math.floor(lat / CELL + 1e-9);
const inUkraine = (lon, lat) => lon > 22 && lon < 40.3 && lat > 44.3 && lat < 52.5;

export function cleanItem(x, by) {
  const lon = Number(x && x.lon), lat = Number(x && x.lat), id = String((x && x.id) || '');
  if (!inUkraine(lon, lat) || !/^[a-z0-9-]{6,40}$/.test(id) || !id.startsWith(by + '-')) return null; // one can change only one's own
  if (x.gone) return { id, lon, lat, gone: true };
  if (x.kind === 'path') { // a way that is not on the map, as its bends
    const pts = (Array.isArray(x.pts) ? x.pts : []).slice(0, 60).map((p) => [Number(Number(p && p[0]).toFixed(6)), Number(Number(p && p[1]).toFixed(6))]);
    if (pts.length < 2 || pts.some((p) => !(Math.abs(p[0] - lon) < 0.03 && Math.abs(p[1] - lat) < 0.03))) return null;
    return { id, lon: Number(lon.toFixed(6)), lat: Number(lat.toFixed(6)), kind: 'path', pts, at: Date.now(), by };
  }
  const kind = x.kind === 'gate' ? 'gate' : 'door';
  const ref = kind === 'gate' ? '🚧' : String(x.ref || '').replace(/[^\p{L}\d/-]/gu, '').slice(0, 6);
  const flats = String(x.flats || '').replace(/[^\d,;–-]/g, '').slice(0, 40);
  if (kind === 'door' && !ref && !flats) return null;
  const facing = Number.isFinite(Number(x.facing)) ? Math.round(Number(x.facing)) : -1;
  // A door learnt from deliveries: which building it is of (its point) and how many times it was confirmed.
  const b = /^\d{2}\.\d{1,6},\d{2}\.\d{1,6}$/.test(String(x.b || '')) ? String(x.b) : undefined, seen = b && x.seen ? Math.max(1, Math.min(9, Math.round(Number(x.seen)) || 1)) : undefined;
  return { id, ...(b ? { b } : {}), ...(seen ? { seen } : {}), lon: Number(lon.toFixed(6)), lat: Number(lat.toFixed(6)), kind, ref, flats, facing: facing >= 0 && facing < 360 ? facing : -1, at: Date.now(), by };
}

async function add(request, env) {
  const ip = request.headers.get('CF-Connecting-IP') || '?', now = Date.now(), r = recent.get(ip);
  const used = r && now - r[0] < 3600000 ? r : [now, 0];
  const text = await request.text();
  if (text.length > 20000) return reply(413, { ok: false });
  let d;
  try { d = JSON.parse(text); } catch { return reply(400, { ok: false }); }
  const by = String(d.by || '');
  if (!/^[a-z0-9]{8,16}$/.test(by) || !Array.isArray(d.items) || d.items.length > 50) return reply(400, { ok: false });
  if (used[1] + d.items.length > PER_HOUR) return reply(429, { ok: false });
  recent.set(ip, [used[0], used[1] + d.items.length]);
  const cells = new Map();
  let taken = 0;
  for (const x of d.items) {
    const c = cleanItem(x, by);
    if (!c) continue;
    const k = cellOf(c.lon, c.lat);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(c);
    taken++;
  }
  for (const [k, list] of cells) {
    const ids = new Set(list.map((x) => x.id));
    const old = ((await env.BASE.get(k, 'json')) || []).filter((x) => !ids.has(x.id));
    await env.BASE.put(k, JSON.stringify([...old, ...list.filter((x) => !x.gone)].slice(-MAX_CELL)));
  }
  return reply(200, { ok: true, taken });
}

async function near(url, env) {
  const lon = Number(url.searchParams.get('lon')), lat = Number(url.searchParams.get('lat'));
  if (!inUkraine(lon, lat)) return reply(400, { items: [] });
  const keys = [];
  for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) keys.push(cellOf(lon + dx * CELL, lat + dy * CELL));
  const got = await Promise.all(keys.map((k) => env.BASE.get(k, 'json')));
  // Who added it is needed only to let people change their own; it is not given away.
  const items = got.flat().filter(Boolean).map(({ by, ...x }) => x);
  return reply(200, { items }, { 'cache-control': 'public, max-age=300' });
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (!env.BASE) return reply(500, { ok: false, error: 'KV binding BASE is missing' });
    const url = new URL(request.url);
    if (request.method === 'POST' && url.pathname === '/add') return add(request, env);
    if (request.method === 'GET' && url.pathname === '/near') return near(url, env);
    return reply(url.pathname === '/' ? 200 : 404, { ok: url.pathname === '/', app: 'porih' });
  },
};
