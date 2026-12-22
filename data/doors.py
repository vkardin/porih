"""Where the entrances of a block of flats are when nobody has mapped them.

Blocks were built from the same few sections, so the length of a block and its height tell how many entrances it has,
and those on the map show how. Checked with every town in turn left out of the examples: the number is right for
82% of the blocks that pass the filter below, within one for 96%; doors stand evenly (1.3 m off in the middle case),
on one side, the yard's (about 9 of 10), and count from left to right for one who faces them (94%).

Results are marked as guesses in the data and in the app.
"""
from __future__ import annotations

import math
import re
from collections import Counter, defaultdict

import numpy as np

M = 1357  # metres in a map unit
CELL = 0.05
SURE = 0.6
HOMES = {"apartments", "residential", "dormitory", "yes"}


class Block:
    """A long building as its own axes: u along, v across; metres from the middle of the first end."""

    def __init__(self, ring, levels, doors, key):
        self.levels, self.doors, self.key = levels, doors, key  # doors: [node id, x, y]
        best = None
        for (ax, ay), (bx, by) in zip(ring, ring[1:]):
            n = math.hypot(bx - ax, by - ay)
            if n * M < 2:
                continue
            c, s = (bx - ax) / n, (by - ay) / n
            u, v = [x * c + y * s for x, y in ring], [y * c - x * s for x, y in ring]
            a = (max(u) - min(u)) * (max(v) - min(v))
            if best is None or a < best[0]:
                best = (a, c, s, min(u), max(u), min(v), max(v))
        self.ok = best is not None
        if not self.ok:
            return
        _, c, s, u0, u1, v0, v1 = best
        if v1 - v0 > u1 - u0:
            c, s, u0, u1, v0, v1 = -s, c, v0, v1, -u1, -u0
        self.c, self.s, self.u0, self.v0, self.vm, self.half = c, s, u0, v0, (v0 + v1) / 2, (v1 - v0) / 2
        self.length, self.width = (u1 - u0) * M, (v1 - v0) * M
        self.area = abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:]))) / 2 * M * M
        self.x, self.y = sum(p[0] for p in ring[:-1]) / (len(ring) - 1), sum(p[1] for p in ring[:-1]) / (len(ring) - 1)

    def plain(self) -> bool:
        return self.ok and self.length > 13 and 8 < self.width < 18 and self.area > 0.8 * self.length * self.width

    def uv(self, x, y):
        return (x * self.c + y * self.s - self.u0) * M, (y * self.c - x * self.s - self.vm) * M

    def xy(self, u, v):
        a, b = u / M + self.u0, v / M + self.vm
        return a * self.c - b * self.s, a * self.s + b * self.c

    def feature(self):
        return math.log(self.length), self.width, self.area / self.length


def number(ref: str) -> int:
    return int(ref) if ref.isdigit() and 0 < int(ref) < 40 else 0


class Sections:
    """The blocks whose entrances are all numbered on the map."""

    def __init__(self, blocks, refs):
        by = defaultdict(list)
        for b in blocks:
            n = sorted(filter(None, (number(refs[d[0]][0]) for d in b.doors)))
            if b.ok and len(n) > 1 and n == list(range(1, len(n) + 1)):
                by[b.levels].append((*b.feature(), len(n)))
        self.by = {k: np.array(v) for k, v in by.items()}
        self.size = sum(map(len, by.values()))

    def count(self, b):
        """(entrances, how much the most alike blocks agree) or None."""
        f, parts = b.feature(), []
        for off in (0, 1, -1):
            a = self.by.get(b.levels + off)
            if a is None or (off and b.levels <= 5):
                continue
            parts.append(np.column_stack((abs(a[:, 0] - f[0]) * 30 + abs(a[:, 1] - f[1]) * 0.25 + abs(a[:, 2] - f[2]) * 0.5 + abs(off) * 0.7, a[:, 3])))
            if not off and len(a) > 50:
                break
        if not parts:
            return None
        z = np.concatenate(parts)
        if len(z) < 9:
            return None
        z, w = z[np.argsort(z[:, 0])[:9]], Counter()
        if z[0, 0] > 3:  # nothing alike
            return None
        for d, n in z:
            w[int(n)] += 1 / (d + 0.3)
        n, c = w.most_common(1)[0]
        return n, c / sum(w.values())


