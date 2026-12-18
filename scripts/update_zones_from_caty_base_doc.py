#!/usr/bin/env python3
"""
Updates the 15 San Pedro zone polygons, interior visual centers, colors, and
street memberships in data/san-pedro-map-data.json from Caty Erhard's base
document photos:
  - source/caty-deck/caty-feedback/caty-mapa-zonas-numeradas-1.jpg (all 15 zones)
  - source/caty-deck/caty-feedback/caty-zona-10-detalle.jpg (Zone 10 detail)
  - source/caty-deck/caty-feedback/caty-zona-10-trazo.jpg (Zone 10 exact trace)

All polygons are digitized directly in 4K Web Mercator aerial coordinates
(3840x2160 matching video/public/san-pedro-aerial-4k.jpg and
scripts/build_4k_aerial_plate.py), converted exactly to WGS84, world XZ
(5 m/unit around 25.6492, -100.3540), legacy 1440x810 slidePx, and draped
onto the San Pedro DEM (scripts/sierra_dem_grid_full.json).
"""
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_PATH = ROOT / "data" / "san-pedro-map-data.json"
DEM_PATH = ROOT / "scripts" / "sierra_dem_grid_full.json"

# Exact Web Mercator projection parameters matching scripts/build_4k_aerial_plate.py
ZOOM = 15
TILE_SIZE = 256
OUT_W, OUT_H = 3840, 2160
ORIGIN_LAT = 25.6492
ORIGIN_LON = -100.3540
SCALE_M_PER_UNIT = 5.0
METERS_PER_DEG_LAT = 111132.92
METERS_PER_DEG_LON = 111412.84 * math.cos(math.radians(ORIGIN_LAT))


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


CX_W, CY_W = lonlat_to_world_px(-100.374, 25.649, ZOOM)
ORIGIN_WX = CX_W - OUT_W / 2.0
ORIGIN_WY = CY_W - OUT_H / 2.0


def aerial_px_to_wgs84(ax, ay):
    lon, lat = world_px_to_lonlat(ORIGIN_WX + ax, ORIGIN_WY + ay, ZOOM)
    return [round(lon, 6), round(lat, 6)]


def wgs84_to_world_xz(lon, lat):
    east_m = (lon - ORIGIN_LON) * METERS_PER_DEG_LON
    north_m = (lat - ORIGIN_LAT) * METERS_PER_DEG_LAT
    return [round(east_m / SCALE_M_PER_UNIT, 2), round(-north_m / SCALE_M_PER_UNIT, 2)]


# Legacy Slide 5/6 affine (for polygonPx / centerPx / bboxPx backwards compatibility)
CONTROL_POINTS = [
    (963, 344, 25.653423, -100.352638),
    (974, 469, 25.642237, -100.352835),
    (917, 353, 25.652749, -100.358333),
    (902, 471, 25.640016, -100.361788),
    (813, 321, 25.656600, -100.369400),
    (1078, 307, 25.654314, -100.338601),
    (696, 303, 25.659400, -100.382200),
    (818, 236, 25.664800, -100.368800),
]


def solve3(A, B):
    M = [row[:] + [B[i]] for i, row in enumerate(A)]
    for i in range(3):
        piv = M[i][i]
        for j in range(i, 4):
            M[i][j] /= piv
        for k in range(3):
            if k != i:
                f = M[k][i]
                for j in range(i, 4):
                    M[k][j] -= f * M[i][j]
    return [M[i][3] for i in range(3)]


def fit_affine(xs, ys, zs):
    A = [[0.0] * 3 for _ in range(3)]
    B = [0.0] * 3
    for x, y, z in zip(xs, ys, zs):
        v = [float(x), float(y), 1.0]
        for i in range(3):
            B[i] += v[i] * z
            for j in range(3):
                A[i][j] += v[i] * v[j]
    return solve3(A, B)


CLON = fit_affine([p[0] for p in CONTROL_POINTS], [p[1] for p in CONTROL_POINTS], [p[3] for p in CONTROL_POINTS])
CLAT = fit_affine([p[0] for p in CONTROL_POINTS], [p[1] for p in CONTROL_POINTS], [p[2] for p in CONTROL_POINTS])
DET = CLON[0] * CLAT[1] - CLON[1] * CLAT[0]


