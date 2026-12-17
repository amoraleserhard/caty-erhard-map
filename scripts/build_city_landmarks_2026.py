"""Build Valle Oriente, tile masks, two aerials and two close-ups in Blender 5.
blender --background --python scripts/build_city_landmarks_2026.py [-- --no-previews]

Coordinates are east/up/south throughout. Surface, texture and canopy routines
adapted from build_perimeter_2026, which builds another GLB at import time.
The OSM survey controls the base polygons. Named towers use the project photos
linked below. Context facades are procedural. Three unsurveyed Armida towers
are identified separately in the glTF node extras.
"""
import logging
from collections import defaultdict
from math import cos, sin, pi, hypot, radians
from pathlib import Path
from random import Random
import json
import struct
import sys
import zlib

import bpy
import numpy as np
from mathutils import Vector, geometry

HERE = Path(__file__).resolve().parent
from io_scene_gltf2.io.com import gltf2_io as gltf
from io_scene_gltf2.io.exp.binary_data import BinaryData
from io_scene_gltf2.io.exp.draco import encode_scene_primitives

OUT = HERE.parent / "public/models/city-landmarks-2026.glb"
MASKS = OUT.with_name("city-landmarks-masks.json")
osm = json.loads((HERE / "san_pedro_2026_inside_sp.json").read_text())
dem = json.loads((HERE / "sierra_dem_grid.json").read_text())
assert osm["origin"] == [dem["originLat"], dem["originLon"]]
assert osm["scaleMetersPerUnit"] == 5
H = np.array(dem["heightsUnits"])
X0,Z0 = dem["xMinUnits"],dem["zMinUnits"]
STEP = (dem["xMaxUnits"]-X0)/(dem["nx"]-1)
def grade(p):
    # Same NW-SE triangulation as build_san_pedro_3d.py.
    u,v = (p[0]-X0)/STEP,(p[1]-Z0)/STEP
    i,j = int(u),int(v)
    a,b = u-i,v-j
    return float(H[j,i]*(1-max(a,b))+H[j+1,i+1]*min(a,b)
                 +H[j,i+1]*max(a-b,0)+H[j+1,i]*max(b-a,0))


rng = Random(20261215)
tau = 2*pi
GLOW = "ContextWindowGlow"
DARK, TEAL, SILVER = ("FacadeGlass_" + n for n in ("Dark", "Teal", "Silver"))
WATER = "Water_Pool_Park"
SOFT, PENT = "WindowGlow_Soft", "WindowGlow_Penthouse"
BRONZE, STONE, RAIL = "Facade_Bronze_Satin", "Facade_Travertine", "Railing_Glass"
WARM = "WindowGlow_Warm"
# Base colors in sRGB. Reflection, texture and opacity are encoded in the GLB
# so untreated glTF viewers have the same finishes as the scene.
palette = {
    SOFT: ("b7b6a4",.26,.16,"lit"), PENT: ("f2d8a5",.28,.17,"lit"), WARM: ("b29b77",.23,.21,"lit"),
    "FacadeGlass_Cobalt": ("699cca",.49,.105,"wall"),
    "FacadeGlass_Ice": ("a9c5d6",.47,.105,"wall"),
    "Copper": ("654d3f",.58,.31), "Clay": ("a35d42",.03,.72,"wood"),
    DARK: ("547182", .49, .085, "wall"), TEAL: ("77a4ad", .5, .08, "wall"),
    SILVER: ("8dabb2", .53, .09, "wall"), "TerraceGlass": ("68818a", .34, .1, "wall"),
    "ShopGlass": ("988775", .26, .1, "wall"), "Railing_Glass": ("95afb3", .32, .1),
    GLOW: ("998872", .24, .19, "lit"), WATER: ("328784", .22, .09),
    "Basalt": ("494541", .05, .73), "Shadow": ("282e30", .17, .46),
    "Limestone": ("d8d0bf", .01, .68), "Porcelain": ("ede9df", .04, .44),
    "Putty": ("c2b8ab", .03, .62), "Facade_Travertine": ("c6b69d", .01, .76, "tile"),
    "Walk": ("e3d6bf", .01, .73, "tile"), "Gravel": ("a8a196", .09, .74, "tile"),
    "Silver": ("bcc4c4", .64, .29), "Pewter": ("728086", .62, .3),
    "Graphite": ("35414b", .55, .3), "Facade_Bronze_Satin": ("967255", .52, .33),
    "Louvers": ("6d7476", .31, .49, "vent"), "Cedar": ("a2734c", .16, .57, "wood"),
    "Bark": ("56402f", .0, .93), "Oak": ("ffffff", .0, .89, "leaf"),
    "OakSpray": ("ffffff", .0, .9, "spray"), "Fan": ("adb2af", .56, .38, "fan"),
    "Lawn": ("638945", .0, .86, "leaf"), "Meadow": ("839855", .0, .85, "leaf"),
    "Hedge": ("386039", .0, .85, "leaf"), "Agave": ("708347", .0, .79, "leaf"),
}


def png(rgb):
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag+data))
    h, w, channels = rgb.shape
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w,h,8,6 if channels==4 else 2,0,0,0))
            + chunk(b"IDAT", zlib.compress(b"".join(b"\0"+r.tobytes() for r in rgb),9))
            + chunk(b"IEND", b""))


