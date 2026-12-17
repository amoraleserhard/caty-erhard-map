#!/usr/bin/env python3
"""
Fetches real OpenStreetMap road geometries for San Pedro Garza García's 38 major avenues,
drapes both the 15 zone boundaries and all 38 real road centerlines onto the San Pedro DEM
(scripts/sierra_dem_grid.json), and writes enriched 3D ground-glued coordinates into
data/san-pedro-map-data.json.
"""
import json
import math
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_PATH = ROOT / "data" / "san-pedro-map-data.json"
DEM_PATH = ROOT / "scripts" / "sierra_dem_grid.json"
OSM_CACHE = ROOT / "scripts" / "osm_san_pedro_roads_38.json"

ORIGIN_LAT = 25.6492
ORIGIN_LON = -100.3540
SCALE_M_PER_UNIT = 5.0
METERS_PER_DEG_LAT = 111132.92
METERS_PER_DEG_LON = 111412.84 * math.cos(math.radians(ORIGIN_LAT))

# Load DEM for exact elevation draping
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
    h00 = H[j][i]
    h10 = H[j][i + 1]
    h01 = H[j + 1][i]
    h11 = H[j + 1][i + 1]
    return float(h00 * (1 - a) * (1 - b) + h10 * a * (1 - b) + h01 * (1 - a) * b + h11 * a * b)


def wgs84_to_world_xz(lon, lat):
    east_m = (lon - ORIGIN_LON) * METERS_PER_DEG_LON
    north_m = (lat - ORIGIN_LAT) * METERS_PER_DEG_LAT
    return [round(east_m / SCALE_M_PER_UNIT, 2), round(-north_m / SCALE_M_PER_UNIT, 2)]


def densify_and_drape_ring(ring_xz, max_seg_units=16.0, lift=0.65):
    pts = []
    n = len(ring_xz)
    for i in range(n):
        x1, z1 = ring_xz[i]
        x2, z2 = ring_xz[(i + 1) % n]
        dist = math.hypot(x2 - x1, z2 - z1)
        steps = max(1, int(math.ceil(dist / max_seg_units)))
        for s in range(steps):
            t = s / steps
            x = x1 + (x2 - x1) * t
            z = z1 + (z2 - z1) * t
            y = grade(x, z) + lift
            pts.append([round(x, 2), round(y, 2), round(z, 2)])
    return pts


def drape_polyline_xz(line_xz, max_seg_units=12.0, lift=0.85):
    if len(line_xz) < 2:
        return []
    pts = []
    for i in range(len(line_xz) - 1):
        x1, z1 = line_xz[i]
        x2, z2 = line_xz[i + 1]
        dist = math.hypot(x2 - x1, z2 - z1)
        steps = max(1, int(math.ceil(dist / max_seg_units)))
        for s in range(steps):
            t = s / steps
            x = x1 + (x2 - x1) * t
            z = z1 + (z2 - z1) * t
            pts.append([round(x, 2), round(grade(x, z) + lift, 2), round(z, 2)])
    lx, lz = line_xz[-1]
    pts.append([round(lx, 2), round(grade(lx, lz) + lift, 2), round(lz, 2)])
    return pts


