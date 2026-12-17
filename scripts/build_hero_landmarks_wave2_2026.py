"""Blender 5: nine photo-referenced additions to the San Pedro map.

5 metres/world unit. Input plan coordinates are (east,south), Blender uses
(east,-south,up). Dimensions above grade and photo-traced details are estimates.
The in-repo Overture shards, OSM roads and DEM are the only runtime inputs.
Rebuild: /opt/homebrew/bin/blender --background --python scripts/build_hero_landmarks_wave2_2026.py
"""
from pathlib import Path
import json
import math
import struct
import bpy
import bmesh
import numpy as np
from math import pi, cos, sin, hypot, atan2
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE = Path(__file__).resolve().parent
MODELS = HERE.parent / "public/models"
OUT = MODELS / "hero-landmarks-wave2-2026.glb"
MASK = MODELS / "hero-landmarks-wave2-masks.json"
DATA = HERE / "gta_data"
existing = json.loads((DATA / "existing_footprints.json").read_text())["boxes"]
dem = json.loads((HERE / "sierra_dem_grid_full.json").read_text())
plans = {r["id"]: r["p"] for f in DATA.glob("fabric_*.json") for r in json.loads(f.read_text())}
bpy.ops.wm.read_factory_settings(use_empty=True)


def grade(x, z):
    u = (x-dem["xMinUnits"])*(dem["nx"]-1)/(dem["xMaxUnits"]-dem["xMinUnits"])
    v = (z-dem["zMinUnits"])*(dem["nz"]-1)/(dem["zMaxUnits"]-dem["zMinUnits"])
    i, j = int(u), int(v)
    h = dem["heightsUnits"]
    return sum(h[j+b][i+a]*abs(1-a-u+i)*abs(1-b-v+j) for a in (0,1) for b in (0,1))


colors = dict(oxblood="863937", ivory="eee7d8", plaster="dac3a5", stone="9e8970", granite="63554d",
              limestone="c69865", cedar="703d29", tile="a2452e", ridge="cf6f46",
              shadow="17242b", black="0a1016", trim="465257", metal="a3b2b3",
              glass="255168", silver="6d9bb2", sky="91bdcf", blue="1158ac",
              navy="193f75", clay="c65432", yellow="fcb921", pool="31b9c3",
              turf="50714c", road="384148", white="f6faf9", gold="e3ad5b",
              WindowGlow_Warm="dba15a", ContextWindowGlow="8bb1bd")
warm, cool = "WindowGlow_Warm", "ContextWindowGlow"
materials = {}
for name, value in colors.items():
    m = bpy.data.materials.new(name)
    bs = m.node_tree.nodes.get("Principled BSDF")
    color = tuple((int(value[i:i+2], 16)/255)**2.2 for i in (0,2,4))+(1,)
    bs.inputs["Base Color"].default_value = color
    reflective = name in (cool, warm, "glass", "sky", "silver")
    bs.inputs["Roughness"].default_value = .25 if reflective else .78
    bs.inputs["Metallic"].default_value = .32 if reflective else 0
    if name in (cool, warm):
        bs.inputs["Emission Color"].default_value = color
        bs.inputs["Emission Strength"].default_value = .24
    materials[name] = m


def ring(x,z,r,n=48):
    return [(x+r*cos(i*2*pi/n), z+r*sin(i*2*pi/n)) for i in range(n)]


def rect(x,z,w,d,a=0):
    return [(x+u*cos(a)-v*sin(a), z+u*sin(a)+v*cos(a))
            for u,v in ((-w/2,-d/2),(w/2,-d/2),(w/2,d/2),(-w/2,d/2))]


def edges(p):
    return zip(p, p[1:]+p[:1])


def blend(a,b,t):
    return tuple(u+(v-u)*t for u,v in zip(a,b))


masks, shots = [], {}
BASE = -999


