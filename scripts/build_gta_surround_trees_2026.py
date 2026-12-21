#!/usr/bin/env python3
"""
Generates public/models/gta-surround-trees-2026.json: ~8,500 GPU-instanced urban
street, park, boulevard, and hillside trees across the surrounding Monterrey &
Santa Catarina districts OUTSIDE Caty's 15 San Pedro zones.

Strictly avoids:
  - All 15 San Pedro zones (gta-trees-2026.json already covers San Pedro)
  - All surrounding building footprints & existing San Pedro landmarks
  - All roads and waterways from roads_and_landscape_sp.json
  - Existing trees from gta-trees-2026.json
"""
import json
import math
import os
import random
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SHARD_DIR = Path(
    "/Users/atina/.t3/userdata/providers/antigravity/"
    "ac0a3dfd6dddb20962cecff6ee5fe65e19d3923be20e52c5ab52ff877f7e4c32/"
    "antigravity-acp/brain/677d53fa-0552-4ede-9830-7d7a7d01acd0/"
    "scratch/overture_mty_2026/shards"
)
SHARD_DIR = Path(os.environ.get("SURROUND_DATA_DIR", str(DEFAULT_SHARD_DIR)))
OUT = ROOT / "public" / "models" / "gta-surround-trees-2026.json"
RNG = random.Random(20261221)


