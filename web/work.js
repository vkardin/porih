// Поріг: what stays on the phone: the orders done, the days, the money, the doors people add; and its copy in a file.
const LOG = 'porih-log-v1', DAYS = 'porih-days-v1', BASE = 'porih-base-v1', ME = 'porih-id-v1';
/** The shared base of doors: a Cloudflare Worker (tools/base). Until it answers, added doors wait on the phone. */
export const SHARED = 'https://porih-base.skirchak-vlad.workers.dev';
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
export const dayOf = (t = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kiev', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));

export function createWork() {
  let log = read(LOG, []), days = read(DAYS, {}), base = read(BASE, []);
  const id = read(ME, null) || (() => { const v = [...crypto.getRandomValues(new Uint8Array(9))].map((x) => x.toString(36)).join('').slice(0, 14); write(ME, v); return v; })();
  const keepLog = () => { if (!write(LOG, log)) { log = log.slice(-500); write(LOG, log); } };

  return {
    id,
    // ---- orders done and days ----
    done(s, more) {
      log = log.filter((x) => x.id !== s.id);
      const { id: sid, lon, lat, city, street, number, region, groups, home, kind, sum, fee, tip, pay } = s;
      log.push({ id: sid, t: Date.now(), lon, lat, city, street, number, region, groups, home, kind, sum, fee, tip, pay, ex: s.extras, ...more });
      keepLog();
    },
    undo(sid) { log = log.filter((x) => x.id !== sid); keepLog(); },
    patch(sid, v) { const x = log.find((y) => y.id === sid); if (x) { Object.assign(x, v); keepLog(); } },
    moved(m) {
      const d = dayOf(), x = (days[d] ||= { from: Date.now(), m: 0 });
      x.m += m; x.to = Date.now();
      if (Date.now() - (x.w || 0) > 15000) { x.w = Date.now(); write(DAYS, days); }
    },
    start() { const d = dayOf(); days[d] ||= { from: Date.now(), m: 0 }; days[d].to = Date.now(); write(DAYS, days); },
    /** One day in numbers. `set` are the settings: pay for a delivery, fuel per 100 km and its price. */
    day(d, set) {
      const list = log.filter((x) => dayOf(x.t) === d), ok = list.filter((x) => !x.why && x.kind !== 'pickup'), x = days[d] || { m: 0 };
      const fees = ok.reduce((s, o) => s + (Number(o.fee) || Number(set.fee) || 0), 0), tips = ok.reduce((s, o) => s + (Number(o.tip) || 0), 0);
      const km = x.m / 1000, fuel = set.by === 'car' ? km / 100 * (Number(set.fuel) || 0) * (Number(set.fuelPrice) || 0) : 0;
      const from = Math.min(x.from || Infinity, ...list.map((o) => o.t)), to = Math.max(x.to || 0, ...list.map((o) => o.t));
      return { list, ok: ok.length, failed: list.filter((o) => o.why).length, fees, tips, fuel, km, income: fees + tips - fuel,
        cash: ok.filter((o) => o.pay === 'cash').reduce((s, o) => s + (Number(o.sum) || 0), 0), ms: to > from ? to - from : 0 };
    },
    days: () => [...new Set([...Object.keys(days), ...log.map((x) => dayOf(x.t))])].sort().reverse(),

    // ---- doors, gates and notes people add ----
    base: () => base,
    add(item) {
      const x = { at: Date.now(), own: true, ...item, id: item.id || id + '-' + Date.now().toString(36) };
      base = base.filter((y) => y.id !== x.id); base.push(x);
      write(BASE, base);
      return x;
    },
    /** A delivery to an entrance: one record for a building and a number. The flats stay on the phone. */
    see(b, ref, spot, flat, rangeOf, levels) {
      const xid = `${id}-s${[...b + '|' + ref].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36)}`, old = base.find((x) => x.id === xid), n = old ? old.seen : 0;
      const x = { id: xid, at: Date.now(), own: true, kind: 'door', b, ref: String(ref), facing: spot.facing, seen: Math.min(9, n + 1),
        lon: old ? (old.lon * n + spot.lon) / (n + 1) : spot.lon, lat: old ? (old.lat * n + spot.lat) / (n + 1) : spot.lat, flats: old ? old.flats : '', at_flats: [...new Set([...((old && old.at_flats) || []), ...(flat ? [flat] : [])])].slice(-20) };
      base = [...base.filter((y) => y.id !== xid), x];
      const here = base.filter((y) => y.b === b && y.at_flats), all = here.flatMap((y) => y.at_flats.map((f) => ({ ref: Number(y.ref), flat: f })));
      for (const y of here) { const r = rangeOf(all, Number(y.ref), levels); if (r !== y.flats) { y.flats = r; y.sent = false; } }
      write(BASE, base);
      return x;
    },
    remove(xid) { const x = base.find((y) => y.id === xid); base = base.filter((y) => y.id !== xid); if (x && x.sent && x.by === id) base.push({ ...x, gone: true, sent: false }); write(BASE, base); },
    /** Sends what waits and takes what others added around a point. Quiet when there is no answer. */
    async sync(lon, lat) {
      const wait = base.filter((x) => !x.sent);
      try {
        for (let i = 0; i < wait.length; i += 20) {
          const part = wait.slice(i, i + 20);
          // The door code and the private note never leave the phone.
          const r = await fetch(SHARED + '/add', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: id, items: part.map(({ id: xid, lon: x, lat: y, kind, ref, flats, levels, facing, pts, b, seen, gone }) => ({ id: xid, lon: x, lat: y, kind, ref, flats, levels, facing, pts, b, seen, gone })) }) });
          if (!r.ok) throw new Error('HTTP ' + r.status);
          for (const x of part) { x.sent = true; x.by = id; }
        }
        if (Number.isFinite(lon)) {
          const r = await fetch(`${SHARED}/near?lon=${lon.toFixed(2)}&lat=${lat.toFixed(2)}`);
          if (r.ok) {
            const got = (await r.json()).items || [], mine = new Set(base.filter((x) => x.by === id || !x.sent).map((x) => x.id)), ids = new Set(got.map((x) => x.id));
            base = [...base.filter((x) => !ids.has(x.id) || mine.has(x.id)), ...got.filter((x) => !mine.has(x.id)).map((x) => ({ ...x, own: true, sent: true, others: true }))];
          }
        }
        base = base.filter((x) => !(x.gone && x.sent));
        write(BASE, base);
        return true;
      } catch { return false; }
    },

    // ---- a copy in a file ----
    dump: (extra) => JSON.stringify({ app: 'porih', v: 1, at: new Date().toISOString(), log, days, base, ...extra }),
    restore(text) {
      const d = JSON.parse(text);
      if (d.app !== 'porih' || !Array.isArray(d.log)) throw new Error('not a copy of Porih');
      const ids = new Set(log.map((x) => x.id));
      log = [...log, ...d.log.filter((x) => x && x.id && !ids.has(x.id))].sort((a, b) => a.t - b.t);
      for (const [k, v] of Object.entries(d.days || {})) if (!days[k] || (v.m || 0) > days[k].m) days[k] = v;
      const have = new Set(base.map((x) => x.id));
      base = [...base, ...(d.base || []).filter((x) => x && Number.isFinite(x.lon) && !have.has(x.id))];
      keepLog(); write(DAYS, days); write(BASE, base);
      return d;
    },
  };
}