class Site:
    def __init__(self,name,x,z,angle,view,photos,source,offset=.1):
        self.name = name
        self.x, self.z, self.angle = x,z,angle
        self.y = grade(x,z)+offset
        self.v, self.faces, self.shades = [], [], []
        self.refs = dict(photoURLs=photos, plan=source, dimensions="Estimated unless explicitly sourced")
        shots[name] = (view, self.y)

    def pt(self,x,z):
        c,s = cos(self.angle),sin(self.angle)
        return self.x+x*c-z*s, self.z+x*s+z*c

    def local(self,p):
        c,s = cos(self.angle),sin(self.angle)
        return [((x-self.x)*c+(z-self.z)*s, (z-self.z)*c-(x-self.x)*s) for x,z in p]

    def loft(self,a,b,mat):
        n,k = len(a),len(self.v)
        assert len(b)==n
        for x,z,h in [*a,*b]:
            u,v = self.pt(x,z)
            self.v.append((u,-v,h if h==BASE else self.y+h))
        bottom = list(range(k,k+n))
        self.faces.extend([bottom[::-1], [i+n for i in bottom]])
        self.faces.extend([(i,j,j+n,i+n) for i,j in edges(bottom)])
        self.shades.extend([mat]*(n+2))

    def slab(self,p,low,top,mat):
        self.loft([(x,z,low) for x,z in p],[(x,z,top) for x,z in p],mat)

    def box(self,x,z,w,d,h,H,mat,a=0):
        self.slab(rect(x,z,w,d,a),h,H,mat)

    def bar(self,a,b,w,h,H,mat):
        x,z = blend(a,b,.5)
        self.box(x,z,math.dist(a,b)+.002,w,h,H,mat,atan2(b[1]-a[1],b[0]-a[0]))

    def line(self,p,w,h,H,mat):
        for a,b in edges(p):
            self.bar(a,b,w,h,H,mat)

    def panes(self,a,b,h,H,n,ratio=.8,mat="glass",depth=.045,lit=0):
        for i in range(n):
            t = (1-ratio)/2
            self.bar(blend(a,b,(i+t)/n),blend(a,b,(i+1-t)/n),depth,h,H,
                     warm if lit and (i+lit)%8==0 else mat)

    def finish(self):
        xs,ys,_ = zip(*self.v)
        x,X,z,Z = min(xs),max(xs),-max(ys),-min(ys)
        # Bilinear DEM extrema occur on corners of each clipped grid cell.
        us = [x,X]+[u for u in np.linspace(dem["xMinUnits"],dem["xMaxUnits"],dem["nx"]) if x<u<X]
        vs = [z,Z]+[v for v in np.linspace(dem["zMinUnits"],dem["zMaxUnits"],dem["nz"]) if z<v<Z]
        bottom = min(grade(u,v) for u in us for v in vs)-2.65
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata([(u,v,bottom if h==BASE else h) for u,v,h in self.v],[],self.faces)
        keys = sorted(set(self.shades))
        for key in keys:
            mesh.materials.append(materials[key])
        mesh.polygons.foreach_set("material_index", np.array([keys.index(i) for i in self.shades],dtype='i'))
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
        bmesh.ops.triangulate(bm,faces=list(bm.faces))
        bm.to_mesh(mesh)
        bm.free()
        ob = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(ob)
        ob["reference"] = json.dumps(self.refs,ensure_ascii=False)
        mask = dict(name=self.name,minX=round(x-.03,3),maxX=round(X+.03,3),
                    minZ=round(z-.03,3),maxZ=round(Z+.03,3),groundY=round(self.y,3))
        for r in existing:
            if r['x0']<X and r['x1']>x and r['z0']<Z and r['z1']>z:
                if (self.name=="Museo El Centenario" and
                    r["source"]=="district-casco-poniente-2026.glb:Plaza Juárez · Casco Urbano"):
                    # Separate constituents of the batch. West of the museum
                    # lie the church and city hall, north lies the rotated plaza.
                    assert x>-964.45 and z>-343.9 and X<-956.5
                    # South sidewalk line through OSM way 346573355.
                    assert all(-v > -343.47+(u+956)*5.94/15.35 for u,v,_ in self.v)
                    print("Plaza Juárez aggregate AABB: separate parcels clear, pending BVH")
                    continue
                raise ValueError((self.name,r))
        masks.append(mask)
        print("SITE",mask,"base",round(bottom,2),flush=True)


def arch(s,x,z,r,spring,depth,mat,outer=.15):
    def pt(a,r):
        return x+r*cos(a),spring+r*sin(a)
    for i in range(28):
        a,b = pi*i/28,pi*(i+1)/28
        p = [pt(a,r),pt(b,r),pt(b,r+outer),pt(a,r+outer)]
        s.loft([(u,z-depth/2,h) for u,h in p],[(u,z+depth/2,h) for u,h in p],mat)


def hotel():
    # Mapcarta N12187295393, 25.60817, -100.35646. Outside the Overture
    # extract. Esri World Imagery, 225 m square centered on the hotel pin.
    url = "https://hotelchipinque.com/wp-content/uploads/2026/"
    s = Site("Hotel Chipinque",-49,912,0,(-.54,1,.57),
             [url+"10/Hotel.webp",url+"09/hotel-chipinque-portada-3-1mxxqb0.webp",
              url+"09/hotel-chipinque-portada-2-oomegy2.webp"],
             "Aerial estimate around OSM node 12187295393",.23)
    def roof(x,z,w,d,h,rise):
        for sign in [-1,1]:
            # Pitched tiled planes with overhanging fascias and narrow battens.
            a = [(x+u,z+v,h+(1-abs(v)*2/d)*rise) for u,v in
                 [(-w/2,0),(w/2,0),(w/2,sign*d/2),(-w/2,sign*d/2)]]
            s.loft(a,[(u,v,y+.075) for u,v,y in a],"tile")
            for i in range(1,9):
                v = sign*d*i/18
                y = h+rise*(1-i/9)
                s.box(x,z+v,w,.038,y+.065,y+.097,"ridge")
        s.box(x,z,w+.05,.115,h+rise+.06,h+rise+.15,"ridge")
    s.box(-3.8,-5.0,15.7,7.9,BASE,0,"stone")
    s.box(-3.8,-5,15.72,7.92,0,.06,"plaster")
    # Terrace fascia, fieldstone courses and mountain-facing timber screen.
    for a,b in edges(rect(-3.8,-5,15.7,7.9)):
        for i in range(6):
            s.panes(a,b,-.23-i*.24,-.026-i*.24,16+i%2,.965,"granite" if i%3==0 else "stone",.055)
    s.box(-3,-4.7,7.3,5.6,.06,1.12,"granite")
    s.box(-3,-4.7,7.3,5.6,1.12,2.13,"plaster")
    for h in (.13,1.22):
        s.panes((-6.65,-7.51),(.65,-7.51),h,h+.78,12,.85,"glass",.06,2)
        s.panes((-6.65,-1.89),(.65,-1.89),h,h+.78,12,.78,"cedar",.06,4)
    s.box(-3,-4.7,7.67,5.97,2.13,2.25,"stone")
    s.line(rect(-3,-4.7,7.6,5.9),.075,2.25,2.39,"plaster")
    for x,z,w,d in [(-3.3,-7.8,7.9,1.65),(.85,-1.25,3.6,2.5),(-8.3,-8.3,3.4,1.8)]:
        s.box(x,z,w-.32,d-.38,BASE,1.15,"cedar")
        s.panes((x-w/2+.16,z+d/2-.19),(x+w/2-.16,z+d/2-.19),.2,1,7,.82,"glass",.06,2)
        roof(x,z,w,d,1.14,.56)
    s.panes((-7.09,-8.44),(.49,-8.44),.21,1,15,.82,"glass",.08,1)
    for i in range(13):
        s.box(-6.59+i*.6,-1.71,.072,.13,.06,2.18,"cedar")
    s.box(-3,-1.67,7.69,.52,1.06,1.19,"cedar")
    s.box(-3,-1.67,7.69,.55,2.13,2.22,"cedar")
    for i in range(23):
        s.box(-6.51+i*.32,-1.42,.038,.045,1.19,1.5,"cedar")
    s.box(-3,-1.42,7.2,.075,1.46,1.53,"cedar")
    s.box(-9.58,-4.4,4,2.9,.06,.12,"ivory")
    s.box(-9.58,-4.4,3.65,2.55,.12,.145,"pool")
    for x in (-11.35,-10.8,-10.25,-9.7,-9.15,-8.6):
        s.box(x,-2.5,.36,.8,.06,.16,"white")
    # Double round-headed drive-through gate, wood corbels and cream stucco.
    for x in (-1.88,0,1.88):
        s.box(x,2,.36,1.42,BASE,.82,"plaster")
        s.box(x,2,.47,1.6,BASE,.27,"stone")
    for x in (-.94,.94):
        arch(s,x,2,.76,.78,1.42,"plaster",.18)
        for i in range(22):
            a,b = pi*i/22,pi*(i+1)/22
            p = [(x+.76*cos(t),.78+.76*sin(t)) for t in (a,b)]
            p += [(u,1.6) for u,_ in p[::-1]]
            s.loft([(u,1.29,h) for u,h in p],[(u,2.71,h) for u,h in p],"plaster")
    for i in range(9):
        s.box(-1.92+i*.48,2,.085,1.99,1.48,1.63,"cedar")
    roof(0,2,4.68,2.22,1.6,.46)
    # Approach paving, lanterns, and the stepped fieldstone entrance panel.
    for x in (-1.88,0,1.88):
        s.box(x,2.76,.095,.09,.94,1.12,"shadow")
        s.box(x,2.81,.06,.047,.975,1.08,warm)
    s.box(-3.78,2.23,3.25,.3,BASE,.81,"plaster")
    s.box(-4.65,2.23,1.51,.31,.8,1.07,"ivory")
    for j in range(3):
        s.panes((-5.42,2.4),(-2.14,2.4),j*.14,j*.14+.133,12+j%2,.935,"stone",.1)
    s.finish()


