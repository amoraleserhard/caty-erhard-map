"""Blender 5 · Centrito, Del Valle and El Capitán. Coordinates east/up/south.
Run /opt/homebrew/bin/blender --background --python scripts/build_centrito_del_valle_2026.py
All inputs are local. Footprints and paths © OpenStreetMap contributors, ODbL.
Reference photographs inform modeled details only. No photographs are embedded.
"""
import ast
import json
import logging
import re
import struct
import sys
from collections import Counter
from math import cos, sin, pi, tau, radians
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector, geometry
from mathutils.bvhtree import BVHTree

HERE = Path(__file__).resolve().parent
MODELS = HERE.parent / "public/models"
OUT = MODELS / "district-centrito-del-valle-2026.glb"
MASKS = MODELS / "district-centrito-masks.json"
EXISTING = ("san-pedro-west-2026", "skyline-2026-perimeter",
            "modern-corridor-2026", "corridor-landmarks-2026")
# West's guarded module exposes the common DEM, PBR textures and indexed mesh
# primitives. Its assembly, export, masks and preview functions are never run.
sys.dont_write_bytecode = True
sys.path.insert(0, str(HERE))
import build_san_pedro_west_2026 as w
from build_san_pedro_west_2026 import (
    add, sub, mul, mix, length, right, ccw, edges, xyz, circle, offset, polar,
    wall, cap, solid, face, bar, block, rim, beam, pane, oak, planter, ledge,
    flat_roof, grade, inside, clearance, rng, palette, parts, sources, survey,
    textures, gltf, BinaryData, encode_scene_primitives, DRACO, DARK, TEAL,
    SILVER, GLOW, WARM, WATER, RAIL, BRONZE,
)

TAN = 433919600
PLAZA = "Plaza Tanaráh"
PARK = "Parque El Capitán"
O2 = "Plaza O2 · Vasconcelos"
REFS = {
    PLAZA: ["https://www.pincali.com/inmueble/renta-de-local-plaza-tanarah",
            "https://www.pincali.com/en/home/local-en-renta-planta-baja-plaza-tanarah-san-pedro-garza-garcia-nl"],
    PARK: ["https://gdu.com.mx/en/project/arroyo-el-capitan-park/",
           "https://www.milenio.com/politica/san-pedro-desmiente-lago-parque-capitan-contaminado"],
    O2: ["https://www.minube.com/rincon/plaza-o2-vasconcelos-a3664108",
         "https://www.pincali.com/inmueble/oficina-venta-en-plaza-o2-vasconcelos-6-900-000",
         "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/18/111736/57986"],
}
palette.update({
    "Travertine": palette[w.STONE], "Fascia": ("934734", .22, .52),
    "Tartan": ("ac4535", .02, .81), "Sail": ("ffdf89", .01, .63),
    "Lagoon": ("49a9bf", .06, .73), "Ochre": ("f1b642", .03, .65),
    "Froth": ("d3eddf", .08, .22), "Bank": ("687e44", .01, .95, "leaf"),
    "Panel": ("43536a", .38, .18), "Ivory": ("f5f2e8", .07, .41),
})


def read_doc(path):
    with path.open("rb") as f:
        magic, version, size, n, fmt = struct.unpack("<4sIII4s", f.read(20))
        assert (magic, version, size, fmt) == (b"glTF", 2, path.stat().st_size, b"JSON")
        return json.loads(f.read(n))


def bbox(points):
    x, z = zip(*points)
    return min(x), max(x), min(z), max(z)


def meets(a, b):
    return a[0] < b[1] and b[0] < a[1] and a[2] < b[3] and b[2] < a[3]


def mesh_bounds(doc, node):
    # The four input GLBs bake their coordinates in map space.
    assert not set(node).intersection(("translation", "rotation", "scale", "matrix"))
    prims = doc["meshes"][node["mesh"]]["primitives"]
    acc = [doc["accessors"][p["attributes"]["POSITION"]] for p in prims]
    return bbox([(a[k][0], a[k][2]) for a in acc for k in ("min", "max")])


def overlaps(p, q):
    # Strict interior intersection. Adjacent storefronts may share a wall.
    if not meets(bbox(p), bbox(q)):
        return False
    def triangles(poly):
        for tri in geometry.tessellate_polygon([[Vector(v) for v in poly]]):
            yield [poly[i] for i in tri]
    for a in triangles(p):
        for b in triangles(q):
            for c, d in list(edges(a)) + list(edges(b)):
                nx, nz = right(c, d)
                u, v = [[x*nx + z*nz for x, z in t] for t in (a, b)]
                if min(max(u), max(v)) - max(min(u), min(v)) < 1e-5:
                    break
            else:
                return True
    return False


def candidates():
    tree = ast.parse(Path(w.__file__).read_text())
    groups = next(s.value for s in tree.body if isinstance(s, ast.Assign)
                  and getattr(s.targets[0], "id", "") == "districts")
    west = {i for group in groups.values for i in ast.literal_eval(group)}
    bridge = {i for s in ast.walk(tree) if isinstance(s, ast.keyword)
              and s.arg == "osmWays" for i in ast.literal_eval(s.value)}
    reserved = west | bridge
    boxes = {}
    for layer in EXISTING:
        doc = read_doc(MODELS / (layer + ".glb"))
        live = set()
        for node in doc["nodes"]:
            for item in node.get("extras", {}).get("features", []):
                live.update(item.get("osmWays", []))
                if "osmId" in item:
                    live.add(item["osmId"])
            live.update(map(int, re.findall(r"\b\d{7,11}\b", node["name"])))
            boxes[layer, node["name"]] = mesh_bounds(doc, node)
        if layer.startswith("san-pedro-west"):
            assert reserved <= live, ("West source and GLB differ", reserved-live)
        reserved.update(live)
        print(layer, len(doc["nodes"]), "bounds,", len(live), "known ways")
    rows = {}
    excluded = []
    for b in survey["buildings"]:
        if b["zone"] not in (6, 7):
            continue
        key = b["osmId"]
        p = w.outlines[key]
        if key in reserved:
            excluded.append(key)
            continue
        for (layer, name), box in boxes.items():
            if not meets(bbox(p), box):
                continue
            if layer.startswith("san-pedro-west"):
                # Cluster boxes include entire streets of unrelated parcels.
                assert not any(overlaps(p, w.outlines[i]) for i in west), key
            else:
                x,X,z,Z = box
                ids = [int(k) for k in re.findall(r"\b\d{7,11}\b", name)]
                if ids and all(i in w.outlines and not overlaps(p,w.outlines[i]) for i in ids):
                    continue
                if not overlaps(p, [(x,z),(X,z),(X,Z),(x,Z)]):
                    continue
                raise ValueError(f"Review overlap {key} with {layer} / {name}")
        assert abs(grade(b["centerXZ"])-b["groundY"]) < .012
        assert key not in rows
        rows[key] = b
    assert {581312654, 579719183} <= set(excluded)
    print("Excluded", len(excluded), "existing ways. Remaining", Counter(b["zone"] for b in rows.values()))
    return rows


