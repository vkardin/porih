// Поріг: the data and the arithmetic behind the courier's day.
// Buildings, streets and outage schedules come from the open data of «Коли Є»; nothing here needs a server of our own.

import { createStreets, ranges } from './streets.js';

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

// Kinds of streets as people shorten them, in Ukrainian and Russian.
const TYPES = [
  ['street', /^(вулиця|вулиці|вул|улица|улицы|ул|street|st)$/], ['lane', /^(провулок|пров|переулок|пер|lane)$/],
  ['avenue', /^(проспект|просп|пр-т|пр-кт|пр|avenue|ave)$/], ['boulevard', /^(бульвар|бул|б-р)$/], ['square', /^(площа|площадь|пл|майдан)$/],
  ['drive', /^(проїзд|проезд)$/], ['highway', /^(шосе|шоссе)$/], ['descent', /^(узвіз|спуск)$/], ['embankment', /^(набережна|набережная|наб)$/],
  ['deadend', /^(тупик|туп)$/], ['estate', /^(мікрорайон|микрорайон|мкрн|мкр-н|мкр|м-н|мікр|микр|житломасив|жилмассив|ж\/м|жм)$/],
];
const typeOf = (w) => { const t = TYPES.find(([, re]) => re.test(w)); return t ? t[0] : null; };
const PLACE = /^(м|г|с|смт|пгт|місто|город|село|селище|city|town)$/;
const tokens = (text) => text.toLowerCase().replace(/[’ʼ`‘]/g, "'").split(/[\s,.()"«»“”;:]+/).filter(Boolean);
/** The words that name a street or a town, without "вул.", "м." and the like. */
export const words = (text) => tokens(text).filter((w) => !typeOf(w) && !PLACE.test(w));
/** The kind of street in a name: the first kind word that is not the name itself ("Січеславська Набережна"). */
const kindIn = (text) => { for (const w of tokens(text)) { const t = typeOf(w); if (t) return t; } return null; };

const LATIN = { a: 'а', b: 'в', v: 'в', c: 'с', e: 'е', k: 'к', g: 'г' };
/** "50 - А" and "50а" are one number; "12-3" stays apart from "123". */
export const compactNum = (n) => String(n).toLowerCase().replace(/корп(ус)?\.?|кор\.?/g, 'к').replace(/(\d)\s*[-–]\s*(?=\d)/g, '$1/')
  .replace(/[\s\-–.]/g, '').replace(/[abvcekg]/g, (c) => LATIN[c]);

// Letters that differ between Ukrainian and Russian spelling become one, doubled letters single.
const FOLD = { і: 'и', ї: 'и', ы: 'и', й: 'и', є: 'е', э: 'е', ё: 'е', ґ: 'г', ъ: '', ь: '', "'": '' };
export const fold = (w) => w.toLowerCase().replace(/[’ʼ`‘]/g, "'").replace(/[іїыйєэёґъь']/g, (c) => FOLD[c]).replace(/(\p{L})\1/gu, '$1');
// Russian words people type for Ukrainian names that share no spelling.
const RU = new Map(Object.entries({
  победы: 'перемоги', независимости: 'незалежності', освобождения: 'визволення', строителей: 'будівельників', железнодорожная: 'залізнична',
  южная: 'південна', северная: 'північна', восточная: 'східна', западная: 'західна', больничная: 'лікарняна', солнечная: 'сонячна', солнечный: 'сонячний',
  цветочная: 'квіткова', рабочая: 'робітнича', октябрьская: 'жовтнева', лесная: 'лісова', марта: 'березня', мая: 'травня', февраля: 'лютого',
  января: 'січня', августа: 'серпня', сентября: 'вересня', ноября: 'листопада', единства: 'єдності', учителей: 'вчителів', главная: 'головна',
  победа: 'перемога', надежды: 'надії', тихая: 'тиха', труда: 'праці', учительская: 'вчительська', владимира: 'володимира', николая: 'миколи',
  александра: 'олександра', алексея: 'олексія', елены: 'олени', дмитрия: 'дмитра', сергея: 'сергія', леси: 'лесі', братьев: 'братів', воинов: 'воїнів',
  защитников: 'захисників', сечевых: 'січових', стрельцов: 'стрільців', металлургов: 'металургів', горняков: 'гірників', горняцкий: 'гірницький',
  рог: 'ріг', киев: 'київ', львов: 'львів', харьков: 'харків', николаев: 'миколаїв', днепр: 'дніпро', ровно: 'рівне', винница: 'вінниця',
  чернигов: 'чернігів', запорожье: 'запоріжжя', черновцы: 'чернівці', черкассы: 'черкаси', одесса: 'одеса', тернополь: 'тернопіль', сумы: 'суми',
  юбилейный: 'ювілейний', юбилейная: 'ювілейна', каменское: "кам'янське", никополь: 'нікополь', кривой: 'кривий',
}).map(([k, v]) => [fold(k), fold(v)]));
const query = (w) => { const f = fold(w).replace(/^(\d+)-лети[яюе]$/, '$1-ричя'); return RU.get(f) || f; };
// Case endings that differ between the two languages.
const stem = (w) => w.replace(/(ов|ев|ив)$/, 'ив').replace(/ая$/, 'а').replace(/яя$/, 'я').replace(/ое$/, 'е');

function edits(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let low = i;
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      low = Math.min(low, row[j]);
    }
    if (low > max) return max + 1;
    prev = row;
  }
  return prev[b.length];
}
/** How far a typed word is from a word of the name: 0 the same, up to 2, or Infinity when it is another word. */
function wordCost(w, x, typos) {
  if (w === x) return 0;
  if (/^\d/.test(w) || /^\d/.test(x)) return parseInt(w, 10) === parseInt(x, 10) && /^\d+(-?\p{L}{1,3})?$/u.test(w) ? 0.1 : Infinity;
  const a = stem(w), b = stem(x);
  if (a === b) return 0.1;
  if (a.length >= 4 && a.length === b.length && a.slice(0, -1) === b.slice(0, -1)) return 0.3;
  if (w.length >= 3 && x.startsWith(w)) return 0.5;
  if (!typos) return Infinity;
  const max = a.length >= 8 ? 2 : a.length >= 5 ? 1 : 0;
  if (!max) return Infinity;
  const d = edits(a, b, max);
  return d <= max ? 0.6 + 0.4 * d : Infinity;
}

