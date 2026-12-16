// Поріг: the data and the arithmetic behind the courier's day.
// Buildings, streets and outage schedules come from the open data of «Коли Є»; nothing here needs a server of our own.

export const DATA_BASE = 'https://vkardin.github.io/koly/v1/';

// ---- time in Kyiv ----

const pad = (n) => String(n).padStart(2, '0');
export const hm = (m) => pad(Math.floor(m / 60) % 24) + ':' + pad(Math.floor(m % 60));
const toMin = (s) => { const [h, m] = s.split(':').map(Number); return Math.min(1440, h * 60 + (m || 0)); };
const DAY_MS = 86400000;

/** Date and minute of the day in Kyiv for a moment, whatever the phone's time zone. */
export function kyivNow(at = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(at).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minute: Number(p.hour) * 60 + Number(p.minute) };
}
export const clock = (d) => hm(kyivNow(d).minute);

function stateAt(intervals, minute) {
  let state = 'on';
  for (const i of intervals || []) {
    if (minute >= toMin(i.from) && minute < toMin(i.to) && (i.type === 'off' || state === 'on')) state = i.type === 'off' ? 'off' : 'maybe';
  }
  return state;
}

// ---- geometry: the projection «Коли Є» stores buildings in ----

const LON0 = 22.0, LAT0 = 52.5, K = 82.0, COS = Math.cos(48.4 * Math.PI / 180);
export const toLonLat = (x, y) => [x / (COS * K) + LON0, LAT0 - y / K];
export const toUnits = (lon, lat) => ({ x: (lon - LON0) * COS * K, y: (LAT0 - lat) * K });

/** Straight-line distance in metres. */
export function meters(a, b) {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(x));
}
/** Compass bearing from a to b, degrees. */
export function bearing(a, b) {
  const r = Math.PI / 180;
  const y = Math.sin((b.lon - a.lon) * r) * Math.cos(b.lat * r);
  const x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lon - a.lon) * r);
  return (Math.atan2(y, x) / r + 360) % 360;
}

// ---- how fast the courier moves, km/h in a city, with stops at lights and doors ----
export const SPEEDS = { walk: 4.5, bike: 13, car: 22 };

// ---- addresses written by people and other apps ----

