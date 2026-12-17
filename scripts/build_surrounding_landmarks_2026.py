"""Build and photograph the three Ricardo Margáin / Punto Central context groups.
Run with blender --background --python scripts/build_surrounding_landmarks_2026.py
Use -- --no-previews to export only. Coordinates throughout are glTF X, Y, Z.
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
OUT = HERE.parent / "public/models/corridor-landmarks-2026.glb"
gis = json.loads((HERE / "san_pedro_gis.json").read_text())
assert gis["metersPerUnit"] == 5
osm = {b["id"]: b for b in gis["buildings"]}
rng = Random(20261215)
tau = 2*pi
GLOW = "ContextWindowGlow"
DARK, TEAL, SILVER = ("FacadeGlass_" + n for n in ("Dark", "Teal", "Silver"))
WATER = "Water_Pool_Park"
COURT, TWINS, EQUUS = "Punto Central · Parque", "Margáin · Gemelas", "Equus · Campestre"
group = COURT

# Base colors in sRGB. Reflection, texture and opacity are encoded in the GLB
# so untreated glTF viewers have the same finishes as the scene.
palette = {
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
def shape(b): return ccw(list(map(tuple,b["polygon"])))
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
    if m==GLOW:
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
                     y+h*(j+.2)/rows,h*f/rows,GLOW)


def export():
    # Core glTF 2.0 only. The model needs neither a Draco decoder nor
    # EXT_meshopt_compression. Positions have full world-space precision.
    doc = {"asset":{"version":"2.0","generator":"Margáin context / Blender"},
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
    for label in (COURT,TWINS,EQUUS):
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
        if label==COURT:
            assert v[:,2].min()>=73.2
        if label==TWINS:
            assert v[:,0].min()>=-1.2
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
    assert len(glb)<=4_000_000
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
    for k in range(7):
        t = k*tau/7+o[0]*.89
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


def round_plan(p):
    # Round the arc vertices and retain the flat ends of each glass sail.
    out = []
    for i,b in enumerate(p):
        a,c = p[i-1],p[(i+1)%len(p)]
        u,v = unit(sub(b,a)),unit(sub(c,b))
        dot = u[0]*v[0]+u[1]*v[1]
        if dot<.49 or dot>.998:
            out.append(b)
            continue
        s,e = mix(b,a,.38),mix(b,c,.38)
        for t in (0,.5,1):
            out.append(mix(mix(s,b,t),mix(b,e,t),t))
    return out


def merge(a,b):
    # OSM building parts share an exact polyline. Cancel paired half-edges
    # so the lower curtain wall never doubles up along the party wall.
    pairs = set(edges(a))|set(edges(b))
    boundary = {u:v for u,v in pairs if (v,u) not in pairs}
    p = [min(boundary)]
    while boundary:
        p.append(boundary.pop(p[-1]))
    assert p[0]==p[-1]
    return p[:-1]


def offices(p,y,top,n,glass,twins=False,upper=False):
    # Floor-zero lobby glass sits behind a real canopy. Recess one story
    # behind the transfer slab and carry the mullion lines through to the roof.
    step = (top-y)/n
    sky = round(n*.61) if not twins and not upper else -2
    breaks = [0,n] if upper else ([0,1,n] if twins else [0,1,sky,sky+1,n])
    for lo,hi in zip(breaks,breaks[1:]):
        cut = lo==sky
        lobby = lo==0 and not upper
        q = offset(p,-.123 if cut else -.065) if cut or lobby else p
        for a,b in edges(q):
            nb = max(1,round(length(a,b)/(.335 if twins else .38)))
            pane(a,b,y+lo*step,(hi-lo)*step,
                 "ShopGlass" if lobby else DARK if cut else glass,nb,hi-lo,
                 .23 if lobby else .093 if twins else .067)
            if cut:
                for k in range(0,nb,3):
                    f = mix(a,b,(k+.3)/nb)
                    block(f,.062,.062,y+lo*step,step,"Silver")
            if twins and not lobby:
                # Full-height glazing bars with side returns at every other joint.
                d = mul(right(a,b),.038)
                for k in range(0,nb,2):
                    bar(add(mix(a,b,k/nb),d),add(mix(a,b,(k+.081)/nb),d),
                        y+lo*step,step*(hi-lo),.08,"Graphite")
    for level in range(1,n+1):
        transfer = level in (sky,sky+1) or (level==1 and not upper)
        belt = level==n or transfer
        mat = "Pewter" if twins else "Silver"
        ledge(p,y+step*level-(.114 if belt else .039),.114 if belt else .039,
              .107 if belt else .052 if twins else .077,mat if belt or not twins else "Graphite",
              underside=belt)
        if transfer:
            ledge(p,y+step*level-.043,.043,-.15,"Graphite")
    cap(p,top,"Gravel")


def roofline(p,y,twins=False):
    for a,b in edges(p):
        wall(a,b,y,.32,"Louvers" if twins else "Pewter")
        wall(b,a,y,.32,"Graphite")
    ledge(p,y+.32,.045,.053,"Silver")
    ledge(p,y+.32,.045,-.072,"Silver")


def twin(ident):
    b = osm[ident]
    p = offset(shape(b),.1)
    y = b["groundY"]
    top = y+b["heightUnits"]+.2
    solid(p,y-2.8,2.87,"Basalt")
    offices(p,y+.07,top,b["levels"],DARK,True)
    roofline(p,top,True)
    x,_,z = b["center"]
    plant_room((x-.5,z),3.73,1.68,top)
    for j in range(3):
        block((x+1.85,z-.7+j*.7),.58,.52,top,.29,"Louvers","Pewter")
    # The pair face each other across the drop-off drive.
    a,b = max(edges(p),key=lambda ab:length(*ab) if abs(ab[0][1]-ab[1][1])<.35
              and ((ab[0][1]>z)==(ident==579403476)) else 0)
    normal = right(a,b)
    for f in (.31,.42,.58,.69):
        bar(mix(a,b,f),add(mix(a,b,f),mul(normal,.17)),y,.89,.079,"Silver")
    def entrance(s,d): return add(mix(a,b,s),mul(normal,d))
    bar(entrance(.255,.395),entrance(.745,.395),y+.82,.078,.85,"Pewter",True)
    bar(entrance(.22,.475),entrance(.78,.475),y-2.8,2.91,.985,"Basalt",roof="Travertine")
    for s in (.32,.68):
        block(entrance(s,.736),.054,.054,y+.11,.71,"Bronze")
    for s in (.1,.79):
        planter(entrance(s,.2),entrance(s+.11,.2),y,.29)


def equus(main,wing,room):
    b = osm[main]
    p = shape(b)
    g = b["groundY"]
    top = g+b["heightUnits"]+.2
    if wing:
        w = osm[wing]
        footprint = merge(p,shape(w))
        count = w["levels"]
        split = w["groundY"]+w["heightUnits"]+.2
    else:
        footprint,count,split = p,b["levels"],top
    shell = offset(round_plan(footprint),.118)
    solid(shell,g-2.8,2.8,"Basalt")
    offices(shell,g,split,count,TEAL if main!=579403440 else SILVER)
    if wing:
        upper = offset(round_plan(p),.108)
        offices(upper,split,top,b["levels"]-count,TEAL,upper=True)
        # The lower sail terminates in a narrow aluminum coping.
        ledge(shell,split+.003,.066,.061,"Silver")
    else:
        upper = shell
    roofline(upper,top)
    plant_room(*room,top)
    c,w,d = room
    for j in (-1,1):
        block(add(c,(j*.34*w,-.72*d)),w*.19,d*.27,top,.27,"Louvers","Silver")


def podium():
    b = osm[579403444]
    y = b["groundY"]
    roof = y+b["heightUnits"]+.2
    p = offset(shape(b),.1)
    solid(p,y-2.8,2.8,"Basalt")
    for a,c in edges(p):
        pane(a,c,y,roof-y,"ShopGlass",rows=2,lights=.09)
        count = max(1,round(length(a,c)/1.32))
        for j in range(count):
            block(mix(a,c,j/count),.12,.12,y,roof-y,"Limestone")
    ledge(p,y+.89,.12,.088,"Putty")
    ledge(p,roof-.21,.21,.13,"Limestone",underside=True)
    cap(p,roof,"Travertine")
    for a,c in [((34.8,-12.5),(35.18,.96)),((35.2,1.05),(45.9,.25)),
                ((49.6,-1.48),(72.44,-3.08)),((72.42,-3.51),(72.06,-10.62)),
                ((40.9,-9.92),(46.25,-7.55)),((65.57,-15.91),(66.22,-8.47))]:
        planter(a,c,roof,.57)
        n = round(length(a,c)/2.74)
        for j in range(n):
            oak(mix(a,c,(j+.52)/n),roof+.2,rng.uniform(1.03,1.68))
    for x,z in [(37.18,-10.54),(37.42,-6.08),(37.88,-1.96),(51.68,-4.02),
                (64.8,-5.07),(68.7,-5.5),(69.2,-8.19)]:
        block((x,z),1.84,1.99,roof,.074,"Lawn")
        oak((x,z),roof+.07,1.55)
        bar((x-1,z+1.15),(x+1,z+1.15),roof,.098,.18,"Bronze")

# The recorded center is the vertex average of an open horseshoe, biased by
# the southern gate. Fit the courtyard to the actual inner survey instead.
ring = osm[434056238]
survey = list(map(tuple,ring["polygon"]))
court_points = survey[23:30]+survey[32:]+survey[:1]
A = np.array([[2*x,2*z,1] for x,z in court_points])
cx,cz,_ = np.linalg.lstsq(A,(A[:,:2]**2).sum(axis=1)/4,rcond=None)[0]
center = (float(cx),float(cz))
ground = ring["groundY"]
deck = ground+.2
angle0 = atan2(*sub(survey[23],center)[::-1])
angle1 = atan2(*sub(survey[0],center)[::-1])+tau


def arc(r,a,b,n=8):
    return [polar(center,r,a+(b-a)*j/n) for j in range(n+1)]


def sweep(ri,ro,a,b,y,h,m,top=None,n=12):
    inner,outer = arc(ri,a,b,n),arc(ro,a,b,n)
    for i in range(n):
        p,q,r,s = inner[i],outer[i],outer[i+1],inner[i+1]
        wall(q,r,y,h,m)
        if ri:
            wall(s,p,y,h,m)
            horizontal(p,q,r,s,y+h,top or m)
        else:
            face(top or m,[xyz(v,y+h) for v in (p,r,q)])
    if b-a<tau-.0001:
        wall(inner[0],outer[0],y,h,m)
        wall(outer[-1],inner[-1],y,h,m)


def park():
    # Preserve the two surveyed entry spurs and the notch at the service
    # court underneath the independently rotated residential bays.
    solid(offset(shape(ring),.1),ground-2.8,2.986,"Basalt","Walk")
    solid(circle(center,8.68,80),ground-2.8,2.994,"Basalt","Travertine")
    # Narrow concentric inlays and interrupted garden beds divide the radial
    # paving. The largest break lines up with the southwest arrival court.
    for ri,ro,m in [(6.81,7.62,"Walk"),(6.64,6.73,"Putty"),(1.86,2.46,"Walk"),
                    (2.49,2.55,"Putty"),(4.72,5.15,"Walk")]:
        sweep(ri,ro,0,tau,deck,.013,m,n=72)
    for i,(a,b) in enumerate([(2,63),(70,133),(157,211),(218,287),(296,354)]):
        a,b = radians(a),radians(b)
        sweep(2.62,4.65,a,b,deck,.056,"Putty","Meadow" if i%2 else "Lawn")
        sweep(5.21,6.52,a-.05,b-.05,deck,.089,"Limestone","Lawn")
        sweep(6.19,6.47,a+.035,b-.18,deck+.089,.15,"Hedge")
        sweep(5.17,5.36,a+.055,a+.38,deck+.09,.084,"Bronze",n=5)
        for j in range(4):
            p = polar(center,rng.uniform(5.54,6.15),a+(b-a)*(j+.31)/4)
            oak(p,deck+.085,rng.uniform(1.39,2.23))
        for j in range(2):
            p = polar(center,rng.uniform(3.23,4.18),a+(b-a)*(.17+.53*j))
            oak(p,deck+.055,rng.uniform(1.06,1.59))
        for j in range(2):
            a0 = a+.16+j*.36
            sweep(2.61,2.76,a0,a0+.26,deck+.055,.087,"Bronze",n=4)
    sweep(0,1.88,0,tau,deck,.108,"Limestone","Walk",56)
    sweep(0,1.735,0,tau,deck+.109,.013,WATER,n=56)
    sweep(1.735,1.787,0,tau,deck+.109,.04,"Basalt",n=56)
    # Stepping stones and a low weir in the reflecting pool.
    for i in range(6):
        block(add(center,(-1.05+i*.42,.85)),.375,.526,deck+.123,.05,"Limestone")
    sweep(.42,.51,0,tau,deck+.123,.069,"Pewter",n=32)
    # Small tables and paired chairs only on the wider restaurant bays.
    for i in (1,2,5,6,7,10,12,14,15,17,18):
        t = angle0+(angle1-angle0)*(i+.75)/20
        for dt in (-.036,.036):
            p = polar(center,7.037,t+dt)
            block(p,.059,.059,deck+.013,.128,"Graphite")
            solid(circle(p,.127,8),deck+.141,.024,"Bronze","Walk")
            for side in (-1,1):
                c = polar(p,.19,t+dt+side*pi/2)
                a,b = polar(c,-.067,t),polar(c,.067,t)
                bar(a,b,deck+.013,.089,.124,"Bronze")
                d = mul(right(a,b),-.052*side)
                bar(add(a,d),add(b,d),deck+.102,.092,.025,"Bronze")
    # The original southwest notch is an open pedestrian approach.
    a,b = polar(center,7.05,radians(147)),polar(center,12.85,radians(147))
    bar(a,b,deck-.039,.053,3.27,"Walk")
    for j in (-1,1):
        v = mul(right(a,b),1.51*j)
        planter(add(mix(a,b,.28),v),add(b,v),deck+.014,.31)
        for k in (.45,.8):
            oak(add(mix(a,b,k),v),deck+.21,1.47)


def railing(a,b,y,h=.214):
    wall(a,b,y,h,"Glass_Balustrade")
    wall(a,b,y+h,.021,"Pewter")
    v = mul(right(a,b),-.022)
    horizontal(a,b,add(b,v),add(a,v),y+h+.001,"Silver")


def ring_block(i,a,b,ra,rb,levels):
    def point(t,r):
        return mix(polar(center,r if isinstance(r,(int,float)) else r[0],a),
                   polar(center,r if isinstance(r,(int,float)) else r[1],b),t)
    def lot(x,z,inner,outer):
        return [point(x,inner),point(x,outer),point(z,outer),point(z,inner)]
    def fronts(p):
        return [(p[1],p[2]),(p[3],p[0])]
    def outer(d):
        return ra+d,rb+d

    base = lot(0,1,7.93,outer(-.32))
    solid(base,ground-2.8,3,"Basalt","Travertine")
    # Double-height retail arcade with two glazed tiers, brass piers and
    # a deep cantilever whose underside is visible from the inner lawn.
    for side,(u,v) in enumerate(fronts(base)):
        pane(u,v,deck,1.57,"ShopGlass",rows=2,lights=.34 if side else .17)
        normal = right(u,v)
        depth = .283 if min(u[1],v[1])<74.65 else .47
        p,q = add(u,mul(normal,depth)),add(v,mul(normal,depth))
        bar(p,q,deck+.708,.061,.45,"Bronze",True)
        wall(u,v,deck+.768,.055,"Pewter")
        for f in (.035,.5):
            s = mix(p,q,f)
            bar(s,add(s,mul(normal,-.19)),deck,1.57,.11,"Limestone")
        for k in range(1,6):
            s = mix(u,v,k/6)
            bar(s,add(s,mul(normal,.029)),deck,1.57,.029,"Bronze")
    for j in (0,2):
        wall(base[j],base[j+1],deck,1.57,"Basalt")
    step = .751
    for level in range(2,levels):
        y = deck+1.57+(level-2)*step
        # Alternate projecting and recessed loggias, with deeper penthouse
        # setbacks. Small changes in angle avoid a continuous drum silhouette.
        key = (i+level//2)%4
        setback = .31 if level==levels-1 else 0
        inside = 7.14+[.03,.27,.14,.0][key]+setback
        out = outer([.08,-.19,-.04,.11][key]-setback)
        slab = lot(.002,.998,inside,out)
        solid(slab,y,.102,"Porcelain","Limestone",True)
        body = lot(.012,.988,7.85+setback,outer(-.59-setback))
        for j in (0,2):
            wall(body[j],body[j+1],y+.102,step-.102,"Putty")
        for side,((u,v),(s,t)) in enumerate(zip(fronts(body),fronts(slab))):
            pane(u,v,y+.102,step-.102,"TerraceGlass",lights=.137)
            # Narrow, full-depth party walls throw a real shadow into each
            # recess. A staggered porcelain or cedar blade shields one bay.
            pier = (key+side)%2
            e,f = (.016,.069) if pier else (.925,.984)
            if key==2:
                e,f = .38,.445
            back = mix(u,v,(e+f)*.5)
            front = mix(s,t,(e+f)*.5)
            bar(front,back,y+.102,step-.099,length(u,v)*(f-e),"Limestone")
            if (i+side+level)%3:
                e,f = (.073,.31) if pier else (.707,.92)
                m = "Cedar" if (i+level)%5<2 else "Porcelain"
                d = mul(right(u,v),.092)
                wall(add(mix(u,v,e),d),add(mix(u,v,f),d),y+.102,step-.102,m)
            so = mul(right(s,t),-.051)
            railing(add(mix(s,t,.015),so),add(mix(s,t,.985),so),y+.102)
            if (level*3+i+side)%5==0:
                d = mul(right(s,t),-.176)
                planter(add(mix(s,t,.365),d),add(mix(s,t,.693),d),y+.102,.2)
        if i in (0,19) or level>=min(heights[i-1],heights[(i+1)%20]):
            for j in (0,2):
                s,t = body[j],body[j+1]
                pane(add(s,mul(right(s,t),.016)),add(t,mul(right(s,t),.016)),
                     y+.114,step-.132,"TerraceGlass",lights=.08)
                railing(slab[j],slab[j+1],y+.102)
    y = deck+1.57+(levels-2)*step
    roof = lot(.002,.998,7.38,outer(-.13))
    solid(roof,y,.123,"Porcelain","Gravel",True)
    y += .123
    for s,t in fronts(roof):
        bar(s,t,y,.162,.065,"Limestone")
        d = mul(right(s,t),-.32)
        planter(add(mix(s,t,.092),d),add(mix(s,t,.923),d),y,.395)
    solid(lot(.105,.897,8.04,outer(-.813)),y,.027,"Lawn" if i%3==0 else "Walk")
    # Occupied terraces have timber shade fins, the alternate bays contain
    # recessed louvred service enclosures and condensers.
    if i%3!=1:
        for f in (.18,.82):
            for r in (8.36,9.92):
                block(point(f,r),.055,.055,y+.027,.462,"Bronze")
            bar(point(f,8.26),point(f,10.02),y+.47,.054,.066,"Bronze")
        for j in range(9):
            r = 8.27+j*.219
            bar(point(.13,r),point(.87,r),y+.524,.05,.086,"Bronze")
    else:
        solid(lot(.13,.82,8.61,10.12),y+.027,.417,"Louvers","Limestone")
        for f in (.33,.62):
            condenser(point(f,9.31),.237,y+.444)
    if i%2==0:
        oak(point(.57,10.53),y+.027,.861)
    # Rooftop garden clusters, seat walls and fine brass parapet caps.
    for j in range(4):
        f = .16+j*.218
        s = point(f,outer(-.482))
        crown(s,y+.25,.23+.056*sin(i+j),.134)
    if i%3!=1:
        for r in (8.59,9.69):
            bar(point(.264,r),point(.723,r),y+.027,.111,.174,"Putty",roof="Limestone")
        bar(point(.32,9.14),point(.663,9.14),y+.027,.136,.274,"Bronze")
    for u,v in fronts(roof):
        bar(u,v,y+.162,.014,.073,"Pewter")


heights = [9,9,10,10,11,11,10,9,9,10,11,11,10,9,9,8,8,7,7,8]


def punto():
    park()
    # Sample the outer OSM boundary along the radial modules. Constrain only
    # the north approach and the narrow service spur beside the east wing.
    def boundary(angle):
        ray = (cos(angle),sin(angle))
        hits = []
        for a,b in edges(survey):
            seg = sub(b,a)
            det = cross(ray,seg)
            if abs(det)<1e-8:
                continue
            d = cross(sub(a,center),seg)/det
            f = cross(sub(a,center),ray)/det
            if 0<=f<=1 and d>0:
                hits.append(d)
        r = max(11.61,min(13.28,max(hits,default=12.25)))+.29
        if ray[1]<-.8:
            r = min(r,(center[1]-73.42)/-ray[1])
        return r
    angles = np.linspace(angle0,angle1,21).tolist()
    radii = [boundary(a) for a in angles]
    print("Punto Central court",center,"angle limits",angle0,angle1,flush=True)
    for i,n in enumerate(heights):
        ring_block(i,angles[i],angles[i+1],radii[i],radii[i+1],n)
    # Canopies of the east porte-cochère and southwest arrival gallery
    # follow the two straight extensions of the cadastral outline.
    for a,b,d in [(survey[11],survey[12],2.76),(survey[1],mix(survey[1],survey[2],.37),1.56)]:
        normal = unit(sub(center,mix(a,b,.5)))
        for f in (.07,.93):
            block(add(mix(a,b,f),mul(normal,.14)),.088,.088,deck-.014,.931,"Bronze")
        p = [a,b,add(b,mul(normal,d)),add(a,mul(normal,d))]
        solid(p,deck+.917,.095,"Limestone","Putty",True)
        for j in range(7):
            u = add(a,mul(normal,.064+j*d/7))
            v = add(b,mul(normal,.064+j*d/7))
            bar(u,v,deck+1.012,.04,.076,"Bronze")

def previews():
    # Render the serialized asset, not the source mesh. Stage and lighting
    # never enter the export. Blender's city probe supplies window reflections.
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    bpy.ops.import_scene.gltf(filepath=str(OUT))
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 14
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
    bpy.ops.mesh.primitive_plane_add(size=1200,location=(0,0,-.57))
    floor = bpy.context.object
    stone = bpy.data.materials.new("Preview stage")
    if not stone.node_tree:
        stone.use_nodes = True
    stone.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (.179,.19,.185,1)
    floor.data.materials.append(stone)
    # A sloped studio ground meets the different GIS datums.
    floor.rotation_euler[1] = .021
    floor.location.z = .62
    bpy.ops.object.camera_add()
    camera = bpy.context.object
    scene.camera = camera

    def render(name,target,direction,scale,width,height):
        camera.data.type = "ORTHO"
        camera.data.ortho_scale = scale
        camera.data.clip_end = 1500
        camera.location = Vector(target)+Vector(direction).normalized()*220
        camera.rotation_euler = (-Vector(direction)).to_track_quat("-Z","Y").to_euler()
        scene.render.resolution_x,scene.render.resolution_y = width,height
        scene.render.filepath = str(HERE/("preview_landmarks_v6_"+name+".png"))
        bpy.ops.render.render(write_still=True)
    render("punto_central",(center[0],-center[1],5.04),(-.72,-.59,.91),36.5,1600,1300)
    # More sky fill for the charcoal and low-e curtain walls.
    nodes["Background"].inputs[1].default_value = .64
    scene.view_settings.exposure = -.23
    sun.data.energy = 3.62
    stone.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (.315,.325,.336,1)
    render("overview",(11,-39,5),(.8,-1,.58),186,2200,790)
    render("equus",(53,8.45,7.52),(.53,-1,.46),55,1600,1000)
    render("twins",(3,-47,6.5),(-1,-.79,.52),32,1440,1080)


# Build all clusters in world space with one mesh per group.
punto()
group = TWINS
twin(579403476)
twin(579403474)
group = EQUUS
podium()
equus(579403438,579403436,((44.4,-4.12),3.66,1.61))
equus(579403440,579403442,((57.87,-7.74),3.6,1.85))
equus(579403447,None,((71.51,-15.11),1.67,1.83))
export()
if "--no-previews" not in sys.argv:
    previews()
