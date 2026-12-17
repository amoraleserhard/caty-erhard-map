"""Central and western San Pedro. Blender 5.2, east/up/south in 5 m units.

Run blender --background --python scripts/build_san_pedro_west_2026.py
Append -- --no-previews to rebuild only the GLB and flattening bounds.
All geographic inputs are local. Footprints © OpenStreetMap contributors, ODbL.
The surface, glazing, foliage and direct Draco routines are adapted from
build_perimeter_2026 and build_city_landmarks_2026. Both export on import,
so this file keeps their compatible primitives without running either build.
"""
import logging
from collections import defaultdict
from math import cos, sin, pi, hypot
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


OUT = HERE.parent / "public/models/san-pedro-west-2026.glb"
MASKS = OUT.with_name("san-pedro-west-masks.json")
survey = json.loads((HERE / "san_pedro_2026_inside_sp.json").read_text())
dem = json.loads((HERE / "sierra_dem_grid.json").read_text())
assert survey["scaleMetersPerUnit"] == dem["metersPerUnit"] == 5
assert survey["origin"] == [dem["originLat"], dem["originLon"]]
buildings = {r["osmId"]: r for r in survey["buildings"] if r["zone"] != 1}


def grade(p):
    # Match the survey's bilinear interpolation, including its western limit.
    u, v = (max(0., min(dem["n"+a] - 1.001, (x-dem[a+"MinUnits"]) *
                         (dem["n"+a]-1)/(dem[a+"MaxUnits"]-dem[a+"MinUnits"])))
            for a,x in zip("xz",p))
    i,j = int(u),int(v)
    h = dem["heightsUnits"]
    return ((h[j][i]*(1-u+i)+h[j][i+1]*(u-i))*(1-v+j)
            + (h[j+1][i]*(1-u+i)+h[j+1][i+1]*(u-i))*(v-j))