def portal():
    url = "https://upload.wikimedia.org/wikipedia/commons/"
    # Overture ends of Venustiano Carranza. Approach bearing and spacing
    # cross-checked against World Imagery at the southern retaining wall.
    s = Site("Túnel de la Loma Larga · sur",331.9,-147.1,.31,(.08,1,.34),
             [url+"2/22/Tunel_de_la_Loma_Larga_01.jpg",url+"2/2d/Tunel_de_la_Loma_Larga_02.jpg"],
             "Overture roads (328.86,-148.15), (334.94,-145.62)",.17)
    s.box(0,-1.69,11.7,1.62,BASE,3.92,"stone")
    for j in range(11):
        x = -5.45+j*1.09
        s.box(x,-1.18,1.06,2.02,3.9,4.25+.21*cos(j*.88),"granite")
    for side in (-1,1):
        a,b = (side*5.68,.12),(side*6.03,2.73)
        s.bar(a,b,.39,BASE,2.21,"stone")
        s.bar(a,b,.43,2.21,2.32,"metal")
    s.box(0,-.31,11.7,1.45,BASE,0,"trim")
    for x in (-3.18,3.18):
        r = 1.43
        p = [(x-r,0),(x+r,0)]+[(x+r*cos(t*pi/40),.34+r*sin(t*pi/40)) for t in range(41)]
        s.loft([(u,-.9,h) for u,h in p],[(u,-.85,h) for u,h in p],"black")
        arch(s,x,-.22,r,.34,1.31,"shadow",.16)
        arch(s,x,.45,r,.34,.17,"metal",.18)
        for i in range(32):
            a,b = pi*i/32,pi*(i+1)/32
            p = [(x+r*cos(t),.34+r*sin(t)) for t in (a,b)]
            p += [(u,3.91) for u,_ in p[::-1]]
            s.loft([(u,-1,h) for u,h in p],[(u,.395,h) for u,h in p],"stone")
        for sign in (-1,1):
            for j in range(6):
                s.box(x+.91*sign,.3-.21*j,.07,.096,1.38,1.43,warm)
        s.box(x,.43,2.85,2.62,-.01,.018,"road")
        for i in (-1,1):
            s.box(x+i*.48,.4,.029,2.6,.019,.026,"ivory")
    for x,w in [(-5.23,1.24),(0,3.5),(5.23,1.24)]:
        s.box(x,-.31,w,1.45,0,3.92,"stone")
    for i in range(23):
        x = (i-11)*.503
        for j in range(6):
            h = .6+j*.56
            if (abs(abs(x)-3.18)<1.68 and h<2.12):
                continue
            s.box(x,.444,.16,.108,h,h+.16,"metal")
            s.box(x,.508,.063,.03,h+.035,h+.105,"trim")
    s.box(0,-.29,11.76,1.55,3.91,4.03,"metal")
    s.box(0,-1.04,.55,1.7,3.99,4.24,"trim")
    for x in (-3.18,3.18):
        s.box(x,.51,2.36,.115,1.97,2.45,"glass")
        s.box(x,.58,2.35,.06,1.96,2.03,"yellow")
        for dx in [-.78,0,.78]:
            s.box(x+dx,.58,.43,.035,2.21,2.27,"ivory")
    s.finish()


