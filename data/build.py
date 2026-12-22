"""Street data of Поріг, from OpenStreetMap: what the building base of «Коли Є» does not have.

    python data/build.py ukraine-latest.osm.pbf houses-index.json out/

Writes one file per tile (4 map units, about 5.5 km) for the towns in the building base:

    roads      [class, flags, name, x, y, dx, dy, ...]; streets that meet share a point exactly;
               class 9 joins the loose end of a path to the way a few steps ahead
    entrances  [x, y, facing, kind, ref, flats, n]   n: the number worked out for a door without one (doors.py)
    guesses    [x, y, facing, n, flats]       doors nobody has mapped, worked out from the shape of the block
    blocks     [x, y, levels, flats, doors, per]          the height, the flats; entrances and flats in one, worked out
    barriers   [x, y, kind]                   1 gate, 2 lift gate, 3 bollard, 4 locked for good
    places     [x, y, kind, name]             landmarks and shelters

Map data (c) OpenStreetMap contributors, ODbL; the files are a derived database under the same licence.
"""
from __future__ import annotations

import json
import math
import sys
import time
from array import array
from collections import defaultdict
from pathlib import Path

import numpy as np
import osmium

import doors as entrances

# The projection of the building tiles.
LON0, LAT0, K = 22.0, 52.5, 82.0
COS = math.cos(math.radians(48.4))
TILE, Q = 4, 2048  # map units per tile, steps per unit (0.7 m)
MIN_HOUSES = 400  # addressed buildings in the 11 km tile

ROADS = {
    "motorway": 1, "trunk": 1, "primary": 1, "motorway_link": 1, "trunk_link": 1, "primary_link": 1,
    "secondary": 2, "tertiary": 2, "secondary_link": 2, "tertiary_link": 2,
    "residential": 3, "unclassified": 3, "living_street": 3, "road": 3, "busway": 3,
    "service": 4, "footway": 5, "pedestrian": 5, "path": 5, "cycleway": 6, "steps": 7, "track": 8, "platform": 5, "bridleway": 5,
}
ONEWAY, NO_CAR, NO_FOOT, NO_BIKE, BIKE_BACK, PRIVATE, ROUGH = 1, 2, 4, 8, 16, 32, 64
NO = {"no", "private"}
BARRIERS = {"gate": 1, "lift_gate": 2, "swing_gate": 2, "sliding_gate": 1, "bollard": 3, "block": 3, "entrance": 0}
SHOPS = {
    "supermarket": "shop", "convenience": "shop", "mall": "mall", "department_store": "mall", "bakery": "shop", "kiosk": "shop",
    "bicycle": "bike", "chemist": "pharmacy", "alcohol": "shop", "greengrocer": "shop", "butcher": "shop",
}
AMENITY = {
    "pharmacy": "pharmacy", "cafe": "cafe", "fast_food": "cafe", "restaurant": "cafe", "fuel": "fuel", "bank": "bank", "atm": "bank",
    "post_office": "post", "parcel_locker": "post", "toilets": "wc", "bicycle_repair_station": "bike", "drinking_water": "water",
    "hospital": "hospital", "clinic": "hospital", "school": "school", "kindergarten": "school", "charging_station": "charge",
    "marketplace": "mall", "police": "police",
}


def project(lon: float, lat: float) -> tuple[float, float]:
    return (lon - LON0) * COS * K, (LAT0 - lat) * K


def clean(v: str | None, n: int = 60) -> str:
    return " ".join((v or "").split())[:n]


def road_flags(t) -> int:
    hw, f = t.get("highway"), 0
    access, foot, bike, car = t.get("access"), t.get("foot"), t.get("bicycle"), t.get("motor_vehicle") or t.get("vehicle")
    ow = t.get("oneway") or ("yes" if t.get("junction") in ("roundabout", "circular") or hw == "motorway" else "")
    if ow in ("yes", "1", "true", "-1"):
        f |= ONEWAY
        if t.get("oneway:bicycle") == "no" or (t.get("cycleway") or "").startswith("opposite"):
            f |= BIKE_BACK
    cls = ROADS[hw]
    if cls in (5, 6, 7) or car in NO:
        f |= NO_CAR
    if access in NO:
        f |= PRIVATE
    if foot in NO or (hw in ("motorway", "motorway_link", "trunk") and foot != "yes"):
        f |= NO_FOOT
    if bike in NO or bike == "dismount" or cls == 7 or hw in ("motorway", "motorway_link"):
        f |= NO_BIKE
    if t.get("surface") in ("ground", "dirt", "sand", "grass", "mud", "earth", "gravel", "unpaved") or t.get("smoothness") in ("very_bad", "horrible", "impassable"):
        f |= ROUGH
    return f