def wgs84_to_slide_px(lon, lat):
    dl = lon - CLON[2]
    da = lat - CLAT[2]
    px = (CLAT[1] * dl - CLON[1] * da) / DET
    py = (-CLAT[0] * dl + CLON[0] * da) / DET
    return [round(px, 1), round(py, 1)]


# Load DEM for exact elevation draping
dem = json.loads(DEM_PATH.read_text())
H = dem["heightsUnits"]
X0, Z0 = dem["xMinUnits"], dem["zMinUnits"]
NX, NZ = dem["nx"], dem.get("nz", dem.get("ny", len(H)))
STEP_X = (dem["xMaxUnits"] - X0) / (NX - 1)
STEP_Z = (dem["zMaxUnits"] - Z0) / (NZ - 1)


def grade(x, z):
    u = max(0.0, min(NX - 1.001, (x - X0) / STEP_X))
    v = max(0.0, min(NZ - 1.001, (z - Z0) / STEP_Z))
    i, j = int(u), int(v)
    a, b = u - i, v - j
    h00 = H[j][i]
    h10 = H[j][i + 1]
    h01 = H[j + 1][i]
    h11 = H[j + 1][i + 1]
    return float(h00 * (1 - a) * (1 - b) + h10 * a * (1 - b) + h01 * (1 - a) * b + h11 * a * b)


def densify_and_drape_ring(ring_xz, max_seg_units=16.0, lift=0.55):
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


def pt_in_poly(x, y, poly):
    inside = False
    n = len(poly)
    for i in range(n):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % n]
        if (y1 > y) != (y2 > y) and x < x1 + (x2 - x1) * (y - y1) / (y2 - y1):
            inside = not inside
    return inside


def dist_pt_seg(px, py, x1, y1, x2, y2):
    dx, dy = x2 - x1, y2 - y1
    l2 = dx * dx + dy * dy
    t = 0.0 if l2 == 0 else max(0.0, min(1.0, ((px - x1) * dx + (py - y1) * dy) / l2))
    return math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))


def dist_pt_poly_edge(px, py, poly):
    return min(
        dist_pt_seg(px, py, poly[i][0], poly[i][1], poly[(i + 1) % len(poly)][0], poly[(i + 1) % len(poly)][1])
        for i in range(len(poly))
    )


def interior_visual_center(poly_aerial, avoid_world_pts=()):
    """Find a clean visual center guaranteed strictly inside the polygon (even concave L-shapes)
    and clear of roundabouts."""
    xs = [p[0] for p in poly_aerial]
    ys = [p[1] for p in poly_aerial]
    min_x, max_x = min(xs), max(xs)
    min_y, max_y = min(ys), max(ys)

    # First compute signed-area centroid
    area = 0.0
    cx = cy = 0.0
    n = len(poly_aerial)
    for i in range(n):
        x1, y1 = poly_aerial[i]
        x2, y2 = poly_aerial[(i + 1) % n]
        cross = x1 * y2 - x2 * y1
        area += cross
        cx += (x1 + x2) * cross
        cy += (y1 + y2) * cross
    area *= 0.5
    if abs(area) > 1e-6:
        cx /= 6.0 * area
        cy /= 6.0 * area
    else:
        cx, cy = (min_x + max_x) / 2, (min_y + max_y) / 2

    # Grid search pole-of-inaccessibility with gentle preference near area centroid
    best_pt = [round(cx, 1), round(cy, 1)]
    best_score = -1e9
    nx, ny = 36, 36
    for ix in range(1, nx):
        x = min_x + (max_x - min_x) * ix / nx
        for iy in range(1, ny):
            y = min_y + (max_y - min_y) * iy / ny
            if not pt_in_poly(x, y, poly_aerial):
                continue
            edge_d = dist_pt_poly_edge(x, y, poly_aerial)
            # Check clearance from roundabouts in world units
            lon, lat = aerial_px_to_wgs84(x, y)
            wx, wz = wgs84_to_world_xz(lon, lat)
            if any(math.hypot(wx - rx, wz - rz) < 35.0 for rx, rz in avoid_world_pts):
                continue
            cent_d = math.hypot(x - cx, y - cy)
            score = edge_d - 0.12 * cent_d
            if score > best_score:
                best_score = score
                best_pt = [round(x, 1), round(y, 1)]
    return best_pt