def calzadas():
    s = Site("Paseo de los Duendes",-327.7,-180,.31,(-.4,1,1.12),
             ["https://live.staticflickr.com/1404/925101781_fc4464c275_m.jpg"],
             "Calzada del Valle / Calzada San Pedro, four spans traced on Esri aerial",.08)
    for radius,width,material in ((7.56,.87,"tile"),(7.1,.08,"ivory"),(7.99,.08,"ivory"),(3.2,.36,"plaster")):
        s.line(ring(0,0,radius,96),width,BASE,.025,material)
    for side in range(4):
        a = side*pi/2
        def point(t,off=0):
            x,z = 7.42+5.65*t,.69*math.sin(2*pi*t)+off
            return x*cos(a)-z*sin(a),x*sin(a)+z*cos(a)
        def level(t):
            return .055+1.23*min(1,t*3.65,(1-t)*3.65)
        for i in range(36):
            t,u = i/36,(i+1)/36
            for d,w,h,H,mat in [(0,.76,-.12,0,"plaster"),(-.36,.049,0,.2,"ivory"),(.36,.049,0,.2,"ivory")]:
                def face(v):
                    return [(*point(v,d+r),level(v)+q) for r,q in
                            [(-w/2,h),(w/2,h),(w/2,H),(-w/2,H)]]
                s.loft(face(t),face(u),mat)
        for t in (0,.08,.23,.32,.69,.77,.92,1):
            if t in (0,1):
                s.box(*point(t),.23,.76,BASE,level(t), "stone", a+.55)
            else:
                s.slab(ring(*point(t),.112,12),BASE,level(t)-.05,"stone")
        for i in range(8):
            a0 = a+.23+i*.16
            x,z = 8.34*cos(a0),8.34*sin(a0)
            s.slab(ring(x,z,.054,8),BASE,.66,"trim")
            s.slab(ring(x,z,.097,8),.66,.77,warm)
    s.finish()


def hospital():
    s = Site("Hospital Ángeles Valle Oriente",675.5,100.76,.59,(.92,1,.45),
             ["https://hospitalangeles.com/assets/img/servicios_hospital/25/0_Fachada-HAValleOriente.jpg",
              "https://i.ytimg.com/vi/pDPRFflAiic/hqdefault.jpg"],
             "Overture 65d08079-c7b and b3ce53a1-5b2. 131 m / 29 storeys per edemx video pDPRFflAiic",.44)
    p = s.local(plans["65d08079-c7b"])
    s.slab(p,BASE,3.04,"ivory")
    s.slab(p,3.04,3.07,"metal")
    s.line(p,.085,3,3.22,"plaster")
    for x,z in [(681,76),(684,78),(678,74),(681,82)]:
        u,v = s.local([(x,z)])[0]
        s.box(u,v,2.18,1.3,3.07,3.38,"ivory")
        for dx in (-.51,.51):
            s.slab(ring(u+dx,v,.42,18),3.37,3.43,"trim")
            s.slab(ring(u+dx,v,.29,18),3.43,3.46,"metal")
    for a,b in edges(p):
        length = math.dist(a,b)
        if length<1.4:
            continue
        for i in range(3):
            s.panes(a,b,.47+i*.86,.92+i*.86,max(2,int(length/.66)),.61,"glass",.052,i+1)
    # The fan of white inpatient wings and the taller glass tower are
    # different footprints. Keep the stepped outer hospital contour exposed.
    for i in range(7):
        a = -.69+i*.181
        x,z = s.local([(668.5+9.35*cos(a),84.7+9.35*sin(a))])[0]
        corners = rect(x,z,5.4,1.41,a-s.angle)
        s.slab(corners,3,4.29,"white")
        s.line(corners,.058,4.28,4.38,"ivory")
        s.panes(corners[1],corners[2],3.36,4,3,.73,cool,.065)
    q = s.local(plans["b3ce53a1-5b2"])
    s.slab(q,BASE,2.68,"white")
    for a,b in edges(q):
        for i in range(3):
            s.panes(a,b,.13+.85*i,.86+.85*i,10,.81,"glass",.085,1+i)
    s.line(q,.13,2.58,2.81,"ivory")
    s.slab(q,2.75,25.09,"glass")
    for a,b in edges(q):
        n = round(math.dist(a,b)/.32)
        for i in range(26):
            h = 2.81+.852*i
            s.bar(a,b,.075,h,h+.81,("silver","sky",cool,"silver")[i%4])
            s.bar(a,b,.09,h+.68,h+.72,"metal")
            for j in range((i*5)%9,n,11):
                s.bar(blend(a,b,j/n),blend(a,b,(j+.88)/n),.084,h+.06,h+.63,cool if i%3 else "silver")
        for j in range(n):
            x,z = blend(a,b,j/n)
            s.box(x,z,.05,.05,2.76,25.17,"trim")
    s.box(0,0,6.35,5.17,25,25.83,"shadow")
    # Overhanging roof supported by the recessed mechanical storey.
    for side in (-1,1):
        for i in range(7):
            s.box(side*3.22,(i-3)*.79,.09,.1,25,25.96,"metal")
    for i in range(9):
        for sign in [-1,1]:
            s.box((i-4)*.85,sign*2.72,.085,.09,25,25.96,"metal")
    s.box(0,0,7.95,6.83,25.85,26,"ivory")
    s.slab(ring(0,0,2.96),26,26.09,"navy")
    s.line(ring(0,0,2.71),.06,26.09,26.12,"yellow")
    s.box(0,0,1.96,.6,26.09,26.14,"white")
    s.box(0,0,.6,1.96,26.09,26.14,"white")
    s.finish()


