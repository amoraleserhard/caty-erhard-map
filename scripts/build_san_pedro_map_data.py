#!/usr/bin/env python3
"""
Builds the canonical, georeferenced 15-zone + 38-street + landmark dataset
for both Phase A (Remotion video pipeline) and Phase B (3D San Pedro web map).

Sources:
- source/caty-deck/zones.json
- source/caty-deck/streets.json
- source/caty-deck/caty-deck-light.pdf (Slide 5, 6, 7 geometry)
- source/guia-caty-videos.md & source/scripts/episodio-01-zonas-1-2-3.md
- OSM control points from scripts/osm_raw.json (origin 25.6492, -100.3540, 5m/unit)
"""
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ZONES_SRC = json.loads((ROOT / "source/caty-deck/zones.json").read_text())
STREETS_SRC = json.loads((ROOT / "source/caty-deck/streets.json").read_text())

# Origin matching Google3DTilesLayer.tsx and scene-manifest.json
ORIGIN_LAT = 25.6492
ORIGIN_LON = -100.3540
SCALE_M_PER_UNIT = 5.0
METERS_PER_DEG_LAT = 111132.92
METERS_PER_DEG_LON = 111412.84 * math.cos(math.radians(ORIGIN_LAT))

# Affine georeferencing control points (px, py on 1440x810 Slide 5/6 -> WGS84 lat, lon)
# Verified against OpenStreetMap intersections in San Pedro Garza García.
CONTROL_POINTS = [
    ("Margain x Vasconcelos", 963, 344, 25.653423, -100.352638),
    ("Margain x Alfonso Reyes", 974, 469, 25.642237, -100.352835),
    ("Gomez Morin x Vasconcelos", 917, 353, 25.652749, -100.358333),
    ("Gomez Morin x Alfonso Reyes", 902, 471, 25.640016, -100.361788),
    ("Calz San Pedro x Calz del Valle", 813, 321, 25.656600, -100.369400),
    ("Lazaro Cardenas x Real San Agustin", 1078, 307, 25.654314, -100.338601),
    ("Humberto Lobo x Calz del Valle", 696, 303, 25.659400, -100.382200),
    ("Morones Prieto x Calz San Pedro", 818, 236, 25.664800, -100.368800),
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


CLON = fit_affine([p[1] for p in CONTROL_POINTS], [p[2] for p in CONTROL_POINTS], [p[4] for p in CONTROL_POINTS])
CLAT = fit_affine([p[1] for p in CONTROL_POINTS], [p[2] for p in CONTROL_POINTS], [p[3] for p in CONTROL_POINTS])
DET = CLON[0] * CLAT[1] - CLON[1] * CLAT[0]


def px_to_wgs84(px, py):
    lon = CLON[0] * px + CLON[1] * py + CLON[2]
    lat = CLAT[0] * px + CLAT[1] * py + CLAT[2]
    return [round(lon, 6), round(lat, 6)]


def wgs84_to_px(lon, lat):
    dl = lon - CLON[2]
    da = lat - CLAT[2]
    px = (CLAT[1] * dl - CLON[1] * da) / DET
    py = (-CLAT[0] * dl + CLON[0] * da) / DET
    return [round(px, 1), round(py, 1)]


def wgs84_to_world(lon, lat):
    # Matches Google3DTilesLayer.tsx: +X = East, +Z = South, 5 meters per unit
    east_m = (lon - ORIGIN_LON) * METERS_PER_DEG_LON
    north_m = (lat - ORIGIN_LAT) * METERS_PER_DEG_LAT
    x = east_m / SCALE_M_PER_UNIT
    z = -north_m / SCALE_M_PER_UNIT
    return [round(x, 2), round(z, 2)]


def px_to_world(px, py):
    lon, lat = px_to_wgs84(px, py)
    return wgs84_to_world(lon, lat)


# Editorial architectural palette harmonized with Caty Erhard's brand sheet
# (Azul Tinta #1F2A44, Hueso #F7F3EC, Lino #E6D9C6, Carbón #2E2A27; no neon orange/terracotta/black-gold)
ZONE_META = {
    1: {
        "shortName": "Valle Oriente",
        "color": "#6E4B52",
        "stroke": "#4B2E35",
        "episode": 1,
        "summary": "Puerta de entrada por el oriente: casas de terrenos compactos, condominios horizontales y departamentos cerca de hospitales, colegios, corporativos, centros comerciales y el Parque Rufino Tamayo.",
        "highlights": [
            "Parque Rufino Tamayo",
            "Único Costco de San Pedro (límite con Monterrey)",
            "Corporativos como Torre KOI y Torre Banorte",
            "Hoteles Quinta Real, Fiesta Americana y Safi",
        ],
        "streetNumbers": [1, 2, 3, 32, 34],
        "scriptAvenueOrder": [
            {"streetNumber": 1, "displayName": "Av. Lázaro Cárdenas", "note": "Hacia Loma Larga, Gómez Morín y Vasconcelos"},
            {"streetNumber": 2, "displayName": "Av. Fundadores / Av. Eugenio Garza Lagüera", "note": "Se convierte en Av. Alfonso Reyes"},
            {"streetNumber": 3, "displayName": "Av. Real San Agustín", "note": "Del túnel al norte hasta Colorines al sur"},
        ],
        "cameraOffset": [160, 145, -180],
    },
    2: {
        "shortName": "Campestre / Ant. Camino San Agustín",
        "color": "#5E6B52",
        "stroke": "#3D4935",
        "episode": 1,
        "summary": "Zona muy arbolada pegada a la montaña alrededor del Club Campestre de Monterrey: San Patricio, Antiguo Camino San Agustín, Colorines, San Agustín Campestre, Jardines de San Agustín, Las Calzadas y El Renacimiento.",
        "highlights": [
            "Club Campestre de Monterrey",
            "Camellones de San Patricio y Parque de los Hoyos",
            "Corporativos sobre Av. Ricardo Margáin",
            "Las Calzadas con lotes amplios y servicios subterráneos",
        ],
        "streetNumbers": [9, 3, 5, 6, 7, 8, 10],
        "scriptAvenueOrder": [
            {"streetNumber": 9, "displayName": "Av. Alfonso Reyes", "note": "Eje principal oriente–poniente"},
            {"streetNumber": 3, "displayName": "Av. Real San Agustín", "note": "Conecta hacia Colorines y Antiguo Camino San Agustín"},
            {"streetNumber": 7, "displayName": "Jardines de San Agustín / Antiguo Camino", "note": "Hacia Antiguo Camino San Agustín"},
            {"streetNumber": 5, "displayName": "Alejandría", "note": "Hacia Las Calzadas y El Renacimiento"},
            {"streetNumber": 10, "displayName": "Av. Ricardo Margáin", "note": "Te lleva a Arboleda y a los corporativos"},
        ],
        "cameraOffset": [80, 140, -170],
    },
    3: {
        "shortName": "Arboleda / Vereda Alta",
        "color": "#455873",
        "stroke": "#1F2A44",
        "episode": 1,
        "summary": "Estilo de vida caminable entre Vasconcelos, Alfonso Reyes, Roberto Garza Sada, Ricardo Margáin y Gómez Morín. Reúne Arboleda, Punto Central, Montebello y privadas familiares en Vereda Alta.",
        "highlights": [
            "Arboleda y Parque de Arboleda",
            "Punto Central y JW Marriott",
            "Restaurantes y súper sobre Gómez Morín (HEB City Market)",
            "Privadas familiares con casas grandes en Vereda Alta",
        ],
        "streetNumbers": [4, 9, 11, 10, 13],
        "scriptAvenueOrder": [
            {"streetNumber": 4, "displayName": "Av. José Vasconcelos", "note": "Límite al norte"},
            {"streetNumber": 9, "displayName": "Av. Alfonso Reyes", "note": "Delimita la zona"},
            {"streetNumber": 11, "displayName": "Av. Roberto Garza Sada", "note": "Delimita la zona"},
            {"streetNumber": 10, "displayName": "Av. Ricardo Margáin", "note": "De un lado de la zona"},
            {"streetNumber": 13, "displayName": "Av. Gómez Morín", "note": "Del otro lado de la zona"},
        ],
        "cameraOffset": [-135, 85, -130],
    },
    4: {
        "shortName": "Chipinque / Valle de San Ángel",
        "color": "#3C6454",
        "stroke": "#244337",
        "episode": 2,
        "summary": "Zona 4 del mapa propio de Caty Erhard: Chipinque / Valle de San Ángel. Club Alpino Chipinque (descripción completa pendiente del guion del Episodio 2).",
        "highlights": [
            "Club Alpino Chipinque",
        ],
        "streetNumbers": [11, 12, 33],
        "scriptAvenueOrder": [],
        "cameraOffset": [0, 170, -210],
    },
    5: {
        "shortName": "Carrizalejo / Jerónimo Siller",
        "color": "#7B5B6E",
        "stroke": "#503746",
        "episode": 2,
        "summary": "Zona 5 del mapa propio de Caty Erhard: Carrizalejo / Jerónimo Siller (descripción completa pendiente del guion del Episodio 2).",
        "highlights": [
            "Parque Los Olivos sobre Jerónimo Siller (junto a Ntra. Sra. Reina de los Ángeles)",
            "Parque El Caído sobre Av. Alfonso Reyes",
        ],
        "streetNumbers": [4, 9, 11, 13, 14],
        "scriptAvenueOrder": [],
        "cameraOffset": [0, 135, -165],
    },
    6: {
        "shortName": "Sta. Engracia / Centrito / Fuentes del Valle",
        "color": "#4F6F82",
        "stroke": "#2C4554",
        "episode": 3,
        "summary": "Zona 6 del mapa propio de Caty Erhard: Sta. Engracia / Centrito / Fuentes del Valle (episodio pendiente de guion).",
        "highlights": [
            "Av. Fuentes del Valle, Calzada San Pedro y Calzada del Valle",
        ],
        "streetNumbers": [16, 17, 18, 4, 13, 10, 27],
        "scriptAvenueOrder": [],
        "cameraOffset": [0, 140, -170],
    },
    7: {
        "shortName": "Del Valle / Los Ríos",
        "color": "#5E567A",
        "stroke": "#3A3452",
        "episode": 3,
        "summary": "Zona 7 del mapa propio de Caty Erhard: Del Valle / Los Ríos (episodio pendiente de guion).",
        "highlights": [
            "Calzada del Valle, Calzada San Pedro y Av. Humberto Lobo",
        ],
        "streetNumbers": [17, 18, 4, 19, 27],
        "scriptAvenueOrder": [],
        "cameraOffset": [0, 140, -170],
    },
    8: {
        "shortName": "Bosques / Lomas del Valle",
        "color": "#4D7B78",
        "stroke": "#2C5250",
        "episode": 4,
        "summary": "Zona 8 del mapa propio de Caty Erhard: Bosques / Lomas del Valle (episodio pendiente de guion).",
        "highlights": [
            "Bosques del Valle, Lomas del Valle, Av. Alfonso Reyes y Av. Roberto Garza Sada",
        ],
        "streetNumbers": [15, 20, 9, 11, 4],
        "scriptAvenueOrder": [],
        "cameraOffset": [0, 140, -170],
    },
    9: {
        "shortName": "Pedregal / El Rosario",
        "color": "#3C5375",
        "stroke": "#22344D",
        "episode": 4,
        "summary": "Zona 9 del mapa propio de Caty Erhard: Pedregal / El Rosario (episodio pendiente de guion).",
        "highlights": [
            "Av. del Rosario y Av. Conquistadores",
        ],
        "streetNumbers": [30, 31, 9, 11],
        "scriptAvenueOrder": [],
        "cameraOffset": [0, 145, -175],
    },
    10: {
        "shortName": "Mirasierra / Palo Blanco",
        "color": "#6E5E4F",
        "stroke": "#493C30",
        "episode": 5,
        "summary": "Zona 10 del mapa propio de Caty Erhard: Mirasierra / Palo Blanco (episodio pendiente de guion).",
        "highlights": [
            "Av. Alfonso Reyes, Av. José Vasconcelos, 2 de Abril y Av. Conquistadores",
        ],
        "streetNumbers": [9, 4, 23, 31],
        "scriptAvenueOrder": [],
        "cameraOffset": [0, 220, -275],
    },
    11: {
        "shortName": "La Cima / Villamontaña",
        "color": "#634C66",
        "stroke": "#402E42",
        "episode": 5,
        "summary": "Zona 11 del mapa propio de Caty Erhard: La Cima / Villamontaña (episodio pendiente de guion).",
        "highlights": [
            "Av. Alfonso Reyes y 2 de Abril",
        ],
        "streetNumbers": [9, 23],
        "scriptAvenueOrder": [],
        "cameraOffset": [0, 145, -175],
    },
    12: {
        "shortName": "Callejones / Casco Urbano",
        "color": "#7D6A52",
        "stroke": "#524331",
        "episode": 6,
        "summary": "Zona 12 del mapa propio de Caty Erhard: Callejones / Casco Urbano (episodio pendiente de guion).",
        "highlights": [
            "Av. Santa Bárbara, Genaro Garza García, Corregidora, Callejón de los Ayala y Callejón de los Arizpe",
        ],
        "streetNumbers": [4, 21, 22, 23, 24, 25, 26, 27],
        "scriptAvenueOrder": [],
        "cameraOffset": [0, 145, -175],
    },
    13: {
        "shortName": "Valle Poniente / Jiménez",
        "color": "#7D5854",
        "stroke": "#523633",
        "episode": 6,
        "summary": "Zona 13 del mapa propio de Caty Erhard: Valle Poniente / Jiménez (episodio pendiente de guion).",
        "highlights": [
            "Jiménez, Av. Morones Prieto, Av. José Vasconcelos y Av. Alfonso Reyes",
        ],
        "streetNumbers": [28, 27, 4, 9],
        "scriptAvenueOrder": [],
        "cameraOffset": [0, 145, -175],
    },
    14: {
        "shortName": "San Pedro Poniente",
        "color": "#7A744B",
        "stroke": "#4F4B2C",
        "episode": 7,
        "summary": "Zona 14 del mapa propio de Caty Erhard: San Pedro Poniente (episodio pendiente de guion).",
        "highlights": [
            "Av. Manuel J. Clouthier, Enrique García Leal y Autopista Monterrey–Saltillo",
        ],
        "streetNumbers": [38, 37, 29, 27],
        "scriptAvenueOrder": [],
        "cameraOffset": [0, 165, -200],
    },
    15: {
        "shortName": "Santa Catarina / Valle Poniente",
        "color": "#426E69",
        "stroke": "#264743",
        "episode": 7,
        "summary": "Zona 15 del mapa propio de Caty Erhard: Santa Catarina / Valle Poniente (episodio pendiente de guion).",
        "highlights": [
            "Av. Alfonso Reyes, Av. Morones Prieto, José Calderón y Av. Francisco Villa",
        ],
        "streetNumbers": [9, 27, 35, 36],
        "scriptAvenueOrder": [],
        "cameraOffset": [0, 165, -200],
    },
}

# Exact 15-zone polygons traced directly from Caty's Slide 5 (1440x810 px)
ZONE_POLYGONS_PX = {
    1: [
        [966, 224], [984, 218], [1034, 240], [1128, 276], [1121, 291],
        [1162, 302], [1170, 295], [1216, 306], [1208, 336], [1288, 360],
        [1280, 392], [1318, 412], [1298, 468], [1198, 424], [1198, 488],
        [1180, 505], [1150, 498], [1147, 456], [1126, 452], [1100, 390],
        [1048, 364], [1028, 344], [1016, 298], [990, 260], [960, 248],
    ],
    2: [
        [963, 344], [1024, 332], [1034, 354], [1100, 390], [1126, 452],
        [1147, 456], [1150, 498], [1180, 505], [1162, 540], [1185, 576],
        [1224, 588], [1165, 704], [1112, 696], [1040, 658], [986, 636],
        [1012, 560], [1032, 500], [1012, 476], [974, 469], [968, 396],
    ],
    3: [
        [917, 353], [963, 344], [974, 469], [965, 504], [942, 514],
        [894, 516], [902, 468],
    ],
    4: [
        [704, 578], [724, 568], [756, 580], [766, 564], [794, 572],
        [810, 558], [816, 526], [894, 516], [942, 514], [965, 504],
        [988, 470], [1012, 476], [1032, 500], [1012, 560], [986, 636],
        [944, 688], [900, 732], [868, 738], [812, 718], [748, 678],
        [712, 660], [706, 608],
    ],
    5: [
        [800, 376], [917, 353], [902, 468], [894, 516], [816, 526],
        [816, 444], [790, 420], [786, 392],
    ],
    6: [
        [816, 232], [850, 194], [898, 224], [956, 240], [962, 250],
        [990, 260], [1016, 298], [1024, 332], [963, 344], [917, 353],
        [813, 321], [818, 260],
    ],
    7: [
        [708, 248], [814, 264], [813, 321], [917, 353], [800, 376],
        [774, 382], [712, 362], [672.8, 349.8], [635.3, 334.3], [662, 304],
        [684, 302], [696, 270],
    ],
    8: [
        [690, 358], [774, 382], [790, 420], [816, 444], [816, 526],
        [810, 558], [794, 572], [766, 564], [756, 580], [724, 568],
        [704, 578], [698, 524], [692, 476], [672, 458], [692, 412],
    ],
    9: [
        [600.9, 394.2], [630.1, 403.2], [639.1, 413.6], [641.6, 405.6], [658.5, 406.5],
        [672.8, 349.8], [690, 358], [692, 412], [672, 458], [692, 476],
        [698, 524], [704, 578], [696, 598], [644, 606], [600, 584],
        [594, 514], [608, 496], [602, 444],
    ],
    # Exact traced horizontal-L polygon + small bottom tab from source/caty-deck/caty-feedback/caty-zona-10-trazo.jpg
    10: [
        [520.2, 331.2], [626.1, 362.7], [635.3, 334.3], [672.8, 349.8],
        [658.5, 406.5], [641.6, 405.6], [639.1, 413.6], [630.1, 403.2],
        [511.0, 366.5],
    ],
    11: [
        [484, 384], [511.0, 366.5], [600.9, 394.2], [602, 444], [608, 496],
        [594, 514], [600, 584], [606, 608], [554, 586], [492, 542],
        [460, 466], [476, 424],
    ],
    12: [
        [464, 286], [522, 232], [576, 206], [632, 208], [694, 224],
        [708, 248], [684, 302], [662, 304], [635.3, 334.3], [626.1, 362.7],
        [520.2, 331.2], [511.0, 366.5], [484, 384], [456, 348],
    ],
    13: [
        [364, 302], [464, 286], [456, 348], [484, 384], [460, 466],
        [392, 450], [368, 434], [362, 360], [354, 326],
    ],
    14: [
        [370, 62], [472, 118], [542, 138], [594, 146], [598, 184],
        [554, 190], [522, 232], [464, 286], [376, 300], [364, 236],
        [370, 152],
    ],
    15: [
        [94, 452], [124, 434], [144, 384], [176, 346], [234, 356],
        [306, 316], [364, 302], [354, 326], [362, 360], [368, 434],
        [326, 476], [296, 496], [234, 480], [166, 476], [116, 462],
    ],
}

# All 38 streets traced directly from the white lines on Slide 5 & markers on Slide 6 (1440x810 px)
STREET_PATHS_PX = {
    1: [[922, 246], [964, 250], [1024, 272], [1082, 302], [1142, 324], [1202, 354], [1262, 384], [1322, 412]],
    2: [[1138, 464], [1148, 424], [1160, 398], [1182, 392], [1214, 398], [1254, 416], [1310, 444]],
    3: [[1082, 302], [1096, 356], [1114, 414], [1132, 474], [1124, 514]],
    4: [[462, 302], [534, 314], [628, 334], [692, 352], [750, 368], [802, 376], [860, 362], [917, 353], [963, 344], [1028, 324], [1082, 302]],
    5: [[1124, 514], [1146, 526], [1164, 558], [1180, 582], [1216, 594]],
    6: [[1128, 536], [1138, 566], [1142, 602], [1134, 626]],
    7: [[1124, 536], [1116, 574], [1118, 608], [1130, 624]],
    8: [[1124, 528], [1100, 548], [1080, 568], [1062, 588]],
    9: [[100, 462], [142, 456], [146, 392], [164, 364], [190, 364], [202, 404], [242, 416], [286, 396], [336, 368], [362, 376], [420, 356], [472, 354], [528, 368], [584, 384], [646, 402], [684, 424], [734, 438], [786, 456], [834, 466], [898, 471], [974, 469], [992, 444], [1026, 434], [1074, 446], [1132, 464]],
    10: [[954, 248], [958, 294], [963, 344], [972, 406], [976, 464], [966, 496], [948, 512]],
    11: [[680, 488], [732, 502], [794, 516], [848, 524], [900, 516], [948, 512]],
    12: [[900, 516], [896, 562], [912, 590], [872, 594], [856, 610], [898, 636], [912, 656], [888, 646], [860, 654], [834, 644], [792, 654]],
    13: [[934, 248], [924, 296], [917, 353], [910, 412], [902, 471], [894, 518]],
    14: [[860, 362], [852, 418], [842, 472], [834, 524]],
    15: [[774, 382], [776, 408], [794, 428], [806, 452], [808, 486], [806, 520]],
    16: [[816, 236], [868, 232], [918, 242], [954, 248]],
    17: [[812, 168], [816, 236], [818, 274], [813, 321], [808, 356], [802, 376]],
    18: [[696, 302], [754, 310], [813, 321], [862, 334], [917, 353]],
    19: [[706, 248], [696, 302], [688, 350]],
    20: [[756, 372], [748, 416], [738, 466], [728, 516]],
    21: [[644, 244], [622, 294], [608, 344], [594, 392]],
    22: [[584, 316], [568, 364], [552, 414]],
    23: [[528, 250], [516, 316], [504, 366], [492, 412]],
    24: [[522, 236], [512, 290], [504, 344]],
    25: [[534, 246], [592, 266], [648, 286], [696, 302]],
    26: [[536, 224], [598, 242], [658, 260]],
    27: [[142, 384], [206, 344], [292, 314], [374, 294], [448, 266], [516, 224], [576, 202], [634, 214], [706, 232], [776, 226], [834, 204], [886, 164], [956, 174]],
    28: [[476, 288], [464, 346], [452, 396]],
    29: [[442, 272], [472, 248], [520, 216], [584, 184], [662, 184]],
    30: [[694, 354], [682, 404], [666, 444], [652, 464]],
    31: [[664, 346], [654, 384], [642, 416]],
    32: [[1096, 322], [1128, 338], [1166, 352]],
    33: [[828, 522], [832, 554], [836, 586]],
    34: [[1096, 354], [1132, 368], [1168, 384]],
    35: [[358, 314], [350, 346], [356, 376]],
    36: [[182, 372], [198, 412], [202, 444], [186, 456]],
    37: [[194, 244], [312, 222], [438, 198], [538, 192]],
    38: [[196, 152], [326, 152], [450, 156], [534, 174]],
}

# Verified real-world landmarks named by Caty Erhard in scripts & voice memo
LANDMARKS = [
    {
        "id": "arboleda",
        "name": "Arboleda",
        "category": "desarrollo",
        "zone": 3,
        "lat": 25.6492,
        "lon": -100.3540,
        "elevationUnits": 16,
        "linkedTowerId": "torre-arbol",
        "note": "Desarrollo caminable con Parque de Arboleda. Sección privada con Casa Club: Cássea, Dahlia, Magnolia, Uvah, El Árbol, La Nube y Aérea. Cruzando la calle: Luna y Roble 700. Dana queda aparte, arriba de la zona comercial.",
    },
    {
        "id": "punto-central",
        "name": "Punto Central",
        "category": "desarrollo",
        "zone": 3,
        "lat": 25.6462,
        "lon": -100.3558,
        "elevationUnits": 15,
        "linkedTowerId": "punto-central",
        "note": "Desarrollo de departamentos y usos mixtos contiguo a Arboleda, incluyendo Torre Ventum.",
    },
    {
        "id": "jw-marriott",
        "name": "JW Marriott Monterrey Valle",
        "category": "hotel",
        "zone": 3,
        "lat": 25.6510,
        "lon": -100.3526,
        "elevationUnits": 16,
        "note": "Hotel insignia sobre Av. Ricardo Margáin junto a Arboleda.",
    },
    {
        "id": "club-campestre",
        "name": "Club Campestre de Monterrey",
        "category": "club",
        "zone": 2,
        "lat": 25.6438,
        "lon": -100.3452,
        "elevationUnits": 10,
        "note": "Club de golf privado en el corazón de la Zona 2, frente a San Patricio.",
    },
    {
        "id": "parque-rufino-tamayo",
        "name": "Parque Rufino Tamayo",
        "category": "parque",
        "zone": 1,
        "lat": 25.6458,
        "lon": -100.3304,
        "elevationUnits": 8,
        "note": "Parque icónico de Valle Oriente, rodeado de corporativos y torres.",
    },
    {
        "id": "fashion-drive",
        "name": "Fashion Drive / Plaza Fiesta San Agustín",
        "category": "comercio",
        "zone": 1,
        "lat": 25.6502,
        "lon": -100.3358,
        "elevationUnits": 12,
        "note": "Corredor comercial y de restaurantes en el centro de Valle Oriente.",
    },
    {
        "id": "torre-koi",
        "name": "Torre KOI / Distrito Valle Oriente",
        "category": "corporativo",
        "zone": 1,
        "lat": 25.6442,
        "lon": -100.3322,
        "elevationUnits": 24,
        "note": "Referente corporativo y de departamentos en Valle Oriente.",
    },
    {
        "id": "hospital-angeles-vo",
        "name": "Hospital Ángeles Valle Oriente",
        "category": "hospital",
        "zone": 1,
        "lat": 25.6426,
        "lon": -100.3268,
        "elevationUnits": 12,
        "note": "Hospital en Valle Oriente (por confirmar con Caty qué hospital destacar en pantalla).",
    },
    {
        "id": "egade-tec",
        "name": "EGADE / Tecnológico de Monterrey (Valle Oriente)",
        "category": "educacion",
        "zone": 1,
        "lat": 25.6456,
        "lon": -100.3238,
        "elevationUnits": 12,
        "note": "Sede EGADE Business School en Valle Oriente.",
    },
    {
        "id": "limite-walmart-costco",
        "name": "Límite San Pedro–Monterrey (Costco / Walmart)",
        "category": "hito",
        "zone": 1,
        "lat": 25.6406,
        "lon": -100.3198,
        "elevationUnits": 10,
        "note": "Referencia de la nota de voz de Caty sobre el límite San Pedro–Monterrey en el estacionamiento entre Costco y Walmart (punto exacto por confirmar).",
    },
    {
        "id": "punto-valle",
        "name": "Punto Valle",
        "category": "comercio",
        "zone": 6,
        "lat": 25.6579,
        "lon": -100.3578,
        "elevationUnits": 13,
        "note": "Town center y corredor gastronómico sobre Río Missouri en Zona 6.",
    },
    {
        "id": "hospital-zambrano",
        "name": "Hospital Zambrano Hellion TecSalud",
        "category": "hospital",
        "zone": 1,
        "lat": 25.6502,
        "lon": -100.3396,
        "elevationUnits": 12,
        "note": "Hospital en Valle Oriente sobre Av. Batallón de San Patricio (por confirmar con Caty qué hospital destacar en pantalla).",
    },
    {
        "id": "club-alpino-chipinque",
        "name": "Club Alpino Chipinque",
        "category": "club",
        "zone": 4,
        "lat": 25.6305,
        "lon": -100.3602,
        "elevationUnits": 18,
        "note": "Club social y deportivo en la zona de montaña de Chipinque / Valle de San Ángel.",
    },
    {
        "id": "parque-los-olivos",
        "name": "Parque Los Olivos",
        "category": "parque",
        "zone": 5,
        "lat": 25.6455,
        "lon": -100.3658,
        "elevationUnits": 9,
        "note": "Sobre Av. Jerónimo Siller, junto a la iglesia Nuestra Señora Reina de los Ángeles.",
    },
    {
        "id": "parque-el-caido",
        "name": "Parque El Caído",
        "category": "parque",
        "zone": 5,
        "lat": 25.6410,
        "lon": -100.3672,
        "elevationUnits": 9,
        "note": "Parque vecinal sobre Av. Alfonso Reyes en Zona 5.",
    },
]


def polygon_centroid(pts):
    x = sum(p[0] for p in pts) / len(pts)
    y = sum(p[1] for p in pts) / len(pts)
    return [round(x, 1), round(y, 1)]


def polygon_bbox(pts):
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    return {
        "minX": min(xs),
        "minY": min(ys),
        "maxX": max(xs),
        "maxY": max(ys),
        "width": round(max(xs) - min(xs), 1),
        "height": round(max(ys) - min(ys), 1),
    }


def main():
    # Print control point residuals
    print("Georeferencing residuals:")
    for name, px, py, lat, lon in CONTROL_POINTS:
        plon, plat = px_to_wgs84(px, py)
        dlat_m = (plat - lat) * METERS_PER_DEG_LAT
        dlon_m = (plon - lon) * METERS_PER_DEG_LON
        print(f"  {name:34s}: err={math.hypot(dlat_m, dlon_m):5.1f}m")

    zones_out = []
    for z in ZONES_SRC:
        num = z["zone"]
        meta = ZONE_META[num]
        poly_px = ZONE_POLYGONS_PX[num]
        poly_wgs84 = [px_to_wgs84(x, y) for x, y in poly_px]
        poly_world = [wgs84_to_world(lon, lat) for lon, lat in poly_wgs84]
        center_px = polygon_centroid(poly_px)
        center_wgs84 = px_to_wgs84(center_px[0], center_px[1])
        center_world = wgs84_to_world(center_wgs84[0], center_wgs84[1])

        ox, oy, oz = meta["cameraOffset"]
        zones_out.append({
            "zone": num,
            "name": z["name"],
            "shortName": meta["shortName"],
            "episode": meta["episode"],
            "color": meta["color"],
            "stroke": meta["stroke"],
            "summary": meta["summary"],
            "highlights": meta["highlights"],
            "streetNumbers": meta["streetNumbers"],
            "scriptAvenueOrder": meta["scriptAvenueOrder"],
            "polygonPx": poly_px,
            "polygonWgs84": poly_wgs84,
            "polygonWorld": poly_world,
            "centerPx": center_px,
            "centerWgs84": center_wgs84,
            "centerWorld": center_world,
            "bboxPx": polygon_bbox(poly_px),
            "cameraPreset": {
                "position": [round(center_world[0] + ox, 1), oy, round(center_world[1] + oz, 1)],
                "target": [center_world[0], 10, center_world[1]],
            },
        })

    streets_out = []
    for s in STREETS_SRC:
        num = s["number"]
        path_px = STREET_PATHS_PX[num]
        path_wgs84 = [px_to_wgs84(x, y) for x, y in path_px]
        path_world = [wgs84_to_world(lon, lat) for lon, lat in path_wgs84]
        streets_out.append({
            "number": num,
            "name": s["name"],
            "labelMarkersPx": s["label_markers_px"],
            "pathPx": path_px,
            "pathWgs84": path_wgs84,
            "pathWorld": path_world,
        })

    landmarks_out = []
    for lm in LANDMARKS:
        px = wgs84_to_px(lm["lon"], lm["lat"])
        wx, wz = wgs84_to_world(lm["lon"], lm["lat"])
        landmarks_out.append({
            **lm,
            "px": px,
            "worldPosition": [wx, lm["elevationUnits"], wz],
        })

    output = {
        "meta": {
            "slideSizePx": [1440, 810],
            "originWgs84": [ORIGIN_LON, ORIGIN_LAT],
            "scaleMetersPerUnit": SCALE_M_PER_UNIT,
            "credit": "Caty Erhard · Asesora inmobiliaria certificada",
            "classificationNote": "Las 15 zonas y las 38 calles de este mapa son una clasificación propia de Caty Erhard, desarrollada a partir de su experiencia como asesora inmobiliaria en San Pedro Garza García. No corresponden a la división oficial del municipio (6 sectores, K1 a K6).",
            "contact": {
                "phone": "81 8087 2002",
                "email": "cerhard@ametria.mx",
                "handle": "@catyerhard",
            },
        },
        "zones": zones_out,
        "streets": streets_out,
        "landmarks": landmarks_out,
    }

    out_path = ROOT / "data" / "san-pedro-map-data.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(output, ensure_ascii=False, indent=2) + "\n")
    print(f"Wrote {out_path} ({len(zones_out)} zones, {len(streets_out)} streets, {len(landmarks_out)} landmarks)")


if __name__ == "__main__":
    main()