def per_floor(levels: int, section: float) -> int:
    if levels <= 5:
        return 4 if section >= 18.5 else 3 if section >= 13.5 else 2
    if levels < 8:
        return 4 if section >= 18 else 3
    return 8 if section >= 36 else 6 if section >= 30.5 else 4


def yard_side(b, points) -> float:
    """Above zero when the entrances are on the side of positive v."""
    near = {}
    cx, cy = int(b.x / CELL), int(b.y / CELL)
    for i in range(-2, 3):
        for j in range(-2, 3):
            for x, y, kind in points.get((cx + i, cy + j), ()):
                u, v = b.uv(x, y)
                if -5 < u < b.length + 5 and abs(v) > b.width * 0.4:
                    k = (kind, v > 0)
                    near[k] = min(near.get(k, 999), abs(v) - b.width / 2)

    def score(side):
        yard, street, path = (near.get((k, side), 999) for k in "YSP")
        return (3 if yard < 14 else 2 if yard < 25 else 1 if yard < 45 else 0) - (1.5 if street < 25 else 1 if street < 50 else 0) + (0.6 if path < 8 else 0)
    return score(True) - score(False)


def road_points(lines, blocks):
    want = {(int(b.x / CELL) + i, int(b.y / CELL) + j) for b in blocks for i in range(-2, 3) for j in range(-2, 3)}
    points = defaultdict(list)
    for cls, line in lines:
        kind = "Y" if cls == 4 else "P" if cls in (5, 6, 8) else "S" if cls < 4 else ""
        if not kind:
            continue
        for (ax, ay), (bx, by) in zip(line, line[1:]):
            n = max(1, int(math.hypot(bx - ax, by - ay) / 0.004))
            for i in range(n + 1):
                x, y = ax + (bx - ax) * i / n, ay + (by - ay) * i / n
                c = (int(x / CELL), int(y / CELL))
                if c in want:
                    points[c].append((x, y, kind))
    return points


def guess(blocks, refs, lines):
    """refs: {door: (number, flats)}. Returns numbers for bare doors {door: n} and doors nobody mapped,
    [(tile, x, y, facing, number, first flat, last flat)], and flats per entrance for blocks [(tile, x, y, doors, per)]."""
    known = Sections(blocks, refs)
    todo = [b for b in blocks if b.plain() and b.key and not any(number(refs[d[0]][0]) for d in b.doors)]
    points = road_points(lines, todo)
    named, placed, sections = {}, [], []
    for b in todo:
        got = known.count(b)
        if not got or got[1] < SURE:
            continue
        n, _ = got
        per = per_floor(b.levels, b.length / n) * b.levels
        at = sorted((b.uv(x, y), i) for i, x, y in b.doors)
        if at:
            sides = {v > 0 for (_, v), _ in at}
            if len(at) != n or len(sides) > 1:
                continue  # shops, or doors through the building: better nothing than wrong numbers
            side = sides.pop()
            order = at if side else at[::-1]
            for k, (_, i) in enumerate(order):
                named[i] = k + 1
        else:
            s = yard_side(b, points)
            if abs(s) < 0.5:  # both sides alike: the number for a flat is still known, the doors are not
                sections.append((b.key, b.x, b.y, n, per))
                continue
            side = s > 0
            v = b.width / 2 if side else -b.width / 2
            nx, ny = (-b.s, b.c) if side else (b.s, -b.c)
            facing = round(math.degrees(math.atan2(nx, -ny))) % 360
            for k in range(n):
                u = (k + 0.5) * b.length / n
                # From the left for one who faces the wall: along u on the positive side, against it on the other.
                num = k + 1 if side else n - k
                placed.append((b.key, *b.xy(u, v), facing, num, (num - 1) * per + 1, num * per))
        sections.append((b.key, b.x, b.y, n, per))
    return named, placed, sections, known.size