def fetch_osm_roads():
    if OSM_CACHE.exists():
        print("Using cached OSM roads:", OSM_CACHE)
        return json.loads(OSM_CACHE.read_text())
    # Bounding box covering all of San Pedro Garza García + Valle Oriente + Valle Poniente
    bbox = "25.615,-100.445,25.685,-100.310"
    query = f"""
    [out:json][timeout:30];
    (
      way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential)$"]["name"~"(Lázaro|Lazaro|Garza|Fundadores|Real San|Vasconcelos|Alejandr|San Agustín|San Agustin|Colorines|Alfonso Reyes|Margáin|Margain|San Ángel|San Angel|Chipinque|Gómez Morín|Gomez Morin|Jerónimo|Jeronimo|Bosques del Valle|Fuentes del Valle|Calzada|Mauricio|Humberto Lobo|Lomas del Valle|Santa Bárbara|Santa Barbara|Genaro|2 de Abril|Corregidora|Ayala|Arizpe|Morones Prieto|Jiménez|Jimenez|Saltillo|Rosario|Conquistadores|Diego Rivera|Batallón|Batallon|Calderón|Calderon|Francisco Villa|García Leal|Garcia Leal|Clouthier)",i]({bbox});
    );
    out body;
    >;
    out skel qt;
    """
    mirrors = [
        "https://overpass.kumi.systems/api/interpreter",
        "https://overpass-api.de/api/interpreter",
        "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    ]
    last_err = None
    for url in mirrors:
        try:
            req = urllib.request.Request(
                url,
                data=urllib.parse.urlencode({"data": query}).encode("utf-8"),
                headers={"User-Agent": "caty-erhard-map/1.0"},
            )
            print("Querying Overpass mirror:", url)
            with urllib.request.urlopen(req, timeout=35) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            OSM_CACHE.write_text(json.dumps(data))
            print(f"Cached {len(data.get('elements', []))} OSM elements to {OSM_CACHE}")
            return data
        except Exception as e:
            print(f"Mirror failed ({url}): {e}")
            last_err = e
    raise last_err


# Street number -> search regex substrings matching real OSM `name` tags in San Pedro
STREET_OSM_MATCHERS = {
    1: ["lázaro cárdenas", "lazaro cardenas"],
    2: ["eugenio garza lagüera", "garza lagüera", "garza laguera", "fundadores"],
    3: ["real san agustín", "real san agustin"],
    4: ["josé vasconcelos", "jose vasconcelos", "vasconcelos"],
    5: ["alejandría", "alejandria"],
    6: ["antiguo camino a san agustín", "antiguo camino san agustín", "antiguo camino a san agustin"],
    7: ["jardines de san agustín", "jardines de san agustin", "antiguo camino a san agustín"],
    8: ["colorines"],
    9: ["alfonso reyes"],
    10: ["ricardo margáin", "ricardo margain"],
    11: ["roberto garza sada"],
    12: ["valle de san ángel", "valle de san angel", "chipinque"],
    13: ["gómez morín", "gomez morin"],
    14: ["jerónimo siller", "jeronimo siller"],
    15: ["bosques del valle"],
    16: ["fuentes del valle"],
    17: ["calzada san pedro", "mauricio fernández", "mauricio fernandez"],
    18: ["calzada del valle"],
    19: ["humberto lobo"],
    20: ["lomas del valle"],
    21: ["santa bárbara", "santa barbara"],
    22: ["genaro garza garcía", "genaro garza garcia"],
    23: ["2 de abril"],
    24: ["corregidora"],
    25: ["ayala"],
    26: ["arizpe"],
    27: ["morones prieto"],
    28: ["jiménez", "jimenez"],
    29: ["saltillo", "autopista monterrey"],
    30: ["del rosario"],
    31: ["conquistadores"],
    32: ["diego rivera"],
    33: ["san ángel", "san angel"],
    34: ["batallón de san patricio", "batallon de san patricio"],
    35: ["josé calderón", "jose calderon"],
    36: ["francisco villa"],
    37: ["enrique garcía leal", "enrique garcia leal"],
    38: ["manuel j. clouthier", "clouthier"],
}


def stitch_ways(way_polylines, max_join_dist=18.0):
    """Merge connected/nearby OSM way segments into clean continuous polylines, removing duplicate carriageways."""
    if not way_polylines:
        return []
    # Keep longest continuous chains by greedy endpoint chaining
    segs = [list(w) for w in way_polylines if len(w) >= 2]
    chains = []
    used = [False] * len(segs)

    def dist(a, b):
        return math.hypot(a[0] - b[0], a[1] - b[1])

    for i in range(len(segs)):
        if used[i]:
            continue
        used[i] = True
        chain = list(segs[i])
        changed = True
        while changed:
            changed = False
            best_j = -1
            best_d = max_join_dist
            best_mode = None
            for j in range(len(segs)):
                if used[j]:
                    continue
                s = segs[j]
                d_ee = dist(chain[-1], s[0])
                d_er = dist(chain[-1], s[-1])
                d_ss = dist(chain[0], s[-1])
                d_sr = dist(chain[0], s[0])
                for d, mode in [(d_ee, "append"), (d_er, "append_rev"), (d_ss, "prepend"), (d_sr, "prepend_rev")]:
                    if d < best_d:
                        best_d = d
                        best_j = j
                        best_mode = mode
            if best_j >= 0:
                used[best_j] = True
                s = segs[best_j]
                if best_mode == "append":
                    chain.extend(s[1:])
                elif best_mode == "append_rev":
                    chain.extend(list(reversed(s))[1:])
                elif best_mode == "prepend":
                    chain = s[:-1] + chain
                elif best_mode == "prepend_rev":
                    chain = list(reversed(s))[:-1] + chain
                changed = True
        chains.append(chain)

    # Sort chains by total length descending and keep primary chain(s) that aren't parallel duplicates
    def length(c):
        return sum(dist(c[k], c[k + 1]) for k in range(len(c) - 1))

    chains.sort(key=length, reverse=True)
    kept = []
    for c in chains:
        if length(c) < 12.0 and kept:
            continue
        # Skip parallel opposite carriageway if its midpoint is within 14 units (~70m) of an already kept chain
        mid = c[len(c) // 2]
        is_dup = False
        for k in kept:
            if any(dist(mid, p) < 14.0 for p in k[:: max(1, len(k) // 16)]):
                is_dup = True
                break
        if not is_dup:
            kept.append(c)
        if len(kept) >= 2:
            break
    return kept


def simplify_rdp(pts, eps=1.4):
    if len(pts) <= 2:
        return pts
    x1, y1 = pts[0]
    x2, y2 = pts[-1]
    dx, dy = x2 - x1, y2 - y1
    denom = math.hypot(dx, dy)
    max_d = -1.0
    idx = 0
    for i in range(1, len(pts) - 1):
        px, py = pts[i]
        if denom < 1e-6:
            d = math.hypot(px - x1, py - y1)
        else:
            d = abs(dy * px - dx * py + x2 * y1 - y2 * x1) / denom
        if d > max_d:
            max_d = d
            idx = i
    if max_d > eps:
        left = simplify_rdp(pts[: idx + 1], eps)
        right = simplify_rdp(pts[idx:], eps)
        return left[:-1] + right
    return [pts[0], pts[-1]]


def main():
    osm = fetch_osm_roads()
    nodes = {}
    ways = []
    for el in osm.get("elements", []):
        if el["type"] == "node":
            nodes[el["id"]] = (el["lon"], el["lat"])
        elif el["type"] == "way":
            ways.append(el)

    data = json.loads(DATA_PATH.read_text())

    # 1. Terrain-drape all 15 zone polygons
    for z in data["zones"]:
        z["polygonWorld3D"] = densify_and_drape_ring(z["polygonWorld"], max_seg_units=16.0, lift=0.55)
        cx, cz = z["centerWorld"]
        z["centerWorld3D"] = [cx, round(grade(cx, cz) + 4.5, 2), cz]

    # 2. Match real OSM centerlines for each of the 38 streets (clipped within San Pedro bounds)
    matched_count = 0
    for s in data["streets"]:
        num = s["number"]
        patterns = STREET_OSM_MATCHERS.get(num, [])
        # Approximate bounding corridor from our traced pathWorld so we don't grab an unrelated road in Monterrey
        ref_pts = s["pathWorld"]
        min_x = min(p[0] for p in ref_pts) - 90
        max_x = max(p[0] for p in ref_pts) + 90
        min_z = min(p[1] for p in ref_pts) - 90
        max_z = max(p[1] for p in ref_pts) + 90

        matched_ways = []
        for w in ways:
            name = w.get("tags", {}).get("name", "").lower()
            if not name:
                continue
            if not any(pat in name for pat in patterns):
                continue
            # Skip tunnels/underpasses as separate overlays? Keep geometry, just filter spatial corridor
            coords = []
            for nid in w.get("nodes", []):
                if nid in nodes:
                    lon, lat = nodes[nid]
                    wx, wz = wgs84_to_world_xz(lon, lat)
                    coords.append([wx, wz])
            if len(coords) < 2:
                continue
            # Check if at least half of vertices lie near this street's corridor
            in_box = sum(1 for x, z in coords if min_x <= x <= max_x and min_z <= z <= max_z)
            if in_box >= max(2, len(coords) * 0.45):
                matched_ways.append(coords)

        chains = stitch_ways(matched_ways)
        if chains:
            matched_count += 1
            # Simplify & terrain-drape each real OSM chain
            primary = simplify_rdp(chains[0], eps=1.2)
            s["osmMatched"] = True
            s["pathWorld"] = [[round(x, 2), round(z, 2)] for x, z in primary]
            s["pathsWorld3D"] = [drape_polyline_xz(simplify_rdp(c, eps=1.2), max_seg_units=12.0, lift=0.85) for c in chains]
            s["pathWorld3D"] = s["pathsWorld3D"][0]
        else:
            s["osmMatched"] = False
            s["pathsWorld3D"] = [drape_polyline_xz(s["pathWorld"], max_seg_units=12.0, lift=0.85)]
            s["pathWorld3D"] = s["pathsWorld3D"][0]
        print(f"  Street #{num:02d} ({s['name'][:34]:34s}): osm={'YES' if s['osmMatched'] else 'fallback'} ({len(s['pathWorld3D'])} draped pts)")

    # 3. Also ground every landmark elevation cleanly onto DEM
    for lm in data["landmarks"]:
        wx, _, wz = lm["worldPosition"]
        gy = grade(wx, wz)
        lm["groundY"] = round(gy, 2)
        lm["worldPosition"] = [wx, round(gy + lm["elevationUnits"], 2), wz]

    DATA_PATH.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
    print(f"Updated {DATA_PATH}: {matched_count}/38 streets matched real OpenStreetMap centerlines & draped to DEM!")


if __name__ == "__main__":
    main()
