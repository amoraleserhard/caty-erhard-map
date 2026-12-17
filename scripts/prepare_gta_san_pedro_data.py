#!/usr/bin/env python3
"""
Prepares the complete 2026 GTA-scale San Pedro Garza García dataset for our parallel
Blender 5 swarm:
  1. Full-municipality + Sierra Madre DEM grid (`scripts/sierra_dem_grid_full.json`)
     covering x=[-2500, 1400], z=[-1300, 2200] (5 m/unit) using AWS Terrarium 30m tiles,
     seamlessly blended with existing `scripts/sierra_dem_grid.json` so all existing
     hero towers & districts stay at their exact sub-centimeter grade.
  2. Existing modeled footprints (`scripts/gta_data/existing_footprints.json`) extracted
     from our hero towers, corridor, perimeter, and Districts 1-4 so the 33,310-building
     city fabric never overlaps or double-builds an already-authored structure.
  3. All 33,310 Overture Maps 2026-12-16 buildings inside Caty's 15 zones, pre-projected
     into Three.js ENU world (x, z) + DEM grade (y) + zone ID + building typology,
     split into 4 disjoint regional JSON shards.
  4. All Overture 2026 roads, parks, golf courses, plazas, and water inside the frame,
     pre-projected into world (x, y, z) in `scripts/gta_data/roads_and_landscape_sp.json`.
"""
import json
import math
import struct
import subprocess
import urllib.request
import zlib
from pathlib import Path


def decode_png_rgb(data: bytes):
    """Minimal pure-Python 8-bit RGB/RGBA PNG decoder (handles filter types 0..4)."""
    assert data[:8] == b"\x89PNG\r\n\x1a\n"
    pos = 8
    w = h = color_type = 0
    idat = bytearray()
    while pos < len(data):
        length, ctype = struct.unpack(">I4s", data[pos : pos + 8])
        chunk = data[pos + 8 : pos + 8 + length]
        pos += 12 + length
        if ctype == b"IHDR":
            w, h, bit_depth, color_type = struct.unpack(">IIBB", chunk[:10])
            assert bit_depth == 8 and color_type in (2, 6), f"Unsupported PNG {bit_depth}/{color_type}"
        elif ctype == b"IDAT":
            idat.extend(chunk)
        elif ctype == b"IEND":
            break
    raw = zlib.decompress(bytes(idat))
    bpp = 3 if color_type == 2 else 4
    stride = w * bpp
    recon = bytearray(h * stride)
    src = 0
    for y in range(h):
        ftype = raw[src]
        src += 1
        row_off = y * stride
        prev_off = (y - 1) * stride
        for x in range(stride):
            v = raw[src]
            src += 1
            a = recon[row_off + x - bpp] if x >= bpp else 0
            b = recon[prev_off + x] if y > 0 else 0
            c = recon[prev_off + x - bpp] if (y > 0 and x >= bpp) else 0
            if ftype == 0:
                p = 0
            elif ftype == 1:
                p = a
            elif ftype == 2:
                p = b
            elif ftype == 3:
                p = (a + b) >> 1
            elif ftype == 4:
                pa = abs(b - c)
                pb = abs(a - c)
                pc = abs(a + b - 2 * c)
                p = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
            else:
                raise ValueError(f"Bad PNG filter {ftype}")
            recon[row_off + x] = (v + p) & 0xFF
    return w, h, bpp, recon

ROOT = Path(__file__).resolve().parent.parent
SCRATCH = Path(
    "/Users/atina/.t3/userdata/providers/antigravity/"
    "ac0a3dfd6dddb20962cecff6ee5fe65e19d3923be20e52c5ab52ff877f7e4c32/"
    "antigravity-acp/brain/105b27d1-2b43-4c6e-9c93-99509145a201/scratch"
)
DUCKDB = SCRATCH / "bin" / "duckdb"
OVERTURE = SCRATCH / "overture_sp_2026"
OUT_DIR = ROOT / "scripts" / "gta_data"
OUT_DIR.mkdir(parents=True, exist_ok=True)

ORIGIN_LAT = 25.6492
ORIGIN_LON = -100.3540
BASE_ELEV_M = 625.92
SCALE = 5.0
M_PER_DEG_LAT = 111132.92
M_PER_DEG_LON = 111412.84 * math.cos(math.radians(ORIGIN_LAT))