def bbox(pts):
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    return {
        "minX": round(min(xs), 1),
        "minY": round(min(ys), 1),
        "maxX": round(max(xs), 1),
        "maxY": round(max(ys), 1),
        "width": round(max(xs) - min(xs), 1),
        "height": round(max(ys) - min(ys), 1),
    }


def check_no_self_intersection(poly):
    def ccw(A, B, C):
        return (C[1] - A[1]) * (B[0] - A[0]) > (B[1] - A[1]) * (C[0] - A[0])

    def intersect(A, B, C, D):
        return ccw(A, C, D) != ccw(B, C, D) and ccw(A, B, C) != ccw(A, B, D)

    n = len(poly)
    for i in range(n):
        a, b = poly[i], poly[(i + 1) % n]
        for j in range(i + 2, n):
            if i == 0 and j == n - 1:
                continue
            c, d = poly[j], poly[(j + 1) % n]
            if intersect(a, b, c, d):
                return False, (i, j)
    return True, None


# 6 verified roundabouts from src/data/sanPedroCrossings.ts so zone badges never cover them
ROUNDABOUT_WORLD_XZ = [
    (-327.3, -179.5),   # Rotonda de las Calzadas
    (27.2, 155.6),      # Glorieta Alfonso Reyes x Margain
    (324.5, 246.3),     # Glorieta Real San Agustin
    (386.1, 17.9),      # Glorieta Batallon x Diego Rivera
    (422.2, 39.6),      # Glorieta Batallon x Maria Izquierdo
    (-1400.6, -222.7),  # Glorieta UDEM Valle Poniente
]