def skirt(p, y, h=.11):
    solid(p, y-2.5, 2.5+h, "Travertine", "Walk", True)
    return y+h


def context(b, p):
    key = b["osmId"]
    if key == 169155612:
        # Sport City's existing canopy projects across this parcel. Preserve
        # the exact OSM foundation and recess only the adjacent shop wall.
        y = skirt(p, b["groundY"], .055)
        a,c = [tuple(q) for q in b["footprintXZ"][:2]]
        inset = mul(right(a,c),-.87)
        p = [add(v,inset) if v in (a,c) else v for v in p]
    else:
        y = skirt(p, b["groundY"])
    height = b["groundY"]+b["heightM"]/5-y
    levels = int(b["levels"] or max(2, round(height/.88)))
    pitch = height/levels
    stone = ("Travertine", "Limestone", "Porcelain", "Concrete")[key % 4]
    screen = ("Cedar", BRONZE, "Graphite", "Pewter")[key//4 % 4]
    glazing = (DARK, TEAL, SILVER)[key//7 % 3]
    front = max(edges(p), key=lambda e: length(*e))
    for a, end in edges(p):
        span = length(a, end)
        if span < .85:
            wall(a, end, y, height, stone)
            continue
        # Keep projections on the parcel side for tight and shared edges.
        n = right(a, end)
        clear = key != 169155612 and all(not inside(add(mix(a,end,t),mul(n,.2)), q)
                    for q in neighbors[key] for t in (.05,.25,.5,.75,.95))
        for i in range(levels):
            base = y+i*pitch
            band = pitch*(.16 if not i else .23)
            wall(a,end,base+pitch-band,band,stone)
            bays = max(1, round(span/(1.44 if not i else 1.13)))
            for j in range(bays):
                l,r = mix(a,end,j/bays),mix(a,end,(j+1)/bays)
                if i and (j+key)%5 == 0:
                    wall(l,r,base,pitch-band,stone)
                    continue
                stop = mix(l,r,.915)
                pane(l,stop,base,pitch-band,glazing if i else "ShopGlass",lights=.23)
                wall(stop,r,base,pitch-band,screen if i else stone)
                if clear and i and key%3 == 0:
                    bar(stop,add(stop,mul(n,.105)),base,pitch-band,.047,screen)
        if clear and (a,end)==front:
            a1,b1 = mix(a,end,.12),mix(a,end,.88)
            bar(a1,b1,y+pitch*.80,.066,.39,screen,True)
            for t in (.07,.93):
                c = mix(a,end,t)
                bar(c,add(c,mul(n,.138)),y,pitch,.105,stone)
            if key%2:
                for t in (.24,.31,.38,.45,.52,.59,.66,.73):
                    c = mix(a1,b1,t)
                    bar(c,add(c,mul(n,.26)),y+pitch*.86,.059,.055,"Cedar")
    flat_roof(p,y+height,service=key%4 != 2)


def tanarah(b, p):
    # Continuous concave gallery, white ribbon fascias, red-brown cornice,
    # freestanding blade marker and planted forecourt. No hotel duplication.
    y = skirt(p,b["groundY"])
    pitch = .79
    for i in range(3):
        base = y+pitch*i
        for a,c in edges(p):
            if length(a,c)<.9:
                wall(a,c,base,pitch,"Ivory")
                continue
            w.bay(a,c,base,pitch-.175,TEAL if i else DARK,pitch=1.38,fins="Ivory",lights=.23)
            wall(a,c,base+pitch-.175,.175,"Ivory")
        ledge(p,base+pitch-.175,.175,.17,"Ivory",underside=True)
    top = y+3*pitch
    flat_roof(p,top)
    rim(p,top+.02,.175,.104,"Fascia")
    # The inner edge chain runs from the western entry to the east wing.
    inner = [tuple(q) for q in b["footprintXZ"][:12]]
    for a,c in zip(inner,inner[1:]):
        n=right(c,a)
        for i in (1,2):
            h = y+pitch*i
            v,u = add(a,mul(n,.34)),add(c,mul(n,.34))
            bar(v,u,h-.11,.11,.72,"Ivory",True,"Walk")
            v,u = add(v,mul(n,.33)),add(u,mul(n,.33))
            bar(v,u,h,.18,.04,RAIL)
            bar(v,u,h+.18,.025,.04,"Silver")
        for j in range(max(1,round(length(a,c)/1.72))):
            k=mix(a,c,j/max(1,round(length(a,c)/1.72)))
            block(add(k,mul(n,.52)),.095,.095,y,2*pitch,"Ivory")
    court = [(96.67,-96.35),*inner[2:9],(110.27,-108.38),(110.27,-94.5),(96.67,-94.5)]
    solid(court,y-.49,.465,"Road","Walk")
    island = [(98.9,-98.85),(100.32,-102.76),(104.28,-105.43),(109.48,-105.5),(109.48,-98.65)]
    solid(island,y-.022,.04,"Putty","Road")
    for k in range(10):
        x=101.4+.77*k
        bar((x,-102.65),(x,-104.45),y+.019,.012,.033,"Ivory")
    for z in (-97.9,-96.12):
        for x in (99.35,106.88):
            planter((x-1.52,z),(x+1.52,z),y,.53)
    for x,z in ((98.9,-97.86),(107.3,-97.87),(102.45,-105.85)):
        oak((x,z),y,1.43)
    block((97.52,-95.02),.86,.21,y-.027,2.54,"Ivory")
    for i in range(6):
        block((97.52,-94.903),.18+.09*(i%3),.038,y+.51+.265*i,.129,"Fascia")


# Ring and hotel fitted to the roof and courtyard visible on Esri World Imagery,
# z18, tiles 57986/111735–6. The directory pin is on the avenue to the west.
# OSM has no complete building ring here. Keep the adjoining showroom free.
O2_CENTER = (-277.65, -42.65)
HOTEL = (-280.3,-49.05)


def hotel_ring(r):
    return [add(HOTEL,(r*(3.22*cos(a)*.9+1.78*sin(a)*.435),
                         r*(-3.22*cos(a)*.435+1.78*sin(a)*.9)))
            for a in (tau*i/44 for i in range(44))]


def arc(r, start, end, n):
    return [polar(O2_CENTER,r,radians(start+(end-start)*i/n)) for i in range(n+1)]


def oxygen():
    y = round(grade(O2_CENTER),2)
    w.group = O2
    sources[O2].append(dict(name=O2, centerXZ=O2_CENTER, groundY=y, references=REFS[O2],
                            basis="Photographic reference, approximate aerial outline and heights"))
    floor = skirt(circle(O2_CENTER, 7.34, 72), y)
    # Radiating paving joints and warm seating islands.
    for i in range(20):
        bar(O2_CENTER,polar(O2_CENTER,4.72,i*tau/20),floor,.012,.023,"Putty")
    for s in (-1,1):
        planter(add(O2_CENTER,(s*2.85,-1.12)),add(O2_CENTER,(s*2.85,1.12)),floor,.58)
        oak(add(O2_CENTER,(s*2.85,.45)),floor+.16,1.62)
        for z in (-1.35,1.35):
            c=add(O2_CENTER,(s*1.48,z))
            solid(circle(c,.28,14),floor,.19,"Cedar")
            for angle in (0,pi/2,pi,3*pi/2):
                block(polar(c,.42,angle),.16,.16,floor,.12,"Iron","Cedar")
            beam(xyz(c,floor),xyz(c,floor+.75),.023,"Silver")
            for a,b in edges(circle(c,.62,8)):
                face("Sail",[xyz(a,floor+.62),xyz(c,floor+.79),xyz(b,floor+.62)])
    pitch = .81
    for start,end,count in ((-10,68,10),(112,228,14)):
        back = arc(7.28,start,end,count)
        shop = arc(5.07,start,end,count)
        rail = arc(4.49,start,end,count)
        ring = back + rail[::-1]
        assert not overlaps(ring,w.outlines[617510761])
        for j in range(5):
            level = floor+j*pitch
            for i in range(count):
                a,b = back[i:i+2]
                c,d = shop[i:i+2]
                pane(a,b,level,pitch-.105,SILVER,lights=.15)
                pane(d,c,level,pitch-.105,DARK,lights=.22)
                if i%3==1:
                    bar(c,mix(c,d,.62),level,.705,.07,"Cedar")
                bar(a,polar(a,.13,radians(start+(end-start)*i/count)),level,.71,.059,"Ivory")
                block(rail[i],.068,.068,level,.71,"Iron")
                if j:
                    u,v=rail[i:i+2]
                    bar(u,v,level,.214,.033,RAIL)
                    bar(u,v,level+.214,.024,.049,"Graphite")
            for i in (0,-1):
                bar(back[i],rail[i],level,.71,.091,"Concrete")
            solid(ring,level+.705,.105,"Ivory","Walk",True)
        top = floor+pitch*5
        rim(ring,top,.115,.059,"Ivory")
        for i in range(1,count,3):
            bar(shop[i],back[i],top,.165,.095,"Concrete")
        for i in (2,count-2):
            w.plant_room(mix(shop[i],back[i],.5),.86,.74,top)
        # Stair cores flank the southern opening.
        endpt = rail[-1] if start < 0 else rail[0]
        dx = -1 if start < 0 else 1
        block(endpt,.22,1.44,floor,4.59,"Board")
        for j in range(9):
            c = add(endpt,(dx*.42,(-1)**j*.64))
            d = add(endpt,(dx*.42,(-1)**(j+1)*.64))
            for t in range(8):
                block(mix(c,d,t/8),.64,.18,floor+(j+t/8)*pitch/2,.063,"Graphite")
            for side in (.11,.74):
                beam(xyz(add(c,(dx*(side-.42),0)),floor+j*pitch/2+.2),
                     xyz(add(d,(dx*(side-.42),0)),floor+(j+1)*pitch/2+.2),.02,"Silver")
        block(add(endpt,(dx*.4,0)),1.04,1.77,floor+4.57,.082,"Concrete")
    for start,end in ((68,112),(228,350)):
        for j in (1,2):
            level=floor+j*pitch
            ring=arc(5.31,start,end,20)+arc(4.55,end,start,20)
            solid(ring,level-.088,.088,"Graphite","Walk",True)
            rim(ring,level,.203,.039,RAIL)
            rim(ring,level+.203,.022,.04,"Iron")
        for pt in arc(4.98,start,end,5)[1:-1]:
            block(pt,.09,.09,floor,2*pitch,"Concrete")

    # Hotel Habita's staggered white panels, dark ribbon windows and
    # open rooftop terrace under the projecting elliptical lid.
    ring = hotel_ring(1)
    assert not overlaps(ring,w.outlines[617510761])
    skirt(ring,y)
    for j in range(8):
        level=floor+j*.715
        for i,(a,b) in enumerate(edges(ring)):
            if j<2 or (i+3*j)%7 in (1,2,4):
                pane(a,b,level,.63,TEAL,count=1,lights=.13)
            else:
                wall(a,b,level,.63,"Ivory")
        solid(hotel_ring(1.016),level+.63,.085,"Ivory","Concrete",True)
    top=floor+8*.715
    solid(hotel_ring(.61),top,.69,DARK)
    rim(hotel_ring(.99),top,.22,.037,RAIL)
    for c in hotel_ring(.85)[::4]:
        block(c,.051,.051,top,.69,"Silver")
    solid(hotel_ring(1.085),top+.69,.102,"Ivory","Porcelain",True)
    solid(hotel_ring(.33),top+.792,.22,"Board","Gravel")
    return y

# Cached projection of OSM relation 20397542 v2 (three outer ways), pond,
# paths, crossing, channel and playground. No network needed during export.
WAYS = {
    433872790: [
        (-163.36,-355.29),(-162.47,-355.14),(-144.45,-362.17),(-144.23,-362.75),(-144.23,-363.39),
        (-148.08,-370.14),(-150.57,-373.78),(-153.4,-376.69),(-162.72,-384.42),(-171.65,-393.5),
        (-184.13,-406.55),(-188.9,-412.01),(-197.82,-412.41),(-203.88,-413.53),(-207.73,-415.23),
        (-214.11,-419.44),(-219.58,-423.32),(-224.35,-428.33),(-225.61,-429.02),(-227.67,-429.23),
        (-229.68,-428.55),(-234.32,-424.69),(-238.88,-420.02),(-247.26,-412.93),(-252.52,-410.02),
        (-259.1,-408.46),(-261.86,-400.39),(-264.44,-397.38),(-268.35,-396.09),(-276.8,-389.47),
        (-278.56,-388.48),(-280.36,-366.33),(-279.93,-365.6),(-278.34,-364.21),(-276.85,-364.11),
        (-272.36,-368.97),(-266.88,-375.14),(-252.45,-385.35),(-243.21,-389.18),(-243.85,-392.3),
        (-237.31,-394.36),(-237.38,-396.62),(-237.53,-402.58),(-234.18,-403.43),(-232.37,-406.32),
        (-221.46,-405.17),(-221.75,-400.15),(-218.54,-399.46),(-218.32,-400.41),(-213.09,-399.13),
        (-213.63,-397.01),(-211.47,-396.54),(-212.41,-392.77),(-222.23,-395.2),(-222.39,-390.57),
        (-207.68,-386.64),(-198.69,-384.11),(-171.6,-367.23),],
    582960341: [
        (-127.21,-351.83),(-133.83,-359.31),(-135.5,-360.9),(-136.95,-361.56),(-138.48,-361.96),
        (-140.42,-362.02),(-142.45,-361.54),(-161.89,-353.95),(-162.19,-353.24),(-160.01,-347.98),
        (-159.27,-347.63),(-150.12,-348.08),(-146.42,-347.99),(-142.58,-347.49),(-139.03,-346.73),
        (-133.83,-345.53),(-128.96,-344.13),(-124.83,-343.98),(-123.96,-346.62),(-122.71,-348.12),
],
    634405640: [
        (-159.35,-345.13),(-158.99,-345.98),(-158.49,-346.42),(-150.1,-347.03),(-146.48,-346.81),
        (-140.12,-345.83),(-139.28,-344.87),(-138.62,-328.57),(-139.22,-323.45),(-140.58,-317.57),
        (-141.74,-314.15),(-157.91,-319),(-157.44,-320.84),(-156.45,-327.93),(-156.57,-331.13),
],
    546928000: [
        (-150.19,-352.42),(-156.04,-354.8),(-157.55,-357.82),(-158.93,-361.77),(-159.19,-364.92),
        (-159.7,-366.66),(-160.35,-367.99),(-160.96,-368.88),(-161.66,-369.52),(-163.03,-370.29),
        (-164.39,-370.6),(-170.22,-372.43),(-181.3,-377.91),(-191.39,-385.8),(-195.97,-388.39),
        (-198.14,-389.16),(-199.48,-390.35),(-200.79,-393.25),(-201.78,-395.84),(-202.13,-397.7),
        (-202.35,-399.58),(-202.03,-404),(-202.36,-406.33),(-203.07,-408.27),(-203.54,-409.06),
        (-204.46,-409.75),(-205.34,-410.26),(-207.53,-411.07),(-214.82,-414.03),(-223.35,-417.66),
        (-225.21,-418.53),(-227.38,-420.4),(-228.82,-422.13),(-229.7,-424.94),(-230.12,-428.2),
],
    633389716: [
        (-200.3,-400.87),(-199.19,-399.94),(-197.19,-398.49),(-195.82,-398.3),(-194.43,-398.69),
        (-192.12,-400.36),(-190.7,-400.77),(-189.12,-400.37),(-187.91,-398.66),(-186.15,-396.19),
        (-184.79,-395.27),(-182.01,-394.76),(-179.74,-393.95),(-178.46,-392.12),(-176.14,-387.71),
        (-174.1,-385.85),(-171.69,-385.46),(-169.28,-385.57),(-166.88,-384.9),(-164.89,-383.14),
        (-163.81,-381.31),(-163.18,-379.38),(-161.78,-378.21),(-160.48,-377.96),(-159.25,-377.5),
        (-158.41,-376.34),(-157.34,-375.15),(-155.28,-374.29),(-152.98,-373.82),(-151.73,-372.85),
        (-150.79,-371.31),(-150.44,-369.17),(-149.19,-367.48),(-147.97,-366.13),(-147.5,-365.02),
        (-147.4,-364.17),(-147.55,-362.69),(-147.62,-361.15),],
    1013798655: [
        (-156.59,-377.27),(-158.36,-377.7),(-160.94,-377.49),(-163.05,-376.82),(-164.71,-376.04),
        (-166.61,-374.48),(-168.41,-371.44),(-169.32,-368.19),(-169.22,-366.63),],
    1092452183: [
        (-151.94,-326.84),(-147.84,-327.63),(-145.45,-327.68),(-144.21,-327.21),(-142.97,-326.78),
        (-142.2,-326.86),(-141.26,-327.25),(-140.4,-327.93),(-139.72,-328.4),(-139.07,-328.45),
        (-137.99,-328.47),],
    1092452184: [
        (-151.99,-346.71),(-152.38,-345.67),(-153.06,-342.69),(-153.1,-340.3),(-152.55,-337.96),
        (-152.59,-333.9),(-152.55,-329.89),(-152.25,-328.91),(-151.94,-326.84),(-151.73,-325.46),
        (-152.42,-322.51),(-153.49,-320.51),(-153.92,-318.57),(-154.21,-317.27),(-154.89,-312.35),
],
    1264717651: [
        (-159.37,-376.63),(-159.84,-376.95),(-160.43,-377.06),(-161.15,-377.01),(-162.1,-376.84),
        (-163.37,-376.78),(-163.87,-376.87),(-164.77,-377.14),(-165.51,-377.47),(-166.02,-377.7),
        (-166.57,-378.09),(-167.17,-378.33),(-167.68,-378.51),(-168.13,-378.62),(-168.58,-378.68),
        (-169.05,-378.62),(-169.43,-378.54),(-169.59,-378.46),(-169.87,-378.31),(-170.06,-378.05),
        (-170.18,-377.82),(-170.26,-377.44),(-170.24,-377.09),(-170.13,-376.74),(-169.88,-376.35),
        (-169.44,-376.11),(-168.58,-375.78),(-167.67,-375.64),(-166.71,-375.64),(-165.89,-375.58),
        (-164.73,-375.09),(-164.25,-374.87),(-163.56,-374.45),(-162.77,-373.59),(-161.83,-373.02),
        (-160.84,-372.58),(-159.67,-372.26),(-158.65,-371.73),(-157.67,-370.86),(-156.88,-369.95),
        (-156.38,-369.27),(-155.82,-367.9),(-155.5,-365.65),(-155.29,-364.35),(-154.95,-363.57),
        (-154.27,-362.63),(-153.82,-362.2),(-153.01,-361.71),(-152.3,-361.51),(-151.47,-361.49),
        (-150.6,-361.5),(-149.71,-361.63),(-149.12,-361.94),(-148.27,-362.58),(-147.86,-363.13),
        (-147.57,-363.86),(-147.55,-364.64),(-147.64,-365.18),(-147.87,-365.77),(-148.31,-366.13),
        (-148.81,-366.35),(-149.58,-366.52),(-150.31,-366.82),(-151.07,-367.34),(-151.51,-367.98),
        (-151.78,-368.72),(-151.87,-369.49),(-151.8,-370.18),(-151.89,-371.05),(-152.43,-372.05),
        (-153,-372.48),(-153.98,-373.11),(-155.31,-373.36),(-157.45,-374.13),(-158.27,-374.76),
        (-158.93,-375.99),(-159.37,-376.63),],
    1300635632: [
        (-170.02,-385.04),(-171.06,-385.14),(-173.69,-385.27),(-173.86,-385.24),(-174.14,-385.11),
        (-174.4,-384.87),(-174.56,-384.67),(-174.59,-384.35),(-174.57,-383.8),(-174.41,-383.15),
        (-174.02,-382.44),(-173.35,-381.62),(-172.32,-380.65),(-171.31,-379.98),(-170.47,-379.63),
        (-168.72,-379.28),(-167.58,-379.08),(-166.81,-378.89),(-166.1,-378.64),(-163.97,-377.82),
        (-163.8,-377.77),(-163.68,-377.77),(-163.64,-377.81),(-163.62,-377.91),(-163.73,-378.62),
        (-164.36,-380.76),(-165.02,-382.13),(-166.82,-384.34),(-167.05,-384.5),(-167.37,-384.64),
        (-170.02,-385.04),],
    1502109418: [
        (-150.58,-348.5),(-145.58,-348.47),(-142.2,-347.9),(-141.05,-347.64),(-137.6,-346.87),
        (-135.56,-346.43),(-134.35,-346.23),(-131.51,-345.61),(-128.69,-345.18),(-126.66,-345.14),
        (-125.55,-345.34),(-124.98,-345.8),(-124.69,-346.41),(-124.62,-347.15),(-125.05,-348.28),
        (-129.21,-353.44),(-135.18,-359.89),(-137.88,-361.44),(-141.26,-361.55),(-146.69,-359.42),
        (-151.28,-357.67),(-154.58,-356.41),],
}

GROUNDS = [WAYS[i] for i in (433872790,582960341,634405640)]
POND = WAYS[1264717651][:-1]
PLAY = WAYS[1300635632][:-1]
LAKE = (-159.2,-372.5)
BANK = round(grade(LAKE),2)+.38


def terrain(p):
    # Flatten only the pond terrace. The three park parcels span several
    # horizontal DEM samples, including the slope upstream of the bridge.
    k = max(0,min(1,(length(p,LAKE)-18)/12))
    return BANK + k*k*(3-2*k)*(grade(p)+.14-BANK)


def drape(p):
    x,X,z,Z = bbox(p)
    pts=p+[(i,j) for i in range(int(x),int(X),2) for j in range(int(z),int(Z),2)
           if inside((i,j),p)]
    vs,_,fs,*_ = geometry.delaunay_2d_cdt([Vector(a) for a in pts],[],[list(range(len(p)))],1,.0001)
    for f in fs:
        poly=ccw([tuple(vs[i]) for i in f])
        face("Lawn",[xyz(a,terrain(a)) for a in poly[::-1]])
    for a,b in edges(ccw(p)):
        face("Bank",[xyz(a,terrain(a)-.6),xyz(a,terrain(a)),xyz(b,terrain(b)),xyz(b,terrain(b)-.6)])


def ribbon(points, width, mat, dy=.06, shift=0):
    prev = None
    for i,p in enumerate(points):
        n=right(points[max(0,i-1)],points[min(len(points)-1,i+1)])
        pair = [xyz(add(p,mul(n,shift+k*width)),terrain(p)+dy) for k in (-.5,.5)]
        if prev:
            face(mat,[prev[0],pair[0],pair[1],prev[1]])
        prev=pair


def footbridge():
    # Quadratic fillets keep the guardrails continuous through each bend.
    ctrl=WAYS[1013798655]
    deck=[ctrl[0]]
    for a,b,c in zip(ctrl,ctrl[1:],ctrl[2:]):
        for j in range(6):
            t=j/6
            deck.append(mix(mix(mix(a,b,.5),b,t),mix(b,mix(b,c,.5),t),t))
    deck.append(ctrl[-1])
    prev=None
    for i,p in enumerate(deck):
        h=BANK+.15+.76*sin(pi*i/(len(deck)-1))
        n=right(deck[max(i-1,0)],deck[min(i+1,len(deck)-1)])
        pair=[add(p,mul(n,s)) for s in (-.37,.37)]
        if i in (8,18,29,37):
            solid(circle(p,.096,10),BANK-.06,h-BANK+.06,"Concrete")
        for pt in pair:
            beam(xyz(pt,h),xyz(pt,h+.236),.016,"Iron")
        if prev:
            pair0,h0=prev
            face("Walk",[xyz(pair0[0],h0),xyz(pair[0],h),xyz(pair[1],h),xyz(pair0[1],h0)])
            for a,b in zip(pair0,pair):
                for dy,r,m in ((-.044,.071,"Concrete"),(.085,.011,"Silver"),(.157,.011,"Silver"),(.236,.024,BRONZE)):
                    beam(xyz(a,h0+dy),xyz(b,h+dy),r,m)
        prev=(pair,h)


def sails():
    y=BANK+.067
    solid(PLAY,BANK+.015,.052,"Lagoon","Lagoon")
    ribbon([(-173,-383.2),(-170.6,-381.6),(-168.3,-381.6),(-166.45,-379.49)],.73,"Ochre",.078)
    for k in range(5):
        c=(-172.45+k*1.61,-383.57+k*.845)
        corners=[add(c,v) for v in ((-.52,-1.32),(1.37,-.36),(.49,1.31),(-1.37,.36))]
        for i,q in enumerate(corners):
            beam(xyz(q,y),xyz(q,y+(.86 if i%2 else 1.29)),.025,"Silver")
        def cloth(u,v):
            pt=mix(mix(corners[0],corners[1],u),mix(corners[3],corners[2],u),v)
            return xyz(pt,y+1.075+.215*(2*u-1)*(2*v-1))
        for i in range(6):
            for j in range(6):
                quad=[cloth((i+a)/6,(j+b)/6) for a,b in ((0,0),(0,1),(1,1),(1,0))]
                face("Sail",quad)
                face("Sail",quad[::-1])


def pavilion(c,y):
    # Thin planted perimeter, columns, open ends and rooftop PV array.
    block(c,6.2,2.54,y-.42,.52,"Concrete","Walk")
    for x in (-2.93,-1,1,2.93):
        for z in (-1.1,1.1):
            block(add(c,(x,z)),.062,.062,y+.1,.87,"Silver")
    block(c,6.5,2.73,y+.97,.09,"Ivory","Meadow")
    for j in (-1,1):
        for i in range(6):
            block(add(c,((i-2.5)*.93,j*.49)),.87,.92,y+1.06,.043,"Silver","Panel")
    for i in (-2,0,2):
        block(add(c,(i,0)),1.2,.32,y+.1,.18,"Cedar")


def park():
    w.group=PARK
    sources[PARK].append(dict(name=PARK,osmRelation=20397542,pondWay=1264717651,zone=6,
                              centerXZ=LAKE,groundY=round(BANK-.15,2),references=REFS[PARK],
                              basis="Photographic reference, mapped pond and crossing, estimated details"))
    for p in GROUNDS:
        drape(p)
    # The seasonal arroyo runs separately from the permanent pond.
    stream = WAYS[546928000][2:]
    ribbon(stream,1.4,"Bank",.047)
    ribbon(stream,.51,"Gravel",.065)
    ribbon(stream,.28,"Agave",.084)
    for ix in (633389716,1092452183,1092452184,1502109418):
        pts=WAYS[ix]
        ribbon(pts,.78,"Walk",.096)
        ribbon(pts,.35,"Tartan",.105,.15)
    solid(POND,BANK+.01,.055,"Concrete",WATER)
    rim(POND,BANK+.059,.059,.094,"Limestone")
    for c,h in (((-150.85,-364.49),1.8),((-158.82,-373.94),.87)):
        for i in range(3):
            rim(circle(c,.175+i*.163,22),BANK+.068,.01,.023,"Froth")
        for i in range(9):
            end=polar(c,.31,tau*i/9)
            for j in range(6):
                def jet(t):
                    return xyz(mix(c,end,t),BANK+.07+4*t*(1-t)*h*(.81+.19*cos(i)))
                beam(jet(j/6),jet((j+1)/6),.014,"Froth",4)
    footbridge()
    ribbon([(-173.8,-372.92),(-171.5,-372.5),(-168.41,-371.44)],.55,"Walk",.092)
    ribbon([(-169.22,-366.63),(-168.66,-364.87),(-167.43,-363.25),
            (-164.26,-361.83),(-160.2,-361.71),(-157.71,-361.12),
            (-156.5,-360.54),(-154.18,-359.9),(-151.13,-360.14),
            (-148.76,-360.59),(-147.62,-361.15)],.56,"Walk",.091)
    ribbon([(-156.59,-377.27),(-156.26,-375.83),(-155.28,-374.29)],.57,"Walk",.091)
    for i in (13,18,24,28,31,36):
        pt=add(WAYS[633389716][i],(.54,-.52))
        y=terrain(pt)
        beam(xyz(pt,y),xyz(pt,y+.94),.026,"Graphite")
        solid(circle(pt,.095,10),y+.94,.039,"PromenadeLight","Graphite",True)
    sails()
    # Sitting terraces face the water. Leave the west bank open for the deck.
    for i in range(4):
        points=[polar((-151.2,-364.6),3.76+i*.41,radians(42+j*5)) for j in range(16)]
        for a,b in zip(points,points[1:]):
            bar(a,b,BANK,.12+i*.091,.43,"Putty",roof="Meadow" if i%2 else "Walk")
    pavilion((-173.8,-374.1),BANK)
    pavilion((-148.0,-334.3),terrain((-148.0,-334.3)))
    # Preserve open lawns and dense tree ribbons along the watercourse.
    planted=[]
    for q in GROUNDS:
        x,X,z,Z=bbox(q)
        for _ in range(1700):
            p=(rng.uniform(x,X),rng.uniform(z,Z))
            if not inside(p,q) or clearance(p,q)<.83:
                continue
            if inside(p,POND) or clearance(p,POND)<1.18 or inside(p,PLAY) or clearance(p,PLAY)<1:
                continue
            if any(length(p,c)<r for c,r in (((-173.8,-374.1),4),((-148,-334.3),4),((-151,-364),6.5))):
                continue
            if clearance(p,WAYS[1013798655])<2.45 or any(clearance(p,WAYS[i])<1 for i in (633389716,1092452184,1092452183,1502109418)):
                continue
            if q is GROUNDS[0] and length(p,LAKE)>22 and clearance(p,stream)>5 and rng.random()<.93:
                continue
            if any(length(a,p)<2.26 for a in planted):
                continue
            planted.append(p)
            oak(p,terrain(p)-.06,rng.uniform(1.58,3.27))
            if len(planted)>={0:152,1:178,2:204}[GROUNDS.index(q)]:
                break
    print("Park trees",len(planted))


def assemble(rows):
    global neighbors
    neighbors = {}
    for key,b in rows.items():
        p = w.outlines[key]
        x,X,z,Z = bbox(p)
        neighbors[key] = [q for i,q in w.outlines.items()
                          if i!=key and meets((x-.4,X+.4,z-.4,Z+.4),bbox(q))]
        assert not any(overlaps(p,w.outlines[other]) for other in rows if other<key)
        label = PLAZA if key==TAN else ("Centrito Valle" if b["zone"]==6 else "Del Valle")
        w.group=label
        item={k:b[k] for k in ("osmId","zone","name","groundY","centerXZ","footprintXZ")}
        if key == TAN:
            item.update(basis="Photographic reference, estimated geometry",references=REFS[PLAZA])
            tanarah(b,p)
        else:
            item.update(basis="Context only, estimated appearance")
            context(b,p)
        sources[label].append(item)
    oxygen()
    park()
    for surface in parts.values():
        surface.vertices=np.asarray(surface.vertices,dtype="<f4")
        assert np.all(np.isfinite(surface.vertices))
        surface.ids.clear()


# Adapted from West's glTF writer. This district supplies its own node
# metadata, scene counts, output target and byte limit.
def export(rows):
    # Let Blender's bundled glTF encoder compress the indexed surfaces directly.
    # Keeping UVs and normalized foliage colors in glTF space avoids a second
    # coordinate transform and material-node round trip through the Blender UI.
    doc = {"asset":{"version":"2.0","generator":"Centrito y Del Valle / Blender 5.2"},
           "extras":{"attribution":"© OpenStreetMap contributors · ODbL","metersPerUnit":5,
                     "origin":survey["origin"], "buildingCount":len(rows),
                     "additionalPlazaCount":1,"parkCount":1},
           "scene":0,"scenes":[{"nodes":[]}],"nodes":[],"meshes":[],
           "materials":[],"accessors":[],"bufferViews":[],"textures":[],"images":[],
           "extensionsUsed":[DRACO],"extensionsRequired":[DRACO]}
    data = bytearray()

    def view(raw):
        spec = {"buffer":0,"byteOffset":len(data),"byteLength":len(raw)}
        data.extend(raw)
        data.extend(b"\0"*(-len(data)%4))
        doc["bufferViews"].append(spec)
        return len(doc["bufferViews"])-1

    def accessor(arr,kind,code,position=False):
        return gltf.Accessor(buffer_view=BinaryData(arr.tobytes()),byte_offset=None,
                             component_type=code,count=len(arr),extensions=None,extras=None,
                             min=arr.min(axis=0).tolist() if position else None,
                             max=arr.max(axis=0).tolist() if position else None,
                             name=None,normalized=code==5121,sparse=None,type=kind)

    def store(a):
        spec = {"componentType":a.component_type,"type":a.type,"count":a.count}
        if a.min is not None:
            spec.update(min=a.min,max=a.max)
        if a.normalized:
            spec["normalized"] = True
        doc["accessors"].append(spec)
        return len(doc["accessors"])-1

    maps = {}
    for name,raw in textures().items():
        if not any(name in palette[m][3:] for _,m in parts):
            continue
        maps[name] = len(doc["textures"])
        doc["images"].append({"name":name,"mimeType":"image/png","bufferView":view(raw)})
        doc["textures"].append({"source":maps[name]})
    materials = {}
    for name in dict.fromkeys(m for _,m in parts):
        tint,metal,rough,*tex = palette[name]
        rgb = [(i/255)**2.2 for i in bytes.fromhex(tint)]
        rail = name==RAIL
        pbr = {"baseColorFactor":rgb+[.57 if rail else 1],"metallicFactor":metal,"roughnessFactor":rough}
        if tex:
            pbr["baseColorTexture"] = {"index":maps[tex[0]]}
        mat = {"name":name, "pbrMetallicRoughness":pbr}
        if name=="OakSpray":
            mat.update(alphaMode="MASK",alphaCutoff=.45,doubleSided=True)
        if rail:
            mat.update(alphaMode="BLEND",doubleSided=True)
        materials[name] = len(doc["materials"])
        doc["materials"].append(mat)

    nodes = []
    for label in sources:
        prims = []
        for (cluster,m),s in parts.items():
            if label!=cluster:
                continue
            v = s.vertices
            attrs = {"POSITION":accessor(v[:,:3],"VEC3",5126,True),
                     "NORMAL":accessor(v[:,3:6],"VEC3",5126)}
            if len(palette[m])>3:
                attrs["TEXCOORD_0"] = accessor(v[:,6:8],"VEC2",5126)
            if m in ("Oak","OakSpray"):
                attrs["COLOR_0"] = accessor(v[:,8:].astype("u1"),"VEC4",5121)
            idx = accessor(np.array(s.indices,"<u4"),"SCALAR",5125)
            prims.append(gltf.MeshPrimitive(attrs,None,None,idx,materials[m],4,None))
        mesh = gltf.Mesh(None,None,label,prims,None)
        nodes.append(gltf.Node(None,[],None,None,None,mesh,label,None,None,None,None,None))
    settings = {"log":logging.getLogger("San Pedro"),"gltf_draco_mesh_compression_level":8,
                "gltf_draco_position_quantization":17,"gltf_draco_normal_quantization":11,
                "gltf_draco_texcoord_quantization":14,"gltf_draco_color_quantization":8,
                "gltf_draco_generic_quantization":12}
    encode_scene_primitives([gltf.Scene(None,None,None,nodes)],settings)
    for i,node in enumerate(nodes):
        prims = []
        for p in node.mesh.primitives:
            ext = p.extensions[DRACO]
            ext["bufferView"] = view(ext["bufferView"].data)
            prims.append({"attributes":{k:store(a) for k,a in p.attributes.items()},
                          "material":p.material,"indices":store(p.indices),"extensions":{DRACO:ext}})
        doc["meshes"].append({"name":node.name,"primitives":prims})
        doc["nodes"].append({"name":node.name,"mesh":i,"extras":{"features":sources[node.name]}})
        doc["scenes"][0]["nodes"].append(i)
    doc["buffers"] = [{"byteLength":len(data)}]
    meta = json.dumps(doc,separators=(",",":")).encode()
    meta += b" "*(-len(meta)%4)
    glb = (struct.pack("<4sIII4s",b"glTF",2,28+len(meta)+len(data),len(meta),b"JSON")
           + meta + struct.pack("<I4s",len(data),b"BIN\0")+data)
    print("GLB bytes",len(glb),flush=True)
    assert len(glb)<=3_500_000
    OUT.write_bytes(glb)



def verify(rows):
    doc=read_doc(OUT)
    features=[f for n in doc["nodes"] for f in n["extras"]["features"]]
    keys=[f["osmId"] for f in features if "osmId" in f]
    assert len(keys)==len(rows) and set(keys)==rows.keys()
    assert {WATER,GLOW,WARM,"Travertine","Limestone",TEAL,DARK,SILVER} <= {m["name"] for m in doc["materials"]}
    assert DRACO in doc["extensionsRequired"]
    for mesh in doc["meshes"]:
        assert all(DRACO in p["extensions"] for p in mesh["primitives"])
    masks=[]
    def add_mask(name,points,ground,pad=.48):
        x,X,z,Z=bbox(points)
        masks.append(dict(name=name,minX=round(x-pad,2),maxX=round(X+pad,2),
                          minZ=round(z-pad,2),maxZ=round(Z+pad,2),groundY=round(ground,2)))
    add_mask(PLAZA,rows[TAN]["footprintXZ"]+[(97.52,-94.5)],rows[TAN]["groundY"])
    add_mask(O2,circle(O2_CENTER,7.34)+hotel_ring(1.085),grade(O2_CENTER))
    add_mask(PARK,POND+PLAY+WAYS[1013798655]+[(-177,-374)],BANK-.15,.85)
    for keys in ((579719181,), (169155612,), (582053421,), (1375736812,), (434056201,),
                 (1382479148,1382479176), (1379447780,1379447803)):
        add_mask(" · ".join(rows[k]["name"] or str(k) for k in keys),
                 [pt for k in keys for pt in rows[k]["footprintXZ"]],min(rows[k]["groundY"] for k in keys))
    assert len(masks)<=10
    MASKS.write_text(json.dumps({"masks":masks},indent=2,ensure_ascii=False)+"\n")
    print(len(rows),"OSM buildings,",len(masks),"masks,",OUT.stat().st_size,"bytes",flush=True)


def check_intersections(buildings_in_scene):
    # Baked coordinates only. Check imported triangles to catch projections
    # such as neighboring canopies, even when all parcel outlines are disjoint.
    graph = bpy.context.evaluated_depsgraph_get()
    trees = {o.name: BVHTree.FromObject(o,graph) for o in buildings_in_scene}
    count = 0
    for layer in EXISTING:
        before = set(bpy.context.scene.objects)
        bpy.ops.import_scene.gltf(filepath=str(MODELS / (layer+".glb")))
        added = set(bpy.context.scene.objects) - before
        meshes = [o for o in added if o.type=="MESH"]
        assert meshes, layer
        graph = bpy.context.evaluated_depsgraph_get()
        for obj in meshes:
            tree = BVHTree.FromObject(obj,graph)
            for label,other in trees.items():
                assert not tree.overlap(other), (layer,obj.name,label)
                count += 1
        for obj in added:
            bpy.data.objects.remove(obj,do_unlink=True)
    print("Decoded mesh pairs checked",count,"intersections 0",flush=True)


def previews():
    # Render the serialized asset, not the source mesh. Stage and lighting
    # never enter the export. Blender's city probe supplies window reflections.
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    bpy.ops.import_scene.gltf(filepath=str(OUT))
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 6
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 4
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.view_settings.exposure = -.18
    world = bpy.data.worlds.new("San Pedro daylight")
    scene.world = world
    if not world.node_tree:
        world.use_nodes = True
    nodes = world.node_tree.nodes
    env = nodes.new("ShaderNodeTexEnvironment")
    env.image = bpy.data.images.load(str(Path(bpy.utils.system_resource("DATAFILES")) / "studiolights/world/city.exr"))
    world.node_tree.links.new(env.outputs[0],nodes["Background"].inputs[0])
    nodes["Background"].inputs[1].default_value = .59
    bpy.ops.object.light_add(type="SUN",location=(-30,18,45))
    sun = bpy.context.object
    sun.rotation_euler = Vector((.67,.39,-.94)).to_track_quat("-Z","Y").to_euler()
    sun.data.energy = 4.25
    sun.data.color = (1,.882,.718)
    sun.data.angle = .074

    # Neutral proof stage. Hide unrelated nodes and set the floor at each
    # site's pre-skirt grade.
    buildings_in_scene = [o for o in scene.objects if o.type=="MESH"]
    assert len(buildings_in_scene)==len(sources)
    bpy.ops.mesh.primitive_plane_add(size=1800)
    stage = bpy.context.object
    stone = bpy.data.materials.new("Maqueta")
    if not stone.node_tree:
        stone.use_nodes = True
    coating = stone.node_tree.nodes.get("Principled BSDF")
    coating.inputs["Roughness"].default_value = .91
    stage.data.materials.append(stone)
    bpy.ops.object.camera_add()
    camera = bpy.context.object
    scene.camera = camera
    camera.data.type = "ORTHO"
    camera.data.clip_end = 1200
    assert {o.name for o in buildings_in_scene}==set(sources)
    check_intersections(buildings_in_scene)
    for obj in buildings_in_scene:
        coords=np.empty(len(obj.data.vertices)*3,dtype=np.float32)
        obj.data.vertices.foreach_get("co",coords)
        assert np.isfinite(coords).all() and len(obj.data.polygons)>0
        print("Decoded",obj.name,len(obj.data.polygons),"triangles")
    out=HERE/"preview_centrito_del_valle_day.png"
    width,height=960,614
    sheet=np.zeros((2*height+8,2*width+8,4),dtype=np.float32)
    sheet[:,:,:3]=.96
    views=[
        (PARK,(-160.5,-372.7),BANK,44,(.56,-.82,.96),0,height+8),
        (O2,O2_CENTER,grade(O2_CENTER),28,(.21,-1,.74),width+8,height+8),
        (PLAZA,(107.35,-103.43),w.buildings[TAN]["groundY"],37,(-.22,-1,.64),0,0),
        ("Centrito Valle",(-247.8,-215.1),w.buildings[683591873]["groundY"]-.24,29,
         (-.8,-1,.52),width+8,0),
    ]
    for label,center,y,scale,direction,x,z in views:
        for obj in buildings_in_scene:
            obj.hide_render=obj.name!=label
        stage.location.z=y-(1.7 if label==PARK else .06)
        coating.inputs["Base Color"].default_value = (.48,.52,.37,1) if label==PARK else (.62,.59,.54,1)
        target=Vector((center[0],-center[1],y+(2.65 if label==O2 else .8)))
        camera.data.ortho_scale=scale
        camera.location=target+Vector(direction).normalized()*180
        camera.rotation_euler=(-Vector(direction)).to_track_quat("-Z","Y").to_euler()
        scene.render.resolution_x,scene.render.resolution_y=width,height
        scene.render.filepath=str(out)
        bpy.ops.render.render(write_still=True)
        frame=bpy.data.images.load(str(out),check_existing=False)
        values=np.empty(width*height*4,dtype=np.float32)
        frame.pixels.foreach_get(values)
        sheet[z:z+height,x:x+width]=values.reshape(height,width,4)
        bpy.data.images.remove(frame)
    out.write_bytes(w.png(np.uint8(np.clip(sheet[::-1,:,:3]*255+.5,0,255))))
    print("Rendered",out,flush=True)


if __name__=="__main__":
    rows=candidates()
    assemble(rows)
    export(rows)
    verify(rows)
    previews()