def rectoria():
    s = Site("Rectoría · UDEM",-1326,-301,.106,(-.45,1,.67),
             ["https://www.udem.edu.mx/sites/default/files/rectoria%d.jpg"%i for i in (1,3,4,5)],
             "Overture c5ec2f99-6d5 and UDEM campus map, E1")
    p = s.local(plans["c5ec2f99-6d5"])
    s.slab(p,BASE,.09,"stone")
    s.slab(p,.09,3.17,"glass")
    for a,b in edges(p):
        length = math.dist(a,b)
        if length<.7:
            continue
        for i in range(3):
            s.panes(a,b,.21+i,.99+i,max(1,round(length/.54)),.96,cool,.05,i+3)
        s.bar(a,b,.26,3.09,3.52,"ivory")
        for t in (0,1):
            x,z = blend(a,b,t)
            s.box(x,z,.32,.37,.09,3.48,"ivory")
    s.slab(p,3.17,3.47,"ivory")
    # Glazed rotunda expressed behind the long, open stone portal.
    x,z = 0,.33
    circle = ring(x,z,3.52,56)
    s.slab(circle,BASE,3.54,"glass")
    for a,b in edges(circle):
        for i in range(3):
            s.bar(a,b,.047,.25+i,1.03+i,"silver")
    for i in range(3):
        s.line(circle,.088,1.045+i,1.16+i,"metal")
    for i,(u,v) in enumerate(ring(x,z,3.53,28)):
        s.box(u,v,.077,.087,.12,3.56,"ivory")
        s.bar((x,z),(u,v),.055,3.54,3.63,"ivory")
    for r in (.49,1.65,2.84,3.57):
        s.line(ring(x,z,r,56),.068,3.54,3.63,"ivory")
    for u in (-6.89,5.68):
        s.box(u,3.58,.41,.55,BASE,3.7,"ivory")
    s.box(-.605,3.58,12.98,.55,3.22,3.7,"ivory")
    s.box(-.605,3.86,9.55,.07,3.32,3.6,"silver")
    s.finish()


def biblioteca():
    s = Site("Biblioteca Central · UDEM",-1317,-264,.132,(-1,.28,.6),
             ["https://www.udem.edu.mx/sites/default/files/biblioteca1.jpg",
              "https://agenciainformativaudem.com/wp-content/uploads/2024/03/Edificio-Biblioteca-central-UDEM.jpg"],
             "Overture 1bea0d13-6bd and UDEM campus map, D4")
    p = s.local(plans["1bea0d13-6bd"])
    s.slab(p,BASE,3.79,"plaster")
    s.slab(p,3.79,3.86,"stone")
    s.line(p,.107,3.81,4.03,"ivory")
    for a,b in edges(p):
        length = math.dist(a,b)
        if length<1.65:
            continue
        for i in range(3):
            h = .58+i*1.02
            s.bar(blend(a,b,.043),blend(a,b,.957),.05,h,h+.35,"shadow")
            s.panes(a,b,h,h+.34,max(2,int(length/.8)),.105,"ivory",.105)
        s.panes(a,b,.07,3.87,max(2,int(length/1.1)),.012,"stone",.06)
    s.box(-4.14,1,2.04,3.21,BASE,.12,"stone")
    s.box(-4,1,1.54,2.61,1.08,1.24,"ivory")
    # Yellow stacked abstract sculpture on the library lawn.
    s.slab(ring(-5.72,.65,.47,16),BASE,.18,"stone")
    for i in range(14):
        a = i*1.73
        s.box(-5.72+.13*cos(a),.65+.12*sin(a),.82,.235,.18+i*.185,.41+i*.185,"yellow",a)
    s.finish()


def prepa():
    s = Site("PrepaTec Santa Catarina",-1538,-243.6,.055,(-.3,-1,.55),
             ["https://tec.mx/sites/default/files/2026-07/PSC-01_2.jpg",
              "https://tec.mx/sites/default/files/2026-07/PSC-03_2.jpg"],
             "Overture 816b0263-fc6, classroom court on the south side of campus",.26)
    p = s.local(plans["816b0263-fc6"])
    s.slab(p,BASE,4.46,"blue")
    s.slab(p,4.46,4.54,"ivory")
    s.line(p,.078,4.54,4.69,"plaster")
    for a,b in edges(p):
        length = math.dist(a,b)
        if length<.8:
            continue
        for j in range(5):
            s.panes(a,b,.24+j*.86,.61+j*.86,max(2,int(length/.76)),.43,"silver",.058,j+1)
    for x in (-5.8,5.23):
        s.box(x,.02,2.32,4.72,4.53,4.82,"metal")
        for j in range(8):
            s.box(x,.53*j-1.79,2.36,.27,4.82,4.89,"trim")
    s.box(-1.75,-.75,3.48,.56,BASE,4.49,"clay")
    s.box(.93,.058,2.81,.55,BASE,4.45,"white")
    for i in range(5):
        s.panes((-3.48,-1.04),(-.06,-1.04),.21+i*.86,.67+i*.86,4,.72,"glass",.065,3+i)
        s.panes((-.44,-.23),(2.33,-.23),.2+i*.86,.83+i*.86,6,.93,"glass",.065,1+i)
    x,z = -2.21,-1.94
    for i in range(8):
        s.slab(ring(x,z,2.07-i*.145,48),BASE,.044+i*.066,"metal" if i%2 else "stone")
    for u,v in ring(x,z,.8,8):
        s.slab(ring(u,v,.068,12),.49,1.31,"navy")
    s.slab(ring(x,z,1.01),1.31,5.16,"ivory")
    for i in range(4):
        for j in range(3):
            h = 1.9+i*.9+.094*j
            for k in range(4):
                l = k*pi/2
                for t in range(9):
                    a = l+.17+.133*t
                    s.bar((x+1.012*cos(a),z+1.012*sin(a)),(x+1.012*cos(a+.13),z+1.012*sin(a+.13)),.028,h,h+.048,"silver")
    s.finish()