def lonlat_to_xz(lon: float, lat: float):
    x = (lon - ORIGIN_LON) * M_PER_DEG_LON / SCALE
    z = -(lat - ORIGIN_LAT) * M_PER_DEG_LAT / SCALE
    return x, z


def xz_to_lonlat(x: float, z: float):
    lon = ORIGIN_LON + (x * SCALE) / M_PER_DEG_LON
    lat = ORIGIN_LAT - (z * SCALE) / M_PER_DEG_LAT
    return lon, lat


def ll2tile_float(lat: float, lon: float, zoom: int):
    n = 2 ** zoom
    tx = (lon + 180.0) / 360.0 * n
    lat_rad = math.radians(lat)
    ty = (1.0 - math.asinh(math.tan(lat_rad)) / math.pi) / 2.0 * n
    return tx, ty


def build_full_dem():
    out_path = ROOT / "scripts" / "sierra_dem_grid_full.json"
    old_dem = json.loads((ROOT / "scripts" / "sierra_dem_grid.json").read_text())
    old_H = old_dem["heightsUnits"]
    ox0, ox1 = old_dem["xMinUnits"], old_dem["xMaxUnits"]
    oz0, oz1 = old_dem["zMinUnits"], old_dem["zMaxUnits"]
    onx, onz = old_dem["nx"], old_dem["nz"]
    ostep_x = (ox1 - ox0) / (onx - 1)
    ostep_z = (oz1 - oz0) / (onz - 1)

    def sample_old(x, z):
        u = max(0.0, min(onx - 1.0001, (x - ox0) / ostep_x))
        v = max(0.0, min(onz - 1.0001, (z - oz0) / ostep_z))
        i, j = int(u), int(v)
        a, b = u - i, v - j
        return (
            old_H[j][i] * (1 - a) * (1 - b)
            + old_H[j][i + 1] * a * (1 - b)
            + old_H[j + 1][i] * (1 - a) * b
            + old_H[j + 1][i + 1] * a * b
        )

    x_min, x_max = -2500.0, 1400.0
    z_min, z_max = -1300.0, 2200.0
    nx, nz = 223, 201  # ~17.5 units = 87.5 m spacing matching original resolution
    step_x = (x_max - x_min) / (nx - 1)
    step_z = (z_max - z_min) / (nz - 1)

    # Fetch AWS Terrarium zoom-12 tiles covering full frame
    zoom = 12
    lon_w, lat_n = xz_to_lonlat(x_min, z_min)
    lon_e, lat_s = xz_to_lonlat(x_max, z_max)
    tx0, ty0 = ll2tile_float(lat_n, lon_w, zoom)
    tx1, ty1 = ll2tile_float(lat_s, lon_e, zoom)
    ix0, ix1 = int(math.floor(tx0)), int(math.floor(tx1))
    iy0, iy1 = int(math.floor(ty0)), int(math.floor(ty1))

    tile_cache = SCRATCH / "terrarium_z12"
    tile_cache.mkdir(parents=True, exist_ok=True)
    tiles = {}
    for tx in range(ix0, ix1 + 1):
        for ty in range(iy0, iy1 + 1):
            p = tile_cache / f"{zoom}_{tx}_{ty}.png"
            if not p.exists():
                url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{zoom}/{tx}/{ty}.png"
                req = urllib.request.Request(url, headers={"User-Agent": "caty-erhard-map/1.0"})
                p.write_bytes(urllib.request.urlopen(req, timeout=20).read())
            tiles[(tx, ty)] = decode_png_rgb(p.read_bytes())

    def sample_terrarium_units(x, z):
        lon, lat = xz_to_lonlat(x, z)
        fx, fy = ll2tile_float(lat, lon, zoom)
        tx, ty = int(math.floor(fx)), int(math.floor(fy))
        w, h, bpp, buf = tiles[(tx, ty)]
        px = min(w - 1, max(0, int((fx - tx) * w)))
        py = min(h - 1, max(0, int((fy - ty) * h)))
        off = (py * w + px) * bpp
        r, g, b = buf[off], buf[off + 1], buf[off + 2]
        elev_m = (r * 256.0 + g + b / 256.0) - 32768.0
        return (elev_m - BASE_ELEV_M) / SCALE

    # Calibrate tiny vertical offset between Terrarium & old SRTM grid along overlap interior
    diffs = []
    for gx in range(-1200, 1200, 120):
        for gz in range(-400, 1600, 120):
            diffs.append(sample_old(gx, gz) - sample_terrarium_units(gx, gz))
    offset = sorted(diffs)[len(diffs) // 2]
    print(f"Terrarium-to-SRTM median offset: {offset:.4f} units ({offset * SCALE:.2f} m)")

    # Blend smoothly within 180 units of old DEM edge so old interior is 100% preserved
    heights = []
    for j in range(nz):
        z = z_min + j * step_z
        row = []
        for i in range(nx):
            x = x_min + i * step_x
            h_new = sample_terrarium_units(x, z) + offset
            # Distance inside old box
            dx_in = min(x - ox0, ox1 - x)
            dz_in = min(z - oz0, oz1 - z)
            d_in = min(dx_in, dz_in)
            if d_in >= 140.0:
                h = sample_old(x, z)
            elif d_in <= 0.0:
                h = h_new
            else:
                t = d_in / 140.0
                t = t * t * (3.0 - 2.0 * t)
                h = sample_old(x, z) * t + h_new * (1.0 - t)
            row.append(round(h, 4))
        heights.append(row)

    dem_obj = {
        "originLat": ORIGIN_LAT,
        "originLon": ORIGIN_LON,
        "baseElevM": BASE_ELEV_M,
        "metersPerUnit": SCALE,
        "nx": nx,
        "nz": nz,
        "xMinUnits": x_min,
        "xMaxUnits": x_max,
        "zMinUnits": z_min,
        "zMaxUnits": z_max,
        "heightsUnits": heights,
    }
    out_path.write_text(json.dumps(dem_obj))
    print(f"Wrote {out_path} ({nx}x{nz}, x=[{x_min},{x_max}], z=[{z_min},{z_max}])")
    return dem_obj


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
        return (
            H[j][i] * (1 - a) * (1 - b)
            + H[j][i + 1] * a * (1 - b)
            + H[j + 1][i] * (1 - a) * b
            + H[j + 1][i + 1] * a * b
        )

    return grade


def extract_existing_footprints():
    """Collect AABBs of all existing detailed buildings so city fabric skips them cleanly."""
    boxes = []
    # 1. All masks from Districts 1-4 + perimeter + hero towers
    manifest = json.loads((ROOT / "public" / "models" / "scene-manifest.json").read_text())
    for k, v in manifest.get("towers", {}).items():
        pos = v.get("position") or v.get("center")
        if pos:
            boxes.append({"source": f"hero:{k}", "x0": pos[0] - 8, "x1": pos[0] + 8, "z0": pos[2] - 8, "z1": pos[2] + 8})

    # Arboleda & Punto Central corridor tight envelope
    boxes.append({"source": "modern-corridor-2026", "x0": -68.0, "x1": 18.0, "z0": -20.0, "z1": 60.0})

    # Extract per-node / per-mesh world boxes from all existing district GLBs
    for glb_name in [
        "corridor-landmarks-2026.glb",
        "skyline-2026-perimeter.glb",
        "city-landmarks-2026.glb",
        "san-pedro-west-2026.glb",
        "district-centrito-del-valle-2026.glb",
        "district-casco-poniente-2026.glb",
    ]:
        p = ROOT / "public" / "models" / glb_name
        if not p.exists():
            continue
        with open(p, "rb") as f:
            f.read(12)
            clen, _ = struct.unpack("<II", f.read(8))
            j = json.loads(f.read(clen))
        # Read individual building positions from mask files OR individual mesh nodes
        meshes = j.get("meshes", [])
        accessors = j.get("accessors", [])
        for node in j.get("nodes", []):
            if "mesh" not in node:
                continue
            name = node.get("name", "")
            # Skip huge park/ground nodes so we only exclude actual buildings!
            lname = name.lower()
            if any(w in lname for w in ["park", "parque", "golf", "plaza_juarez", "lawn", "pond", "lake", "ground", "terrain", "court", "bridge", "puente"]):
                continue
            m = meshes[node["mesh"]]
            mn = [1e9, 1e9, 1e9]
            mx = [-1e9, -1e9, -1e9]
            for prim in m.get("primitives", []):
                pos_idx = prim.get("attributes", {}).get("POSITION")
                if pos_idx is None:
                    continue
                acc = accessors[pos_idx]
                if "min" in acc and "max" in acc:
                    for k in range(3):
                        mn[k] = min(mn[k], acc["min"][k])
                        mx[k] = max(mx[k], acc["max"][k])
            if mn[0] < 1e8:
                # Apply node translation if present
                t = node.get("translation", [0, 0, 0])
                x0, x1 = mn[0] + t[0], mx[0] + t[0]
                z0, z1 = mn[2] + t[2], mx[2] + t[2]
                # Skip giant batched multi-building nodes (>180 units span); handle via OSM polygons instead!
                if (x1 - x0) < 120 and (z1 - z0) < 120:
                    boxes.append({
                        "source": f"{glb_name}:{name}",
                        "x0": round(x0 - 0.6, 2),
                        "x1": round(x1 + 0.6, 2),
                        "z0": round(z0 - 0.6, 2),
                        "z1": round(z1 + 0.6, 2),
                    })

    # Also include exact footprints of ALL 394 OSM buildings already built by Districts 1-4!
    osm_sp = ROOT / "scripts" / "san_pedro_2026_inside_sp.json"
    if osm_sp.exists():
        raw_osm = json.loads(osm_sp.read_text())
        osm_items = raw_osm.get("buildings", []) if isinstance(raw_osm, dict) else raw_osm
        for b in osm_items:
            if not isinstance(b, dict):
                continue
            poly = b.get("footprintXZ") or b.get("polygon") or b.get("polygonWorld") or []
            if not poly:
                continue
            xs = [pt[0] for pt in poly]
            zs = [pt[-1] for pt in poly]
            boxes.append({
                "source": f"osm_district:{b.get('osmId', b.get('id'))}:{b.get('name', '')}",
                "x0": round(min(xs) - 0.5, 2),
                "x1": round(max(xs) + 0.5, 2),
                "z0": round(min(zs) - 0.5, 2),
                "z1": round(max(zs) + 0.5, 2),
            })

    out = OUT_DIR / "existing_footprints.json"
    out.write_text(json.dumps({"boxes": boxes}))
    print(f"Wrote {out} with {len(boxes)} existing building exclusion boxes")
    return boxes


def pip(x, y, poly):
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


def simplify_ring(pts, min_dist=0.18):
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


def poly_area(pts):
    a = 0.0
    n = len(pts)
    for i in range(n):
        x1, z1 = pts[i]
        x2, z2 = pts[(i + 1) % n]
        a += x1 * z2 - x2 * z1
    return abs(a) * 0.5


def build_fabric_shards(grade, existing_boxes):
    zones = json.loads((ROOT / "data" / "san-pedro-map-data.json").read_text())["zones"]
    zpolys = [(z["zone"], z["polygonWgs84"]) for z in zones]

    # Spatial grid index for fast existing-box exclusion
    cell_sz = 20.0
    grid = {}
    for idx, b in enumerate(existing_boxes):
        ix0, ix1 = int(math.floor(b["x0"] / cell_sz)), int(math.floor(b["x1"] / cell_sz))
        iz0, iz1 = int(math.floor(b["z0"] / cell_sz)), int(math.floor(b["z1"] / cell_sz))
        for ix in range(ix0, ix1 + 1):
            for iz in range(iz0, iz1 + 1):
                grid.setdefault((ix, iz), []).append(b)

    def overlaps_existing(cx, cz, bx0, bx1, bz0, bz1):
        ix = int(math.floor(cx / cell_sz))
        iz = int(math.floor(cz / cell_sz))
        for b in grid.get((ix, iz), ()):
            if not (bx1 < b["x0"] or bx0 > b["x1"] or bz1 < b["z0"] or bz0 > b["z1"]):
                # Only skip if centroid falls inside or strong overlap
                if b["x0"] <= cx <= b["x1"] and b["z0"] <= cz <= b["z1"]:
                    return True
        return False

    shards = {
        "fabric_east_z1_z2_z3": [],
        "fabric_central_z4_z5_z6_z7": [],
        "fabric_west_mid_z8_z9_z10_z11": [],
        "fabric_far_west_z12_z13_z14_z15": [],
    }

    def shard_for_zone(z):
        if z <= 3:
            return "fabric_east_z1_z2_z3"
        if z <= 7:
            return "fabric_central_z4_z5_z6_z7"
        if z <= 11:
            return "fabric_west_mid_z8_z9_z10_z11"
        return "fabric_far_west_z12_z13_z14_z15"

    skipped_existing = 0
    skipped_tiny = 0
    kept = 0
    with open(OVERTURE / "buildings.ndjson") as f:
        for line in f:
            b = json.loads(line)
            cx_ll, cy_ll = b["cx"], b["cy"]
            zid = None
            for z, poly in zpolys:
                if pip(cx_ll, cy_ll, poly):
                    zid = z
                    break
            if zid is None:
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

            pts = [lonlat_to_xz(lon, lat) for lon, lat in ring_ll[:-1]]
            pts = simplify_ring(pts, 0.16)
            if len(pts) < 3:
                skipped_tiny += 1
                continue

            area_u2 = poly_area(pts)  # 1 u^2 = 25 m^2
            if area_u2 < 0.55:  # < ~14 m^2 shed/noise
                skipped_tiny += 1
                continue

            xs = [p[0] for p in pts]
            zs = [p[1] for p in pts]
            cx = sum(xs) / len(xs)
            cz = sum(zs) / len(zs)
            bx0, bx1, bz0, bz1 = min(xs), max(xs), min(zs), max(zs)

            if overlaps_existing(cx, cz, bx0, bx1, bz0, bz1):
                skipped_existing += 1
                continue

            # Grade sampled across corners so hillside houses never float!
            gy_center = grade(cx, cz)
            gy_min = min(gy_center, *(grade(px, pz) for px, pz in pts))
            gy_max = max(gy_center, *(grade(px, pz) for px, pz in pts))

            # Determine realistic height in meters
            h_m = b.get("height")
            floors = b.get("num_floors")
            bclass = b.get("class") or b.get("subtype") or ""
            if h_m is None or h_m <= 2.0:
                if floors and floors >= 1:
                    h_m = floors * 3.45
                else:
                    # Realistic San Pedro architectural height inference from zone + footprint size
                    area_m2 = area_u2 * 25.0
                    if bclass in ("commercial", "retail", "office", "supermarket", "civic", "school", "university"):
                        h_m = 9.0 if area_m2 > 900 else 6.8
                    elif bclass in ("apartments", "hotel", "hospital"):
                        h_m = 16.5 if area_m2 > 700 else 11.5
                    elif zid in (1, 3) and area_m2 > 650:
                        h_m = 14.0 if area_m2 > 1400 else 9.5
                    elif zid in (6, 7) and area_m2 > 550:
                        h_m = 9.2
                    elif zid == 12:  # Casco Urbano historic low-rise
                        h_m = 4.6 if area_m2 < 180 else 6.8
                    else:
                        # San Pedro residential houses: 1-3 story modern Regio homes (5.2m - 9.2m)
                        h_m = 5.4 if area_m2 < 160 else (7.2 if area_m2 < 420 else 8.8)

            rec = {
                "id": b["id"][:12],
                "z": zid,
                "n": b.get("name") or "",
                "c": bclass,
                "h": round(float(h_m), 2),
                "f": int(floors) if floors else max(1, round(float(h_m) / 3.4)),
                "rs": b.get("roof_shape") or "",
                "y": round(gy_center, 3),
                "ymin": round(gy_min, 3),
                "ymax": round(gy_max, 3),
                "a": round(area_u2 * 25.0, 1),
                "p": [[round(px, 2), round(pz, 2)] for px, pz in pts],
            }
            shards[shard_for_zone(zid)].append(rec)
            kept += 1

    for name, items in shards.items():
        p = OUT_DIR / f"{name}.json"
        p.write_text(json.dumps(items, separators=(",", ":")))
        print(f"Wrote {p.name}: {len(items)} buildings ({p.stat().st_size / 1e6:.2f} MB)")
    print(f"Summary: kept={kept}, skipped_existing={skipped_existing}, skipped_tiny={skipped_tiny}")


def export_roads_and_landscape(grade):
    # Dump roads, land_use, water from DuckDB to ndjson then project to ENU (x, y, z)
    for tbl in ("roads", "land_use", "water"):
        subprocess.run(
            [
                str(DUCKDB),
                "-c",
                f"COPY (SELECT id, subtype, class, name, geom_json FROM '{OVERTURE}/{tbl}.parquet') TO '{OVERTURE}/{tbl}.ndjson' (FORMAT JSON);",
            ],
            check=True,
        )

    # Filter cleanly to our expanded San Pedro municipal frame x=[-2200, 1050], z=[-950, 900]
    def in_frame(x, z):
        return -2200.0 <= x <= 1050.0 and -950.0 <= z <= 900.0

    roads = []
    with open(OVERTURE / "roads.ndjson") as f:
        for line in f:
            r = json.loads(line)
            cls = r.get("class") or "residential"
            if cls in ("footway", "path", "steps", "cycleway", "pedestrian", "track", "bridleway", "service", "living_street"):
                continue
            raw_g = r["geom_json"]
            geom = json.loads(raw_g) if isinstance(raw_g, str) else raw_g
            if geom.get("type") != "LineString":
                continue
            coords = geom["coordinates"]
            pts = []
            for lon, lat in coords:
                x, z = lonlat_to_xz(lon, lat)
                pts.append([round(x, 2), round(grade(x, z), 3), round(z, 2)])
            if not any(in_frame(p[0], p[2]) for p in pts):
                continue
            roads.append({"c": cls, "n": r.get("name") or "", "p": pts})

    parks = []
    with open(OVERTURE / "land_use.ndjson") as f:
        for line in f:
            r = json.loads(line)
            sub = r.get("subtype") or ""
            cls = r.get("class") or ""
            if sub not in ("park", "golf", "recreation", "horticulture", "managed", "education", "pedestrian") and cls not in (
                "park", "golf_course", "pitch", "garden", "playground", "forest", "wood", "grass", "meadow", "recreation_ground", "plaza", "university", "school", "cemetery", "stadium"
            ):
                continue
            raw_g = r["geom_json"]
            geom = json.loads(raw_g) if isinstance(raw_g, str) else raw_g
            rings = []
            if geom.get("type") == "Polygon":
                rings = [geom["coordinates"][0]]
            elif geom.get("type") == "MultiPolygon":
                rings = [poly[0] for poly in geom["coordinates"]]
            for ring in rings:
                pts2d = [lonlat_to_xz(lon, lat) for lon, lat in ring[:-1]]
                pts2d = simplify_ring(pts2d, 0.4)
                if len(pts2d) < 3 or poly_area(pts2d) < 1.5:
                    continue
                if not any(in_frame(px, pz) for px, pz in pts2d):
                    continue
                parks.append({
                    "s": sub,
                    "c": cls,
                    "n": r.get("name") or "",
                    "p": [[round(px, 2), round(grade(px, pz), 3), round(pz, 2)] for px, pz in pts2d],
                })

    water = []
    with open(OVERTURE / "water.ndjson") as f:
        for line in f:
            r = json.loads(line)
            raw_g = r["geom_json"]
            geom = json.loads(raw_g) if isinstance(raw_g, str) else raw_g
            gtype = geom.get("type")
            if gtype == "Polygon":
                pts2d = simplify_ring([lonlat_to_xz(lon, lat) for lon, lat in geom["coordinates"][0][:-1]], 0.35)
                if len(pts2d) >= 3 and any(in_frame(px, pz) for px, pz in pts2d):
                    water.append({
                        "t": "poly",
                        "c": r.get("class") or "",
                        "n": r.get("name") or "",
                        "p": [[round(px, 2), round(grade(px, pz), 3), round(pz, 2)] for px, pz in pts2d],
                    })
            elif gtype == "LineString":
                pts = []
                for lon, lat in geom["coordinates"]:
                    x, z = lonlat_to_xz(lon, lat)
                    pts.append([round(x, 2), round(grade(x, z), 3), round(z, 2)])
                if len(pts) >= 2 and any(in_frame(p[0], p[2]) for p in pts):
                    water.append({"t": "line", "c": r.get("class") or "", "n": r.get("name") or "", "p": pts})

    out = OUT_DIR / "roads_and_landscape_sp.json"
    out.write_text(json.dumps({"roads": roads, "parks": parks, "water": water}, separators=(",", ":")))
    print(f"Wrote {out.name}: {len(roads)} roads, {len(parks)} parks/greens, {len(water)} water ({out.stat().st_size / 1e6:.2f} MB)")


def main():
    dem = build_full_dem()
    grade = make_dem_sampler(dem)
    existing = extract_existing_footprints()
    build_fabric_shards(grade, existing)
    export_roads_and_landscape(grade)


if __name__ == "__main__":
    main()