def is_road(t) -> bool:
    hw = t.get("highway")
    if hw not in ROADS or t.get("service") == "drive-through":
        return False
    return t.get("area") != "yes" or hw in ("pedestrian", "footway")  # one can walk along the edge of a square


def place_kind(t) -> str | None:
    if t.get("bomb_shelter") == "yes" or t.get("shelter_type") in ("bomb_shelter", "bomb", "air_raid") or t.get("building") == "bunker" \
            or t.get("amenity") == "bomb_shelter" or t.get("emergency") in ("bomb_shelter", "air_raid_shelter"):
        return "shelter"
    if t.get("railway") == "station" and (t.get("station") == "subway" or t.get("subway") == "yes"):
        return "shelter"
    if t.get("railway") == "subway_entrance":
        return "shelter"
    if t.get("highway") == "traffic_signals":
        return "signals"
    return AMENITY.get(t.get("amenity") or "") or SHOPS.get(t.get("shop") or "")


class First(osmium.SimpleHandler):
    """Which points streets share, which are doors, and which building each door is on."""

    def __init__(self) -> None:
        super().__init__()
        self.refs = array("q")
        self.doors: set[int] = set()

    def node(self, n) -> None:
        e = n.tags.get("entrance")
        if e and e not in ("no", "service", "emergency", "garage", "exit"):
            self.doors.add(n.id)
        if BARRIERS.get(n.tags.get("barrier") or ""):
            self.refs.extend((n.id, n.id))  # a gate stays a point of its street

    def way(self, w) -> None:
        if is_road(w.tags):
            ids = [n.ref for n in w.nodes]
            self.refs.extend(ids)
            self.refs.extend((ids[0], ids[-1]))  # ends always stay


