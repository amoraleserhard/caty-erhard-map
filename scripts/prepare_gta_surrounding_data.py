#!/usr/bin/env python3
"""
Prepares the 4 surrounding Monterrey / Santa Catarina 3D building shards
OUTSIDE Caty's 15 San Pedro zones from Overture Maps 2026-12-16 data.

Strict border contract:
  - Zero buildings inside ANY of the 15 San Pedro zone polygons (checked by
    centroid AND every footprint vertex).
  - Zero overlap with existing_footprints.json or San Pedro fabric buildings.
  - Distance-aware detail tiers (tier 1 near border, tier 2 mid, tier 3 outer
    horizon) so the entire Monterrey valley looks like a rich real 3D city
    matching San Pedro's exact architectural style while staying smooth (60 FPS).
"""
import json
import math
import os
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_INP = Path(
    "/Users/atina/.t3/userdata/providers/antigravity/"
    "ac0a3dfd6dddb20962cecff6ee5fe65e19d3923be20e52c5ab52ff877f7e4c32/"
    "antigravity-acp/brain/677d53fa-0552-4ede-9830-7d7a7d01acd0/"
    "scratch/overture_mty_2026/buildings_full_dem.ndjson"
)
INP = Path(os.environ.get("OVERTURE_FULL_DEM_NDJSON", str(DEFAULT_INP)))
OUT_DIR = Path(
    os.environ.get(
        "SURROUND_DATA_DIR",
        str(DEFAULT_INP.parent / "shards"),
    )
)
OUT_DIR.mkdir(parents=True, exist_ok=True)

ORIGIN_LAT = 25.6492
ORIGIN_LON = -100.3540
SCALE = 5.0
M_PER_DEG_LAT = 111132.92
M_PER_DEG_LON = 111412.84 * math.cos(math.radians(ORIGIN_LAT))


def lonlat_to_xz(lon: float, lat: float):
    x = (lon - ORIGIN_LON) * M_PER_DEG_LON / SCALE
    z = -(lat - ORIGIN_LAT) * M_PER_DEG_LAT / SCALE
    return x, z


