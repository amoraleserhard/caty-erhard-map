#!/usr/bin/env python3
"""
Fetches ALL real OpenStreetMap building polygons (exact 1-meter lat/lon footprints)
for towers (>= 4 levels or height >= 14m) and named malls/hospitals/hotels/clubs/landmarks
across all of San Pedro Garza García, and converts them into our exact Three.js ENU
coordinate system (origin 25.6492, -100.3540, 5 m/unit) + DEM ground elevation.
"""
import json
import math
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEM_PATH = ROOT / "scripts" / "sierra_dem_grid.json"
OUT_RAW = ROOT / "scripts" / "osm_san_pedro_buildings_raw.json"
OUT_CLEAN = ROOT / "scripts" / "san_pedro_2026_buildings_osm.json"

ORIGIN_LAT = 25.6492
ORIGIN_LON = -100.3540
SCALE_M_PER_UNIT = 5.0
METERS_PER_DEG_LAT = 111132.92
METERS_PER_DEG_LON = 111412.84 * math.cos(math.radians(ORIGIN_LAT))

dem = json.loads(DEM_PATH.read_text())
H = dem["heightsUnits"]
X0, Z0 = dem["xMinUnits"], dem["zMinUnits"]
NX, NY = dem["nx"], dem.get("ny", dem.get("nz", len(H)))
STEP_X = (dem["xMaxUnits"] - X0) / (NX - 1)
STEP_Z = (dem["zMaxUnits"] - Z0) / (NY - 1)


def grade(x, z):
    u = max(0.0, min(NX - 1.001, (x - X0) / STEP_X))
    v = max(0.0, min(NY - 1.001, (z - Z0) / STEP_Z))
    i, j = int(u), int(v)
    a, b = u - i, v - j
    return float(
        H[j][i] * (1 - a) * (1 - b)
        + H[j][i + 1] * a * (1 - b)
        + H[j + 1][i] * (1 - a) * b
        + H[j + 1][i + 1] * a * b
    )


def lonlat_to_xz(lon, lat):
    east_m = (lon - ORIGIN_LON) * METERS_PER_DEG_LON
    north_m = (lat - ORIGIN_LAT) * METERS_PER_DEG_LAT
    return [round(east_m / SCALE_M_PER_UNIT, 2), round(-north_m / SCALE_M_PER_UNIT, 2)]


def fetch_osm_buildings():
    if OUT_RAW.exists():
        return json.loads(OUT_RAW.read_text())
    bbox = "25.622,-100.440,25.675,-100.315"
    query = f"""
    [out:json][timeout:45];
    (
      way["building"]["building:levels"]({bbox});
      way["building"]["height"]({bbox});
      way["building"]["name"]({bbox});
      way["building"~"^(commercial|retail|hotel|hospital|office|apartments|university|church|cathedral)$"]({bbox});
      relation["building"]["name"]({bbox});
    );
    out body;
    >;
    out skel qt;
    """
    mirrors = [
        "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
        "https://overpass-api.de/api/interpreter",
        "https://overpass.kumi.systems/api/interpreter",
    ]
    last_err = None
    for url in mirrors:
        try:
            print("Querying Overpass:", url)
            req = urllib.request.Request(
                url,
                data=urllib.parse.urlencode({"data": query}).encode("utf-8"),
                headers={"User-Agent": "caty-erhard-map/1.0"},
            )
            with urllib.request.urlopen(req, timeout=50) as r:
                data = json.loads(r.read().decode("utf-8"))
            OUT_RAW.write_text(json.dumps(data))
            print(f"Cached {len(data.get('elements', []))} OSM elements")
            return data
        except Exception as e:
            print("Mirror failed:", url, e)
            last_err = e
    raise last_err


def parse_float(val):
    if val is None:
        return None
    s = str(val).strip().lower().replace("m", "").replace(",", ".").split()[0]
    try:
        return float(s)
    except Exception:
        return None


