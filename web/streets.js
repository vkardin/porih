// Поріг: the streets, yards and doors. Its own data from OpenStreetMap (branch "data", built by data/build.py),
// and the way along them on foot, by bike or by car.
import { toLonLat, toUnits, meters, turnsOf } from './engine.js';

export const STREETS_BASE = 'https://raw.githubusercontent.com/vkardin/porih/data/';
const M = 1357; // metres in a map unit
const ONEWAY = 1, NO_CAR = 2, NO_FOOT = 4, NO_BIKE = 8, BIKE_BACK = 16, PRIVATE = 32, ROUGH = 64;

/** How much longer a metre of this street feels; 0 when it is closed. `back` is against a one-way street. */
export function weight(by, cls, f, back) {
  const priv = f & PRIVATE;
  if (by === 'car') {
    if (f & NO_CAR || (back && f & ONEWAY)) return 0;
    return [1, 0.75, 0.85, 1, 1.35, 0, 0, 0, 1.8][cls] * (priv ? 4 : 1);
  }
  if (by === 'walk') return f & NO_FOOT ? 0 : [1, 1.15, 1.05, 1, 1, 0.95, 1.05, 1.2, 1.1][cls] * (priv ? 1.6 : 1);
  if (cls === 1 && f & NO_BIKE && f & NO_FOOT) return 0; // a motorway
  let w = [1, 1.35, 1.1, 1, 1.05, 1.2, 0.8, 5, 1.3][cls] * (priv ? 1.8 : 1) * (f & ROUGH ? 1.3 : 1);
  if (f & NO_BIKE && cls !== 7) w *= 3; // on foot beside the bike
  if (back && f & ONEWAY && !(f & BIKE_BACK)) w *= 3;
  return w;
}