# All 15 zone polygons georeferenced directly from Caty's base document photos
# onto the 4K Web Mercator Google Satellite plate (3840x2160), with shared edges
# between adjacent zones and exact road-centerline alignment on Zone 10.
ZONE_POLYGONS_AERIAL_PX = {
    1: [
        [2430, 725], [2475, 650], [2575, 685], [2755, 795], [2930, 882],
        [2912, 922], [3175, 1005], [3140, 1085], [3320, 1185], [3302, 1230],
        [3385, 1325], [3315, 1455], [3050, 1300], [3042, 1465], [2982, 1515],
        [2880, 1508], [2892, 1390], [2800, 1345], [2768, 1175], [2610, 1045],
        [2595, 950], [2575, 860], [2515, 770],
    ],
    2: [
        [2445, 970], [2595, 950], [2610, 1045], [2768, 1175], [2800, 1345],
        [2892, 1390], [2880, 1508], [2982, 1515], [2885, 1690], [3032, 1775],
        [2900, 1882], [2895, 1945], [2855, 2048], [2745, 1900], [2792, 1805],
        [2780, 1615], [2680, 1630], [2555, 1720], [2568, 1435], [2462, 1345],
    ],
    3: [
        [2330, 972], [2445, 970], [2462, 1345], [2360, 1450], [2205, 1455],
        [2280, 1210],
    ],
    4: [
        [1642, 1545], [1740, 1508], [1832, 1576], [1852, 1502], [1915, 1545],
        [1968, 1540], [1978, 1445], [2205, 1455], [2360, 1450], [2462, 1345],
        [2568, 1435], [2555, 1720], [2410, 1805], [2255, 1950], [2145, 2075],
        [1805, 1922], [1802, 1848], [1720, 1840], [1645, 1720],
    ],
    5: [
        [1952, 1030], [2330, 972], [2280, 1210], [2205, 1455], [1978, 1445],
        [1960, 1365], [1962, 1270], [2022, 1265], [2008, 1235], [2005, 1125],
        [1952, 1110],
    ],
    6: [
        [1760, 598], [2065, 598], [2165, 518], [2210, 560], [2265, 610],
        [2435, 680], [2430, 725], [2515, 770], [2575, 860], [2595, 950],
        [2445, 970], [2330, 972], [2008, 868], [2045, 725], [1760, 622],
    ],
    7: [
        [1760, 622], [2045, 725], [2008, 868], [2330, 972], [1952, 1030],
        [1855, 1005], [1698, 945], [1645, 921], [1538, 868], [1572, 810],
        [1605, 815], [1660, 720], [1715, 725],
    ],
    8: [
        [1698, 945], [1855, 1005], [1952, 1030], [1952, 1110], [2005, 1125],
        [2008, 1235], [2022, 1265], [1962, 1270], [1960, 1365], [1978, 1445],
        [1968, 1540], [1915, 1545], [1852, 1502], [1832, 1576], [1740, 1508],
        [1642, 1545], [1645, 1390], [1680, 1265], [1605, 1205], [1605, 1152],
        [1676, 1075],
    ],
    9: [
        [1408, 995], [1516, 1040], [1544, 1068], [1560, 1050], [1592, 1062],
        [1645, 921], [1698, 945], [1676, 1075], [1605, 1152], [1605, 1205],
        [1680, 1265], [1645, 1390], [1642, 1545], [1625, 1598], [1435, 1612],
        [1352, 1518], [1390, 1300], [1378, 1270], [1378, 1140],
    ],
    # Zone 10 (Mirasierra / Palo Blanco): horizontal L from caty-zona-10-trazo.jpg
    # North edge of long bar = 2 de Abril, south edge = Av. Alfonso Reyes,
    # eastern leg rises to Av. José Vasconcelos between 2 blocks W of Conquistadores
    # and Av. del Rosario (enclosing the wooded Palo Blanco park & Av. Conquistadores).
    10: [
        [1186, 832], [1496, 948], [1538, 868], [1645, 921], [1592, 1062],
        [1560, 1050], [1544, 1068], [1516, 1040], [1408, 995], [1162, 903],
    ],
    11: [
        [1076, 898], [1162, 903], [1408, 995], [1378, 1140], [1378, 1270],
        [1390, 1300], [1255, 1385], [1085, 1310], [1020, 1200], [1006, 1098],
    ],
    12: [
        [1065, 645], [1105, 625], [1220, 550], [1338, 495], [1420, 488],
        [1545, 520], [1645, 560], [1760, 598], [1760, 622], [1715, 725],
        [1660, 720], [1605, 815], [1572, 810], [1538, 868], [1496, 948],
        [1186, 832], [1162, 903], [1076, 898], [1025, 855],
    ],
    13: [
        [732, 672], [805, 678], [1065, 645], [1025, 855], [1076, 898],
        [1006, 1098], [930, 1046], [826, 1018], [840, 875], [724, 962],
        [700, 835], [700, 780],
    ],
    14: [
        [845, 10], [1080, 170], [1255, 255], [1440, 315], [1440, 412],
        [1325, 412], [1338, 495], [1220, 550], [1105, 625], [1065, 645],
        [805, 678], [785, 515], [792, 435], [762, 428], [800, 355],
    ],
    15: [
        [80, 928], [135, 888], [152, 795], [205, 725], [340, 775],
        [480, 718], [660, 682], [732, 672], [700, 780], [700, 835],
        [724, 962], [635, 1058], [545, 1138], [470, 1168], [375, 1118],
        [260, 1060], [185, 1020], [115, 985],
    ],
}

# Colors matching Caty's base document (caty-mapa-zonas-numeradas-1.jpg)
ZONE_COLORS = {
    1: ("#B84244", "#F27B78"),
    2: ("#9C8D34", "#DFC754"),
    3: ("#6E64A8", "#B4A9F2"),
    4: ("#248A42", "#52DE78"),
    5: ("#A83F7D", "#EC78BC"),
    6: ("#377EB2", "#72C2F4"),
    7: ("#7844A8", "#BE84F4"),
    8: ("#24A6A6", "#5AF0EC"),
    9: ("#2358B0", "#5E9CF6"),
    10: ("#6F482B", "#D49A6A"),
    11: ("#C48E24", "#F6C64E"),
    12: ("#C46F24", "#F8A64C"),
    13: ("#B63434", "#F46A68"),
    14: ("#B8AB28", "#F4E85C"),
    15: ("#227C6C", "#58D6BE"),
}

