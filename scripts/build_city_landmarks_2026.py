"""Build the seven city-map landmarks in Blender 5.2, then render the decoded asset.
blender --background --python scripts/build_city_landmarks_2026.py [-- --no-previews]

Coordinates are east/up/south throughout. Surface, texture and canopy routines
adapted from build_perimeter_2026, which builds another GLB at import time.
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
survey = json.loads((HERE.parent / "data/san-pedro-map-data.json").read_text())
landmarks = {p["id"]:p for p in survey["landmarks"]}
dem = json.loads((HERE / "sierra_dem_grid.json").read_text())
assert survey["meta"]["scaleMetersPerUnit"] == dem["metersPerUnit"] == 5
assert survey["meta"]["originWgs84"] == [dem["originLon"],dem["originLat"]]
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
BRONZE, STONE, RAIL = "Facade_Bronze", "Facade_Travertine", "Railing_Glass"
WARM = "WindowGlow_Warm"
# Base colors in sRGB. Reflection, texture and opacity are encoded in the GLB
# so untreated glTF viewers have the same finishes as the scene.
palette = {
    SOFT: ("b7b6a4",.26,.16,"lit"), PENT: ("f2d8a5",.28,.17,"lit"), WARM: ("b29b77",.23,.21,"lit"),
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
    out = mul(right(a,b),.009)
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


def helipad(c,y):
    solid(circle(c,1.19,32),y,.068,"Pewter","Graphite")
    for (a,b),(d,e) in zip(edges(circle(c,1.07,32)),edges(circle(c,1.02,32))):
        horizontal(a,b,e,d,y+.07,"Limestone")
    for x in (-.31,.31):
        block(add(c,(x,0)),.085,.99,y+.07,.009,"Limestone")
    block(c,.62,.09,y+.07,.009,"Limestone")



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


def terrace(p,y):
    solid(offset(p,-.12),-2.5,y+2.37,STONE,base=True)
    solid(p,y-.13,.13,"Limestone","Walk",True)


def stairs(x,z,w,y,n=7):
    for j in range(n):
        top = y-(j+1)*.072
        block((x,z+j*.18+.09),w,.182,-2.5,2.5+top,STONE,"Walk")


def allee(a,b,n,y,h=1.8):
    for i in range(n):
        c = mix(a,b,i/(n-1))
        solid(circle(c,.39,14),y,.11,"Limestone","Hedge")
        oak(c,y+.11,h*rng.uniform(.84,1.12))


def mirror(p,y):
    solid(p,y,.11,STONE,"Porcelain")
    cap(offset(p,-.115),y+.118,WATER)


def shop(p,y,h,stone=STONE,glass="ShopGlass",pitch=1.55):
    """Individual shop bays with inset glazing, pilasters and bronze transoms."""
    for a,b in edges(p):
        n = right(a,b)
        count = max(1,round(length(a,b)/pitch))
        for i in range(count):
            c,d = mix(a,b,i/count),mix(a,b,(i+1)/count)
            pane(c,d,y,h,glass,count=4,lights=.38)
            bar(c,add(c,mul(n,.22)),y,h,.14,stone)
            for u in (.25,.5,.75):
                t = mix(c,d,u)
                bar(t,add(t,mul(n,.047)),y,h,.024,BRONZE)
            if rng.random()<.64:
                wall(add(mix(c,d,.045),mul(n,.027)),add(mix(c,d,.225),mul(n,.027)),
                     y+.11,h*.64,WARM)
        bar(a,b,y+.78*h,.041,.135,BRONZE)
    solid(offset(p,.32),y+h,.145,stone,"Walk",True)
    ledge(offset(p,.3),y+h-.044,.044,.035,"Copper",underside=True)


def rail(p,y):
    rim(p,y,.219,.025,RAIL)
    rim(p,y+.219,.022,.031,"Silver")


def koi():
    terrace(rect(0,0,17,14,2),.41)
    stairs(0,7,6,.41)
    for side in (-1,1):
        allee((7.52*side,-4.6),(7.52*side,4.6),6,.41,2.2)
        planter((3.4*side,6.3),(6.1*side,6.3),.41,.6)
    shop(rect(0,-.32,12.6,9.5,1.25),.41,1.45,"Limestone",DARK)
    shop(rect(0,-.44,11.8,8.85,1.06),2.005,1.05,"Silver",TEAL)
    solid(rect(0,4.75,6,1.95,.35),1.42,.105,BRONZE,"Silver",True)
    for i in (-1,1):
        beam((2.6*i,.41,5.39),(2.33*i,1.42,5.39),.067,"Silver")
    # A continuous folded skin. At the upper setbacks the west face peels
    # away faster, shifting the crest east over the deep chamfered corners.
    def plate(t):
        a = max(0,(t-.4)/.6)
        return prism((1.24*a*a,-.19*t),9.35-.52*t-2.24*a*a,
                     7.55-.52*t-1.28*a*a,1.14+.14*t,0)
    floors = 62
    pitch = (52.7-3.2)/floors
    for j in range(floors):
        lo,hi = 3.2+j*pitch,3.2+(j+1)*pitch
        p,q = plate(j/floors),plate((j+1)/floors)
        for k,((a,b),(c,d)) in enumerate(zip(edges(p),edges(q))):
            n = right(a,b)
            count = [19,5,14,5][k%4]
            u,v = (k*7%16)/16,(j%8)/8
            face([SILVER,DARK,TEAL,DARK][k%4],[xyz(a,lo),xyz(c,hi),xyz(d,hi),xyz(b,lo)],
                 [(u,v+.125),(u,v),(u+count/16,v),(u+count/16,v+.125)])
            for i in range(count):
                if rng.random()<.092:
                    def corner(f,t):
                        return xyz(add(mix(mix(a,b,f),mix(c,d,f),t),mul(n,.014)),lo+t*pitch)
                    l,r = (i+.08)/count,(i+.92)/count
                    face(rng.choice((GLOW,WARM,SOFT)) if j<59 else PENT,
                         [corner(l,.21),corner(l,.79),corner(r,.79),corner(r,.21)],
                         [(0,1),(0,0),(1,0),(1,1)])
            for i in range(0,count,3 if k%2==0 else 5):
                f = i/count
                beam(xyz(mix(a,b,f),lo),xyz(mix(c,d,f),hi),.058 if i==0 else .022,"Silver",4)
            # Paired diagonal ribbons meet at each eighth mechanical belt.
            if k%2==0:
                f = abs(1-(j%16)/8)
                g = abs(1-((j+1)%16)/8)
                for start,end in ((f,g),(1-f,1-g)):
                    beam(xyz(add(mix(a,b,start),mul(n,.084)),lo),
                         xyz(add(mix(c,d,end),mul(n,.084)),hi),.066,"Silver")
        belt = (j+1)%8==0
        ledge(q,hi-(.12 if belt else .032),.12 if belt else .032,
              .135 if belt else .05,"Silver" if belt else "Pewter",underside=belt)
    p = plate(1)
    solid(p,52.7,.1,"Graphite","Gravel")
    plant_room((1.24,-.19),2.75,2.7,52.8)
    # Sloping lantern parapet and three independently lit crown lines.
    def crest(a):
        return 54.95+.80*(a[0]-1.24)/3.295
    for a,b in edges(p):
        face(DARK,[xyz(a,52.8),xyz(a,crest(a)),xyz(b,crest(b)),xyz(b,52.8)],
             [(0,.25),(0,0),(1,0),(1,.25)])
        count = max(1,round(length(a,b)/.25))
        for i in range(count):
            t = mix(a,b,i/count)
            beam(xyz(t,52.8),xyz(t,crest(t)),.026,"Silver",4)
        for dz in (0,.22,.44):
            beam(xyz(a,crest(a)-dz),xyz(b,crest(b)-dz),.05,PENT)


def fashion():
    terrace(rect(0,0,26,17,1.65),.74)
    stairs(0,8.5,9,.74,11)
    for side in (-1,1):
        x = side*7.45
        shop(rect(x,-.4,8.25,12.15,1),.74,1.28)
        shop(rect(x,-.82,7.8,11.52,.95),2.165,1.18,"Limestone",TEAL)
        p = rect(x,-1.2,7.6,10.55,1.4)
        solid(p,3.49,1.07,STONE,"Gravel")
        rim(p,4.56,.16,.1,"Limestone")
        plant_room((x,-3.7),3.5,1.42,4.56)
        for i in range(22):
            x0 = x+(i-10.5)*.22
            bar((x0,4.05),(x0+.095,4.34),3.49,1.17,.063,BRONZE)
        allee((side*4.33,7.37),(side*10.73,7.37),5,.74,1.63)
        planter((side*5,6.49),(side*10.8,6.49),.74,.45)
    # Double-curved glass galleria with a flared mouth and exposed arches.
    def roof(i,j):
        s,t = i/16,j/24
        return ((s-.5)*(7.55+1.7*t**4),3.61+(1.3+1.32*t**3)*sin(pi*s)+.34*cos(t*tau),
                -6.66+13*t+.79*sin(pi*s)*t**3)
    for j in range(25):
        for i in range(17):
            a = roof(i,j)
            if i<16:
                beam(a,roof(i+1,j),.068 if j%4==0 else .024,"Porcelain")
            if j<24:
                beam(a,roof(i,j+1),.035,"Silver")
            if i<16 and j<24:
                face(TEAL,[a,roof(i,j+1),roof(i+1,j+1),roof(i+1,j)],
                     [(0,0),(0,.125),(.0625,.125),(.0625,0)])
            if j in (0,24) and i<16:
                b = roof(i+1,j)
                if j==24:
                    a,b = b,a
                u,v = (a[0],a[2]),(b[0],b[2])
                face(SILVER,[xyz(u,.74),a,b,xyz(v,.74)],[(i/16,.75),(i/16,.75-(a[1]-.74)/8),
                           ((i+1)/16,.75-(b[1]-.74)/8),((i+1)/16,.75)])
                beam(xyz(u,.74),a,.034,"Silver")
    solid(oval(0,7.03,7,1.62),1.96,.127,BRONZE,"Limestone",True)
    for x in (-2.5,2.5):
        solid(circle((x,7.32),.085,12),.74,1.22,"Silver")


def park():
    terrace(oval(0,0,24.5,16.6,72),.59)
    mirror(oval(1.82,1.3,14,8,72),.59)
    # Curved amphitheater steps wrap the water to the south.
    for i in range(4):
        r = 4.47+i*.38
        path = [(1.82+1.63*r*cos(j*pi/60),1.3+r*sin(j*pi/60)) for j in range(13,49)]
        for a,b in zip(path,path[1:]):
            bar(a,b,.59,.12*(i+1),.39,"Limestone",roof="Walk")
    for i in range(23):
        t = pi*(.89+i/30)
        c = (10.6*cos(t),6.74*sin(t))
        oak(c,.59,rng.uniform(1.72,2.72))
    # Shade the northern promenade without obstructing the pavilion sightline.
    for i in range(3):
        x = 3.1+i*2.18
        bed = oval(x,-4.9+.55*i,1.74,1.36,22)
        solid(bed,.59,.14,"Limestone","Hedge")
        oak((x,-4.9+.55*i),.73,1.82+.31*i)
        block((x,-4.07+.55*i),1.26,.26,.59,.155,"Putty","Cedar")
    for i in range(8):
        t = pi*(i*.048-.12)
        oak((10.49*cos(t),6.53*sin(t)),.59,rng.uniform(1.46,2.14))
    solid(rect(-4.2,-1.9,10.2,5.18,.65),.59,.29,STONE,"Walk")
    p = rect(-5.46,-2.35,4.66,2.89,.4)
    for a,b in edges(p):
        pane(a,b,.88,1.49,TEAL,lights=.3)
    for x in (-8.07,-2.6,-.5):
        for z in (-3.94,.05):
            beam((x,.88,z),(x+.29,2.37,z),.065,BRONZE)
    eaves = rect(-4.37,-1.91,10.47,5.7,.85)
    solid(eaves,2.37,.12,"Cedar",base=True)
    solid(offset(eaves,.07),2.49,.105,"Porcelain","Walk")
    for i in range(15):
        x = -7.72+i*.47
        bar((x,-4.15),(x,.33),2.595,.126,.085,"Cedar")
    for i in range(4):
        block((-6.35,.81+.27*i),4.5,.28,.59,.26-.06*i,"Walk")
    for i in range(8):
        t = (i+.5)*pi/8
        p = (10.94*cos(t),7.68*sin(t))
        solid(circle(p,.07,8),.59,.37,"Graphite",WARM)


def club():
    terrace(rect(0,0,25,16,1.9),.87)
    stairs(0,8,5.6,.87,12)
    mirror(rect(0,4.69,9.86,3.45,.68),.87)
    for s in (-1,1):
        allee((s*11.38,-5.28),(s*11.38,5.37),6,.87,3.54)
        allee((s*6.42,6.29),(s*9.82,6.29),2,.87,2.55)
        for z in (3.51,4.72,5.93):
            planter((5.52*s,z),(8.9*s,z),.87,.47)
        for x in (5.75,8.79):
            solid(circle((x*s,2.61),.42,12),.87,.31,STONE,"Hedge")
            crown((x*s,2.61),1.44,.4,.46)
    for x,z,w,d,h in [(0,-1.86,7.15,6.12,3.21),(-6.92,-1.37,5.06,5.18,1.97),
                      (6.92,-1.37,5.06,5.18,1.97)]:
        base = .87
        p = rect(x,z,w,d)
        if x==0:
            shop(p,base,1.43)
            base += 1.575
            h -= 1.575
        shop(p,base,h,"Limestone",pitch=1.25)
        e = offset(p,.674)
        top = base+h+.145
        for a,b in edges(offset(p,.538)):
            count = round(length(a,b)/1.24)
            for i in range(count):
                col = mix(a,b,i/count)
                solid(circle(col,.094,12),.87,top-.87,"Limestone")
                for y in (.87,top-.145):
                    block(col,.285,.285,y,.145,STONE)
        solid(e,top,.157,"Limestone","Cedar",True)
        rim(e,top+.02,.051,.065,"Copper")
        ridge = [(x+i*w*.247,top+1.25+(x==0)*.32,z) for i in (-1,1)]
        beam(*ridge,.075,"Clay")
        for k,(a,b) in enumerate(edges(e)):
            idx = [[0,1],[1],[1,0],[0]][k]
            face("Clay",[xyz(b,top+.157),xyz(a,top+.157)]+[ridge[i] for i in idx])
            beam(xyz(a,top+.157),ridge[idx[0]],.061,"Clay")
    for s in (-1,1):
        block((s*2.42,-2.71),.54,.69,4.56,1.17,STONE)
        block((s*2.42,-2.71),.65,.8,5.73,.139,"Copper")


def marriott():
    terrace(rect(0,0,15,11.7,1.26),.47)
    stairs(0,5.85,6,.47)
    shop(rect(0,-.47,12.3,7.43,.88),.47,1.26,STONE,DARK)
    shop(rect(0,-.66,11.69,6.87,.86),1.875,.93,"Limestone",TEAL)
    for s in (-1,1):
        allee((s*4.13,4.48),(s*6.48,4.48),3,.47,1.53)
        planter((s*6.91,-4),(s*6.91,3),.47,.48)
        for z in (3.48,5.14):
            block((s*2.9,z),.18,.18,.47,1.09,BRONZE)
    solid(rect(0,4.12,7.6,3.2,.57),1.56,.103,"Cedar",BRONZE,True)
    rim(rect(0,4.12,7.6,3.2,.57),1.62,.028,.038,PENT)
    # Two public levels, then sixteen guest floors. The end suites have
    # cantilevered loggias recessed between full-height bronze privacy fins.
    base,pitch = 2.95,.764
    p = rect(0,-.67,10.2,4.92,.54)
    for k,(a,b) in enumerate(edges(p)):
        n = right(a,b)
        count = 12 if k%4==0 else 5 if k%2==0 else 1
        pane(a,b,base,16*pitch,DARK if k%2 else SILVER,count=count*2,rows=16,lights=.19)
        for i in range(count):
            c,d = mix(a,b,i/count),mix(a,b,(i+1)/count)
            balcony = count==12 and (i<3 or i>=9)
            projection = .52 if balcony or count==12 and i==3 else .169
            bar(c,add(c,mul(n,projection)),base,16*pitch,.075,BRONZE)
            if balcony:
                e,f = add(c,mul(n,.47)),add(d,mul(n,.47))
                for j in range(16):
                    y = base+j*pitch
                    bar(e,f,y,.243,.026,RAIL)
                    bar(e,f,y+.243,.024,.033,BRONZE)
            if count==5 and i==2:
                bar(c,d,base,16*pitch,.55,STONE)
    for j in range(1,17):
        y = base+j*pitch
        ledge(p,y-.073,.073,.195,"Limestone" if j%4==0 else BRONZE,underside=True)
        for x in (-3.42,3.42):
            for s in (-1,1):
                solid(rect(x,-.67+s*2.78,2.31,.463),y-.083,.075,"Limestone",base=True)
    cap(p,y,"Walk")
    rail(offset(p,-.092),y)
    plant_room((-2.6,-1.32),2.83,1.43,y)
    mirror(rect(2.49,-.67,3.26,2.79,.33),y)
    for x in (-4.15,-.21):
        for z in (.04,1.29):
            block((x,z),.09,.09,y,.61,BRONZE)
    for z in (.04,1.29):
        bar((-4.33,z),(-.07,z),y+.56,.05,.084,BRONZE)
    for i in range(19):
        x = -4.29+.23*i
        bar((x,-.21),(x,1.4),y+.61,.059,.105,"Cedar")
    planter((-4.15,1.44),(-.25,1.44),y,.4)


def punto():
    terrace(rect(0,0,28,21,2.2),.58)
    stairs(0,10.5,9,.58,9)
    for x,z,w,d,levels in [(-8.62,.62,7.99,14.86,3),(8.88,1.68,7.46,14.29,2),
                           (.47,-7.07,8.96,5.33,3),(8.77,-7.7,6.67,3.46,2)]:
        for j in range(levels):
            p = rect(x,z-.32*j,w-.81*j,d-.96*j,min(.87,d*.15))
            y = .58+j*1.295
            shop(p,y,1.15,STONE if j==0 else "Limestone",TEAL if j else "ShopGlass")
            top = y+1.295
            if j+1<levels:
                rail(offset(p,.24),top)
                for a,b in edges(p):
                    if length(a,b)>4:
                        planter(mix(a,b,.18),mix(a,b,.82),top,.27)
        rim(p,top,.21,.11,STONE)
        plant_room((x,z-1.11),2.54,1.31,top)
        for i in range(12):
            a = (x+(i-5.5)*.284,z-.32*j+d/2-.48*j)
            bar(a,add(a,(.11,.43)),y,1.44,.095,BRONZE)
    for side in (-1,1):
        allee((side*3.18,-2.46),(side*3.18,7.42),6,.58,2.08)
        allee((side*5.67,9.59),(side*10.85,9.59),4,.58,1.44)
        for i in range(5):
            z = -1.36+i*1.94
            block((2.6*side,z),.319,1,.58,.14,STONE,"Cedar")
    mirror(oval(0,3,3.67,6.86),.58)
    # Light pedestrian bridge, suspended soffit and cable-thin balustrades.
    solid(rect(0,-1.35,10.32,1.32),1.74,.135,BRONZE,"Walk",True)
    rail(rect(0,-1.35,10.32,1.32),1.875)


def hospital():
    terrace(rect(0,0,22,15,1.26),.38)
    stairs(0,7.5,7,.38,6)
    shop(rect(0,-.45,19.18,9.17,1.07),.38,1.34,"Porcelain",SILVER)
    for side in (-1,1):
        allee((side*5.43,5.78),(side*9.34,5.78),4,.38,1.84)
        planter((side*5,6.88),(side*9.43,6.88),.38,.4)
    for x,z,w,d,floors in [(-2.75,-1,12.72,7.46,8),(6.8,-.8,5.22,7.53,5)]:
        p = rect(x,z,w,d,.97)
        for j in range(floors):
            y = 1.865+j*.787
            for a,b in edges(p):
                pane(a,b,y,.52,SILVER,lights=.074)
                count = max(1,round(length(a,b)/.87))
                for i in range(count):
                    c = mix(a,b,i/count)
                    bar(c,add(c,mul(right(a,b),.11)),y,.52,.039,"Silver")
            solid(offset(p,.158),y+.52,.267,"Limestone","Gravel",True)
            ledge(p,y+.468,.052,.173,"Porcelain",underside=True)
        top = y+.787
        rim(p,top,.18,.1,"Porcelain")
        plant_room((x+1,z-1.3),2.85,1.84,top)
        if x<0:
            center = (x-2.87,z)
            solid(circle(center,2.28,48),top,.195,"Silver","Graphite")
            helipad(center,top+.195)
            for i in range(12):
                solid(circle(polar(center,2.16,tau*i/12),.05,8),top+.195,.081,WARM)
    # Vertical stair lantern and an elliptical cantilever over the ambulance drive.
    p = rect(3.07,2.02,1.74,2.49,.25)
    for a,b in edges(p):
        pane(a,b,1.865,6.67,TEAL,rows=8,lights=.22)
    solid(offset(p,.135),8.535,.136,"Porcelain")
    for x in (-3.31,3.31):
        beam((x,.38,5.19),(x*.8,1.51,5.19),.094,"Silver")
    e = oval(0,4.84,9.57,4.16)
    solid(e,1.51,.127,"Porcelain","Silver",True)
    rim(e,1.54,.038,.032,SOFT)


# A local site is authored around its survey origin. Rotate the entire site,
# including normals, before Draco encoding so each node has an identity matrix.
sites = {
    "torre-koi": ("Torre KOI",koi,-22),
    "fashion-drive": ("Fashion Drive",fashion,9),
    "parque-rufino-tamayo": ("Parque Rufino Tamayo",park,-13),
    "club-campestre": ("Club Campestre de Monterrey",club,-16),
    "jw-marriott": ("JW Marriott Monterrey Valle",marriott,13),
    "punto-valle": ("Punto Valle Town Center",punto,-13),
    "hospital-zambrano": ("Hospital Zambrano Hellion",hospital,11),
}
origins = {}


def assemble():
    global group
    for group,(label,build,degrees) in sites.items():
        x,_,z = landmarks[group]["worldPosition"]
        y = grade((x,z))
        origins[group] = (x,y,z)
        print(label,origins[group],flush=True)
        build()
        c,s = cos(radians(degrees)),sin(radians(degrees))
        for (name,_),surface in parts.items():
            if name!=group:
                continue
            v = np.array(surface.vertices,dtype=np.float64)
            for i in (0,3):
                v[:,[i,i+2]] = v[:,[i,i+2]] @ np.array([[c,s],[-s,c]])
            v[:,:3] += (x,y,z)
            surface.vertices = v.astype("<f4")
            surface.ids.clear()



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
    for key,(label,_,_) in sites.items():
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
        doc["nodes"].append({"name":node.name,"mesh":i})
        doc["scenes"][0]["nodes"].append(i)
    doc["buffers"] = [{"byteLength":len(data)}]
    meta = json.dumps(doc,separators=(",",":")).encode()
    meta += b" "*(-len(meta)%4)
    glb = (struct.pack("<4sIII4s",b"glTF",2,28+len(meta)+len(data),len(meta),b"JSON")
           + meta + struct.pack("<I4s",len(data),b"BIN\0")+data)
    assert len(glb)<8_000_000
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
    obstacles = []
    for filename in ("modern-corridor-2026","corridor-landmarks-2026","skyline-2026-perimeter",
                     "tower-arbol","tower-dahlia","tower-punto-central"):
        obstacles.extend(inspect(OUT.with_name(filename+".glb")))
    results = list(inspect(OUT))
    assert len(results)==len(sites)
    assert [r[0] for r in results]==[s[0] for s in sites.values()]
    for key,(label,lo,hi,v,t) in zip(sites,results):
        assert abs(lo[1]-origins[key][1]+2.5)<.0001
        for name,a,b,_,_ in obstacles:
            assert hi[0]<a[0] or lo[0]>b[0] or hi[2]<a[2] or lo[2]>b[2],(name,label)
        print(label,v,t,lo,hi,flush=True)
    print(OUT,OUT.stat().st_size,"bytes",sum(r[3] for r in results),"vertices",
          sum(r[4] for r in results),"triangles",np.min([r[1] for r in results],axis=0),
          np.max([r[2] for r in results],axis=0),flush=True)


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
    # Preview-only ground follows the exact survey triangulation.
    mesh = bpy.data.meshes.new("DEM")
    nx = dem["nx"]
    pts = [(X0+i*STEP,-Z0-j*STEP,float(h)) for j,row in enumerate(H) for i,h in enumerate(row)]
    tris = []
    for j in range(dem["nz"]-1):
        for i in range(nx-1):
            a = j*nx+i
            tris.extend([(a,a+nx+1,a+1),(a,a+nx,a+nx+1)])
    mesh.from_pydata(pts,[],tris)
    floor = bpy.data.objects.new("Stage",mesh)
    scene.collection.objects.link(floor)
    stone = bpy.data.materials.new("Preview stage")
    stone.diffuse_color = (.228,.252,.22,1)
    mesh.materials.append(stone)
    bpy.ops.object.camera_add()
    camera = bpy.context.object
    scene.camera = camera
    camera.data.type = "ORTHO"
    camera.data.clip_end = 1600

    sheets = {
        "day": [
            (0,0,710,1560,"torre-koi",26.5,(-.22,-1,.32),65),
            (718,1046,1082,514,"fashion-drive",2.4,(.25,-1,.49),34),
            (718,523,1082,515,"hospital-zambrano",3.54,(.31,-1,.46),35),
            (718,0,1082,515,"parque-rufino-tamayo",1.02,(-.09,-1,.71),29),
        ],
        "detail": [
            (0,0,894,1210,"jw-marriott",7.45,(.39,-1,.43),25.7),
            (902,609,1008,601,"club-campestre",2.13,(-.13,-1,.6),33),
            (902,0,1008,601,"punto-valle",1.73,(-.18,-1,.7),37),
        ]
    }
    for mode,panels in sheets.items():
        width = max(x+w for x,y,w,h,*_ in panels)
        height = max(y+h for x,y,w,h,*_ in panels)
        sheet = np.full((height,width,4),.06,dtype=np.float32)
        out = HERE/f"preview_city_landmarks_{mode}.png"
        for x,y,w,h,key,elevation,direction,scale in panels:
            east,up,south = origins[key]
            target = (east,-south,up+elevation)
            camera.data.ortho_scale = scale
            camera.location = Vector(target)+Vector(direction).normalized()*160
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


if __name__=="__main__":
    assemble()
    export()
    verify()

    if "--no-previews" not in sys.argv:
        previews()
