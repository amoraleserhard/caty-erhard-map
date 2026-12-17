"""Casco y poniente. Run with Blender 5 --background --python scripts/build_casco_poniente_2026.py.
Optional -- --no-previews skips the proof sheet. Geometry is east/up/south in 5 m units.
OSM © OpenStreetMap contributors (ODbL) for planimetry only. Photos inform visible
finishes and massing, never surveyed dimensions. No photographic pixels are exported.
Indexed surfaces, textures and Blender Draco writer adapted from build_san_pedro_west_2026.
"""
import ast
from mathutils.bvhtree import BVHTree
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


OUT = HERE.parent / "public/models/district-casco-poniente-2026.glb"
MASKS = OUT.with_name("district-casco-masks.json")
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


DRACO = "KHR_draco_mesh_compression"


def export():
    # Let Blender's bundled glTF encoder compress the indexed surfaces directly.
    # Keeping UVs and normalized foliage colors in glTF space avoids a second
    # coordinate transform and material-node round trip through the Blender UI.
    doc = {"asset":{"version":"2.0","generator":"Casco y poniente / Blender 5.2"},
           "extras":{"attribution":"© OpenStreetMap contributors · ODbL","metersPerUnit":5,
                     "origin":survey["origin"], "buildingCount":len(context)+3,
                     "contextCount":len(context), "kioskCount":1},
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




# Overpass snapshot, 2026-12-17 UTC. Projected with fetch_san_pedro_2026_buildings.
# Closed ways omit the duplicate final vertex. Keep the disconnected outer rings.
BOSQUES = (461488371,128846271,156013355)  # relation 20397331
CLOUTHIER = (469773360,553867691,1500000570,553866018,553866019,553866017,553867695)  # 20457201
ways = {
    128846271: [[-468.76,94.08],[-468.11,94.81],[-463.75,96.61],[-458.63,98.97],[-455.64,100.58],[-453.03,102.36],[-440.98,111.26],[-437.6,107.11],[-436.54,105.31],[-435.73,103.38],[-434.24,100.8],[-433.42,101.19],[-432.73,100.17],[-428.38,94.24],[-420.01,83.04],[-416.34,76.9],[-415.03,75.24],[-414.95,74.52],[-415.78,73.19],[-429.14,62.42],[-431.56,60.52],[-434.09,57.96],[-440.66,49.69],[-441.23,49.18],[-441.67,48.85],[-442.2,49.02],[-444.11,49.5],[-447.34,50.52],[-450.85,52.08],[-454.32,54.47],[-455.67,55.6],[-457.44,57.83],[-459.22,61.89],[-462.48,71.4],[-464.58,78.58],[-468.76,92.17],[-468.92,93.22]],
    156013355: [[-422.46,132.43],[-422.71,133.49],[-426.24,144.1],[-427.75,153.87],[-428.6,162.05],[-430.12,174.82],[-430.97,182.68],[-433.75,204.28],[-433.85,204.53],[-434.06,204.75],[-434.47,204.8],[-444.18,204.81],[-444.49,204.76],[-444.7,204.6],[-444.77,204.35],[-444.77,199.96],[-444.22,199.49],[-443.32,199.29],[-438.18,198.84],[-437.01,198.05],[-436.34,196.97],[-434.92,191.98],[-434.66,186.55],[-435.92,182.06],[-438.67,179.32],[-445.08,175.58],[-450.14,172.71],[-453.83,170.4],[-457.18,168.49],[-451.38,163.76],[-447.83,159.11],[-445.43,154.38],[-443.71,145.59],[-445.22,137.16],[-454.78,123.34],[-454.99,122.28],[-454.69,120.93],[-454.16,120.04],[-452.97,119.62],[-450.91,119.96],[-448.37,120.2],[-446.59,120.09],[-445.38,119.8],[-444.55,119.54],[-444.28,119.13],[-444.23,118.21],[-443.68,117.5],[-442.86,116.82],[-441.54,116.76],[-440.8,117.23],[-435.5,121.3],[-423.36,130.95],[-422.64,131.75]],
    346573349: [[-960.66,-354.57],[-960.42,-354.61],[-960.24,-354.73],[-960.1,-354.92],[-960.06,-355.14],[-960.1,-355.37],[-960.22,-355.56],[-960.4,-355.69],[-960.62,-355.74],[-960.85,-355.7],[-961.05,-355.58],[-961.19,-355.39],[-961.23,-355.17],[-961.19,-354.95],[-961.07,-354.75],[-960.89,-354.62]],
    346573352: [[-974.98,-359.8],[-970.99,-358.31],[-973.69,-351.2],[-977.68,-352.71]],
    346573355: [[-964.66,-365.86],[-971.35,-349.41],[-956,-343.47],[-950.23,-358.21],[-951.18,-360.39]],
    461488371: [[-455.46,15.66],[-448.78,17.69],[-448.26,18.26],[-448.16,19.2],[-448.02,24.01],[-447.58,28.41],[-447,33.03],[-444.98,41.87],[-443,46.43],[-443.08,47.19],[-443.33,47.5],[-449.79,49.97],[-455.66,53.1],[-464.9,50.03],[-466.75,49.48],[-456.47,16.3]],
    469773356: [[-1246,-697.77],[-1228.7,-694.03],[-1230.29,-685.91],[-1247.79,-689.7]],
    469773357: [[-1257.5,-699.48],[-1253.98,-698.85],[-1254.99,-693.17],[-1258.52,-693.8]],
    469773360: [[-1281.38,-694.81],[-1280.02,-706.59],[-1279.31,-706.99],[-1264.03,-703.83],[-1263.46,-702.91],[-1264.96,-691.05],[-1265.66,-690.52],[-1280.81,-693.89]],
    469773363: [[-1175.15,-680.99],[-1169.88,-681.47],[-1168.79,-680.83],[-1171.47,-670.29],[-1172.5,-669.82],[-1183.38,-672.38],[-1182.53,-674.67],[-1180.97,-677.38],[-1179.06,-679.1]],
    550773580: [[-970.36,-338.26],[-969.41,-337.87],[-967.49,-342.47],[-964.85,-341.38],[-966.76,-336.78],[-965.91,-336.43],[-966.89,-334.06],[-971.35,-335.9]],
    550773585: [[-1027.97,-647.75],[-1029.95,-639.8],[-1013.72,-635.77],[-1011.73,-643.72]],
    553866017: [[-1089.57,-664.79],[-1092.4,-654.03],[-1092.73,-651.47],[-1092.63,-649.92],[-1091.84,-648.25],[-1082.39,-645.49],[-1078.14,-643.96],[-1074.53,-643.26],[-1071.51,-643.26],[-1069.09,-642.56],[-1065.66,-640.62],[-1063.85,-639.98],[-1063.41,-639.93],[-1052.41,-638.09],[-1049.7,-638.72],[-1047.35,-640.64],[-1044.09,-651.81],[-1044.32,-652.96],[-1045.43,-653.87],[-1051.54,-656.58],[-1060.59,-658.82],[-1060.96,-658.88]],
    553866018: [[-1163.16,-681.22],[-1164.27,-676.31],[-1093.03,-660.24],[-1091.92,-665.14]],
    553866019: [[-1165.36,-669.52],[-1162.75,-665.15],[-1159.94,-662.55],[-1156.38,-661.17],[-1137.19,-655.34],[-1093.99,-647.26],[-1094.92,-648.36],[-1095.26,-650.11],[-1094.42,-654.57]],
    553867691: [[-1259.01,-702.28],[-1261.17,-689.76],[-1199.44,-676.87],[-1197.5,-688.75]],
    553867695: [[-1036.8,-652.93],[-1037.94,-652.68],[-1038.88,-652.11],[-1039.31,-651.16],[-1042.32,-640.47],[-1042.6,-639.34],[-1042.7,-637.94],[-1042.23,-636.45],[-1041.29,-635.86],[-1036.81,-634.97],[-1032.82,-633.53],[-1030.35,-632.81],[-1027.05,-632.12],[-1014.51,-631.32],[-1007.9,-631.08],[-1000.42,-631.6],[-988.78,-634.06],[-986.37,-634.38],[-984.53,-634.25],[-982.8,-633.59],[-980.85,-632.28],[-979.03,-631.57],[-977.95,-631.4],[-977.17,-631.83],[-975.82,-635.45],[-977.41,-638.2],[-985.4,-640.28],[-987.48,-641.83],[-988.95,-642.62]],
    621789421: [[-1067.46,-654.26],[-1064.75,-653.49],[-1066.3,-648.03],[-1069.01,-648.8]],
    621789422: [[-1071.7,-655.52],[-1068.89,-654.8],[-1070.32,-649.23],[-1073.14,-649.95]],
    621789425: [[-1037.7,-644.84],[-1039.9,-638.25],[-1034.57,-636.49],[-1032.38,-643.08]],
    621789426: [[-1010.8,-639.49],[-1000.97,-636.88],[-1002.08,-632.69],[-1011.91,-635.29]],
    621789427: [[-979.74,-635.43],[-978.66,-634.68],[-978.66,-633.61],[-980.52,-634.39],[-980.79,-635.3]],
    1500000570: [[-1169.83,-667.18],[-1168.8,-667.9],[-1167.66,-678.9],[-1167.53,-681.95],[-1194.71,-687.75],[-1196.64,-676.37]],
    1500000571: [[-1190.39,-683.61],[-1189.69,-683.91],[-1181.85,-682.16],[-1182.75,-679.31],[-1184.43,-677.21],[-1186.66,-676.23],[-1189.02,-675.43],[-1191.55,-675.61]],
    1500000572: [[-1252.55,-698.06],[-1249.18,-697.39],[-1250.43,-691.19],[-1253.8,-691.86]],
    1502279673: [[-1105.91,-667.25],[-1106.59,-664.25],[-1100.71,-662.93],[-1100.03,-665.92]],
    1502279674: [[-1115.05,-667.39],[-1110.2,-666.3],[-1109.69,-668.58],[-1114.54,-669.67]],
    1502279675: [[-1120.95,-666.82],[-1116.01,-665.68],[-1115.33,-668.58],[-1120.27,-669.72]],
    1502279676: [[-1209.88,-685.98],[-1210.55,-684.9],[-1210.08,-683.75],[-1208.8,-683.63],[-1208.09,-684.73],[-1208.59,-685.86]],
}
paths = {
    128846272: [[-449.43,103.28],[-447.13,102.7],[-446.06,102.77],[-445.51,103.34],[-444.82,104.88],[-444.3,105.71],[-443.26,106.39],[-442.04,106.53],[-441.2,106.49],[-440.26,106.15],[-439.24,106.22],[-438.6,106.61],[-438.43,107.27],[-438.63,107.99],[-439.13,108.89]],
    128846274: [[-439.13,108.89],[-440.54,109.81],[-441.42,110.98],[-441.64,112.94],[-442.07,115.09],[-442.78,115.73],[-443.44,116.33],[-444.25,117.04],[-445.04,118.27]],
    128846275: [[-445.04,118.27],[-444.75,118.9],[-443.98,119.42],[-443.03,120.36],[-442.36,121.09],[-441.96,121.57],[-441.55,122.54],[-440.88,123.64]],
    461490356: [[-441.89,49.82],[-439.31,53.52],[-435.82,57.41],[-430.89,61.77],[-422.44,68.03],[-416.36,73.24]],
    461490357: [[-441.89,49.82],[-444.07,47.99],[-444.54,46.79]],
    461490358: [[-448.99,17.86],[-455.1,16.5],[-455.78,16.48],[-456.42,17.03],[-462.73,37.57],[-464.67,43.96],[-467.33,50.41]],
    461490359: [[-462.73,37.57],[-459.25,37.72],[-457.2,38.08],[-455.26,39.02],[-454.13,40.39],[-453.17,42.8],[-452.78,35.3],[-450.15,27.43],[-448.76,25.07],[-448.99,17.86]],
    461490360: [[-454.11,52.53],[-453.15,47.23],[-453.1,45.01],[-453.17,42.8]],
    461490361: [[-463.13,78.27],[-458.48,78.49]],
    461490362: [[-445.04,118.27],[-446.35,119.26],[-448.37,120.15],[-451.84,120.17],[-452.84,122.3],[-452.41,123.8],[-443.12,136.01],[-443.17,144],[-444.81,153.25],[-449.17,163.09],[-450.74,164.49],[-451.76,166.53],[-450.52,167.71],[-446.32,169.91],[-444.7,168.68],[-444.16,167.07],[-443.09,167.28],[-441.47,168.25],[-440.01,169.22],[-437.54,169.16],[-435.87,168.25],[-434.63,166.31],[-434.06,162.81],[-433.82,160.24],[-433.98,158.9],[-434.13,157.56],[-435.18,156.18]],
    461490363: [[-435.18,156.18],[-435.45,153.97],[-434.83,151.68],[-434.47,150.05],[-433.89,149.03],[-433.52,148.32],[-432.94,147.44],[-432.36,146.6]],
    461490364: [[-432.36,146.6],[-431.62,146.19]],
    461490365: [[-431.62,146.19],[-433.44,139.23],[-434.57,136.11],[-436.4,132.31],[-439.56,125.43],[-440.34,124.18],[-440.88,123.64]],
    461490525: [[-443.17,144],[-441.45,147.1],[-441.15,148.38],[-441.58,152.99],[-442.6,158.23],[-443.46,163.01],[-444.16,167.07]],
    466255704: [[-435.82,57.41],[-434.91,62.69],[-434.87,65.54],[-436.95,66.98],[-439.12,69.81],[-440.15,71.94],[-440.66,73.95],[-439.19,74.16],[-437.54,74.52],[-436.3,75.29],[-435.24,76.11],[-433.5,78.25]],
    466255706: [[-451.89,73.63],[-452.58,69.06],[-453.47,62.82],[-454.04,59.27],[-454.55,56.28]],
    503291874: [[-421.37,82.32],[-425.46,81.35],[-429.57,80.14],[-431.5,79.36],[-433.5,78.25]],
    503291875: [[-434.39,90.7],[-431.33,91.99],[-428.26,93.21],[-426,93.28]],
    503291876: [[-434.87,65.54],[-434.18,65.01],[-432.89,63.98],[-430.89,61.77]],
    503291878: [[-437.56,77.79],[-439.19,79.84],[-440.26,80.83],[-441.59,81.42],[-443.79,82.05],[-445.91,82.03],[-447.67,81.42],[-449.25,80.13],[-450.67,78.71],[-451.14,77.5],[-451.4,76.26],[-451.89,73.63]],
    585267671: [[-439.35,118.01],[-440.01,119.07],[-440.5,120.55],[-440.88,123.64],[-441.58,125.63],[-442.17,129.29],[-443.12,136.01]],
    585267672: [[-435.55,205.17],[-435.41,204.21]],
    629543152: [[-422.35,131.59],[-422.8,133.26],[-423.76,136.02],[-424.61,138.12],[-425.51,141.59],[-426.47,145.62]],
    629545015: [[-426.47,145.62],[-431.62,146.19]],
    629551558: [[-431.62,146.19],[-430.5,147.95],[-429.52,149.32],[-429.78,152.39],[-429.69,154.35],[-430.3,159.47],[-430.55,161.56],[-432.34,177.22],[-433.28,188.05],[-433.88,196.93],[-435.41,204.21]],
    629571678: [[-382,148.98],[-384.09,148.6],[-393.51,143.4],[-399.55,140.22],[-405.1,136.68],[-406.77,135.25],[-410.89,132.91],[-416.91,129.12],[-423.44,124.15],[-430.36,118.67],[-439.32,111.64],[-440.84,110.53]],
    629575765: [[-440.84,110.53],[-449.13,104.34],[-449.4,103.82],[-449.43,103.28],[-449.92,102.68],[-462.9,95.37],[-468.36,92.75]],
    630675216: [[-416.36,73.24],[-414.16,71.14],[-412.97,70.01]],
    630744181: [[-449.13,15.15],[-449.07,16.28],[-448.99,17.86]],
    630745644: [[-449.43,103.28],[-449.2,102.1],[-448.99,100.68],[-448.74,99.18],[-452.79,99.88],[-454.35,99.6],[-455.95,98.74],[-459.42,96.88],[-464.1,94.24],[-465.7,92.15],[-466.24,90.73],[-463.13,78.27],[-459.06,65.83],[-458.01,62.16],[-456.34,58.97],[-454.55,56.28],[-453.08,54.67],[-451.97,53.44],[-450.58,52.57],[-448.85,51.89],[-445.77,50.9],[-441.89,49.82]],
    630745645: [[-416.36,73.24],[-416.29,73.92],[-416.37,74.7],[-416.54,75.46],[-416.87,76.49],[-417.74,78.09],[-421.37,82.32],[-428.26,93.21],[-430.29,94.8],[-431.89,95.7],[-434.6,96.58],[-436.58,97.18],[-440.57,98.1],[-448.74,99.18],[-450.56,84.23],[-451.34,78.71]],
    776675329: [[-471.02,92.24],[-470.37,92.36],[-468.36,92.75]],
    955137151: [[-452.84,122.3],[-454.49,121.47]],
    955137152: [[-433.98,158.9],[-430.3,159.47]],
    1014201428: [[-453.1,45.01],[-456.99,48.24],[-458.36,48.87],[-460.64,48.97],[-461.96,48.33],[-463.54,47.01],[-464.18,45.63],[-464.67,43.96]],
    1014201429: [[-437.56,77.79],[-437.26,76.55],[-437.54,74.52],[-438.27,71.13],[-439.12,69.81],[-441.69,68.15],[-444.25,67.48],[-446.13,67.83],[-448.85,69.49],[-451.89,73.63]],
    1014201430: [[-434.39,90.7],[-434.79,90.54]],
    1014201431: [[-450.67,78.71],[-450.45,77.93],[-450.3,77.09],[-449.98,75.27],[-449.21,74.31],[-448.21,73.94],[-446.97,73.88],[-440.66,73.95],[-439.02,75.24],[-437.93,76.68],[-437.56,77.79],[-436.81,80.09],[-436.08,82.79],[-434.79,90.54]],
    1014201432: [[-452.58,69.06],[-454.48,67.27],[-457.14,66.3],[-459.06,65.83]],
    1014201433: [[-458.48,78.49],[-454.34,78.72],[-451.34,78.71],[-450.67,78.71]],
    1100679391: [[-428.26,93.21],[-428.32,94.78],[-433.61,102.01],[-434.09,102.81],[-436.51,106.25],[-439.13,108.89]],
    1100679392: [[-456.99,48.24],[-454.11,52.53],[-453.08,54.67]],
    1100679393: [[-448.76,25.07],[-448.25,30.69],[-447.35,35.77],[-445.68,41.53],[-445.09,45.46],[-444.54,46.79]],
    1102738369: [[-464.19,37.49],[-462.73,37.57]],
    1433608222: [[-427.35,163.33],[-428.33,163.19],[-428.89,163.11]],
    1433608227: [[-435.41,204.21],[-433.12,204.41],[-431.92,204.51]],
}

WEST = OUT.with_name("san-pedro-west-2026.glb")
ZONES = {4,5,8,9,10,11,12,13,14,15}
sources = defaultdict(list)
masks = []
palette.update({
    "Cantera": ("e0cfc0",.01,.84,"cast"), "Cerezo": ("773e36",.08,.64,"tile"),
    "Pista": ("a14f48",.01,.85), "Cesped": ("367342",0,.94,"leaf"),
    "Grafito": ("343339",.12,.77), "Aluminio": ("d2d2d0",.42,.34),
    "Cubierta": ("cec5ac",.05,.8,"tile"), "Nogal": ("895632",.04,.6,"wood"),
})


def read_west():
    # Parse the actual manifest without importing West (which has build side effects).
    tree = ast.parse((HERE/"build_san_pedro_west_2026.py").read_text())
    manifest = next(t.value for t in tree.body if isinstance(t,ast.Assign)
                    and getattr(t.targets[0],"id",None)=="districts")
    ids = {i for v in manifest.values for i in ast.literal_eval(v)}
    bridge_ids = {i for t in ast.walk(tree) if isinstance(t,ast.keyword)
                  and t.arg=="osmWays" for i in ast.literal_eval(t.value)}
    with WEST.open("rb") as f:
        n = struct.unpack("<4sIII4s",f.read(20))[3]
        doc = json.loads(f.read(n))
    features = [f for node in doc["nodes"] for f in node["extras"]["features"]]
    assert ids == {f["osmId"] for f in features if "osmId" in f}
    assert bridge_ids == {i for f in features for i in f.get("osmWays",[])}
    bounds = {name:(lo,hi) for name,lo,hi,*_ in inspect(WEST)}
    print("West:",len(ids),"buildings,",len(bridge_ids),"bridge ways,",len(bounds),"mesh bounds")
    return ids|bridge_ids,bounds


def decode(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(path))
    return [o for o in bpy.data.objects if o not in before and o.type=="MESH"]


def mesh_tree(o):
    mat = o.matrix_world
    return BVHTree.FromPolygons([mat@v.co for v in o.data.vertices],
                                [tuple(p.vertices) for p in o.data.polygons], all_triangles=True)


def overlaps(lo,hi,a,b):
    return np.all(hi>=a) and np.all(b>=lo)


def verify():
    # West groups may contain separate buildings hundreds of meters apart.
    # Use AABBs for broad phase only, then test decoded triangles including skirts.
    own = {n:(lo,hi) for n,lo,hi,*_ in inspect(OUT)}
    pairs = [(n,m) for n,bb in own.items() for m,bb2 in west_bounds.items() if overlaps(*bb,*bb2)]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    west = {o.name:o for o in decode(WEST)}
    local = {o.name:o for o in decode(OUT)}
    assert set(own)==set(local) and set(west)==set(west_bounds)
    collisions = []
    for m in sorted(set(m for _,m in pairs)):
        tree = mesh_tree(west[m])
        for n,w in pairs:
            if w==m:
                hits = tree.overlap(mesh_tree(local[n]))
                if hits:
                    collisions.append((n,m,len(hits)))
    print("West broad-phase pairs",len(pairs),"decoded triangle collisions",collisions,flush=True)
    assert not collisions
    with OUT.open("rb") as f:
        size = struct.unpack("<4sIII4s",f.read(20))[3]
        doc = json.loads(f.read(size))
    assert DRACO in doc["extensionsRequired"]
    assert all(DRACO in p["extensions"] for mesh in doc["meshes"] for p in mesh["primitives"])
    assert len(masks)<=10
    assert not any(overlaps(np.array([m["minX"],m["minZ"]]),np.array([m["maxX"],m["maxZ"]]),
                            lo[::2],hi[::2]) for m in masks for lo,hi in west_bounds.values())
    print("Verified",len(doc["meshes"]),"Draco meshes and",len(masks),"masks",flush=True)
    MASKS.write_text(json.dumps({"masks":masks},ensure_ascii=False,indent=2)+"\n")


def mean(p):
    return tuple(sum(a)/len(p) for a in zip(*p))


def mask(name,p,y,pad=.36):
    x,z = zip(*p)
    masks.append(dict(name=name,minX=round(min(x)-pad,3),maxX=round(max(x)+pad,3),
                      minZ=round(min(z)-pad,3),maxZ=round(max(z)+pad,3),groundY=round(y,3)))


def frame(o,u):
    a,b = unit(u)
    return lambda x,z:(o[0]+x*a-z*b,o[1]+x*b+z*a)


def box(f,x,z,w,d,y,h,m,roof=None):
    bar(f(x-w/2,z),f(x+w/2,z),y,h,d,m,True,roof)


def extrude(b):
    global group
    key = b["osmId"]
    group = f"Z{b['zone']:02d} · {key}"
    sources[group].append(dict(osmId=key,name=b["name"],zone=b["zone"],
                               basis="context",groundY=b["groundY"]))
    y = b["groundY"]
    assert abs(grade(b["centerXZ"])-y)<.012
    p = ccw(b["footprintXZ"])
    h = b["heightM"]/5
    wallmat = rng.choice(["Limestone","Putty","Concrete","Porcelain"])
    glass = rng.choice([DARK,TEAL,SILVER,"ShopGlass"])
    solid(p,y-2.5,2.5,"Basalt",base=True)
    floors = max(1,round(h/.78))
    for a,d in edges(p):
        if length(a,d)<.51 or key==752869013:
            wall(a,d,y,h,wallmat)
            continue
        u,v = mix(a,d,.065),mix(a,d,.935)
        for i in range(floors):
            dy = h/floors
            t = y+dy*i
            wall(a,d,t,dy*.22,wallmat)
            wall(a,u,t+.22*dy,.61*dy,wallmat)
            pane(u,v,t+.22*dy,.61*dy,glass,lights=.19)
            wall(v,d,t+.22*dy,.61*dy,wallmat)
            wall(a,d,t+.83*dy,.17*dy,wallmat)
    cap(p,y+h,"Gravel")
    r,c = roof_center(p)
    if r>.46:
        block(c,r*1.24,r*.78,y+h,.17,"Louvers","Silver")
        for sign in [-1,1]:
            solid(circle(add(c,(sign*.31*r,0)),.21*r,12),y+h+.17,.022,"Graphite","Fan")


CASCO = "Plaza Juárez · Casco Urbano"
ESTOA = "Estoa · UDEM"
BOS = "Parque Bosques del Valle"
CLO = "Parque Clouthier"


def reference(name,zone,urls,**metadata):
    sources[group].append(dict(name=name,zone=zone,references=urls,
                          basis="photo reference, estimated geometry",**metadata))


def lantern(p,y):
    solid(circle(p,.041,6),y,.82,"Iron")
    solid(circle(p,.088,6),y+.82,.16,"PromenadeLight")
    solid(circle(p,.106,6),y+.98,.035,"Iron")


def plaza():
    global group
    group = CASCO
    reference(CASCO,12,["https://sanpedro.gob.mx/patrimonio-plaza-juarez",
                        "https://mx.pinterest.com/pin/542683823820392061/"],
              osmWays=[346573355,346573349])
    square = ways[346573355]
    c = mean(ways[346573349])
    y = grade(c)+.09
    f = frame(c,(1,.39))
    solid(square,y-2.59,2.59,"Putty","Walk")
    # Planted quadrants, radial paths, clipped border shrubs and shaded benches.
    for i in (-1,1):
        for j in (-1,1):
            q = [f(i*x,j*z) for x,z in [(1.1,2.2),(2.2,1.1),(6.2,1.1),(6.2,6.9),(1.1,6.9)]]
            solid(q,y,.083,"Limestone","Lawn")
            for a,b in edges(q):
                bar(a,b,y+.08,.16,.19,"Hedge")
            for x,z in [(2.3,3.8),(4.7,2.1),(5.3,5.7),(2.8,6.1)]:
                oak(f(i*x,j*z),y+.06,rng.uniform(2.1,2.93))
            for z in (2.7,5.9):
                box(f,i*.81,j*z,.18,.72,y,.13,"Iron","Cedar")
            lantern(f(1.57*i,1.57*j),y)
            lantern(f(6.9*i,6.8*j),y)
    solid(circle(c,.91,8),y,.08,"Limestone")
    solid(circle(c,.74,8),y+.08,.29,"Brick")
    solid(circle(c,.79,8),y+.37,.058,"Porcelain")
    for i in range(4):
        box(f,0,-1.04+.09*i,.6,.14,y,.102*(i+1),"Limestone")
    ring = [polar(c,.69,(i+.5)*tau/8) for i in range(8)]
    for a,b in edges(ring):
        solid(circle(a,.026,6),y+.42,.81,"Iron")
        if mix(a,b,.5)[1]>c[1]-.6:
            bar(a,b,y+.63,.022,.024,"Iron")
            for i in range(1,6):
                block(mix(a,b,i/6),.017,.017,y+.42,.21,"Iron")
        beam(xyz(a,y+.93),xyz(mix(a,b,.48),y+1.2),.019,"Iron")
        beam(xyz(b,y+.93),xyz(mix(a,b,.52),y+1.2),.019,"Iron")
    solid(circle(c,.896,16),y+1.19,.058,"Copper",base=True)
    for a,b in edges(circle(c,.896,16)):
        u,v = mix(c,a,.48),mix(c,b,.48)
        face("Graphite",[xyz(b,y+1.245),xyz(a,y+1.245),xyz(u,y+1.51),xyz(v,y+1.51)])
        face("Graphite",[xyz(v,y+1.51),xyz(u,y+1.51),xyz(c,y+1.58)])
        beam(xyz(a,y+1.25),xyz(u,y+1.52),.013,"Iron")
    solid(circle(c,.029,8),y+1.57,.23,"Iron")

    # West edge of the plaza. Deep open portico, three ribbon windows,
    # pilasters, projecting central balcony, flag and a recessed ground floor.
    reference("Presidencia Municipal",12,
              ["https://www.milenio.com/politica/dan-reves-amparo-laura-lozano-ex-secretaria-administracion-san-pedro"],
              osmId=346573352)
    p = ways[346573352]
    t = grade(mean(p))+.15
    f = frame(mix(p[1],p[2],.5),sub(p[2],p[1]))
    solid(p,t-2.65,2.65,"Basalt","Granite")
    for i in range(4):
        box(f,0,-.46+i*.13,7.58,.14,t-.24,.06*(i+1),"Granite")
    box(f,0,2.86,7.56,2.75,t,.94,"Putty")
    pane(f(-3.72,1.48),f(3.72,1.48),t,.85,DARK)
    for x in (-3.65,-1.2,1.2,3.65):
        box(f,x,.31,.122,.15,t,.95,"Porcelain")
        box(f,x,.1,.114,.28,t+.92,1.29,"Porcelain")
    box(f,0,2.13,7.59,4.26,t+.94,.48,"Porcelain")
    box(f,0,2.16,7.59,4.2,t+1.42,.32,DARK)
    for x in (-2.43,0,2.43):
        pane(f(x-1.14,.046),f(x+1.14,.046),t+1.42,.32,SILVER,10)
    box(f,0,2.13,7.59,4.26,t+1.74,.34,"Porcelain","Gravel")
    box(f,0,-.19,2.32,.41,t+.96,.39,"Porcelain")
    box(f,0,-.12,2.3,.27,t+1.74,.2,"Porcelain")
    box(f,0,-.406,.18,.03,t+1.048,.204,"Graphite")
    rim(p,t+2.08,.096,.073,"Porcelain")
    for i,m in enumerate(["Brick","Porcelain","Hedge"]):
        box(f,(i-1)*.47,.42,.47,.04,t+2.12,.17,m)

    # Liberty Street, south of the plaza. T-plan, dark square relief panels
    # between tall white cheeks and a timber screen of five double doors.
    reference("Parroquia de Nuestra Señora de Guadalupe",12,
              ["https://sanpedro.gob.mx/patrimonio-parroquia-guadalupe",
               "https://www.minube.net/place/parroquia-de-nuestra-senora-de-guadalupe-a3621296"],osmId=550773580)
    p = ways[550773580]
    t = grade(mean(p))+.12
    f = frame(mix(p[2],p[3],.5),sub(p[3],p[2]))
    solid(p,t-2.62,2.62,"Basalt","Walk")
    solid(p,t,1.84,"Porcelain","Concrete")
    box(f,0,2.49,2.84,4.98,t+1.84,.73,"Porcelain","Limestone")
    for i in range(5):
        x = (i-2)*.486
        box(f,x,-.022,.476,.073,t,.59,"Nogal" if i in (0,4) else "Shadow")
        for j in (-1,1):
            box(f,x+.221*j,-.07,.033,.09,t,.6,"Cedar")
    box(f,0,-.02,2.46,.1,t+.59,1.98,"Cerezo")
    for i in range(14):
        for j in range(11):
            if rng.random()<.39:
                box(f,(i-6.5)*.174,-.077,.172,.023,t+.6+j*.178,.177,rng.choice(["Copper","Cerezo","Brick"]))
    for s in (-1,1):
        box(f,1.323*s,-.047,.207,.25,t,2.72,"Porcelain")
        for j in range(6):
            box(f,1.423*s,.48+j*.746,.094,.112,t,2.37,"Porcelain")
    for j in range(2):
        for i in range(10):
            box(f,-.15-i*.083,-.105,.057,.018,t+1.02+j*.097,rng.uniform(.041,.085),BRONZE)
    box(f,0,2.5,2.71,4.94,t+2.57,.042,"Putty","Concrete")
    for i in range(3):
        box(f,0,-.345+.092*i,2.83,.112,t-.13,.045*(i+1),"Putty")
    # Raised folded planes above the transept.
    tail = [p[0],p[5],p[6],p[7]]
    for a,b in edges(ccw(tail)):
        face("Limestone",[xyz(b,t+1.84),xyz(a,t+1.84),xyz(mean(tail),t+2.39)])
    mask(CASCO,square+ways[346573352],y-.09,.49)
    mask("Parroquia de Guadalupe",p,t-.12,.4)


def estoa():
    global group
    group = ESTOA
    reference(ESTOA,13,["https://www.mchap.co/mchap-2022-projects/estoa%2C-university-of-monterrey",
                       "https://japan-architect.co.jp/shop/architecture-and-urbanism/au-202402/",
                       "https://the-bac.edu/news-index/mexican-architect-tatiana-bilbao-to-receive-honorary-doctorate-at-boston-architectural-colleges-2024-commencement"],
              placement="Aerial estimate, no identified OSM way",centerXZ=[-1358.2,-328.7])
    # Esri World Imagery z18, x57947 y111725/6. Two separate clusters
    # beside José Calderón, aligned to the 38-degree campus grid north of CRGS.
    deck = [(-1369,-335),(-1359,-347),(-1348,-339),(-1351,-317),
            (-1356,-314),(-1366,-322)]
    y = grade(mean(deck))+.16
    solid(deck,y-2.66,2.66,"Concrete","Walk")
    mask(ESTOA,deck,y-.16,.6)
    for c,rows in [((-1358.22,-336.55),[".223.","33233","23443","33332",".23.."]),
                   ((-1358.46,-320.84),[".22.","2332","2323",".12."])]:
        n = len(rows[0])
        for j,row in enumerate(rows):
            for i,ch in enumerate(row):
                if ch==".": continue
                f = frame(frame(c,(.794,.608))((i-(n-1)/2)*2.54,(j-(len(rows)-1)/2)*2.54),(.794,.608))
                top = int(ch)*.92+.21
                box(f,0,0,2.09,2.09,y,top-.15,"Soffit")
                for k in range(4):
                    a,b = [(1,0),(0,1),(-1,0),(0,-1)][k]
                    if 0<=i+a<n and 0<=j+b<len(rows) and rows[j+b][i+a]>=ch: continue
                    g = frame(f(0,0),sub(f(-b,a),f(0,0)))
                    for sign in (-1,1):
                        box(g,sign*1.167,-1.14,.2,.23,y,top,"Cantera")
                    for floor in range(int(ch)):
                        t = y+floor*.92
                        if floor and (i*3+j+floor+k)%3==0:
                            box(g,0,-1.143,2.15,.226,t,.93,"Cantera")
                        else:
                            pane(g(-1.08,-1.06),g(1.08,-1.06),t,.776,DARK,7,lights=.11)
                            box(g,0,-1.137,2.16,.26,t+.776,.144,"Cantera")
                            if floor and (i+k)%2:
                                box(g,0,-1.22,2.16,.075,t,.21,"Cantera")
                box(f,0,0,2.536,2.536,y+top-.21,.21,"Cantera",
                    "Meadow" if (i+j)%5==0 else "Cubierta")
                rim([f(-1.226,-1.226),f(1.226,-1.226),f(1.226,1.226),f(-1.226,1.226)],
                    y+top,.119,.078,"Cantera")
                if (i+2*j)%4==0:
                    box(f,0,0,.86,.64,y+top,.24,"Louvers","Silver")
    # Garden screen and fine diagonal steel trellises span the paseo.
    for i in range(4):
        a,b = (-1365.6+i*2.8,-330+i*.94),(-1366.8+i*2.8,-327.6+i*.94)
        bar(a,b,y,.13,1.43,"Concrete",roof="Hedge")
        oak(mix(a,b,.5),y+.12,1.15)
        e = add(b,(1.28,.58))
        for q in [a,b,e]:
            block(q,.064,.064,y,1.25,"Porcelain")
        for u,v in ((a,b),(b,e)):
            bar(u,v,y+1.22,.071,.089,"Porcelain",True)
        for k in range(5):
            u = mix(a,b,(k+.5)/5)
            solid(circle(u,.39,8),y+.13,.097,"Hedge")
    for q in [(-1353.12,-330.74),(-1353.49,-328.93),(-1354.06,-326.66),
              (-1367.51,-333.52),(-1366.61,-330.51),(-1355.59,-316.76)]:
        oak(q,y,1.37)
    for i in range(8):
        bar((-1352.9+i*.18,-330),(-1353.2+i*.18,-325.75),y,.06+.053*i,.181,"Limestone")


def turf(p):
    # Bisect long edges identically on both faces, including the DEM breaks.
    def triangle(a,b,c):
        _,a,b,c = max((length(a,b),a,b,c),(length(b,c),b,c,a),(length(c,a),c,a,b))
        if length(a,b)>2.2:
            d = mix(a,b,.5)
            triangle(a,d,c)
            triangle(d,b,c)
        else:
            face("Lawn",[xyz(q,grade(q)+.058) for q in ccw([a,b,c])[::-1]])
    for tri in geometry.tessellate_polygon([[Vector(q) for q in p]]):
        triangle(*(p[i] for i in tri))


def ribbon(line,w,m,dy=.101):
    # Follow grade at short intervals to keep paths off the grass.
    pts = []
    for a,b in zip(line,line[1:]):
        n = int(length(a,b)/1.15)+1
        pts.extend(mix(a,b,i/n) for i in range(n))
    pts.append(line[-1])
    pairs = []
    for i,q in enumerate(pts):
        v = mul(right(pts[max(i-1,0)],pts[min(i+1,len(pts)-1)]),w*.5)
        pairs.append([xyz(p,grade(p)+dy) for p in (sub(q,v),add(q,v))])
    for (a,b),(c,d) in zip(pairs,pairs[1:]):
        face(m,[a,b,d,c])


def scatter(p,count,blocked,size):
    xx,zz = zip(*p)
    placed = []
    for _ in range(count*25):
        q = (rng.uniform(min(xx),max(xx)),rng.uniform(min(zz),max(zz)))
        if not inside(q,p) or clearance(q,p)<.79 or blocked(q):
            continue
        if any(length(q,a)<1.32 for a in placed):
            continue
        placed.append(q)
        oak(q,grade(q)+.023,rng.uniform(.67,1.19)*size)
        if len(placed)==count:
            break


def canopy(c,u,w,d,y):
    f = frame(c,u)
    for i in (-1,1):
        for j in (-1,1):
            box(f,i*w*.44,j*d*.42,.055,.055,y-.14,1.01,"Graphite")
    box(f,0,0,w,d,y+.865,.069,"Aluminio")
    for i in range(11):
        box(f,(i-5)*w/11,0,.023,d,y+.934,.018,"Silver")


def bosques():
    global group
    group = BOS
    reference(BOS,8,["https://sanpedro.gob.mx/superparques-bosques",
                     "https://sanpedro.gob.mx/parque-bosques-del-valle-arbolado",
                     "https://blog.sanpedro.gob.mx/2021/06/15/tiene-san-pedro-nuevo-bosque-en-bosques-del-valle/"],
              osmRelation=20397331,osmWays=BOSQUES)
    for k in BOSQUES:
        turf(ways[k])
    lines = []
    for k,line in paths.items():
        if k in (128846272,128846274,128846275):
            continue
        for a,b in zip(line,line[1:]):
            if any(inside(mix(a,b,.5),ways[t]) for t in BOSQUES):
                ribbon([a,b],.56,"Gravel")
                lines.append([a,b])
    # Curving footbridge crossing the road between the park's south parcels.
    line = paths[128846272]+paths[128846274][1:]+paths[128846275][1:]
    for i,(a,b) in enumerate(zip(line,line[1:])):
        def top(q,index):
            return grade(q)+.14+1.14*sin(pi*index/(len(line)-1))
        h,t = top(a,i),top(b,i+1)
        v = mul(right(a,b),.4)
        face("Walk",[xyz(sub(a,v),h),xyz(add(a,v),h),xyz(add(b,v),t),xyz(sub(b,v),t)])
        for sign in (-1,1):
            u,w = add(a,mul(v,sign)),add(b,mul(v,sign))
            beam(xyz(u,h-.034),xyz(w,t-.034),.074,"Concrete")
            beam(xyz(u,h),xyz(u,h+.23),.018,"Iron")
            beam(xyz(u,h+.23),xyz(w,t+.23),.02,"Iron")
        if i%5==0:
            solid(circle(a,.107,8),grade(a),h-grade(a),"Concrete")

    c = (-444.12,74.51)
    y = grade(c)+.18
    solid(circle(c,1.64),y-.49,.49,"Concrete","Walk")
    for i in range(5):
        r = 2.48+1.065*i
        t = y+.146*i
        arc = [polar(c,r,j*pi/36+.14) for j in range(34)]
        for a,b in zip(arc,arc[1:]):
            bar(a,b,t-.86,.86,1.056,"Concrete",roof="Meadow")
            bar(a,b,t,.09,.134,"Limestone")
    mask("Anfiteatro · Bosques",circle(c,7.16),y-.18)
    sport = (-430.4,85.4)
    t = grade(sport)+.17
    solid(circle(sport,2.8),t-.58,.58,"Putty","Gravel")
    canopy(sport,(.8,.6),3.5,2.13,t)
    for i in range(5):
        a = add(sport,(-1+i*.4,0))
        block(a,.051,.051,t,.49,"Iron")
        if i:
            bar(add(a,(-.4,0)),a,t+.47,.036,.034,"Iron")
    mask("Deportivo · Bosques",circle(sport,2.83),t-.17)
    def blocked(q):
        return (length(q,c)<7.91 or length(q,sport)<3.14 or
                any(clearance(q,s)<.52 for s in lines if length(s[0],q)<length(*s)+.6))
    for k,count in zip(BOSQUES,[52,196,132]):
        scatter(ways[k],count,blocked,2.21)


def pitch(p,basketball):
    p = ccw(p)
    a,b = max(edges(p),key=lambda e:length(*e))
    f = frame(mean(p),sub(b,a))
    w,d = length(a,b),abs(cross(sub(mean(p),a),unit(sub(b,a))))*2
    y = grade(mean(p))+.19
    solid(p,y-.66,.66,"Concrete","Silver" if basketball else "Cesped")
    if basketball:
        for sign in (-1,1):
            pts = [f(sign*w*(.5-.248*sin(t*pi/24)),.484*d*cos(t*pi/24)) for t in range(25)]
            cap(pts,y+.009,"Grafito")
        for sign in (-1,1):
            solid(circle(f(sign*w*.16,sign*d*.29),.161*d,16),y,.01,"Basalt")
    white = "Porcelain"
    lines = [f(i*w*.47,j*d*.46) for i,j in [(-1,-1),(1,-1),(1,1),(-1,1)]]
    rim(lines,y+.014,.012,.029,white)
    bar(f(0,-.46*d),f(0,.46*d),y+.014,.012,.029,white)
    rim(circle(f(0,0),d*.153,28),y+.014,.012,.029,white)
    for sign in (-1,1):
        x = w*.47*sign
        for j in [-1,1]:
            bar(f(x,j*d*.26),f(x*.666,j*d*.26),y+.014,.012,.027,white)
        bar(f(x*.666,d*.26),f(x*.666,-d*.26),y+.014,.012,.029,white)
        if basketball:
            box(f,x,0,.044,.054,y,.72,"Iron")
            box(f,x-.135*sign,0,.034,.336,y+.56,.209,white)
            rim(circle(f(x-.2*sign,0),.074,12),y+.593,.019,.022,"Brick")
        else:
            for j in [-1,1]:
                box(f,x,j*.58,.037,.038,y,.449,white)
            box(f,x,0,.039,1.202,y+.436,.037,white)
    if not basketball and w>14:
        for j in (-1,1):
            for i in range(-4,5):
                box(f,i*w*.121,j*d*.49,.026,.026,y,.94,"Graphite")
            box(f,0,j*d*.49,w,.024,y+.89,.026,"Graphite")
        canopy(f(0,-d*.58),sub(b,a),w*.74,.96,y)


def clouthier():
    global group
    group = CLO
    reference(CLO,14,["https://www.usgbc.org/projects/san-pedro-garza-garcia",
                       "https://elporvenir.mx/local/abre-parque-clouthier-con-festival-deportivo/659805",
                       "https://www.cronica.com.mx/estados/campo-futbol-arca-nuevo-leon-modelo-sostenibilidad-recreacion.html"],
              osmRelation=20457201,osmWays=CLOUTHIER)
    hoops = [469773357,1500000572,1502279674,1502279675,621789421,621789422]
    soccer = [469773356,1502279673,621789425,550773585,621789426]
    diamonds = [469773363,1500000571]
    fields = [ways[k] for k in hoops+soccer+diamonds]
    for k in hoops+soccer:
        pitch(ways[k],k in hoops)
    for k in diamonds:
        p = ways[k]
        y = grade(mean(p))+.17
        solid(p,y-.39,.39,"Concrete","Cesped")
        a = p[3] if k==469773363 else p[1]
        c = mix(a,mean(p),.61)
        solid(circle(c,1.93,24),y,.02,"Gravel")
        rim([polar(c,1.41,i*pi/2+.19) for i in range(4)],y+.02,.012,.054,"Porcelain")
    for k in [621789427,1502279676]:
        p = ways[k]
        canopy(mean(p),(1,.21),1.81,1.46,grade(mean(p))+.12)
    # Trace both sides of the promenades by scanning each disconnected
    # parcel perpendicular to the avenue. Keep the red track off the courts.
    for k in CLOUTHIER:
        p = ways[k]
        turf(p)
        start,end = min(x for x,z in p),max(x for x,z in p)
        line = []
        for x in np.arange(start+.6,end-.6,.68):
            zz = sorted(a[1]+(x-a[0])*(b[1]-a[1])/(b[0]-a[0])
                        for a,b in edges(p) if (a[0]>x)!=(b[0]>x))
            if len(zz)<2 or zz[-1]-zz[0]<1.85:
                continue
            delta = min(1.3,(zz[-1]-zz[0])*.19)
            line.append([(x,zz[0]+delta+.19*sin(x)),(x,zz[-1]-delta+.23*sin(x))])
        loop = [a for a,b in line]+[b for a,b in reversed(line)]+[line[0][0]]
        ribbon(loop,.716,"Walk",.097)
        ribbon(loop,.568,"Pista",.114)
        for q in loop[::18]:
            if not any(inside(q,s) or clearance(q,s)<.7 for s in fields):
                lantern(add(q,(0,.47)),grade(q)+.05)
        def blocked(q):
            return any(length(a,q)<.68 for a in loop) or any(
                inside(q,s) or clearance(q,s)<1.0 for s in fields)
        scatter(p,int((end-start)*.94),blocked,1.69)
    for name,keys in [("Canchas poniente",[469773356,469773357,1500000572]),
                      ("Diamantes",diamonds),("Deportivo central",[1502279674,1502279675,1502279673]),
                      ("Baloncesto",[621789421,621789422]),("Fútbol oriente",[621789425,550773585,621789426])]:
        p = [q for k in keys for q in ways[k]]
        mask(name+" · Clouthier",p,grade(mean(p)),.61)


def heroes():
    plaza()
    estoa()
    bosques()
    clouthier()


def previews():
    # Render the serialized asset, not the source mesh. Stage and lighting
    # never enter the export. Blender's city probe supplies window reflections.
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    bpy.ops.import_scene.gltf(filepath=str(OUT))
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 5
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
    # site's pre-skirt grade. Park stages below follow the DEM.
    buildings_in_scene = [o for o in scene.objects if o.type=="MESH"]
    assert len(buildings_in_scene)==len(sources)
    stone = bpy.data.materials.new("Maqueta")
    if not stone.node_tree:
        stone.use_nodes = True
    coating = stone.node_tree.nodes.get("Principled BSDF")
    coating.inputs["Roughness"].default_value = .91

    bpy.ops.object.camera_add()
    camera = bpy.context.object
    scene.camera = camera
    camera.data.type = "ORTHO"
    camera.data.clip_end = 1200
    coating.inputs["Base Color"].default_value = (.29,.31,.26,1)
    out = HERE/"preview_casco_poniente_day.png"
    w,h,gap = 820,540,6
    sheet = np.full((3*h+2*gap,2*w+gap,3),243,dtype=np.uint8)
    scene.render.resolution_x,scene.render.resolution_y = w,h
    scene.render.filepath = str(out)
    views = [
        (CASCO,(-964,-351),.9,(.91,.41,1.21),42),
        (ESTOA,(-1358,-330),1.32,(-1,.14,.79),39),
        (CASCO,mean(ways[346573352]),.93,(1,-.07,.39),11.4),
        (CASCO,(-966.92,-340.58),1.25,(.71,1,.34),9.3),
        (BOS,(-443,77),.6,(.39,.9,.87),53),
        (CLO,(-1244,-693),.54,(.46,-1,1.33),39),
    ]
    for index,(name,c,rise,direction,scale) in enumerate(views):
        for obj in buildings_in_scene:
            obj.hide_render = obj.name!=name
        # Temporary, terrain-conforming matte. Never exported.
        mesh = bpy.data.meshes.new("Suelo")
        pts,tris = [],[]
        for j in range(81):
            for i in range(81):
                x,z = add(c,((i-40)*scale/19,(j-40)*scale/19))
                height = grade((x,z))
                if name==CASCO:
                    # Follow the two mask elevations with a short slope on Libertad.
                    q = (x+966.17)*(-.38)+(z+341.925)*.925
                    height = 1.256+(2.116-1.256)*min(1,max(0,(q+2.1)/1.74))
                if name==ESTOA:
                    height = grade(c)
                pts.append((x,-z,height-.022))
                if i and j:
                    a = j*81+i
                    tris.extend([(a-82,a,a-81),(a-82,a-1,a)])
        mesh.from_pydata(pts,[],tris)
        floor = bpy.data.objects.new("Suelo",mesh)
        scene.collection.objects.link(floor)
        mesh.materials.append(stone)
        target = Vector((c[0],-c[1],grade(c)+rise))
        camera.data.ortho_scale = scale
        camera.location = target+Vector(direction).normalized()*180
        camera.rotation_euler = (-Vector(direction)).to_track_quat("-Z","Y").to_euler()
        bpy.ops.render.render(write_still=True)
        frame = bpy.data.images.load(str(out),check_existing=False)
        values = np.empty(w*h*4,dtype=np.float32)
        frame.pixels.foreach_get(values)
        y,x = (index//2)*(h+gap),(index%2)*(w+gap)
        sheet[y:y+h,x:x+w] = np.uint8(np.clip(values.reshape(h,w,4)[::-1,:,:3]*255+.5,0,255))
        bpy.data.images.remove(frame)
        bpy.data.objects.remove(floor,do_unlink=True)
    out.write_bytes(png(sheet))
    print("Rendered",out,flush=True)


def main():
    global west_bounds,context
    occupied,west_bounds = read_west()
    context = [b for key,b in buildings.items() if b["zone"] in ZONES and key not in occupied]
    assert len(context)==len(set(b["osmId"] for b in context))
    assert not occupied.intersection(ways)
    print("Context count",len(context),flush=True)
    for b in context:
        extrude(b)
    heroes()
    for s in parts.values():
        s.vertices = np.asarray(s.vertices,dtype="<f4")
        assert np.all(np.isfinite(s.vertices))
        s.ids.clear()
    export()
    verify()
    if "--no-previews" not in sys.argv:
        previews()


if __name__=="__main__":
    try:
        main()
    except Exception:
        import traceback
        traceback.print_exc()
        sys.exit(1)