def textures():
    # A repeat is 16 vision panels x 8 stories. Individual units have different
    # roller-shade drops, divided interiors, gasket shadows, and sunlit reveals.
    r = Random(191)
    wall = np.zeros((8*96,16*48,3), dtype=np.uint8)
    for i in range(8):
        for j in range(16):
            cell = wall[96*i:96*i+96,48*j:48*j+48]
            tint = np.array(r.choice([(1,1,1),(.95,.98,1),(1,.97,.92),(.91,.96,.98)]))
            tone = r.randint(177,231)
            cell[:] = (np.linspace(tone-38,tone,96)[:,None,None]*tint)
            if r.random() < .45:
                x = r.randint(7,40)
                cell[:,x:x+2] = cell[:,x:x+2]*.84
            drop = r.choice([0,0,0,5,9,13,18,28,37,57,70])
            if drop:
                cell[:drop] = np.array([235,227,213])*r.uniform(.78,1)
                cell[:drop:3] = cell[:drop:3]*.88
                cell[drop:drop+2] = cell[drop:drop+2]*.69
            cell[78:93] = np.array([132,141,149])*r.uniform(.83,1.08)
            cell[:4] = cell[:4]*.53
            cell[77:79] = 72
            cell[93:] = 78
            cell[:,:2] = 52
            cell[:,2:3] = 190
            cell[:,-2:] = cell[:,-2:]*.55
    vent = np.full((128,64,3),208,np.uint8)
    vent[::8], vent[1::8], vent[2::8], vent[3::8] = 250,145,86,102
    vent[:,:2] = 66
    wood = np.full((64,128,3),218,np.uint8)
    wood[:,::8], wood[:,1::8], wood[:,2::8], wood[:,3::8] = 60,99,156,251
    # Tileable aggregate, paving joints and projected leaf texture. The
    # cutout sprays sit on the perimeter of solid volumetric branch crowns.
    def rgb(tone):
        return np.repeat(np.uint8(np.clip(tone,0,255))[:,:,None],3,axis=2)
    noise = np.random.default_rng(519)
    tile = rgb(noise.normal(242,3,(128,128)))
    tile[::32] = tile[:,::64] = 183
    tile[1::32] = tile[:,1::64] = 253
    leaf = np.full((128,128),202.)
    for scale,amp in [(16,19),(8,11),(4,24),(2,17),(1,18)]:
        grid = noise.normal(0,amp,(128//scale,128//scale))
        field = grid.repeat(scale,0).repeat(scale,1)
        leaf += (field + np.roll(field,scale//2,axis=(0,1)))*.5
    yy,xx = np.mgrid[-64:64,-64:64]/64
    radius,angle = np.hypot(xx,yy),np.arctan2(yy,xx)
    spray = np.zeros((128,128,4),np.uint8)
    spray[:,:,:3] = rgb(leaf)
    for _ in range(390):
        t,d = r.random()*tau,r.random()**.64
        x,z = xx-.9*d*cos(t),yy-.83*d*sin(t)
        s = r.random()*tau
        mask = ((x*cos(s)+z*sin(s))**2*3.7+(z*cos(s)-x*sin(s))**2)<r.uniform(.002,.009)
        spray[mask,:3] = r.randint(139,255)
        spray[mask,3] = 255
    fan = rgb(np.where(radius<.94,49+np.sin(11*angle+radius*3)*25,195))
    fan[(np.sin(radius*78)>.72)|(radius<.14)|(np.sin(angle*6)>.986)] = 159
    lit = rgb(178+56*(1-yy)*.5)
    lit[:4] = 122
    lit[10:14] = 253
    lit[:,95:99] = 133
    lit[77:102,11:40] = 173
    lit[38:57,57:74] = 247
    sample = (np.arange(1024)*.75).astype(int)
    return {name:png(image) for name,image in {
        "wall":wall[sample][:,sample], "vent":vent, "wood":wood, "tile":tile,
        "leaf":rgb(leaf),"spray":spray,"fan":fan,"lit":lit}.items()}


def cross(a,b): return a[0]*b[1]-a[1]*b[0]
def add(a,b): return (a[0]+b[0],a[1]+b[1])
def sub(a,b): return (a[0]-b[0],a[1]-b[1])
def mul(a,k): return (a[0]*k,a[1]*k)
def mix(a,b,t): return add(a,mul(sub(b,a),t))
def length(a,b): return hypot(*sub(a,b))
def unit(a): return mul(a,1/hypot(*a))
def right(a,b):
    x,z = unit(sub(b,a))
    return z,-x
def polar(o,r,t): return add(o,(r*cos(t),r*sin(t)))
def xyz(p,y): return (p[0],y,p[1])
def edges(p): return zip(p,p[1:]+p[:1])
def ccw(p): return p if sum(cross(a,b) for a,b in edges(p))>0 else p[::-1]
def circle(o,r,n=36): return [polar(o,r,tau*i/n) for i in range(n)]


def offset(p,d):
    out = []
    for i,b in enumerate(p):
        n,m = right(p[i-1],b),right(b,p[(i+1)%len(p)])
        v = add(n,m)
        out.append(add(b,mul(v,d/max(.48,1+n[0]*m[0]+n[1]*m[1]))))
    return out


class Surface:
    """Indexed primitives, split only at real normal, color and UV seams."""
    def __init__(self):
        self.ids, self.vertices, self.indices = {}, [], []

    def vertex(self, key):
        if key not in self.ids:
            self.ids[key] = len(self.vertices)
            self.vertices.append(key)
        return self.ids[key]


parts = defaultdict(Surface)


def face(mat,v,uv=None,normals=None,colors=None):
    if normals is None:
        n = (Vector(v[1])-Vector(v[0])).cross(Vector(v[2])-Vector(v[0]))
        if n.length < 1e-9:
            return
        normals = [tuple(round(c,6) for c in n.normalized())]*len(v)
    if len(palette[mat])>3 and uv is None:
        size = 2.16 if palette[mat][3]=="tile" else 1.25
        uv = [((x+y*.32)/size,(z+y*.79)/size) for x,y,z in v]
    surface = parts[group,mat]
    ids = []
    for i,pt in enumerate(v):
        key = tuple(pt)+normals[i]
        if len(palette[mat])>3:
            key += tuple(uv[i])
        if colors is not None:
            key += tuple(colors[i])
        ids.append(surface.vertex(key))
    for i in range(2,len(v)):
        surface.indices.extend((ids[0],ids[i-1],ids[i]))


def wall(a,b,y,h,m,uv=None):
    if h < 1e-5 or length(a,b)<1e-5:
        return
    if m in (GLOW,WARM,SOFT,PENT):
        uv = (0,0,1,1)
    if len(palette[m])>3 and uv is None:
        uv = (0,0,max(.35,length(a,b)/1.65),h/.86)
    tex = None
    if uv is not None:
        u,v,w,t = uv
        tex = [(u,v+t),(u,v),(u+w,v),(u+w,v+t)]
    face(m,[xyz(a,y),xyz(a,y+h),xyz(b,y+h),xyz(b,y)],tex)


def cap(p,y,m,bottom=False):
    pts = [Vector(q) for q in p]
    for tri in geometry.tessellate_polygon([pts]):
        a,b,c = [p[i] for i in tri]
        if (cross(sub(b,a),sub(c,a))>0) != bottom:
            b,c = c,b
        face(m,[xyz(a,y),xyz(b,y),xyz(c,y)])


def solid(p,y,h,m,roof=None,base=False):
    p = ccw(p)
    for a,b in edges(p):
        wall(a,b,y,h,m)
    cap(p,y+h,roof or m)
    if base:
        cap(p,y,m,True)


def bar(a,b,y,h,w,m,base=False,roof=None):
    s = mul(right(a,b),w/2)
    solid([add(a,s),add(b,s),sub(b,s),sub(a,s)],y,h,m,roof,base)


def block(p,w,d,y,h,m,roof=None):
    bar((p[0]-w/2,p[1]),(p[0]+w/2,p[1]),y,h,d,m,roof=roof)


def horizontal(a,b,c,d,y,m):
    p = [a,b,c,d]
    if cross(sub(b,a),sub(c,a))>0:
        p.reverse()
    face(m,[xyz(q,y) for q in p])


def ledge(p,y,h,d,m,top=None,underside=False):
    # The thin return is real geometry. A darker underside keeps the reveal
    # readable when the camera looks up from street level.
    q = offset(p,d)
    for (a,b),(c,e) in zip(edges(p),edges(q)):
        wall(c,e,y,h,m)
        horizontal(a,b,e,c,y+h,top or m)
        if underside:
            face("Shadow",[xyz(k,y) for k in (b,a,c,e)])


def pane(a,b,y,h,m,count=None,rows=1,lights=.1,phase=None):
    count = count or max(1,round(length(a,b)/.365))
    col,row = phase or (rng.randrange(16),rng.randrange(8))
    wall(a,b,y,h,m,(col/16,row/8,count/16,rows/8))
    out = mul(right(a,b),.022)
    for j in range(rows):
        if rng.random()>.83:
            continue
        for k in range(count):
            if rng.random()<lights:
                u,v = (k+.097)/count,(k+.902)/count
                f = rng.choice([.41,.59,.59,.65])
                wall(add(mix(a,b,u),out),add(mix(a,b,v),out),
                     y+h*(j+.2)/rows,h*f/rows,rng.choice((GLOW,SOFT,WARM)))


def branch(a,b,r):
    v = Vector(b)-Vector(a)
    u = v.orthogonal().normalized()*r
    w = v.normalized().cross(u)
    d = [u*cos(i*tau/5)+w*sin(i*tau/5) for i in range(5)]
    for p,q in edges(d):
        face("Bark",[Vector(a)+p,Vector(a)+q,Vector(b)+q*.55,Vector(b)+p*.55])


def crown(o,y,r,h):
    # Ragged, flattened branch clusters. Vertex tints follow the canopy's
    # self-shading while split normals keep the silhouette softly lobed.
    base = rng.choice([(82,111,48),(109,126,61),(78,101,54),(101,123,53),(69,97,49)])
    nodes = []
    for j,(scale,t) in enumerate([(0,-1),(.86,-.42),(1,.16),(.66,.71),(0,1)]):
        row = []
        for i in range(8 if scale else 1):
            a = (i+.46*(j%2)+rng.uniform(-.13,.13))*tau/8
            f = scale*rng.uniform(.78,1.2)
            z = t+rng.uniform(-.16,.16)
            pos = xyz(polar(o,r*f,a),y+z*h)
            n = tuple(Vector((f*cos(a),z*1.5,f*sin(a))).normalized())
            c = tuple(int(255*(k/255)**1.88*(.41+.36*(z+1))*rng.uniform(.87,1.13)) for k in base)+(255,)
            row.append((pos,n,c))
        nodes.append(row)
    for low,high in zip(nodes,nodes[1:]):
        for i in range(8):
            a,b = low[i%len(low)],low[(i+1)%len(low)]
            c,d = high[i%len(high)],high[(i+1)%len(high)]
            for tri in ((a,c,d),(a,d,b)):
                if len(set(tri))==3:
                    pts,ns,cs = zip(*tri)
                    face("Oak",pts,normals=ns,colors=cs)


    # Each spray has a different slope, spread and azimuth. The opaque core
    # prevents a see-through canopy when the alpha mask is minified.
    for k in range(4):
        t = k*tau/4+o[0]*.89
        a = polar(o,r*.79,t)
        u = (sin(t)*r*.69,-cos(t)*r*.69)
        v = (cos(t)*r*.41,sin(t)*r*.41)
        dy = h*(.43+.37*cos(t*3))
        pts = [xyz(sub(sub(a,v),u),y+.79*h),xyz(add(sub(a,v),u),y+.79*h),
               xyz(add(add(a,v),u),y-dy),xyz(sub(add(a,v),u),y-dy)]
        col = tuple(int(255*(f/255)**1.78) for f in base)+(255,)
        face("OakSpray",pts,[(0,0),(1,0),(1,1),(0,1)],colors=[col]*4)


def oak(p,y,h):
    tip = polar(p,.065*h,rng.random()*tau)
    branch(xyz(p,y),xyz(tip,y+h*.55),.039*h)
    t = rng.random()*tau
    for i in range(4):
        end = polar(tip,h*rng.uniform(.225,.35),t+i*1.57)
        height = y+h*rng.uniform(.61,.8)
        branch(xyz(mix(p,tip,.74),y+h*.395),xyz(end,height),.021*h)
        crown(end,height,.335*h,.21*h)
    crown(tip,y+.855*h,.396*h,.225*h)


def planter(a,b,y,width):
    bar(a,b,y,.126,width,"Putty")
    bar(mix(a,b,.03),mix(a,b,.97),y+.126,.115,width*.88,"Hedge",roof="Agave")


def condenser(p,r,y):
    outline = circle(p,r,16)
    solid(outline,y,.035,"Pewter","Shadow")
    for a,b in edges(outline):
        uv = [(.5+(q[0]-p[0])/(2*r),.5+(q[1]-p[1])/(2*r)) for q in [p,b,a]]
        face("Fan",[xyz(q,y+.05) for q in [p,b,a]],uv)


def plant_room(c,w,d,y):
    block(c,w,d,y,.49,"Louvers","Gravel")
    block(c,w+.048,d+.048,y+.49,.047,"Silver")
    for i in (-1,1):
        p = add(c,(i*w*.245,0))
        block(p,w*.33,d*.66,y+.537,.079,"Pewter","Graphite")
        condenser(p,min(w*.125,d*.26),y+.616)


def prism(c,w,d,cut,angle):
    a,b = w/2,d/2
    return [add(c,(x*cos(angle)-z*sin(angle),x*sin(angle)+z*cos(angle)))
            for x,z in [(-a+cut,-b),(a-cut,-b),(a,-b+cut),(a,b-cut),
                        (a-cut,b),(-a+cut,b),(-a,b-cut),(-a,-b+cut)]]


def rect(x,z,w,d,cut=0):
    if cut:
        return prism((x,z),w,d,cut,0)
    return [(x+i*w/2,z+j*d/2) for i,j in ((-1,-1),(1,-1),(1,1),(-1,1))]


def oval(x,z,w,d,n=48):
    return [(x+w*.5*cos(i*tau/n),z+d*.5*sin(i*tau/n)) for i in range(n)]


def beam(a,b,r,m,segments=6):
    """Tube between arbitrary 3D points, for sloped trusses and roof ribs."""
    v = (Vector(b)-Vector(a)).normalized()
    u = v.orthogonal().normalized()*r
    w = v.cross(u)
    ring = [u*cos(tau*i/segments)+w*sin(tau*i/segments) for i in range(segments)]
    for p,q in edges(ring):
        face(m,[Vector(a)+p,Vector(a)+q,Vector(b)+q,Vector(b)+p])


def rim(p,y,h,w,m):
    for a,b in edges(p):
        bar(a,b,y,h,w,m)


def allee(a,b,n,y,h=1.8):
    for i in range(n):
        c = mix(a,b,i/(n-1))
        solid(circle(c,.39,14),y,.11,"Limestone","Hedge")
        oak(c,y+.11,h*rng.uniform(.84,1.12))


def mirror(p,y):
    solid(p,y,.11,STONE,"Porcelain")
    cap(offset(p,-.115),y+.118,WATER)


# Use OSM way IDs to keep block membership stable across survey reordering.
# Merging by neighborhood avoids a single huge rectangle between remote sites.
BLOCKS = {
    "Torres 3, 4 y 5": (433854089, 433854087, 433854088,),
    "San Agustín · residencias": (433854053, 433854056, 433854055, 433854084, 433854049, 555310280, 555310283, 555310282,),
    "San Agustín · norte": (433854061, 155914642, 433854062, 433854066,),
    "Kaláh": (433854068, 555310285, 433854069, 433854067, 555310286,),
    "Banorte · Bancomer": (433854121, 433854136, 433854137, 1373266041, 1373266042,),
    "GNP · ABA": (433396502, 433396505, 433396514, 682532307,),
    "Telmex · Telcel": (412834195, 412834186, 433854070, 412834187, 412834200,),
    "Plaza Fiesta San Agustín": (433334141, 129862196,),
    "Fashion Drive · Deportivo": (495292000, 433334088, 433334139,),
    "LoSoles · Farmacias del Ahorro": (780406227, 548212943, 138339590, 433334184, 433396519,),
    "Metropolitan Center · Safi": (678110314, 548212949, 548212946, 548212944, 433352619, 433352617, 433352620, 433334083, 433334085,),
    "Avalanz": (258998104, 258998108, 548212947,),
    "Zambrano Hellion": (1543042792,),
    "Axiss": (433334194, 803086672, 541389907,),
    "Liceo de Monterrey": (433352640, 433352637, 433352661, 433352647,),
    "HEB · Home Depot": (682532308, 682532309,),
    "Humberto Junco · norte": (548212954, 433352682, 433352673, 433352675,),
    "Magma Towers": (548212952, 548212953, 433352701, 548212955, 433352678, 433352689, 433352687, 541389922, 433352677,),
    "Distrito Armida · Malva, Olma y Acacia": (833005098, 682532325,),
    "Helicon · EGADE": (1543035410, 682532316, 682532311, 1543035419,),
    "Rufino Tamayo · La Milarca": (1311097121,),
    "KOI · Liu · Johnson Controls": (295939520, 263452652, 295939519, 263453364, 433506358, 682532329,),
    "VAO · sur": (433506388, 433506386, 433506385, 141259659, 433506389,),
    "Xignux": (141256767, 141256771, 141256769, 433506374,),
    "Costco · Plaza Sienna": (141433481, 141433474, 683574098, 433506398, 433506395,),
}

SUPERSEDED = ["KOI", "Metropolitan III", "Metropolitan II", "Safi", "Helicon", "Magma",
              "Malva", "Club Campestre"]
BLUE, ICE = "FacadeGlass_Cobalt", "FacadeGlass_Ice"
# Heights are measured from the original ground datum through the crown.
# Magma's 2-level survey polygon is the common base, with two distinct
# surveyed shafts sitting on it. Likewise Safi is Metropolitan III.
TOWERS = {
    678110314: ("Hotel Safi Metropolitan · Torre III", 233, 56, "safi"),
    548212949: ("Metropolitan Center · Torre II", 181, 43, "metro"),
    548212946: ("Metropolitan Center · Torre I", 126, 31, "metro"),
    295939520: ("Torre KOI", 279.5, 64, "koi"),
    263452652: ("Liu East", 172, 44, "liu"),
    295939519: ("Liu West", 110, 30, "liu"),
    682532316: ("Helicon Tower", 156, 36, "helicon"),
    548212952: ("Magma Towers · poniente", 95, 27, "magma"),
    548212953: ("Magma Towers · oriente", 95, 24, "magma"),
    258998104: ("Torre Avalanz", 167, 39, "avalanz"),
    833005098: ("Distrito Armida · Malva", 105, 31, "malva"),
}
METRO, MAGMA = 548212944, 433352689
FASHION, PLAZA, COSTCO, HOSPITAL, EGADE = 495292000, 129862196, 141433474, 1543042792, 1543035410
PODIUMS = (METRO, 433352619, MAGMA)
RETAIL = (FASHION, PLAZA, COSTCO, 433334139, 682532308, 682532309, *PODIUMS)
# The OSM extract has no building ways for these three slabs. Register the
# estimates separately instead of assigning the towers to unrelated ways.
# The projected bases follow the frontage between OSM ways 134426953 and
# 142214808, using the district plan and ground contacts in Esri World Imagery.
# https://distritoarmida.com/  https://www.openstreetmap.org/way/548212958
ARMIDA = [
    ("Olma", (636.25,50.42), 110, 31, 8.42, 4.01, .56),
    ("Acacia I", (646.51,54.47), 90, 25, 8.43, 3.74, .55),
    ("Acacia II", (658.10,60.83), 90, 25, 8.16, 3.75, .54),
]
# OSM way 121086892 in the same XZ frame. The actual park is northwest
# of EGADE. Stay north of Arroyo San Agustín and east of the dog park.
TAMAYO = [
    (553.63,116.6),(554.99,114.56),(555.76,113.45),(564.26,101.06),(564.35,100.68),
    (571.08,91.11),(571.29,88.88),(571.18,86.54),(569.27,85.4),(565.3,84.79),
    (560.56,83.31),(555.12,81.07),(552.73,80.54),(545.48,81.53),(537.22,83.79),
    (527.15,86.3),(512.07,84.07),(503.13,82.32),(496.6,81.39),(493.35,80.7),
    (490.71,80.51),(487.92,80.41),(484.82,80.97),(482.09,81.8),(480.72,85.91),
    (479.18,90.52),(477.98,93.08),(474.68,100.2),(473.32,104.72),(472.27,108.3),
    (471.9,113.55),(470.96,118.04),(477.36,119.11),(479,117.93),(479.55,117.72),
    (480.51,117.67),(482.51,117.83),(497.01,119.66),(497.5,119.07),(498.46,118.87),
    (503.3,119.59),(510.43,120.65),(517.29,121.61),(521.03,125.46),(532.41,127.44),
    (535.76,127.93),(537.22,127.89),(540.42,127.69),(542.02,127.48),(543.37,127.08),
    (544.61,126.51),(547.33,124.69),(549.97,122.01),(551.17,120.2),
]


def inside(q,p):
    x,z = q
    return sum((a[1]>z)!=(b[1]>z) and x<a[0]+(z-a[1])*(b[0]-a[0])/(b[1]-a[1])
               for a,b in edges(p))%2 == 1


def clearance(q,p):
    if not inside(q,p):
        return 0
    result = float("inf")
    for a,b in edges(p):
        dx,dz = sub(b,a)
        f = ((q[0]-a[0])*dx+(q[1]-a[1])*dz)/max(dx*dx+dz*dz,1e-9)
        result = min(result,length(q,mix(a,b,min(1,max(0,f)))))
    return result


def bounds(p):
    x,z = zip(*p)
    return min(x),max(x),min(z),max(z)


def roof_space(p):
    # Survey centers are vertex averages. For concave plans (notably EGADE)
    # that point can be in a courtyard or completely outside the building.
    l,r,t,b = bounds(p)
    candidates = [(l+(r-l)*(i+.5)/13,t+(b-t)*(j+.5)/13)
                  for i in range(13) for j in range(13)]
    return max((clearance(c,p),c) for c in candidates)


def hvac(p,y):
    radius,c = roof_space(p)
    assert radius>.38, (group,radius)
    plant_room(c,min(2.87,1.32*radius),min(1.81,.96*radius),y)


def strip(a,b,y,h,d,m):
    n = mul(right(a,b),d)
    wall(add(a,n),add(b,n),y,h,m)


def foundation(p,g,base):
    # Adjacent masks can overlap at a road corner. Defer the skirts until
    # we know all the final elevations, including any neighboring excavations.
    foundations[group] = (p,g,base)


def lobby(p,y,h,retail=False):
    for a,b in edges(p):
        span = length(a,b)
        pane(a,b,y,h,"ShopGlass" if retail else DARK,lights=.29 if retail else .16)
        strip(a,b,y+h*.78,.043,.027,BRONZE)
        if span<.81:
            continue
        count = max(1,round(span/(1.86 if retail else 2.39)))
        for i in range(count):
            c = mix(a,b,(i+.08)/count)
            bar(c,add(c,mul(right(a,b),.143)),y,h,.093,"Limestone" if retail else "Silver")
    ledge(p,y+h-.097,.097,.161,STONE if retail else "Silver",underside=True)


def balconies(a,b,y,pitch,rows,d,material):
    n = right(a,b)
    e,f = (add(q,mul(n,d)) for q in (a,b))
    for j in range(rows):
        h = y+pitch*j
        horizontal(a,b,f,e,h+.037,"Walk")
        wall(e,f,h-.045,.082,material)
        wall(e,f,h+.037,.19,RAIL)
        wall(e,f,h+.227,.022,material)
        for u,v in ((a,e),(f,b)):
            wall(u,v,h-.045,.082,material)
            wall(u,v,h+.037,.19,RAIL)


def canopy(a,b,y,w,d,curved=False):
    # The outward normal of every building edge points towards the street.
    u,n = unit(sub(b,a)),right(a,b)
    c = mix(a,b,.5)
    p = add(c,mul(n,d*.43))
    if curved:
        shape = [add(p,add(mul(u,w*.56*cos(i*tau/36)),mul(n,d*.69*sin(i*tau/36))))
                 for i in range(36)]
    else:
        shape = [add(p,add(mul(u,s*w*.5),mul(n,t*d*.56))) for s,t in [(-1,-1),(1,-1),(1,1),(-1,1)]]
    solid(shape,y+.86,.12,"Limestone","Silver",True)
    ledge(ccw(shape),y+.88,.036,.024,SOFT)
    for s in (-1,1):
        foot = add(c,add(mul(n,d*.74),mul(u,s*w*.34)))
        beam(xyz(foot,min(grade(foot),y)-.33),xyz(add(foot,mul(u,-s*.21)),y+.86),.072,"Silver")


def context(o,p,g,height,levels):
    key = o["osmId"]
    mall = key in RETAIL or o["type"] in ("commercial","retail")
    academic = o["type"]=="college"
    residential = o["type"] in ("apartments","hotel","house")
    glass = TEAL if academic else (DARK,TEAL,SILVER,ICE,BLUE)[key%5]
    stone = "Porcelain" if academic else ("Limestone",STONE,"Silver")[key%3]
    if key in (METRO,433352619):
        glass,stone = "FacadeGlass_Obsidian",SNOW
    if key==138339590:
        glass,stone = "FacadeGlass_Obsidian",STONE
    y = max(g+.14, -1.72) if key in (METRO,433352619,433334085,433352617,433334083) else g+.14
    top = g+height
    foundation(p,g,y)
    lobby_h = min(1.16 if mall else 1.01,(top-y-.21)*.54)
    if key==COSTCO:
        for a,b in edges(p):
            wall(a,b,y,lobby_h,"Limestone")
            strip(a,b,y+.21,.132,.044,"Retail_Red")
    else:
        lobby(p,y,lobby_h,mall)
    base = y+lobby_h
    rows = max(1,levels-1)
    roof = top-(.16 if mall or academic else .21)
    pitch = (roof-base)/rows
    for k,(a,b) in enumerate(edges(p)):
        span = length(a,b)
        if mall and key!=FASHION and key not in PODIUMS and span>3:
            # Opaque service/sales volumes with clerestories, no glass warehouses.
            wall(a,b,base,roof-base,STONE if key!=COSTCO else "Limestone")
            strip(a,b,roof-.36,.21,.022,DARK)
            for j in range(round(span/1.49)):
                q = mix(a,b,(j+.5)/round(span/1.49))
                bar(q,add(q,mul(right(a,b),.072)),base,roof-base,.065,stone)
        else:
            pane(a,b,base,roof-base,glass,rows=rows,lights=.16 if residential else .093)
            if span>2.6:
                count = max(1,round(span/(.83 if academic else 1.89)))
                for j in range(count):
                    c = mix(a,b,j/count)
                    bar(c,add(c,mul(right(a,b),.116)),base,roof-base,.055 if j else .147,stone)
                if residential and span>4.3:
                    balconies(mix(a,b,.09),mix(a,b,.51),base,pitch,rows,.283,"Limestone")
                if key==FASHION:
                    for j in range(round(span/.34)):
                        c = mix(a,b,(j+.5)/round(span/.34))
                        bar(c,add(c,mul(right(a,b),.134)),base,roof-base,.041,BRONZE)
        if not (academic or mall):
            for j in range(1,rows):
                strip(a,b,base+j*pitch-.049,.049,.019,"Graphite")
    if mall or academic:
        for j in range(1,rows+1):
            h = min(.14,pitch*.28)
            ledge(p,base+j*pitch-h,h,.115 if academic else .165,stone,underside=True)
    elif rows>=6:
        for j in range(4,rows,4):
            ledge(p,base+j*pitch-.078,.078,.098,stone,underside=True)
    cap(p,roof,"Walk" if key in PODIUMS else "Gravel")
    # Inward and outward returns on each parapet, with a narrow metal coping.
    rim(p,roof,min(top-roof,.21),.115,stone)
    if key not in (*PODIUMS,PLAZA,FASHION,COSTCO,433334088):
        hvac(p,roof)
    if key in (PLAZA,FASHION,COSTCO,*PODIUMS):
        special_roof(key,p,roof,y)
    elif key==433334088:
        # The orange hotel slab and green pad are on the shared podium, behind
        # the faceted Fashion Drive facade in the aerial.
        slab = prism((381.75,-27.92),3.53,8.82,.13,.273)
        masonry(slab,roof,10.54,14,OCHRE,.588,"slit")
        solid(prism((382.19,-29.11),3.01,3.13,.087,.273),roof+10.54,.134,"Pewter","Helideck")
        rim(circle((382.19,-29.11),.976,22),roof+10.69,.041,.074,SNOW)
    elif key==138339590:
        for a,b in edges(p):
            if length(a,b)>4.6:
                bar(a,add(a,mul(right(a,b),.67)),y,top-y+.42,.744,STONE)
                strip(a,b,roof-.24,.235,.149,"Graphite")
    elif key==433334139:
        # Sports club training pool, aligned to the wing beside the mall.
        mirror(prism((360.6,-45.28),5.21,4.89,.17,.273),g+.065)
        for i in range(5):
            z = -46.68+i*.707
            bar((358.66,z-.59),(362.48,z+.44),g+.188,.024,.046,SNOW)
    elif max(length(a,b) for a,b in edges(p))>9:
        a,b = max(edges(p),key=lambda e:length(*e))
        canopy(a,b,y,3.1,1.17)


def skylight(a,b,width,y,rise,flared=False):
    """Ribbed barrel vault following a wing's long axis."""
    v = right(a,b)
    sections = max(6,round(length(a,b)/.79))
    ribs = 14 if flared else 8
    def sample(i,j):
        s,t = i/ribs,j/sections
        curve = sin(s*pi)
        flare = t**3 if flared else 0
        x = width*(s-.5)*(1+.24*flare)
        c = mix(a,b,t)
        return xyz(add(c,mul(v,x)),y+.11+rise*curve*(1+.48*flare))
    for j in range(sections+1):
        for i in range(ribs+1):
            q = sample(i,j)
            if i<ribs:
                beam(q,sample(i+1,j),.063 if j%4==0 else .026,"Porcelain",4)
            if j<sections:
                beam(q,sample(i,j+1),.034 if flared else .022,"Silver",4)
            if i<ribs and j<sections:
                face(TEAL if i%3 else BLUE,[q,sample(i,j+1),sample(i+1,j+1),sample(i+1,j)],
                     [(0,.125),(0,0),(.0625,0),(.0625,.125)])
            if i<ribs and j in (0,sections):
                l,r = q,sample(i+1,j)
                if j==sections:
                    l,r = r,l
                face(ICE,[(l[0],y,l[2]),l,r,(r[0],y,r[2])],[(0,.125),(0,0),(.0625,0),(.0625,.125)])
    for i in (0,ribs):
        u,vv = sample(i,0),sample(i,sections)
        bar((u[0],u[2]),(vv[0],vv[2]),y,.11,.11,BRONZE)


def plaza(p,y):
    bottom = min(min(grade(q) for q in p)-.65,y-3)
    solid(p,bottom,y-bottom-.12,STONE)
    solid(p,y-.12,.12,"Limestone","Walk")


def metropolitan_deck():
    # Continuous public ground under the hotel, gallery, satellite retail
    # wing and the porte-cochère. Cross the driveway on a glazed skybridge.
    deck = [(401,-32.3),(414.6,-35.1),(429,-31.2),(426.5,-22.7),(445,-17.9),
            (447,-18.1),(455.1,-15.5),(446.8,1.1),(395,-7.17)]
    plaza(deck,-1.77)
    for a,b in [((402,-30.5),(397,-10.4)),((429,-21.53),(442.45,-18.1)),
                ((424.6,-4.04),(443.98,-1.04))]:
        allee(a,b,max(3,int(length(a,b)/2.28)),-1.77,1.65)
    mirror(oval(409.77,-29.96,5.52,3.24,32),-1.77)
    for x in (431.24,439.84):
        block((x,-4.77),.33,.36,-1.77,2.13,"Silver")
    a,b = (421.05,-7.36),(445.74,-3.69)
    bar(a,b,.36,.12,1.83,BRONZE,True)
    for s in (-1,1):
        u = mul(right(a,b),s*.79)
        c,d = add(a,u),add(b,u)
        if s<0:
            c,d = d,c
        pane(c,d,.48,.65,TEAL,lights=.22)
    bar(a,b,1.13,.109,1.83,"Porcelain")


def special_roof(key,p,y,g):
    if key==FASHION:
        # https://www.grupocaminoreal.com/camino-real-fashion-drive-monterrey/galeria
        # https://grupogim.com.mx/portafolio/fashiondrive
        # The oblique glazed galleria and its alternating folded roof panels
        # are immediately south of the dark hotel volume and rooftop pool.
        skylight((374.97,-41.96),(383.29,-50.27),3.91,y,.99,True)
        hotel = prism((377.95,-54.1),6.57,3.46,.11,.255)
        for a,b in edges(hotel):
            pane(a,b,y,11.43,"FacadeGlass_Obsidian",rows=15,lights=.132)
            for j in range(1,15):
                strip(a,b,y+j*.762,.058,.032,"Pewter")
            fascia(a,b,lambda q:y+10.89+.11*(q[0]-378),.085,.067,"Silver")
        cap(hotel,y+11.43,"Graphite")
        rim(hotel,y+11.43,.23,.094,PETROL)
        mirror(prism((376.67,-50.97),2.02,1.13,.147,.255),y)
        for a,b in edges(p):
            if length(a,b)<3.41:
                continue
            n = mul(right(a,b),.295)
            for f in (0,.81):
                u,v = add(mix(a,b,f),n),add(mix(a,b,f+.19),n)
                w = add(mix(u,v,.48),mul(n,1.38))
                face("Silver",[xyz(u,g),xyz(u,y+.36),xyz(w,y-.77),xyz(v,g)])
                face("Limestone",[xyz(u,y+.36),xyz(v,y+.36),xyz(w,y-.77)])
                face(STONE,[xyz(w,y-.77),xyz(v,y+.36),xyz(v,g)])
            bar(add(a,n),add(b,n),y-.16,.37,.31,"Silver")
            strip(a,b,g+.94,.178,.41,"Graphite")
        for c in [(373.82,-42.72),(375.42,-48.26),(387.82,-40.91)]:
            plant_room(c,2.41,1.54,y)
        a,b = max(((a,b) for a,b in edges(p) if right(a,b)[0]>.8),key=lambda e:length(*e))
        plaza([(389.7,-43.74),(394.68,-42.67),(397.74,-34.6),(391,-32.56)],g-.045)
        canopy(a,b,g,5.5,3.21,True)
        allee((395.02,-40.6),(396.19,-35.14),4,g-.045,1.39)
        # Light ribbon over the entry, limestone loggia, and a planted terrace.
        for a,b in edges(p):
            if length(a,b)>3.7:
                strip(a,b,y-.31,.09,.176,WARM)
                planter(mix(a,b,.13),mix(a,b,.87),y+.16,.29)
    elif key==PLAZA:
        # The long northwest arm is very narrow. Daylight each wing separately.
        for a,b,w in [((329,-83),(313,-30),3.68),((311,-23),(307,-12),3.32),
                      ((322,-5.1),(369,7.08),3.79),((372,-32),(366.4,-9.9),3.21)]:
            skylight(a,b,w,y,.68)
        for c in [(327,-73),(324,-62),(319,-48),(315,-37),(317,-22),(300,-18),
                  (337,9),(344,10.2),(368,13.22),(377.95,-10.1),(381.13,-13.64)]:
            if clearance(c,p)>1.7:
                plant_room(c,2.94,1.68,y)
        for a,b in edges(p):
            if length(a,b)>16:
                canopy(a,b,g,min(8,length(a,b)*.34),2.01)
                c,d = [add(mix(a,b,f),mul(right(a,b),.27)) for f in (.336,.664)]
                bar(c,d,g+.997,1.169,.36,"Graphite")
                strip(c,d,g+1.53,.092,.202,SOFT)
                if length(a,b)>25:
                    for j in range(1,10):
                        c = add(mix(a,b,j/10),mul(right(a,b),-1.69))
                        if clearance(c,p)>1.06:
                            block(c,1.39,.84,y,.11,"Silver",ICE)
    elif key==COSTCO:
        # Three parallel rows of roof units and the narrow shelter on the
        # parking side, following the loading-bay cutouts in Esri imagery.
        along,across = (.82,.573),(-.573,.82)
        for i in (-1,0,1):
            for j in range(-2,3):
                c = add((730.41,211.92),add(mul(along,5.85*i),mul(across,3.39*j)))
                if clearance(c,p)>1.02:
                    plant_room(c,1.19,.832,y)
        a,b = (720.47,203.08),(724.15,198.05)
        for j in range(5):
            q = mix(a,b,j/4)
            h = min(grade(q),g)-.77
            block(q,.119,.119,h,g+1.09-h,"Silver")
        bar(a,b,g+1.09,.139,1.95,"Retail_Red",True,"Limestone")
        for a,b in edges(p):
            strip(a,b,y-.465,.159,.113,"Retail_Red")
            strip(a,b,y-.604,.094,.113,"Retail_Blue")
        canopy((728.04,196.36),(730.95,195.87),g,3.29,1.41)
    elif key==METRO:
        metropolitan_deck()
        retail_court(g)
        for a,b in [((403.84,-27.21),(402.65,-21.82)),((415.34,-23.49),(419.04,-19.34)),
                    ((412.36,-10),(413.76,-15.71))]:
            allee(a,b,4,y,1.22)
        mirror(prism((416.43,-17.49),5.84,2.17,.38,.26),y)
        for j in range(11):
            x = 414.45+j*.34
            bar((x,-28.24),(x-.5,-25.48),y+.78,.067,.118,"Cedar")
        for x in (414.45,417.85):
            for c in [(x,-28.24),(x-.5,-25.48)]:
                block(c,.109,.109,y,.78,BRONZE)
    elif key==MAGMA:
        mirror(prism((587.22,20.17),4.96,2.17,.21,.52),y)
        allee((580.13,18.06),(594.44,26.52),9,y,1.18)
    else:
        hvac(p,y)
        canopy(*max(edges(p),key=lambda e:length(*e)),g,4.17,1.6)



# Photographic references (geometry authored here, no photos in the asset):
# https://safihotel.com/galeria-safi-monterrey-metropolitan/
# https://metropolitancenter.mx/galeria-oficinas/
# https://metropolitancenter.mx/wp-content/uploads/blog-cc-con-safi.jpg
PETROL, NAVY, AQUA = "FacadeGlass_Petrol", "FacadeGlass_Ink", "FacadeGlass_Aqua"
OCHRE, CLAY, CREAM, SNOW = "Zambrano_Ocre", "EGADE_Terracotta", "Cantera", "Porcelain"
palette.update({
    PETROL:("17506b",.46,.153), NAVY:("142639",.44,.14),
    AQUA:("397589",.48,.125,"wall"), "FacadeGlass_VAO":("6297c4",.49,.11,"wall"),
    "FacadeGlass_Obsidian":("233448",.47,.16,"wall"),
    OCHRE:("ca8050",.025,.75,"tile"), CLAY:("af4f35",.015,.72,"tile"),
    CREAM:("efd8b7",.03,.65), "Magma_Stone":("423f41",.07,.65,"tile"),
    "Helideck":("538477",.02,.72), "Carmine":("9b203d",.06,.49),
    "Terrace_Roof":("ac5b49",.04,.62), "EGADE_Indigo":("554b88",.03,.72),
    "Retail_Red":("ac2729",.13,.43), "Retail_Blue":("154b8b",.22,.37),
})


def fascia(a,b,l,h,d,mat):
    """Splayed edge from l(a) to l(b), with its own projecting top surface."""
    n = mul(right(a,b),d)
    v,w = add(a,n),add(b,n)
    face(mat,[xyz(v,l(a)),xyz(v,l(a)+h),xyz(w,l(b)+h),xyz(w,l(b))])
    face(mat,[xyz(v,l(a)+h),xyz(a,l(a)+h),xyz(b,l(b)+h),xyz(w,l(b)+h)])


def safi(c,g,base,top):
    # The glass drum and mast share the north shoulder. Two opposing oblique
    # silver ribbons wrap the facade, with the hotel wordmark below the first.
    def at(t):
        x,z = 2.97*cos(t),4.165*sin(t)
        return add(c,(.963*x-.269*z,.269*x+.963*z))
    def crest(q):
        return top-6.46-.385*(q[1]-c[1])
    def lower(q):
        return g+17.81-.306*(q[1]-c[1])
    def upper(q):
        return g+31.87+.362*(q[1]-c[1])
    p = [at(i*tau/40) for i in range(40)]
    for i,(a,b) in enumerate(edges(p)):
        lo,hi = crest(a),crest(b)
        face(PETROL,[xyz(a,base),xyz(a,lo),xyz(b,hi),xyz(b,base)])
        # Flush metal mullions. Avoid a horizontal band on every floor.
        beam(xyz(a,base),xyz(a,lo),.019,"Pewter",4)
        for j in range(46):
            y = base+(top-base-5)*j/46
            if y+.46<min(lo,hi) and rng.random()<.157:
                strip(mix(a,b,.06),mix(a,b,.57),y,.385,.034,rng.choice((GLOW,SOFT,WARM)))
        for f in (lower,upper,crest):
            fascia(a,b,f,.254,.113,"Silver")
            fascia(a,b,lambda q:f(q)+.104,.061,.124,PENT)
        face("Pewter",[xyz(c,crest(c)),xyz(b,hi),xyz(a,lo)])
    mast = at(4.42)
    solid(circle(mast,.554,24),base,top-base-2.47,"Silver","Pewter")
    solid(circle(mast,.568,24),top-2.47,.144,PENT)
    solid(circle(mast,.086,10),top-2.326,2.326,"Silver",PENT)
    # Stroke lettering on the curved glass. Each glyph is tangent to the drum.
    strokes = [[(1,1),(0,1),(0,.5),(1,.5),(1,0),(0,0)],
               [(0,0),(.5,1),(1,0),(.8,.41),(.2,.41)],
               [(0,0),(0,1),(1,1),(0,1),(0,.5),(.8,.5)],
               [(.5,1),(.5,0)]]
    for i,path in enumerate(strokes):
        def letter(pt):
            x,z = pt
            q = at(3.315-(i+x*.78)*.172)
            return xyz(mix(c,q,1.023),g+15.76+z*.843)
        for a,b in zip(path,path[1:]):
            beam(letter(a),letter(b),.054,PENT,5)


def metropolitan(c,p,g,base,top,key,floors):
    # Broad bowed glass faces framed in white. The two roof slopes reverse.
    sign = 1 if key==548212946 else -1
    def crest(q):
        return top-1.28+sign*.29*(q[1]-c[1])
    roof = []
    for k,(a,b) in enumerate(edges(p)):
        n = right(a,b)
        def edge(t):
            return add(mix(a,b,t),mul(n,.369*sin(t*pi) if abs(n[0])>.65 else -.187*sin(t*pi)))
        for j in range(12):
            l,r = edge(j/12),edge((j+1)/12)
            roof.append(l)
            face(PETROL,[xyz(l,base),xyz(l,crest(l)),xyz(r,crest(r)),xyz(r,base)])
            if j in (1,2,3,8,9,10):
                rows = floors-8
                pitch = (top-1.98-base)/rows
                pane(add(l,mul(n,.026)),add(r,mul(n,.026)),base,rows*pitch,NAVY,
                     count=1,rows=rows,lights=.125)
                if j in (1,8):
                    balconies(l,edge((j+3)/12),base,pitch,rows,.128,"Pewter")
            if j in (0,4,7):
                beam(xyz(l,base),xyz(l,crest(l)),.064,"Pewter",4)
            fascia(l,r,lambda q:crest(q)-.285,.285,.107,SNOW)
            # A small number of bright horizontal frames at the service floors.
            for f in range(5,floors-10,6):
                y = base+(top-1.28-base)*f/(floors-7)
                strip(l,r,y,.219,.179,SNOW)
            cut = top-(5.19 if sign==1 else 7.16)
            fascia(l,r,lambda q:cut-sign*.227*(q[1]-c[1]),.229,.186,SNOW)
        bar(a,add(a,mul(n,.24)),base,crest(a)-base,.32,SNOW)
    for a,b in edges(roof):
        face("Graphite",[xyz(c,crest(c)-.08),xyz(b,crest(b)-.08),xyz(a,crest(a)-.08)])
    # Keep the bright corner tip precisely at the survey height.
    q = max(roof,key=crest)
    block(q,.28,.28,crest(q)-.29,top-crest(q)+.29,SNOW)


def retail_court(y):
    # Scalloped retail terraces face the roundabout. Keep the curved mouth
    # of the actual OSM podium clear at street level.
    c = (409.92,-31.07)
    for i in range(3):
        r = 4.18-.41*i
        h = y+1.05*i
        arc = [polar(c,r,.016*pi+t*pi*.895/28) for t in range(29)]
        for j,(a,b) in enumerate(zip(arc,arc[1:])):
            pane(b,a,h,.85,NAVY,lights=.37)
            bar(a,b,h+.85,.174,.76 if i!=1 else 1.22,BRONZE,True,roof="Walk")
            strip(b,a,h+.88,.054,.399 if i!=1 else .62,WARM)
            if j%4==0:
                solid(circle(a,.057,8),h,.86,"Silver")
    solid(circle((410.02,-27.59),1.18,20),y+2.09,1.46,PETROL,"Graphite")
    for i in range(8):
        a = .37+i*.348
        oak(polar(c,4.72,a),y+3.86,1.33)


# Legorreta's project galleries document both campuses. Only the plinth fills
# the complete OSM outline at Zambrano. The hospital and clinic leave courts.
# https://www.legorreta.mx/proyecto-centro-medico-zambrano-hellion
# https://www.skyscrapercenter.com/building/hospital-zambrano-hellion/23750
# https://www.legorreta.mx/proyecto-egade-escuela-de-graduados-en-administracion-y-direccion-de-empresas-itesm
def masonry(p,y,h,rows,stone,spacing=.94,style="square"):
    # Deep inset reveals, a dark reveal on the lintel, and a bright sill.
    p = ccw(p)
    pitch = h/rows
    for a,b in edges(p):
        wall(a,b,y,h,stone)
        n = right(a,b)
        if length(a,b)<spacing*.63:
            continue
        cols = max(1,round(length(a,b)/spacing))
        for j in range(rows):
            for k in range(cols):
                if style=="magma":
                    if rng.random()<.22:
                        continue
                    w = rng.choice((.27,.44,.74))
                    wh = pitch*rng.choice((.38,.67,.77))
                else:
                    w = {"square":.51,"slit":.313,"screen":.76,"clinic":.46}[style]
                    wh = pitch*{"square":.52,"slit":.53,"screen":.79,"clinic":.59}[style]
                start = y+pitch*j+(pitch-wh)*.53
                l,r = [mix(a,b,(k+.5+s*w*.5)/cols) for s in (-1,1)]
                u,v = add(l,mul(n,.034)),add(r,mul(n,.034))
                depth = .136 if style!="magma" else rng.choice((.085,.186,.385))
                m = rng.choice((WARM,SOFT,GLOW)) if rng.random()<.116 else NAVY
                if style=="screen":
                    wall(u,v,start,wh,OCHRE)
                    strip(mix(l,r,.23),mix(l,r,.77),start+.09,wh*.61,.052,m)
                else:
                    wall(u,v,start,wh,m)
                if style in ("square","magma","screen"):
                    e,f = add(l,mul(n,depth)),add(r,mul(n,depth))
                    wall(e,u,start,wh,stone)
                    wall(v,f,start,wh,stone)
                    horizontal(u,v,f,e,start,"Limestone" if style!="magma" else "Graphite")
                    face("Shadow",[xyz(pt,start+wh) for pt in (u,v,f,e)])
    cap(p,y+h,"Gravel")


def zambrano(p,g):
    y = g+.182
    foundation(p,g,y)
    # South inpatient wings. The courtyard opens east towards the driveway.
    rear = [(392.1,43.85),(410.8,42.54),(415.87,47.25),(416.65,51.43),(412.32,51.85),
            (411.91,48.58),(404.64,49.25),(405.55,56.66),(416.86,55.56),
            (417.45,62.04),(393.97,64.04)]
    masonry(rear,y,4.32,5,OCHRE,1.12)
    rim(rear,y+4.32,.155,.114,CREAM)
    for c,w,d in [((410.35,45.7),5.63,2.95),((411.53,59.36),8.41,2.98)]:
        solid(prism(c,w,d,.12,-.092),y+4.32,.37,OCHRE,"Terrace_Roof")
    for j in range(6):
        block((402.61+j*.1,48.39+1.51*j),3.22,1.37,y+4.32,.51,"Limestone",CREAM)
    # Green square roof pad and the white medical cross seen from above.
    pad = (398.98,58.05)
    solid(prism(pad,5.08,5.08,.12,-.096),y+4.32,.318,"Pewter","Helideck")
    for (a,b),(c,d) in zip(edges(circle(pad,1.84,40)),edges(circle(pad,1.704,40))):
        horizontal(a,b,d,c,y+4.671,SNOW)
    block(pad,2.57,.81,y+4.667,.04,SNOW)
    for sign in (-1,1):
        block(add(pad,(0,.845*sign)),.81,.88,y+4.667,.04,SNOW)
    for c in ((397.84,49.85),(398.15,52.55)):
        plant_room(c,2.83,1.74,y+4.32)
    # North L-shaped outpatient wing, projecting concrete cubicles and a
    # glazed setback under a very thin roof. The corner faces the roundabout.
    north = [(386.81,32.81),(390.04,28.75),(395.09,32.86),(399.14,27.96),
             (403.05,31.31),(398.22,37.68),(393.28,38.75)]
    masonry(north,y,4.57,5,CREAM,1.03,"screen")
    for a,b in edges(offset(north,-.13)):
        pane(a,b,y+4.57,.625,NAVY,lights=.11)
    solid(offset(north,.32),y+5.195,.173,"Limestone",SNOW,True)
    # The tower is 63.9 m and 16 stories. Narrow north-facing slots contrast
    # with the punched windows on the two lateral walls.
    shaft = [(392.07,38.24),(401.32,37.31),(401.96,44.23),(392.83,45.11)]
    top = g+12.78
    masonry(shaft,y,top-y-.83,16,CREAM,.847,"clinic")
    for k,(a,b) in enumerate(edges(shaft)):
        n = right(a,b)
        if k in (0,2):
            strip(a,b,y,top-y-.805,.071,CREAM)
            for i in (1,2,3,4,5,11,12,13,14,15):
                strip(mix(a,b,(i-.18)/16),mix(a,b,(i+.17)/16),y+.56,top-y-2.26,.097,NAVY)
            strip(mix(a,b,.411),mix(a,b,.589),y,top-y-.39,.133,NAVY)
            for f in (.396,.604):
                q = mix(a,b,f)
                bar(sub(q,mul(n,2.42)),add(q,mul(n,.693)),y,top-y,.215,OCHRE)
        else:
            strip(mix(a,b,.055),mix(a,b,.185),y,top-y-.785,.114,PETROL)
    # Projecting red observation room, rooftop plant and the stone entry wall.
    block((402.39,42.6),1.83,1.77,y+8.24,1.94,"Carmine")
    block((403.29,42.6),.171,1.54,y+8.54,1.36,PETROL)
    plant_room((395.38,40.59),2.54,1.86,top-.83)
    block((403.57,39.58),4.38,2.09,y+1.034,.45,OCHRE,"Limestone")
    block((405.34,39.58),.29,3.05,y,1.77,STONE)
    for i in range(4):
        planter((403.22+i*.33,41.28),(403.22+i*.33,42.6),y,.25)
    for i in range(6):
        q = (417.76+.79*i,51.6+1.82*i)
        if clearance(q,p)>.49:
            oak(q,y,1.43)
    # Small crescent shelter at the secondary patient entrance.
    canopy((412.33,49.05),(412.6,51.05),y,2.34,1.47,True)


def egade(p,g):
    y = g+.149
    foundation(p,g,y)
    masonry(p,y,2.47,3,CLAY,.569,"slit")
    rim(p,y+2.47,.176,.091,CLAY)
    # The entrance monolith has a square aperture below its upper corner.
    x,z = 575.58,126.54
    block((x,z),.61,3.22,y+2.47,2.94,CLAY)
    for dz,w in ((-1.43,.36),(.56,2.1)):
        block((x,z+dz),.61,w,y+5.41,.765,CLAY)
    block((x,z),.61,3.22,y+6.175,.397,CLAY)
    plinth = oval(566.52,129.67,6.35,6.32)
    plaza(plinth,y-.032)
    for j in range(6):
        solid(circle((566.46,129.79),1.53-.193*j,28),y+.074*j,.077,STONE,"Walk")
    for a,b in zip(p,p[1:]):
        if 565<a[0]<573 and 133.46<a[1]<135.38:
            strip(a,b,y,2.45,.114,"EGADE_Indigo")


def milarca(p,g):
    # https://museolamilarca.mx/acerca/ — white plaster, a polygonal turret
    # and projecting brown tile roofs at the edge of Parque Rufino Tamayo.
    y = g+.12
    foundation(p,g,y)
    masonry(p,y,1.96,2,"Limestone",1.23,"slit")
    for c,r in [((533.12,109.54),1.31),((536.43,107.51),1.27)]:
        tower = circle(c,r,8)
        solid(tower,y,2.97,"Limestone")
        for a,b in edges(tower):
            strip(mix(a,b,.37),mix(a,b,.63),y+2.23,.387,.031,NAVY)
        for a,b in edges(circle(c,r+.22,8)):
            face("Clay",[xyz(b,y+2.92),xyz(a,y+2.92),xyz(c,y+4.09)])
    for x,z,w,d in [(540.84,109.68,5.68,5.02),(536.33,112.32,6.93,2.64)]:
        a,b = (x-w*.34,z),(x+w*.34,z)
        for j,(l,r) in enumerate(edges(rect(x,z,w,d))):
            ridge = ((a,b),(b,),(b,a),(a,))[j]
            face("Clay",[xyz(r,y+1.96),xyz(l,y+1.96)]+[xyz(q,y+2.87) for q in ridge])


# Photographic silhouette references:
# https://commons.wikimedia.org/wiki/File:Ko_by_Victor_M._Torres.jpg
# https://www.glrarquitectos.com/es/proyectos/magma-towers-es
# https://www.ipproyectos.com/proy_ea/dataflux.html
# https://commons.wikimedia.org/wiki/File:Helicon_Building_Monterrey.jpg
# https://valleoriente.com/images/liu-residences.jpg
# https://distritoarmida.com/residencial-olma/
def avalanz(p,base,top):
    # Three dark curtain-wall volumes with open truss floors. Broad paired
    # concrete pylons and a narrow central slot on each short elevation.
    for a,b in edges(p):
        n = right(a,b)
        if length(a,b)<6:
            wall(a,b,base,top-base,NAVY)
            for s,t in ((.036,.461),(.539,.964)):
                bar(mix(a,b,s),mix(a,b,t),base,top-base,.392,STONE)
            continue
        for f in (.012,.988):
            c = mix(a,b,f)
            bar(c,add(c,mul(n,.324)),base,top-base,.67,CREAM)
        for lo,hi,depth in [(0,.273,.114),(.316,.639,.395),(.682,.947,.145)]:
            u,v = (add(mix(a,b,f),mul(n,depth)) for f in (.046,.954))
            y,h = base+lo*(top-base),(hi-lo)*(top-base)
            pane(u,v,y,h,"FacadeGlass_Obsidian",rows=round(38*(hi-lo)),lights=.089)
            for j in range(1,round(38*(hi-lo))):
                strip(u,v,y+j*h/round(38*(hi-lo)),.04,.019,NAVY)
            bar(u,v,y+h-.094,.094,.144,"Graphite")
            for q in (u,v):
                bar(q,sub(q,mul(n,depth+.08)),y,h,.164,SNOW)
        for lo,hi in ((.273,.316),(.639,.682),(.947,1)):
            y,h = base+lo*(top-base),(hi-lo)*(top-base)
            strip(a,b,y,h,-.112,NAVY)
            for i in range(5):
                u,v = (mix(a,b,.057+.886*f/5) for f in (i,i+1))
                beam(xyz(u,y),xyz(v,y+h-.073),.071,"Silver")
                beam(xyz(v,y),xyz(u,y+h-.073),.071,"Silver")
            bar(a,b,y+h-.13,.13,.214,"Silver")
    cap(p,top-.125,"Graphite")


def glazed_tiers(o,p,style,base,top,floors):
    c = tuple(o["centerXZ"])
    n = floors-1
    roof = top-(1.67 if style=="helicon" else .835)
    pitch = (roof-base)/n
    if style=="koi":
        # The lower offices step back twice into a narrower residential shaft.
        # The source contains a mid-edge survey point on two sides.
        p = [q for i,q in enumerate(p) if
             abs(cross(unit(sub(q,p[i-1])),unit(sub(p[(i+1)%len(p)],q))))>.1]
        assert len(p)==4
    tiers = {
        "koi":[(21,1,1,0,0),(42,.82,.777,-.52,.62),(n,.665,.654,-1.08,.19)],
        "helicon":[(21,1,1,0,0),(30,.935,.947,.156,.21),(n,.83,.88,.32,.17)],
        "malva":[(7,1,1,0,0),(n,.938,.938,0,0)],
        "liu":[(n-4,1,1,0,0),(n,.786,.81,.21,.12)],
        "armida":[(n,1,1,0,0)],
    }
    prev = 0
    for end,sx,sz,dx,dz in tiers[style]:
        q = [(c[0]+(x-c[0])*sx+dx,c[1]+(z-c[1])*sz+dz) for x,z in p]
        lo,hi = base+pitch*prev,base+pitch*end
        count = end-prev
        for k,(a,b) in enumerate(edges(q)):
            span = length(a,b)
            nrm = right(a,b)
            glass = {"liu":BLUE,"koi":"FacadeGlass_VAO","armida":AQUA,
                     "malva":ICE,"helicon":"FacadeGlass_Obsidian"}[style]
            pane(a,b,lo,hi-lo,glass,rows=count,lights=.115)
            if style=="koi":
                for j in range(1,count):
                    strip(a,b,lo+j*pitch-.043,.057 if prev else .03,.034,"Silver" if prev else "Pewter")
                if end==n:
                    for j in range(14):
                        t = mix(a,b,j/14)
                        bar(t,add(t,mul(nrm,.12)),hi-pitch*2.25,pitch*2.25,.059,"Silver")
                for f in (.067,.934):
                    t = mix(a,b,f)
                    bar(t,add(t,mul(nrm,.126)),lo,hi-lo,.089,"Silver")
            elif style=="liu":
                for f in (.106,.362,.638,.894):
                    t = mix(a,b,f)
                    bar(t,add(t,mul(nrm,.144)),lo,hi-lo,.119,STONE)
                if not prev:
                    for l,r in ((.019,.174),(.826,.981)):
                        balconies(mix(a,b,l),mix(a,b,r),lo,pitch,count,.301,"Graphite")
                    if abs(nrm[0])>.65:
                        for j in range(count):
                            strip(a,b,lo+j*pitch,.152,.163,STONE)
            elif style=="armida" and span>1:
                if span>5:
                    for j in range(1,count):
                        strip(a,b,lo+j*pitch,.072,.079,"Silver" if o["name"].endswith("Olma") else CREAM)
                    for i in range(11):
                        t = mix(a,b,i/10)
                        bar(t,add(t,mul(nrm,.096)),lo,hi-lo,.06 if i%3 else .092,"Silver")
                else:
                    strip(a,b,lo,hi-lo,.048,"Graphite")
                    for k0 in (1,3,5):
                        strip(mix(a,b,k0/7),mix(a,b,(k0+.157)/7),lo,hi-lo,.084,"Silver")
            elif style=="malva" and not prev:
                for j in range(count):
                    strip(a,b,lo+j*pitch,.393,.099,SNOW)
            elif style=="helicon" and span>3:
                for i in range(7):
                    u,v = mix(a,b,i/14),mix(a,b,(i+.86)/14)
                    for j in range(0,count,2):
                        if rng.random()<.57:
                            strip(u,v,lo+j*pitch,.95*min(count-j,2)*pitch,.052,rng.choice(("Pewter","Graphite","Silver")))
        cap(q,hi,"Gravel")
        ledge(q,hi-.124,.124,.42 if style=="helicon" else .112,"Silver",underside=True)
        if end!=n and style=="helicon":
            ledge(q,hi-.72,.544,.14,ICE)
        prev = end
    hvac(q,roof)
    if style=="helicon":
        # Broad flying cap and the tall illuminated vertical blade.
        solid(offset(q,.479),roof+.499,.188,"Graphite","Silver",True)
        a,b = max(edges(q),key=lambda e:length(*e))
        bar(mix(a,b,.45),mix(a,b,.74),roof,.995,1.07,ICE)
        bar(mix(a,b,.45),mix(a,b,.74),roof+.995,top-roof-.995,1.07,SOFT)
    else:
        for a,b in edges(q):
            pane(a,b,roof,top-roof-.103,glass,lights=.21)
            for j in range(max(1,round(length(a,b)/.336))):
                t = mix(a,b,j/max(1,round(length(a,b)/.336)))
                bar(t,add(t,mul(right(a,b),.093)),roof,top-roof-.088,.056,"Silver")
        ledge(q,top-.171,.062,.071,PENT)
        solid(q,top-.103,.103,"Silver","Graphite")


def tower(o,p,g,style,h,floors):
    c = tuple(o["centerXZ"])
    key = o["osmId"]
    top = g+h
    base = -1.72 if style in ("metro","safi") else g+.14
    foundation(p,g,base)
    if style in ("metro","safi","magma"):
        start = -3.43+1.44 if style=="magma" else -3.07+5.04
        # An inset avoids coplanar walls where a shaft shares a podium edge.
        skin = offset(p,-.064)
        lobby(skin,base,min(1.07,start-base))
        if start>base+1.07:
            for a,b in edges(skin):
                pane(a,b,base+1.07,start-base-1.07,AQUA,rows=6,lights=.14)
    else:
        start = base+1.12
        lobby(p,base,start-base)
        if style in ("koi","helicon","avalanz","liu"):
            canopy(*max(edges(p),key=lambda e:length(*e)),base,3.21,1.42,style=="liu")
    cap(p,start,"Walk")
    if style=="koi":
        plaza([(638.23,151.93),(651.1,153.13),(650.35,162.84),
               (647.07,166.61),(637.99,165.16)],base-.063)
        allee((639.52,164.75),(646.71,165.52),5,base-.063,1.52)
    elif style=="liu":
        podium = offset(p,.91)
        plaza(podium,base-.077)
        a,b = max(edges(podium),key=lambda edge:right(*edge)[1])
        for t in (.086,.91):
            q = add(mix(a,b,t),mul(right(a,b),-.41))
            oak(q,base-.077,1.63)
    elif style=="armida":
        plaza(offset(p,.84),base-.07)
        a,b = max(edges(p),key=lambda edge:length(*edge)*right(*edge)[1])
        normal = mul(right(a,b),.62)
        allee(add(a,normal),add(b,normal),5,base-.07,1.23)
    if style=="safi":
        safi(c,g,start,top)
    elif style=="metro":
        metropolitan(c,p,g,start,top,key,floors)
    elif style=="avalanz":
        avalanz(p,start,top)
    elif style=="magma":
        masonry(p,start,top-start-.265,floors-2,"Magma_Stone",.681,"magma")
        rim(p,top-.265,.265,.122,"Magma_Stone")
    else:
        glazed_tiers(o,p,style,start,top,floors)


def rufino():
    center = (506.66,102.14)
    y = grade(center)+.27
    outline = oval(*center,13.71,5.39,48)
    assert all(inside(q,TAMAYO) for q in outline)
    assert all(not inside(q,p) and not inside(p[0],outline)
               for p in footprints for q in outline)
    plaza(outline,y)
    mirror(oval(508.39,102.39,8.24,3.59,48),y)
    p = rect(502.89,101.73,2.27,2.04,.246)
    for a,b in edges(p):
        pane(a,b,y,1.03,TEAL,lights=.24)
    for x in (501.32,504.41):
        for z in (100.67,102.84):
            beam((x,y,z),(x+.2,y+1.03,z),.051,BRONZE)
    solid(rect(503.04,101.78,4.38,2.76,.26),y+1.03,.132,"Cedar","Limestone",True)
    for i in range(12):
        x = 501.25+i*.32
        bar((x,100.53),(x,103.03),y+1.162,.093,.061,"Cedar")
    for j in range(11):
        a = .12+pi*j/11
        c = add(center,(6.04*cos(a),2.18*sin(a)))
        if j not in (4,5,6):
            oak(c,y,1.12+rng.random()*.5)
    for j in range(4):
        block((502.87+j*.16,103.14+.23*j),2.49,.26,y,.249-.06*j,"Walk")



sectors = {"west":"Valle Oriente · Metropolitan", "east":"Valle Oriente · VAO"}
catalog = defaultdict(list)
footprints = []
foundations = {}
mask_bounds = defaultdict(list)
block_for = {way:label for label,ways in BLOCKS.items() for way in ways}


def padded(label,points):
    l,r,t,b = bounds(points)
    return {"name":label,"minX":l-2.2,"maxX":r+2.2,"minZ":t-2.2,"maxZ":b+2.2,
            "groundY":grade(((l+r)*.5,(t+b)*.5))}


def existing_masks():
    out = []
    for name in ("tower-arbol","tower-dahlia","tower-punto-central","corridor-landmarks-2026",
                 "modern-corridor-2026"):
        for label,lo,hi,_,_ in inspect(OUT.with_name(name+".glb")):
            l,t = map(float,lo[::2])
            r,b = map(float,hi[::2])
            if name=="modern-corridor-2026":
                # One baked mesh (all twelve buildings and the streetscape).
                # Split along the paseo so each half has its own local grade.
                out.extend([padded("Arboleda · Dana, Luna y Roble",[(l,t),(r,16)]),
                            padded("Arboleda · La Nube y Sofía",[(l,16),(r,b)])])
            else:
                out.append(padded(label,[(l,t),(r,b)]))
    return out


def gather_sites():
    rows = [o for o in osm["buildings"] if o["zone"]==1 and min(x for x,z in o["footprintXZ"])>=170]
    assert set(block_for)=={o["osmId"] for o in rows}, "Survey changed, review block membership"
    unique = {}
    for o in rows:
        p = ccw(list(map(tuple,o["footprintXZ"])))
        marker = tuple(sorted(p))
        if marker in unique:
            # Two DOMUS AUREA ways have opposite winding and identical vertices.
            assert unique[marker]["groundY"]==o["groundY"]
            unique[marker]["osmIds"].append(o["osmId"])
            continue
        key = o["osmId"]
        levels = int(o["levels"] or max(2,round(o["heightM"]/4)))
        height = o["heightM"]
        if key==HOSPITAL:
            height,levels = 63.9,16
        if key==EGADE:
            height,levels = 33.61,4
        if key==FASHION:
            height,levels = 21,4
        name,height,levels,style = TOWERS.get(key,(o["name"] or f"Valle Oriente · {key}",height,levels,None))
        unique[marker]=dict(o,name=name,osmIds=[key],levels=levels,heightM=height,style=style,footprintXZ=p)
    entries = list(unique.values())
    for name,c,h,levels,w,d,angle in ARMIDA:
        key = "armida-"+name
        block_for[key] = block_for[833005098]
        entries.append(dict(name="Distrito Armida · "+name,osmId=key,osmIds=[],levels=levels,heightM=h,
                            centerXZ=c,groundY=grade(c),style="armida",footprintXZ=prism(c,w,d,.21,angle)))
    for o in entries:
        p = o["footprintXZ"]
        footprints.append(p)
        mask_bounds[block_for[o["osmId"]]].extend(p)
    return entries


def assemble():
    global group,parts
    entries = gather_sites()
    for o in entries:
        group = o["osmId"]
        p = o["footprintXZ"]
        g,h,levels = o["groundY"],o["heightM"]/5,o["levels"]
        if group==HOSPITAL:
            zambrano(p,g)
        elif group==EGADE:
            egade(p,g)
        elif group==1311097121:
            milarca(p,g)
        elif o["style"]:
            tower(o,p,g,o["style"],h,levels)
        else:
            context(o,p,g,h,levels)
    group = "Parque Rufino Tamayo"
    block_for[group] = block_for[1311097121]
    rufino()

    # Bounds include awnings, landscaped decks and tree crowns. Skirts use
    # the original footprint and cannot extend those horizontal bounds.
    for (key,_),surface in parts.items():
        v = np.asarray(surface.vertices,dtype="<f4")
        low,high = v.min(axis=0)[:3],v.max(axis=0)[:3]
        mask_bounds[block_for[key]].extend([tuple(map(float,q[::2])) for q in (low,high)])
    assert len(BLOCKS)<=26
    masks = [padded(k,mask_bounds[k]) for k in dict.fromkeys([*BLOCKS,*mask_bounds])]
    masks.extend(existing_masks())
    assert len(masks)<=36
    for group,(p,g,base) in foundations.items():
        l,r,t,b = bounds(p)
        lowest = min(m["groundY"] for m in masks if m["minX"]<=r and m["maxX"]>=l and
                     m["minZ"]<=b and m["maxZ"]>=t)
        bottom = min(g-3, min(grade(q) for q in p)-.65, lowest-.84)
        solid(p,bottom,base-bottom,STONE,"Walk",True)
    # Batch by sector and finish only after measuring every site's geometry.
    batches = defaultdict(Surface)
    areas = {}
    records = {o["osmId"]:o for o in entries}
    for (key,mat),surface in parts.items():
        v = np.asarray(surface.vertices,dtype="<f4")
        assert np.isfinite(v).all()
        lo,hi = v.min(axis=0)[:3],v.max(axis=0)[:3]
        if key in areas:
            l,r = areas[key]
            areas[key] = np.minimum(l,lo),np.maximum(r,hi)
        else:
            areas[key] = lo,hi
        east = (key in records and records[key]["centerXZ"][0]>=500) or key=="Parque Rufino Tamayo"
        sector = "east" if east else "west"
        batch = batches[sector,mat]
        first = len(batch.vertices)
        batch.indices.extend(i+first for i in surface.indices)
        batch.vertices.extend(v)
        surface.ids.clear()
    parts = batches
    for batch in parts.values():
        batch.vertices = np.asarray(batch.vertices,dtype="<f4")
    for key,o in records.items():
        lo,hi = areas[key]
        y = o["groundY"]
        assert lo[1]<=y-2.999, (key,"foundation",lo,y)
        if o["style"] or key in (HOSPITAL,EGADE):
            assert abs(hi[1]-y-o["heightM"]/5)<.012,(key,"crown",hi[1],y+o["heightM"]/5)
        record = {k:o[k] for k in ("name","osmIds","heightM","levels","centerXZ","groundY","footprintXZ")}
        record["source"] = "OpenStreetMap" if o["osmIds"] else "estimated · Armida plan and imagery"
        sector = "east" if o["centerXZ"][0]>=500 else "west"
        catalog[sectors[sector]].append(record)
    return {"supersededPerimeterNodes":SUPERSEDED,"masks":masks}


def verify():
    manifest = json.loads(MASKS.read_text())
    masks = manifest["masks"]
    assert len(masks)<=36 and manifest["supersededPerimeterNodes"]==SUPERSEDED
    for box in masks:
        l,r,t,b,y = [box[k] for k in ("minX","maxX","minZ","maxZ","groundY")]
        assert l<r and t<b and abs(grade(((l+r)/2,(t+b)/2))-y)<1e-8
    for label,pts in mask_bounds.items():
        box = next(m for m in masks if m["name"]==label)
        assert all(box["minX"]+2.19999<=x<=box["maxX"]-2.19999 and
                   box["minZ"]+2.19999<=z<=box["maxZ"]-2.19999 for x,z in pts)
    stats = list(inspect(OUT))
    with OUT.open("rb") as f:
        f.seek(12)
        size,tag = struct.unpack("<I4s",f.read(8))
        doc = json.loads(f.read(size))
        blob = f.read()
    assert tag==b"JSON" and len(blob)==doc["buffers"][0]["byteLength"]+8
    prims = [p for m in doc["meshes"] for p in m["primitives"]]
    for p in prims:
        ext = p["extensions"][DRACO]
        view = doc["bufferViews"][ext["bufferView"]]
        start = 8+view["byteOffset"]
        assert blob[start:start+5]==b"DRACO" and view["byteLength"]+start<=len(blob)
    assert {GLOW,WARM,SOFT,PENT,BRONZE,STONE,WATER,RAIL,"Limestone"}<={m["name"] for m in doc["materials"]}
    buildings = [b for n in doc["nodes"] for b in n["extras"]["buildings"]]
    ids = {key:record for record in buildings for key in record["osmIds"]}
    for row in osm["buildings"]:
        if row["zone"]==1 and min(x for x,z in row["footprintXZ"])>=170:
            record = ids[row["osmId"]]
            assert sorted(record["footprintXZ"])==sorted(row["footprintXZ"])
            assert record["groundY"]==row["groundY"]
    print(f"{len(ids)} OSM ways, {len(buildings)-len(ARMIDA)} distinct footprints, "
          f"{len(ARMIDA)} estimated residential towers, 1 park pavilion",flush=True)
    print(f"glTF 2 / {OUT.stat().st_size:,} bytes, {len(prims)} Draco primitives, "
          f"{sum(r[4] for r in stats):,} triangles, {len(BLOCKS)} district / {len(masks)} total masks",flush=True)



DRACO = "KHR_draco_mesh_compression"


def export():
    # Let Blender's bundled glTF encoder compress the indexed surfaces directly.
    # Keeping UVs and normalized foliage colors in glTF space avoids a second
    # coordinate transform and material-node round trip through the Blender UI.
    doc = {"asset":{"version":"2.0","generator":"San Pedro city landmarks / Blender 5.2"},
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
    for key,label in sectors.items():
        prims = []
        for (cluster,m),s in parts.items():
            if key!=cluster:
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
                "gltf_draco_position_quantization":16,"gltf_draco_normal_quantization":11,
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
        doc["nodes"].append({"name":node.name,"mesh":i,"extras":{"buildings":catalog[node.name]}})
        doc["scenes"][0]["nodes"].append(i)
    doc["buffers"] = [{"byteLength":len(data)}]
    meta = json.dumps(doc,separators=(",",":")).encode()
    meta += b" "*(-len(meta)%4)
    glb = (struct.pack("<4sIII4s",b"glTF",2,28+len(meta)+len(data),len(meta),b"JSON")
           + meta + struct.pack("<I4s",len(data),b"BIN\0")+data)
    assert len(glb) <= 5_500_000, len(glb)
    OUT.write_bytes(glb)


def inspect(path):
    with path.open("rb") as f:
        magic,version,size,n,tag = struct.unpack("<4sIII4s",f.read(20))
        assert (magic,version,size,tag)==(b"glTF",2,path.stat().st_size,b"JSON")
        doc = json.loads(f.read(n))
    for mesh in doc["meshes"]:
        positions = [doc["accessors"][p["attributes"]["POSITION"]] for p in mesh["primitives"]]
        lo = np.min([a["min"] for a in positions],axis=0)
        hi = np.max([a["max"] for a in positions],axis=0)
        verts = sum(a["count"] for a in positions)
        tris = sum(doc["accessors"][p["indices"]]["count"] for p in mesh["primitives"])//3
        yield mesh["name"],lo,hi,verts,tris


def proof_stage(scene):
    """Architectural model base, only in the proof renders.

    Interpolate the same DEM and depress it with the exported boxes, as the
    viewer does for the Google vertices. No imagery, streets or staging foliage
    are copied to the GLB.
    """
    boxes = json.loads(MASKS.read_text())["masks"]
    def elevation(q):
        h = grade(q)
        x,z = q
        for m in boxes:
            if m["minX"]<x<m["maxX"] and m["minZ"]<z<m["maxZ"]:
                h = min(h,m["groundY"]-.35)
        return h

    def material(name,color):
        m = bpy.data.materials.new(name)
        if not m.node_tree:
            m.use_nodes = True
        bsdf = m.node_tree.nodes.get("Principled BSDF")
        bsdf.inputs["Base Color"].default_value = (*color,1)
        bsdf.inputs["Roughness"].default_value = .86
        return m

    def batch(label,vertices,faces,colors,materials,smooth=False):
        mesh = bpy.data.meshes.new(label)
        mesh.from_pydata(vertices,[],faces)
        scene.collection.objects.link(bpy.data.objects.new(label,mesh))
        for m in materials:
            mesh.materials.append(m)
        mesh.polygons.foreach_set("material_index",np.asarray(colors,dtype="i4"))
        if smooth:
            mesh.polygons.foreach_set("use_smooth",np.ones(len(faces),dtype=bool))

    # One light stone model base with darker contours for the arterial roads.
    def pt(q,h=0):
        return q[0],-q[1],elevation(q)+h
    nx,nz = 311,237
    verts = [pt((193+2*i,-172+2*j)) for j in range(nz) for i in range(nx)]
    tris = []
    for j in range(nz-1):
        for i in range(nx-1):
            a = j*nx+i
            tris.extend([(a,a+nx+1,a+1),(a,a+nx,a+nx+1)])
    ground = [material("Museum stone",(.462,.466,.423)),material("Park lawn",(.228,.315,.147))]
    colors = []
    for tri in tris:
        x,negz,_ = verts[tri[0]]
        lawn = 468<x<574 and -131<negz<-78 and inside((x+1,1-negz),TAMAYO)
        colors.append(int(lawn or length((x+1,1-negz),(421.9,39.39))<5.7))
    batch("Topography",verts,tris,colors,ground,True)
    # Keep road ribbons and foliage on the exact triangulation just generated.
    def project(q,h=0):
        x,z = q
        u,v = (x-193)/2,(z+172)/2
        i,j = int(u),int(v)
        a,b = u-i,v-j
        k = j*nx+i
        y = (verts[k][2]*(1-max(a,b))+verts[k+nx+1][2]*min(a,b)
             +verts[k+1][2]*max(a-b,0)+verts[k+nx][2]*max(b-a,0))
        return x,-z,y+h

    roads = []
    raw = HERE/"osm_san_pedro_roads_38.json"
    if raw.exists():
        elems = json.loads(raw.read_text())["elements"]
        xy = {e["id"]:((e["lon"]-dem["originLon"])*111412.84*cos(radians(dem["originLat"]))/5,
                       (dem["originLat"]-e["lat"])*111132.92/5)
              for e in elems if e["type"]=="node"}
        for e in elems:
            if e["type"]=="way" and "highway" in e.get("tags",{}):
                lanes = e["tags"].get("lanes","2")
                roads.append(([xy[n] for n in e["nodes"] if n in xy],int(lanes) if lanes.isdigit() else 2))
    # Local connections outside the 38-avenue subset. OSM 142214808,
    # 134426953, 122752749 and the park promenade (433556901).
    roads.extend([
        ([(427.7,40.4),(431.7,37),(436.6,34.7),(440.9,34),(445.2,34.4),(449.9,35.8)],2),
        ([(453.1,34),(447.2,31.9),(440.2,30.9),(434.7,31.2),(429.7,32.5),(424.6,34.1)],2),
        ([(420,33.7),(418.5,34.7),(417.4,35.8),(416.7,36.9),(416.1,38.8),(416,40.7),
          (416.7,42.3),(417.6,43.6),(418.9,44.6),(420.9,45.3),(422.2,45.3),(423.4,45.2),
          (425.4,44.3),(426.4,43.2),(427.1,42),(427.7,40.4),(427.7,38.8),(427.5,37.5),
          (427,36.4),(426.2,35.3),(424.6,34.1),(423.2,33.6),(422.4,33.4),(420,33.7)],3),
        ([(545.5,-5.7),(613.4,29.1),(623.4,34.69),(663.52,56.97),(712.12,83.63)],2),
        ([(580.2,26.1),(610.23,44.38),(622.09,50.76),(638.07,61.75),(657.87,75.65),
          (661.83,79.36),(664.7,85.9),(664.61,89.79),(663.08,94.29),(655.82,105.31)],3),
        ([(613.42,41.85),(595.25,65.83),(584.87,74.46),(540.55,129.91),(536.83,137.83)],3),
        ([(570.5,101.3),(581.9,108.1),(596.5,116.7),(599.7,117.8),(616.8,127.4),
          (623.5,131.3),(627.6,134.8),(632.9,130.8),(645.1,118.2),(649.2,117.2)],2),
        ([(622.3,192.8),(635.3,179.6),(642.2,172.4),(661,154),(677.6,137.8)],2),
        ([(562.8,146.4),(571.7,154.2),(578,156.5),(581.9,157),(587.3,156.7)],2),
        ([(511.88,118.23),(518.35,108.75),(520.4,105.52),(523.04,104.22),(531.76,97.57)],1)])
    r = Random(143)
    vertices,faces,colors = [],[],[]
    def polygon(points,index):
        count = len(vertices)
        faces.append(tuple(range(count,count+len(points))))
        colors.append(index)
        vertices.extend(points)

    def ribbon(a,b,n1,n2,l,r,h,m):
        count = int((r-l)/.29)+1
        for i in range(count):
            u,v = l+(r-l)*i/count,l+(r-l)*(i+1)/count
            polygon([project(add(p,mul(n,t)),h) for p,n,t in
                     ((a,n1,u),(b,n2,u),(b,n2,v),(a,n1,v))],m)

    def on_stage(q):
        return 209<q[0]<800 and -155<q[1]<284
    trees = []
    for rank,(path,lanes) in enumerate(roads):
        # Join ribbons at a common miter. Tiny vertical separation across
        # independent ways prevents coplanar overlaps at junctions.
        path = [q for i,q in enumerate(path) if i==0 or q!=path[i-1]]
        if len(path)<2:
            continue
        h = (rank%31)*.00047
        normals = [right(a,b) for a,b in zip(path,path[1:])]
        closed = path[0]==path[-1]
        joins = []
        for i in range(len(path)):
            before = normals[i-1] if i or closed else normals[0]
            after = normals[i%len(normals)] if closed or i<len(normals) else normals[-1]
            dot = before[0]*after[0]+before[1]*after[1]
            joins.append(mul(add(before,after),1/max(.64,1+dot)))
        dist = 0
        for idx,(a,b) in enumerate(zip(path,path[1:])):
            if not on_stage(a) and not on_stage(b) or length(a,b)<.03:
                continue
            span = length(a,b)
            count = int(span/.51)+1
            n,w = right(a,b),.324*lanes+.072
            for j in range(count):
                c,d = mix(a,b,j/count),mix(a,b,(j+1)/count)
                if not on_stage(c):
                    continue
                n1,n2 = [mix(joins[idx],joins[idx+1],t/count) for t in (j,j+1)]
                ribbon(c,d,n1,n2,-w-.32,w+.32,.042+h,0)
                ribbon(c,d,n1,n2,-w,w,.069+h,1)
                if int(dist*1.32)%2==0:
                    for k in range(1,lanes):
                        t = -w+2*w*k/lanes
                        ribbon(c,d,n1,n2,t-.026,t+.026,.09+h,2)
                if int(dist/3.31)!=int((dist+span/count)/3.31) and r.random()<.74:
                    q = add(c,mul(n,w+.81))
                    trees.append((q,r.uniform(1.28,2.13)))
                dist += span/count
    road_mats = [material("Curb",(.338,.337,.296)),material("Avenues",(.192,.206,.207)),
                 material("Lane dividers",(.64,.62,.555))]
    batch("Street context",vertices,faces,colors,road_mats)

    for _ in range(420):
        q = (r.uniform(472,569),r.uniform(81,128))
        if inside(q,TAMAYO) and length(q,(506.66,102.14))>8:
            trees.append((q,r.uniform(1.42,3.38)))
    # Miniature-scale plantings, following the long walls and driveways.
    for p in footprints:
        for a,b in edges(p):
            if length(a,b)<6.5 or r.random()<.33:
                continue
            for j in range(round(length(a,b)/2.3)):
                q = add(mix(a,b,(j+.5)/round(length(a,b)/2.3)),mul(right(a,b),1.56))
                trees.append((q,r.uniform(1.17,1.87)))
    vertices,faces,colors = [],[],[]
    plots = [(bounds(p),p) for p in footprints]
    for q,h in trees:
        x,z = q
        if any(l-.7<x<u+.7 and t-.7<z<b+.7 and inside(q,p) for (l,u,t,b),p in plots):
            continue
        x,y,bottom = project(q)
        for j in range(3):
            angle = 2.094*j+h
            cx,cy = x+.217*h*cos(angle),y+.217*h*sin(angle)
            level = bottom+h*(.67+.081*j)
            col = r.randrange(4)
            rings = []
            for i,(dz,radius) in enumerate([(-.37,.068),(-.19,.302),(.082,.331),(.31,.171),(.343,.025)]):
                points = []
                for k in range(6):
                    a = tau*k/6+.45*(i%2)
                    w = h*radius*r.uniform(.78,1.19)
                    points.append((cx+w*cos(a),cy+w*sin(a),level+h*dz))
                rings.append(points)
            for low,high in zip(rings,rings[1:]):
                for (a,b),(c,d) in zip(edges(low),edges(high)):
                    polygon([a,b,d,c],col)
            polygon(rings[-1],col)
        for k in range(4):
            a,b = [polar((x,y),h*.037,j*pi/2) for j in (k,k+1)]
            polygon([(*a,bottom-.14),(*b,bottom-.14),(*b,bottom+.64*h),(*a,bottom+.64*h)],4)
    foliage = [(.083,.145,.056),(.143,.204,.093),(.147,.227,.086),(.184,.256,.083),(.093,.06,.031)]
    batch("Street planting",vertices,faces,colors,[material(f"Tree {i}",c) for i,c in enumerate(foliage)],True)


def previews():
    # Render the serialized asset, not the source mesh. Stage and lighting
    # never enter the export. Blender's city probe supplies window reflections.
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    bpy.ops.import_scene.gltf(filepath=str(OUT))
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 9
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
    sun.rotation_euler = Vector((.69,.51,-.94)).to_track_quat("-Z","Y").to_euler()
    sun.data.energy = 4.25
    sun.data.color = (1,.882,.718)
    sun.data.angle = .074
    proof_stage(scene)
    bpy.ops.object.camera_add()
    camera = bpy.context.object
    scene.camera = camera
    camera.data.type = "ORTHO"
    camera.data.clip_end = 1600

    for mode,target,direction,width in [
            ("day",(388,12,9),(-1,.22,.508),177),
            ("detail",(615,-93,8),(-1,-.164,.586),207),
            ("metropolitan",(416,21,18.55),(-1,.344,.39),72),
            ("zambrano",(404.6,-46,3.6),(.115,1,.46),48.5)]:
        # The north hospital elevation is viewed from the roundabout, beyond
        # the foreground towers. The two district sheets show the entire site.
        camera.data.clip_start = 384.54 if mode=="zambrano" else .1
        camera.data.ortho_scale = width
        camera.location = Vector(target)+Vector(direction).normalized()*405
        camera.rotation_euler = (-Vector(direction)).to_track_quat("-Z","Y").to_euler()
        scene.render.resolution_x = 2304
        scene.render.resolution_y = {"metropolitan":1856,"zambrano":1156}.get(mode,1440)
        scene.render.filepath = str(HERE/f"preview_city_landmarks_{mode}.png")
        bpy.ops.render.render(write_still=True)


if __name__=="__main__":
    manifest = assemble()
    export()
    MASKS.write_text(json.dumps(manifest,ensure_ascii=False,indent=2,allow_nan=False)+"\n")
    verify()
    if "--no-previews" not in sys.argv:
        previews()