class Second(osmium.SimpleHandler):
    def __init__(self, shared, doors, wanted, lonely) -> None:
        super().__init__()
        self.shared, self.doors, self.wanted = shared, doors, wanted
        self.t = defaultdict(lambda: {"roads": [], "entrances": [], "blocks": [], "barriers": [], "places": [], "guesses": []})
        self.facing: dict[int, int] = {}
        self.lonely = lonely
        self.homes: list = []
        self.lines: list = []
        self.ends: list = []  # (line, 0 or -1): nothing else starts here
        self.door_nodes: dict[int, tuple] = {}

    def tile(self, x, y):
        key = (int(x // TILE), int(y // TILE))
        return key if (key[0] // 2, key[1] // 2) in self.wanted else None

    def node(self, n) -> None:
        if not n.tags or not n.location.valid():
            return
        t = n.tags
        x, y = project(n.location.lon, n.location.lat)
        key = self.tile(x, y)
        if not key:
            return
        if n.id in self.doors:
            kind = {"main": 1, "staircase": 1, "home": 2, "shop": 3}.get(t.get("entrance"), 0)
            self.door_nodes[n.id] = (key, x, y, kind, clean(t.get("ref") or t.get("addr:entrance") or t.get("addr:unit"), 8), clean(t.get("addr:flats"), 40))
        b = BARRIERS.get(t.get("barrier") or "")
        if b:
            locked = t.get("access") in NO or t.get("locked") == "yes"
            self.t[key]["barriers"].append((x, y, 4 if locked and b != 3 else b if t.get("access") not in ("yes", "permissive") else 0))
        k = place_kind(t)
        if k:
            self.t[key]["places"].append((x, y, k, "" if k == "signals" else clean(t.get("name:uk") or t.get("name") or t.get("brand"), 40)))

    def way(self, w) -> None:
        t = w.tags
        cls = ROADS.get(t.get("highway") or "")
        pts = None
        if cls and is_road(t):
            pts = [(project(n.lon, n.lat), n.ref) for n in w.nodes if n.location.valid()]
            if len(pts) > 1:
                self.road(cls, t, pts)
            return
        if "building" in t:
            pts = [(project(n.lon, n.lat), n.ref) for n in w.nodes if n.location.valid()]
            if len(pts) < 4:
                return
            self.building(t, pts)
        k = place_kind(t)
        if k and k != "signals":
            pts = pts or [(project(n.lon, n.lat), n.ref) for n in w.nodes if n.location.valid()]
            if pts:
                x, y = sum(p[0][0] for p in pts) / len(pts), sum(p[0][1] for p in pts) / len(pts)
                key = self.tile(x, y)
                if key:
                    self.t[key]["places"].append((x, y, k, clean(t.get("name:uk") or t.get("name") or t.get("brand"), 40)))

    def road(self, cls, t, pts) -> None:
        ids = np.fromiter((p[1] for p in pts), np.int64, len(pts))
        at = np.searchsorted(self.shared, ids)
        at[at == len(self.shared)] = 0
        keep = self.shared[at] == ids
        if t.get("oneway") == "-1":
            pts, keep = pts[::-1], keep[::-1]
        # Points between crossings go when the line without them stays within a metre.
        out, i = [0], 0
        for j in range(1, len(pts)):
            if keep[j] or j == len(pts) - 1:
                out += simplify([p[0] for p in pts], i, j, 0.8 / 1357) + [j]
                i = j
        line = [pts[k][0] for k in out]
        keys = {self.tile(*p) for p in line} - {None}
        f, name = road_flags(t), clean(t.get("name:uk") or t.get("name"))
        for key in keys:
            self.t[key]["roads"].append((cls, f, name, line))
        if keys and not f & PRIVATE:
            self.lines.append((cls, line))
            if cls >= 3 and pts[0][1] != pts[-1][1]:
                for end, ref in ((0, ids[0]), (-1, ids[-1])) if t.get("oneway") != "-1" else ((0, ids[-1]), (-1, ids[0])):
                    k = np.searchsorted(self.lonely, ref)
                    if k < len(self.lonely) and self.lonely[k] == ref:
                        self.ends.append((len(self.lines) - 1, end))

    def building(self, t, pts) -> None:
        xs, ys = [p[0][0] for p in pts], [p[0][1] for p in pts]
        cx, cy = sum(xs[:-1]) / (len(xs) - 1), sum(ys[:-1]) / (len(ys) - 1)
        area = sum(a[0][0] * b[0][1] - b[0][0] * a[0][1] for a, b in zip(pts, pts[1:]))
        for i, (p, ref) in enumerate(pts[:-1]):
            if ref in self.doors:
                a, b = pts[i - 1 if i else -2][0], pts[i + 1][0]
                nx, ny = b[1] - a[1], -(b[0] - a[0])  # away from the building, by the way its outline turns
                if area < 0:
                    nx, ny = -nx, -ny
                self.facing[ref] = round(math.degrees(math.atan2(nx, -ny))) % 360
        high = t.get("building:levels") or ""
        if high.isdigit() and 4 <= int(high) <= 30 and t.get("building") in entrances.HOMES and (t.get("building") != "yes" or t.get("addr:housenumber")) \
                and not (t.get("amenity") or t.get("office") or t.get("shop") or t.get("healthcare") or t.get("tourism")):
            on = [(ref, p[0], p[1]) for p, ref in pts[:-1] if ref in self.doors]
            self.homes.append(entrances.Block([p[0] for p in pts], int(high), on, self.tile(cx, cy)))
        levels, flats = clean(t.get("building:levels"), 4), clean(t.get("addr:flats") or t.get("building:flats"), 24)
        if (levels.isdigit() and int(levels) > 2) or flats:
            key = self.tile(cx, cy)
            if key:
                self.t[key]["blocks"].append((cx, cy, int(levels) if levels.isdigit() else 0, flats))


CELL = 0.02  # 27 m
GAP = 18 / 1357


def cells(a, b):
    """The grid cells along a piece of line."""
    n = max(1, int(max(abs(a[0] - b[0]), abs(a[1] - b[1])) / CELL * 2))
    return {(int((a[0] + (b[0] - a[0]) * i / n) // CELL), int((a[1] + (b[1] - a[1]) * i / n) // CELL)) for i in range(n + 1)}


def crosses(a, b, c, d) -> bool:
    side = lambda p, q, r: (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
    return side(a, b, c) * side(a, b, d) < 0 and side(c, d, a) * side(c, d, b) < 0


class Walls(osmium.SimpleHandler):
    """What one cannot walk through, near the loose ends."""

    def __init__(self, near) -> None:
        super().__init__()
        self.near, self.at = near, defaultdict(list)

    def way(self, w) -> None:
        t = w.tags
        if not ("building" in t or t.get("barrier") in ("fence", "wall", "hedge", "retaining_wall", "city_wall", "guard_rail", "ditch")
                or t.get("railway") in ("rail", "light_rail") or t.get("natural") in ("water", "cliff") or t.get("waterway") in ("river", "canal", "stream")):
            return
        p = [project(n.lon, n.lat) for n in w.nodes if n.location.valid()]
        for a, b in zip(p, p[1:]):
            for c in cells(a, b):
                if c in self.near:
                    self.at[c].append((a, b))


def join_gaps(second, pbf) -> int:
    """Paths are often drawn a few steps short of the street they lead to: joins them when nothing is between."""
    near = set()
    for i, end in second.ends:
        x, y = second.lines[i][1][end]
        cx, cy = int(x // CELL), int(y // CELL)
        near.update((cx + a, cy + b) for a in (-1, 0, 1) for b in (-1, 0, 1))
    pieces = defaultdict(list)
    for i, (cls, line) in enumerate(second.lines):
        for k in range(len(line) - 1):
            for c in cells(line[k], line[k + 1]):
                if c in near:
                    pieces[c].append((i, k))
    walls = Walls(near)
    walls.apply_file(pbf, locations=True, idx="flex_mem")
    insert, n = defaultdict(list), 0
    for i, end in second.ends:
        cls, line = second.lines[i]
        p, q = line[end], line[1 if end == 0 else -2]
        cx, cy, best, found = int(p[0] // CELL), int(p[1] // CELL), GAP, None
        around = [(cx + a, cy + b) for a in (-1, 0, 1) for b in (-1, 0, 1)]
        for c in around:
            for j, k in pieces.get(c, ()):
                if j == i or second.lines[j][0] == 1:
                    continue
                a, b = second.lines[j][1][k:k + 2]
                dx, dy = b[0] - a[0], b[1] - a[1]
                l = dx * dx + dy * dy
                u = max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) if l else 0.0
                z = (a[0] + u * dx, a[1] + u * dy)
                d = math.hypot(z[0] - p[0], z[1] - p[1])
                # Not back along itself: the path goes on more or less ahead or to the side.
                if d < best and (z[0] - p[0]) * (p[0] - q[0]) + (z[1] - p[1]) * (p[1] - q[1]) >= -0.3 * d * math.hypot(p[0] - q[0], p[1] - q[1]):
                    best, found = d, (j, k, u, z)
        if not found or best < 0.5 / 1357:
            continue
        j, k, u, z = found
        if any(crosses(p, z, a, b) for c in around for a, b in walls.at.get(c, ())):
            continue
        insert[j].append((k, u, z))
        key = second.tile(*p)
        if key:
            second.t[key]["roads"].append((9, NO_CAR, "", [p, z]))
            n += 1
    for j, points in insert.items():
        line = second.lines[j][1]
        for k, u, z in sorted(points, reverse=True):
            if z != line[k] and z != line[k + 1]:
                line.insert(k + 1, z)
    return n


def simplify(p, i, j, tol):
    if j - i < 2:
        return []
    (ax, ay), (bx, by) = p[i], p[j]
    dx, dy = bx - ax, by - ay
    l = dx * dx + dy * dy
    best, at = tol, None
    for k in range(i + 1, j):
        u = max(0, min(1, ((p[k][0] - ax) * dx + (p[k][1] - ay) * dy) / l)) if l else 0
        d = math.hypot(p[k][0] - ax - u * dx, p[k][1] - ay - u * dy)
        if d > best:
            best, at = d, k
    return [] if at is None else simplify(p, i, at, tol) + [at] + simplify(p, at, j, tol)


def write(second: Second, out: Path) -> dict:
    index = {}
    bare = ("", "")
    refs = defaultdict(lambda: bare, {i: (d[4], d[5]) for i, d in second.door_nodes.items() if d[3] < 3})
    for b in second.homes:
        b.doors = [d for d in b.doors if d[0] in refs]
    named, placed, sections, examples = entrances.guess(second.homes, refs, second.lines)
    print("blocks of flats", len(second.homes), "examples", examples, "numbers worked out", len(named), "doors worked out", len(placed), "in blocks", len(sections), flush=True)
    est = {(round(x, 5), round(y, 5)): (n, per) for _, x, y, n, per in sections}
    for t in second.t.values():
        t["blocks"] = [(*b, *est.get((round(b[0], 5), round(b[1], 5)), ())) for b in t["blocks"]]
    for ref, (key, x, y, kind, num, flats) in second.door_nodes.items():
        extra = (named[ref],) if ref in named and not num else ()
        second.t[key]["entrances"].append((x, y, second.facing.get(ref, -1), kind, num, flats, *extra))
    for key, x, y, facing, num, a, b in placed:
        second.t[key]["guesses"].append((x, y, facing, num, f"{a}-{b}"))
    total = defaultdict(int)
    (out / "t").mkdir(parents=True, exist_ok=True)
    for (tx, ty), t in sorted(second.t.items()):
        if len(t["roads"]) < 5:
            continue
        q = lambda x, y: (round((x - tx * TILE) * Q), round((y - ty * TILE) * Q))
        names, roads = {"": 0}, []
        for cls, f, name, line in t["roads"]:
            row, last = [cls, f, names.setdefault(name, len(names))], None
            for p in line:
                c = q(*p)
                if last is None:
                    row += c
                elif c != last:
                    row += (c[0] - last[0], c[1] - last[1])
                last = c
            if len(row) > 5:
                roads.append(row)
        pt = lambda rows: [[*q(r[0], r[1]), *r[2:]] for r in rows]
        data = {"v": 1, "tile": [tx, ty], "names": list(names), "roads": roads, "entrances": pt(t["entrances"]),
                "blocks": pt(t["blocks"]), "barriers": pt([b for b in t["barriers"] if b[2]]), "places": pt(t["places"]), "guesses": pt(t["guesses"])}
        raw = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
        (out / "t" / f"{tx}_{ty}.json").write_text(raw, "utf-8")
        index[f"{tx}_{ty}"] = [len(raw) // 1024 + 1, len(t["entrances"])]
        for k in ("roads", "guesses", "entrances", "blocks", "barriers", "places"):
            total[k] += len(data[k])
        total["shelters"] += sum(p[2] == "shelter" for p in t["places"])
        total["withFlats"] += sum(bool(e[5]) for e in t["entrances"])
        total["withRef"] += sum(bool(e[4]) for e in t["entrances"])
    meta = {"v": 1, "tileSize": TILE, "q": Q, "attribution": "© OpenStreetMap contributors (ODbL)",
            "generatedAt": time.strftime("%Y-%m-%d"), "total": dict(total), "tiles": index}
    (out / "index.json").write_text(json.dumps(meta, ensure_ascii=False, separators=(",", ":")), "utf-8")
    return meta


def main(pbf: str, houses: str, out: str) -> None:
    wanted = {tuple(map(int, k.split("_"))) for k, n in json.loads(Path(houses).read_text("utf-8"))["tiles"].items() if n >= MIN_HOUSES}
    first = First()
    first.apply_file(pbf)
    ids, n = np.unique(np.frombuffer(first.refs, np.int64), return_counts=True)
    shared = ids[n > 1]
    print("street points", len(ids), "shared", len(shared), "doors", len(first.doors), flush=True)
    second = Second(shared, first.doors, wanted, ids[n == 2])  # an end counts twice: two means nobody else
    second.apply_file(pbf, locations=True, idx="flex_mem")
    print("loose ends", len(second.ends), "joined", join_gaps(second, pbf), flush=True)
    meta = write(second, Path(out))
    print(json.dumps(meta["total"]), "tiles", len(meta["tiles"]), "MB", sum(v[0] for v in meta["tiles"].values()) // 1024)
    # The towns to test in, tile by tile.
    for name, lon, lat in (("Кривий Ріг", 33.39, 47.91), ("Дніпро", 35.04, 48.46), ("Київ", 30.52, 50.45)):
        x, y = project(lon, lat)
        near = [v for k, v in meta["tiles"].items() if abs(int(k.split("_")[0]) - x // TILE) <= 2 and abs(int(k.split("_")[1]) - y // TILE) <= 2]
        print(name, "tiles", len(near), "KB", sum(v[0] for v in near), "entrances", sum(v[1] for v in near))


if __name__ == "__main__":
    main(*sys.argv[1:4])
