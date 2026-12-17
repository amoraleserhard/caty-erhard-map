"""Blender 5.2 perimeter builder. All geometry uses glTF east/up/south units.
Run blender --background --python scripts/build_perimeter_2026.py [-- --no-previews].
Shared surface, material and foliage routines adapted from build_surrounding_landmarks_2026.
"""
from collections import defaultdict
from math import cos, sin, pi, hypot, radians, atan2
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
OUT = HERE.parent / "public/models/skyline-2026-perimeter.glb"
survey = json.loads((HERE / "perimeter_2026_footprints.json").read_text())
dem = json.loads((HERE / "sierra_dem_grid.json").read_text())
assert survey["scaleMetersPerUnit"] == dem["metersPerUnit"] == 5
assert survey["origin"] == [dem["originLat"],dem["originLon"]]
H = np.array(dem["heightsUnits"])
X0,Z0 = dem["xMinUnits"],dem["zMinUnits"]
STEP = (dem["xMaxUnits"]-X0)/(dem["nx"]-1)
zones = [(-62,16,-15,60),(-56,-22,58,102),(-2,10,36,58),(32,76,-22,5)]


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
SAQ = "FacadeGlass_Saqqara"
WARM = "WindowGlow_Warm"
# Base colors in sRGB. Reflection, texture and opacity are encoded in the GLB
# so untreated glTF viewers have the same finishes as the scene.
palette = {
    SAQ: ("99bbcc",.52,.085,"wall"), WARM: ("b29b77",.23,.21,"lit"),
    "Copper": ("654d3f",.58,.31), "Clay": ("a35d42",.03,.72,"wood"),
    DARK: ("547182", .49, .085, "wall"), TEAL: ("77a4ad", .5, .08, "wall"),
    SILVER: ("8dabb2", .53, .09, "wall"), "TerraceGlass": ("68818a", .34, .1, "wall"),
    "ShopGlass": ("988775", .26, .1, "wall"), "Glass_Balustrade": ("95afb3", .32, .1),
    GLOW: ("998872", .24, .19, "lit"), WATER: ("328784", .22, .09),
    "Basalt": ("494541", .05, .73), "Shadow": ("282e30", .17, .46),
    "Limestone": ("d8d0bf", .01, .68), "Porcelain": ("ede9df", .04, .44),
    "Putty": ("c2b8ab", .03, .62), "Travertine": ("c6b69d", .01, .76, "tile"),
    "Walk": ("e3d6bf", .01, .73, "tile"), "Gravel": ("a8a196", .09, .74, "tile"),
    "Silver": ("bcc4c4", .64, .29), "Pewter": ("728086", .62, .3),
    "Graphite": ("35414b", .55, .3), "Bronze": ("967255", .52, .33),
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
                     y+h*(j+.2)/rows,h*f/rows,rng.choice((GLOW,GLOW,WARM)))