export function createStreets(getJson) {
  let index = null, indexLoading = null;
  const loadIndex = () => (indexLoading ||= getJson(STREETS_BASE + 'index.json', 24 * 3600000).then((j) => (index = j)).catch((e) => { indexLoading = null; throw e; }));
  const tiles = new Map();
  function loadTile(key) {
    let t = tiles.get(key);
    if (!t) {
      t = getJson(`${STREETS_BASE}t/${key}.json`, 14 * 24 * 3600000).then((d) => { addRoads(d); return unpack(d); }).catch((e) => { tiles.delete(key); throw e; });
      tiles.set(key, t);
    }
    return t;
  }
  function unpack(d) {
    const s = index.tileSize, q = index.q, at = (x, y) => toLonLat(d.tile[0] * s + x / q, d.tile[1] * s + y / q);
    const pt = (r) => { const [lon, lat] = at(r[0], r[1]); return { lon, lat }; };
    return {
      entrances: d.entrances.map((r) => ({ ...pt(r), facing: r[2], kind: r[3], ref: r[4], flats: r[5] })),
      blocks: d.blocks.map((r) => ({ ...pt(r), levels: r[2], flats: r[3] })),
      barriers: d.barriers.map((r) => ({ ...pt(r), kind: r[2] })),
      places: d.places.map((r) => ({ ...pt(r), kind: r[2], name: r[3] })),
    };
  }
  const tileKey = (x, y) => Math.floor(x / index.tileSize) + '_' + Math.floor(y / index.tileSize);
  function keysIn(x0, y0, x1, y1) {
    const s = index.tileSize, out = [];
    for (let tx = Math.floor(x0 / s); tx <= Math.floor(x1 / s); tx++) for (let ty = Math.floor(y0 / s); ty <= Math.floor(y1 / s); ty++) out.push(tx + '_' + ty);
    return out;
  }
  /** Doors, landmarks and the rest within a box of map units; tiles that are not there are skipped. */
  async function things(x0, y0, x1, y1) {
    await loadIndex();
    const keys = keysIn(x0, y0, x1, y1).filter((k) => index.tiles[k]);
    const got = (await Promise.all(keys.map((k) => loadTile(k).catch(() => null)))).filter(Boolean);
    return { key: keys.join(), entrances: got.flatMap((t) => t.entrances), blocks: got.flatMap((t) => t.blocks), barriers: got.flatMap((t) => t.barriers), places: got.flatMap((t) => t.places) };
  }

  // ---- the network, grown tile by tile ----
  const ids = new Map(), nx = [], ny = [], head = [], parent = [], size = [];
  const eTo = [], eNext = [], eM = [], eCls = [], eFlag = [], eName = [], eBack = []; // edges come in pairs: e and e ^ 1
  const names = [''], nameIds = new Map([['', 0]]), seen = new Set(), grid = new Map(), CELL = 0.05;
  const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
  function node(gx, gy) {
    const k = gx * 4194304 + gy;
    let n = ids.get(k);
    if (n == null) { n = nx.length; ids.set(k, n); nx.push(gx / index.q); ny.push(gy / index.q); head.push(-1); parent.push(n); size.push(1); }
    return n;
  }
  function edge(a, b, cls, f, name) {
    const m = Math.hypot(nx[a] - nx[b], ny[a] - ny[b]) * M, e = eTo.length;
    for (const [from, to, back] of [[a, b, false], [b, a, true]]) {
      eTo.push(to); eM.push(m); eCls.push(cls); eFlag.push(f); eName.push(name); eBack.push(back); eNext.push(head[from]); head[from] = eTo.length - 1;
    }
    let p = find(a), q = find(b);
    if (p !== q) { if (size[p] < size[q]) [p, q] = [q, p]; parent[q] = p; size[p] += size[q]; }
    for (let cx = Math.floor(Math.min(nx[a], nx[b]) / CELL); cx <= Math.floor(Math.max(nx[a], nx[b]) / CELL); cx++) {
      for (let cy = Math.floor(Math.min(ny[a], ny[b]) / CELL); cy <= Math.floor(Math.max(ny[a], ny[b]) / CELL); cy++) {
        const k = cx * 100003 + cy, l = grid.get(k);
        if (l) l.push(e); else grid.set(k, [e]);
      }
    }
  }
  function addRoads(d) {
    const ox = d.tile[0] * index.tileSize * index.q, oy = d.tile[1] * index.tileSize * index.q;
    const nameOf = d.names.map((n) => { let i = nameIds.get(n); if (i == null) { i = names.length; names.push(n); nameIds.set(n, i); } return i; });
    for (const r of d.roads) {
      let x = ox + r[3], y = oy + r[4], ex = x, ey = y;
      for (let i = 5; i < r.length; i += 2) { ex += r[i]; ey += r[i + 1]; }
      const sig = `${x},${y},${ex},${ey},${r.length},${r[0]}`; // a street comes with every tile it crosses
      if (seen.has(sig)) continue;
      seen.add(sig);
      let prev = node(x, y);
      for (let i = 5; i < r.length; i += 2) {
        x += r[i]; y += r[i + 1];
        const n = node(x, y);
        if (n !== prev) edge(prev, n, r[0], r[1], nameOf[r[2]]);
        prev = n;
      }
    }
  }
  const tail = (e) => eTo[e ^ 1];
  /** The nearest place on a street open for this way of moving, in a part of the network that leads somewhere. */
  function snap(p, by) {
    const u = toUnits(p.lon, p.lat);
    let best = null;
    for (const r of [60, 180, 500]) {
      const rr = r / M;
      let bd = rr;
      for (let cx = Math.floor((u.x - rr) / CELL); cx <= Math.floor((u.x + rr) / CELL); cx++) {
        for (let cy = Math.floor((u.y - rr) / CELL); cy <= Math.floor((u.y + rr) / CELL); cy++) {
          for (const e of grid.get(cx * 100003 + cy) || []) {
            if (!weight(by, eCls[e], eFlag[e], false) || size[find(eTo[e])] < 300) continue;
            const a = tail(e), b = eTo[e], dx = nx[b] - nx[a], dy = ny[b] - ny[a], l = dx * dx + dy * dy;
            const t = l ? Math.max(0, Math.min(1, ((u.x - nx[a]) * dx + (u.y - ny[a]) * dy) / l)) : 0;
            const x = nx[a] + t * dx, y = ny[a] + t * dy, d = Math.hypot(u.x - x, u.y - y);
            if (d < bd) { bd = d; best = { e, t, x, y, d: d * M }; }
          }
        }
      }
      if (best) return best;
    }
    return null;
  }
  /** Ways from one snapped place to several, by the least effort: [{ m, edges }] or null for each. */
  function ways(from, targets, by) {
    const n = nx.length, cost = new Float64Array(n).fill(Infinity), via = new Int32Array(n).fill(-1), done = new Uint8Array(n);
    const hc = [], hn = [];
    const push = (c, v) => {
      let i = hc.length;
      hc.push(c); hn.push(v);
      while (i) { const p = (i - 1) >> 1; if (hc[p] <= c) break; hc[i] = hc[p]; hn[i] = hn[p]; i = p; }
      hc[i] = c; hn[i] = v;
    };
    const pop = () => {
      const v = hn[0], c = hc.pop(), w = hn.pop(), len = hc.length;
      if (len) {
        let i = 0;
        for (;;) { let k = 2 * i + 1; if (k >= len) break; if (k + 1 < len && hc[k + 1] < hc[k]) k++; if (hc[k] >= c) break; hc[i] = hc[k]; hn[i] = hn[k]; i = k; }
        hc[i] = c; hn[i] = w;
      }
      return v;
    };
    const w = (e) => weight(by, eCls[e], eFlag[e], eBack[e]);
    const wf = w(from.e), wb = w(from.e ^ 1), fm = eM[from.e];
    if (wf) { const c = (1 - from.t) * fm * wf; cost[eTo[from.e]] = c; push(c, eTo[from.e]); }
    if (wb) { const c = from.t * fm * wb, a = tail(from.e); if (c < cost[a]) { cost[a] = c; push(c, a); } }
    const need = new Set(targets.filter(Boolean).flatMap((t) => [eTo[t.e], tail(t.e)]));
    while (hc.length && need.size) {
      const v = pop();
      if (done[v]) continue;
      done[v] = 1; need.delete(v);
      for (let e = head[v]; e >= 0; e = eNext[e]) {
        const we = w(e);
        if (!we) continue;
        const c = cost[v] + eM[e] * we, to = eTo[e];
        if (c < cost[to]) { cost[to] = c; via[to] = e; push(c, to); }
      }
    }
    return targets.map((t) => {
      if (!t) return null;
      const tm = eM[t.e], a = tail(t.e), b = eTo[t.e], w1 = w(t.e), w2 = w(t.e ^ 1);
      const ca = w1 ? cost[a] + t.t * tm * w1 : Infinity, cb = w2 ? cost[b] + (1 - t.t) * tm * w2 : Infinity;
      if (t.e === from.e) {
        const fwd = t.t >= from.t, ws = fwd ? wf : wb, c = Math.abs(t.t - from.t) * fm * ws;
        if (ws && c <= Math.min(ca, cb)) return { m: Math.abs(t.t - from.t) * fm, nodes: [], edges: [] };
      }
      const end = ca <= cb ? a : b;
      if (Math.min(ca, cb) === Infinity) return null;
      const edges = [];
      let v = end;
      while (via[v] >= 0) { edges.push(via[v]); v = tail(via[v]); }
      edges.reverse();
      let m = edges.reduce((s, e) => s + eM[e], 0) + (end === a ? t.t : 1 - t.t) * tm;
      m += (v === eTo[from.e] ? 1 - from.t : from.t) * fm;
      return { m, start: v, edges, firstEdge: v === eTo[from.e] ? from.e : from.e ^ 1, lastEdge: end === a ? t.e : t.e ^ 1 };
    });
  }
  const degree = (v, by) => { let k = 0; for (let e = head[v]; e >= 0; e = eNext[e]) if (weight(by, eCls[e], eFlag[e], eBack[e])) k++; return k; };

  /** Loads the streets around the points; false where this data does not reach. */
  async function prepare(points) {
    await loadIndex();
    const us = points.map((p) => toUnits(p.lon, p.lat)), mg = 0.7;
    if (us.some((u) => !index.tiles[tileKey(u.x, u.y)])) return false;
    const xs = us.map((u) => u.x), ys = us.map((u) => u.y);
    const keys = keysIn(Math.min(...xs) - mg, Math.min(...ys) - mg, Math.max(...xs) + mg, Math.max(...ys) + mg).filter((k) => index.tiles[k]);
    if (keys.length > 60) return false;
    await Promise.all(keys.map(loadTile));
    return true;
  }
  /** { m, coords, street: true, turns: [{ at, turn, name }] } or null. */
  async function route(a, b, by) {
    if (!await prepare([a, b])) return null;
    const sa = snap(a, by), sb = snap(b, by), r = sa && sb ? ways(sa, [sb], by)[0] : null;
    if (!r) return null;
    const coords = [[a.lon, a.lat], toLonLat(sa.x, sa.y)], hows = [0];
    if (r.start != null) {
      const add = (v, e) => { coords.push(degree(v, by) > 2 ? [...toLonLat(nx[v], ny[v]), 1] : toLonLat(nx[v], ny[v])); hows.push(eName[e]); };
      add(r.start, r.firstEdge);
      for (const e of r.edges) add(eTo[e], e);
      coords.push(toLonLat(sb.x, sb.y)); hows.push(eName[r.lastEdge]);
    } else { coords.push(toLonLat(sb.x, sb.y)); hows.push(eName[sa.e]); }
    if (sa.d > 15) coords[1] = [...coords[1], 1];
    coords.push([b.lon, b.lat]); hows.push(0);
    return { m: r.m + sa.d + sb.d, coords, street: true, by, turns: turnsOf(coords, hows.map((i) => names[i])) };
  }
  /** Lengths of the ways between all the points, metres; null where the data does not reach. */
  async function table(points, by) {
    if (!await prepare(points)) return null;
    const sn = points.map((p) => snap(p, by));
    return points.map((p, i) => {
      const row = sn[i] ? ways(sn[i], sn, by) : [];
      return points.map((q, j) => (i === j ? 0 : row[j] ? row[j].m + sn[i].d + sn[j].d : meters(p, q) * 1.6));
    });
  }
  return { loadIndex, things, route, table, get index() { return index; }, get size() { return nx.length; } };
}

