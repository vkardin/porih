// Поріг: entrances of a building put together from everything that is known: the map, people, deliveries, and
// what is worked out from the shape of the block (data/doors.py).
import { meters } from './engine.js';

const LAT = 111200;
export const refNo = (r) => (/^\d+$/.test(String(r || '')) ? Number(r) : 0);
/** One building in the shared base: its point, rounded to a metre. */
export const houseKey = (hs) => `${Number(hs.lon).toFixed(5)},${Number(hs.lat).toFixed(5)}`;

/** A building along its own axes, metres: u along the longer side, v across, 0 is the middle line. */
export function axes(ring) {
  if (!ring || ring.length < 4) return null;
  const o = ring[0], kx = LAT * Math.cos(o[1] * Math.PI / 180), pts = ring.map((p) => [(p[0] - o[0]) * kx, (p[1] - o[1]) * LAT]);
  let best = null;
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i][0] - pts[i - 1][0], dy = pts[i][1] - pts[i - 1][1], n = Math.hypot(dx, dy);
    if (n < 2) continue;
    const c = dx / n, s = dy / n, u = pts.map((p) => p[0] * c + p[1] * s), v = pts.map((p) => p[1] * c - p[0] * s);
    const u0 = Math.min(...u), u1 = Math.max(...u), v0 = Math.min(...v), v1 = Math.max(...v), a = (u1 - u0) * (v1 - v0);
    if (!best || a < best.a) best = { a, c, s, u0, u1, v0, v1 };
  }
  if (!best) return null;
  let { c, s, u0, u1, v0, v1 } = best;
  if (v1 - v0 > u1 - u0) [c, s, u0, u1, v0, v1] = [-s, c, v0, v1, -u1, -u0];
  const area = Math.abs(pts.slice(1).reduce((x, p, i) => x + pts[i][0] * p[1] - p[0] * pts[i][1], 0)) / 2, length = u1 - u0, width = v1 - v0, vm = (v0 + v1) / 2;
  return {
    length, width, plain: length > 13 && width > 8 && width < 18 && area > 0.8 * length * width,
    uv(p) { const x = (p.lon - o[0]) * kx, y = (p.lat - o[1]) * LAT; return { u: x * c + y * s - u0, v: y * c - x * s - vm }; },
    /** The place on the wall `u` metres along, on the side of the sign of `side`, facing outwards. */
    wall(u, side) {
      const a = u + u0, b = vm + Math.sign(side) * width / 2, x = a * c - b * s, y = a * s + b * c;
      return { lon: o[0] + x / kx, lat: o[1] + y / LAT, facing: Math.round(Math.atan2(-s * Math.sign(side), c * Math.sign(side)) * 180 / Math.PI + 360) % 360 };
    },
  };
}

/**
 * Doors from a walk along the building: a tap at each. A phone by a wall is ten metres off, sections are alike: on
 * a plain block the taps give the side, the direction and the number, the doors themselves stand evenly.
 */
export function walked(ring, taps, first = 1, per = 0) {
  const ax = axes(ring), flats = (i) => (per > 0 ? `${(first + i - 1) * per + 1}-${(first + i) * per}` : '');
  const at = ax ? taps.map((t) => ax.uv(t)) : [];
  if (!ax || !ax.plain || taps.length < 2) {
    return taps.map((t, i) => {
      if (!ax) return { lon: t.lon, lat: t.lat, facing: -1, ref: String(first + i), flats: flats(i) };
      const p = at[i], w = ax.plain ? ax.wall(Math.max(1, Math.min(ax.length - 1, p.u)), p.v || 1) : { lon: t.lon, lat: t.lat, facing: -1 };
      return { ...w, ref: String(first + i), flats: flats(i) };
    });
  }
  const side = at.reduce((s, p) => s + p.v, 0) >= 0 ? 1 : -1, n = taps.length;
  const mid = (n - 1) / 2, slope = at.reduce((s, p, i) => s + (i - mid) * p.u, 0);
  const up = Math.abs(at[n - 1].u - at[0].u) > 6 ? slope > 0 : side < 0; // standing still: from the left, as they are usually counted
  return taps.map((t, i) => ({ ...ax.wall(((up ? i : n - 1 - i) + 0.5) * ax.length / n, side), ref: String(first + i), flats: flats(i) }));
}

/** Which flats an entrance has, from the flats delivered there: [{ ref, flat }]. '' while several answers fit. */
export function rangeOf(seen, ref, levels) {
  if (!(levels > 1)) return '';
  const fits = [2, 3, 4, 5, 6, 7, 8].map((f) => f * levels).filter((per) => seen.every((s) => s.flat > (s.ref - 1) * per && s.flat <= s.ref * per));
  return fits.length === 1 && seen.length > 1 ? `${(ref - 1) * fits[0] + 1}-${ref * fits[0]}` : '';
}

const middle = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
/** Deliveries of several people to one entrance become one door; from two people or three deliveries it is certain. */
export function foldSeen(list) {
  const out = [], by = new Map();
  for (const d of list) {
    if (!d.seen) { out.push(d); continue; }
    const k = (d.b || '') + '|' + d.ref;
    if (by.has(k)) by.get(k).push(d); else by.set(k, [d]);
  }
  for (const g of by.values()) {
    const sure = g.length > 1 || g.reduce((s, d) => s + d.seen, 0) > 2, f = g.map((d) => d.flats).filter(Boolean);
    out.push({ ...g[0], lon: middle(g.map((d) => d.lon)), lat: middle(g.map((d) => d.lat)), flats: f.length && f.every((x) => x === f[0]) ? f[0] : '', learned: true, guess: !sure });
  }
  return out;
}

/** The doors of one building. `own`: added by people, `mapped`: from the map, `guesses`: worked out. */
export function doorsOf(own, mapped, guesses) {
  const people = own.filter((d) => !d.learned), learned = own.filter((d) => d.learned);
  const real = [...people, ...mapped.filter((d) => !people.some((o) => meters(o, d) < 6)).map((d) => (!d.ref && d.n ? { ...d, ref: String(d.n), guess: true } : d))];
  const has = (r, l) => l.some((d) => refNo(d.ref) === r && !d.guess);
  for (const d of learned) if (!has(refNo(d.ref), real)) { const i = real.findIndex((x) => x.guess && refNo(x.ref) === refNo(d.ref)); if (i >= 0) real[i] = { ...real[i], ...d, lon: real[i].lon, lat: real[i].lat }; else real.push(d); }
  const firm = real.filter((d) => refNo(d.ref) && !d.guess);
  // A certain door that stands elsewhere than worked out means that the count itself is wrong.
  const wrong = firm.some((d) => { const g = guesses.find((x) => refNo(x.ref) === refNo(d.ref)); return guesses.length && (!g || meters(g, d) > 14); });
  const more = wrong || real.some((d) => !d.learned && !d.guess) && !firm.length ? [] : guesses.filter((g) => !real.some((d) => refNo(d.ref) === refNo(g.ref)));
  return [...real, ...more.map((g) => ({ ...g, guess: true }))].sort((a, b) => (refNo(a.ref) || 99) - (refNo(b.ref) || 99));
}