# Updated street memberships verified geometrically against Caty's corrected polygons.
# Kept strictly separate from `deckStreetOrder` so `primaryZoneForStreet`, map street pills,
# and landing cards always anchor each street to its true interior/home zone (never a bordering context road).
UPDATED_STREETS = {
    6: {
        "streetNumbers": [16, 17, 18, 4, 13, 10, 19, 27],
    },
    7: {
        "streetNumbers": [17, 18, 4, 19],
    },
    9: {
        "streetNumbers": [30, 9, 11],
        "highlights": ["Av. del Rosario, Av. Alfonso Reyes y Av. Roberto Garza Sada"],
    },
    10: {
        "streetNumbers": [9, 4, 23, 31],
        "highlights": [
            "Av. Alfonso Reyes, Av. José Vasconcelos, 2 de Abril y Av. Conquistadores",
        ],
    },
    11: {
        "streetNumbers": [9, 22],
        "highlights": ["Av. Alfonso Reyes y Genaro Garza García"],
    },
}

# Authoritative Canva / 116-slide PDF deck reference ("San Pedro editado por Caty", design DAGME6btQbQ)
# Slide ranges and step-by-step street reveal order verified visually slide-by-slide from:
#   - source/caty-deck/caty-deck-light.pdf (116 slides; +3 intro/legend pages vs Canva 113 map slides)
#   - source/caty-deck/caty-canva-2026-12-18/p001.png .. p113.png (Canva DAGME6btQbQ view export)
DECK_REFERENCE_META = {
    "designId": "DAGME6btQbQ",
    "title": "San Pedro editado por Caty",
    "pdfPages": 116,
    "canvaPages": 113,
    "deckZoneOrder": [1, 2, 4, 3, 5, 8, 7, 6, 9, 10, 11, 12, 13, 14, 15],
}

# Per-zone authoritative deck metadata and slide-by-slide street reveal order.
# These include framing/border context arteries drawn by Caty on each zone's Canva slides
# and are used exclusively by the step-by-step zone reveal & video cues (not primary-zone ownership).
CANVA_DECK_ZONES = {
    1: {
        "deckSectionName": "VALLE OTE",
        "deckPdfSlides": [8, 13],
        "deckCanvaSlides": [5, 10],
        "deckStreetOrder": [1, 2, 4, 3, 9],
    },
    2: {
        "deckSectionName": "CAMPESTRE S.A.",
        "deckPdfSlides": [14, 23],
        "deckCanvaSlides": [11, 20],
        "deckStreetOrder": [3, 6, 7, 8, 5, 9, 4, 2, 10],
    },
    3: {
        "deckSectionName": "ARBOLEDA",
        "deckPdfSlides": [30, 36],
        "deckCanvaSlides": [27, 33],
        "deckStreetOrder": [4, 10, 13, 9, 11, 12],
    },
    4: {
        "deckSectionName": "CHIPINQUE",
        "deckPdfSlides": [24, 29],
        "deckCanvaSlides": [21, 26],
        "deckStreetOrder": [11, 13, 12, 33, 14],
    },
    5: {
        "deckSectionName": "CARRIZALEJO",
        "deckPdfSlides": [37, 44],
        "deckCanvaSlides": [34, 41],
        "deckStreetOrder": [4, 9, 11, 15, 13, 14, 17],
    },
    6: {
        # PDF 59-68 (10 slides): bare + 8 unique streets + 1 framing duplicate between PDF 62 & 63
        "deckSectionName": "SANTA ENGRACIA",
        "deckPdfSlides": [59, 68],
        "deckCanvaSlides": [56, 65],
        "deckStreetOrder": [1, 4, 18, 10, 13, 17, 16, 27],
    },
    7: {
        "deckSectionName": "LOS RIOS",
        "deckPdfSlides": [52, 58],
        "deckCanvaSlides": [49, 55],
        "deckStreetOrder": [4, 18, 13, 17, 19, 30],
    },
    8: {
        "deckSectionName": "Bosques-Lomas",
        "deckPdfSlides": [45, 51],
        "deckCanvaSlides": [42, 48],
        "deckStreetOrder": [4, 9, 11, 15, 20, 30],
    },
    9: {
        "deckSectionName": "PEDREGAL",
        "deckPdfSlides": [69, 74],
        "deckCanvaSlides": [66, 71],
        "deckStreetOrder": [4, 9, 11, 19, 30],
    },
    10: {
        # PDF 75-82 (8 slides): bare + 6 unique streets (#4,#9,#21,#31,#23,#22); PDF 78-82 has framing
        # repeats where #31 is toggled on 78/79 and 81/82 repeat the 6-street final frame.
        "deckSectionName": "MIRASIERRA",
        "deckPdfSlides": [75, 82],
        "deckCanvaSlides": [72, 79],
        "deckStreetOrder": [4, 9, 21, 31, 23, 22],
    },
    11: {
        "deckSectionName": "LA CIMA",
        "deckPdfSlides": [83, 85],
        "deckCanvaSlides": [80, 82],
        "deckStreetOrder": [9, 22],
    },
    12: {
        "deckSectionName": "CALLEJONES",
        "deckPdfSlides": [86, 97],
        "deckCanvaSlides": [83, 94],
        "deckStreetOrder": [4, 30, 9, 27, 28, 21, 24, 22, 23, 25, 26],
    },
    13: {
        "deckSectionName": "VALLE PTE JIMENEZ",
        "deckPdfSlides": [98, 104],
        "deckCanvaSlides": [95, 101],
        "deckStreetOrder": [4, 9, 27, 28, 35, 23],
    },
    14: {
        "deckSectionName": "SAN PEDRO PTE",
        "deckPdfSlides": [105, 110],
        "deckCanvaSlides": [102, 107],
        "deckStreetOrder": [27, 28, 29, 37, 38],
    },
    15: {
        "deckSectionName": "SANTA CATARINA",
        "deckPdfSlides": [111, 115],
        "deckCanvaSlides": [108, 112],
        "deckStreetOrder": [9, 27, 36, 35],
    },
}