def pip(x, z, poly):
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, zi = poly[i]
        xj, zj = poly[j]
        if ((zi > z) != (zj > z)) and (x < (xj - xi) * (z - zi) / (zj - zi + 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def dist_sq_seg(x, z, a, b):
    dx, dz = b[0] - a[0], b[1] - a[1]
    l2 = dx * dx + dz * dz
    t = max(0.0, min(1.0, ((x - a[0]) * dx + (z - a[1]) * dz) / (l2 or 1.0)))
    return (x - (a[0] + t * dx)) ** 2 + (z - (a[1] + t * dz)) ** 2


def make_dem_sampler(dem):
    H = dem["heightsUnits"]
    x0, z0 = dem["xMinUnits"], dem["zMinUnits"]
    nx, nz = dem["nx"], dem["nz"]
    sx = (dem["xMaxUnits"] - x0) / (nx - 1)
    sz = (dem["zMaxUnits"] - z0) / (nz - 1)

    def grade(x, z):
        u = max(0.0, min(nx - 1.0001, (x - x0) / sx))
        v = max(0.0, min(nz - 1.0001, (z - z0) / sz))
        i, j = int(u), int(v)
        a, b = u - i, v - j
        if a + b <= 1.0:
            return H[j][i] * (1.0 - a - b) + H[j][i + 1] * a + H[j + 1][i] * b
        return H[j + 1][i + 1] * (a + b - 1.0) + H[j][i + 1] * (1.0 - b) + H[j + 1][i] * (1.0 - a)

    return grade


def main():
    dem = json.loads((ROOT / "scripts" / "sierra_dem_grid_full.json").read_text())
    grade = make_dem_sampler(dem)
    zones = json.loads((ROOT / "data" / "san-pedro-map-data.json").read_text())["zones"]
    zpolys = [[(p[0], p[2]) for p in z["polygonWorld3D"]] for z in zones]
    zboxes = [
        (min(p[0] for p in poly), max(p[0] for p in poly), min(p[1] for p in poly), max(p[1] for p in poly))
        for poly in zpolys
    ]

    def in_sp(x, z):
        for poly, (x0, x1, z0, z1) in zip(zpolys, zboxes):
            if x0 <= x <= x1 and z0 <= z <= z1 and pip(x, z, poly):
                return True
        return False

    # Spatial obstacle index (8-unit cells)
    bldg_bins = defaultdict(list)
    road_bins = defaultdict(list)
    tree_bins = defaultdict(list)

    def add_box(bins, x0, x1, z0, z1, pad=0.45):
        for i in range(math.floor((x0 - pad) / 8), math.floor((x1 + pad) / 8) + 1):
            for j in range(math.floor((z0 - pad) / 8), math.floor((z1 + pad) / 8) + 1):
                bins[i, j].append((x0 - pad, x1 + pad, z0 - pad, z1 + pad))

    # Register all surrounding buildings + existing San Pedro landmarks
    all_surround_centers = []
    for key in ("east", "north", "northwest", "west"):
        for r in json.loads((SHARD_DIR / f"surround_{key}.json").read_text()):
            xs = [p[0] for p in r["p"]]
            zs = [p[1] for p in r["p"]]
            x0, x1, z0, z1 = min(xs), max(xs), min(zs), max(zs)
            add_box(bldg_bins, x0, x1, z0, z1, 0.55)
            all_surround_centers.append(((x0 + x1) * 0.5, (z0 + z1) * 0.5, r["t"]))

    for b in json.loads((ROOT / "scripts" / "gta_data" / "existing_footprints.json").read_text())["boxes"]:
        add_box(bldg_bins, b["x0"], b["x1"], b["z0"], b["z1"], 0.6)

    # Register roads & water from roads_and_landscape_sp.json
    rl = json.loads((ROOT / "scripts" / "gta_data" / "roads_and_landscape_sp.json").read_text())
    road_candidates = []
    for f in rl["roads"]:
        pts = [(p[0], p[2]) for p in f["p"]]
        c = f["c"]
        w = 3.2 if c in ("motorway", "trunk", "primary") else (1.9 if c in ("secondary", "tertiary") else 1.2)
        rad2 = (w * 0.5 + 0.45) ** 2
        for a, b in zip(pts, pts[1:]):
            x0, x1 = min(a[0], b[0]), max(a[0], b[0])
            z0, z1 = min(a[1], b[1]), max(a[1], b[1])
            pad = w * 0.5 + 0.45
            for i in range(math.floor((x0 - pad) / 8), math.floor((x1 + pad) / 8) + 1):
                for j in range(math.floor((z0 - pad) / 8), math.floor((z1 + pad) / 8) + 1):
                    road_bins[i, j].append((a, b, rad2))
            # Collect sidewalk tree candidates outside San Pedro
            seg_len = math.hypot(b[0] - a[0], b[1] - a[1])
            if seg_len > 2.0:
                dx, dz = (b[0] - a[0]) / seg_len, (b[1] - a[1]) / seg_len
                nx, nz = -dz, dx
                mid_x, mid_z = (a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5
                if not in_sp(mid_x, mid_z):
                    side = RNG.choice((-1.0, 1.0))
                    off = w * 0.5 + RNG.uniform(0.75, 1.6)
                    road_candidates.append((mid_x + nx * side * off, mid_z + nz * side * off))

    for f in rl["water"]:
        pts = [(p[0], p[2]) for p in f["p"]]
        if f["t"] == "poly":
            xs = [p[0] for p in pts]
            zs = [p[1] for p in pts]
            add_box(bldg_bins, min(xs), max(xs), min(zs), max(zs), 0.5)
        else:
            w = 19.0 if "Santa Catarina" in f["n"] else 2.2
            rad2 = (w * 0.5 + 0.6) ** 2
            for a, b in zip(pts, pts[1:]):
                x0, x1 = min(a[0], b[0]), max(a[0], b[0])
                z0, z1 = min(a[1], b[1]), max(a[1], b[1])
                pad = w * 0.5 + 0.6
                for i in range(math.floor((x0 - pad) / 8), math.floor((x1 + pad) / 8) + 1):
                    for j in range(math.floor((z0 - pad) / 8), math.floor((z1 + pad) / 8) + 1):
                        road_bins[i, j].append((a, b, rad2))

    # Register existing San Pedro trees so we never double-plant
    for x, _y, z, scale, _sp in json.loads((ROOT / "public" / "models" / "gta-trees-2026.json").read_bytes())["trees"]:
        r = max(1.6, 1.5 * scale)
        tree_bins[math.floor(x / 8), math.floor(z / 8)].append((x, z, r * r))

    def blocked(x, z):
        if not (-2460 < x < 1365 and -1265 < z < 1150):
            return True
        if in_sp(x, z):
            return True
        key = (math.floor(x / 8), math.floor(z / 8))
        for x0, x1, z0, z1 in bldg_bins.get(key, ()):
            if x0 <= x <= x1 and z0 <= z <= z1:
                return True
        for a, b, rad2 in road_bins.get(key, ()):
            if dist_sq_seg(x, z, a, b) <= rad2:
                return True
        for di in (-1, 0, 1):
            for dj in (-1, 0, 1):
                for tx, tz, r2 in tree_bins.get((key[0] + di, key[1] + dj), ()):
                    if (x - tx) ** 2 + (z - tz) ** 2 < r2:
                        return True
        return False

    trees = []
    sources = Counter()

    def plant(x, z, src):
        if blocked(x, z):
            return False
        y = grade(x, z)
        # Skip steep cliffs and high mountain peaks
        slope = math.hypot(grade(x + 1, z) - y, grade(x, z + 1) - y)
        if slope > 0.72:
            return False
        pine = y > 32.0 and RNG.random() < 0.55
        species = 2 if pine else (0 if RNG.random() < 0.58 else 1)
        scale = round(RNG.uniform(0.80, 1.55) if pine else RNG.uniform(0.78, 1.38), 2)
        x, y, z = round(float(x), 2), round(float(y), 2), round(float(z), 2)
        trees.append([x, y, z, scale, species])
        r = max(1.85, 1.55 * scale)
        tree_bins[math.floor(x / 8), math.floor(z / 8)].append((x, z, r * r))
        sources[src] += 1
        return True

    # 1. Surrounding parks & green areas (from roads_and_landscape_sp.json)
    park_cands = []
    for f in rl["parks"]:
        if f["s"] not in ("park", "recreation", "managed") and f["c"] not in ("park", "garden", "grass", "meadow", "wood", "forest"):
            continue
        pts = [(p[0], p[2]) for p in f["p"]]
        if len(pts) < 3:
            continue
        x0, x1 = min(p[0] for p in pts), max(p[0] for p in pts)
        z0, z1 = min(p[1] for p in pts), max(p[1] for p in pts)
        if in_sp((x0 + x1) * 0.5, (z0 + z1) * 0.5):
            continue
        area = abs(sum(pts[i][0] * pts[i - 1][1] - pts[i][1] * pts[i - 1][0] for i in range(len(pts)))) * 0.5
        n = min(140, max(2, int(area / 12.0)))
        for _ in range(n * 3):
            qx, qz = RNG.uniform(x0, x1), RNG.uniform(z0, z1)
            if pip(qx, qz, pts):
                park_cands.append((qx, qz))
    RNG.shuffle(park_cands)
    for x, z in park_cands:
        plant(x, z, "park")
        if sources["park"] >= 2200:
            break

    # 2. Street-side & boulevard trees in surrounding Monterrey neighborhoods
    RNG.shuffle(road_candidates)
    for x, z in road_candidates:
        plant(x, z, "street")
        if sources["street"] >= 3400:
            break

    # 3. Courtyard / neighborhood greenery around surrounding building clusters (fills outer DEM too!)
    RNG.shuffle(all_surround_centers)
    for cx, cz, tier in all_surround_centers:
        ang = RNG.uniform(0, 2 * math.pi)
        rad = RNG.uniform(2.2, 6.8 if tier == 1 else 9.5)
        plant(cx + math.cos(ang) * rad, cz + math.sin(ang) * rad, "neighborhood")
        if len(trees) >= 8200:
            break

    # 4. Loma Larga / Obispado / Mitras hill green pockets
    for _ in range(8000):
        if len(trees) >= 9200:
            break
        x = RNG.uniform(-2200, 1300)
        z = RNG.uniform(-1180, 480)
        if grade(x, z) > 14.0:
            plant(x, z, "hillside")

    payload = json.dumps({"count": len(trees), "trees": trees}, separators=(",", ":")).encode()
    OUT.write_bytes(payload)
    print(f"Wrote {OUT.name}: {len(trees)} surrounding trees ({len(payload)/1e3:.1f} KB) | sources={dict(sources)}")


if __name__ == "__main__":
    main()