def consulate():
    # Main building falls outside the zone-clipped shards. Original Overture
    # polygon projected from buildings.ndjson with the same ENU constants.
    s = Site("Consulado General de EE. UU.",-1812.95,-245.5,-.421,(-.1,-1,.46),
             ["https://www.kcct.com/wp-content/uploads/2025/08/3.-NOB-Entry.jpg",
              "https://www.kcct.com/wp-content/uploads/2025/08/4.-Aerial.jpg"],
             "Overture da7f9860-931 / OSM way 293940572",.28)
    p = s.local([(-1812.26,-250.96),(-1813.97,-254.62),(-1818.87,-252.47),(-1811.69,-236.41),
                 (-1807.03,-238.57),(-1808.72,-242.57),(-1800.68,-246.12),(-1804.44,-254.29),
                 (-1807.53,-252.97),(-1808.67,-255.64),(-1810.9,-254.63),(-1809.76,-252.05)])
    s.slab(p,BASE,2.13,"limestone")
    s.slab(p,2.13,2.19,"ivory")
    s.line(p,.074,2.16,2.33,"plaster")
    for a,b in edges(p):
        if math.dist(a,b)>2:
            for i in range(2):
                s.panes(a,b,.31+i,.8+i,max(1,int(math.dist(a,b)/1.55)),.34,"glass",.07,i+3)
    wing = [p[i] for i in (1,2,3,4)]
    s.slab(wing,BASE,4.71,"ivory")
    for a,b in edges(wing):
        end = math.dist(a,b)<6
        if end:
            s.bar(blend(a,b,.052),blend(a,b,.948),.13,.13,4.49,"shadow")
        for i in range(4):
            h = .26+i*1.03
            s.panes(a,b,h,h+.55,5 if end else 15,.37 if end else .54,cool if end else "glass",.19,i+1)
            if not end:
                s.bar(a,b,.24,h+.55,h+.64,"metal")
    s.box(.32,.22,4.57,16.8,4.7,4.77,"metal")
    s.line(wing,.123,4.71,4.93,"ivory")
    for i in range(3):
        s.box(.27,2.7*i-3.7,2.21,2.15,4.77,5.14,"plaster")
    s.box(6.1,-6.49,6.35,1.47,1.11,1.29,"ivory")
    for j in range(7):
        s.box(3.11+j,-7.1,.145,.16,BASE,1.12,"plaster")
    s.slab(ring(4.18,-8.74,.041,10),BASE,4.64,"metal")
    for i in range(13):
        s.box(4.93,-8.74,1.49,.02,3.81+i*.06,3.87+i*.06,"tile" if i%2==0 else "white")
    s.box(4.5,-8.74,.65,.035,4.17,4.6,"navy")
    s.finish()



def centenario():
    # The combined Plaza Juárez node also contains the church and city hall.
    # Its rectangular envelope spans Libertad. Check actual constituent sites
    # and the decoded geometry before accepting the museum across the street.
    # Overture efc9c17a-fa2, omitted from fabric by that same grouped envelope.
    s = Site("Museo El Centenario",-960.25,-339.43,.317,(-.09,-1,.42),
             ["https://sic.cultura.gob.mx/images/35152"],
             "SIC 606 at 25.664585,-100.401755 / Overture efc9c17a-fa2",.19)
    p = s.local([(-963.59,-336.92),(-959.07,-335.43),(-956.91,-341.95),(-961.43,-343.43)])
    s.slab(p,BASE,.054,"stone")
    s.slab(p,.054,.086,"plaster")
    # Rose-red, two-storey street elevation, low galleries around an open patio.
    s.box(0,-2.66,4.74,1.53,.08,2.28,"oxblood")
    s.box(0,-2.62,4.61,1.34,2.28,2.302,"stone")
    s.box(0,-3.384,4.75,.118,2.28,2.46,"oxblood")
    s.box(0,-3.448,4.75,.109,1.43,1.493,"ivory")
    s.box(0,-3.448,4.75,.082,.08,.176,"plaster")
    for side in (-1,1):
        x = side*1.811
        s.box(x,.73,1.104,5.2,.08,1.08,"oxblood")
        s.box(x,.73,1.14,5.29,1.08,1.143,"plaster")
        s.line(rect(x,.73,1.12,5.28),.049,1.14,1.233,"ivory")
        for i in range(4):
            s.box(side*1.25,i*1.06-1.18,.07,.53,.21,.86,"cedar")
        s.box(side*.77,-1.881,.55,.057,.12,.93,"glass")
    s.box(0,2.81,2.54,1.09,.08,1.08,"oxblood")
    s.box(0,2.81,2.54,1.14,1.08,1.15,"plaster")
    s.box(0,2.245,1.43,.048,.17,.92,"cedar")
    s.box(0,-3.48,.77,.093,.094,.799,"shadow")
    s.box(0,-3.533,.036,.019,.093,.812,"cedar")
    s.slab(rect(0,-3.57,1.21,.26),BASE,.098,"stone")
    for dx in [-.443,.443]:
        s.box(dx,-3.491,.134,.149,.098,.8,"ivory")
    arch(s,0,-3.49,.376,.795,.146,"ivory",.131)
    crown = [(.376*cos(t*pi/28),.795+.376*sin(t*pi/28)) for t in range(29)]
    s.loft([(u,-3.5,h) for u,h in crown],[(u,-3.535,h) for u,h in crown],"shadow")
    for i in range(1,8):
        a = i*pi/8
        p = [(.365*cos(a+q),.798+.365*sin(a+q)) for q in (-.025,.025)]+[(0,.798)]
        s.loft([(u,-3.538,h) for u,h in p],[(u,-3.556,h) for u,h in p],"cedar")
    for x,low,high in [(-1.62,.14,.96),(1.75,.14,.96),(.78,1.53,2.09),(1.73,1.53,2.09)]:
        s.box(x,-3.456,.54,.099,low,high,"plaster")
        s.box(x,-3.51,.381,.025,low+.035,high-.083,"shadow")
        for i in range(-3,4):
            s.box(x+.054*i,-3.562,.015,.035,low+.034,high-.082,"trim")
        s.box(x,-3.57,.47,.049,low+.07,low+.089,"trim")
    s.box(.85,-3.468,.212,.056,.58,.84,"trim")
    # White corner brackets framing the lettering painted on the parapet.
    for x,d in [(-1.96,1),(.33,-1)]:
        s.box(x,-3.458,.056,.031,1.89,2.271,"white")
        s.box(x+d*.135,-3.458,.31,.031,1.89,1.947,"white")
    # Convert label outlines into the same mesh before export.
    bpy.ops.object.text_add()
    sign = bpy.context.object
    sign.data.body = "EL CENTENARIO"
    sign.data.align_x = "CENTER"
    sign.data.size = .244
    sign.data.extrude = .009
    bpy.ops.object.convert(target="MESH")
    mesh = sign.data
    k = len(s.v)
    for v in mesh.vertices:
        u,z = s.pt(-.8-v.co.x,-3.467-v.co.z)
        s.v.append((u,-z,s.y+2.042+v.co.y))
    for face in mesh.polygons:
        s.faces.append([k+i for i in face.vertices])
        s.shades.append("white")
    bpy.data.objects.remove(sign,do_unlink=True)
    s.finish()


