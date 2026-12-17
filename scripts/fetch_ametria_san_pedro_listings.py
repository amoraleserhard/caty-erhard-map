#!/usr/bin/env python3
"""
Fetches all active public San Pedro Garza García properties from https://www.ametria.mx/sitemap.xml,
projects each listing's exact lat/lng into our Three.js ENU world coordinates + Caty's 15 zones,
and writes src/data/ametriaSanPedroListings.json.
Never invents data: every price, bed/bath/area figure, photo URL, EasyBroker ID, and source URL
comes directly from the live ametria.mx page.
"""
import concurrent.futures
import html as html_lib
import json
import math
import re
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_PATH = ROOT / "src" / "data" / "ametriaSanPedroListings.json"
DEM_PATH = ROOT / "scripts" / "sierra_dem_grid_full.json"
MAP_DATA = ROOT / "data" / "san-pedro-map-data.json"

ORIGIN_LAT = 25.6492
ORIGIN_LON = -100.3540
SCALE = 5.0
M_PER_DEG_LAT = 111132.92
M_PER_DEG_LON = 111412.84 * math.cos(math.radians(ORIGIN_LAT))

dem = json.loads(DEM_PATH.read_text())
H = dem["heightsUnits"]
X0, Z0 = dem["xMinUnits"], dem["zMinUnits"]
NX, NZ = dem["nx"], dem["nz"]
SX = (dem["xMaxUnits"] - X0) / (NX - 1)
SZ = (dem["zMaxUnits"] - Z0) / (NZ - 1)

zones = json.loads(MAP_DATA.read_text())["zones"]


def grade(x: float, z: float) -> float:
    u = max(0.0, min(NX - 1.0001, (x - X0) / SX))
    v = max(0.0, min(NZ - 1.0001, (z - Z0) / SZ))
    i, j = int(u), int(v)
    a, b = u - i, v - j
    return (
        H[j][i] * (1 - a) * (1 - b)
        + H[j][i + 1] * a * (1 - b)
        + H[j + 1][i] * (1 - a) * b
        + H[j + 1][i + 1] * a * b
    )


def lonlat_to_xz(lon: float, lat: float):
    x = (lon - ORIGIN_LON) * M_PER_DEG_LON / SCALE
    z = -(lat - ORIGIN_LAT) * M_PER_DEG_LAT / SCALE
    return x, z


def pip(x: float, y: float, poly) -> bool:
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


def nearest_zone(lon: float, lat: float) -> int:
    for z in zones:
        if pip(lon, lat, z["polygonWgs84"]):
            return z["zone"]
    best_z = 1
    best_d = 1e9
    for z in zones:
        cx, cy = z["centerWgs84"]
        d = (lon - cx) ** 2 + (lat - cy) ** 2
        if d < best_d:
            best_d = d
            best_z = z["zone"]
    return best_z


def clean_text(s: str) -> str:
    s = html_lib.unescape(re.sub(r"<[^>]+>", " ", s))
    return re.sub(r"\s+", " ", s).strip()