// ---- flats and doors ----

/** "1-36;73-80" -> [[1, 36], [73, 80]] */
export const ranges = (text) => String(text || '').split(/[;,]/).map((r) => r.match(/(\d+)\s*(?:[-–]\s*(\d+))?/)).filter(Boolean).map((m) => [Number(m[1]), Number(m[2] || m[1])]).filter(([a, b]) => b >= a && b < 5000);

/**
 * Which door leads to a flat and on which floor it is. `doors` are the doors of one building ({ ref, flats }),
 * `levels` its height, `total` the number of flats when known. { ref, floor, sure } or null.
 */
export function doorOfFlat(flat, doors, levels, total) {
  const n = parseInt(flat, 10);
  if (!n) return null;
  const known = doors.map((d) => ({ d, r: ranges(d.flats) })).filter((x) => x.r.length);
  const floorIn = (from, count) => (levels > 1 && count >= levels ? Math.min(levels, Math.floor((n - from) / Math.max(1, Math.round(count / levels))) + 1) : null);
  for (const { d, r } of known) {
    const hit = r.find(([a, b]) => n >= a && n <= b);
    if (hit) return { ref: d.ref, door: d, floor: r.length === 1 ? floorIn(hit[0], hit[1] - hit[0] + 1) : null, sure: true };
  }
  const nums = [...new Set(doors.map((d) => parseInt(d.ref, 10)).filter((x) => x > 0 && x < 40))].sort((a, b) => a - b);
  const whole = nums.length > 0 && nums[0] === 1 && nums[nums.length - 1] === nums.length;
  // One door's flats tell the rest: entrances of a block are usually alike and counted in a row.
  const one = known.find((x) => x.r.length === 1 && parseInt(x.d.ref, 10));
  let per = 0;
  if (one) { const k = parseInt(one.d.ref, 10), [a, b] = one.r[0]; per = b - a + 1; if (a !== (k - 1) * per + 1) return null; } else if (total && whole) per = Math.round(total / nums.length);
  if (!per) return usual(n, levels, doors);
  const k = Math.ceil(n / per), d = doors.find((x) => parseInt(x.ref, 10) === k);
  return { ref: String(k), door: d || null, floor: floorIn((k - 1) * per + 1, per), sure: false };
}
/**
 * Nothing known but the height: most blocks from 9 floors have 4 flats on a floor, the five-storey ones 3 or 4.
 * On 9258 doors with known flats: right for 85% of nine-storey blocks; five-storey ones get a pair of numbers.
 */
function usual(n, levels, doors) {
  if (levels < 4) return null;
  const at = (per) => Math.ceil(n / (levels * per)), floor = (per) => Math.floor(((n - 1) % (levels * per)) / per) + 1;
  const a = at(4), b = levels < 8 ? at(3) : a;
  const door = a === b ? doors.find((x) => parseInt(x.ref, 10) === a) || null : null;
  return { ref: a === b ? String(a) : `${a}–${b}`, door, floor: a === b && levels >= 8 ? floor(4) : null, sure: false };
}