def pip(x: float, y: float, poly):
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / (yj - yi + 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def simplify_ring(pts, min_dist=0.22):
    if len(pts) < 4:
        return pts
    out = [pts[0]]
    for p in pts[1:]:
        dx = p[0] - out[-1][0]
        dz = p[1] - out[-1][1]
        if dx * dx + dz * dz >= min_dist * min_dist:
            out.append(p)
    if len(out) > 2:
        dx = out[0][0] - out[-1][0]
        dz = out[0][1] - out[-1][1]
        if dx * dx + dz * dz < min_dist * min_dist:
            out.pop()
    return out


def orient_bbox(pts):
    """Compact 4-corner oriented rectangle for noisy distant footprints."""
    best = None
    n = len(pts)
    for i in range(n):
        a = pts[i]
        b = pts[(i + 1) % n]
        dx, dz = b[0] - a[0], b[1] - a[1]
        l = math.hypot(dx, dz)
        if l < 1e-5:
            continue
        c, s = dx / l, dz / l
        xs = [p[0] * c + p[1] * s for p in pts]
        zs = [-p[0] * s + p[1] * c for p in pts]
        x0, x1, z0, z1 = min(xs), max(xs), min(zs), max(zs)
        area = (x1 - x0) * (z1 - z0)
        if best is None or area < best[0]:
            best = (area, c, s, x0, x1, z0, z1)
    if best is None:
        return pts[:4]
    _, c, s, x0, x1, z0, z1 = best
    return [
        (x0 * c - z0 * s, x0 * s + z0 * c),
        (x1 * c - z0 * s, x1 * s + z0 * c),
        (x1 * c - z1 * s, x1 * s + z1 * c),
        (x0 * c - z1 * s, x0 * s + z1 * c),
    ]


def poly_area(pts):
    a = 0.0
    n = len(pts)
    for i in range(n):
        x1, z1 = pts[i]
        x2, z2 = pts[(i + 1) % n]
        a += x1 * z2 - x2 * z1
    return abs(a) * 0.5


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


def dist_to_segment_sq(px, pz, ax, az, bx, bz):
    dx, dz = bx - ax, bz - az
    l2 = dx * dx + dz * dz
    if l2 < 1e-9:
        return (px - ax) ** 2 + (pz - az) ** 2
    t = max(0.0, min(1.0, ((px - ax) * dx + (pz - az) * dz) / l2))
    qx, qz = ax + t * dx, az + t * dz
    return (px - qx) ** 2 + (pz - qz) ** 2


def main():
    assert INP.exists(), f"Missing {INP}"
    dem = json.loads((ROOT / "scripts" / "sierra_dem_grid_full.json").read_text())
    grade = make_dem_sampler(dem)

    zones = json.loads((ROOT / "data" / "san-pedro-map-data.json").read_text())["zones"]
    zpolys_xz = [[(p[0], p[2]) for p in z["polygonWorld3D"]] for z in zones]
    zboxes = [
        (min(p[0] for p in poly), max(p[0] for p in poly), min(p[1] for p in poly), max(p[1] for p in poly))
        for poly in zpolys_xz
    ]
    # Subsampled San Pedro boundary segments for fast border-distance lookup
    boundary_pts = []
    for poly in zpolys_xz:
        step = max(1, len(poly) // 36)
        boundary_pts.extend(poly[::step])

    def in_any_sp_zone(x, z):
        for poly, (x0, x1, z0, z1) in zip(zpolys_xz, zboxes):
            if x0 <= x <= x1 and z0 <= z <= z1 and pip(x, z, poly):
                return True
        return False

    def min_dist_to_sp(x, z):
        # Fast coarse check against sampled boundary vertices (1 unit = 5 m)
        best2 = 1e18
        for bx, bz in boundary_pts:
            d2 = (x - bx) ** 2 + (z - bz) ** 2
            if d2 < best2:
                best2 = d2
        return math.sqrt(best2)

    # Spatial index of all existing San Pedro landmark boxes + San Pedro fabric footprints
    cell_sz = 20.0
    excl_grid = {}

    def add_excl(x0, x1, z0, z1):
        for ix in range(int(math.floor(x0 / cell_sz)), int(math.floor(x1 / cell_sz)) + 1):
            for iz in range(int(math.floor(z0 / cell_sz)), int(math.floor(z1 / cell_sz)) + 1):
                excl_grid.setdefault((ix, iz), []).append((x0, x1, z0, z1))

    existing = json.loads((ROOT / "scripts" / "gta_data" / "existing_footprints.json").read_text())["boxes"]
    for b in existing:
        add_excl(b["x0"] - 0.5, b["x1"] + 0.5, b["z0"] - 0.5, b["z1"] + 0.5)

    for sp_shard in sorted((ROOT / "scripts" / "gta_data").glob("fabric_*.json")):
        for rec in json.loads(sp_shard.read_text()):
            xs = [p[0] for p in rec["p"]]
            zs = [p[1] for p in rec["p"]]
            add_excl(min(xs) - 0.25, max(xs) + 0.25, min(zs) - 0.25, max(zs) + 0.25)

    def overlaps_excl(bx0, bx1, bz0, bz1):
        for ix in range(int(math.floor(bx0 / cell_sz)), int(math.floor(bx1 / cell_sz)) + 1):
            for iz in range(int(math.floor(bz0 / cell_sz)), int(math.floor(bz1 / cell_sz)) + 1):
                for a0, a1, c0, c1 in excl_grid.get((ix, iz), ()):
                    if not (bx1 < a0 or bx0 > a1 or bz1 < c0 or bz0 > c1):
                        return True
        return False

    shards = {
        "surround_east": [],
        "surround_north": [],
        "surround_northwest": [],
        "surround_west": [],
    }
    stats = Counter()

    # Keep inside the usable DEM bounds (leaving a 25-unit margin from DEM cliff edge)
    X_MIN, X_MAX = -2475.0, 1375.0
    Z_MIN, Z_MAX = -1275.0, 1350.0

    with open(INP) as f:
        for line in f:
            b = json.loads(line)
            cx, cz = lonlat_to_xz(b["cx"], b["cy"])
            if not (X_MIN <= cx <= X_MAX and Z_MIN <= cz <= Z_MAX):
                stats["out_of_dem"] += 1
                continue
            if in_any_sp_zone(cx, cz):
                stats["inside_sp_centroid"] += 1
                continue

            raw_g = b["geom_json"]
            geom = json.loads(raw_g) if isinstance(raw_g, str) else raw_g
            gtype = geom.get("type")
            if gtype == "Polygon":
                ring_ll = geom["coordinates"][0]
            elif gtype == "MultiPolygon":
                ring_ll = max(geom["coordinates"], key=lambda p: len(p[0]))[0]
            else:
                continue

            pts_raw = [lonlat_to_xz(lon, lat) for lon, lat in ring_ll[:-1]]
            if len(pts_raw) < 3:
                continue

            # Strict border rule: never allow any vertex inside any San Pedro zone
            if any(in_any_sp_zone(px, pz) for px, pz in pts_raw):
                stats["inside_sp_vertex"] += 1
                continue

            d_sp = min_dist_to_sp(cx, cz)
            h_raw = b.get("height")
            floors = b.get("num_floors")
            bclass = (b.get("class") or b.get("subtype") or "").lower()
            name = b.get("name") or ""

            # Guard against OSM height typos (e.g. NERO 400m on 1 floor)
            h_m = None
            if h_raw is not None and h_raw > 2.0:
                if floors and floors <= 3 and h_raw > floors * 9.0:
                    h_m = floors * 3.6
                    stats["fixed_height_typo"] += 1
                elif h_raw <= 490.0:
                    h_m = float(h_raw)
            if h_m is None and floors and floors >= 1:
                h_m = min(340.0, float(floors) * 3.55)

            area_raw_m2 = poly_area(pts_raw) * 25.0
            is_tall = (h_m is not None and h_m >= 12.0)

            # Distance-tiered LOD filtering for smooth 60 FPS + crisp near-to-horizon skyline
            if d_sp <= 230.0:
                min_area = 24.0
                simp = 0.22
                tier = 1
            elif d_sp <= 520.0:
                min_area = 58.0
                simp = 0.36
                tier = 2
            else:
                min_area = 110.0
                simp = 0.50
                tier = 3

            if not is_tall and area_raw_m2 < min_area:
                stats[f"skip_small_t{tier}"] += 1
                continue

            pts = simplify_ring(pts_raw, simp)
            if len(pts) < 3:
                stats["skip_degenerate"] += 1
                continue

            # Simplify noisy small outer polygons to clean oriented rectangles to save triangles
            if tier == 3 and not is_tall and len(pts) > 6:
                pts = orient_bbox(pts)
            elif tier == 2 and not is_tall and len(pts) > 8 and area_raw_m2 < 280.0:
                pts = orient_bbox(pts)

            area_m2 = poly_area(pts) * 25.0
            if not is_tall and area_m2 < min_area * 0.7:
                stats["skip_small_post"] += 1
                continue

            xs = [p[0] for p in pts]
            zs = [p[1] for p in pts]
            bx0, bx1, bz0, bz1 = min(xs), max(xs), min(zs), max(zs)
            if bx0 < X_MIN or bx1 > X_MAX or bz0 < Z_MIN or bz1 > Z_MAX:
                stats["edge_clip"] += 1
                continue

            if overlaps_excl(bx0, bx1, bz0, bz1):
                stats["overlaps_sp_excl"] += 1
                continue

            # Sample grade at center + corners
            gy_center = grade(cx, cz)
            gy_min = min(gy_center, *(grade(px, pz) for px, pz in pts))
            gy_max = max(gy_center, *(grade(px, pz) for px, pz in pts))

            # Skip buildings sitting on extreme mountain cliffs (OSM noise on Sierra slopes)
            if gy_center > 78.0 and (gy_max - gy_min) > 10.0 and not is_tall:
                stats["skip_cliff"] += 1
                continue

            # Infer realistic Monterrey heights when Overture lacks height/num_floors
            if h_m is None:
                in_urban_core = (-480 <= cx <= 1150 and -720 <= cz <= -180)  # Obispado, Centro, Santa Maria, Constitución
                in_valle_oriente_mty = (650 <= cx <= 1350 and -180 <= cz <= 420)  # Valle Oriente East, Zona Tec, Contry
                in_industrial = (cx < -1350 and -520 <= cz <= -50) or bclass in ("warehouse", "industrial", "factory")

                if bclass in ("warehouse", "industrial", "factory"):
                    h_m = 9.5 if area_m2 > 1200 else 7.2
                elif bclass in ("apartments", "hotel", "hospital", "office"):
                    h_m = 24.0 if area_m2 > 1100 else (16.5 if area_m2 > 550 else 11.5)
                elif bclass in ("commercial", "retail", "supermarket", "civic", "school", "university"):
                    h_m = 12.5 if area_m2 > 1200 else 8.2
                elif in_urban_core and area_m2 > 950:
                    h_m = 26.0 if area_m2 > 1800 else 16.5
                elif in_valle_oriente_mty and area_m2 > 850:
                    h_m = 20.0 if area_m2 > 1600 else 13.0
                elif not in_industrial and area_m2 > 1400:
                    h_m = 13.5
                elif area_m2 > 520:
                    h_m = 9.2
                elif area_m2 > 220:
                    h_m = 7.4
                else:
                    h_m = 5.4

            # Sector assignment into 4 balanced shards (geographic east -> north -> northwest -> west)
            if cx >= 840.0:
                shard_key = "surround_east"
            elif cx >= 120.0:
                shard_key = "surround_north"
            elif cx >= -1450.0:
                shard_key = "surround_northwest"
            else:
                shard_key = "surround_west"

            rec = {
                "id": b["id"][:12],
                "t": tier,
                "c": bclass,
                "h": round(float(h_m), 2),
                "y": round(gy_center, 3),
                "ymin": round(gy_min, 3),
                "ymax": round(gy_max, 3),
                "a": round(area_m2, 1),
                "p": [[round(px, 2), round(pz, 2)] for px, pz in pts],
            }
            shards[shard_key].append(rec)
            stats[f"kept_{shard_key}"] += 1

    total = 0
    for key, items in shards.items():
        p = OUT_DIR / f"{key}.json"
        p.write_text(json.dumps(items, separators=(",", ":")))
        total += len(items)
        tall_n = sum(1 for r in items if r["h"] >= 35.0)
        t_counts = Counter(r["t"] for r in items)
        print(f"Wrote {p.name}: {len(items)} buildings (tall>=35m: {tall_n}, tiers: {dict(sorted(t_counts.items()))}, {p.stat().st_size/1e6:.2f} MB)")
    print(f"Total surrounding buildings: {total}")
    print("Stats:", dict(sorted(stats.items())))


if __name__ == "__main__":
    main()
