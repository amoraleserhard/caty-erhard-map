#!/usr/bin/env python3
"""
Stitches a crisp 4K (3840x2160) Web Mercator Google Satellite aerial baseplate of
San Pedro Garza García using the licensed Google Map Tiles API (.env.local),
writes video/public/san-pedro-aerial-4k.jpg, and adds exact sub-meter `aerialPx`
coordinates (3840x2160) for all 15 zones, all 38 real OSM streets, and landmarks
into data/san-pedro-map-data.json.
"""
import concurrent.futures
import json
import math
import subprocess
import tempfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_PATH = ROOT / "data" / "san-pedro-map-data.json"
OUT_JPG = ROOT / "video" / "public" / "san-pedro-aerial-4k.jpg"
VERIFY_PNG = Path("/Users/atina/.t3/userdata/providers/antigravity/ac0a3dfd6dddb20962cecff6ee5fe65e19d3923be20e52c5ab52ff877f7e4c32/antigravity-acp/brain/105b27d1-2b43-4c6e-9c93-99509145a201/scratch/verify-aerial-4k-roads.png")

env = dict(
    line.split("=", 1)
    for line in (ROOT / ".env.local").read_text().splitlines()
    if "=" in line and not line.startswith("#")
)
API_KEY = env["VITE_GOOGLE_MAPS_API_KEY"].strip()

# Web Mercator zoom 15 covers San Pedro Garza García (~14km x 8km) at ~4.3 m/px -> ~3840x2160!
ZOOM = 15
TILE_SIZE = 256
# Bounding box of San Pedro Garza García + Sierra Madre backdrop (exact 16:9 tile grid: 15x9 tiles -> 3840x2304 cropped to 3840x2160)
# Center around (-100.376, 25.646)
def lonlat_to_world_px(lon, lat, z=ZOOM):
    n = 2 ** z
    x = (lon + 180.0) / 360.0 * n * TILE_SIZE
    lat_rad = math.radians(lat)
    y = (1.0 - math.log(math.tan(lat_rad) + 1.0 / math.cos(lat_rad)) / math.pi) / 2.0 * n * TILE_SIZE
    return x, y

def world_px_to_lonlat(wx, wy, z=ZOOM):
    n = 2 ** z
    lon = wx / (n * TILE_SIZE) * 360.0 - 180.0
    lat_rad = math.atan(math.sinh(math.pi * (1.0 - 2.0 * wy / (n * TILE_SIZE))))
    return lon, math.degrees(lat_rad)

# Choose tile bounds covering ALL 15 zones cleanly with generous margins for 16:9 and 9:16 zoom
cx_w, cy_w = lonlat_to_world_px(-100.374, 25.649, ZOOM)
OUT_W, OUT_H = 3840, 2160
ORIGIN_WX = cx_w - OUT_W / 2.0
ORIGIN_WY = cy_w - OUT_H / 2.0

TX_MIN = int(math.floor(ORIGIN_WX / TILE_SIZE))
TX_MAX = int(math.floor((ORIGIN_WX + OUT_W - 1) / TILE_SIZE))
TY_MIN = int(math.floor(ORIGIN_WY / TILE_SIZE))
TY_MAX = int(math.floor((ORIGIN_WY + OUT_H - 1) / TILE_SIZE))

def lonlat_to_aerial_px(lon, lat):
    wx, wy = lonlat_to_world_px(lon, lat, ZOOM)
    return [round(wx - ORIGIN_WX, 1), round(wy - ORIGIN_WY, 1)]

def world_xz_to_lonlat(wx, wz):
    ORIGIN_LAT = 25.6492
    ORIGIN_LON = -100.3540
    METERS_PER_DEG_LAT = 111132.92
    METERS_PER_DEG_LON = 111412.84 * math.cos(math.radians(ORIGIN_LAT))
    lon = ORIGIN_LON + (wx * 5.0) / METERS_PER_DEG_LON
    lat = ORIGIN_LAT + (-wz * 5.0) / METERS_PER_DEG_LAT
    return lon, lat