for build in (hotel,portal,calzadas,hospital,rectoria,biblioteca,prepa,consulate,centenario):
    build()



def export_and_roundtrip():
    for i,m in enumerate(masks):
        for n in masks[:i]:
            assert (m["maxX"]<n["minX"] or m["minX"]>n["maxX"] or
                    m["maxZ"]<n["minZ"] or m["minZ"]>n["maxZ"])
    assert len(masks)<=15
    MASK.write_text(json.dumps({"masks":masks},indent=2,ensure_ascii=False)+"\n")
    assert json.loads(MASK.read_text())=={"masks":masks}
    assert bpy.ops.export_scene.gltf(filepath=str(OUT),export_format="GLB",export_yup=True,
               export_extras=True,export_draco_mesh_compression_enable=True,
               export_draco_mesh_compression_level=8,export_draco_position_quantization=16,
               export_draco_normal_quantization=10)=={'FINISHED'}
    data = OUT.read_bytes()
    assert struct.unpack_from("<4sII",data)==(b"glTF",2,len(data)) and len(data)<=4_500_000
    doc = json.loads(data[20:20+struct.unpack_from("<I",data,12)[0]])
    prims = [p for m in doc["meshes"] for p in m["primitives"]]
    assert all("KHR_draco_mesh_compression" in p["extensions"] for p in prims)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    assert bpy.ops.import_scene.gltf(filepath=str(OUT))=={'FINISHED'}
    decoded = {o.name:o for o in bpy.context.scene.objects if o.type=="MESH"}
    assert set(decoded)==set(shots)
    assert all(len(o.data.vertices)>0 for o in decoded.values())
    triangles = sum(len(o.data.polygons) for o in decoded.values())
    assert triangles==sum(doc["accessors"][p["indices"]]["count"] for p in prims)//3
    for mask in masks:
        ob = decoded[mask['name']]
        for v in ob.bound_box:
            x,y,h = ob.matrix_world @ Vector(v)
            assert mask["minX"]<=x<=mask["maxX"] and mask["minZ"]<=-y<=mask["maxZ"]
    print("ROUNDTRIP GLB v2",len(data),"bytes",len(prims),"Draco primitives",
          triangles,"triangles",len(masks),"masks",len(existing),"exclusions checked including one grouped AABB",flush=True)
    return decoded


def geometry(ob):
    mesh = ob.data
    xyz = np.empty(len(mesh.vertices)*3,dtype=np.float32)
    mesh.vertices.foreach_get("co",xyz)
    xyz = xyz.reshape((-1,3))
    if not ob.matrix_world.is_identity:
        mat = np.array(ob.matrix_world)
        xyz = xyz @ mat[:3,:3].T + mat[:3,3]
    tris = np.empty(len(mesh.loop_triangles)*3,dtype=np.int32)
    mesh.loop_triangles.foreach_get("vertices",tris)
    return xyz,tris.reshape((-1,3))


