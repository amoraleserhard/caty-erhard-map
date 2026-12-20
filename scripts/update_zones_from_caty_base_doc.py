#!/usr/bin/env python3
"""
Updates the 15 San Pedro zone polygons, interior visual centers, colors, Canva slide
metadata, and street reveal order in data/san-pedro-map-data.json from Caty Erhard's
authoritative 113-slide Canva presentation ("San Pedro editado por Caty"):
  - source/caty-deck/caty-canva-2026-12-18/p001.png .. p113.png
    (every zone section's first complete polygon slide registered sub-pixel onto
     video/public/san-pedro-aerial-4k.jpg, with Zone 10 verified against p072-MIRASIERRA.png)
  - source/caty-deck/streets.json (authoritative street names for all 38 streets)

All polygons are georeferenced directly in 4K Web Mercator aerial coordinates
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

# Authoritative 15-zone polygons georeferenced directly from Caty's 113-slide Canva deck
# (source/caty-deck/caty-canva-2026-12-18/p005..p108) onto the 4K Web Mercator Google Satellite
# baseplate (3840x2160) via multi-scale band-pass NCC + 6-DOF affine registration.
ZONE_POLYGONS_AERIAL_PX = {
    # Zone 1: p005-VALLE-OTE.png (ang=+9.85 deg)
    1: [
        [2446.1, 729.3], [2494.6, 690.8], [2536.5, 690.3], [2825.2, 862.6], [2889.0, 886.7],
        [2895.7, 893.1], [2882.5, 909.0], [2903.9, 936.2], [2936.8, 941.9], [2979.0, 970.0],
        [2987.5, 966.3], [3009.0, 977.8], [3031.5, 968.7], [3124.3, 1005.6], [3101.3, 1092.7],
        [3274.3, 1180.0], [3277.6, 1191.0], [3246.7, 1263.7], [3317.4, 1322.8], [3292.5, 1375.8],
        [3307.6, 1394.1], [3292.8, 1388.9], [3280.9, 1397.3], [3251.8, 1459.9], [3255.1, 1470.9],
        [3231.4, 1472.0], [2985.7, 1307.1], [2971.7, 1328.1], [2973.4, 1453.4], [2924.8, 1507.5],
        [2900.2, 1529.3], [2811.9, 1495.8], [2810.0, 1461.6], [2827.8, 1389.2], [2819.4, 1377.3],
        [2746.9, 1343.9], [2719.7, 1154.3], [2576.6, 1030.6], [2571.1, 896.8], [2519.2, 804.5],
        [2446.2, 773.6],
    ],
    # Zone 2: p012.png (full Campestre S.A. polygon; p011 is cropped at top-left; ang=-22.95 deg)
    2: [
        [2429.8, 968.3], [2574.6, 970.5], [2587.1, 1050.0], [2726.9, 1160.2], [2759.0, 1345.8],
        [2842.3, 1382.6], [2829.1, 1481.4], [2871.5, 1501.6], [2894.0, 1504.8], [2903.8, 1487.9],
        [2930.9, 1501.8], [2916.0, 1516.6], [2928.1, 1545.4], [2876.3, 1592.8], [2853.5, 1649.1],
        [2888.1, 1710.7], [3005.2, 1737.3], [2917.1, 1889.1], [2861.2, 1917.1], [2782.4, 2031.0],
        [2630.0, 1981.1], [2515.8, 1881.2], [2340.0, 1786.2], [2379.8, 1710.0], [2440.3, 1663.2],
        [2473.1, 1530.6], [2507.2, 1461.1], [2475.8, 1376.9], [2398.7, 1324.8], [2411.3, 1234.7],
        [2414.9, 983.1],
    ],
    # Zone 3: p027-ARBOLEDA.png (ang=-23.00 deg)
    3: [
        [2418.9, 972.6], [2411.9, 1244.0], [2403.0, 1318.7], [2391.9, 1346.2], [2402.0, 1382.4],
        [2318.4, 1435.7], [2264.8, 1428.1], [2252.8, 1435.7], [2169.9, 1430.5], [2290.1, 984.3],
        [2314.0, 973.0],
    ],
    # Zone 4: p021-CHIPINQUE.png (ang=-23.05 deg)
    4: [
        [2518.2, 1450.7], [2480.0, 1527.8], [2445.3, 1660.8], [2379.3, 1712.5], [2325.1, 1823.4],
        [2255.4, 1890.1], [2062.0, 2016.1], [1992.5, 2011.7], [1917.2, 1986.2], [1791.9, 1866.9],
        [1717.9, 1820.4], [1708.6, 1790.6], [1658.3, 1767.9], [1613.4, 1726.1], [1621.5, 1546.8],
        [1633.5, 1487.7], [1667.9, 1496.8], [1703.9, 1478.1], [1791.8, 1525.4], [1803.3, 1496.8],
        [1817.6, 1490.8], [1879.7, 1525.3], [1889.6, 1500.8], [1924.8, 1496.0], [1934.8, 1424.2],
        [1945.0, 1416.5], [2016.6, 1433.5], [2312.4, 1436.5], [2396.8, 1380.5], [2387.9, 1343.7],
        [2400.2, 1324.9], [2471.7, 1365.6], [2492.5, 1390.6],
    ],
    # Zone 5: p034-CARRIZALEJO.png (ang=-23.00 deg)
    5: [
        [2286.6, 984.5], [2161.4, 1436.9], [1986.0, 1433.5], [1922.4, 1409.4], [1909.2, 1390.8],
        [1926.4, 1380.7], [1941.7, 1258.3], [1963.4, 1246.3], [1968.7, 1214.4], [1981.0, 1211.9],
        [1986.6, 1193.3], [1982.9, 1127.5], [1925.4, 1111.6], [1911.2, 1090.6], [1934.5, 1018.7],
    ],
    # Zone 6: p056-SANTA-ENGRACIA.png (includes Fuentes del Valle NW peninsula; ang=-23.15 deg)
    6: [
        [2578.3, 969.7], [2337.4, 969.4], [2013.5, 858.3], [2050.5, 732.7], [1921.3, 690.5],
        [1895.9, 680.1], [1897.7, 670.2], [1781.2, 622.6], [1797.6, 597.2], [2088.7, 588.2],
        [2132.7, 557.1], [2151.6, 530.7], [2165.1, 534.1], [2283.8, 629.6], [2342.0, 653.4],
        [2362.4, 644.6], [2438.5, 682.1], [2428.7, 765.6], [2512.4, 799.8], [2579.0, 914.5],
    ],
    # Zone 7: p049-LOS-RIOS.png (ang=-23.15 deg)
    7: [
        [2355.7, 970.9], [2282.9, 987.7], [2042.3, 1013.1], [1885.2, 1020.0], [1547.0, 863.2],
        [1588.4, 779.4], [1651.9, 801.0], [1687.9, 710.9], [1729.0, 713.5], [1780.1, 625.5],
        [1898.8, 669.5], [1899.5, 677.8], [1917.8, 687.2], [2040.3, 726.7], [2009.2, 834.8],
        [2008.5, 846.6], [2023.0, 860.5],
    ],
    # Zone 8: p042-Bosques-Lomas.png (ang=-23.05 deg)
    8: [
        [1672.2, 924.0], [1886.3, 1019.0], [1933.3, 1020.9], [1917.5, 1098.8], [1959.9, 1121.8],
        [1985.5, 1124.6], [1988.5, 1208.2], [1971.1, 1218.3], [1965.5, 1256.3], [1945.2, 1259.5],
        [1929.8, 1350.9], [1923.2, 1405.7], [1941.3, 1422.6], [1930.8, 1506.5], [1925.9, 1514.1],
        [1897.0, 1509.9], [1883.9, 1542.9], [1814.6, 1501.2], [1804.1, 1508.4], [1797.5, 1544.1],
        [1695.0, 1475.4], [1666.5, 1504.0], [1648.8, 1500.6], [1649.4, 1489.4], [1636.3, 1484.0],
        [1631.0, 1497.2], [1605.1, 1500.0], [1608.4, 1463.1], [1622.8, 1446.0], [1617.5, 1344.2],
        [1647.7, 1306.7], [1639.5, 1293.8], [1646.4, 1252.5], [1562.3, 1176.1], [1604.3, 1108.9],
        [1634.9, 1104.1], [1650.0, 1075.8], [1678.2, 1052.8], [1669.0, 1018.4], [1637.1, 1026.5],
        [1650.9, 982.3], [1670.9, 965.6], [1666.3, 929.2],
    ],
    # Zone 9: p066-PEDREGAL.png (ang=-23.30 deg)
    9: [
        [1425.7, 1584.7], [1335.7, 1485.3], [1323.8, 1457.4], [1320.4, 1407.9], [1342.7, 1287.1],
        [1389.9, 1272.8], [1396.7, 1260.9], [1394.3, 1123.8], [1412.3, 1062.1], [1439.9, 1002.1],
        [1535.4, 1045.1], [1548.2, 1033.5], [1584.4, 1041.9], [1638.7, 919.5], [1668.8, 927.6],
        [1671.5, 968.4], [1651.1, 983.2], [1644.8, 1009.9], [1659.2, 1015.8], [1676.7, 1008.2],
        [1679.0, 1055.2], [1653.7, 1072.2], [1637.4, 1103.2], [1604.1, 1108.5], [1565.3, 1170.3],
        [1577.6, 1192.0], [1649.1, 1248.3], [1641.8, 1293.5], [1655.8, 1305.4], [1619.5, 1345.1],
        [1625.7, 1456.5], [1612.8, 1468.0], [1605.9, 1507.1], [1622.4, 1518.0], [1613.6, 1566.8],
        [1606.9, 1578.7],
    ],
    # Zone 10: p072-MIRASIERRA.png (verified corner-for-corner against caty-zona-10-trazo.jpg; ang=-23.35 deg)
    10: [
        [1215.7, 909.2], [1251.9, 829.7], [1514.1, 932.1], [1551.7, 867.4], [1638.6, 912.0],
        [1588.4, 1040.9], [1550.4, 1034.2], [1535.9, 1053.1], [1510.2, 1028.4], [1466.6, 1008.7],
    ],
    # Zone 11: p080-LA-CIMA.png (ang=-29.50 deg)
    11: [
        [1126.5, 883.7], [1202.5, 904.7], [1245.8, 931.4], [1433.0, 999.5], [1395.7, 1128.2],
        [1400.9, 1268.6], [1353.6, 1280.0], [1340.7, 1302.6], [1329.3, 1391.0], [1329.0, 1544.0],
        [1116.0, 1399.1], [1046.3, 1325.9], [1023.9, 1277.1], [1030.5, 1211.9], [995.2, 1127.0],
        [1021.0, 1045.8], [1043.3, 1053.6], [1055.8, 1044.0],
    ],
    # Zone 12: p083-CALLEJONES.png (ang=-29.45 deg)
    12: [
        [1060.4, 848.7], [1140.0, 656.1], [1142.5, 631.6], [1275.3, 542.8], [1352.7, 524.5],
        [1387.2, 491.2], [1499.2, 501.8], [1501.5, 514.3], [1539.5, 520.5], [1624.2, 564.9],
        [1679.8, 561.2], [1727.8, 589.4], [1779.7, 603.9], [1729.7, 712.9], [1684.8, 715.2],
        [1654.7, 806.0], [1587.9, 781.4], [1513.7, 934.0], [1248.4, 830.2], [1208.6, 907.9],
    ],
    # Zone 13: p095-VALLE-PTE-JIMENEZ.png (ang=-29.90 deg)
    13: [
        [1122.9, 616.7], [1122.7, 645.0], [1053.4, 835.4], [1138.4, 876.0], [1061.9, 1054.0],
        [1055.8, 1059.8], [1028.9, 1054.1], [995.7, 1127.3], [874.9, 1069.7], [837.6, 1074.6],
        [821.8, 1010.8], [769.0, 1001.1], [781.6, 920.9], [762.4, 814.4], [787.6, 698.8],
        [822.7, 657.4], [898.1, 644.7], [971.4, 644.9],
    ],
    # Zone 14: p102-SAN-PEDRO-PTE.png (ang=-29.45 deg)
    14: [
        [858.0, 649.9], [858.9, 558.2], [852.2, 538.0], [873.9, 449.0], [854.7, 440.7],
        [915.3, 327.3], [939.9, 205.5], [977.5, 81.1], [1290.3, 243.0], [1500.2, 299.7],
        [1510.5, 389.9], [1411.1, 388.4], [1405.3, 403.6], [1389.0, 396.0], [1391.4, 459.5],
        [1354.1, 499.7], [1272.3, 512.2], [1122.2, 616.0],
    ],
    # Zone 15: p108-SANTA-CATARINA.png (ang=-28.90 deg)
    15: [
        [76.5, 924.8], [171.9, 905.5], [208.8, 796.2], [299.8, 716.9], [450.0, 763.5],
        [550.5, 710.2], [794.1, 669.0], [767.0, 727.2], [756.6, 807.5], [785.8, 904.3],
        [777.8, 997.6], [731.6, 999.2], [714.7, 1037.4], [647.0, 1098.9], [553.7, 1126.6],
        [533.2, 1123.5], [271.3, 997.1], [255.4, 993.9], [213.0, 1019.8], [201.7, 1016.4],
    ],
}

# Authoritative Canva deck section metadata (113 slides: p001..p113)
CANVA_SECTION_META = {
    1:  {"canvaSectionSlide": "p005-VALLE-OTE.png",         "canvaPageRange": [5, 10]},
    2:  {"canvaSectionSlide": "p012.png",                   "canvaPageRange": [11, 20]},
    3:  {"canvaSectionSlide": "p027-ARBOLEDA.png",          "canvaPageRange": [27, 33]},
    4:  {"canvaSectionSlide": "p021-CHIPINQUE.png",         "canvaPageRange": [21, 26]},
    5:  {"canvaSectionSlide": "p034-CARRIZALEJO.png",       "canvaPageRange": [34, 41]},
    6:  {"canvaSectionSlide": "p056-SANTA-ENGRACIA.png",    "canvaPageRange": [56, 65]},
    7:  {"canvaSectionSlide": "p049-LOS-RIOS.png",          "canvaPageRange": [49, 55]},
    8:  {"canvaSectionSlide": "p042-Bosques-Lomas.png",     "canvaPageRange": [42, 48]},
    9:  {"canvaSectionSlide": "p066-PEDREGAL.png",          "canvaPageRange": [66, 71]},
    10: {"canvaSectionSlide": "p072-MIRASIERRA.png",        "canvaPageRange": [72, 79]},
    11: {"canvaSectionSlide": "p080-LA-CIMA.png",           "canvaPageRange": [80, 82]},
    12: {"canvaSectionSlide": "p083-CALLEJONES.png",        "canvaPageRange": [83, 94]},
    13: {"canvaSectionSlide": "p095-VALLE-PTE-JIMENEZ.png", "canvaPageRange": [95, 101]},
    14: {"canvaSectionSlide": "p102-SAN-PEDRO-PTE.png",     "canvaPageRange": [102, 107]},
    15: {"canvaSectionSlide": "p108-SANTA-CATARINA.png",    "canvaPageRange": [108, 112]},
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

    data["meta"]["authoritativeBaseDoc"] = {
        "title": "San Pedro editado por Caty (Canva, 113 láminas)",
        "url": "https://www.canva.com/design/DAGME6btQbQ/T1amDXWQUyGJ0iVz1h6MAg/view",
        "localSlidesDir": "source/caty-deck/caty-canva-2026-12-18",
        "pageCount": 113,
        "overviewPages": [1, 2, 3, 4],
    }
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
        # (matching p001/p002 and p072-MIRASIERRA.png) while guaranteeing strict containment!
        if zn == 10:
            candidate = [1558.0, 962.0]
            if pt_in_poly(candidate[0], candidate[1], poly_aerial):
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
        z["canvaSectionSlide"] = CANVA_SECTION_META[zn]["canvaSectionSlide"]
        z["canvaPageRange"] = CANVA_SECTION_META[zn]["canvaPageRange"]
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
            cam_lon, cam_lat = aerial_px_to_wgs84(1435.0, 945.0)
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