const PHONE = /(?:\+?\s?3?8[\s(-]*)?\(?0\d{2}\)?[\s-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}(?!\d)/;
const CODE = /(?:код(?:\s+(?:домофон\p{L}*|двер\p{L}*|на\s+двер\p{L}*|під['’ʼ]?їзд\p{L}*|подъезд\p{L}*))?|домофон\p{L}*|(?<!\p{L})code)\s*[:#№=–-]?\s*([кkвv]?[\d*][\d*#]*(?:\s?[кkвv]\s?[\d*#]+)*#?)(?!\p{L})/iu;
const DETAIL = [
  ['entrance', "під['’ʼ`]?їзд\\p{L}*|под[ъь'’]?езд\\p{L}*|парадн\\p{L}*|п-д|entrance|під\\.|под\\."],
  ['floor', 'поверх\\p{L}*|этаж\\p{L}*|floor|пов\\.?|эт\\.?'],
  ['flat', 'квартир\\p{L}*|кв\\.?|офіс\\p{L}*|офис\\p{L}*|оф\\.?|apt\\.?|flat'],
];
const DETAIL_RE = new RegExp(`(?<!\\p{L})(?:${DETAIL.map(([k, re]) => `(?<${k}>${re})`).join('|')})(?!\\p{L})`, 'giu');

/** "під'їзд 3, кв 45" as well as "3 подъезд 5 этаж 12 кв": takes the details out of the text. */
function takeDetails(text) {
  const extras = {};
  let rest = text;
  const phone = rest.match(PHONE);
  if (phone) { extras.phone = phone[0].replace(/[^\d+]/g, '').replace(/^\+?3?80/, '+380').replace(/^0/, '+380'); rest = rest.replace(phone[0], ' '); }
  const due = rest.match(/(?<!\p{L})(?:до|by|не\s+пізніше|не\s+позже)\s*(\d{1,2})[:.](\d{2})(?!\d)/iu);
  if (due && Number(due[1]) < 24) { extras.due = due[1].padStart(2, '0') + ':' + due[2]; rest = rest.replace(due[0], ' , '); }
  const sum = rest.match(/(?:(?:сума|сумма|разом|итого|до\s+сплати|к\s+оплате)\s*:?\s*)?(\d{1,6}(?:[.,]\d{1,2})?)\s*(?:грн|₴|uah)\.?/iu);
  if (sum) { extras.sum = sum[1].replace(',', '.'); rest = rest.replace(sum[0], ' , '); }
  const pay = rest.match(/(?<!\p{L})(готівк\p{L}*|налич\p{L}*|cash|карт(?:ка|кою|ой|а)|безготівк\p{L}*|терм[іи]нал\p{L}*|оплачено|paid)(?!\p{L})/iu);
  if (pay) { extras.pay = /^(гот|нал|cash)/i.test(pay[1]) ? 'cash' : /^(опл|paid)/i.test(pay[1]) ? 'paid' : 'card'; rest = rest.replace(pay[0], ' , '); }
  const code = rest.match(CODE);
  if (code) { extras.code = code[1].replace(/\s/g, '').toUpperCase().replace(/K/g, 'К').replace(/V/g, 'В'); rest = rest.replace(code[0], ' , '); }
  const found = [...rest.matchAll(DETAIL_RE)];
  if (found.length) {
    const after = (m) => rest.slice(m.index + m[0].length).match(/^\s*[:№#-]?\s*(\d+\p{L}?)(?![\p{L}\d])/u);
    const before = (m) => rest.slice(0, m.index).match(/(\d+\p{L}?)(?:-?(?:й|ий|ый|ой|го))?\s*$/u);
    // The last word with nothing after it means the numbers come first.
    const numbersFirst = !after(found[found.length - 1]) && !!before(found[found.length - 1]);
    const cuts = [];
    for (const m of found) {
      const key = Object.keys(m.groups).find((k) => m.groups[k]);
      const hit = numbersFirst ? before(m) : after(m);
      if (!hit) { cuts.push([m.index, m.index + m[0].length]); continue; }
      if (!extras[key]) extras[key] = hit[1];
      cuts.push(numbersFirst ? [m.index - hit[0].length, m.index + m[0].length] : [m.index, m.index + m[0].length + hit[0].length]);
    }
    for (const [i, j] of cuts.sort((x, y) => y[0] - x[0])) rest = rest.slice(0, Math.max(0, i)) + ' , ' + rest.slice(j);
  }
  return { rest, extras };
}

const NUMBER = /(?<=^|[\s,.№])(\d{1,4}(?:\s*[/\-–]\s*\d{1,4}\p{L}?|\s?-?\p{L}(?!\p{L})(?:\s*\/\s*\d+)?|)(?:\s*(?:корпус|корп\.?|к\.?)\s*\d+)?)(?![\d:]|\p{L}|[.,]\d)/gu;
const NOT_STREET = /^(замовлення|заказ|order|сума|сумма|оплата|разом|итого|total|чек|час|время|тел|телефон|phone|грн|uah|доставка|сплати|оплатить|буд|будинок|дом|house|д|б|номер|до|к|о|об|на|від|від|от)$/;
const nameWords = (text) => words(text).filter((w) => !NOT_STREET.test(w) && /\p{L}{2}/u.test(w));

/**
 * One line of text into what to search for and the details around it.
 * "вул. Миру 50, під'їзд 3, кв 45, код 45#" -> { name: "вул. Миру", number: "50", tail: "", extras: { entrance: "3", flat: "45", code: "45#" } }
 */
export function parseLine(line) {
  const point = line.match(/(4[4-9]|5[0-2])\.(\d{3,})\s*(?:,|%2C)\s*\+?(2[2-9]|3\d|40)\.(\d{3,})/i);
  const text = line.replace(/https?:\/\/\S+/g, ' ').trim()
    // List numbering and order labels before the address: "1.", "2)", "Замовлення 12:", "Order #5 -".
    .replace(/^\s*\d{1,3}\s*[.)]\s+/u, '')
    .replace(/^(?:замовлення|заказ|order|адреса?|address|доставка|куди|куда|№|#)[^:\n]{0,24}:\s*/iu, '');
  const { rest, extras } = takeDetails(text);
  const clean = rest.split(',').map((x) => x.trim())
    .filter((x) => x && !/^\d{5}$/.test(x) && !/(?<!\p{L})(область|обл\.?|район|р-н|україна|украина|ukraine)(?!\p{L})/iu.test(x)).join(', ')
    .replace(/(?<!\p{L})(?:будинок|буд\.?|дом|house|д\.)\s*(?=\d)/giu, '');
  const hits = [...clean.matchAll(NUMBER)].filter((m) => nameWords(clean.slice(0, m.index)).length
    && !/^\s*(?:грн|uah|₴|хв|мин|год|шт|кг)/iu.test(clean.slice(m.index + m[0].length))
    && !/[-–](?:й|ї|я|го|ий|а|ша|га|та)$/iu.test(m[1]) | /^,|^$/.test(clean.slice(m.index + m[0].length).trim()));
  // "вул. 8 Березня 3": a number with a word right after it belongs to the name when another one follows.
  const m = hits.find((x, i) => i === hits.length - 1 || !/^\s+\p{L}{3}/u.test(clean.slice(x.index + x[0].length)));
  const name = (m ? clean.slice(0, m.index) : clean).replace(/[\s,]+$/, '').replace(/^[\s,]+/, '');
  const tail = m ? clean.slice(m.index + m[0].length).replace(/^[\s,.]+/, '').trim() : '';
  const out = { name, number: m ? m[1].replace(/\s+/g, '') : '', tail, extras, raw: line.trim() };
  if (point) out.point = { lat: Number(point[1] + '.' + point[2]), lon: Number(point[3] + '.' + point[4]) };
  return out;
}

/** A pasted list or a shared message into address lines; details on the lines below an address join it. */
export function splitAddresses(text) {
  const out = [];
  for (const line of text.split(/\r?\n|;/).map((x) => x.trim()).filter(Boolean)) {
    const p = parseLine(line);
    if (p.point || (p.number && nameWords(p.name).some((w) => w.length >= 3))) out.push(line);
    else if (out.length && Object.keys(p.extras).length) out[out.length - 1] += ', ' + line;
  }
  return out;
}

// ---- the engine: loads what it needs, finds addresses, routes, tells the power ----

/** JSON that also opens without a connection: what was loaded once stays on the phone. */
function storedFetch(fetchImpl) {
  const store = typeof caches !== 'undefined' ? caches.open('porih-data-v1').catch(() => null) : null;
  const net = async (url, ms) => {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), ms);
    try {
      const r = await fetchImpl(url, { signal: stop.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + url);
      const body = await r.text();
      const data = JSON.parse(body);
      if (store) store.then((c) => c && c.put(url, new Response(body, { headers: { 'content-type': 'application/json', 'x-at': String(Date.now()) } }))).catch(() => {});
      return data;
    } finally { clearTimeout(timer); }
  };
  /** `keep`: how long the stored copy is good without asking the network, ms. */
  return async (url, keep = 0) => {
    const c = store && await store;
    const hit = c && await c.match(url).catch(() => null);
    const fromStore = async () => ({ data: await hit.json(), at: Number(hit.headers.get('x-at')) || 0 });
    if (hit && Date.now() - Number(hit.headers.get('x-at')) < keep) return fromStore();
    try { return { data: await net(url, hit ? 8000 : 40000), at: Date.now() }; } catch (e) { if (hit) return fromStore(); throw e; }
  };
}
const HOUR = 3600000;

export function createEngine({ base = DATA_BASE, fetchImpl = (u, i) => fetch(u, i) } = {}) {
  const housesBase = base + 'houses/';
  const load = storedFetch(fetchImpl);
  const getJson = async (url, keep) => (await load(url, keep)).data;
  const streets = createStreets(getJson);

  // Schedules: refreshed when older than ten minutes.
  let schedules = null, schedulesAt = 0, schedulesLoading = null;
  async function loadSchedules(force) {
    if (!force && schedules && Date.now() - schedulesAt < 10 * 60000) return schedules;
    if (!schedulesLoading) {
      schedulesLoading = (async () => {
        const index = await getJson(base + 'index.json');
        const files = {};
        await Promise.all(index.regions.map(async (e) => {
          try { files[e.id] = await getJson(base + `regions/${e.id}.json`); } catch { /* that region stays unknown */ }
        }));
        schedules = { index, files };
        schedulesAt = Date.now();
        return schedules;
      })().catch((e) => { if (schedules) return schedules; throw e; }).finally(() => { schedulesLoading = null; });
    }
    return schedulesLoading;
  }

  let hIndex = null, hIndexLoading = null;
  function loadIndex() {
    if (!hIndexLoading) {
      hIndexLoading = getJson(housesBase + 'index.json', HOUR).then((j) => { hIndex = j; return j; })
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
      t = getJson(housesBase + key + '.json', 24 * HOUR).then(unpack).catch((e) => { tiles.delete(key); throw e; });
      tiles.set(key, t);
    }
    return t;
  }
  // The data leaves the town empty for Kyiv, which is a region of its own.
  const cityName = (city, region) => city || (region === 'kyiv-city' ? 'Київ' : '');
  function houseAt(t, i) {
    const gi = t.g[i];
    const set = gi >= 0 ? t.groups[gi] : null;
    const [lon, lat] = toLonLat(t.xs[i], t.ys[i]);
    const home = t.in && t.in.length ? t.in[t.ri ? t.ri[i] : 0] : null;
    return { lon, lat, city: cityName(t.cities[t.c[i]], home), street: t.streets[t.s[i]], number: t.n[i],
      region: set ? t.regions[set[0]] : null, groups: set ? set.slice(1) : [], est: !!(t.est && t.est.has(i)), home };
  }
  /** Buildings around a point, nearest first (a long press on the map, a shared pin). */
  async function housesNear(lon, lat, radius = 60) {
    await loadIndex();
    const u = toUnits(lon, lat), size = hIndex.tileSize, r = radius / 1357, keys = new Set();
    for (const dx of [-r, r]) for (const dy of [-r, r]) keys.add(Math.floor((u.x + dx) / size) + '_' + Math.floor((u.y + dy) / size));
    const out = [];
    for (const key of keys) {
      if (!hIndex.tiles[key]) continue;
      const t = await loadTile(key);
      for (let i = 0; i < t.xs.length; i++) {
        if (Math.abs(t.xs[i] - u.x) > r * 1.2 || Math.abs(t.ys[i] - u.y) > r * 1.2) continue;
        const hs = houseAt(t, i), d = meters({ lon, lat }, hs);
        if (d <= radius) out.push({ ...hs, d });
      }
    }
    return out.sort((a, b) => a.d - b.d);
  }
  /** The outline of a building as [[lon, lat]…], closed, or null. */
  async function outline(hs) {
    await loadIndex();
    const u = toUnits(hs.lon, hs.lat), s = hIndex.tileSize, key = Math.floor(u.x / s) + '_' + Math.floor(u.y / s);
    if (!hIndex.tiles[key]) return null;
    const t = await loadTile(key), q = hIndex.q;
    let bi = -1, bd = 6 / 1357;
    for (let i = 0; i < t.xs.length; i++) { const d = Math.hypot(t.xs[i] - u.x, t.ys[i] - u.y); if (d < bd) { bd = d; bi = i; } }
    const p = bi >= 0 && t.p && t.p[bi];
    if (!p) return null;
    const ring = [];
    for (let j = 0; j < p.length; j += 2) ring.push(toLonLat(t.xs[bi] + p[j] / q, t.ys[bi] + p[j + 1] / q));
    return [...ring, ring[0]];
  }
  /** What is known of a building beside its address: { doors, levels, total, outline }. `own` are doors people added. */
  async function building(hs, own = []) {
    const u = toUnits(hs.lon, hs.lat), r = 0.16, ring = await outline(hs).catch(() => null);
    const t = await streets.things(u.x - r, u.y - r, u.x + r, u.y + r).catch(() => null);
    const at = (p) => (ring ? remaining(ring, p).off : meters(hs, p) - 20);
    const doors = [...own, ...(t ? t.entrances : [])].filter((d) => Math.abs(d.lat - hs.lat) < 0.003 && at(d) < 7);
    // A door people described replaces the bare one drawn in the same place.
    const out = doors.filter((d, i) => d.own || !doors.some((o, j) => j !== i && o.own && meters(o, d) < 6)).sort((a, b) => (parseInt(a.ref, 10) || 99) - (parseInt(b.ref, 10) || 99));
    const b = t && t.blocks.map((x) => ({ x, d: meters(hs, x) })).filter((x) => x.d < 12).sort((p, q) => p.d - q.d)[0];
    const span = b && ranges(b.x.flats);
    return { doors: out, levels: b ? b.x.levels : 0, total: span && span.length === 1 && span[0][0] === 1 ? span[0][1] : 0, outline: ring };
  }
  /** The groups of a saved stop as the data has them now (operators renumber them). */
  async function refresh(stop) {
    const [same] = await housesNear(stop.lon, stop.lat, 5);
    if (!same) return false;
    const changed = stop.region !== same.region || String(stop.groups) !== String(same.groups) || stop.home !== same.home;
    Object.assign(stop, { region: same.region, groups: same.groups, est: same.est, home: same.home });
    return changed;
  }

  // Streets of every town, for the search.
  let streetIndex = null, streetLoading = null, townKeys = null;
  const townKey = (text) => words(text).map(query).join(' ');
  function loadStreets() {
    if (!streetLoading) {
      streetLoading = Promise.all([getJson(housesBase + 'streets.json', 24 * HOUR), loadIndex()]).then(([j]) => {
        streetIndex = j.items.map(([ri, city, street, keys]) => {
          const name = cityName(city, j.regions[ri]);
          return { region: j.regions[ri], city: name, own: city, street, keys, sw: words(street).map(fold), type: kindIn(street), town: townKey(name) };
        });
        townKeys = new Map();
        for (const s of streetIndex) if (s.town) { const t = townKeys.get(s.town) || { n: 0 }; t.n++; townKeys.set(s.town, t); }
        for (const [city, region, lon, lat, n] of hIndex.towns || []) {
          const t = townKeys.get(townKey(cityName(city, region)));
          if (t && !(t.houses > n)) Object.assign(t, { lon, lat, houses: n });
        }
        return streetIndex;
      }).catch((e) => { streetLoading = null; throw e; });
    }
    return streetLoading;
  }

  /** Takes a town out of the words of an address: "Кривий Ріг, Миру" -> { name: "Миру", town: "кривии риг" }. */
  function splitTown(p, wanted) {
    let town = '', name = p.name;
    const known = (text, marked) => {
      const k = townKey(text), t = k && townKeys.get(k);
      return t && (marked || k === wanted || t.houses >= 1500) ? k : '';
    };
    const marked = (x) => /^(?:м|г|с|смт|пгт|місто|город|село|селище)(?:\.|\s)/iu.test(x.trim());
    for (const part of p.tail.split(',')) { if (!town && part.trim()) town = known(part, marked(part)); }
    const parts = name.split(',').map((x) => x.trim()).filter(Boolean);
    if (parts.length > 1) {
      const keep = parts.filter((x, i) => {
        const k = parts.length > 1 && (i < parts.length - 1 || marked(x)) ? known(x, marked(x)) : '';
        if (k) town = k;
        return !k;
      });
      if (keep.length) name = keep.join(' ');
    }
    // No comma: "Кривий Ріг Миру 50", "м. Дніпро вул. Робоча 5".
    const ws = name.split(/\s+/);
    for (let n = Math.min(3, ws.length - 1); n > 0 && !town; n--) {
      const head = ws.slice(0, n).join(' ');
      const k = kindIn(head) ? '' : known(head, marked(head));
      if (k && words(ws.slice(n).join(' ')).length) { town = k; name = ws.slice(n).join(' '); }
    }
    return { name, town };
  }

  const FAR = 30 / 11; // tiles (about 11 km each) that still count as "around here"
  /** Streets that fit the words, best first. `cost` below 1 is a sure match, `local` is the wanted town. */
  function matchStreets(name, wanted, near) {
    const ws = words(name).map(query);
    if (!ws.length || ws.join('').length < 3 || !ws.some((w) => /\p{L}{2}/u.test(w))) return [];
    const type = kindIn(name);
    const centre = near || (wanted && townKeys.get(wanted) && townKeys.get(wanted).lon ? townKeys.get(wanted) : null);
    let tx = 0, ty = 0;
    if (centre) { const u = toUnits(centre.lon, centre.lat); tx = u.x / hIndex.tileSize; ty = u.y / hIndex.tileSize; }
    const away = (s) => (centre ? Math.min(...s.keys.map((k) => { const [x, y] = k.split('_').map(Number); return Math.hypot(x + 0.5 - tx, y + 0.5 - ty); })) : 0);
    const order = (a, b) => (b.local - a.local) || (b.around - a.around) || (a.cost + Math.min(a.d, 9) / 9 - b.cost - Math.min(b.d, 9) / 9) || b.s.keys.length - a.s.keys.length;
    let exact = [];
    for (const typos of [false, true]) {
      const out = [];
      for (const s of streetIndex) {
        const local = !!wanted && s.town === wanted;
        let cost = 0;
        for (const w of ws) {
          let c = Infinity;
          for (const x of s.sw) c = Math.min(c, wordCost(w, x, typos));
          cost += c;
          if (cost === Infinity) break;
        }
        if (cost === Infinity) continue;
        cost += Math.max(0, s.sw.length - ws.length) * 0.35 + (type && s.type && type !== s.type ? 0.6 : 0);
        const d = away(s);
        if (typos && !local && d > FAR) continue;
        out.push({ s, cost, local, d, around: local || (!!centre && d <= FAR) });
      }
      out.sort(order);
      // A typo in the courier's own town is likelier than the exact name in another one.
      if (out.length && (wanted ? out[0].local : out[0].around || !centre)) return out;
      if (!typos) exact = out;
      else return exact.length && (exact[0].around || !(out.length && out[0].around)) ? exact : out;
    }
    return [];
  }

  /**
   * The building with this number on this street. When the base does not have it: the place of the same
   * number with or without a letter, else of the nearest number, with `by` telling which building that is.
   */
  async function houseOn(street, number) {
    const loaded = await Promise.all(street.keys.map((k) => loadTile(k)));
    const want = compactNum(number), bare = (want.match(/^\d+/) || [''])[0], num = parseInt(bare, 10);
    let close = null, rank = 20;
    for (const t of loaded) {
      const si = t.streets.indexOf(street.street);
      if (si < 0) continue;
      for (let i = 0; i < t.xs.length; i++) {
        if (t.s[i] !== si || t.cities[t.c[i]] !== street.own) continue;
        const n = compactNum(t.n[i]);
        if (n === want) return houseAt(t, i);
        const v = parseInt(n, 10), same = v === num;
        const r = same ? (n === bare ? 0 : n.startsWith(want) ? 1 : 2) : (v - num) % 2 === 0 && Math.abs(v - num) <= 8 ? 2 + Math.abs(v - num) : 99;
        if (r < rank) { rank = r; close = { ...houseAt(t, i), number, by: t.n[i], approx: true }; }
      }
    }
    return close;
  }

  async function lookFor(line, city, near) {
    const p = parseLine(line);
    await loadStreets();
    const mine = townKey(city || '');
    const { name, town } = splitTown(p, mine);
    const wanted = town || mine;
    // The courier's own position matters only in the town the address is in.
    const list = matchStreets(name || (p.number ? '' : line), wanted, town && town !== mine ? null : near);
    return { p, wanted, list };
  }

  /** Address suggestions for the search field: streets, with the building when the number is typed. */
  async function search(text, city, near) {
    const { p, list } = await lookFor(text, city, near);
    const best = list.slice(0, p.number ? 8 : 12);
    const out = await Promise.all(best.map(async ({ s, local, around }) => ({
      street: s.street, city: s.city, region: s.region, number: p.number, extras: p.extras, local, around, ref: s,
      house: p.number ? await houseOn(s, p.number).catch(() => null) : null,
    })));
    if (!p.number) return out;
    const rank = (x) => (x.house ? (x.house.approx ? 1 : 0) : 2) + (x.around ? 0 : 3);
    const ranked = out.map((x, i) => [x, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([x]) => x);
    // Found around here: other towns only get in the way.
    return ranked.some((x) => x.around && x.house) ? ranked.filter((x) => x.around) : ranked;
  }

  /**
   * One typed, pasted or shared line to a building and its details. It is looked for in the town named
   * in the line, else in `city`, else around `near`. A building in another part of the country is never
   * taken for it: then `house` is null and `elsewhere` says where such an address exists.
   */
  async function geocode(line, city, near) {
    const { p, wanted, list } = await lookFor(line, city, near);
    if (p.point) {
      const [hs] = await housesNear(p.point.lon, p.point.lat, 80);
      if (hs) return { ...p, house: hs };
      return { ...p, house: { ...p.point, city: '', street: p.name || `${p.point.lat.toFixed(5)}, ${p.point.lon.toFixed(5)}`, number: p.number, region: null, groups: [], home: null } };
    }
    if (!p.number) return { ...p, house: null };
    const flatForm = p.number.match(/^(\d+)[-–](\d+)$/); // "50-45" is often building 50, flat 45
    const fits = list.filter((x) => (wanted || near ? x.around : true));
    // Streets much worse than the best one are other streets, even when the number exists there.
    const streets = fits.filter((x) => x.local === fits[0].local && x.cost <= fits[0].cost + 0.75).slice(0, 8);
    let close = null;
    for (const { s } of streets) {
      const house = await houseOn(s, p.number);
      if (house && !house.approx) return { ...p, house };
      if (flatForm) {
        const h2 = await houseOn(s, flatForm[1]);
        if (h2 && !h2.approx) return { ...p, number: flatForm[1], extras: { flat: flatForm[2], ...p.extras }, house: h2 };
      }
      close = close || house;
    }
    if (close) return { ...p, house: close };
    const other = list.find((x) => !x.around);
    return { ...p, house: null, elsewhere: other ? other.s.city : '', street: fits.length ? fits[0].s.street : '' };
  }

  // ---- the power at a building at a moment ----

  function groupsState(file, groups, now) {
    if (!file) return 'unknown';
    // Emergency outages replace the schedule: then nobody knows, and it is not "power on".
    if (file.emergency && file.emergency.active) return 'unknown';
    if (file.status === 'no_schedules') return 'on';
    const day = (file.days || []).find((d) => d.date === now.date);
    if (!day) return 'unknown';
    const known = groups.filter((g) => Array.isArray(day.groups[g])); // a renumbered group is not "power on" either
    if (!known.length) return 'unknown';
    let worst = 'on';
    for (const g of known) {
      const v = stateAt(day.groups[g], now.minute);
      if (v === 'off') return 'off';
      if (v === 'maybe') worst = 'maybe';
    }
    return worst;
  }
  /** The state every group of the region shares ("nobody is off now"), or 'unknown' when they differ. */
  function commonState(region, now) {
    const files = schedules.files, main = files[region];
    if (!main) return 'unknown';
    let all = null;
    for (const f of [main, ...schedules.index.regions.filter((e) => e.area === region).map((e) => files[e.id])]) {
      if (!f || f.status === 'stale') return 'unknown';
      const day = (f.days || []).find((d) => d.date === now.date);
      if (!day) return 'unknown';
      for (const g of Object.keys(day.groups)) {
        const v = groupsState(f, [g], now);
        if ((v !== 'on' && v !== 'off') || (all && v !== all)) return 'unknown';
        all = v;
      }
    }
    return all || 'unknown';
  }
  /** 'on' | 'off' | 'maybe' | 'unknown' at a building at a moment. */
  function houseState(hs, when) {
    if (!schedules) return 'unknown';
    const now = kyivNow(when);
    return hs.groups && hs.groups.length ? groupsState(schedules.files[hs.region], hs.groups, now) : hs.home ? commonState(hs.home, now) : 'unknown';
  }
  /** When the power at the building next changes after `from`, or null when that is not published. */
  function nextChange(hs, from) {
    const f = schedules && hs.groups && hs.groups.length && schedules.files[hs.region];
    const s0 = houseState(hs, from);
    if (!f || s0 === 'unknown') return null;
    const k = kyivNow(from);
    const midnight = from.getTime() - k.minute * 60000 - (from.getSeconds() * 1000 + from.getMilliseconds());
    const edges = new Set();
    for (const d of f.days || []) {
      const off = Math.round((Date.parse(d.date) - Date.parse(k.date)) / DAY_MS);
      if (off < 0 || off > 2) continue;
      edges.add(midnight + (off + 1) * DAY_MS);
      for (const g of hs.groups) for (const i of d.groups[g] || []) { edges.add(midnight + off * DAY_MS + toMin(i.from) * 60000); edges.add(midnight + off * DAY_MS + toMin(i.to) * 60000); }
    }
    for (const t of [...edges].filter((t) => t > from.getTime()).sort((a, b) => a - b)) {
      const s = houseState(hs, new Date(t + 1000));
      if (s !== s0) return s === 'unknown' ? null : new Date(t);
    }
    return null;
  }

  // ---- along the streets: a small router over the streets that come with the building tiles ----

  const M = 1357; // metres in a map unit, near enough everywhere in the country
  const lines = new Map(); // every street once, though it comes with each tile it crosses
  const roadTiles = new Set();
  let graph = null;
  function addRoads(t) {
    if (roadTiles.has(t.key) || !t.roads) return;
    roadTiles.add(t.key);
    const q = hIndex.qRoads || 256, ox = t.tile[0] * hIndex.tileSize * q, oy = t.tile[1] * hIndex.tileSize * q;
    for (const r of t.roads) {
      let x = ox + r[1], y = oy + r[2];
      const pts = [[x / q, y / q]];
      for (let i = 3; i + 1 < r.length; i += 2) { x += r[i]; y += r[i + 1]; pts.push([x / q, y / q]); }
      const key = pts[0] + ':' + pts[pts.length - 1] + ':' + pts.length;
      if (!lines.has(key)) { lines.set(key, { cls: r[0], pts }); graph = null; }
    }
  }
  /**
   * The published streets are simplified, so a crossing is rarely a shared point. Streets are cut where they
   * cross, and an end that stops at another street (within 10 m) is tied to the nearest point of it.
   */
  function buildGraph() {
    const nodes = [], byKey = new Map(), segs = [], uses = [];
    const node = (x, y, k) => {
      let n = k && byKey.get(k);
      if (!n) { n = { i: nodes.length, x, y, adj: [] }; nodes.push(n); uses.push(new Set()); if (k) byKey.set(k, n); }
      return n;
    };
    const ends = [];
    let li = 0;
    for (const { cls, pts } of lines.values()) {
      li++;
      let prev = null;
      pts.forEach(([x, y], i) => {
        const n = node(x, y, x + ',' + y);
        uses[n.i].add(li);
        if (i === 0 || i === pts.length - 1) ends.push([n, li]);
        if (prev && prev !== n) segs.push({ a: prev, b: n, li, cls, cuts: [] });
        prev = n;
      });
    }
    const CELL = 0.06;
    const cellsOf = (x0, y0, x1, y1, fn) => {
      for (let cx = Math.floor(Math.min(x0, x1) / CELL); cx <= Math.floor(Math.max(x0, x1) / CELL); cx++) {
        for (let cy = Math.floor(Math.min(y0, y1) / CELL); cy <= Math.floor(Math.max(y0, y1) / CELL); cy++) fn(cx * 100003 + cy, cx, cy);
      }
    };
    const grid = new Map();
    const put = (g, k, v) => { const l = g.get(k); if (l) l.push(v); else g.set(k, [v]); };
    for (const sg of segs) cellsOf(sg.a.x, sg.a.y, sg.b.x, sg.b.y, (k) => put(grid, k, sg));
    for (const [k, list] of grid) {
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const s1 = list[i], s2 = list[j];
        if (s1.li === s2.li || s1.a === s2.a || s1.a === s2.b || s1.b === s2.a || s1.b === s2.b) continue;
        const dx = s1.b.x - s1.a.x, dy = s1.b.y - s1.a.y, ex = s2.b.x - s2.a.x, ey = s2.b.y - s2.a.y, den = dx * ey - dy * ex;
        if (!den) continue;
        const t = ((s2.a.x - s1.a.x) * ey - (s2.a.y - s1.a.y) * ex) / den, u = ((s2.a.x - s1.a.x) * dy - (s2.a.y - s1.a.y) * dx) / den;
        if (t <= 0 || t >= 1 || u <= 0 || u >= 1) continue;
        const x = s1.a.x + t * dx, y = s1.a.y + t * dy;
        if (Math.floor(x / CELL) * 100003 + Math.floor(y / CELL) !== k) continue; // counted in the cell it lies in
        const n = node(x, y);
        s1.cuts.push([t, n]); s2.cuts.push([u, n]);
      }
    }
    const near = (g, x, y, r, skip) => {
      let best = null, bd = r;
      cellsOf(x - r, y - r, x + r, y + r, (k) => {
        for (const sg of g.get(k) || []) {
          if (skip && skip(sg)) continue;
          const dx = sg.b.x - sg.a.x, dy = sg.b.y - sg.a.y, l = dx * dx + dy * dy;
          const t = l ? Math.max(0, Math.min(1, ((x - sg.a.x) * dx + (y - sg.a.y) * dy) / l)) : 0;
          const px = sg.a.x + t * dx, py = sg.a.y + t * dy, d = Math.hypot(x - px, y - py);
          if (d < bd) { bd = d; best = { sg, t, x: px, y: py, d }; }
        }
      });
      return best;
    };
    const link = (a, b, cls) => {
      if (a === b || a.adj.some((e) => e.n === b)) return;
      const d = Math.hypot(a.x - b.x, a.y - b.y) * M;
      a.adj.push({ n: b, d, cls }); b.adj.push({ n: a, d, cls });
    };
    const ties = [];
    for (const [n, l] of ends) {
      if (uses[n.i].size > 1) continue; // already at a crossing
      const hit = near(grid, n.x, n.y, 10 / M, (sg) => sg.li === l);
      if (!hit) continue;
      const at = hit.t < 0.001 ? hit.sg.a : hit.t > 0.999 ? hit.sg.b : node(hit.x, hit.y);
      if (at !== hit.sg.a && at !== hit.sg.b) hit.sg.cuts.push([hit.t, at]);
      ties.push([n, at, hit.sg.cls]);
    }
    const pieces = [];
    for (const sg of segs) {
      let prev = sg.a;
      for (const [, n] of [...sg.cuts.sort((p, q) => p[0] - q[0]), [1, sg.b]]) { link(prev, n, sg.cls); if (prev !== n) pieces.push({ a: prev, b: n, cls: sg.cls }); prev = n; }
    }
    for (const [a, b, cls] of ties) link(a, b, cls);
    // Parts that are cut off from the rest (a yard, a street over the edge) are told apart.
    const sizes = [];
    for (const n of nodes) {
      if (n.part != null) continue;
      const id = sizes.length, stack = [n];
      let size = 0;
      n.part = id;
      while (stack.length) { const c = stack.pop(); size++; for (const e of c.adj) if (e.n.part == null) { e.n.part = id; stack.push(e.n); } }
      sizes.push(size);
    }
    const pg = new Map();
    for (const sg of pieces) cellsOf(sg.a.x, sg.a.y, sg.b.x, sg.b.y, (k) => put(pg, k, sg));
    return { nodes, sizes, near: (p, r, part) => near(pg, p.x, p.y, r, part == null ? null : (sg) => sg.a.part !== part) };
  }
  /** The place on the streets nearest to a point, in the main part of the network. */
  function snap(p) {
    const u = toUnits(p.lon, p.lat);
    const first = graph.near(u, 350 / M);
    if (!first) return null;
    const main = graph.sizes.indexOf(Math.max(...graph.sizes));
    return first.sg.a.part === main ? first : graph.near(u, Math.min(500 / M, first.d + 250 / M), main) || first;
  }
  // Drivers do better on the bigger streets.
  const WEIGHT = { car: [1, 0.75, 0.85, 1] };
  /** Shortest ways from one place on the streets to several: [{ m, path }] or null for each. */
  function ways(from, targets, by) {
    const w = WEIGHT[by] || [1, 1, 1, 1];
    const cost = new Float64Array(graph.nodes.length).fill(Infinity), metres = new Float64Array(graph.nodes.length), back = new Array(graph.nodes.length);
    const heap = [];
    const push = (c, n) => {
      heap.push([c, n]);
      for (let i = heap.length - 1; i > 0;) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
    };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        for (let i = 0; ;) {
          const l = 2 * i + 1, r = l + 1;
          let m = i;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === i) break;
          [heap[i], heap[m]] = [heap[m], heap[i]]; i = m;
        }
      }
      return top;
    };
    const toEnd = (s, n) => Math.hypot(s.x - n.x, s.y - n.y) * M;
    for (const n of [from.sg.a, from.sg.b]) { const d = toEnd(from, n), c = d * w[from.sg.cls]; if (c < cost[n.i]) { cost[n.i] = c; metres[n.i] = d; push(c, n); } }
    const need = new Set(targets.filter(Boolean).flatMap((t) => [t.sg.a.i, t.sg.b.i]));
    const done = new Uint8Array(graph.nodes.length);
    while (heap.length && need.size) {
      const [c, n] = pop();
      if (done[n.i]) continue;
      done[n.i] = 1; need.delete(n.i);
      for (const e of n.adj) {
        const nc = c + e.d * w[e.cls];
        if (nc < cost[e.n.i]) { cost[e.n.i] = nc; metres[e.n.i] = metres[n.i] + e.d; back[e.n.i] = n; push(nc, e.n); }
      }
    }
    return targets.map((t) => {
      if (!t) return null;
      if (t.sg === from.sg) return { m: toEnd(from, t), path: [] };
      const [ca, cb] = [t.sg.a, t.sg.b].map((n) => cost[n.i] + toEnd(t, n) * w[t.sg.cls]);
      const end = ca <= cb ? t.sg.a : t.sg.b;
      if (cost[end.i] === Infinity) return null;
      const path = [];
      for (let n = end; n; n = back[n.i]) path.push(n);
      return { m: metres[end.i] + toEnd(t, end), path: path.reverse() };
    });
  }
  /** Loads the streets around the points; false when they are too far apart or not known there. */
  async function prepare(points) {
    await loadIndex();
    const us = points.map((p) => toUnits(p.lon, p.lat)), size = hIndex.tileSize, mg = 0.8;
    const xs = us.map((u) => u.x), ys = us.map((u) => u.y), keys = [];
    for (let tx = Math.floor((Math.min(...xs) - mg) / size); tx <= Math.floor((Math.max(...xs) + mg) / size); tx++) {
      for (let ty = Math.floor((Math.min(...ys) - mg) / size); ty <= Math.floor((Math.max(...ys) + mg) / size); ty++) if (hIndex.tiles[tx + '_' + ty]) keys.push(tx + '_' + ty);
    }
    if (!keys.length || keys.length > 24) return false;
    for (const t of await Promise.all(keys.map((k) => loadTile(k).catch(() => null)))) if (t) addRoads(t);
    if (!lines.size) return false;
    if (!graph) graph = buildGraph();
    return true;
  }

  const legs = new Map();
  const legKey = (a, b, by) => `${by}:${a.lon.toFixed(5)},${a.lat.toFixed(5)}>${b.lon.toFixed(5)},${b.lat.toFixed(5)}`;
  const straight = (a, b) => ({ m: meters(a, b) * 1.3, coords: [[a.lon, a.lat], [b.lon, b.lat]], street: false });
  /**
   * The way from a to b along the streets: { m, coords, street: true }, where a point with a third
   * element is a crossing, or a straight line ({ street: false }) when the streets there are not known.
   */
  async function route(a, b, by = 'bike') {
    const k = legKey(a, b, by);
    const hit = legs.get(k);
    if (hit) return hit;
    const keep = (leg) => { legs.set(k, leg); if (legs.size > 200) legs.delete(legs.keys().next().value); return leg; };
    try { const own = await streets.route(a, b, by); if (own) return keep(own); } catch { /* the simpler streets below */ }
    try {
      if (!await prepare([a, b])) return straight(a, b);
      const sa = snap(a), sb = snap(b), r = sa && sb ? ways(sa, [sb], by)[0] : null;
      if (!r) return straight(a, b);
      const out = { m: r.m + (sa.d + sb.d) * M, street: true, coords: [
        [a.lon, a.lat], sa.d * M > 15 ? [...toLonLat(sa.x, sa.y), 1] : toLonLat(sa.x, sa.y), ...r.path.map((n) => (n.adj.length > 2 ? [...toLonLat(n.x, n.y), 1] : toLonLat(n.x, n.y))), toLonLat(sb.x, sb.y), [b.lon, b.lat]] };
      out.turns = turnsOf(out.coords, []);
      return keep(out);
    } catch {
      return straight(a, b); // no connection yet: not remembered, the next try may do better
    }
  }
  /** Metres between all the points along the streets (straight lines where nothing is known). */
  async function table(pts, by) {
    try { const own = await streets.table(pts, by); if (own) return own; } catch { /* the simpler streets */ }
    try {
      if (await prepare(pts)) {
        const sn = pts.map(snap);
        return pts.map((p, i) => {
          const row = sn[i] ? ways(sn[i], sn, by) : [];
          return pts.map((q, j) => (i === j ? 0 : row[j] ? row[j].m + (sn[i].d + sn[j].d) * M : meters(p, q) * 1.6));
        });
      }
    } catch { /* offline: straight lines */ }
    return pts.map((p) => pts.map((q) => (p === q ? 0 : meters(p, q) * 1.3)));
  }
  /**
   * The best order of the stops: the shortest way that also keeps the deadlines, takes a parcel before
   * giving it away and, when asked, comes before the power goes off.
   */
  async function order(stops, start, { by = 'bike', stopMin = 3, light = false, at = Date.now() } = {}) {
    const pts = start ? [start, ...stops] : stops, t = await table(pts, by), o = start ? 1 : 0;
    const D = stops.map((_, i) => stops.map((_, j) => t[i + o][j + o])), S = stops.map((_, i) => (start ? t[0][i + 1] : 0));
    if (light) try { await loadSchedules(); } catch { /* no schedule, no wish */ }
    return planOrder(stops, D, S, { fixedFirst: !start, mPerMin: SPEEDS[by] * 1000 / 60, stopMin, at, dark: light ? (s, when) => houseState(s, new Date(when)) === 'off' : null });
  }

  return { loadSchedules, loadIndex, loadStreets, search, geocode, housesNear, outline, building, refresh, houseState, nextChange, route, order,
    streets, setPaths: (list) => { streets.setOwn(list); legs.clear(); }, houseStateOf: (region, groups, home, when) => houseState({ region, groups, home }, when), loadTile, houseAt, load,
    get schedules() { return schedules; }, get houses() { return hIndex; } };
}

// ---- the order of the stops ----

/**
 * The shortest order to visit the stops from a start point (without one, from the first stop).
 * Up to 11 stops it is exact; more are improved from the nearest-first order by reversing and moving pieces.
 * Returns the indices of `stops` in visiting order.
 */
export function bestOrder(stops, start, dist = meters) {
  const n = stops.length;
  if (n < 2) return stops.map((_, i) => i);
  const D = stops.map((a) => stops.map((b) => (a === b ? 0 : dist(a, b))));
  const S = stops.map((b, i) => (start ? dist(start, b) : i ? Infinity : 0));
  if (n <= 11) {
    const full = 1 << n, best = Array.from({ length: full }, () => new Float64Array(n).fill(Infinity)), prev = Array.from({ length: full }, () => new Int8Array(n).fill(-1));
    for (let i = 0; i < n; i++) best[1 << i][i] = S[i];
    for (let set = 1; set < full; set++) for (let i = 0; i < n; i++) {
      const c = best[set][i];
      if (c === Infinity) continue;
      for (let j = 0; j < n; j++) if (!(set & (1 << j))) { const s2 = set | (1 << j), nc = c + D[i][j]; if (nc < best[s2][j]) { best[s2][j] = nc; prev[s2][j] = i; } }
    }
    let set = full - 1, at = best[set].indexOf(Math.min(...best[set]));
    const out = [];
    while (at >= 0) { out.push(at); const p = prev[set][at]; set ^= 1 << at; at = p; }
    return out.reverse();
  }
  const len = (o) => o.reduce((m, x, i) => m + (i ? D[o[i - 1]][x] : S[x]), 0);
  let order = [];
  const left = new Set(stops.keys());
  while (left.size) {
    const cur = order[order.length - 1];
    let bi = -1, bd = Infinity;
    for (const i of left) { const d = cur == null ? S[i] : D[cur][i]; if (bi < 0 || d < bd) { bd = d; bi = i; } }
    order.push(bi); left.delete(bi);
  }
  let cost = len(order);
  for (let improved = true, guard = 0; improved && guard < 60; guard++) {
    improved = false;
    const take = (o) => { const c = len(o); if (c + 1 < cost) { order = o; cost = c; improved = true; } };
    for (let i = 0; i < n - 1; i++) for (let j = i + 1; j < n; j++) take([...order.slice(0, i), ...order.slice(i, j + 1).reverse(), ...order.slice(j + 1)]);
    for (let size = 1; size <= 3; size++) for (let i = 0; i + size <= n; i++) for (let j = 0; j <= n - size; j++) {
      const rest = [...order.slice(0, i), ...order.slice(i + size)];
      if (j !== i) take([...rest.slice(0, j), ...order.slice(i, i + size), ...rest.slice(j)]);
    }
  }
  return order;
}

/** Minutes a wish is worth: how much longer a way may be to keep it. */
const LATE = 6, DARK = 12, URGENT = 1.5;
/**
 * The order with the least total of minutes on the way and of broken wishes. A stop may have `due` (time, ms),
 * `urgent`, `after` (the id of the stop where its parcel is taken). Starts from the shortest order and improves it.
 */
export function planOrder(stops, D, S, { fixedFirst = false, mPerMin = 200, stopMin = 3, at = 0, dark = null } = {}) {
  const n = stops.length, idx = new Map(stops.map((s, i) => [s, i]));
  const start = fixedFirst ? null : {};
  const base = bestOrder(stops, start, (a, b) => (a === start ? S[idx.get(b)] : D[idx.get(a)][idx.get(b)]));
  if (!dark && !stops.some((s) => s.due || s.urgent || s.after)) return base;
  const from = stops.map((s) => (s.after ? stops.findIndex((x) => x.id === s.after) : -1));
  const memo = new Map(), isDark = (i, min) => { const k = i * 100000 + Math.floor(min / 5); let v = memo.get(k); if (v == null) { v = dark(stops[i], at + min * 60000) ? 1 : 0; memo.set(k, v); } return v; };
  const cost = (o) => {
    let min = 0, extra = 0, prev = -1;
    const place = new Int16Array(n).fill(-1);
    for (let k = 0; k < n; k++) {
      const i = o[k], s = stops[i];
      min += (prev < 0 ? S[i] : D[prev][i]) / mPerMin;
      if (from[i] >= 0 && place[from[i]] < 0) extra += 10000;
      if (s.due) extra += Math.max(0, min - (s.due - at) / 60000) * LATE;
      if (s.urgent) extra += min * URGENT;
      if (dark && isDark(i, min)) extra += DARK;
      place[i] = k; prev = i; min += stopMin;
    }
    return min + extra;
  };
  let best = base, bc = cost(base);
  const improve = (o0) => {
    let o = o0, c = cost(o);
    for (let better = true, guard = 0; better && guard < 40; guard++) {
      better = false;
      const take = (p) => { const x = cost(p); if (x + 0.01 < c) { o = p; c = x; better = true; } };
      const lo = fixedFirst && !from.some((x) => x >= 0) ? 1 : 0;
      for (let i = lo; i < n - 1; i++) for (let j = i + 1; j < n; j++) take([...o.slice(0, i), ...o.slice(i, j + 1).reverse(), ...o.slice(j + 1)]);
      for (let i = lo; i < n; i++) for (let j = lo; j < n; j++) if (i !== j) { const p = [...o]; p.splice(j, 0, p.splice(i, 1)[0]); take(p); }
    }
    if (c < bc) { best = o; bc = c; }
  };
  improve(base);
  improve([...base].sort((a, b) => (stops[a].due || Infinity) - (stops[b].due || Infinity) || 0));
  improve([...base].sort((a, b) => (stops[b].urgent ? 1 : 0) - (stops[a].urgent ? 1 : 0)));
  return best;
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

const pt = (c) => ({ lon: c[0], lat: c[1] });
/** The point `m` metres along the way from index `i`, forwards (step 1) or backwards (step -1). */
function along(coords, i, step, m) {
  for (let left = m; ;) {
    const j = i + step;
    if (j < 0 || j >= coords.length) return coords[i];
    const d = meters(pt(coords[i]), pt(coords[j]));
    if (d >= left) { const t = left / d; return [coords[i][0] + (coords[j][0] - coords[i][0]) * t, coords[i][1] + (coords[j][1] - coords[i][1]) * t]; }
    left -= d; i = j;
  }
}
/**
 * The next turn on the way ahead: { turn: 'left'|'right'|'sharpLeft'|'sharpRight'|'arrive', m }.
 * Only crossings count when the way marks them: a street that just bends needs no instruction.
 */
export function nextTurn(coords) {
  const marked = coords.some((c) => c[2]);
  let m = 0;
  for (let i = 1; i < coords.length - 1; i++) {
    m += meters(pt(coords[i - 1]), pt(coords[i]));
    if ((marked && !coords[i][2]) || m < 3) continue;
    // Looked at from 18 m before to 18 m after, so a corner drawn with several points is one turn.
    const a = along(coords, i, -1, 18), c = along(coords, i, 1, 18), b = coords[i];
    if (meters(pt(b), pt(c)) < 5 || meters(pt(a), pt(b)) < 3) continue;
    let d = bearing(pt(b), pt(c)) - bearing(pt(a), pt(b));
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    if (Math.abs(d) >= 40) return { turn: d > 0 ? (d > 125 ? 'sharpRight' : 'right') : (d < -125 ? 'sharpLeft' : 'left'), m };
  }
  if (coords.length > 1) m += meters(pt(coords[coords.length - 2]), pt(coords[coords.length - 1]));
  return { turn: 'arrive', m };
}

/**
 * The turns of a whole way: [{ at: metres from its start, turn, name }]. `names[i]` is the street that leads to
 * point i. Two bends within a few steps (crossing a road, a kink in the pavement) count as one, or as none.
 */
export function turnsOf(coords, names) {
  const out = [], marked = coords.some((c) => c[2]);
  let m = 0;
  for (let i = 1; i < coords.length - 1; i++) {
    m += meters(pt(coords[i - 1]), pt(coords[i]));
    if (marked && !coords[i][2]) continue;
    const a = along(coords, i, -1, 14), c = along(coords, i, 1, 14), b = coords[i];
    if (meters(pt(b), pt(c)) < 4 || meters(pt(a), pt(b)) < 3) continue;
    let d = bearing(pt(b), pt(c)) - bearing(pt(a), pt(b));
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    if (Math.abs(d) < 38) continue;
    // The name of the street some way after the corner: the first metres are often a nameless crossing.
    let name = '';
    for (let j = i + 1, l = 0; j < coords.length && l < 45 && !name; j++) { l += meters(pt(coords[j - 1]), pt(coords[j])); name = (names && names[j]) || ''; }
    const last = out[out.length - 1];
    if (last && m - last.end < 16) { last.d += d; last.end = m; last.name = name; } else out.push({ at: m, end: m, d, name });
  }
  return out.map((t) => { let d = t.d; if (d > 180) d -= 360; if (d < -180) d += 360; return { ...t, d }; }).filter((t) => Math.abs(t.d) >= 38)
    .map(({ at, d, name }) => ({ at, name, turn: d > 0 ? (d > 125 ? 'sharpRight' : 'right') : (d < -125 ? 'sharpLeft' : 'left') }));
}

/**
 * What is left of the way: { ahead: from the nearest point of the way on, coords: the same from the courier's
 * own position, off: metres from the way }.
 */
export function remaining(coords, pos) {
  if (coords.length < 2) return { coords: [[pos.lon, pos.lat], ...coords], ahead: coords, off: coords.length ? meters(pos, pt(coords[0])) : 0, done: 0 };
  const kx = Math.cos(pos.lat * Math.PI / 180); // degrees of longitude are shorter than degrees of latitude
  let bi = 0, bd = Infinity, bp = null;
  for (let i = 0; i < coords.length - 1; i++) {
    const a = coords[i], b = coords[i + 1];
    const dx = (b[0] - a[0]) * kx, dy = b[1] - a[1], l = dx * dx + dy * dy;
    const u = l ? Math.max(0, Math.min(1, ((pos.lon - a[0]) * kx * dx + (pos.lat - a[1]) * dy) / l)) : 0;
    const p = [a[0] + u * (b[0] - a[0]), a[1] + u * dy];
    const d = meters(pos, pt(p));
    if (d < bd - 0.5) { bd = d; bi = i; bp = p; }
  }
  const ahead = [bp, ...coords.slice(bi + 1)];
  return { coords: [[pos.lon, pos.lat], ...ahead], ahead, off: bd, done: lengthM([...coords.slice(0, bi + 1), bp]) };
}

export function lengthM(coords) {
  let m = 0;
  for (let i = 1; i < coords.length; i++) m += meters({ lon: coords[i - 1][0], lat: coords[i - 1][1] }, { lon: coords[i][0], lat: coords[i][1] });
  return m;
}
