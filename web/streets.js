// Поріг: the streets, yards and doors. Its own data from OpenStreetMap (branch "data", built by data/build.py),
// and the way along them on foot, by bike or by car.
import { toLonLat, toUnits, meters, turnsOf } from './engine.js';

export const STREETS_BASE = 'https://raw.githubusercontent.com/vkardin/porih/data/';
const M = 1357; // metres in a map unit
const ONEWAY = 1, NO_CAR = 2, NO_FOOT = 4, NO_BIKE = 8, BIKE_BACK = 16, PRIVATE = 32, ROUGH = 64, CLOSED = 128;
export const OWN = 10; // a path people drew themselves


/** How much longer a metre of this street feels; 0 when it is closed. `back` is against a one-way street. */
export function weight(by, cls, f, back) {
  if (f & CLOSED) return 0;
  const priv = f & PRIVATE;
  if (by === 'car') {
    if (f & NO_CAR || (back && f & ONEWAY)) return 0;
    return [1, 0.75, 0.85, 1, 1.35, 0, 0, 0, 1.8, 0, 0][cls] * (priv ? 4 : 1);
  }
  if (by === 'walk') return f & NO_FOOT ? 0 : [1, 1.2, 1.08, 1, 1.02, 0.95, 1.05, 1.2, 1.15, 1.2, 0.95][cls] * (priv ? 1.6 : 1);
  if (cls === 1 && f & NO_BIKE && f & NO_FOOT) return 0; // a motorway
  let w = [1, 1.25, 1.05, 1, 1.2, 1.3, 0.8, 5, 1.35, 1.5, 1][cls] * (priv ? 1.8 : 1) * (f & ROUGH ? 1.3 : 1);
  if (f & NO_BIKE && cls !== 7) w *= 3; // on foot beside the bike
  if (back && f & ONEWAY && !(f & BIKE_BACK)) w *= 3;
  return w;
}

/** Metres a bend, a turn back and a gate feel like. A straight way is worth a little detour. */
const BEND = { bike: 45, walk: 12, car: 60 }, BACK = { bike: 90, walk: 15, car: 400 };
const GATE = { bike: [0, 60, 25, 8, 900], walk: [0, 25, 4, 0, 600], car: [0, 150, 120, 2000, 5000] };