rng = Random(20261216)
tau = 2*pi
GLOW = "ContextWindowGlow"
DARK, TEAL, SILVER = ("FacadeGlass_" + n for n in ("Dark", "Teal", "Silver"))
WATER = "Water_Pool_Park"
SOFT, PENT = "WindowGlow_Soft", "WindowGlow_Penthouse"
BRONZE, STONE, RAIL = "Facade_Bronze", "Facade_Travertine", "Railing_Glass"
WARM = "WindowGlow_Warm"
# Base colors in sRGB. Reflection, texture and opacity are encoded in the GLB
# so untreated glTF viewers have the same finishes as the scene.
palette = {
    SOFT: ("b7b6a4",.26,.16,"lit"), PENT: ("f2d8a5",.28,.17,"lit"), WARM: ("b29b77",.23,.21,"lit"),
    "Concrete": ("c5c3c1",.04,.7,"cast"), "Soffit": ("b3afaa",.03,.72,"cast"),
    "Brick": ("a15e49",.015,.77,"tile"), "Iron": ("3b3b3e",.19,.52),
    "PoolBlue": ("228fc8",.19,.16), "Court": ("3462a3",.0,.86),
    "CourtGreen": ("468763",.0,.88), "Rubble": ("936e52",.02,.89,"tile"),
    "Opal": ("a4cdcd",.34,.21), "Board": ("a5a39f",.04,.75,"cast"),
    "Road": ("414750",.01,.87), "Stay": ("e3e9ee",.44,.31),
    "ClayTile": ("b57253",.05,.65,"wood"), "PromenadeLight": ("fff5dc",.2,.26),
    "Granite": ("766e66",.08,.61,"tile"), "FritGlass": ("aad4dc",.47,.13,"wall"),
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
    "Graphite": ("35414b", .55, .3), "Facade_Bronze": ("967255", .52, .33),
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
    # Cast-in-place panels, formwork seams and six cone recesses per module.
    j,i = np.mgrid[:256,:256]
    cast = noise.normal(227,3,(256,256)) + noise.normal(0,3,(1,256))
    cast += noise.normal(0,4,(8,4)).repeat(32,0).repeat(64,1)
    cast[::32] = cast[:,::64] = 158
    cast[((i%32-16)**2+(j%16-8)**2)<2] = 133
    sample = (np.arange(1024)*.75).astype(int)
    return {name:png(image) for name,image in {
        "cast":rgb(cast), "wall":wall[sample][:,sample], "vent":vent, "wood":wood, "tile":tile,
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
        size = 1.44 if mat in ("Concrete","Soffit") else 2.16 if palette[mat][3]=="tile" else 1.25
        uv = [((x+y*.32)/size,(z+y*.79)/size) for x,y,z in v]
    surface = parts[group,mat]
    ids = []
    for i,pt in enumerate(v):
        key = tuple(pt)+normals[i]
        if uv is not None:
            key += tuple(uv[i])
        if colors is not None:
            key += tuple(colors[i])
        ids.append(surface.vertex(key))
    for i in range(2,len(v)):
        surface.indices.extend((ids[0],ids[i-1],ids[i]))


def wall(a,b,y,h,m,uv=None):
    if h < 1e-5 or length(a,b)<1e-5:
        return
    if m in (GLOW,WARM):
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
    out = mul(right(a,b),.012)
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
        face("Fan",[xyz(q,y+.038) for q in [p,b,a]],uv)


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



# Stable way IDs, independent of the importer's importance ranking. No site in
# Arboleda is rebuilt. In particular, the Marriott is in city-landmarks-2026.
BRIDGE = "Puente de la Unidad · Atirantado"
CAMP = "Club Campestre de Monterrey"
ALPINE = "Club Alpino Chipinque"
PUNTO = "Punto Valle Town Center"
HIERRO = "El Palacio de Hierro · Paseo San Pedro"
ANDO = "Centro Roberto Garza Sada · UDEM"
VIA = "Vía Cordillera"
NORTH = "Vía Cordillera · Kerenda y Torre Agatta"
SOUTH = "Vía Cordillera · Poniente"
REINA = "Parroquia de Nuestra Señora Reina de los Ángeles"
PLANET = "Torre Planetario"
AVANTA = "Oficinas Avanta Gardens"
TRIBECA = "Plaza Tribeca"
FATIMA = "Centro Cultural Plaza Fátima"
ALFA = "Alfa"
CAMPUS = "Prepa UDEM y Centro de la Comunidad Universitaria"

districts = {
    CAMP: [434056294], ALPINE: [633117302], PUNTO: [682039731,682039732],
    HIERRO: [138459469], ANDO: [359672427],
    VIA: [1461344824,1461344823],
    NORTH: [641390262,1467680333,1462416779,1462416782,641669300,1462416781,1462416783],
    SOUTH: [641653310,641653311,641653312,728914908,1462416784],
    CAMPUS: [156013393,156013348],
    AVANTA: [503290876,537500628], ALFA: [155926857,155926854],
    REINA: [633117260], PLANET: [412789700], TRIBECA: [1382479157], FATIMA: [682800369],
    "Campestre · Vasconcelos": [633117350,633117346,434100138,433396624,434100091],
    "Chipinque": [633117251,633117285,633117253,633117284,633117255,633117256,
                  633117291,633117292,412800694],
    "Gómez Morín": [412823823,412823824,412823791,412823846,412823836,412800725],
    "Los Olivos": [682800364,617510765,633117268,633117266,633117267],
    "Centrito Valle": [635763039,579719189,635763030,682532246,579719186,635763032,
                       579719184,635763034,635763031,635763033,582053420,635763036],
    "Calzada del Valle": [537500553,537500554,537500572,682532205,537500568,1377155622,
                          1563890565,682800356,682532216,1377155619],
    "Del Valle": [633117272,633117273,633117274],
    "Casco Urbano": [208856258,552633591,905065022,1553933603],
    "Valle Poniente": [1486785820,683584942],
}

# Supplemental unnamed building=yes polygons excluded by the named/height
# filter. OSM ways 434056294 and 633117302 within golf course 174435241 and
# sports centre 346304090 respectively, projected with the survey's ENU scale.
def supplemental(key,label,zone,outline):
    c = [round(sum(axis)/len(axis),2) for axis in zip(*outline)]
    buildings[key] = dict(osmId=key,name=label,zone=zone,footprintXZ=outline,
                          centerXZ=c,groundY=round(grade(c),2),heightM=12,levels=2,type="club")


supplemental(434056294,CAMP,2,[
    (140.06,90.95),(136.29,104.21),(140.77,104.49),(141.27,101.73),(142.62,101.94),
    (141.98,106.76),(148.73,107.61),(149.8,98.61),(153.77,98.76),(155.4,89.68),
    (153.28,89.54),(153.17,90.82),(142.83,89.95),(142.77,91.26)])
supplemental(633117302,ALPINE,4,[
    (-180.27,446.72),(-180.52,454.13),(-178.85,454.25),(-178.91,457.96),(-183.86,460.06),
    (-197.6,468.64),(-194.63,473.33),(-193.55,472.77),(-192.34,473.13),(-189.82,471.67),
    (-189.46,472.31),(-186.83,470.71),(-187.43,469.72),(-180.36,465.61),(-181.32,464.12),
    (-179.83,463.27),(-180.18,462.49),(-177.09,461.07),(-170.8,461.17),(-170.8,462.13),
    (-167.42,462.13),(-167.46,459.97),(-170.09,459.93),(-170.12,457.88),(-177.16,457.52),
    (-177.13,454.3),(-174.14,454.4),(-173.82,446.92)])

# References identify appearances, not surveyed dimensions. No tower name
# is assigned to an anonymous footprint. Estimates are separate from map IDs.
AGATTA, KERENDA = 1467680333, 641390262
tower_estimates = {AGATTA:(36,11), KERENDA:(40,12)}
photo_refs = {
    HIERRO:"https://www.plantica.mx/paseo-san-pedro-mv",
    CAMP:"https://www.archilovers.com/projects/130288/casa-club-campestre-monterrey.html",
    PUNTO:"https://www.ipproyectos.com/proy_pa/puntovalle.html",
    ALPINE:"https://playtomic.com/clubs/deportivo-alpino-chipinque",
    ANDO:"https://crgs.udem.edu.mx/arte-arquitectura-y-diseno/quienes-somos/instalaciones",
    REINA:"https://dondehaymisa.com/parroquia/83",
    BRIDGE:"https://www.systra.com/ibt/project/puente-de-la-unidad-monterrey-mexico/",
    AGATTA:"https://viacordillera.com/residencial/",
    KERENDA:"https://newhomepoint.com/departamento-renta-valle-poniente-santa-catarina/4167249",
}
sources = defaultdict(list)
grounds = {}
outlines = {k:ccw([tuple(q) for q in r["footprintXZ"]]) for k,r in buildings.items()}
party = defaultdict(int)
for ids in districts.values():
    for key in ids:
        for a,b in edges(outlines[key]):
            party[tuple(sorted((a,b)))] += 1


def inside(o,p):
    x,z = o
    return sum((a[1]>z)!=(b[1]>z) and
               a[0]+(z-a[1])*(b[0]-a[0])/(b[1]-a[1])>x for a,b in edges(p))%2


def clearance(o,p):
    def distance(a,b):
        x,z = sub(b,a)
        t = ((o[0]-a[0])*x+(o[1]-a[1])*z)/(x*x+z*z)
        return length(o,mix(a,b,max(0,min(t,1))))
    return min(distance(a,b) for a,b in edges(p))


def roof_center(p):
    # OSM vertex means often fall in U-shaped courtyards. Choose an interior
    # point with sufficient inradius for the entire mechanical penthouse.
    pts = [Vector(q) for q in p]
    choices = []
    for tri in geometry.tessellate_polygon([pts]):
        a,b,c = [p[i] for i in tri]
        d,e,f = length(b,c),length(a,c),length(a,b)
        q = mul(add(add(mul(a,d),mul(b,e)),mul(c,f)),1/(d+e+f))
        if inside(q,p):
            choices.append((clearance(q,p),q))
    return max(choices)


def foundation(p,y,height=.17,pave="Walk"):
    solid(p,y-3,3+height,STONE,pave,True)
    return y+height


def flat_roof(p,y,service=True):
    cap(p,y,"Gravel")
    rim(p,y,.155,.068,"Putty")
    if service:
        r,c = roof_center(p)
        k = min(1.16,r*.69)
        plant_room(c,1.62*k,1.16*k,y+.005)
        if r>2.1:
            for s in (-1,1):
                bar(add(c,(-1.24,s)),add(c,(1.24,s)),y,.74,.085,"Louvers")
            for dx in (-.85,0,.85):
                condenser(add(c,(dx,1.47)),.266,y+.005)


def bay(a,b,y,h,m,rows=1,pitch=1.35,fins="Limestone",lights=.14):
    pane(a,b,y,h,m,rows=rows,lights=lights)
    if length(a,b)<.7:
        return
    n = max(1,round(length(a,b)/pitch))
    for j in range(n):
        c = mix(a,b,(j+.5)/n)
        bar(c,add(c,mul(right(a,b),.145)),y,h,.073,fins)


def balcony(a,b,y,depth,finish,garden=False):
    # A projected soffit, recessed glass balustrade and continuous coping.
    n = right(a,b)
    c,d = add(a,mul(n,depth)),add(b,mul(n,depth))
    solid([a,c,d,b],y-.072,.072,finish,"Walk",True)
    bar(c,d,y,.204,.026,RAIL)
    bar(c,d,y+.204,.021,.034,"Silver")
    for u,v in ((a,c),(d,b)):
        wall(u,v,y,.204,RAIL)
    if garden:
        u,v = mix(c,a,.4),mix(d,b,.4)
        planter(mix(u,v,.05),mix(u,v,.34),y,.17)
        crown(mix(u,v,.17),y+.28,.264,.153)


def residences(b,p,y):
    # Agatta: brick fins, graphite bays and punched white walls above parking.
    # Kerenda: only the slatted core, pool elevation and open base are visible
    # in the listing. The other elevations and both heights are approximations.
    key = b["osmId"]
    agatta = key==AGATTA
    hm,n = tower_estimates[key]
    top = y+hm/5
    pl = foundation(p,y)
    start = pl+1.23 if agatta else pl+.86
    pitch = (top-start)/(n-2 if agatta else n-1)
    for a,d in edges(p):
        w = length(a,d)
        normal = right(a,d)
        if agatta:
            wall(a,d,pl,start-pl,"Brick")
            strip(a,d,.008,.035,pl+.39,.41,"Louvers")
            strip(a,d,.02,.086,pl+.81,start-pl-.81,"Iron")
        else:
            bay(a,d,pl,start-pl,DARK,pitch=.84,fins="Basalt")
        if w<1.55:
            wall(a,d,start,top-start+.18,"Brick" if agatta else "Basalt")
            continue
        count = max(1,round(w/1.05))
        for i in range(count):
            u,v = mix(a,d,i/count),mix(a,d,(i+1)/count)
            recess = i%4==1 and w>2.1
            finish = ("Iron","Shadow","Porcelain","Brick")[i%4] if agatta else "Porcelain"
            wall(u,v,start,top-start+.12,finish)
            if not agatta and w>3 and i==count//2:
                strip(u,v,.17,.38,pl,top-pl+.34,"Louvers")
                continue
            if i%4==3 and agatta:
                strip(u,v,.055,.13,start,top-start+.22,finish)
            for j in range(n-2 if agatta else n-1):
                h = start+j*pitch
                inset = .065 if recess or not agatta else .24
                shift = mul(normal,.13 if agatta and i%4==3 else .021)
                l,r = (add(mix(u,v,t),shift) for t in (inset,1-inset))
                pane(l,r,h+pitch*(.03 if recess else .31),pitch*(.88 if recess else .49),
                     DARK,lights=.076,count=3)
                if recess:
                    balcony(u,v,h,.32,"Iron" if agatta else "Concrete")
                    for q in (u,v):
                        bar(q,add(q,mul(normal,.32)),h,pitch,.049,finish)
        strip(a,d,.025,.121,top+.12,.056,"Iron")
    flat_roof(p,top)
    if agatta:
        # Open rectangular lintel above the roof.
        a,d = max(edges(p),key=lambda e:length(*e))
        q = [add(mix(a,d,t),mul(right(a,d),s)) for t,s in
             ((.25,-.35),(.61,-.35),(.61,-2.29),(.25,-2.29))]
        rim(q,top+.48,.11,.13,"Iron")
        for c in q:
            block(c,.11,.11,top,.48,"Iron")
    else:
        deck = rect(-1725.55,-220.24,9.4,3.24)
        foundation(deck,y,.18)
        mirror(rect(-1725.46,-220.3,6.82,1.83),y+.18)


def urban(b,p,y):
    key = b["osmId"]
    hm,levels = b["heightM"],b["levels"]
    n = int(levels or max(2,round(hm/4.4)))
    high = n>=5 or b["type"] in ("residential","apartments")
    design = key%5
    stone = ["Limestone","Putty","Porcelain",STONE,"Concrete"][design]
    glass = [DARK,TEAL,SILVER,DARK,"FritGlass"][design]
    metal = [BRONZE,"Graphite","Silver","Copper","Pewter"][design]
    if group==ALFA:
        stone,glass,metal = "Concrete","TerraceGlass","Copper"
    elif group==CAMPUS:
        stone,glass,metal = "Limestone",TEAL,"Cedar"
    elif group==AVANTA:
        stone,glass,metal = "Porcelain",DARK,"Graphite"
    elif group in (NORTH,SOUTH,VIA):
        # District palette only. The developer's photographs of Äna and
        # Ëma cannot establish either building's exact cadastral identity.
        stone,glass,metal = ("Porcelain" if key%2 else "Putty"),DARK,"Cedar"
    top = y+hm/5
    plinth = foundation(p,y)
    start = plinth+min(1.02,(top-plinth)*1.19/n)
    pitch = (top-start)/(n-1)
    for j,(a,d) in enumerate(edges(p)):
        w = length(a,d)
        shared = party[tuple(sorted((a,d)))]>1
        if group in (VIA,NORTH,SOUTH) and high and w>1.5:
            # Context only. Keep the anonymous buildings anonymous, using
            # repeated masonry bays, brick bases and recessed loggias seen
            # in the district. No parcel is labelled Äna, Ëma or Poniente.
            if shared and group!=VIA:
                wall(a,d,plinth,top-plinth,stone)
                continue
            floor = start
            if shared:
                floor = buildings[1461344824]["groundY"]+1.847
            wall(a,d,plinth,floor-plinth,"Brick")
            if not shared:
                nudge = mul(right(a,d),.022)
                bay(add(a,nudge),add(d,nudge),plinth+.145,floor-plinth-.245,
                    "ShopGlass",pitch=.93,fins="Brick")
            normal = right(a,d)
            count = round(w/1.19)
            pitch_v = (top-floor)/(n-1)
            for i in range(count):
                u,v = mix(a,d,i/count),mix(a,d,(i+1)/count)
                if group==VIA or (i+j)%4==0:
                    # Restrained warm stone with staggered punched windows.
                    wall(u,v,floor,top-floor,STONE if group==VIA else stone)
                    for level in range(n-1):
                        h = floor+pitch_v*level
                        f = .34 if (level+i)%3 else .64
                        l,r = (add(mix(u,v,f+k),mul(normal,.022)) for k in (-.139,.139))
                        pane(l,r,h+.17*pitch_v,pitch_v*.66,DARK,count=1,lights=.13)
                else:
                    pane(u,v,floor,top-floor,DARK,rows=n-1,lights=.078)
                    for level in range(n-1):
                        balcony(u,v,floor+level*pitch_v,.352,stone)
                    for o in (u,v):
                        bar(o,add(o,mul(normal,.38)),floor,top-floor,.081,
                            "Brick" if i%3==1 else stone)
                    if (i+j)%3==0:
                        for k in range(4):
                            l = mix(u,v,.116+.079*k)
                            bar(l,add(l,mul(normal,.388)),floor,top-floor,.041,"Cedar")
            bar(a,d,top-.063,.084,.49,stone,True)
            continue
        if shared or w<.48:
            wall(a,d,plinth,top-plinth,stone)
            continue
        normal = right(a,d)
        bay(a,d,plinth,start-plinth,"ShopGlass",pitch=1.72,fins=stone,lights=.24)
        bar(a,d,start-.075,.084,.31,metal,True)
        if w<1.02 or (not high and w<2.49 and (j+design)%3==1):
            wall(a,d,start,top-start,stone)
            continue
        cols = max(1,round(w/(1.02 if high else 1.61)))
        bay(a,d,start,top-start,glass,n-1,w/cols,metal,.108)
        if w>=2:
            for f in (.06,.94):
                c = mix(a,d,f)
                bar(c,add(c,mul(normal,.217)),start,top-start,.188,stone)
        residential = high and key!=503290876 and (design!=3 or group in (NORTH,VIA,SOUTH,PLANET))
        for k in range(1,n):
            t = start+(k-1)*pitch
            if residential and w>1.84:
                shift = .18 if (k//3+j)%2 and design in (1,2) else .0
                balcony(mix(a,d,.07+shift),mix(a,d,.93),t,.39 if w>3 else .285,
                        stone,(k+j)%5==0 and w>3)
            elif k%2==1 or not high or group==AVANTA:
                bar(a,d,t,.077,.26 if high else .32,stone,True)
        if not high and w>4.45:
            c,e = mix(a,d,.2),mix(a,d,.52)
            bar(add(c,mul(normal,.3)),add(e,mul(normal,.3)),start-.14,.092,.65,stone,True)
            for f in (.04,.96):
                o = add(mix(c,e,f),mul(normal,.53))
                block(o,.093,.093,plinth,start-plinth-.14,metal)
        if w>1.4 and high:
            bar(a,d,top-.14,.142,.36,stone,True)
            if n>=10:
                wall(add(mix(a,d,.12),mul(normal,.017)),add(mix(a,d,.89),mul(normal,.017)),
                     top-.27,.088,PENT)
    flat_roof(p,top)
    if group in (PLANET,AVANTA,ALFA,CAMPUS):
        # Screen the services behind a ventilated sunshade on the roof.
        r,c = roof_center(p)
        r = min(1.7,r*.76)
        for i in range(8):
            u = r*(i/3.5-1)
            bar(add(c,(u,-.63*r)),add(c,(u,.63*r)),top+.83,.057,.069,metal,True)
        for e in (-1,1):
            for f in (-1,1):
                block(add(c,(e*r,f*r*.56)),.061,.061,top,.83,metal)
    if group==VIA:
        for a,d in edges(p):
            strip(a,d,.063,.132,top+.171,.493,"Louvers")
            strip(a,d,.143,.283,top+.665,.088,"Porcelain")
            strip(a,d,.065,.138,top+.57,.07,PENT)


def strip(a,b,d,w,y,h,material,roof=None):
    v = mul(right(a,b),d)
    bar(add(a,v),add(b,v),y,h,w,material,True,roof)


def clerestory(c,w,d,y,angle,n):
    # Narrow pitched glazing, complete with standing seams and end gables.
    def pos(x,z,h):
        return xyz(add(c,(x*cos(angle)-z*sin(angle),x*sin(angle)+z*cos(angle))),y+h)
    for side in (-1,1):
        a,b = -side*w/2,side*w/2
        for i in range(n):
            s,t = a+(b-a)*i/n,a+(b-a)*(i+1)/n
            v = [pos(s,0,.44),pos(s,side*d/2,.09),pos(t,side*d/2,.09),pos(t,0,.44)]
            face("FritGlass",v,[(0,0),(.09,0),(.09,.125),(0,.125)])
            beam(v[0],v[1],.026,"Silver")
            beam(v[1],v[2],.036,"Graphite")
        face("Pewter",[pos(b,-side*d/2,.09),pos(b,0,.44),pos(b,side*d/2,.09)])
    beam(pos(-w/2,0,.44),pos(w/2,0,.44),.044,"Silver")


def gallery(p,y,h,stone,glass="ShopGlass",columns=1.68):
    for a,b in edges(p):
        if length(a,b)<.35 or party[tuple(sorted((a,b)))]>1:
            wall(a,b,y,h,stone)
            continue
        bay(a,b,y,h,glass,pitch=columns,fins=stone,lights=.3)
        strip(a,b,.073,.16,y+h*.78,.047,BRONZE)
        if length(a,b)>2:
            strip(a,b,.204,.45,y+h-.069,.071,stone)
    cap(p,y+h,"Walk")


def pavilion(p,y,h,stone,glass=TEAL):
    gallery(p,y,h-.136,stone,glass)
    solid(offset(p,.13),y+h-.136,.136,stone,"Gravel",True)
    rim(p,y+h,.114,.079,stone)


def punto(b,p,y):
    # Two OSM retail footprints straddle the landscaped high street of way
    # 682039730. Four stepped upper volumes leave a slot of sky over the paseo.
    pl = foundation(p,y)
    gallery(p,pl,1.04,"Graphite","ShopGlass")
    gallery(p,pl+1.04,.915,"Iron",DARK)
    t = pl+1.955
    rim(p,t,.194,.071,"Graphite")
    if b["osmId"]==682039731:
        massing = [
            ([(-35.3,-236.3),(-12.3,-228.9),(-13.2,-222.8),(-19.1,-224.3),
              (-31.2,-231.3),(-35.9,-233.25)],1.57,"Porcelain"),
            ([(-11.6,-228.65),(12.6,-220.9),(12.4,-218.8),(23.92,-214.8),
              (23.78,-211.9),(5.95,-216.64),(-.2,-220.3),(-11.9,-221.75)],.96,"Iron")]
        # The paving is confined to the slot between the two surveyed wings.
        sq = [(-36.56,-230.59),(-30.8,-228.81),(-15.18,-218.88),(22.44,-208.32),
              (24.81,-210.9),*p[5:]]
        foundation(ccw(sq),y,.129)
        a,d = (-14.6,-220.23),(-2.,-218.57)
        mirror(prism(mix(a,d,.5),10.18,1.3,.29,.131),y+.13)
        for j in range(6):
            o = mix(a,d,(j+1)/7)
            solid(circle(o,.072,8),y+.26,.198,"Porcelain")
        for a,d,n in [((-35.4,-230.55),(-28.7,-228.36),4),
                      ((1.3,-215.48),(20.9,-210.23),8),
                      ((5.4,-214.71),(20.9,-209.35),7),
                      ((-15.5,-219.6),(-1.3,-217.4),6)]:
            allee(a,d,n,y+.13,1.33)
        for x,z in [(-27.,-227.4),(-21.,-223.6),(-18.3,-222.5),(-.55,-216.7)]:
            solid(circle((x,z),.51,12),y+.13,.091,"Putty","Hedge")
            oak((x,z),y+.22,1.84)
        for x,z,angle in [(-26,-226.5,.57),(-8,-219.1,.14),(10,-214,.31)]:
            a,d = polar((x,z),2.99,angle+pi/2),polar((x,z),2.99,angle-pi/2)
            bar(a,d,pl+.93,.11,.72,"Graphite",True,"Walk")
            for side in (-1,1):
                strip(a,d,side*.33,.038,pl+1.04,.225,RAIL)
                strip(a,d,side*.33,.044,pl+1.265,.025,"Graphite")
        # Twin grated glass sunshades preserve the longitudinal sky slot.
        for a,d in [((-35.4,-231.54),(-29.5,-229.7)),((-29.5,-229.7),(-17.2,-222.52)),
                    ((-13.1,-221.11),(-.35,-219.7)),((5.71,-215.95),(24.42,-211.02)),
                    ((-30.8,-228.81),(-36.56,-230.59)),((-15.18,-218.88),(-30.8,-228.81)),
                    ((21.84,-208.48),(-15.18,-218.88))]:
            normal = mul(right(a,d),-1.06)
            c,e = add(a,normal),add(d,normal)
            bar(c,e,t+.16,.074,.085,"Iron")
            bar(a,d,t+.16,.074,.085,"Iron")
            bar(mix(a,c,.5),mix(d,e,.5),t+.19,.018,1.055,"FritGlass",True)
            count = round(length(a,d)/.55)
            for j in range(count+1):
                o = mix(a,d,j/count)
                bar(o,add(o,normal),t+.18,.065,.046,"Graphite")
                if j%4==0:
                    bar(o,add(o,normal),t+.246,.052,.059,"Iron")
        # Planting strips and steel-framed shade over the upper concourse.
        for a,d in [((-11.18,-221.53),(-.26,-220.09)),((6.4,-216.32),(22.71,-211.96))]:
            planter(a,d,t,.32)
            for i in range(8):
                crown(mix(a,d,(i+.5)/8),t+.38,.368,.279)
        # Cinépolis is a nearly blank, pale box opposite the hotel.
        cinema,h,mat = massing.pop(0)
        solid(cinema,t,h,mat,"Gravel")
        rim(cinema,t+h,.094,.084,mat)
        for a,d in edges(cinema):
            strip(a,d,.035,.08,t+.08,.11,"Graphite")
    else:
        # Westin: a transparent podium, six dark punched storeys receding
        # toward the west and an inclined end wall. See puntovalle.com and
        # https://www.reit.com/news/articles/mexicos-fibra-inn-broadens-hotel-strategy-to-include-luxury-leisure-market
        def hotel(i):
            return [(-35.68,-228.35),(-19.13-i*.89,-219.96-i*.45),
                    (-20.41-i*.89,-215.81-i*.31),(-37.36,-221.49)]
        gallery(hotel(0),t,.98,"Graphite",TEAL,.85)
        for i in range(6):
            q = hotel(i)
            h = t+.98+.69*i
            solid(q,h,.69,"Basalt","Iron")
            rim(q,h,.077,.28,"Pewter")
            for k,(a,d) in enumerate(edges(q)):
                if k==1:
                    continue
                count = round(length(a,d)/1.23)
                for j in range(count):
                    l,r = (add(mix(a,d,(j+f)/count),mul(right(a,d),.024)) for f in (.21,.66))
                    pane(l,r,h+.105,.504,DARK,lights=.37,count=2)
        for i in range(6):
            a,d = hotel(i)[1:3]
            c,e = hotel(i+1)[1:3]
            h = t+.98+.69*i
            face("Concrete",[xyz(a,h),xyz(c,h+.69),xyz(e,h+.69),xyz(d,h)])
            for j in range(3):
                u,v = (mix(a,d,(j+f)/3) for f in (.2,.71))
                strip(u,v,.048,.085,h+.09,.168,"Iron")
        top = t+5.12
        rim(hotel(6),top,.205,.049,RAIL)
        pavilion(prism((-31.16,-222.65),6.8,3.28,.12,.39),top,.61,"Iron")
        # The south office bar steps back above the shopfronts. Vitro's
        # installation photos show glass ribbons and continuous slab edges.
        for i in range(4):
            q = [(-15.25,-218.02),(21.14-i*.83,-207.86-i*.21),
                 (19.93-i*.83,-203.86-i*.26),(-15.78,-215.19)]
            h = t+i*.849
            gallery(q,h,.849,"Graphite","TerraceGlass",2.65)
            rim(q,h+.767,.091,.385,"Concrete")
        flat_roof(q,t+3.396)
        for a,d in [((-36.97,-221.36),(-21.16,-216.21)),((-14.47,-214.48),(18.6,-203.98))]:
            count = round(length(a,d)/2.46)
            for i in range(count):
                u,v = (mix(a,d,(i+f)/count) for f in (.06,.94))
                planter(u,v,t,.32)
                crown(mix(u,v,.5),t+.39,.477,.354)
        for j in range(2):
            a,d = (-18.65+j*.95,-219.91+j*.36),(-19.91+j*.95,-215.85+j*.36)
            for k in range(8):
                u = mix(a,d,k/7)
                block(u,.07,.07,t,.71,"Iron")
                bar(u,add(u,(1.,.36)),t+.71,.071,.083,"Cedar",True)
        massing = []
    for wing,h,mat in massing:
        wing = ccw(wing)
        pavilion(wing,t,h,mat)
        a,d = max(edges(wing),key=lambda e:length(*e))
        count = int(length(a,d)/.47)
        for j in range(count):
            m = mix(a,d,(j+.5)/count)
            bar(m,add(m,mul(right(a,d),.24)),t,h,.046,"Cedar")
        for edge,finish in edges(wing):
            w = length(edge,finish)
            if w<5:
                continue
            shift = mul(right(edge,finish),-.625)
            u,v = add(edge,shift),add(finish,shift)
            for i in range(int(w/3.6)):
                m = mix(u,v,(i+.5)/int(w/3.6))
                if inside(m,wing) and clearance(m,wing)>.46:
                    solid(circle(m,.39,10),t+h,.142,"Putty","Hedge")
                    crown(m,t+h+.338,.46,.262)
        for j in (.13,.84):
            c = sub(mix(a,d,j),mul(right(a,d),1.44))
            if inside(c,wing) and clearance(c,wing)>.99:
                plant_room(c,1.37,1.03,t+h+.004)


def department(b,p,y):
    # OSM shop 1797597877 lies within way 138459469. The re-entrant SE
    # corner clears the separately modeled 12-storey hotel (way 167272522).
    assert inside((-104.53,-57.59),p)
    pl = foundation(p,y)
    gallery(p,pl,.992,STONE)
    t = pl+.992
    for a,d in edges(p):
        w = length(a,d)
        # The daylight photographs show a pale glass screen separated at
        # the splayed corner, over a dark recess and green wall. The SoMa
        # replacement exterior was still pending at the November reopening.
        if w>18 and max(a[0],d[0])>-96:
            n = right(a,d)
            wall(a,d,t,3.99,"Shadow")
            strip(a,d,.08,.28,pl+4.958,.052,"Graphite")
            pane(a,d,pl,.991,DARK,lights=.026)
            def panel(u,v):
                return xyz(add(mix(a,d,u),mul(n,.168+.39*v)),pl+.134+4.86*v)
            count = round(w/.94)
            face("Opal",[panel(.014,0),panel(.014,1),panel(.986,1),panel(.986,0)])
            for i in range(count+1):
                u = .014+.972*i/count
                beam(panel(u,0),panel(u,1),.017,"Pewter",4)
            for j in range(10):
                beam(panel(.014,j/9),panel(.986,j/9),.021,"Pewter",4)
            for u in (.014,.986):
                beam(panel(u,0),panel(u,1),.052,"Graphite")
            strip(mix(a,d,.34),mix(a,d,.61),.54,.86,pl,.986,"Shadow")
            strip(mix(a,d,.36),mix(a,d,.59),1.01,.05,pl,.882,DARK)
            strip(mix(a,d,.305),mix(a,d,.648),.87,1.42,pl+.99,.091,"Copper","Graphite")
            for j in range(9):
                m = mix(a,d,.116+j*.019)
                bar(m,add(m,mul(n,.68)),pl,1.49,.066,BRONZE)
            strip(mix(a,d,.675),mix(a,d,.954),.56,.61,pl,.87,"Hedge")
            strip(mix(a,d,.66),mix(a,d,.964),.55,.77,pl+.87,.064,"Copper")
            continue
        wall(a,d,t,2.16,"Limestone")
        strip(a,d,.079,.163,t,.119,"Copper")
        strip(a,d,.11,.24,t+2.047,.168,STONE)
        if w<3:
            continue
        groups = max(2,round(w/2.26))
        for i in range(groups):
            c,e = mix(a,d,(i+.035)/groups),mix(a,d,(i+.965)/groups)
            strip(c,e,.064,.17,t+.134,1.91,STONE if i%3 else "Putty")
            if i in (1,groups-2):
                n = mul(right(a,d),.169)
                pane(add(c,n),add(e,n),t+.2,1.83,DARK,rows=2,lights=.21)
                for j in range(6):
                    o = mix(c,e,(j+.5)/6)
                    bar(add(o,n),add(o,mul(n,1.67)),t+.2,1.83,.052,BRONZE)
        if w>11:
            strip(mix(a,d,.31),mix(a,d,.69),.61,1.27,t-.212,.118,"Copper","Walk")
            for f in (.33,.67):
                o = add(mix(a,d,f),mul(right(a,d),1.11))
                block(o,.139,.139,pl,.86,BRONZE)
    top = t+2.16
    flat_roof(p,top,False)
    # Limestone department store, atrium spine, cinema box and loading wing.
    for c,w,d,h in [((-105.49,-57.15),17.83,20.91,1.72),((-124.25,-32.11),12,16.28,.92),
                    ((-124.85,-57.25),11.58,9,.78)]:
        q = prism(c,w,d,.54,.077)
        solid(q,top,h,STONE,"Gravel")
        rim(q,top+h,.196,.116,"Limestone")
        for a,e in edges(q):
            if length(a,e)>3:
                strip(a,e,.024,.06,top+h-.21,.112,BRONZE)
        for shift in (-2,2):
            plant_room(add(c,(shift,.1)),2.22,1.71,top+h+.01)
    clerestory((-117.84,-51.98),17.45,3.15,top,1.639,27)
    clerestory((-111.2,-40.6),15.61,3.17,top,.071,24)
    for j in range(12):
        c = (-128.43+j*.89,-45.87+j*.066)
        bar(c,add(c,(-.24,3.56)),top,.24,.62,"Pewter",roof="FritGlass")


def court(c,y):
    # Regulation line proportions in a green surround, blue playing area.
    x,z = c
    foundation(rect(x,z,3.65,7.18),y,.19,"CourtGreen")
    q = rect(x,z,2.194,4.754)
    solid(q,y+.19,.012,"Court")
    rim(q,y+.202,.008,.026,"Porcelain")
    for side in (-1,1):
        bar((x+side*.823,z-2.377),(x+side*.823,z+2.377),y+.203,.01,.022,"Porcelain")
        bar((x-.823,z+side*1.28),(x+.823,z+side*1.28),y+.203,.01,.022,"Porcelain")
    bar((x,z-1.28),(x,z+1.28),y+.203,.01,.022,"Porcelain")
    bar((x-1.26,z),(x+1.26,z),y+.203,.19,.017,"Graphite",roof="Porcelain")


def alpine_club(b,p,y):
    pl = foundation(p,y,.245)
    gallery(p,pl,1.04,"Porcelain",DARK,1.24)
    t = pl+1.04
    solid(p,t,.148,"Porcelain","Walk")
    rim(p,t+.148,.195,.042,RAIL)
    t += .148
    for c,w,d,a in [((-188.,465.57),14.11,3.66,-.55),((-177.2,450.67),5.14,6.47,.04)]:
        q = prism(c,w,d,.25,a)
        pavilion(q,t,.969,"Porcelain","TerraceGlass")
        for l,r in edges(q):
            if length(l,r)>3:
                strip(l,r,.38,.83,t+.848,.083,"Graphite")
                count = round(length(l,r)/.19)
                for j in range(count):
                    o = mix(l,r,(j+.5)/count)
                    bar(o,add(o,mul(right(l,r),.92)),t+.932,.059,.055,"Cedar")
    # The pool and courts are photo referenced. Placement of the auxiliary
    # courts and stepped stone retaining walls is schematic within the grounds.
    pool = ccw([(-170.02,451.32),(-170.12,453.69),(-159.71,454.19),(-159.64,451.78)])
    foundation(rect(-165,452.55,14.82,6.66),y,.159)
    solid(pool,y+.159,.09,"Porcelain","PoolBlue")
    for j in range(1,6):
        a,d = mix(pool[0],pool[1],j/6),mix(pool[3],pool[2],j/6)
        bar(a,d,y+.25,.016,.017,"Porcelain")
        for l,r in ((a,d),(d,a)):
            bar(l,mix(l,r,.14),y+.266,.01,.02,"Brick")
    for x in (-165.14,-161.42):
        assert x-3.65/2 > max(o[0] for o in p)
        court((x,459.87),y)
    for j in range(3):
        a,d = (-196.46+j*.58,466.98+j*.66),(-181.4+j*.58,457.93+j*.66)
        bar(a,d,y-3,3.17+j*.245,1.1,"Rubble",roof="Hedge")
    allee((-171.42,455.3),(-158.68,455.3),7,y+.159,1.83)
    allee((-171.76,449.7),(-158.71,449.7),6,y+.159,2.28)


def clubhouse(b,p,y):
    # Bernardo Hinojosa: long horizontal framed openings, vertical stone
    # blade walls, a tall transparent link and a cantilevered upper salon.
    pl = foundation(p,y,.245)
    top = pl+2.16
    for a,d in edges(p):
        w = length(a,d)
        if w<1.08:
            wall(a,d,pl,2.16,"Limestone")
            continue
        for j in range(2):
            h = pl+j*1.08
            wall(a,d,h,.166,"Limestone")
            pane(a,d,h+.166,.633,"TerraceGlass",lights=.048)
            strip(a,d,.024,.058,h+.48,.027,"Silver")
            wall(a,d,h+.799,.281,"Limestone")
            for k in range(round(w/.96)+1):
                o = mix(a,d,k/round(w/.96))
                bar(o,add(o,mul(right(a,d),.094)),h+.166,.633,.037,"Graphite")
        for f in (0,1):
            o = mix(a,d,f)
            bar(o,add(o,mul(right(a,d),.26)),pl,2.34,.112,"Limestone")
        strip(a,d,.039,.132,top-.144,.203,"Limestone")
        strip(a,d,.35,.81,y-3,3.226,STONE,"Walk")
    flat_roof(p,top,False)
    deck = ccw([(135.91,102.1),(142.43,102.67),(149.1,97.75),(157.95,99.01),
                (156.4,111.75),(135.16,109.04)])
    foundation(deck,y,.169)
    # Skylit spine terminates in a full-height glass wall.
    a,d = (143.8,107.24),(142.01,107.01)
    pane(a,d,pl,2.415,TEAL,rows=2,lights=.05)
    for o in (a,d):
        bar(add(o,(0,.33)),add(o,(.84,-7.4)),pl,2.63,.142,"Limestone")
    clerestory((143.31,103.45),7.52,1.72,top+.17,-1.456,14)
    q = prism((146.51,105.49),3.58,6.41,.05,.127)
    solid(q,top-.14,.946,"Limestone","Gravel",True)
    a,d = q[4:6]
    n = right(a,d)
    pane(add(a,mul(n,.019)),add(d,mul(n,.019)),top-.034,.707,DARK,lights=.06)
    strip(a,d,.036,.102,top+.313,.032,"Silver")
    for o in (a,d):
        bar(o,add(o,mul(n,.215)),top-.14,1.061,.131,"Limestone")
    solid(prism((146.68,95.24),6.3,4.15,.09,.084),top,.55,"Limestone","Gravel")
    mirror(prism((152.72,104.99),4.4,8.23,.69,.139),y+.172)
    for j in range(6):
        o = (155.83-.138*j,102.53+1.039*j)
        bar(o,add(o,(-.692,-.1)),y+.17,.064,.39,"Porcelain")
    for a,d in [((136.62,105.11),(140.43,105.65)),((141.33,108.21),(148.67,109.16))]:
        planter(a,d,y+.169,.46)
    for a,d,n in [((136.41,107.58),(140.61,108.58),2),((150.72,110.14),(154.73,110.12),2),((156.32,100.31),(155.74,107.54),4)]:
        allee(a,d,n,y+.169,1.82)
    for a,d,n in [((135.37,91.55),(132.46,105.48),6),((157.41,88.65),(159.29,105.61),5)]:
        for j in range(n):
            o = mix(a,d,j/(n-1))
            oak(o,min(y-.35,grade(o)-.16),rng.uniform(2.7,3.65))
    # Slatted pergola and steps down onto the lawn.
    for j in range(17):
        x = 136.38+j*.29
        bar((x,105.86),(x,108.16),y+.999,.081,.104,"Cedar",True)
    for x in (136.44,140.94):
        for z in (105.94,108.1):
            block((x,z),.115,.115,y+.167,.836,"Limestone")
    for i in range(6):
        strip((141,109.65),(148.23,110.6),-.242*i,.244,y-3,3.15-i*.065,STONE,"Walk")


def gate(b,p,y):
    """UDEM's Gate of Creation. Two opposed, pleated concrete sails.
    Plan from OSM 359672427. Six 5.4 m storeys, 17 m inner crown.
    https://obras.expansion.mx/obra-del-ano/2013/08/20/centro-roberto-garza-sada
    """
    # Bilinear parameterization preserves all four surveyed corners.
    def plan(u,v):
        return mix(mix(p[0],p[1],u),mix(p[3],p[2],u),v)
    def pt(u,v,h):
        return xyz(plan(u,v),y+h)
    foundation(p,y,.054)
    base = offset(p,2.64)
    for (a,d),(c,e) in zip(edges(p),edges(base)):
        solid(ccw([a,d,e,c]),y-3,3.045,"Putty","Walk")
    top = 6.48
    def panel(vertices,material="Board"):
        # Metric UVs for the formwork grids on skew and vertical planes.
        uv = [(((x+1371.26)*.925-(z+284)*.381)/1.52,h/1.64) for x,h,z in vertices]
        face(material,vertices,uv)
    for side in (0,1):
        def point(u,v,h):
            return pt(u if side else 1-u,v if side else 1-v,h)
        def fold(u,v):
            # At the reveal the lower edge sweeps steeply from a corner to
            # the opposite abutment. By mid-depth it becomes a central arch.
            f = 2*v-1
            outer = max(0,5.034*(1-u/.911))
            # Rounded intrados rather than two straight triangular planes.
            inner = 3.4*max(0,1-((u-.5)/.404)**2)**.87
            rib = (.052 if round(u*120)%2 else 0)*sin(pi*f)
            f = f*(.82+.18*f)
            return .055+inner*(1-f)+outer*f+rib
        for i in range(120):
            a,d = i/120,(i+1)/120
            v1,v2 = fold(a,1),fold(d,1)
            panel([point(a,1,v1),point(d,1,v2),point(d,1,top),point(a,1,top)])
            for j in range(8):
                f,g = .5+j/16,.5+(j+1)/16
                q = [point(a,f,fold(a,f)),point(d,f,fold(d,f)),
                     point(d,g,fold(d,g)),point(a,g,fold(a,g))]
                panel(q[:3],"Soffit")
                panel([q[0],q[2],q[3]],"Soffit")
        # The short elevations below close both ends. Extra triangles here
        # would cross the central window recess and overlap the end walls.
        # Narrow ribbon windows in the otherwise uninterrupted concrete.
        for start,end,h in ((.321,.874,4.53),(.561,.874,3.45),(.741,.874,2.37)):
            a,d = [point(u,1.0025,h) for u in (end,start)]
            s,e = [(x,z) for x,_,z in (a,d)]
            pane(s,e,y+h,.124,"TerraceGlass",lights=.025)
            strip(s,e,.01,.034,y+h-.025,.025,"Graphite")
        # Recessed vertical loggia across the short elevations.
        def line(v):
            x,_,z = point(0,v,0)
            return x,z
        for lo,hi in ((0,.315),(.685,1)):
            a,d = line(hi),line(lo)
            wall(a,d,y+.055,top-.055,"Concrete",(0,0,1.35,4.5))
        a,d = line(.685),line(.315)
        inward = mul(right(a,d),-.395)
        for j in range(5):
            h = y+.055+j*1.08
            pane(add(a,inward),add(d,inward),h,1.08,DARK,lights=.12)
            strip(a,d,-.2,.402,h,.127,"Concrete")
            strip(a,d,-.062,.031,h+.127,.198,RAIL)
            for j in range(1,5):
                q = add(mix(a,d,j/5),inward)
                block(q,.034,.034,h,1.08,"Graphite")
            for q in (a,d):
                bar(q,add(q,inward),h,1.08,.04,"Concrete")
        wall(a,d,y+5.455,top-5.455,"Concrete")
        for i in range(4):
            c = plan(.01+.081*i if side else .99-.081*i,1.32 if side else -.32)
            solid(circle(c,.548,16),y+.045,.09,"Putty","Hedge")
            oak(c,y+.125,1.45+(.39 if i%2 else .21))
    cap(p,y+top,"Putty")
    rim(p,y+top,.118,.085,"Concrete")
    for lo,hi in ((.092,.304),(.37,.631),(.696,.908)):
        a,d = plan(lo,.51),plan(hi,.51)
        bar(a,d,y+top,.152,.824,"Concrete",roof="TerraceGlass")
        for i in range(9):
            m = mix(a,d,i/8)
            bar(add(m,mul(right(a,d),-.45)),add(m,mul(right(a,d),.45)),y+top+.152,.033,.046,"Silver")
    for i in range(5):
        strip(p[2],p[3],2.68+i*.19,.193,y-3,3.05-i*.056,"Concrete","Walk")


def bridge():
    """OSM 289352319/208856260 and 26776735/289352313, Humberto Lobo.
    The Calzada San Pedro pin lands by Puente Miravalle (OSM 832738116).
    https://www.systra.com/ibt/project/puente-de-la-unidad-monterrey-mexico/
    Main span 187 m, total 304 m, inclined 60 degrees, two carriageways.
    """
    global group
    group = BRIDGE
    c = (-526.,-420.855)
    tangent = unit((-1.43,-31.5))
    n = (tangent[1],-tangent[0])
    def plan(s,w=0):
        return add(c,add(mul(tangent,s),mul(n,w)))
    gy = grade(c)
    y = gy+2.16
    grounds[group] = gy
    sources[group].append(dict(name=group,osmWays=[26776735,289352313,208856260,289352319],
                               centerXZ=c,groundY=gy,reference=photo_refs[group],inclinationDeg=60,stayPairs=13,estimatedRiseM=134))
    def pos(s,w,h):
        return xyz(plan(s,w),y+h)
    def span(a,d,w,width,z,h,mat,roof=None):
        bar(plan(a,w),plan(d,w),y+z,h,width,mat,True,roof)
    left,end = -19.8,41.
    # Four lanes flank the median walk. Width at the merge is 33 m,
    # narrowing to 24 m on the main span. Transition positions estimated.
    stations = [(left,2.4),(-14.,2.4),(-7.,3.3),(-1.,3.3),(3.6,2.4),(end,2.4)]
    def width(s):
        return float(np.interp(s,*zip(*stations)))
    def road(s,w):
        return plan(s,w*width(s)/2.4)
    assert abs((end-left)*5-304)<.001 and abs((end-3.6)*5-187)<.001
    for inset,z,h,mat,roof in ((.24,-.53,.35,"Concrete",None),(0,-.18,.18,"Porcelain","Road")):
        ring = [plan(s,w-inset) for s,w in stations]+[plan(s,inset-w) for s,w in stations[::-1]]
        solid(ring,y+z,h,mat,roof,True)
    span(left,end,0,1.06,.003,.097,"Limestone","Walk")
    for side in (-1,1):
        span(left,end,side*.563,.095,0,.179,"Limestone")
        span(left,end,side*.563,.097,.179,.032,BRONZE)
        span(left,end,side*.702,.031,.004,.009,"Porcelain")
        for (s,w),(t,v) in zip(stations,stations[1:]):
            for inset,z,h,size,mat in ((.072,0,.16,.137,"Limestone"),(.072,.16,.043,.141,"Silver"),
                                      (.243,.004,.009,.033,"Porcelain")):
                bar(plan(s,side*(w-inset)),plan(t,side*(v-inset)),y+z,h,size,mat)
        for j in range(39):
            s = left+.21+j*1.54
            bar(road(s,side*1.42),road(s+.68,side*1.42),y+.004,.01,.045,"Porcelain")
        for j in range(15):
            s = left+.77+j*4.18
            edge = side*(width(s)-.072)
            beam(pos(s,edge,.19),pos(s,edge,1.28),.021,"Silver")
            beam(pos(s,edge,1.28),pos(s,edge-side*.32,1.349),.026,"Silver")
            span(s-.073,s+.073,edge-side*.32,.144,1.295,.057,"PromenadeLight")
    for s in (-19.2,-13.3,-5.8,3.6,41.):
        span(s-.59,s+.59,0,4.31,-.965,.43,"Concrete")
        for side in (-1,1):
            base = plan(s,side*1.39)
            solid(circle(base,.43,20),gy-3,y-gy+2.04,"Concrete")
            solid(circle(base,.645,20),gy-3,.72,"Putty")
    # Hollow sculpted pylon. A flared foot and two real circular perforations
    # are triangulated on both sides, with an inner lining on each opening.
    # Positive chainage points north. The upper leading edge inclines
    # south by one horizontal unit per sqrt(3) vertical units (60°).
    def leading(h):
        return -13.91+(26.8-h)/3**.5
    profile = [(-6.18,.1),(2.42,.1),(.85,2.33),(leading(6.7),6.7),(-13.91,26.8),
               (-15.67,25.79),(-8.23,12.72)]
    # Smooth concave return from the shaft to the heel.
    for i in range(1,25):
        t = i/24
        a,b,c0 = (-8.23,12.72),(-4.95,7.11),(-6.18,.1)
        profile.append(mix(mix(a,b,t),mix(b,c0,t),t))
    profile.pop()
    rings = [ccw(profile),circle((-2.74,2.79),1.118,40)[::-1],
             circle((-14.19,25.191),.588,32)[::-1]]
    verts = [v for ring in rings for v in ring]
    def skin(q,side):
        s,h = q
        return pos(s,side*(.537-.0092*h),h)
    for tri in geometry.tessellate_polygon([[Vector(q) for q in ring] for ring in rings]):
        a,b,d = [verts[k] for k in tri]
        if cross(sub(b,a),sub(d,a))>0:
            a,b = b,a
        face("Porcelain",[skin(q,1) for q in (a,b,d)])
        face("Porcelain",[skin(q,-1) for q in (d,b,a)])
    for ring in rings:
        for a,b in edges(ring):
            face("Limestone",[skin(a,-1),skin(a,1),skin(b,1),skin(b,-1)])
    assert tangent[1]<0 and abs((leading(6.7)-leading(26.8))*3**.5-20.1)<1e-6
    for k in range(13):
        h = 4.42+1.61*k
        # Intersection with the front edge of the mast, measured in elevation.
        a,b = next((a,b) for a,b in edges(profile) if a[1]<=h<b[1])
        s = mix(a,b,(h-a[1])/(b[1]-a[1]))[0]
        deck = 8.08+2.64*k
        for side in (-1,1):
            a,d = pos(s-.087,side*.252,h),pos(deck,side*2.313,.154)
            beam(a,d,.032,"Stay",8)
            start,finish = Vector(a),Vector(d)
            beam(start,start.lerp(finish,.024),.073,"Silver")
            beam(finish.lerp(start,.019),finish,.084,"Graphite")
            span(deck-.163,deck+.163,side*2.317,.262,-.307,.558,"Limestone")


def hipped(c,w,d,y,h):
    q = rect(*c,w,d)
    a,d = [add(c,(i*max(.03,(w-d)/2),0)) for i in (-1,1)]
    for (s,e),r in zip(edges(q),([a,d],[d],[d,a],[a])):
        face("ClayTile",[xyz(e,y),xyz(s,y)]+[xyz(o,y+h) for o in r])
    rim(q,y-.081,.087,.078,"Cedar")


def sanctuary(b,p,y):
    # Parish photos: peach masonry, asymmetric sanctuary roof, open lantern,
    # a lower arcaded entrance and clipped garden hedges.
    pl = foundation(p,y)
    t = pl+1.36
    solid(p,pl,1.36,"Adobe","Clay")
    rim(p,t,.087,.08,"Adobe")
    c = (-295.83,282.49)
    q = [(-300.67,278.46),(-291.39,279.13),(-292.02,288.68),(-300.73,288.03)]
    crown_ring = rect(*c,1.45,1.46)
    for (a,d),(u,v) in zip(edges(q),edges(crown_ring)):
        # A raised masonry fin traces the rake above the low side wings.
        face("ClayTile",[xyz(a,t+.07),xyz(u,t+2.02),xyz(v,t+2.02),xyz(d,t+.07)])
        beam(xyz(a,t+.08),xyz(u,t+2.04),.074,"Adobe")
    solid(crown_ring,t+1.96,.125,"Adobe")
    for o in crown_ring:
        block(o,.239,.239,t+2.04,1.036,"Adobe")
    for a,d in edges(crown_ring):
        o = mix(a,d,.5)
        block(o,.117,.117,t+2.06,.96,"Adobe")
    solid(circle(c,.224,16),t+2.39,.341,BRONZE)
    hipped(c,1.96,1.88,t+3.06,.495)
    block(c,.056,.056,t+3.52,.89,"Copper")
    block(c,.48,.056,t+4.13,.056,"Copper")
    # Window reveals and low ochre string courses around the side wings.
    for a,d in edges(p):
        w = length(a,d)
        if w<2.5:
            continue
        strip(a,d,.032,.083,pl+.04,.086,"Clay")
        strip(a,d,.022,.096,t-.095,.072,"Clay")
        if max(a[1],d[1])<288.77:
            continue
        for j in (.21,.74):
            o = mix(a,d,j)
            v = mul(unit(sub(d,a)),.176)
            strip(sub(o,v),add(o,v),.019,.055,pl+.265,.532,"Copper")
    # Portico arches with real openings.
    for x in (-298.84,-297.24,-295.64):
        block((x,289.89),.31,.47,y-3,4.39,"Adobe")
        block((x,289.89),.392,.55,y+1.13,.129,"Clay")
    for x in (-298.04,-296.44):
        for i in range(16):
            u,v = i*pi/16,(i+1)*pi/16
            a,d = x+.65*cos(u),x+.65*cos(v)
            h,k = y+1.15+.408*sin(u),y+1.15+.408*sin(v)
            for z in (289.67,290.11):
                vs = [(a,h,z),(a,y+1.64,z),(d,y+1.64,z),(d,k,z)]
                face("Adobe",vs if z>290 else vs[::-1])
            face("Clay",[(a,h,289.67),(d,k,289.67),(d,k,290.11),(a,h,290.11)])
        wall((x+.78,288.94),(x-.78,288.94),pl,1.19,"Copper")
    hipped((-297.24,289.04),3.99,2.65,y+1.627,.82)
    hipped((-302.4,285.69),3.84,3.42,t+.08,.66)
    foundation(rect(-296.84,291.38,15.68,2.81),y,.079,"Lawn")
    for x in (-303.44,-299.35,-294.91,-290.61):
        block((x,291.3),.2,2.62,y+.08,.257,"Hedge")
    block((-297.24,291.52),2.93,3.09,y+.079,.043,"Walk")
    allee((-304.11,291.4),(-299.92,291.4),2,y+.08,2.12)
    allee((-293.7,291.46),(-290.11,290.91),2,y+.08,2.36)


def church(b,p,y):
    mat = "Limestone"
    pl = foundation(p,y)
    for a,d in edges(p):
        if length(a,d)<1.23:
            wall(a,d,pl,1.68,mat)
            continue
        wall(a,d,pl,.61,mat)
        bay(a,d,pl+.61,.69,"TerraceGlass",pitch=.64,fins=mat,lights=.22)
        wall(a,d,pl+1.3,.38,mat)
    t = pl+1.68
    cap(p,t,mat)
    rim(p,t,.12,.073,mat)
    r,c = roof_center(p)
    hipped(c,r*2.22,r*1.76,t+.12,1.69)
    for i in (-1,1):
        for j in (-1,1):
            block(add(c,(.476*i,.43*j)),.196,.183,t+1.45,1.19,mat)
    solid(circle(c,.231,16),t+2.17,.28,BRONZE)
    hipped(c,1.54,1.49,t+2.64,.49)
    block(c,.055,.055,t+3.09,.86,BRONZE)
    block(c,.46,.055,t+3.67,.055,BRONZE)


def square(b,p,y):
    # Courtyard porticoes follow the curving concourse at Vía Cordillera.
    # Plaza Tribeca turns the projecting galleries around its radiused corner.
    pl = foundation(p,y)
    via = group==VIA
    floors = 2 if via or group==FATIMA else 3
    mat = "Putty" if via else "Limestone"
    for j in range(floors):
        t = pl+j*.873
        gallery(p,t,.873,mat,"ShopGlass" if not j else TEAL)
        for a,d in edges(p):
            if party[tuple(sorted((a,d)))]>1 or length(a,d)<.73:
                continue
            if j:
                balcony(a,d,t,.51,mat,length(a,d)>2.1)
            else:
                strip(a,d,.333,.718,y-3,pl-y+3,STONE,"Walk")
                for i in range(max(1,round(length(a,d)/1.61))):
                    q = mix(a,d,(i+.5)/max(1,round(length(a,d)/1.61)))
                    c = add(q,mul(right(a,d),.41))
                    block(c,.113,.113,pl,.87,"Cedar" if via else mat)
    t = pl+.873*floors
    rim(p,t,.166,.076,mat)
    r,c = roof_center(p)
    plant_room(c,1.55,1.11,t+.012)
    if via:
        for i in range(11):
            a = (-1740+i*.58,-200.08)
            bar(a,add(a,(0,3.11)),t+.673,.083,.126,"Cedar",True)
        for x in (-1739.97,-1734.29):
            for z in (-200.06,-197.05):
                block((x,z),.12,.12,t,.68,"Cedar")
        foundation(prism((-1735.85,-190.61),19.6,6.21,.89,0),y,.13)
        mirror(oval(-1734.11,-190.51,7.36,1.46),y+.134)
        allee((-1744.67,-189.34),(-1727.05,-189.06),9,y+.13,1.68)
    elif group==TRIBECA:
        clerestory((-508.65,-94.61),10.78,2.07,t,-1.263,16)
    else:
        park = [(-347.21,-49.33),(-358.83,-48.76),(-364.42,-43.34),(-364.03,-22.32),
                (-356.87,-22.51),(-356.81,-21.24),(-352.89,-21.35),(-352.92,-22.56),
                (-348.22,-22.66),(-347.38,-22.62),(-347.98,-47.52),(-347.18,-47.6)]
        foundation(park,y,.071,"Meadow")
        solid(circle((-352.27,-33.5),4.17,40),y+.071,.05,STONE,"Walk")
        mirror(circle((-352.27,-33.5),1.82),y+.128)
        for z in (-39.24,-25.59):
            allee((-362.47,z),(-348.46,z),7,y+.08,2.01)


def cordillera_gardens():
    # Terraced, tree-lined sidewalks follow the actual long frontages.
    # Don't plant across a party wall, under a balcony, or inside a neighbour.
    global group
    plots = [outlines[k] for g in (VIA,NORTH,SOUTH) for k in districts[g]]
    planted = []
    for group in (VIA,NORTH,SOUTH):
        for key in districts[group]:
            p = outlines[key]
            y = buildings[key]["groundY"]
            for a,b in edges(p):
                length_ab = length(a,b)
                if length_ab<4 or party[tuple(sorted((a,b)))]>1:
                    continue
                n = right(a,b)
                count = max(1,round(length_ab/2.87))
                for i in range(count):
                    q = mix(a,b,(i+.5)/count)
                    c = add(q,mul(n,1.47))
                    if -1730.56<c[0]<-1720.54 and -222.27<c[1]<-218.21:
                        continue  # Kerenda pool terrace
                    if any(length(c,k)<2.1 for k in planted):
                        continue
                    if any(inside(c,r) or clearance(c,r)<1.23 for r in plots):
                        continue
                    h = max(y-.195,grade(c))+.048
                    strip(mix(a,b,(i+.026)/count),mix(a,b,(i+.974)/count),
                          1.11,1.86,y-3,h-y+3,STONE,"Walk")
                    solid(circle(c,.471,14),h,.134,"Putty","Hedge")
                    oak(c,h+.133,rng.uniform(1.42,2.19))
                    planted.append(c)


def assemble():
    global group
    done = set()
    for group,ids in districts.items():
        grounds[group] = min(buildings[i]["groundY"] for i in ids)
        for key in ids:
            b = buildings[key]
            p = outlines[key]
            assert key not in done and b["zone"]!=1
            done.add(key)
            y = b["groundY"]
            assert abs(grade(b["centerXZ"])-y)<.012
            build = {CAMP:clubhouse,ALPINE:alpine_club,PUNTO:punto,HIERRO:department,
                     ANDO:gate,REINA:sanctuary,TRIBECA:square,FATIMA:square}.get(group,urban)
            if key==1461344824:
                build = square
            if key in (617510765,552633591):
                build = church
            name = b["name"] or f'{group} · {key}'
            r = dict(name=name,osmId=key,zone=b["zone"],groundY=y,centerXZ=b["centerXZ"])
            if key in tower_estimates:
                build = residences
                r.update(estimatedHeightM=tower_estimates[key][0])
            reference = photo_refs.get(key,photo_refs.get(group))
            r["basis"] = "photo reference, estimated geometry" if reference else "context"
            if reference:
                r["reference"] = reference
            sources[group].append(r)
            build(b,p,y)
        print(group,len(ids),flush=True)
    cordillera_gardens()
    bridge()
    for surface in parts.values():
        surface.vertices = np.asarray(surface.vertices,dtype="<f4")
        assert np.all(np.isfinite(surface.vertices))
        surface.ids.clear()
    print(len(done),"distinct building ways plus one bridge",flush=True)


palette["Adobe"] = ("d38f72",.015,.73)

DRACO = "KHR_draco_mesh_compression"


def export():
    # Let Blender's bundled glTF encoder compress the indexed surfaces directly.
    # Keeping UVs and normalized foliage colors in glTF space avoids a second
    # coordinate transform and material-node round trip through the Blender UI.
    doc = {"asset":{"version":"2.0","generator":"San Pedro centro y poniente / Blender 5.2"},
           "extras":{"attribution":"© OpenStreetMap contributors · ODbL","metersPerUnit":5,
                     "origin":survey["origin"], "buildingCount":sum(map(len,districts.values())),
                     "bridgeCount":1},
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
    assert len(glb)<=5_000_000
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



def verify():
    # Compare each projected triangle (not a district bounding box) against
    # every protected mesh's extents. The hotel is within the mall's SE notch.
    protected = []
    for file in ("modern-corridor-2026","corridor-landmarks-2026","tower-arbol",
                 "tower-dahlia","tower-punto-central","skyline-2026-perimeter"):
        protected.extend(inspect(OUT.with_name(file+".glb")))
    # Rotated towers leave empty corners within an axis-aligned rectangle.
    # Decode the compressed perimeter and test those convex outlines too.
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(OUT.with_name("skyline-2026-perimeter.glb")))
    hulls = {}
    for obj in bpy.context.scene.objects:
        if obj.type=="MESH":
            v = [(obj.matrix_world@q.co).xy for q in obj.data.vertices]
            hulls[obj.name] = np.array([(v[i].x,-v[i].y) for i in geometry.convex_hull_2d(v)])
    for (label,mat),s in parts.items():
        plane = s.vertices[:,[0,2]]
        low,high = plane.min(axis=0),plane.max(axis=0)
        for name,lo,hi,_,_ in protected:
            if np.any(high<lo[[0,2]]) or np.any(low>hi[[0,2]]):
                continue
            triangles = plane[np.array(s.indices).reshape(-1,3)]
            hits = ((triangles.max(axis=1)>=lo[[0,2]]) &
                    (triangles.min(axis=1)<=hi[[0,2]])).all(axis=1)
            if hits.any():
                # Complete the separating-axis test on the triangle normals.
                tri = triangles[hits]
                corners = np.array([(a,b) for a in (lo[0],hi[0]) for b in (lo[2],hi[2])])
                normal = (np.roll(tri,1,axis=1)-tri)[:,:,[1,0]]*[1,-1]
                t = normal@tri.transpose(0,2,1)
                v = normal@corners.T
                separate = ((t.min(axis=2)>v.max(axis=2)) | (t.max(axis=2)<v.min(axis=2)))
                unmatched = tri[~separate.any(axis=1)]
                if len(unmatched):
                    assert name in hulls,(label,mat,name)
                    hull = hulls[name]
                    axes = (np.roll(hull,1,axis=0)-hull)[:,[1,0]]*[1,-1]
                    axes /= np.linalg.norm(axes,axis=1)[:,None]
                    t = unmatched@axes.T
                    v = hull@axes.T
                    gaps = np.maximum(t.min(axis=1)-v.max(axis=0),v.min(axis=0)-t.max(axis=1))
                    assert gaps.max(axis=1).min()>.01,(label,mat,name)
    results = {name:(a,d,v,t) for name,a,d,v,t in inspect(OUT)}
    with OUT.open("rb") as f:
        header = f.read(20)
        meta = json.loads(f.read(struct.unpack_from("<I",header,12)[0]))
    assert set(results)==set(sources) and DRACO in meta["extensionsRequired"]
    for node in meta["nodes"]:
        if node["name"] in (VIA,NORTH,SOUTH):
            for feature in node["extras"]["features"]:
                identified = feature["osmId"] in tower_estimates
                assert ("reference" in feature)==identified and "designName" not in feature
    prims = [p for m in meta["meshes"] for p in m["primitives"]]
    for p in prims:
        draco = p["extensions"][DRACO]
        view = meta["bufferViews"][draco["bufferView"]]
        assert set(draco["attributes"])==set(p["attributes"]) and view["byteLength"]>0
    for name,(lo,hi,_,_) in results.items():
        assert abs(lo[1]-grounds[name]+3)<.002,(name,lo[1],grounds[name])
    assert 75<=meta["extras"]["buildingCount"]<=90
    print("Verified",len(prims),"Draco primitives,",sum(r[3] for r in results.values()),
          "triangles,",len(protected),"protected meshes clear",flush=True)
    return results


def write_masks(bounds):
    # The western DEM clamps at X=-1400. Split Vía into two elevation bands,
    # each flattened to its lowest surveyed plinth, with a 0.6-unit blend.
    masks = []
    for names in [(CAMP,),(PUNTO,),(HIERRO,),(VIA,SOUTH),(NORTH,),(ANDO,),(AVANTA,),
                  (TRIBECA,),(PLANET,),(ALPINE,),(REINA,),(BRIDGE,)]:
        a = np.min([bounds[n][0] for n in names],axis=0)-.76
        d = np.max([bounds[n][1] for n in names],axis=0)+.76
        masks.append(dict(name=names[0],minX=round(float(a[0]),2),maxX=round(float(d[0]),2),
                          minZ=round(float(a[2]),2),maxZ=round(float(d[2]),2),
                          groundY=round(min(grounds[n] for n in names),2)))
    manifest = dict(masks=masks,supersededPerimeterNodes=["Club Campestre"])
    MASKS.write_text(json.dumps(manifest,ensure_ascii=False,indent=2,allow_nan=False)+"\n")
    decoded = json.loads(MASKS.read_text())["masks"]
    assert len(decoded)<=12 and all(m["minX"]<m["maxX"] and m["minZ"]<m["maxZ"] for m in decoded)
    print(MASKS,len(decoded),"masks",flush=True)


def previews():
    # Render the serialized asset, not the source mesh. Stage and lighting
    # never enter the export. Blender's city probe supplies window reflections.
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    bpy.ops.import_scene.gltf(filepath=str(OUT))
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 10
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
    # site's pre-skirt grade. The Cordillera stage follows the clamped DEM.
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
    mesh = bpy.data.meshes.new("Ladera")
    pts,tris = [],[]
    for j in range(51):
        for i in range(51):
            x,z = -1910+8*i,-405+8*j
            pts.append((x,-z,grade((x,z))))
            if i and j:
                a = j*51+i
                tris.extend([(a-52,a,a-51),(a-52,a-1,a)])
    mesh.from_pydata(pts,[],tris)
    hill = bpy.data.objects.new("Valle Poniente",mesh)
    scene.collection.objects.link(hill)
    mesh.materials.append(stone)
    bpy.ops.object.camera_add()
    camera = bpy.context.object
    scene.camera = camera
    camera.data.type = "ORTHO"
    camera.data.clip_end = 1200
    for m,power in [(GLOW,.35),(WARM,.75),(PENT,.43),("PromenadeLight",1.35)]:
        shader = bpy.data.materials[m].node_tree.nodes.get("Principled BSDF")
        shader.inputs["Emission Color"].default_value = (1,.54,.213,1)
        shader.inputs["Emission Strength"].default_value = power
    sheets = {
        "icons":[
            (0,756,1144,748,[BRIDGE],(-526.45,431.1,7.26),(-1,.382,.419),68.8),
            (1152,756,1144,748,[PUNTO],(-7.2,219.21,-2.69),(.13,-1,1.19),77.8),
            (0,0,1144,748,[CAMP],(145.64,-99.1,2.67),(.34,-1,.31),35),
            (1152,0,1144,748,[HIERRO],(-114.37,45.54,.58),(.91,1,.38),63.8),
        ],
        "poniente":[
            (0,1692,956,626,[REINA],(-296.85,-285.2,17.31),(.37,-1,.49),22.1),
            (964,1692,956,626,[ALPINE],(-177.81,-459.8,25.46),(-.47,1,.87),50.4),
            (0,786,1920,898,[VIA,NORTH,SOUTH],(-1706,205.5,19.15),(-.421,1,.424),105),
            (0,0,1920,778,[ANDO],(-1371.26,284,9.68),(-.166,-1,.205),29.14),
        ],
    }
    for mode,panels in sheets.items():
        width = max(x+w for x,y,w,h,*_ in panels)
        height = max(y+h for x,y,w,h,*_ in panels)
        sheet = np.full((height,width,4),.087,dtype=np.float32)
        out = HERE/f"preview_san_pedro_west_{mode}.png"
        for x,y,w,h,names,target,direction,scale in panels:
            for obj in buildings_in_scene:
                obj.hide_render = obj.name not in names
            assert sum(not obj.hide_render for obj in buildings_in_scene)==len(names)
            hill.hide_render = VIA not in names
            stage.hide_render = not hill.hide_render
            stage.location = (target[0],target[1],grounds[names[0]]-.021)
            rgb = (.034,.067,.093) if BRIDGE in names else (.186,.228,.184)
            coating.inputs["Base Color"].default_value = (*rgb,1)
            camera.data.ortho_scale = scale
            camera.location = Vector(target)+Vector(direction).normalized()*180
            camera.rotation_euler = (-Vector(direction)).to_track_quat("-Z","Y").to_euler()
            scene.render.resolution_x,scene.render.resolution_y = w,h
            scene.render.filepath = str(out)
            bpy.ops.render.render(write_still=True)
            frame = bpy.data.images.load(str(out),check_existing=False)
            values = np.empty(w*h*4,dtype=np.float32)
            frame.pixels.foreach_get(values)
            sheet[y:y+h,x:x+w] = values.reshape(h,w,4)
            bpy.data.images.remove(frame)
        out.write_bytes(png(np.uint8(np.clip(sheet[::-1,:,:3]*255+.5,0,255))))
        print("Rendered",out,width,height,flush=True)


if __name__=="__main__":
    assemble()
    export()
    write_masks(verify())
    if "--no-previews" not in sys.argv:
        previews()