def poly_area(pts):
    a = 0.0
    for i in range(len(pts)):
        x1, z1 = pts[i]
        x2, z2 = pts[(i + 1) % len(pts)]
        a += x1 * z2 - x2 * z1
    return abs(a) * 0.5


def main():
    raw = fetch_osm_buildings()
    nodes = {el["id"]: (el["lon"], el["lat"]) for el in raw.get("elements", []) if el["type"] == "node"}
    buildings = []
    for el in raw.get("elements", []):
        if el["type"] != "way":
            continue
        tags = el.get("tags", {})
        if "building" not in tags:
            continue
        nd = el.get("nodes", [])
        coords_ll = [nodes[n] for n in nd if n in nodes]
        if len(coords_ll) < 4:
            continue
        if coords_ll[0] == coords_ll[-1]:
            coords_ll = coords_ll[:-1]
        fp_xz = [lonlat_to_xz(lon, lat) for lon, lat in coords_ll]
        area_u2 = poly_area(fp_xz)
        area_m2 = area_u2 * (SCALE_M_PER_UNIT ** 2)
        if area_m2 < 120:
            continue

        levels = parse_float(tags.get("building:levels"))
        height_m = parse_float(tags.get("height"))
        name = tags.get("name", "").strip()
        btype = tags.get("building", "yes")

        # Keep notable towers (>= 4 floors or >= 15m), named buildings, or large commercial/hospital/hotel footprints
        is_significant = (
            (levels is not None and levels >= 4)
            or (height_m is not None and height_m >= 15)
            or bool(name)
            or (btype in {"hotel", "hospital", "retail", "commercial", "office", "apartments", "university"} and area_m2 >= 900)
        )
        if not is_significant:
            continue

        cx = sum(p[0] for p in fp_xz) / len(fp_xz)
        cz = sum(p[1] for p in fp_xz) / len(fp_xz)
        clat = sum(p[1] for p in coords_ll) / len(coords_ll)
        clon = sum(p[0] for p in coords_ll) / len(coords_ll)
        gy = grade(cx, cz)

        est_height_m = height_m if height_m else ((levels * 3.6) if levels else (14.0 if area_m2 > 2000 else 10.0))

        # Assign district bucket
        if cx > 185:
            district = "valle-oriente"
        elif -110 <= cx <= 185 and cz >= -75:
            district = "campestre-arboleda"
        elif -520 <= cx < 185 and cz < -75:
            district = "del-valle-centrito"
        elif cx < -520:
            district = "valle-poniente"
        else:
            district = "del-valle-centrito"

        buildings.append({
            "osmId": el["id"],
            "name": name,
            "type": btype,
            "district": district,
            "levels": levels,
            "heightM": round(est_height_m, 1),
            "areaM2": round(area_m2, 1),
            "centerWgs84": [round(clon, 6), round(clat, 6)],
            "centerXZ": [round(cx, 2), round(cz, 2)],
            "groundY": round(gy, 2),
            "footprintXZ": fp_xz,
        })

    # Sort by importance (tallest & named first)
    buildings.sort(key=lambda b: (b["heightM"] * 2 + (40 if b["name"] else 0) + min(40, b["areaM2"] / 200)), reverse=True)
    OUT_CLEAN.write_text(json.dumps({
        "origin": [ORIGIN_LAT, ORIGIN_LON],
        "scaleMetersPerUnit": SCALE_M_PER_UNIT,
        "count": len(buildings),
        "buildings": buildings,
    }, ensure_ascii=False, indent=2) + "\n")

    by_dist = {}
    for b in buildings:
        by_dist[b["district"]] = by_dist.get(b["district"], 0) + 1
    print(f"Extracted {len(buildings)} pinpoint-exact OSM buildings across San Pedro:", by_dist)
    print("Top 35 named/tallest buildings:")
    for b in buildings[:35]:
        print(f"  [{b['district']:18s}] {b['name'] or '(unnamed ' + b['type'] + ')':36s} h={b['heightM']:5.1f}m lvl={str(b['levels']):4s} area={b['areaM2']:7.0f}m² xz={b['centerXZ']}")


if __name__ == "__main__":
    main()