def export():
    # Core glTF 2.0 only. The model needs neither a Draco decoder nor
    # EXT_meshopt_compression. Positions have full world-space precision.
    doc = {"asset":{"version":"2.0","generator":"San Pedro perimeter / Blender"},
           "scene":0,"scenes":[{"nodes":[]}],"nodes":[],"meshes":[],
           "materials":[],"accessors":[],"bufferViews":[],"textures":[],"images":[]}
    data = bytearray()

    def view(raw,target=None):
        spec = {"buffer":0,"byteOffset":len(data),"byteLength":len(raw)}
        if target:
            spec["target"] = target
        data.extend(raw)
        data.extend(b"\0"*(-len(data)%4))
        doc["bufferViews"].append(spec)
        return len(doc["bufferViews"])-1

    def accessor(arr,kind,code,position=False):
        s = {"bufferView":view(arr.tobytes(),34963 if kind=="SCALAR" else 34962),
             "componentType":code,"count":len(arr),"type":kind}
        if position:
            s.update(min=arr.min(axis=0).tolist(),max=arr.max(axis=0).tolist())
        if code==5121:
            s["normalized"] = True
        doc["accessors"].append(s)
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
        rail = name=="Glass_Balustrade"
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
    for label in dict.fromkeys(g for g,m in parts):
        prims,pts = [],[]
        for (cluster,m),s in parts.items():
            if label != cluster:
                continue
            verts = np.array(s.vertices,dtype="<f4")
            pts.append(verts[:,:3])
            attrs = {"POSITION":accessor(verts[:,:3],"VEC3",5126,True),
                     "NORMAL":accessor(verts[:,3:6],"VEC3",5126)}
            if len(palette[m])>3:
                attrs["TEXCOORD_0"] = accessor(verts[:,6:8],"VEC2",5126)
            if m in ("Oak","OakSpray"):
                attrs["COLOR_0"] = accessor(verts[:,8:].astype("u1"),"VEC4",5121)
            assert len(verts)<65535
            prims.append({"attributes":attrs,"material":materials[m],
                          "indices":accessor(np.array(s.indices,"<u2"),"SCALAR",5123)})
        v = np.concatenate(pts)
        print(label,len(v),"vertices",v.min(axis=0),v.max(axis=0),flush=True)
        x,z = v[:,0],v[:,2]
        for l,r,t,b in zones:
            assert x.max()<l or x.min()>r or z.max()<t or z.min()>b, (label,l,r,t,b)
        idx = len(doc["meshes"])
        doc["meshes"].append({"name":label,"primitives":prims})
        doc["nodes"].append({"name":label,"mesh":idx})
        doc["scenes"][0]["nodes"].append(idx)
    doc["buffers"] = [{"byteLength":len(data)}]
    meta = json.dumps(doc,separators=(",",":")).encode()
    meta += b" "*(-len(meta)%4)
    glb = (struct.pack("<4sIII4s",b"glTF",2,28+len(meta)+len(data),len(meta),b"JSON")
           + meta + struct.pack("<I4s",len(data),b"BIN\0")+data)
    print(OUT,len(glb),"bytes",sum(len(s.indices)//3 for s in parts.values()),"triangles",flush=True)
    assert len(glb)<4_500_000
    OUT.write_bytes(glb)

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


def scaled(poly,c,f):
    return [mix(c,a,f) for a in poly]


def lobby(p,y,depth,reach):
    plinth = offset(p,reach)
    solid(plinth,y-depth,depth+.16,"Basalt","Walk")
    for a,b in edges(p):
        pane(a,b,y+.16,1.26,"ShopGlass",lights=.21)
        if length(a,b)>2:
            for i in (.06,.94):
                block(mix(a,b,i),.15,.15,y+.16,1.26,"Travertine")
            n = mul(right(a,b),reach*.72)
            planter(add(mix(a,b,.07),n),add(mix(a,b,.39),n),y+.16,.27)
    solid(offset(p,reach*.55),y+1.42,.15,"Limestone","Gravel",True)
    # Low clipped planting along the broadest lobby frontages.
    for a,b in sorted(edges(p),key=lambda ab:length(*ab),reverse=True)[:3]:
        n = mul(right(a,b),reach*.72)
        for u in (.11,.23,.35):
            crown(add(mix(a,b,u),n),y+.46,.2,.14)


def rooftop(p,c,y):
    cap(p,y,"Gravel")
    ledge(p,y,.12,.055,"Silver")
    plant_room(c,1.58,1.17,y+.006)


def helipad(c,y):
    solid(circle(c,1.19,32),y,.068,"Pewter","Graphite")
    for (a,b),(d,e) in zip(edges(circle(c,1.07,32)),edges(circle(c,1.02,32))):
        horizontal(a,b,e,d,y+.07,"Limestone")
    for x in (-.31,.31):
        block(add(c,(x,0)),.085,.99,y+.07,.009,"Limestone")
    block(c,.62,.09,y+.07,.009,"Limestone")


def midrise(b,p,c,y):
    n = b["levels"]
    trio = n in (19,23)
    glass = TEAL if n in (13,20,23) else SILVER if n in (14,18) else DARK
    stone = "Travertine" if n in (12,19,23) else "Limestone"
    lobby(p,y,2.5,.79)
    start = y+1.57
    h = .76 if n in (18,19,23) else .84
    top = start+h*(n-2)
    for i,(a,d) in enumerate(edges(p)):
        w = length(a,d)
        if (n==13 and w<1 and i%2) or (n==20 and w<4 and i%2==0):
            wall(a,d,start,top-start,stone)
            continue
        pane(a,d,start,top-start,glass,rows=n-2,lights=.115)
        normal = right(a,d)
        count = max(1,round(w/(.84 if trio else 1.37)))
        for k in range(count):
            t = (k+.5)/count
            center = mix(a,d,t)
            fin = trio or n==13 or k%3
            bar(center,add(center,mul(normal,.31 if trio else .18)),start,top-start,
                .061 if fin else .23,"Copper" if fin else stone)
        if w>2:
            bar(a,mix(a,d,.085),start,top-start,.28,stone)
    for j in range(1,n-1):
        if trio or n==18 or j%3==0 or j==n-2:
            ledge(p,start+h*j-.108,.108,.32 if trio or n==18 else .19,stone,"Putty",True)
    rooftop(p,c,top)
    if trio:
        helipad(add(c,(2.31,.62) if n==23 else (2.37,-1.14)),top+.012)
        for side in (-1,1):
            bar(add(c,(-1.25,side*.75)),add(c,(1.25,side*.75)),top,.81,.093,"Louvers")
    elif n in (14,20):
        block(c,2.25,1.52,top+.68,.11,"Silver")


def brace(a,b,y,t,w):
    # A diagonal aluminum extrusion in the vertical plane of each facet.
    normal = right(a,b)
    tangent = unit(sub(b,a))
    s = hypot(t-y,length(a,b))
    u = mul(tangent,w*(t-y)/s*.5)
    v = w*length(a,b)/s*.5
    rim = [xyz(sub(a,u),y+v),xyz(sub(b,u),t+v),xyz(add(b,u),t-v),xyz(add(a,u),y-v)]
    outer = [xyz(add((x,z),mul(normal,.065)),h) for x,h,z in rim]
    face("Porcelain",outer)
    for (l,r),(i,j) in zip(edges(rim),edges(outer)):
        face("Silver",[l,r,j,i])


def saqqara(p,c,y):
    lobby(p,y,2.5,1.04)
    # Three faceted wings share the surveyed, deeply indented core.
    for a,b in edges(p):
        pane(a,b,y+1.57,.85,SAQ)
    solid(offset(p,.39),y+2.42,.14,"Travertine","Walk",True)
    for a,b in edges(offset(p,.235)):
        if length(a,b)>2:
            planter(mix(a,b,.09),mix(a,b,.91),y+2.56,.24)
    step = (33-2.56)/36
    for j in range(9):
        f = 1-.055*max(0,j-5)
        q = scaled(p,c,f)
        lo = y+2.56+j*4*step
        garden = j in (2,5,8)
        skin = offset(q,-.28) if garden else q
        for (a,b),(d,e) in zip(edges(skin),edges(offset(q,.127))):
            pane(a,b,lo,4*step,SAQ,rows=4,lights=.126)
            w = length(d,e)
            if w>1.95:
                midpoint = mix(d,e,.5)
                brace(d,midpoint,lo+2*step,lo,.087)
                brace(midpoint,e,lo,lo+2*step,.087)
                brace(d,midpoint,lo+2*step,lo+4*step,.087)
                brace(midpoint,e,lo+4*step,lo+2*step,.087)
                if garden:
                    planter(mix(d,e,.13),mix(d,e,.87),lo+.015,.23)
                    crown(mix(d,e,.49),lo+.38,.39,.22)
            elif w<1.22:
                bar(d,e,lo,4*step,.085,"Limestone")
            else:
                bar(d,mix(d,e,.083),lo,4*step,.122,"Silver")
        for k in (1,2,3):
            ledge(skin,lo+k*step-.045,.045,.066,"Silver")
        solid(offset(q,.205),lo+4*step-.126,.126,"Limestone","Walk",True)
    # Parapet and vents at the top of the last setback.
    for a,b in edges(q):
        bar(a,b,y+33,.058,.053,"Silver")
    for x in (-.46,.46):
        condenser(add(c,(x,.24)),.31,y+33)


def prism(c,w,d,cut,angle):
    a,b = w/2,d/2
    return [add(c,(x*cos(angle)-z*sin(angle),x*sin(angle)+z*cos(angle)))
            for x,z in [(-a+cut,-b),(a-cut,-b),(a,-b+cut),(a,b-cut),
                        (a-cut,b),(-a+cut,b),(-a,b-cut),(-a,-b+cut)]]


def horizon(name,c,height,levels,w,d,angle,tiers,glass):
    global group
    group = name
    y = grade(c)
    p = prism(c,w,d,min(w,d)*.16,angle)
    lobby(p,y,4,1.24)
    last = 2
    pitch = (height-2.17)/(levels-2)
    for i,(end,f,dx) in enumerate(tiers):
        q = scaled(p,c,f)
        q = [add(a,(dx,0)) for a in q]
        lo = y+1.57+(last-2)*pitch
        h = (end-last)*pitch
        for k,(a,b) in enumerate(edges(q)):
            pane(a,b,lo,h,glass if k%2==0 else DARK,rows=end-last,lights=.069)
            bar(a,mix(a,b,.053),lo,h,.145,"Graphite" if name=="KOI" else "Silver")
            if k%2==0 and name in ("KOI","Helicon","Malva"):
                for u in (.33,.67):
                    bar(mix(a,b,u),mix(a,b,u+.021),lo,h,.112,"Pewter")
        for j in range(5,end-last,5):
            ledge(q,lo+j*pitch-.067,.067,.105,"Pewter")
        solid(offset(q,.084),lo+h-.125,.125,"Silver","Gravel")
        last = end
    for a,b in edges(q):
        wall(a,b,y+height-.6,.42,"Louvers")
        wall(a,b,y+height-.18,.105,WARM)
    solid(q,y+height-.075,.075,"Graphite","Pewter")



def clubhouse(c):
    y = grade(c)
    block(c,17,8,y-2.5,2.74,"Travertine","Walk")
    for x,z,w,d,h in [(0,-.7,6.5,4.5,2.35),(-5.86,0,5.15,5.1,1.42),(5.86,0,5.15,5.1,1.42)]:
        o = add(c,(x,z))
        p = [add(o,(i*w/2,j*d/2)) for i,j in [(-1,-1),(1,-1),(1,1),(-1,1)]]
        for a,b in edges(p):
            pane(a,b,y+.24,h,"ShopGlass",rows=2 if x==0 else 1,lights=.37)
            for i in range(5):
                block(add(mix(a,b,i/5),mul(right(a,b),.32)),.145,.145,y+.24,h,"Limestone")
        eaves = offset(p,.56)
        top = y+.24+h
        solid(eaves,top,.13,"Cedar",base=True)
        ridge = [add(o,(i*(w*.28),0)) for i in (-1,1)]
        for i,(a,b) in enumerate(edges(eaves)):
            line = [[0,1],[1],[1,0],[0]][i]
            face("Clay",[xyz(b,top+.13),xyz(a,top+.13)]+[xyz(ridge[k],top+1.12) for k in line])
    for i in range(4):
        block(add(c,(0,3.84+.24*i)),5.36,.25,y-.69,.93-.075*i,"Walk")
    for i in (-1,1):
        planter(add(c,(i*3.1,3.48)),add(c,(i*7.9,3.48)),y+.24,.49)


def grove(a,b,count):
    for i in range(count):
        p = add(mix(a,b,(i+.5)/count),(rng.uniform(-.81,.81),rng.uniform(-.93,.93)))
        y,h = grade(p)-.23,rng.uniform(1.78,3.16)
        if i%3:
            oak(p,y,h)
        else:
            branch(xyz(p,y),xyz(p,y+h),.034*h)
            for j in range(4):
                crown(polar(p,.071*h,j*2.4),y+h*(.45+j*.17),h*(.24-.036*j),.21*h)


for b in survey["osmTowers"]:
    group = b["name"] or f'Margáin {b["levels"]}F · {b["id"]}'
    c = tuple(b["center"])
    p = ccw(list(map(tuple,b["footprint"])))
    if b["name"]=="Saqqara":
        saqqara(p,c,grade(c))
    else:
        midrise(b,p,c,grade(c))

horizon("KOI",(584,73.3),55.8,67,9.5,7.7,-.43,[(33,1,0),(49,.89,.41),(60,.76,.92),(67,.58,1.38)],SILVER)
horizon("Metropolitan III",(520,-16),46.6,56,8.6,6.4,.22,[(43,1,0),(52,.9,-.35),(56,.76,-.67)],TEAL)
horizon("Metropolitan II",(506,-22),36.2,44,8,6.1,.22,[(38,1,0),(44,.85,.48)],SILVER)
horizon("Safi",(528,-4),28,35,9,5.7,.22,[(29,1,0),(35,.82,-.65)],DARK)
horizon("Helicon",(365.3,75.6),30,36,8.3,5.4,-.31,[(27,1,0),(36,.87,.41)],TEAL)
horizon("Magma",(289,4.4),24,29,8,6.7,.45,[(24,1,0),(29,.77,0)],DARK)
horizon("Malva",(626.2,168.9),36,43,8,7.5,-.19,[(32,1,0),(39,.9,.34),(43,.73,.85)],SILVER)
group = "Club Campestre"
clubhouse((124.4,66.7))
grove((111,61),(113,74),5)
grove((134,59),(139,73),5)
group = "Fairway · Equus"
grove((34,10),(77,11),16)
group = "Fairway · Roble"
grove((21,15),(24,51),12)
export()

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
    scene.view_settings.exposure = -.48
    world = bpy.data.worlds.new("San Pedro daylight")
    scene.world = world
    if not world.node_tree:
        world.use_nodes = True
    nodes = world.node_tree.nodes
    env = nodes.new("ShaderNodeTexEnvironment")
    env.image = bpy.data.images.load(str(Path(bpy.utils.system_resource("DATAFILES")) / "studiolights/world/city.exr"))
    world.node_tree.links.new(env.outputs[0],nodes["Background"].inputs[0])
    nodes["Background"].inputs[1].default_value = .38
    bpy.ops.object.light_add(type="SUN",location=(-30,18,45))
    sun = bpy.context.object
    sun.rotation_euler = Vector((.68,-.49,-.94)).to_track_quat("-Z","Y").to_euler()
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
    # Contact sheet of local views avoids changing geographic distances to
    # squeeze the 3.8 km wide asset into a single camera frame.
    panels = [
        (0,466,780,1034,(97,56,14),(.54,-1,.41),40),
        (786,910,1214,590,(50,66,7),(.43,-1,.47),50),
        (786,466,600,438,(124,-67,1),(.42,-1,.53),33),
        (1392,466,608,438,(584,-73,22),(-.58,-1,.32),91),
        (0,0,650,460,(518,15,19),(-.29,-1,.32),84),
        (656,0,673,460,(-99,18,4),(-.17,-1,.52),43),
        (1335,0,665,460,(15,28,5),(.6,-1,.51),21),
    ]
    for mode in ("day","evening"):
        if mode=="evening":
            nodes["Background"].inputs[1].default_value = .105
            sun.data.energy = .42
            sun.data.color = (.41,.54,1)
            for m,power in [(GLOW,2.15),(WARM,4.2)]:
                shader = bpy.data.materials[m].node_tree.nodes.get("Principled BSDF")
                shader.inputs["Emission Color"].default_value = (1,.53,.192,1)
                shader.inputs["Emission Strength"].default_value = power
        out = HERE/f"preview_perimeter_v8_{mode}.png"
        sheet = np.full((1500,2000,4),.045,dtype=np.float32)
        sheet[:,:,3] = 1
        for x,y,w,h,target,direction,scale in panels:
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


if "--no-previews" not in sys.argv:
    previews()