def create_session():
    req = urllib.request.Request(
        f"https://tile.googleapis.com/v1/createSession?key={API_KEY}",
        data=json.dumps({"mapType": "satellite", "language": "es-MX", "region": "MX"}).encode(),
        headers={"Content-Type": "application/json", "Referer": "http://127.0.0.1:5179/"},
    )
    with urllib.request.urlopen(req, timeout=15) as r:
        return json.loads(r.read().decode())["session"]

def fetch_tile(session, tx, ty, out_file):
    url = f"https://tile.googleapis.com/v1/2dtiles/{ZOOM}/{tx}/{ty}?session={session}&key={API_KEY}"
    req = urllib.request.Request(url, headers={"Referer": "http://127.0.0.1:5179/"})
    with urllib.request.urlopen(req, timeout=20) as r:
        out_file.write_bytes(r.read())

def main():
    session = create_session()
    OUT_JPG.parent.mkdir(parents=True, exist_ok=True)
    nx = TX_MAX - TX_MIN + 1
    ny = TY_MAX - TY_MIN + 1
    print(f"Downloading {nx}x{ny} = {nx*ny} satellite tiles at zoom {ZOOM}...")

    with tempfile.TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)
        tasks = []
        with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
            for ty in range(TY_MIN, TY_MAX + 1):
                for tx in range(TX_MIN, TX_MAX + 1):
                    out_tile = tmp_dir / f"t_{tx}_{ty}.jpg"
                    tasks.append(pool.submit(fetch_tile, session, tx, ty, out_tile))
            for fut in concurrent.futures.as_completed(tasks):
                fut.result()

        # Stitch tiles cleanly into 3840x2160 JPEG using macOS Swift CoreGraphics (zero Python Pillow needed!)
        offset_x = ORIGIN_WX - TX_MIN * TILE_SIZE
        offset_y = ORIGIN_WY - TY_MIN * TILE_SIZE
        swift_code = f"""
import Foundation
import AppKit

let outW = {OUT_W}, outH = {OUT_H}
let tileSize = {TILE_SIZE}
let txMin = {TX_MIN}, txMax = {TX_MAX}, tyMin = {TY_MIN}, tyMax = {TY_MAX}
let offX = {offset_x}, offY = {offset_y}
let tmpDir = "{tmp_dir}"
let outPath = "{OUT_JPG}"

let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: outW, pixelsHigh: outH, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.saveGraphicsState()
let ctx = NSGraphicsContext(bitmapImageRep: rep)!
NSGraphicsContext.current = ctx
let cg = ctx.cgContext

for ty in tyMin...tyMax {{
    for tx in txMin...txMax {{
        let path = "\\(tmpDir)/t_\\(tx)_\\(ty).jpg"
        guard let img = NSImage(contentsOfFile: path) else {{ continue }}
        let drawX = Double((tx - txMin) * tileSize) - offX
        let topY = Double((ty - tyMin) * tileSize) - offY
        // NSGraphicsContext origin is bottom-left
        let drawY = Double(outH) - topY - Double(tileSize)
        img.draw(in: NSRect(x: drawX, y: drawY, width: Double(tileSize), height: Double(tileSize)))
    }}
}}
NSGraphicsContext.restoreGraphicsState()
let jpg = rep.representation(using: .jpeg, properties: [.compressionFactor: 0.90])!
try! jpg.write(to: URL(fileURLWithPath: outPath))
print("Stitched 4K aerial JPEG:", outPath, jpg.count, "bytes")
"""
        subprocess.run(["swift", "-"], input=swift_code, text=True, check=True)

    # Project all 15 zones, all 38 real OSM streets, and all 15 landmarks into exact 3840x2160 aerialPx!
    data = json.loads(DATA_PATH.read_text())
    data["meta"]["aerialSizePx"] = [OUT_W, OUT_H]
    data["meta"]["aerialBoundsWgs84"] = {
        "northWest": list(world_px_to_lonlat(ORIGIN_WX, ORIGIN_WY, ZOOM)),
        "southEast": list(world_px_to_lonlat(ORIGIN_WX + OUT_W, ORIGIN_WY + OUT_H, ZOOM)),
    }

    for z in data["zones"]:
        poly_a = [lonlat_to_aerial_px(lon, lat) for lon, lat in z["polygonWgs84"]]
        z["polygonAerialPx"] = poly_a
        z["centerAerialPx"] = lonlat_to_aerial_px(z["centerWgs84"][0], z["centerWgs84"][1])
        xs = [p[0] for p in poly_a]
        ys = [p[1] for p in poly_a]
        z["bboxAerialPx"] = {
            "minX": min(xs), "minY": min(ys), "maxX": max(xs), "maxY": max(ys),
            "width": round(max(xs) - min(xs), 1), "height": round(max(ys) - min(ys), 1),
        }

    for s in data["streets"]:
        # Use our newly matched real OSM pathWorld (converted back to exact lon/lat -> 4K aerial pixel!)
        chains_3d = s.get("pathsWorld3D") or []
        chains_aerial = []
        for ch in chains_3d:
            pts = []
            for pt in ch:
                lon, lat = world_xz_to_lonlat(pt[0], pt[2])
                pts.append(lonlat_to_aerial_px(lon, lat))
            if len(pts) >= 2:
                chains_aerial.append(pts)
        s["pathsAerialPx"] = chains_aerial
        s["pathAerialPx"] = chains_aerial[0] if chains_aerial else [lonlat_to_aerial_px(lon, lat) for lon, lat in s["pathWgs84"]]

    for lm in data["landmarks"]:
        lm["aerialPx"] = lonlat_to_aerial_px(lm["lon"], lm["lat"])

    DATA_PATH.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
    print("Updated data/san-pedro-map-data.json with exact 4K aerialPx coordinates!")

    # Render a quick verification overlay PNG at 1920x1080 showing real OSM roads on the 4K aerial!
    verify_swift = f"""
import Foundation
import AppKit

let bg = NSImage(contentsOfFile: "{OUT_JPG}")!
let jsonData = try! Data(contentsOf: URL(fileURLWithPath: "{DATA_PATH}"))
let root = try! JSONSerialization.jsonObject(with: jsonData) as! [String: Any]
let zones = root["zones"] as! [[String: Any]]
let streets = root["streets"] as! [[String: Any]]

let w = 1920, h = 1080
let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: w, pixelsHigh: h, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.saveGraphicsState()
let ctx = NSGraphicsContext(bitmapImageRep: rep)!
NSGraphicsContext.current = ctx
let cg = ctx.cgContext
bg.draw(in: NSRect(x: 0, y: 0, width: w, height: h))

func pt(_ p: [Double]) -> CGPoint {{ CGPoint(x: p[0] * 0.5, y: Double(h) - p[1] * 0.5) }}

cg.setStrokeColor(NSColor.cyan.withAlphaComponent(0.75).cgColor)
cg.setLineWidth(2.0)
for z in zones {{
    let poly = z["polygonAerialPx"] as! [[Double]]
    for (i, p) in poly.enumerated() {{
        if i == 0 {{ cg.move(to: pt(p)) }} else {{ cg.addLine(to: pt(p)) }}
    }}
    cg.closePath()
    cg.strokePath()
}}

cg.setStrokeColor(NSColor.yellow.withAlphaComponent(0.9).cgColor)
cg.setLineWidth(2.2)
for s in streets {{
    let chains = s["pathsAerialPx"] as! [[[Double]]]
    for ch in chains {{
        for (i, p) in ch.enumerated() {{
            if i == 0 {{ cg.move(to: pt(p)) }} else {{ cg.addLine(to: pt(p)) }}
        }}
        cg.strokePath()
    }}
}}
NSGraphicsContext.restoreGraphicsState()
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: "{VERIFY_PNG}"))
print("Wrote verification overlay:", "{VERIFY_PNG}")
"""
    subprocess.run(["swift", "-"], input=verify_swift, text=True, check=True)

if __name__ == "__main__":
    main()