export function createStreets(getJson) {
  let index = null, indexLoading = null;
  const loadIndex = () => (indexLoading ||= getJson(STREETS_BASE + 'index.json', 24 * 3600000).then((j) => (index = j)).catch((e) => { indexLoading = null; throw e; }));
  const tiles = new Map();
  function loadTile(key) {
    let t = tiles.get(key);
    if (!t) {
      t = getJson(`${STREETS_BASE}t/${key}.json`, 14 * 24 * 3600000).then((d) => { addRoads(d); addGates(d); return unpack(d); }).catch((e) => { tiles.delete(key); throw e; });
      tiles.set(key, t);
    }
    return t;
  }
  function unpack(d) {
    const s = index.tileSize, q = index.q, at = (x, y) => toLonLat(d.tile[0] * s + x / q, d.tile[1] * s + y / q);
    const pt = (r) => { const [lon, lat] = at(r[0], r[1]); return { lon, lat }; };
    let run = 0; // the guesses of one building follow one another
    return {
      entrances: d.entrances.map((r) => ({ ...pt(r), facing: r[2], kind: r[3], ref: r[4], flats: r[5], n: r[6] || 0 })),
      guesses: (d.guesses || []).map((r, i, all) => { const q = all[i - 1]; if (!q || q[2] !== r[2] || Math.abs(q[3] - r[3]) !== 1) run++; return { ...pt(r), facing: r[2], kind: 1, ref: String(r[3]), flats: r[4], guess: true, run: `${d.tile.join('_')}:${run}` }; }),
      blocks: d.blocks.map((r) => ({ ...pt(r), levels: r[2], flats: r[3], count: r[4] || 0, per: r[5] || 0 })),
      barriers: d.barriers.map((r) => ({ ...pt(r), kind: r[2] })),
      ways: d.roads.filter((r) => r[0] > 3 && r[0] !== 9).map((r) => { let x = r[3], y = r[4]; const c = [at(x, y)]; for (let i = 5; i < r.length; i += 2) { x += r[i]; y += r[i + 1]; c.push(at(x, y)); } return { cls: r[0], c }; }),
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
    return { key: keys.join(), entrances: got.flatMap((t) => t.entrances), blocks: got.flatMap((t) => t.blocks), barriers: got.flatMap((t) => t.barriers), places: got.flatMap((t) => t.places), ways: got.flatMap((t) => t.ways), guesses: got.flatMap((t) => t.guesses) };
  }

  // ---- the network, grown tile by tile ----
  const ids = new Map(), nx = [], ny = [], head = [], parent = [], size = [];
  const eTo = [], eNext = [], eM = [], eCls = [], eFlag = [], eName = [], eBack = [], eDir = [], gates = new Map(); // edges come in pairs: e and e ^ 1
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
      eTo.push(to); eM.push(m); eCls.push(cls); eFlag.push(f); eName.push(name); eBack.push(back); eDir.push(Math.atan2(ny[to] - ny[from], nx[to] - nx[from])); eNext.push(head[from]); head[from] = eTo.length - 1;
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
      // A street comes with every tile it crosses. The middle tells apart two ways round the same yard.
      const h = r.length >> 2 | 1; let mx = 0, my = 0;
      for (let i = 5; i < 5 + 2 * (h >> 1) && i < r.length; i += 2) { mx += r[i]; my += r[i + 1]; }
      const sig = `${x},${y},${ex},${ey},${r.length},${r[0]},${mx},${my}`;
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
  const loaded = new Set(), blocks = [];
  function addGates(d) {
    loaded.add(d.tile[0] + '_' + d.tile[1]);
    for (const b of d.blocks) blocks.push({ x: d.tile[0] * index.tileSize + b[0] / index.q, y: d.tile[1] * index.tileSize + b[1] / index.q, levels: b[2] });
    const ox = d.tile[0] * index.tileSize * index.q, oy = d.tile[1] * index.tileSize * index.q;
    for (const b of d.barriers) gates.set((ox + b[0]) * 4194304 + oy + b[1], b[2]);
  }
  const gateAt = [];
  function readGates() { for (const [k, kind] of gates) { const n = ids.get(k); if (n != null) { gateAt[n] = kind; gates.delete(k); } } }
  const tail = (e) => eTo[e ^ 1];

  // ---- paths people draw: { id, pts: [[lon, lat], ...] } ----
  let own = [];
  const laid = new Map(); // id -> its edges, or null while there is no street to join
  function setOwn(list) {
    own = list.filter((p) => p.pts && p.pts.length > 1);
    const keep = new Set(own.map((p) => p.id));
    for (const [id, l] of laid) if (!keep.has(id)) { if (l) for (const e of l) eFlag[e] |= CLOSED; laid.delete(id); }
  }
  /** A node at the end of a drawn path: on the street a few steps away, or a loose one. */
  function join(lon, lat) {
    const u = toUnits(lon, lat);
    let best = null;
    for (const x of around(u, 15 / M, () => true)) if (!best || x.d < best.d) best = x;
    if (!best) return node(Math.round(u.x * index.q), Math.round(u.y * index.q));
    const { e } = best, a = tail(e), b = eTo[e], n = node(Math.round(best.x * index.q), Math.round(best.y * index.q));
    if (n !== a && n !== b) { const f = e & 1 ? [b, a] : [a, b]; edge(f[0], n, eCls[e], eFlag[e], eName[e]); edge(n, f[1], eCls[e], eFlag[e], eName[e]); }
    return n;
  }
  function layOwn() {
    for (const p of own) {
      if (laid.has(p.id)) continue;
      const us = p.pts.map((c) => toUnits(c[0], c[1]));
      if (!us.every((u) => loaded.has(tileKey(u.x, u.y)))) continue;
      const nodes = p.pts.map((c, i) => (i === 0 || i === p.pts.length - 1 ? join(c[0], c[1]) : node(Math.round(us[i].x * index.q), Math.round(us[i].y * index.q)))), l = [];
      for (let i = 1; i < nodes.length; i++) if (nodes[i] !== nodes[i - 1]) { l.push(eTo.length, eTo.length + 1); edge(nodes[i - 1], nodes[i], OWN, NO_CAR, 0); }
      laid.set(p.id, l);
    }
  }

  /** Every street within r (map units) of a point: { e, t, x, y, d } with d in map units. */
  function around(u, r, ok) {
    const out = [], had = new Set();
    for (let cx = Math.floor((u.x - r) / CELL); cx <= Math.floor((u.x + r) / CELL); cx++) {
      for (let cy = Math.floor((u.y - r) / CELL); cy <= Math.floor((u.y + r) / CELL); cy++) {
        for (const e of grid.get(cx * 100003 + cy) || []) {
          if (had.has(e) || eFlag[e] & CLOSED || !ok(e)) continue;
          had.add(e);
          const a = tail(e), b = eTo[e], dx = nx[b] - nx[a], dy = ny[b] - ny[a], l = dx * dx + dy * dy;
          const t = l ? Math.max(0, Math.min(1, ((u.x - nx[a]) * dx + (u.y - ny[a]) * dy) / l)) : 0;
          const x = nx[a] + t * dx, y = ny[a] + t * dy, d = Math.hypot(u.x - x, u.y - y);
          if (d < r) out.push({ e, t, x, y, d });
        }
      }
    }
    return out;
  }
  const plain = (v) => String(v || '').toLowerCase().replace(/[^\p{L}\d]/gu, '');
  /**
   * Where one can leave the streets for a point: a few places, each with the effort of the last steps.
   * A house is reached from its own street; a block of flats rather from its yard, where the doors are.
   */
  function snap(p, by) {
    const u = toUnits(p.lon, p.lat);
    const ok = (e) => (weight(by, eCls[e], eFlag[e], false) || weight(by, eCls[e], eFlag[e], true)) && size[find(eTo[e])] >= 300;
    let list = [];
    const out = p.facing >= 0 ? [Math.sin(p.facing * Math.PI / 180), -Math.cos(p.facing * Math.PI / 180)] : null; // where a door looks
    for (const r of [out ? 130 : 70, 180, 500]) { list = around(u, r / M, ok); if (list.length) break; }
    if (!list.length) return null;
    const street = plain(p.street), nearest = Math.min(...list.map((x) => x.d));
    const block = street && blocks.some((b) => b.levels > 3 && Math.hypot(b.x - u.x, b.y - u.y) < 0.012);
    const best = new Map();
    for (const x of list) {
      if (x.d > nearest * 2 + (out ? 60 : 30) / M) continue;
      const cls = eCls[x.e], name = names[eName[x.e]], mine = street && name && plain(name) === street, yard = !name && (cls === 4 || cls === 5 || cls === OWN);
      const k = !street ? 2 : block ? (yard ? 1.2 : 2.5) : mine ? 1 : cls < 4 ? (name ? 4 : 3) : 2;
      const c = { ...x, d: x.d * M, acc: x.d * M * k + (street && !block && name && !mine && cls < 4 ? 40 : 0) + (out && (x.x - u.x) * out[0] + (x.y - u.y) * out[1] < -3 / M ? 150 : 0) }, key = `${cls}|${eName[x.e]}|${name ? '' : x.e}`;
      if (!best.has(key) || best.get(key).acc > c.acc) best.set(key, c);
    }
    return [...best.values()].sort((a, b) => a.acc - b.acc).slice(0, 6);
  }
  const turn = (a, b) => { let d = Math.abs(eDir[a] - eDir[b]); if (d > Math.PI) d = 2 * Math.PI - d; return d; };
  /**
   * Ways from one place to several, by the least effort, bends included: { m, edges, from, to } or null for each.
   * It goes from street to street, not from corner to corner: only so a bend has a price.
   */
  function ways(from, targets, by) {
    const n = eTo.length, cost = new Float64Array(n).fill(Infinity), via = new Int32Array(n).fill(-1), done = new Uint8Array(n);
    const hc = [], hn = [], bend = BEND[by] || BEND.bike, uturn = BACK[by] || BACK.bike, gate = GATE[by] || GATE.bike;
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
    const start = new Map();
    for (const s of from) {
      for (const [e, part] of [[s.e, 1 - s.t], [s.e ^ 1, s.t]]) {
        const we = w(e), c = s.acc + part * eM[e] * we;
        if (we && c < cost[e]) { cost[e] = c; start.set(e, s); push(c, e); }
      }
    }
    const best = targets.map(() => ({ c: Infinity })), at = new Map();
    targets.forEach((list, i) => {
      for (const t of list || []) {
        for (const [e, part] of [[t.e, t.t], [t.e ^ 1, 1 - t.t]]) {
          const we = w(e);
          if (!we) continue;
          const x = { i, e, m: part * eM[e], c: part * eM[e] * we + t.acc, t }, v = tail(e);
          if (at.has(v)) at.get(v).push(x); else at.set(v, [x]);
        }
        for (const s of from) { // on the same piece of street
          if (s.e !== t.e) continue;
          const we = w(t.t >= s.t ? t.e : t.e ^ 1), m = Math.abs(t.t - s.t) * eM[t.e], c = s.acc + t.acc + m * we;
          if (we && c < best[i].c) best[i] = { c, m, from: s, to: t, edges: null };
        }
      }
    });
    let limit = Infinity;
    const lim = () => { limit = Math.max(...best.map((b, i) => (targets[i] ? b.c : 0))); };
    lim();
    while (hc.length && hc[0] < limit) {
      const e = pop();
      if (done[e]) continue;
      done[e] = 1;
      const v = eTo[e], base = cost[e] + (gateAt[v] ? gate[gateAt[v]] : 0), ends = at.get(v);
      if (ends) {
        for (const x of ends) {
          const c = base + x.c + (x.e === (e ^ 1) ? uturn : turn(e, x.e) > 0.75 ? bend : 0);
          if (c < best[x.i].c) best[x.i] = { c, last: e, m: x.m, to: x.t, lastEdge: x.e, edges: true };
        }
        lim();
      }
      for (let f = head[v]; f >= 0; f = eNext[f]) {
        if (done[f]) continue;
        const wf = w(f);
        if (!wf) continue;
        const c = base + eM[f] * wf + (f === (e ^ 1) ? uturn : turn(e, f) > 0.75 ? bend : 0);
        if (c < cost[f]) { cost[f] = c; via[f] = e; start.delete(f); push(c, f); }
      }
    }
    return best.map((b) => {
      if (b.c === Infinity) return null;
      if (!b.edges) return b;
      const edges = [];
      let e = b.last;
      while (e >= 0) { edges.push(e); e = via[e]; }
      edges.reverse();
      const s = start.get(edges[0]), part = s.e === edges[0] ? 1 - s.t : s.t;
      return { m: b.m + part * eM[edges[0]] + edges.slice(1).reduce((x, f) => x + eM[f], 0), from: s, to: b.to, edges, lastEdge: b.lastEdge };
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
    readGates(); layOwn();
    return true;
  }
  /** { m, coords, street: true, turns: [{ at, turn, name }] } or null. */
  async function route(a, b, by) {
    if (!await prepare([a, b])) return null;
    const from = snap(a, by), to = snap(b, by), r = from && to ? ways(from, [to], by)[0] : null;
    if (!r) return null;
    const sa = r.from, sb = r.to, coords = [[a.lon, a.lat], toLonLat(sa.x, sa.y)], hows = [0];
    for (const e of r.edges || []) {
      const v = eTo[e];
      coords.push(degree(v, by) > 2 ? [...toLonLat(nx[v], ny[v]), 1] : toLonLat(nx[v], ny[v])); hows.push(eName[e]);
    }
    coords.push(toLonLat(sb.x, sb.y)); hows.push(eName[r.edges ? r.lastEdge : sa.e]);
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
      return points.map((q, j) => (i === j ? 0 : row[j] ? row[j].m + row[j].from.d + row[j].to.d : meters(p, q) * 1.6));
    });
  }
  return { loadIndex, things, route, table, setOwn, get index() { return index; }, get size() { return nx.length; } };
}

// ---- flats and doors ----

/** "1-36;73-80" -> [[1, 36], [73, 80]] */
export const ranges = (text) => String(text || '').split(/[;,]/).map((r) => r.match(/(\d+)\s*(?:[-–]\s*(\d+))?/)).filter(Boolean).map((m) => [Number(m[1]), Number(m[2] || m[1])]).filter(([a, b]) => b >= a && b < 5000);

/**
 * Which door leads to a flat and on which floor it is. `doors` are the doors of one building ({ ref, flats }),
 * `levels` its height, `total` the number of flats when known. { ref, floor, sure } or null.
 */
export function doorOfFlat(flat, all, levels, total, est) {
  const n = parseInt(flat, 10);
  if (!n) return null;
  const doors = all.filter((d) => !d.guess || est); // a guessed door is a place to go, never a proof
  const known = doors.filter((d) => !d.guess).map((d) => ({ d, r: ranges(d.flats) })).filter((x) => x.r.length);
  const floorIn = (from, count) => (levels > 1 && count >= levels ? Math.min(levels, Math.floor((n - from) / Math.max(1, Math.round(count / levels))) + 1) : null);
  for (const { d, r } of known) {
    const hit = r.find(([a, b]) => n >= a && n <= b);
    if (hit) return { ref: d.ref, door: d, floor: r.length === 1 ? floorIn(hit[0], hit[1] - hit[0] + 1) : null, sure: true };
  }
  const nums = [...new Set(doors.filter((d) => !d.guess).map((d) => parseInt(d.ref, 10)).filter((x) => x > 0 && x < 40))].sort((a, b) => a - b);
  const whole = nums.length > 0 && nums[0] === 1 && nums[nums.length - 1] === nums.length;
  // One door's flats tell the rest: entrances of a block are usually alike and counted in a row.
  const one = known.find((x) => x.r.length === 1 && parseInt(x.d.ref, 10));
  let per = 0;
  if (one) { const k = parseInt(one.d.ref, 10), [a, b] = one.r[0]; per = b - a + 1; if (a !== (k - 1) * per + 1) return null; } else if (total && whole) per = Math.round(total / nums.length);
  if (!per && est && est.count) {
    const k = Math.min(est.count, Math.ceil(n / est.per)), a = (k - 1) * est.per;
    return { ref: String(k), door: doors.find((x) => parseInt(x.ref, 10) === k) || null, floor: n <= a + est.per && levels >= 8 ? floorIn(a + 1, est.per) : null, sure: false };
  }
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