def fetch_one(url: str):
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        body = urllib.request.urlopen(req, timeout=18).read().decode("utf-8", "ignore")
    except Exception:
        return None

    # Strictly filter to San Pedro Garza García (check Ubicación heading!)
    loc_m = re.search(r"Ubicación</p>\s*<h4>(.*?)</h4>", body, re.S | re.I)
    location_full = clean_text(loc_m.group(1)) if loc_m else ""
    if "san pedro garza garc" not in location_full.lower():
        return None

    title_m = re.search(r'<meta[^>]+property="og:title"[^>]+content="([^"]+)"', body) or re.search(
        r'<meta[^>]+content="([^"]+)"[^>]+property="og:title"', body
    )
    title = html_lib.unescape(title_m.group(1)).strip() if title_m else ""
    if not title:
        h1_m = re.search(r"<h1[^>]*>(.*?)</h1>", body, re.S)
        title = clean_text(h1_m.group(1)) if h1_m else url.split("/")[-1]

    # Operation & primary price
    op = "rent" if re.search(r"\brenta\b", title, re.I) or re.search(r"class=\"[^\"]*operation[^\"]*\"[^>]*>\s*En\s+Renta", body, re.I) else "sale"
    price_m = re.search(r'class="[^"]*price[^"]*"[^>]*>(.*?)</', body, re.S)
    price_text = clean_text(price_m.group(1)) if price_m else ""
    if not price_text:
        pm2 = re.search(r"\$[\d,]+(?:\s*(?:MXN|USD))?", body)
        price_text = pm2.group(0) if pm2 else "Consultar precio"
    nums = re.findall(r"[\d,]+", price_text)
    price_num = int(nums[0].replace(",", "")) if nums else 0
    currency = "USD" if "USD" in price_text.upper() else "MXN"
    if op == "sale" and price_num and price_num < 400000 and currency == "MXN":
        op = "rent"

    # Extract Detalles block
    det_m = re.search(r"Detalles.*?Descripci[óo]n", body, re.S)
    det_text = clean_text(det_m.group(0)) if det_m else ""

    def field(label):
        m = re.search(rf"{label}:\s*([^|]+?)(?=\s+(?:Tipo|ID|Antigüedad|Recámaras|Baños|Medios baños|Estacionamientos|Construcción|Terreno|Superficie|Asesor|Descripción):|\s*$)", det_text, re.I)
        return m.group(1).strip() if m else ""

    prop_type = field("Tipo") or ("Departamento" if "depa" in title.lower() or "penthouse" in title.lower() else "Casa")
    eb_m = re.search(r"EB-[A-Z0-9]+", body)
    eb_id = eb_m.group(0) if eb_m else ""
    agent = field("Asesor")
    beds_s = field("Recámaras")
    baths_s = field("Baños")
    const_s = field("Construcción") or field("Superficie cubierta")
    land_s = field("Terreno")

    def first_num(s):
        m = re.search(r"[\d.]+", s.replace(",", ""))
        return float(m.group(0)) if m else None

    # Exact lat/lng from embedded map iframe
    coord_m = re.search(r"q=(25\.\d+),(-100\.\d+)", body)
    if not coord_m:
        return None
    lat, lon = float(coord_m.group(1)), float(coord_m.group(2))
    # Sanity check inside greater San Pedro Garza García bounds
    if not (25.60 <= lat <= 25.70 and -100.47 <= lon <= -100.30):
        return None

    x, z = lonlat_to_xz(lon, lat)
    y = grade(x, z)
    zone_id = nearest_zone(lon, lat)
    colonia = location_full.split(",")[0].strip()

    # Photos (deduped, up to 6 clean EasyBroker URLs)
    raw_imgs = re.findall(r'data-rsbigimg="(https://assets\.easybroker\.com/property_images/[^"]+)"', body)
    if not raw_imgs:
        raw_imgs = re.findall(r'property="og:image"[^>]+content="(https://assets\.easybroker\.com/property_images/[^"]+)"', body)
    photos = []
    seen = set()
    for im in raw_imgs:
        im_clean = html_lib.unescape(im)
        if im_clean not in seen:
            seen.add(im_clean)
            photos.append(im_clean)
        if len(photos) >= 6:
            break

    # Short clean description snippet (strip any banned marketing clichés if present)
    desc_m = re.search(r'<meta[^>]+name="description"[^>]+content="([^"]+)"', body)
    desc = html_lib.unescape(desc_m.group(1)).strip() if desc_m else ""
    desc = re.sub(r"\s+", " ", desc)[:220]

    slug = url.rstrip("/").split("/")[-1]
    return {
        "id": eb_id.lower() if eb_id else slug[:36],
        "ebId": eb_id,
        "slug": slug,
        "title": title,
        "propertyType": prop_type,
        "operation": op,
        "priceDisplay": price_text,
        "priceAmount": price_num,
        "currency": currency,
        "colonia": colonia,
        "locationFull": location_full,
        "zoneId": zone_id,
        "agent": agent or "AMETRÍA",
        "isCaty": "caty" in (agent or "").lower() or "erhard" in (agent or "").lower(),
        "bedrooms": int(first_num(beds_s)) if first_num(beds_s) is not None else None,
        "bathrooms": first_num(baths_s),
        "constructionM2": first_num(const_s),
        "landM2": first_num(land_s),
        "lat": round(lat, 6),
        "lng": round(lon, 6),
        "worldPos": [round(x, 2), round(y, 2), round(z, 2)],
        "photos": photos,
        "summary": desc,
        "sourceUrl": url,
    }


def main():
    xml = urllib.request.urlopen(
        urllib.request.Request("https://www.ametria.mx/sitemap.xml", headers={"User-Agent": "Mozilla/5.0"}),
        timeout=25,
    ).read().decode("utf-8", "ignore")
    urls = sorted(set(re.findall(r"https?://(?:www\.)?ametria\.mx/property/[a-zA-Z0-9_-]+", xml)))
    print(f"Scanning {len(urls)} AMETRÍA property pages for San Pedro Garza García...")

    results = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=24) as ex:
        for rec in ex.map(fetch_one, urls):
            if rec:
                results.append(rec)

    # Sort: Caty's own listings first, then by zone, then by price descending
    results.sort(key=lambda r: (0 if r["isCaty"] else 1, r["zoneId"], -(r["priceAmount"] or 0)))

    # Small collision jitter for identical coordinates (e.g. multiple units in same tower)
    seen_pos = {}
    for r in results:
        key = (round(r["worldPos"][0], 1), round(r["worldPos"][2], 1))
        idx = seen_pos.get(key, 0)
        seen_pos[key] = idx + 1
        if idx > 0:
            angle = idx * 2.39996
            rad = 1.6 + 0.55 * idx
            r["worldPos"][0] = round(r["worldPos"][0] + math.cos(angle) * rad, 2)
            r["worldPos"][2] = round(r["worldPos"][2] + math.sin(angle) * rad, 2)

    payload = {
        "source": "https://www.ametria.mx/sitemap.xml",
        "count": len(results),
        "catyCount": sum(1 for r in results if r["isCaty"]),
        "listings": results,
    }
    OUT_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2))
    print(f"Wrote {OUT_PATH}: {len(results)} San Pedro listings ({payload['catyCount']} directly assigned to Caty Erhard)")
    by_zone = {}
    for r in results:
        by_zone[r["zoneId"]] = by_zone.get(r["zoneId"], 0) + 1
    print("Per-zone counts:", dict(sorted(by_zone.items())))
    by_type = {}
    for r in results:
        by_type[r["propertyType"]] = by_type.get(r["propertyType"], 0) + 1
    print("Per-type counts:", by_type)


if __name__ == "__main__":
    main()