const KIND = /^(вулиця|вул|провулок|пров|проспект|просп|пр-т|пр|бульвар|бул|б-р|площа|пл|узвіз|шосе|тупик|проїзд|набережна|улица|ул|переулок|пер|проезд|м|г|с|смт|місто|город|село|street|st|avenue|ave|україна|украина|ukraine|область|обл)\.?$/;
export const words = (text) => text.toLowerCase().replace(/[’ʼ`]/g, "'").replace(/ё/g, 'е').split(/[\s,.()"«»;:]+/).filter((w) => w && !KIND.test(w));
const compactNum = (n) => String(n).toLowerCase().replace(/[\s\-.]/g, '');

// Russian spellings people type for Ukrainian street names: map the common letters so "Шевченко" finds "Шевченка".
const RU_UK = [[/ы/g, 'и'], [/э/g, 'е'], [/ъ/g, "'"]];
const fold = (w) => RU_UK.reduce((s, [a, b]) => s.replace(a, b), w).replace(/[іиїй]/g, 'и').replace(/[еєё]/g, 'е').replace(/'/g, '');

const EXTRA = [
  ['entrance', /(?:під['’ʼ]?їзд|подъезд|п-д|под\.|під\.|entrance)\s*№?\s*(\d+)/i],
  ['floor', /(?:поверх|этаж|пов\.|эт\.|floor)\s*№?\s*(\d+)/i],
  ['floor', /(\d+)\s*(?:поверх|этаж|пов\.|эт\.)/i],
  ['flat', /(?:кв(?:артира)?|apt|flat)\.?\s*№?\s*(\d+[\p{L}]?)/iu],
  ['code', /(?:код(?:\s+домофон[ау])?|домофон|code)\s*[:#№]?\s*([\d#*кК]{2,10})/i],
];

/**
 * One line of text into what to search for and the details around it.
 * "вул. Миру 50, під'їзд 3, кв 45, поверх 7, код 45#" -> { name: "Миру", number: "50", extras: { entrance: "3", flat: "45", floor: "7", code: "45#" } }
 */
export function parseLine(line) {
  let rest = line.replace(/https?:\/\/\S+/g, ' ').trim()
    // List numbering and labels before the address: "1.", "2)", "Замовлення 12:", "Order #5 -".
    .replace(/^\s*\d{1,3}\s*[.)]\s+/u, '')
    .replace(/^[^:\n]{0,40}?\d[^:\n]{0,10}:\s*/u, '')
    .replace(/^(?:м\.|г\.)\s*[^,]+,\s*/u, '');
  const extras = {};
  for (const [key, re] of EXTRA) {
    const m = rest.match(re);
    if (m && !extras[key]) { extras[key] = m[1]; rest = rest.replace(m[0], ' '); }
  }
  // A name and the house number after it: "Миру 50", "Миру, 50-А", "Миру, буд. 50/2".
  const m = rest.match(/^(.*?)[\s,]+(?:буд(?:инок)?\.?|д(?:ом)?\.?|№)?\s*(\d+[\p{L}]?(?:\s*[/\-]\s*\d*[\p{L}\d]*)?)(?=[\s,.;]|$)/u);
  const name = (m ? m[1] : rest).replace(/[\s,]+$/, '').trim();
  const number = m ? m[2].replace(/\s+/g, '') : '';
  return { name, number, extras, raw: line.trim() };
}

/** A pasted list or a shared message into address lines (one address per line or per ';'). */
export function splitAddresses(text) {
  // A word of three letters and a house number after it; not a phone, not "#1234".
  const looks = /\p{L}{3,}\.?[\s,]+(?:(?:буд|д|будинок|дом)\.?\s*)?\d{1,4}(?:\s*[\p{L}](?!\p{L}))?(?:\s*[/\-]\s*[\p{L}\d]+)?(?![\d])/u;
  return text.split(/\r?\n|;/).map((s) => s.trim()).filter((s) => s && looks.test(s));
}

// ---- the engine: loads what it needs, finds addresses, routes, tells the power ----

export function createEngine({ base = DATA_BASE, fetchImpl = (u, i) => fetch(u, i) } = {}) {
  const housesBase = base + 'houses/';
  const getJson = async (url, init) => {
    const r = await fetchImpl(url, init);
    if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + url);
    return r.json();
  };

  // Schedules: refreshed when older than ten minutes.
  let schedules = null, schedulesAt = 0, schedulesLoading = null;
  async function loadSchedules(force) {
    if (!force && schedules && Date.now() - schedulesAt < 10 * 60000) return schedules;
    if (!schedulesLoading) {
      schedulesLoading = (async () => {
        const index = await getJson(base + 'index.json', { cache: 'no-cache' });
        const files = {};
        await Promise.all(index.regions.map(async (e) => {
          try { files[e.id] = await getJson(base + `regions/${e.id}.json`, { cache: 'no-cache' }); } catch { /* that region stays unknown */ }
        }));
        schedules = { index, files };
        schedulesAt = Date.now();
        return schedules;
      })().finally(() => { schedulesLoading = null; });
    }
    return schedulesLoading;
  }

  let hIndex = null, hIndexLoading = null;
  function loadIndex() {
    if (!hIndexLoading) {
      hIndexLoading = getJson(housesBase + 'index.json', { cache: 'no-cache' }).then((j) => { hIndex = j; return j; })
        .catch((e) => { hIndexLoading = null; throw e; });
    }
    return hIndexLoading;
  }
  const tiles = new Map();
  function unpack(t) {
    const size = hIndex.tileSize, q = hIndex.q;
    const ox = t.tile[0] * size, oy = t.tile[1] * size;
    const n = t.x.length;
    const xs = new Float64Array(n), ys = new Float64Array(n);
    let x = 0, y = 0;
    for (let i = 0; i < n; i++) { x += t.x[i]; y += t.y[i]; xs[i] = ox + x / q; ys[i] = oy + y / q; }
    return { ...t, xs, ys, est: new Set(t.e || []), key: t.tile[0] + '_' + t.tile[1] };
  }
  async function loadTile(key) {
    await loadIndex();
    let t = tiles.get(key);
    if (!t) {
      t = getJson(housesBase + key + '.json').then(unpack).catch((e) => { tiles.delete(key); throw e; });
      tiles.set(key, t);
    }
    return t;
  }
  function houseAt(t, i) {
    const gi = t.g[i];
    const set = gi >= 0 ? t.groups[gi] : null;
    const [lon, lat] = toLonLat(t.xs[i], t.ys[i]);
    return { lon, lat, city: t.cities[t.c[i]], street: t.streets[t.s[i]], number: t.n[i],
      region: set ? t.regions[set[0]] : null, groups: set ? set.slice(1) : [], est: !!(t.est && t.est.has(i)) };
  }
  /** Buildings of the tile at a point, nearest first (for "what is here" and for the GPS position). */
  async function housesNear(lon, lat, radius = 60) {
    await loadIndex();
    const u = toUnits(lon, lat), key = Math.floor(u.x / hIndex.tileSize) + '_' + Math.floor(u.y / hIndex.tileSize);
    if (!hIndex.tiles[key]) return [];
    const t = await loadTile(key);
    const out = [];
    for (let i = 0; i < t.xs.length; i++) {
      const hs = houseAt(t, i);
      const d = meters({ lon, lat }, hs);
      if (d <= radius) out.push({ ...hs, d });
    }
    return out.sort((a, b) => a.d - b.d);
  }

  // Streets of every town, for the search.
  let streetIndex = null, streetLoading = null;
  function loadStreets() {
    if (!streetLoading) {
      streetLoading = getJson(housesBase + 'streets.json').then((j) => {
        streetIndex = j.items.map(([ri, city, street, keys]) => ({
          region: j.regions[ri], city, street, keys,
          hay: words(street + ' ' + city).map(fold).join(' '),
          cityKey: fold(words(city).join(' ')),
        }));
        return streetIndex;
      }).catch((e) => { streetLoading = null; throw e; });
    }
    return streetLoading;
  }

  /** Streets matching the words: the courier's own town first, or, without one, the nearest to `near`. */
  async function findStreets(name, city, near) {
    const ws = words(name).map(fold).filter((w) => !/^\d+$/.test(w));
    if (!ws.length || ws.join('').length < 3) return [];
    await loadStreets();
    const cityKey = city ? fold(words(city).join(' ')) : '';
    const hits = streetIndex.filter((s) => ws.every((w) => s.hay.includes(w)));
    // Whole-word matches before part-of-word ones, the chosen town before others.
    let away = () => 0;
    if (!cityKey && near) {
      await loadIndex();
      const u = toUnits(near.lon, near.lat), tx = u.x / hIndex.tileSize, ty = u.y / hIndex.tileSize;
      away = (s) => Math.min(...s.keys.map((k) => { const [x, y] = k.split('_').map(Number); return Math.hypot(x + 0.5 - tx, y + 0.5 - ty); }));
    }
    const score = (s) => (cityKey && s.cityKey === cityKey ? 0 : 10) + (ws.every((w) => s.hay.split(' ').includes(w)) ? 0 : 1) + Math.min(away(s), 1e6) / 1e3;
    return hits.sort((a, b) => score(a) - score(b)).slice(0, 12);
  }

  /** The building with this number on this street, or null. */
  async function houseOn(street, number) {
    const loaded = await Promise.all(street.keys.map((k) => loadTile(k).catch(() => null)));
    const want = compactNum(number);
    let partial = null;
    for (const t of loaded) {
      if (!t) continue;
      for (let i = 0; i < t.xs.length; i++) {
        if (t.streets[t.s[i]] !== street.street || t.cities[t.c[i]] !== street.city) continue;
        const n = compactNum(t.n[i]);
        if (n === want) return houseAt(t, i);
        // "50" also finds "50-А" when there is no plain 50.
        if (!partial && want && n.startsWith(want) && !/\d/.test(n.slice(want.length, want.length + 1))) partial = houseAt(t, i);
      }
    }
    return partial;
  }

  /** Address suggestions for the search field: streets, with the building when the number is typed. */
  async function search(query, city, near) {
    const { name, number } = parseLine(query);
    const streets = await findStreets(name || query, city, near);
    if (!number) return streets.map((s) => ({ street: s.street, city: s.city, region: s.region, house: null, ref: s }));
    const out = [];
    for (const s of streets.slice(0, 6)) {
      const house = await houseOn(s, number);
      out.push({ street: s.street, city: s.city, region: s.region, number, house, ref: s });
    }
    return out.sort((a, b) => (a.house ? 0 : 1) - (b.house ? 0 : 1));
  }

  /** One address line (typed, pasted or shared) to a building and its details, or { house: null } when not found. */
  /**
   * A typed or shared line to a building. With a city, the first match there wins; without one,
   * the match nearest to `near` (the courier), when that is known.
   */
  async function geocode(line, city, near) {
    const p = parseLine(line);
    if (!p.number) return { ...p, house: null };
    let best = null, bestD = Infinity, tried = 0;
    for (const s of await findStreets(p.name, city, near)) {
      const house = await houseOn(s, p.number);
      if (!house) continue;
      if (city || !near) return { ...p, house };
      const d = meters(near, house);
      if (d < bestD) { best = house; bestD = d; }
      if (++tried >= 8) break;
    }
    return { ...p, house: best };
  }

  // ---- the power at a building at a moment ----

  function houseState(hs, when) {
    if (!schedules) return 'unknown';
    const f = schedules.files[hs.region];
    if (!f || !hs.groups || !hs.groups.length) return 'unknown';
    if (f.status === 'no_schedules') return 'on';
    const k = kyivNow(when);
    const day = (f.days || []).find((d) => d.date === k.date);
    if (!day) return 'unknown';
    let worst = 'on';
    for (const g of hs.groups) {
      const v = stateAt(day.groups[g], k.minute);
      if (v === 'off') return 'off';
      if (v === 'maybe') worst = 'maybe';
    }
    return worst;
  }
  /** When the power at the building next changes after `from`, or null when not within the published days. */
  function nextChange(hs, from) {
    const f = schedules && schedules.files[hs.region];
    const s0 = houseState(hs, from);
    if (!f || s0 === 'unknown') return null;
    const k = kyivNow(from);
    const midnight = from.getTime() - k.minute * 60000 - (from.getSeconds() * 1000 + from.getMilliseconds());
    const edges = [];
    for (const d of f.days || []) {
      const off = Math.round((Date.parse(d.date) - Date.parse(k.date)) / DAY_MS);
      if (off < 0 || off > 2) continue;
      edges.push(midnight + (off + 1) * DAY_MS);
      for (const g of hs.groups) for (const i of d.groups[g] || []) edges.push(midnight + off * DAY_MS + toMin(i.from) * 60000, midnight + off * DAY_MS + toMin(i.to) * 60000);
    }
    for (const t of [...new Set(edges)].filter((t) => t > from.getTime()).sort((a, b) => a - b)) {
      const s = houseState(hs, new Date(t + 1000));
      if (s !== s0) return s === 'unknown' && s0 !== 'off' ? null : new Date(t);
    }
    return null;
  }

  // ---- along the streets: a small router over the streets that come with the building tiles ----

  const graph = { nodes: new Map(), tiles: new Set(), lines: new Set() };
  const segs = [];
  let lineSeq = 0;
  const QRD = () => (hIndex && hIndex.qRoads) || 256;
  const um = (a, b) => { // metres between two nodes in map units
    const lat = LAT0 - (a.y + b.y) / 2 / K;
    const mx = 111320 * Math.cos(lat * Math.PI / 180) / (COS * K), my = 111320 / K;
    return Math.hypot((a.x - b.x) * mx, (a.y - b.y) * my);
  };
  function addRoads(t) {
    if (graph.tiles.has(t.key) || !t.roads) return false;
    graph.tiles.add(t.key);
    const q = QRD(), ox = t.tile[0] * hIndex.tileSize * q, oy = t.tile[1] * hIndex.tileSize * q;
    const node = (qx, qy) => {
      const k = (ox + qx) + ',' + (oy + qy);
      let n = graph.nodes.get(k);
      if (!n) { n = { k, x: (ox + qx) / q, y: (oy + qy) / q, adj: [] }; graph.nodes.set(k, n); }
      return n;
    };
    for (const r of t.roads) {
      const sig = (ox + r[1]) + ',' + (oy + r[2]) + ':' + r.length;
      if (graph.lines.has(sig)) continue; // the same street comes with every tile it crosses
      graph.lines.add(sig);
      const line = ++lineSeq;
      let qx = r[1], qy = r[2], prev = node(qx, qy);
      for (let i = 3; i + 1 < r.length; i += 2) {
        qx += r[i]; qy += r[i + 1];
        const n = node(qx, qy);
        if (n !== prev && !prev.adj.some((e) => e.n === n)) {
          const d = um(prev, n);
          prev.adj.push({ n, d }); n.adj.push({ n: prev, d });
          segs.push([prev, n, line]);
        }
        prev = n;
      }
    }
    return true;
  }
  const link = (a, b) => { if (a !== b && !a.adj.some((e) => e.n === b)) { const d = um(a, b); a.adj.push({ n: b, d }); b.adj.push({ n: a, d }); } };
  // Streets are stored one by one and simplified, so a crossing is often not a shared point:
  // join pieces of different streets where they cross or nearly touch.
  let joinedUpTo = 0;
  function joinStreets() {
    const cell = 40 / 1357, grid = new Map();
    segs.forEach((sg, i) => {
      const [a, b] = sg;
      for (let cx = Math.floor(Math.min(a.x, b.x) / cell); cx <= Math.floor(Math.max(a.x, b.x) / cell); cx++) {
        for (let cy = Math.floor(Math.min(a.y, b.y) / cell); cy <= Math.floor(Math.max(a.y, b.y) / cell); cy++) {
          const k = cx + ',' + cy; (grid.get(k) || grid.set(k, []).get(k)).push(i);
        }
      }
    });
    const tol = 12 / 1357;
    const close = (p, a, b) => {
      const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy;
      const u = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
      const x = a.x + u * dx, y = a.y + u * dy;
      return { x, y, d: Math.hypot(p.x - x, p.y - y) };
    };
    const done = new Set();
    for (const list of grid.values()) {
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          if (list[i] < joinedUpTo && list[j] < joinedUpTo) continue; // both already joined before
          const s1 = segs[list[i]], s2 = segs[list[j]];
          if (s1[2] === s2[2]) continue;
          const key = list[i] < list[j] ? list[i] + ':' + list[j] : list[j] + ':' + list[i];
          if (done.has(key)) continue;
          done.add(key);
          const [a, b] = s1, [c, d] = s2;
          const den = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
          if (den) {
            const t = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / den;
            const u = ((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / den;
            if (t > 0 && t < 1 && u > 0 && u < 1) {
              const jn = { k: 'j' + key, x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y), adj: [] };
              graph.nodes.set(jn.k, jn);
              for (const e of [a, b, c, d]) link(jn, e);
              continue;
            }
          }
          for (const [p, x, y] of [[a, c, d], [b, c, d], [c, a, b], [d, a, b]]) {
            const cp = close(p, x, y);
            if (cp.d < tol) {
              if (Math.hypot(cp.x - x.x, cp.y - x.y) < tol / 2) link(p, x);
              else if (Math.hypot(cp.x - y.x, cp.y - y.y) < tol / 2) link(p, y);
              else { link(p, x); link(p, y); }
            }
          }
        }
      }
    }
    joinedUpTo = segs.length;
  }
  function nearestNode(p) {
    let best = null, bd = 300;
    for (const n of graph.nodes.values()) {
      if (Math.abs(n.x - p.x) > 0.25 || Math.abs(n.y - p.y) > 0.25) continue;
      const d = um(n, p);
      if (d < bd) { bd = d; best = n; }
    }
    return best ? { n: best, d: bd } : null;
  }
  function astar(a, b) {
    const open = [[0, a]], g = new Map([[a, 0]]), from = new Map(), done = new Set();
    let steps = 0;
    while (open.length && steps++ < 400000) {
      const top = open[0], last = open.pop();
      if (open.length) {
        open[0] = last;
        for (let i = 0; ;) {
          const l = 2 * i + 1, r = l + 1;
          let m = i;
          if (l < open.length && open[l][0] < open[m][0]) m = l;
          if (r < open.length && open[r][0] < open[m][0]) m = r;
          if (m === i) break;
          [open[i], open[m]] = [open[m], open[i]]; i = m;
        }
      }
      const cur = top[1];
      if (cur === b) break;
      if (done.has(cur)) continue;
      done.add(cur);
      const gc = g.get(cur);
      for (const e of cur.adj) {
        const ng = gc + e.d;
        if (ng < (g.get(e.n) ?? Infinity)) {
          g.set(e.n, ng); from.set(e.n, cur);
          open.push([ng + um(e.n, b), e.n]);
          for (let i = open.length - 1; i > 0;) { const p = (i - 1) >> 1; if (open[p][0] <= open[i][0]) break; [open[p], open[i]] = [open[i], open[p]]; i = p; }
        }
      }
    }
    if (!g.has(b) || (a !== b && !from.has(b))) return null;
    const path = [b];
    for (let n = b; from.has(n);) { n = from.get(n); path.push(n); }
    return { m: g.get(b), path: path.reverse() };
  }

  const legs = new Map();
  const legKey = (a, b) => `${a.lon.toFixed(5)},${a.lat.toFixed(5)}>${b.lon.toFixed(5)},${b.lat.toFixed(5)}`;
  /**
   * The way from a to b along the streets: { m, coords: [[lon, lat]…], street: true },
   * or a straight line ({ street: false }) when the streets there are not known.
   */
  async function route(a, b) {
    const k = legKey(a, b);
    const hit = legs.get(k);
    if (hit) return hit;
    const straight = { m: meters(a, b) * 1.3, coords: [[a.lon, a.lat], [b.lon, b.lat]], street: false };
    try {
      await loadIndex();
      const ua = toUnits(a.lon, a.lat), ub = toUnits(b.lon, b.lat), size = hIndex.tileSize, mg = 0.08;
      const keys = [];
      for (let tx = Math.floor((Math.min(ua.x, ub.x) - mg) / size); tx <= Math.floor((Math.max(ua.x, ub.x) + mg) / size); tx++) {
        for (let ty = Math.floor((Math.min(ua.y, ub.y) - mg) / size); ty <= Math.floor((Math.max(ua.y, ub.y) + mg) / size); ty++) if (hIndex.tiles[tx + '_' + ty]) keys.push(tx + '_' + ty);
      }
      if (!keys.length || keys.length > 12) { legs.set(k, straight); return straight; }
      let fresh = false;
      for (const t of await Promise.all(keys.map(loadTile))) fresh = addRoads(t) || fresh;
      if (fresh) joinStreets();
      const na = nearestNode(ua), nb = nearestNode(ub);
      const r = na && nb ? astar(na.n, nb.n) : null;
      const out = r
        ? { m: r.m + na.d + nb.d, coords: [[a.lon, a.lat], ...r.path.map((n) => toLonLat(n.x, n.y)), [b.lon, b.lat]], street: true }
        : straight;
      legs.set(k, out);
      return out;
    } catch {
      return straight;
    }
  }

  return { loadSchedules, loadIndex, loadStreets, search, geocode, findStreets, houseOn, housesNear, houseState, nextChange, route,
    get schedules() { return schedules; } };
}

// ---- the order of the stops ----

/**
 * The shortest order to visit the stops from a start point: nearest first, then improved by
 * reversing pieces (2-opt) while that shortens the way. `dist(a, b)` gives the cost of a leg.
 * Returns the indices of `stops` in visiting order.
 */
export function bestOrder(stops, start, dist = meters) {
  const n = stops.length;
  if (n < 2) return stops.map((_, i) => i);
  const left = new Set(stops.map((_, i) => i));
  const order = [];
  let cur = start;
  while (left.size) {
    let bi = -1, bd = Infinity;
    for (const i of left) {
      const d = cur ? dist(cur, stops[i]) : 0;
      if (d < bd) { bd = d; bi = i; }
    }
    order.push(bi); left.delete(bi); cur = stops[bi];
  }
  const pt = (i) => (i < 0 ? start : stops[order[i]]);
  const cost = (i, j) => (pt(i) && pt(j) ? dist(pt(i), pt(j)) : 0);
  for (let improved = true, guard = 0; improved && guard < 50; guard++) {
    improved = false;
    for (let i = start ? -1 : 0; i < n - 2; i++) {
      for (let j = i + 2; j < n; j++) {
        // Reverse order[i+1..j]: the legs (i, i+1) and (j, j+1) become (i, j) and (i+1, j+1).
        const before = cost(i, i + 1) + (j + 1 < n ? cost(j, j + 1) : 0);
        const after = cost(i, j) + (j + 1 < n ? cost(i + 1, j + 1) : 0);
        if (after + 1 < before) {
          const seg = order.slice(i + 1, j + 1).reverse();
          order.splice(i + 1, seg.length, ...seg);
          improved = true;
        }
      }
    }
  }
  return order;
}

/**
 * When the courier reaches each stop: ETA from leg lengths (metres), speed and minutes spent at each door.
 * `legsM[i]` is the way to stop i from the previous point. Returns [{ eta: Date, m: total metres }].
 */
export function timeline(legsM, startAt, speedKmh, stopMin) {
  let t = startAt.getTime(), total = 0;
  return legsM.map((m, i) => {
    total += m;
    t += m / 1000 / speedKmh * 3600000;
    const eta = new Date(t);
    t += (i < legsM.length - 1 ? stopMin : 0) * 60000;
    return { eta, m: total };
  });
}

/**
 * A turn instruction for the next bend of the way ahead: { turn: 'left'|'right'|'sharpLeft'|'sharpRight'|'straight'|'arrive', m }.
 * `coords` is the way from the courier on, [[lon, lat]…].
 */
export function nextTurn(coords) {
  let m = 0;
  for (let i = 1; i < coords.length - 1; i++) {
    const a = { lon: coords[i - 1][0], lat: coords[i - 1][1] }, b = { lon: coords[i][0], lat: coords[i][1] }, c = { lon: coords[i + 1][0], lat: coords[i + 1][1] };
    m += meters(a, b);
    if (meters(b, c) < 6) continue;
    let d = bearing(b, c) - bearing(a, b);
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    if (Math.abs(d) >= 35) return { turn: d > 0 ? (d > 120 ? 'sharpRight' : 'right') : (d < -120 ? 'sharpLeft' : 'left'), m };
  }
  for (let i = Math.max(1, coords.length - 1); i < coords.length; i++) m += meters({ lon: coords[i - 1][0], lat: coords[i - 1][1] }, { lon: coords[i][0], lat: coords[i][1] });
  return { turn: 'arrive', m };
}

/** The way that is still ahead: the part of `coords` after the point nearest to `pos`, starting at `pos`. */
export function remaining(coords, pos) {
  if (coords.length < 2) return coords;
  let bi = 0, bd = Infinity, bp = null;
  for (let i = 0; i < coords.length - 1; i++) {
    const a = coords[i], b = coords[i + 1];
    const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
    const u = l ? Math.max(0, Math.min(1, ((pos.lon - a[0]) * dx + (pos.lat - a[1]) * dy) / l)) : 0;
    const p = [a[0] + u * dx, a[1] + u * dy];
    const d = meters(pos, { lon: p[0], lat: p[1] });
    if (d < bd) { bd = d; bi = i; bp = p; }
  }
  return { coords: [[pos.lon, pos.lat], bp, ...coords.slice(bi + 1)], off: bd };
}

export function lengthM(coords) {
  let m = 0;
  for (let i = 1; i < coords.length; i++) m += meters({ lon: coords[i - 1][0], lat: coords[i - 1][1] }, { lon: coords[i][0], lat: coords[i][1] });
  return m;
}