# Camera offsets (from build_san_pedro_map_data.py)
CAMERA_OFFSETS = {
    1: [160, 145, -180],
    2: [80, 140, -170],
    3: [-135, 85, -130],
    4: [0, 170, -210],
    5: [0, 135, -165],
    6: [0, 140, -170],
    7: [0, 140, -170],
    8: [0, 140, -170],
    9: [0, 145, -175],
    10: [0, 225, -275],
    11: [0, 145, -175],
    12: [0, 145, -175],
    13: [0, 145, -175],
    14: [0, 165, -200],
    15: [0, 165, -200],
}


def main():
    data = json.loads(DATA_PATH.read_text())
    valid_street_ids = {s["number"] for s in data["streets"]}
    covered_street_ids = set()

    data["meta"]["deckReference"] = DECK_REFERENCE_META

    for z in data["zones"]:
        zn = z["zone"]
        poly_aerial = ZONE_POLYGONS_AERIAL_PX[zn]
        ok, bad = check_no_self_intersection(poly_aerial)
        assert ok, f"Zone {zn} self-intersects at edges {bad}"

        poly_wgs84 = [aerial_px_to_wgs84(ax, ay) for ax, ay in poly_aerial]
        poly_world = [wgs84_to_world_xz(lon, lat) for lon, lat in poly_wgs84]
        poly_slide = [wgs84_to_slide_px(lon, lat) for lon, lat in poly_wgs84]
        poly_world_3d = densify_and_drape_ring(poly_world, max_seg_units=16.0, lift=0.55)

        center_aerial = interior_visual_center(poly_aerial, avoid_world_pts=ROUNDABOUT_WORLD_XZ)
        # For Zone 10, place badge right in the wider eastern hub of the horizontal L
        # (matching Caty's base map where '10' sits at the L-junction) while staying strictly inside!
        if zn == 10:
            candidate = [1545.0, 965.0]
            assert pt_in_poly(candidate[0], candidate[1], poly_aerial)
            center_aerial = candidate

        center_wgs84 = aerial_px_to_wgs84(center_aerial[0], center_aerial[1])
        center_world = wgs84_to_world_xz(center_wgs84[0], center_wgs84[1])
        center_slide = wgs84_to_slide_px(center_wgs84[0], center_wgs84[1])
        center_world_3d = [
            center_world[0],
            round(grade(center_world[0], center_world[1]) + 4.5, 2),
            center_world[1],
        ]

        # Verify center is strictly inside and clear of all 6 roundabouts
        assert pt_in_poly(center_aerial[0], center_aerial[1], poly_aerial), f"Zone {zn} center outside polygon!"
        min_rb = min(math.hypot(center_world[0] - rx, center_world[1] - rz) for rx, rz in ROUNDABOUT_WORLD_XZ)
        assert min_rb >= 35.0, f"Zone {zn} center too close to roundabout ({min_rb:.1f}u)"

        fill_col, stroke_col = ZONE_COLORS[zn]
        z["color"] = fill_col
        z["stroke"] = stroke_col
        z["polygonAerialPx"] = poly_aerial
        z["polygonWgs84"] = poly_wgs84
        z["polygonWorld"] = poly_world
        z["polygonPx"] = poly_slide
        z["polygonWorld3D"] = poly_world_3d
        z["centerAerialPx"] = center_aerial
        z["centerWgs84"] = center_wgs84
        z["centerWorld"] = center_world
        z["centerPx"] = center_slide
        z["centerWorld3D"] = center_world_3d
        z["bboxAerialPx"] = bbox(poly_aerial)
        z["bboxPx"] = bbox(poly_slide)

        ox, oy, oz = CAMERA_OFFSETS[zn]
        cam_target_world = center_world
        if zn == 10:
            # Frame the full horizontal-L footprint of Zone 10 (both the long bar and the eastern leg)
            cam_lon, cam_lat = aerial_px_to_wgs84(1425.0, 955.0)
            cam_target_world = wgs84_to_world_xz(cam_lon, cam_lat)
        z["cameraPreset"] = {
            "position": [round(cam_target_world[0] + ox, 1), oy, round(cam_target_world[1] + oz, 1)],
            "target": [cam_target_world[0], 10, cam_target_world[1]],
        }

        if zn in UPDATED_STREETS:
            for k, v in UPDATED_STREETS[zn].items():
                z[k] = v

        deck_ref = CANVA_DECK_ZONES[zn]
        assert len(deck_ref["deckStreetOrder"]) == len(set(deck_ref["deckStreetOrder"])), f"Duplicate in Zone {zn} deckStreetOrder"
        assert set(deck_ref["deckStreetOrder"]).issubset(valid_street_ids), f"Invalid street in Zone {zn} deckStreetOrder"
        assert len(z["streetNumbers"]) == len(set(z["streetNumbers"])), f"Duplicate in Zone {zn} streetNumbers"
        assert set(z["streetNumbers"]).issubset(valid_street_ids), f"Invalid street in Zone {zn} streetNumbers"
        z["deckSectionName"] = deck_ref["deckSectionName"]
        z["deckPdfSlides"] = deck_ref["deckPdfSlides"]
        z["deckCanvaSlides"] = deck_ref["deckCanvaSlides"]
        z["deckStreetOrder"] = deck_ref["deckStreetOrder"]
        covered_street_ids.update(z["streetNumbers"])

        print(
            f"Zone {zn:2d} ({deck_ref['deckSectionName']:17s} PDF {deck_ref['deckPdfSlides'][0]:3d}-{deck_ref['deckPdfSlides'][1]:3d}): "
            f"{len(poly_aerial):2d} verts ({len(poly_world_3d):3d} draped) "
            f"minRbDist={min_rb:.1f}u deckOrder={z['deckStreetOrder']}"
        )

    assert covered_street_ids == valid_street_ids, (
        f"Missing streets in zone coverage: {sorted(valid_street_ids - covered_street_ids)}"
    )
    assert set(DECK_REFERENCE_META["deckZoneOrder"]) == set(range(1, 16)), "deckZoneOrder must cover all 15 zones"

    DATA_PATH.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
    print(f"\nUpdated {DATA_PATH} successfully! (15/15 zones, {len(covered_street_ids)}/38 streets covered)")


if __name__ == "__main__":
    main()