def collisions(decoded):
    # Broad phase per building followed by per-triangle AABBs for merged
    # district/fabric meshes. BVH resolves only candidates with overlapping bounds.
    heroes = {}
    for name,ob in decoded.items():
        xyz,tris = geometry(ob)
        heroes[name] = (xyz.min(0),xyz.max(0),BVHTree.FromPolygons(xyz,tris,all_triangles=True))
    checked, hits = 0, []
    for path in sorted(MODELS.glob("*.glb")):
        # Terrain, streets and paths are intentional contact surfaces.
        if path==OUT or 'terrain' in path.name or 'roads-parks' in path.name:
            continue
        before = set(bpy.data.objects)
        assert bpy.ops.import_scene.gltf(filepath=str(path))=={'FINISHED'}
        additions = set(bpy.data.objects)-before
        checked += 1
        for ob in additions:
            if ob.type!='MESH':
                continue
            xyz,tris = geometry(ob)
            low,high = xyz.min(0),xyz.max(0)
            bounds = None
            for name,(lo,hi,tree) in heroes.items():
                if np.any(low>hi) or np.any(high<lo):
                    continue
                if bounds is None:
                    pts = xyz[tris]
                    bounds = (pts.min(1),pts.max(1))
                idx = np.where(((bounds[0]<=hi)&(bounds[1]>=lo)).all(axis=1))[0]
                if not len(idx):
                    continue
                cand = xyz[tris[idx]].reshape((-1,3))
                bvh = BVHTree.FromPolygons(cand,np.arange(len(cand)).reshape((-1,3)),all_triangles=True)
                overlap = tree.overlap(bvh)
                if overlap:
                    pt = cand[overlap[0][1]*3]
                    hits.append((path.name,ob.name,name,len(overlap),round(float(pt[0]),2),round(-float(pt[1]),2)))
        for ob in additions:
            bpy.data.objects.remove(ob,do_unlink=True)
        bpy.data.orphans_purge(do_recursive=True)
    print("BUILDING CHECK",checked,"GLBs",len(hits),"mesh intersections",hits,flush=True)
    return hits


def proof(decoded):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 8
    scene.cycles.max_bounces = 3
    scene.cycles.use_denoising = True
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.view_settings.exposure = -.33
    scene.world = bpy.data.worlds.new("Sky")
    scene.world.color = (.44,.54,.66)
    bpy.ops.object.light_add(type='SUN')
    sun = bpy.context.object
    sun.data.energy = 2.6
    sun.data.angle = .15
    bpy.ops.object.camera_add()
    cam = bpy.context.object
    scene.camera = cam
    cam.data.type = "ORTHO"
    cam.data.clip_end = 700
    bpy.ops.mesh.primitive_plane_add(size=450)
    floor = bpy.context.object
    ground = bpy.data.materials.new("Ground")
    ground.node_tree.nodes.get("Principled BSDF").inputs["Base Color"].default_value = (.056,.092,.096,1)
    floor.data.materials.append(ground)
    bpy.ops.object.text_add()
    label = bpy.context.object
    label.data.align_x = "LEFT"
    label.data.align_y = "CENTER"
    ink = bpy.data.materials.new("Ink")
    ink.node_tree.nodes.get("Principled BSDF").inputs["Base Color"].default_value = (.94,.94,.91,1)
    label.data.materials.append(ink)
    label.visible_shadow = False
    w,h,g = 820,645,6
    scene.render.resolution_x,scene.render.resolution_y = w,h
    names = list(shots)
    for group,suffix in enumerate(("east_central","west")):
        # Reuse only the assigned output as scratch between the four views.
        path = HERE/f"preview_wave2_landmarks_{suffix}.png"
        rows = 2+group
        sheet = np.full((rows*h+(rows-1)*g,2*w+g,4),.048,dtype=np.float32)
        sheet[:,:,3] = 1
        panel_names = names[:4] if not group else names[4:]+[names[-1]]
        for j,name in enumerate(panel_names):
            for n,ob in decoded.items():
                ob.hide_render = n!=name
            ob = decoded[name]
            (x,z,y),base = shots[name]
            if j==5:
                x,z,y = .65,.94,1.24
            direction = Vector((x,-z,y)).normalized()
            rot = (-direction).to_track_quat('-Z','Y')
            right,up = rot @ Vector((1,0,0)),rot @ Vector((0,1,0))
            sun.rotation_euler = (-Vector((x-z,-z-x,1.6))).to_track_quat('-Z','Y').to_euler()
            points,_ = geometry(ob)
            points[:,2] = np.maximum(points[:,2],base-.035)
            frame = points @ np.array([right,up,direction]).T
            mx,mn = frame.max(0),frame.min(0)
            scale = max((mx[0]-mn[0])*1.16,(mx[1]-mn[1])*w/h*1.24)
            target = rot @ Vector((mn+mx)*.5)-up*(scale*.026)
            floor.location = (target.x,target.y,base-.035)
            cam.data.ortho_scale = scale
            cam.location = target+direction*135
            cam.rotation_euler = rot.to_euler()
            label.location = target+direction*65-right*(scale*.461)-up*(scale*.347)
            label.rotation_euler = rot.to_euler()
            label.data.body = "%02d    %s"%(names.index(name)+1,name+("  /  Patio" if j==5 else ""))
            label.data.size = scale*.04
            scene.render.filepath = str(path)
            bpy.ops.render.render(write_still=True)
            img = bpy.data.images.load(str(path),check_existing=False)
            pixels = np.empty(w*h*4,dtype=np.float32)
            img.pixels.foreach_get(pixels)
            row,col = (rows-1-j//2)*(h+g),(j%2)*(w+g)
            sheet[row:row+h,col:col+w] = pixels.reshape((h,w,4))
            bpy.data.images.remove(img)
        pic = bpy.data.images.new(suffix,width=sheet.shape[1],height=sheet.shape[0],float_buffer=True)
        pic.pixels.foreach_set(sheet.ravel())
        pic.filepath_raw = str(path)
        pic.file_format = 'PNG'
        pic.save()
        print("PROOF",path,flush=True)


decoded = export_and_roundtrip()
hits = collisions(decoded)
proof(decoded)
assert not hits,hits
print("WAVE 2 VERIFIED",flush=True)
