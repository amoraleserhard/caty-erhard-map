"""Rebuild the San Pedro scene with Blender 5 in background mode.

Input plans are (east, south) in 5 m units. Blender (x,-south,h) becomes
glTF (x,h,south) with export_yup. All batches share a world-space origin.
Elevation is the supplied SRTM-derived 161-square grid (87.5 m spacing).
Imagery is north-up Esri World Imagery. Buildings and ways © OpenStreetMap
contributors. Facade details, landscape and untagged heights are estimates.
"""
from pathlib import Path
from math import sin, cos, pi, tau, radians, atan, hypot, tan, ceil, floor
import json
import random
import struct
import sys
import tempfile

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "public" / "models"
OUT.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
rng = random.Random(91738)
rand = rng.uniform
pick = rng.choice
M = {}
DARK, WARM, SOFT, GOLD = "WindowGlass_Dark", "WindowGlow_Warm", "WindowGlow_Soft", "WindowGlow_Penthouse"
STONE, LIME, CONC, BRASS, WOOD = ["Facade_" + s for s in ("Travertine", "Limestone", "Concrete", "Bronze", "Timber")]
RAIL, WATER, CITY = "Railing_Glass", "Water_Pool", "ContextWindowGlow"
LEAVES = ["LiveOak", "Laurel", "Ash"]
HOMES = "ContextWindowGlow_Residential"
GLOWS = {HOMES: ("ffce91",.095), WARM: ("ffcf8b", .15), SOFT: ("ffe3b8", .1), GOLD: ("ffbe6b", .21),
         CITY: ("ffd599", .11), "PromenadeLight": ("ffce84", .5)}


def rgb(code):
    def linear(c):
        c = int(c, 16) / 255
        return c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4
    return tuple(linear(code[i:i+2]) for i in (0, 2, 4)) + (1.,)


def material(name, color, rough=.76, metal=0, alpha=1):
    m = bpy.data.materials.new(name)
    # Keep open sheets visible from both sides. Cull opaque solids on the GPU.
    m.use_backface_culling = name not in {RAIL,BRASS,CITY,"Smoke","Pewter","Spandrel","Anodized",WOOD}
    p = m.node_tree.nodes.get("Principled BSDF").inputs
    p["Base Color"].default_value = rgb(color)
    p["Roughness"].default_value = rough
    p["Metallic"].default_value = metal
    if alpha < 1:
        p["Alpha"].default_value = alpha
        m.surface_render_method = 'BLENDED'
    if name in GLOWS:
        glow, strength = GLOWS[name]
        p["Emission Color"].default_value = rgb(glow)
        p["Emission Strength"].default_value = strength
    M[name] = m


# Tinted daylight substrates. The warm light behind the glass is independent.
material(DARK, "b2bcc3", .06, .32)
for label in (WARM,SOFT,GOLD,CITY):
    material(label, "b9c2c7" if label != GOLD else "d2c9bb", .11, .28)
material(RAIL, "7ea2ac", .12, .18, .53)
material(WATER, "255450", .12, .27)
material(BRASS, "896849", .29, .67)
material("Anodized", "393733", .34, .53)
material("Cushion","c8b89a",.86)
material("Spandrel", "50636a", .24, .35)
material("Smoke", "42555d", .28, .26)
material("Pewter", "728287", .29, .27)
for key, value in {
    STONE:"d9c5a8", LIME:"eee2ca", CONC:"aba79c", WOOD:"945f3e", "PromenadeLight":"ffe8bb",
    "LiveOak":"1f2e1d", "Laurel":"2c3b27", "Ash":"3a4832",
    "Bark":"574433", "Understory":"172116",
    "Paving":"c9c1ae","Gravel":"918d82","ContextStone":"bdb7a8",
    "ContextShade":"898d88", "Porcelain":"d7d5cb", "ContextBrick":"ac8e78",
}.items():
    material(key, value)


def native(x, z, h):
    return (x, -z, h)


def yup(p):
    return (p[0], p[2], -p[1])


class Batch:
    def __init__(self, name):
        self.name = name
        self.uv = {}
        self.vertices, self.faces, self.ids, self.slots, self.smooth = [], [], [], {}, []

    def ring(self, outline, y):
        start = len(self.vertices)
        self.vertices.extend(native(x, z, y) for x, z in outline)
        return list(range(start, len(self.vertices)))

    def face(self, indices, mat, smooth=False, uv=None):
        if uv is not None:
            self.uv[len(self.faces)] = uv
        self.faces.append(indices)
        self.ids.append(self.slots.setdefault(mat, len(self.slots)))
        if smooth:
            self.smooth.append(len(self.faces)-1)

    def finish(self):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.vertices, [], self.faces)
        for m in self.slots:
            mesh.materials.append(M[m])
        mesh.polygons.foreach_set("material_index", np.array(self.ids, dtype=np.int32))
        for index in self.smooth:
            mesh.polygons[index].use_smooth = True
        mesh.update()
        layer = mesh.uv_layers.new(name="Surface")
        uv = np.zeros((len(mesh.loops), 2), np.float32)
        jitter = random.Random(214)
        for face,indices in zip(mesh.polygons,self.faces):
            name = mesh.materials[face.material_index].name
            start = face.loop_start
            coords = [self.vertices[i] for i in indices]
            if face.index in self.uv:
                mapping = self.uv[face.index]
            elif name in MAPS:
                _, left,north,span = MAPS[name]
                mapping = [((x-left)/span,1+(by+north)/span) for x,by,_ in coords]
            elif name==HOMES:
                a,b,c,d = coords
                u = jitter.randrange(4)/4
                width = max(1,round(hypot(d[0]-a[0],d[1]-a[1])/1.22))*.25
                v = max(1,round((b[2]-a[2])/.81))
                mapping = [(u,0),(u,v),(u+width,v),(u+width,0)]
            elif name=="Roofscape":
                mapping = [(0,0),(0,1),(1,1),(1,0)]
                rotation = jitter.randrange(4)
                mapping = mapping[rotation:]+mapping[:rotation]
                if jitter.random()<.5:
                    mapping.reverse()
            elif name in GLASS and len(coords)==4 and coords[0][2]!=coords[1][2]:
                a,b,c,d = coords
                length = hypot(d[0]-a[0],d[1]-a[1])
                bays = max(1,round(length/.74))
                u = jitter.randrange(8)/8
                v = max(1,round((b[2]-a[2])/.7))
                mapping = [(u,0),(u,v),(u+bays/8,v),(u+bays/8,0)]
            elif name in MINERAL or name==WOOD or name in GLASS:
                if len(coords)==4 and coords[0][:2]==coords[1][:2] and coords[0][2]!=coords[1][2]:
                    a,b,c,d = coords
                    span = hypot(d[0]-a[0],d[1]-a[1])/2.4
                    v = max(1,round(abs(b[2]-a[2])/2.5))
                    u = jitter.random()
                    mapping = [(u,0),(u,v),(u+span,v),(u+span,0)]
                else:
                    mapping = [(x/2.4,v/2.4) for x,v,_ in coords]
            else:
                continue
            uv[start:start+len(indices)] = mapping
        layer.data.foreach_set("uv",uv.ravel())
        mesh.update()
        obj = bpy.data.objects.new(self.name, mesh)
        scene.collection.objects.link(obj)
        return obj


def rect(x, z, w, d, cut=0):
    a, b, c, e = x-w/2, x+w/2, z-d/2, z+d/2
    if not cut:
        return [(a,c),(b,c),(b,e),(a,e)]
    t = min(cut, w*.48, d*.48)
    return [(a+t,c),(b-t,c),(b,c+t),(b,e-t),(b-t,e),(a+t,e),(a,e-t),(a,c+t)]


def ellipse(x, z, rx, rz, n=20):
    return [(x+rx*cos(i*tau/n), z+rz*sin(i*tau/n)) for i in range(n)]


def sides(a, b, mat, smooth=False, closed=True):
    for i in range(0 if closed else 1, len(a)):
        B.face((a[i-1], b[i-1], b[i], a[i]), mat, smooth)


def plate(outline, y, h, mat, soffit=None):
    a, b = B.ring(outline, y), B.ring(outline, y+h)
    B.face(a, soffit or mat)
    B.face(b[::-1], mat)
    sides(a, b, mat)


def box(x, z, y, w, d, h, mat, cut=0, soffit=None):
    plate(rect(x, z, w, d, cut), y, h, mat, soffit)


def surface(outline, y, mat):
    B.face(B.ring(outline, y)[::-1], mat)


def panel(path, y, h, mat, loop=False):
    sides(B.ring(path, y), B.ring(path, y+h), mat, closed=loop)


def guard(path, y, loop=True, h=.56):
    panel(path, y, h, RAIL, loop)
    panel(path, y+h, .029, BRASS, loop)


DEM = json.loads((HERE/"sierra_dem_grid.json").read_text())
GIS = json.loads((HERE/"san_pedro_gis.json").read_text())
H = np.array(DEM["heightsUnits"])
X0, Z0 = DEM["xMinUnits"], DEM["zMinUnits"]
SPAN = DEM["xMaxUnits"]-X0
STEP = SPAN/(DEM["nx"]-1)
EDGE = GIS["coreHalfExtentUnits"]
assert H.shape == (161,161) and DEM["zMaxUnits"]-Z0 == SPAN
assert all(DEM[k] == GIS[k] for k in ("originLat","originLon","metersPerUnit"))
WAYS = {b["id"]: b for b in GIS["buildings"]}
ROADS = {r["id"]: r["points"] for r in GIS["roads"]}
GREENS = {g["id"]: g["polygon"] for g in GIS["greens"]}
assert (len(WAYS),len(ROADS),len(GREENS)) == (238,316,21)
AR, DA, SOFIA, SAQQARA, RING = 1154917945,633117323,579403480,780406228,434056238
MAPS = {"Sierra_Esri": ("macro_sierra_uv.jpg", X0,Z0,SPAN),
        "Sierra_Foothills": ("macro_sierra_uv.jpg",X0+65*STEP,Z0+30*STEP,50*STEP),
        "Campestre_Esri": ("core_district_uv.jpg",-EDGE,-EDGE,2*EDGE)}
for name in MAPS:
    material(name,"ffffff",.94)
material("Pavement","797771",.91,0,.81)
material("Avenue","ffffff",.87)
material("Curb","ffffff",.79)
material("Lane","ded8c5",.79)
material("SilverGlass","e0eaee",.16,.46)
material("BlueGlass","9fbccf",.19,.38)
material("Frit","d7e2e6",.25,.39)
material("Ivory","ede9df",.65)
material("Bank","938775",.97)
material(HOMES,"ffffff",.72)
material("Roofscape","ffffff",.89)
material("Turf","525b39",.96)
GLASS = {DARK,CITY,GOLD,WARM,SOFT,"SilverGlass","BlueGlass","Frit","Pewter","Spandrel","Smoke"}
MINERAL = {STONE,LIME,CONC,"Ivory","ContextStone","Porcelain","ContextBrick","ContextShade","Paving","Gravel","Bank"}
for name,col in zip(("Pewter","Spandrel","Smoke"),("c0c9cb","96a2a5","819093")):
    M[name].node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = rgb(col)


# Bake once per run. The original photos stay untouched for tree/roof sampling.
noise_rng = np.random.default_rng(91033)


def rescale(a,n):
    """Separable Catmull-Rom reconstruction, keeping the north-up pixel centers."""
    for axis in (1,0):
        size = a.shape[axis]
        pos = (np.arange(n,dtype=np.float32)+.5)*(size/n)-.5
        i = np.floor(pos).astype(int)
        t = (pos-i).astype(np.float32).reshape([n if j==axis else 1 for j in range(a.ndim)])
        a0,a1,a2,a3 = [a.take(i+k,axis=axis,mode='clip') for k in (-1,0,1,2)]
        a = a1+.5*t*(a2-a0+t*(2*a0-5*a1+4*a2-a3+t*(3*(a1-a2)+a3-a0)))
    return a


def noise(n,pitch=1):
    size = round(n/pitch)
    a = noise_rng.standard_normal((size,size),dtype=np.float32)
    return a if size==n else rescale(a,n)


def source(file):
    img = bpy.data.images.load(str(HERE/"ref_aerial"/file))
    raw = np.empty(len(img.pixels),np.float32)
    img.pixels.foreach_get(raw)
    return raw.reshape(img.size[1],img.size[0],4)[::-1,:,:3].copy()


def bake(name,values,quality=86,data=False):
    # Values already use display encoding (or raw tangent/ORM components).
    height,width,channels = values.shape
    alpha = channels==4
    path = CACHE/(name+(".png" if alpha else ".jpg"))
    tmp = bpy.data.images.new(name,width,height,alpha=alpha,float_buffer=True)
    rgba = np.ones((height,width,4),np.float32)
    rgba[:,:,:channels] = np.clip(values[::-1],0,1)
    tmp.pixels.foreach_set(rgba.ravel())
    settings = scene.render.image_settings
    settings.file_format = 'PNG' if alpha else 'JPEG'
    settings.color_mode = 'RGBA' if alpha else 'RGB'
    settings.quality = quality
    scene.view_settings.view_transform = 'Raw'
    scene.view_settings.look = 'None'
    scene.render.dither_intensity = 0
    tmp.save_render(str(path),scene=scene)
    bpy.data.images.remove(tmp)
    img = bpy.data.images.load(str(path))
    if data:
        img.colorspace_settings.name = 'Non-Color'
    print("Baked",name,width,height,path.stat().st_size,flush=True)
    return img


def texture(name,img,channel="Base Color",tint=False):
    nt = M[name].node_tree
    node = nt.nodes.new("ShaderNodeTexImage")
    node.image = img
    if name in MAPS:
        node.extension = 'EXTEND'
    inp = nt.nodes["Principled BSDF"].inputs
    out = node.outputs["Color"]
    if channel=="Normal":
        normal = nt.nodes.new("ShaderNodeNormalMap")
        nt.links.new(out,normal.inputs["Color"])
        out = normal.outputs[0]
    if channel=="Roughness":
        separate = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(out,separate.inputs[0])
        out = separate.outputs[1]
        nt.links.new(separate.outputs[2],inp["Metallic"])
    if tint:
        mul = nt.nodes.new("ShaderNodeMix")
        mul.data_type = "RGBA"
        mul.blend_type = 'MULTIPLY'
        mul.inputs[0].default_value = 1
        mul.inputs[6].default_value = inp[channel].default_value
        nt.links.new(out,mul.inputs[7])
        out = mul.outputs[2]
    nt.links.new(out,inp[channel])
    return node


def normal_map(relief):
    dy,dx = np.gradient(relief)
    normal = np.stack((-dx,dy,np.ones_like(dx)),axis=-1)
    return .5+.5*normal/np.linalg.norm(normal,axis=2,keepdims=True)


def bake_land():
    n = 2048
    sat = rescale(source(MAPS["Sierra_Esri"][0]),n)
    # A slope mask separates outcrops from chaparral and urban fabric.
    # Pad the elevation samples by half a cell in the pixel-centred filter.
    elev = rescale(H.astype(np.float32),round(n*161/160))
    margin = (len(elev)-n)//2
    elev = elev[margin:margin+n,margin:margin+n]
    gz,gx = np.gradient(elev,SPAN/n)
    slope = np.hypot(gx,gz)
    fine,brush,fault,fold = [noise(n,p) for p in (1,2.6,8,32)]
    x = np.arange(n,dtype=np.float32)[None,:]
    z = x.T
    wild = np.clip((slope-.065)*6+.08*fault,0,1)
    cliff = np.clip((slope-.425)*2.45+.085*fold+.068*fault,0,1)
    bedding = elev*.71+.27*x-.13*z+1.85*fold+1.34*fault+.32*brush
    strata = np.sin(bedding)+.47*np.sin(bedding*2.71)
    flutes = np.abs(np.sin(.44*x-.19*z+1.67*fold+.84*fault+.36*brush))
    relief = wild*(.17*fine+.31*brush+.51*fault)+cliff*(.48*strata-.63*flutes)
    normal = normal_map(relief)
    shade = np.clip(.95+.48*(normal[:,:,0]-.5)+.42*(normal[:,:,1]-.5)
                    +.12*brush+.105*fine+.13*fault+.08*fold,.38,1.65)
    # Lift deep photographic blacks. Keep urban roof edges, treating exposed
    # tilted beds as warm limestone with a darker weathering rind.
    forest = sat*.91+np.array([.038,.041,.027],np.float32)
    rock = (.315+.082*strata+.075*flutes+.029*fold)[:,:,None]*np.array([1,.959,.857],np.float32)
    # Local sky visibility: darken ravines, without baking a second sun.
    concavity = sum(np.maximum(np.roll(elev,k,axis)-elev,0)
                    for axis in (0,1) for k in (-11,11))
    shelter = np.clip(1.06-.032*concavity+.24*slope,.56,1.08)
    slopes = (forest+(rock-forest)*(.68*cliff)[:,:,None])*(shade*shelter)[:,:,None]
    city = sat*.67+.084+(.036*fine+.02*brush)[:,:,None]
    tex = city+(slopes-city)*wild[:,:,None]
    texture("Sierra_Esri",bake("Sierra-bedding",tex,80))
    texture("Sierra_Esri",bake("Sierra-normal",normal,70,True),"Normal")
    # Give the closest ridges their own texel density. These boundaries
    # coincide exactly with both DEM edges and macro texture pixel edges.
    n2 = 1536
    region = np.s_[384:1024,832:1472]
    foothills = rescale(tex[region],n2)
    local_slope = rescale(wild[region],n2)
    rough = rescale(relief[region],n2)
    grit,groves,cracks = [noise(n2,p) for p in (1,2.2,5.1)]
    edge = np.minimum(np.arange(n2),np.arange(n2)[::-1]).astype(np.float32)
    fade = np.clip(np.minimum(edge[:,None],edge[None,:])/29,0,1)
    # Layer clustered tree shadows and broken limestone seams, tapering
    # only the additional high frequencies to zero at the macro seam.
    talus = np.abs(.68*groves+.56*cracks)-.62
    detail = (.029*grit+.036*groves+.021*cracks-.041*talus)*fade
    foothills += (detail*(.78+.32*local_slope))[:,:,None]
    texture("Sierra_Foothills",bake("Foothill-scrub",foothills,73))
    texture("Sierra_Foothills",bake("Foothill-normal",
            normal_map(rescale(rough+detail*6,768)),66,True),"Normal")
    core = source(MAPS["Campestre_Esri"][0])
    grey = core.mean(axis=2)
    blur = sum(np.roll(grey,s,axis=a) for a in (0,1) for s in (-1,1))*.25
    # Compress the photographed roof/shadow range, then restore local edges.
    grain = .023*noise(n)+.012*noise(n,3)
    # Suppress the brightest baked roofs and cool blue shadow patches,
    # without changing the original photo used for the footprint analysis.
    tone = grey-.52*np.maximum(0,grey-.47)
    ground_color = (core-grey[:,:,None])*.54+(.77*tone+.089+.47*(grey-blur)+grain)[:,:,None]
    ground_color *= np.array([1.031,1.002,.949],np.float32)
    texture("Campestre_Esri",bake("District-mineral",ground_color,81))


def bake_finishes():
    n = 256
    u = (np.arange(n,dtype=np.float32)[None,:]+.5)/n
    v = u.T
    grain,pores,wash = [noise(n,p) for p in (1,4,25)]
    vein = np.sin(126*v+2.1*wash+.27*pores)+.44*np.sin(v*537+wash)
    joint = ((u*4%1<.019)|(v*3%1<.016))
    under = .21*np.exp(-v*17)+.25*np.exp(-(1-v)*10)
    relief = .027*grain+.021*pores+.018*wash+.019*vein-.13*joint
    stone = (.926+relief-under)[:,:,None]*np.array([1,.993,.981])
    albedo = bake("Ashlar",stone,88)
    orm = bake("Ashlar-ORM",np.stack([np.ones_like(grain),.77+relief,np.zeros_like(grain)],2),80,True)
    normals = bake("Ashlar-normal",normal_map(relief*1.32),82,True)
    for key in MINERAL:
        texture(key,albedo,tint=True)
        texture(key,orm,"Roughness")
        texture(key,normals,"Normal")
    timber = .88+.047*np.sin(v*514+wash*2)+.033*grain-.23*(v*16%1<.064)
    texture(WOOD,bake("Walnut",np.repeat(timber[:,:,None],3,axis=2)),tint=True)
    # Eight apartments across the strip, each with three separate panes.
    # UVs select complete bays. Occlusion, drapes and lamps share mullion masks.
    x = (np.arange(768)[None,:]+.5)/96
    y = (np.arange(96)[:,None]+.5)/96
    pane = (3*x).astype(int)
    t = (3*x)%1
    frame = (t<.04)|(t>.965)|(y<.055)|(y>.927)
    curtain = t < noise_rng.uniform(0,.88,24)[pane]
    folds = .8+.18*np.sin(t*41+pane)
    ambient = (.45+.55*np.sin(np.pi*y)**.48)*(.84+.16*np.sin(np.pi*t))
    reflect = (.95+.11*np.cos(4*x+3*y)+.057*np.sin(31*x+y*2)
               +.15*(.5-y)+.15*curtain*folds)*ambient
    reflection = reflect[:,:,None]*np.array([.415,.519,.577])
    reflection[frame] = [.145,.159,.164]
    glass = bake("Smoked-glazing",reflection,94)
    occ = noise_rng.uniform(.23,1,24)[pane]
    cove = np.exp(-((y-.153)/.034)**2)*.55
    lamp = np.exp(-((t-.61)/.21)**2-((y-.57)/.26)**2)
    rooms = occ*(.43+.23*(1-y)+.46*lamp+cove)*np.where(curtain,folds*.67,1)
    rooms *= np.where(frame,0,ambient)
    rooms *= np.where((y>.73+.079*np.sin(11*x))&(t>.28),.23,1)
    emission = bake("Drapes-and-coves",rooms[:,:,None]*np.array([1,.944,.865]),95)
    for key in GLASS:
        texture(key,glass,tint=True)
        if key in GLOWS:
            texture(key,emission,"Emission Color",True)
    tire = sum(np.exp(-((u-offset)/.058)**2) for offset in (.13,.37,.63,.87))
    road = .327-.037*tire+.039*grain+.017*pores+.015*wash-.081*np.exp(-np.minimum(u,1-u)*30)
    texture("Avenue",bake("Aggregate",road[:,:,None]*np.array([.97,.981,1]),84))
    curb = .703+.025*grain+.024*pores-.19*(v*5%1<.025)-.16*(u<.105)
    texture("Curb",bake("Curb",curb[:,:,None]*np.array([1,.979,.914]),80))


def bake_houses():
    # A strip of local stucco walls, shaded reveals and recessed punched
    # windows, plus a roof plan with coping, ducts and service-equipment pads.
    n = 256
    u = (np.arange(n)[None,:]+.5)/n
    v = u.T
    grain = noise(n)*.019
    t = u*4%1
    i = (u*4).astype(int)
    wall = np.array([[.66,.617,.54],[.75,.719,.663],[.54,.491,.45],[.62,.61,.581]])[i]
    plaster = wall*(.87+.095*np.sin(v*pi)-.27*np.exp(-v*11)+grain)[:,:,None]
    pane = (t>.16)&(t<.82)&(v>.213)&(v<.763)&(np.abs(t-.49)>.021)
    plaster[pane] = [.165,.205,.213]
    plaster[(v>.773)&(v<.827)&(t>.121)&(t<.87)] *= 1.21
    light = pane*(.25+.56*np.exp(-((v-.36)/.212)**2))*(.75+.22*np.sin(t*13))
    light *= np.array([1,.025,.13,.011])[i]
    texture(HOMES,bake("Residential",plaster,90))
    texture(HOMES,bake("Domestic-light",light[:,:,None]*np.array([1,.939,.829]),88),"Emission Color",True)
    edge = np.minimum(np.minimum(u,1-u),np.minimum(v,1-v))
    roof = .69+grain+.029*noise(n,16)+.094*(edge<.023)-.193*np.exp(-np.abs(edge-.037)*45)
    roof -= .067*((u*7%1<.04)|(v*5%1<.025))
    for a,b,w,d in [(.18,.25,.22,.14),(.23,.44,.17,.072),(.67,.55,.12,.26)]:
        roof[(u>a-.033)&(u<a+w)&(v>b)&(v<b+d+.057)] *= .59
        roof[(u>a)&(u<a+w)&(v>b)&(v<b+d)] = .78
    texture("Roofscape",bake("Parapets",roof[:,:,None]*np.array([1,.966,.904]),81))


def bake_leaves():
    # Ragged sprays of individually lit leaflets. Opaque cutouts depth-test
    # against each other, including the crossed sheets of an upright cypress.
    n = 128
    u = np.linspace(-1,1,n)[None,:]
    v = u.T
    leaf,tuft,branch = [noise(n,p) for p in (1,4,12)]
    silhouette = np.hypot(u,v)+.071*leaf+.095*tuft+.114*branch
    mask = (silhouette<.828)&(leaf+.61*tuft>-1.71)
    luminance = np.clip(.83-.18*v+.127*tuft+.109*leaf+.071*branch,.34,1)
    img = bake("Oak-sprays",np.dstack((luminance,luminance,luminance*.92,mask)))
    for name in LEAVES+["Understory"]:
        M[name].use_backface_culling = False
        nt = M[name].node_tree
        node = texture(name,img,tint=True)
        cut = nt.nodes.new("ShaderNodeMath")
        cut.operation = 'GREATER_THAN'
        cut.inputs[1].default_value = .31
        nt.links.new(node.outputs["Alpha"],cut.inputs[0])
        nt.links.new(cut.outputs[0],nt.nodes["Principled BSDF"].inputs["Alpha"])


def ground(x,z):
    # Same NW -> SE diagonal as the two triangles in each exported DEM cell.
    u,v = (x-X0)/STEP,(z-Z0)/STEP
    i,j = min(floor(u),159),min(floor(v),159)
    a,b = u-i,v-j
    return float(H[j,i]*(1-max(a,b))+H[j+1,i+1]*min(a,b)
                 + H[j,i+1]*max(a-b,0)+H[j+1,i]*max(b-a,0))


def street(x,z):
    return ground(x,z)+(.08 if max(abs(x),abs(z)) <= EDGE else 0)


def oriented(poly):
    p = list(poly)
    return p if sum(a[0]*b[1]-a[1]*b[0] for a,b in zip(p,p[1:]+p[:1]))>0 else p[::-1]


def inside(x,z,p):
    return sum((a[1]>z)!=(b[1]>z) and x<(b[0]-a[0])*(z-a[1])/(b[1]-a[1])+a[0]
               for a,b in zip(p,p[1:]+p[:1]))%2


def clip(poly, axis, sign):
    result = []
    for a,b in zip(poly[-1:]+poly[:-1],poly):
        d,e = EDGE-sign*a[axis],EDGE-sign*b[axis]
        if d*e<0:
            result.append(tuple(round(u+(v-u)*d/(d-e),7) for u,v in zip(a,b)))
        if e>=0:
            result.append(b)
    return result


def landscape():
    core = {}
    for j,row in enumerate(H):
        for i,y in enumerate(row):
            B.vertices.append(native(X0+i*STEP,Z0+j*STEP,y))
    # Adaptive Catmull-Rom splits on the escarpment. A shared edge cache
    # also inserts each midpoint into the neighbouring coarse cell. Never
    # move a surveyed sample or alter triangulation under streets/footprints.
    heights = np.pad(H,1,mode="edge")
    weights = np.array([-1,9,9,-1])/16
    def split(i,j,dx,dz):
        block = heights[j:j+4,i:i+4]
        w = weights if dx else np.array([0,1,0,0])
        v = weights if dz else np.array([0,1,0,0])
        val = v @ block @ w
        local = H[j:j+1+dz,i:i+1+dx]
        B.vertices.append(native(X0+(i+dx*.5)*STEP,Z0+(j+dz*.5)*STEP,
                                 np.clip(val,local.min(),local.max())))
        return len(B.vertices)-1
    edges = {}
    for j in range(1,159):
        for i in range(1,159):
            if not (Z0+j*STEP>260 and Z0+j*STEP<1350 and X0+i*STEP>-600):
                continue
            k = i+j*161
            if abs(H[j,i]-H[j,i+1])>5.45:
                edges[k,k+1] = split(i,j,1,0)
            if abs(H[j,i]-H[j+1,i])>5.45:
                edges[k,k+161] = split(i,j,0,1)
    for j in range(160):
        for i in range(160):
            k = i+j*161
            terrain_mat = "Sierra_Foothills" if 65<=i<115 and 30<=j<80 else "Sierra_Esri"
            cell = [k,k+161,k+162,k+1]
            perimeter = []
            for a,b in zip(cell,cell[1:]+cell[:1]):
                perimeter.append(a)
                mid = edges.get((min(a,b),max(a,b)))
                if mid is not None:
                    perimeter.append(mid)
            if len(perimeter)>4:
                center = split(i,j,1,1)
                for a,b in zip(perimeter,perimeter[1:]+perimeter[:1]):
                    B.face((a,b,center),terrain_mat,True)
                continue
            for tri in [(k,k+162,k+1),(k,k+161,k+162)]:
                B.face(tri,terrain_mat,True)
                if max(abs(X0+(i+.5)*STEP),abs(Z0+(j+.5)*STEP))>EDGE+STEP/2:
                    continue
                poly = [(B.vertices[v][0],-B.vertices[v][1]) for v in tri]
                for axis in (0,1):
                    for sign in (-1,1):
                        poly = clip(poly,axis,sign)
                if len(poly)<3:
                    continue
                for x,z in poly:
                    if (x,z) not in core:
                        core[x,z] = len(B.vertices)
                        B.vertices.append(native(x,z,ground(x,z)+.08))
                B.face([core[p] for p in poly],"Campestre_Esri",True)
    for axis in (0,1):
        for sign in (-1,1):
            boundary = sorted(p for p in core if p[axis]==sign*EDGE)
            if (axis==0) == (sign<0):
                boundary.reverse()
            upper = [core[p] for p in boundary]
            lower = []
            for x,z in boundary:
                lower.append(len(B.vertices))
                B.vertices.append(native(x,z,ground(x,z)-.015))
            sides(lower,upper,"Campestre_Esri",closed=False)


# Shorelines traced in original, north-up 2048 px ortho coordinates.
PONDS = [
    [(1679,895),(1691,874),(1704,863),(1733,862),(1745,865),(1751,882),
     (1766,898),(1776,916),(1772,920),(1749,916),(1738,920),(1722,914),(1703,919)],
    [(1763,984),(1780,971),(1790,944),(1786,936),(1803,933),(1815,945),
     (1820,968),(1833,986),(1840,1012),(1835,1026),(1818,1031),(1780,1017)],
    [(1498,1403),(1508,1395),(1549,1380),(1563,1375),(1571,1391),(1567,1407),
     (1557,1428),(1567,1448),(1563,1465),(1559,1469),(1511,1470),(1513,1436)],
    [(1266,1409),(1273,1380),(1274,1354),(1296,1347),(1304,1319),(1320,1300),
     (1335,1302),(1334,1320),(1347,1344),(1335,1357),(1306,1365),(1288,1386),(1274,1411)],
    [(1509,1049),(1523,1040),(1540,1041),(1548,1051),(1541,1075),(1553,1089),
     (1545,1093),(1534,1092),(1521,1112),(1514,1102),(1515,1083),(1520,1068)]
]


def pixels(x,z):
    return ((x/2048-.5)*2*EDGE,(z/2048-.5)*2*EDGE)


def bodies_of_water():
    for pts in PONDS:
        shore = oriented([pixels(*p) for p in pts])
        assert all(inside(*p,GREENS[174435241]) for p in shore)
        for _ in range(2):
            shore = [(a[0]*t+b[0]*(1-t),a[1]*t+b[1]*(1-t))
                     for a,b in zip(shore,shore[1:]+shore[:1]) for t in (.78,.22)]
        y = max(street(*p) for p in shore)+.047
        surface(shore,y,WATER)
        # Low stone lip transitions to a grass berm feathered into the DEM.
        rings = [B.ring(shore,y)]
        for k in range(1,4):
            loop = []
            for i,(x,z) in enumerate(shore):
                a,b = shore[i-1],shore[(i+1)%len(shore)]
                dx,dz = b[0]-a[0],b[1]-a[1]
                f = (.115,.27,.56+max(0,y-street(x,z))*.93)[k-1]/hypot(dx,dz)
                u,v = x+dz*f,z-dx*f
                h = (y+.033,y+.056,street(u,v)-.055)[k-1]
                loop.append(len(B.vertices))
                B.vertices.append(native(u,v,h))
            rings.append(loop)
        for inner,outer,mat in zip(rings,rings[1:],["Bank","Bank","Turf"]):
            sides(outer,inner,mat,True)
    for x,z,w,d in [(-39.8,87.8,4.05,4.3),(-43.1,7.5,1,2),(-31.1,30.3,1.7,1.1)]:
        p = ellipse(x,z,w,d,28)
        top = max(street(*v) for v in p)+.09
        plate(p,top-.55,.55,STONE)
        surface(ellipse(x,z,w-.12,d-.12,28),top+.012,WATER)


def resample(points,step):
    yield points[0]
    for a,b in zip(points,points[1:]):
        dx,dz = b[0]-a[0],b[1]-a[1]
        count = ceil(hypot(dx,dz)/step)
        for j in range(1,count+1):
            yield (a[0]+dx*j/count,a[1]+dz*j/count)


def streets():
    # Secondary streets retain their real markings through a translucent wash.
    for r in GIS["roads"]:
        width = {"secondary":1.85,"tertiary":1.43,"residential":1.12}.get(r["kind"],.87)
        avenue = r["name"] in {"Avenida Ricardo Margáin Zozaya","Avenida José Vasconcelos",
            "Avenida Manuel Gómez Morín","Avenida Roble","Avenida de la Industria","Boulevard Sofía",
            "Boulevard Botánica","Paseo Encinos","Paseo Olmos","Avenida Alfonso Reyes"}
        if avenue:
            width = max(width,1.31)
        path = list(resample(r["points"],1.85 if avenue else 3.7))
        distance = 0
        for i,(x,z) in enumerate(path):
            a,b = path[max(i-1,0)],path[min(i+1,len(path)-1)]
            dx,dz = b[0]-a[0],b[1]-a[1]
            length = max(.001,hypot(dx,dz))
            nx,nz = -dz/length,dx/length
            f = width*.5
            # Constant physical dimensions, independent of OSM node spacing.
            section = [(-f-.246,.068),(-f,.065),(-f,.037),(f,.037),(f,.065),(f+.246,.068)]
            if not avenue:
                section = [(-f,.021),(f,.021)]
            k = len(B.vertices)
            for offset,rise in section:
                u,v = x+nx*offset,z+nz*offset
                B.vertices.append(native(u,v,street(u,v)+rise+.000096*(r["id"]%67)))
            if i:
                segment = hypot(x-a[0],z-a[1])
                ends = distance+segment
                materials = ["Curb","Curb","Avenue","Curb","Curb"] if avenue else ["Pavement"]
                for j,mat in enumerate(materials):
                    left,right = (1,0) if j==0 else (0,1)
                    uv = [(left,distance/2),(right,distance/2),(right,ends/2),(left,ends/2)]
                    B.face([last+j,last+j+1,k+j+1,k+j],mat,True,uv)
                if avenue:
                    # Three-metre dashes with a six-metre gap. Interpolate
                    # from the actual carriageway edges across each bend.
                    rows = [last+2,k+2]
                    for d in range(floor(distance/1.8),ceil(ends/1.8)):
                        start,end = max(distance,d*1.8),min(ends,d*1.8+.6)
                        if start>=end:
                            continue
                        face = []
                        for along,side in [(start,-1),(start,1),(end,1),(end,-1)]:
                            t = (along-distance)/segment
                            p = .5+side*.015/width
                            edge = [tuple(l+(r-l)*p for l,r in zip(B.vertices[row],B.vertices[row+1]))
                                    for row in rows]
                            u,v,y = [l+(r-l)*t for l,r in zip(*edge)]
                            face.append(len(B.vertices))
                            B.vertices.append((u,v,y+.009))
                        B.face(face,"Lane")
                distance = ends
            last = k


def forecourts():
    # Narrow walkable aprons follow each podium edge. Pin the perimeter
    # to the same triangular street grade used by the road and lamp batches.
    for x,z,w,d in [(-16.36,46.54,9.6,11.4),(-35.92,65.11,20.24,13.72)]:
        inner = rect(x,z,w-.04,d-.04)
        outer = rect(x,z,w+1.92,d+1.92)
        for side in range(4):
            a,b = inner[side-1],inner[side]
            c,e = outer[side-1],outer[side]
            count = ceil(hypot(b[0]-a[0],b[1]-a[1]))
            for j in range(count+1):
                t = j/count
                u,v = (a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t)
                r,s = (c[0]+(e[0]-c[0])*t,c[1]+(e[1]-c[1])*t)
                k = len(B.vertices)
                for f,rise in ((0,.048),(.87,.047),(.96,.047),(1,-.018)):
                    xx,zz = u+(r-u)*f,v+(s-v)*f
                    B.vertices.append(native(xx,zz,street(xx,zz)+rise))
                if j:
                    for i,m in enumerate(("Paving","ContextShade","Bank")):
                        B.face((k+i,k+1+i,k-3+i,k-4+i),m)
                if 1<j<count-1 and j%4==1:
                    xx,zz = u+(r-u)*.835,v+(s-v)*.835
                    box(xx,zz,street(xx,zz)+.04,.066,.066,.118,"Anodized")
                    box(xx,zz,street(xx,zz)+.158,.069,.069,.034,"PromenadeLight")


def terrain():
    landscape()
    forecourts()
    bodies_of_water()
    streets()
    valley_lights()


def traffic():
    # Follow actual paired carriageways in OSM order. Stop at missing junctions.
    # Reject a broken or reversed chain.
    groups = [
        ("Ricardo Margáin south",[803029333,803029332,803029331,939088895,803029325,122752736,801338152]),
        ("Ricardo Margáin north",[801338148,801338147,801358872,803029324,801372369,803029329,801372368,801372365,801372367,803485612,1143673954,1143673953,122752750]),
        ("Vasconcelos east",[897300162,93798054,93791576,93798050,289350823,93798055,803465086,93798045]),
        ("Vasconcelos west",[803478532,93799200,803479603,93798051,93798044]),
        ("Roble east",[155922082,801372361,1103665603,801372362]),
        ("Roble west",[1103665604,804443869,750189695,803029328]),
        ("Gómez Morín north",[744744665,801316043,801316042,122000916,122000924,803104991,943195008]),
        ("Gómez Morín south",[803104998,803104996,803104995,803104994,803104993,803110572,803120708,803120707,
                              682041247,803110568,803110569,122000925,801316045,801316044,128848703,798978846,744744663])
    ]
    paths = []
    for name,ids in groups:
        plan = []
        for key in ids:
            segment = ROADS[key]
            if plan:
                assert plan[-1]==segment[0],(name,key,plan[-1],segment[0])
            plan.extend(segment[1:] if plan else segment)
        points = [[round(x,4),round(street(x,z)+.05,4),round(z,4)] for x,z in resample(plan,4)]
        paths.append(dict(name=name,points=points))
    return paths


def spray(x,z,y,w,d,angle,tilt,tone):
    # Tilt each spray about its transverse axis for parallax from above.
    i = len(B.vertices)
    for a,b in ((-1,-1),(-1,1),(1,1),(1,-1)):
        u,v = a*w,b*d*cos(tilt)
        B.vertices.append(native(x+u*cos(angle)-v*sin(angle),
                                 z+u*sin(angle)+v*cos(angle),y+b*d*sin(tilt)))
    B.face((i,i+1,i+2,i+3),tone,uv=[(0,0),(0,1),(1,1),(1,0)])


def tree(x,z,y,h):
    upright = rng.random()<.135
    phase = rand(0,tau)
    a = B.ring(ellipse(x,z,h*.035,h*.035,3),y)
    b = B.ring(ellipse(x,z,h*.015,h*.015,3),y+h*.58)
    sides(a,b,"Bark",True)
    if upright:
        for j in range(3):
            for k in range(3):
                spray(x,z,y+h*(.34+j*.243),h*(.166-.039*j),h*.282,
                      phase+k*pi/3+j*.41,1.45,"LiveOak" if j<2 else "Laurel")
        return
    tone = pick(LEAVES)
    for k in range(4):
        angle = phase+tau*(k+rand(-.14,.14))/4
        radius = h*rand(.176,.336)
        u,v = x+radius*cos(angle),z+radius*sin(angle)
        level = y+h*rand(.49,.79)
        # A fork of woody growth supports each lateral bough.
        i = len(B.vertices)
        B.vertices.extend([native(x,z,y+h*.28),native(x,z,y+h*.42),native(u,v,level)])
        B.face((i,i+1,i+2),"Bark")
        width = h*rand(.28,.43)
        spray(u,v,level,width,h*.259,angle+pi/2,rand(.48,1.32),tone)
        spray(u,v,level-h*.07,width*.97,h*.295,angle,rand(-.49,.28),
              pick([tone,"LiveOak","Understory"]))
    spray(x,z,y+h*.82,h*.438,h*.246,phase,.84,pick(["Ash",tone]))
    spray(x,z,y+h*.79,h*.401,h*.334,phase+1.41,-.45,tone)


def garden(x,z,y,w,d,count):
    box(x,z,y,w,d,.105,STONE,.04)
    start = len(B.vertices)
    box(x,z,y+.105,w-.065,d-.065,.076,"Bark",.09)
    for j in range(count):
        t = (j+.5)/count-.5
        tree(x+t*max(w-d,0),z+t*max(d-w,0),y+.18,rand(.52,1.12))
    # Keep rooftop planting inside its parapet and the surveyed plan bounds.
    for j in range(start,len(B.vertices)):
        u,v,h = B.vertices[j]
        B.vertices[j] = (x+w*.5*np.tanh((u-x)*2/w) if w<1 else u,
                         -z+d*.5*np.tanh((v+z)*2/d) if d<1 else v,h)


def trees():
    # Select existing tree clusters by dark-green ortho pixels, restricted to
    # Club Campestre. Exclude water, fairway grass, roofs and pale bunkers.
    img = bpy.data.images["core_district_uv.jpg"]
    values = np.empty(len(img.pixels),np.float32)
    img.pixels.foreach_get(values)
    pixels_rgb = values.reshape((2048,2048,4))[::-1,:,:3]
    planted = []
    for _ in range(24000):
        x,z = rand(28,202),rand(-42,155)
        if not inside(x,z,GREENS[174435241]):
            continue
        i,j = [int((v/440+.5)*2048) for v in (x,z)]
        r,g,b = pixels_rgb[j-1:j+2,i-1:i+2].mean(axis=(0,1))
        if not (.135<g<.309 and g>r*1.11 and g>b*1.18 and r>.088):
            continue
        if any(hypot(x-a,z-c)<1.85 for a,c in planted):
            continue
        planted.append((x,z))
        if len(planted)==285:
            break
    assert len(planted)==285
    for i in range(23):
        a = i*tau/23
        planted.append((-37.89+7.23*cos(a),85.65+7.28*sin(a)))
    # Paired carriageways flank a narrow median. Leave crossings clear.
    for z in range(-78,140,5):
        if min(abs(z-s) for s in [-22,16,38,75])>4:
            planted.append((24.45-.0058*z+rand(-.07,.07),z))
    for x in range(33,144,5):
        planted.append((x,-91.82+.018*(x-50)))
    for x,z,rx,rz,n in [(-42.3,6.2,4.15,6.4,17),(-30,30.2,4.6,5.3,13)]:
        for i in range(n):
            a = (i+rand(-.27,.27))*tau/n
            planted.append((x+rx*cos(a),z+rz*sin(a)))
    for i,(x,z) in enumerate(planted):
        tree(x,z,street(x,z)-.04,rand(1.65,3.35) if i<285 else rand(1.05,2.07))
    # Extra roadside trees picked from dark pixels between the
    # commercial roofs. Avoid placing them inside an extruded footprint.
    plots = [b["polygon"] for b in WAYS.values() if -160<b["center"][0]<120 and -129<b["center"][2]<140]
    plots += [rect(-35.92,65.11,21,14.6),rect(-16.36,46.54,10,12)]
    extra = []
    for _ in range(35500):
        x,z = rand(-137,24),rand(-111,114)
        i,j = [int((v/440+.5)*2048) for v in (x,z)]
        r,g,b = pixels_rgb[j-1:j+2,i-1:i+2].mean(axis=(0,1))
        if not (.098<g<.347 and g>r*1.128 and g>b*1.14 and r>.064):
            continue
        if any(inside(x,z,p) for p in plots) or any(hypot(x-a,z-c)<1.37 for a,c in extra):
            continue
        extra.append((x,z))
        h = rand(1.34,2.87)
        tree(x,z,street(x,z)-.062,h)
        if len(extra)==765:
            break
    print("Grounded canopy count",len(planted),"plus street trees",len(extra))


def inset(p,x,z,f):
    return [(x+(a-x)*f,z+(b-z)*f) for a,b in p]


def facade(p,y,h,glass,lit=.24,split=False):
    for a,b in zip(p,p[1:]+p[:1]):
        length = hypot(a[0]-b[0],a[1]-b[1])
        n = max(1,round(length/(1.4 if split else 2.23)))
        prev = a
        for j in range(1,n+1):
            u = tuple(e+(f-e)*j/n for e,f in zip(a,b))
            panel([prev,u],y,h,CITY if rng.random()<lit else pick(glass))
            prev = u


def skyline(b):
    x,y,z = b["center"]
    p = oriented(b["polygon"])
    levels,h = b["levels"] or 0,b["heightUnits"]
    roof = y+h
    # Extend foundations below the sampled grade on steep sites.
    base = min(y-.8,min(street(*a) for a in p)-.04)
    mat = pick(["ContextStone", "Porcelain", "ContextShade", STONE,"ContextBrick"])
    if levels<5:
        panel(p,base,roof-base,mat,True)
        surface(p,roof,pick(["Paving","ContextStone","ContextShade","Porcelain","Gravel"]))
        panel(p,roof,.083,mat,True)
        near = -118<x<117 and -101<z<103
        for a,b in zip(p,p[1:]+p[:1]):
            dx,dz = b[0]-a[0],b[1]-a[1]
            length = hypot(dx,dz)
            if length<1.13 or (not near and length<4):
                continue
            u,v = dx/length,dz/length
            bays = max(1,round(length/(1.06 if near else 3.41)))
            for k in range(max(1,levels or 2) if near else 1):
                rise = h/max(1,levels or 2) if near else h
                for j in range(bays):
                    s = (j+.09)*length/bays
                    t = (j+.91)*length/bays
                    points = [(a[0]+l*u+v*.023,a[1]+l*v-u*.023) for l in (s,t)]
                    panel(points,y+k*rise+.18*rise,rise*.61,
                          CITY if rng.random()<.18 else pick(["Pewter","Smoke","BlueGlass"]))
            if near and length>2:
                panel([(a[0]+.031*v,a[1]-.031*u),(b[0]+.031*v,b[1]-.031*u)],roof-.18,.114,"Porcelain")
        if inside(x,z,p) and all(inside(*u,p) for u in rect(x,z,1.27,.71)):
            box(x,z,roof,1.27,.71,rand(.11,.33),"ContextShade")
        return
    panel(p,base,y-base+.12,CONC,True)
    if b["id"]==RING:
        # The polygon folds back along the courtyard. Preserve both contours.
        mat = STONE
        for k in range(levels):
            a = y+.12+k*(h-.12)/levels
            step = (h-.12)/levels
            facade(p,a,step-.16,["Pewter","Smoke","SilverGlass"],.29,True)
            panel(p,a+step-.16,.16,LIME,True)
        for u,v in zip(p,p[1:]+p[:1]):
            panel([u,v],roof,.13,LIME)
            length = hypot(v[0]-u[0],v[1]-u[1])
            if length<1:
                continue
            dx,dz = (v[0]-u[0])/length,(v[1]-u[1])/length
            for j in range(ceil(length/1.52)):
                a = (j+.5)*length/ceil(length/1.52)
                panel([(u[0]+dx*s+dz*.04,u[1]+dz*s-dx*.04) for s in (a-.072,a+.072)],y,h,STONE)
        surface(p,roof,"Paving")
        return
    glazing = pick([["Smoke","BlueGlass"],["SilverGlass","Pewter"],["BlueGlass","Spandrel"]])
    step = (h-.12)/levels
    for k in range(levels):
        a = y+.12+k*step
        facade(p,a,step*.79,glazing,.23,levels>=10)
        panel(p,a+step*.79,step*.21,mat if k%5!=4 else "Ivory",True)
    surface(p,roof,"ContextShade")
    panel(p,roof,.129,mat,True)
    if all(inside(*v,p) for v in rect(x,z,2.44,1.48)):
        box(x,z,roof,2.44,1.48,.48,CONC)
        box(x,z,roof+.48,2.26,1.33,.084,"Porcelain")
        for j in range(4):
            box(x+(j-1.5)*.43,z+.11,roof+.564,.35,.61,.085,"Smoke")
    for a,b in zip(p,p[1:]+p[:1]):
        length = hypot(b[0]-a[0],b[1]-a[1])
        if length<1:
            continue
        ux,uz = (b[0]-a[0])/length,(b[1]-a[1])/length
        n = ceil(length/1.34)
        for j in range(n):
            u,v = a[0]+ux*j*length/n+uz*.022,a[1]+uz*j*length/n-ux*.022
            width = .117 if j==0 else .055
            panel([(u,v),(u+ux*width,v+uz*width)],y,h,mat)


def landmark(b):
    # Keep each multi-wing address and its irregular OSM envelope. Slightly
    # varying projections give Sofía its rippling perimeter. Saqqara's rounded
    # bays follow the stepped, bowed plan rather than filling its recesses.
    x,y,z = b["center"]
    p = oriented(b["polygon"])
    sofia = b["id"]==SOFIA
    n = b["levels"]
    height = 27.5 if sofia else 29.5
    panel(p,y-.8,1.58,"SilverGlass",True)
    step = (height-.78)/n
    for k in range(n):
        a = y+.78+step*k
        q = [(x+(u-x)*(1+.039*sin(k*.48+j*.74)),z+(v-z)*(1+.03*cos(k*.38+j*.67)))
             for j,(u,v) in enumerate(p)] if sofia else p
        # Narrow sill, inset blue glazing, and a walkable projecting deck.
        glass = inset(p,x,z,.938 if sofia else .948)
        facade(glass,a,step-.095,["SilverGlass","BlueGlass","Frit"] if sofia
               else ["Pewter","SilverGlass","BlueGlass"],.19)
        panel(q,a+step-.095,.095,"Ivory",True)
        panel(q,a,.17,RAIL,True)
        B.face(B.ring(q,a+step-.095),CONC)
        inner,outer = B.ring(glass,a+step),B.ring(q,a+step)
        for i in range(len(p)):
            B.face((inner[i-1],inner[i],outer[i],outer[i-1]),"Ivory")
        if k==n-1:
            surface(glass,a+step,"ContextShade")
    for j,(a,b) in enumerate(zip(p,p[1:]+p[:1])):
        if hypot(b[0]-a[0],b[1]-a[1])<.9:
            continue
        panel([a,(a[0]+(b[0]-a[0])*.081,a[1]+(b[1]-a[1])*.081)],y,height,
              "Frit" if sofia else "Ivory")
    panel(p,y+height,.27,"Frit",True)
    box(x,z,y+height,2.2,1.47,.46,"Pewter",.19)


def nube():
    # High and low lobes above the two-storey podium (way 579403481).
    # Arboleda's published masterplan labels this rounded building no. 5.
    for x,z,w,d,n in [(-20.15,24.12,3.7,4.75,34),(-16.31,34.51,4.7,2.29,8)]:
        y = WAYS[579403481]["groundY"]+1.84
        p = [(x+w*cos(a)*(1-.19*cos(2*a)),z+d*sin(a)*(1+.09*sin(3*a)))
             for a in (j*tau/20 for j in range(20))]
        for k in range(n):
            a = y+k*.731
            facade(p,a,.608,["SilverGlass","BlueGlass","Pewter"],.19)
            panel(p,a+.608,.123,"Ivory",True)
        surface(p,y+n*.731,"ContextShade")
        panel(p,y+n*.731,.19,"Ivory",True)


def roof_relief():
    """Extract small, bright roofs from Esri where OSM has no footprint.

    Group homogeneous 2px patches, exclude roads, the golf course, mapped
    roofs and parks, then fit a plan rectangle along the local block axis.
    This is approximate low-rise relief only. It never replaces a GIS way.
    """
    img = bpy.data.images["core_district_uv.jpg"]
    samples = np.empty(len(img.pixels),np.float32)
    img.pixels.foreach_get(samples)
    rgb_grid = samples.reshape(2048,2048,4)[::-1,:,:3].reshape(1024,2,1024,2,3).mean(axis=(1,3))
    brightness = rgb_grid.mean(axis=2)
    pitch = 440/1024
    mask = ((brightness>.538)&(np.ptp(rgb_grid,axis=2)<.202)) | ((rgb_grid[:,:,0]>.55)&(rgb_grid[:,:,1]<.482)&(brightness>.391))
    def cell(x):
        return int((x+EDGE)/pitch)
    for poly in [b["polygon"] for b in WAYS.values()]+list(GREENS.values())+[
            rect(-36,65,24,18),rect(-16,46,12,13),rect(-28,-9,20,19),rect(-35,31,35,23)]:
        xx,zz = zip(*poly)
        # Conservative masks prevent a roof crossing a mapped wall.
        mask[max(0,cell(min(zz))-2):cell(max(zz))+3,max(0,cell(min(xx))-2):cell(max(xx))+3] = False
    for path in ROADS.values():
        for x,z in resample(path,1):
            u,v = cell(x),cell(z)
            if 0<=u<1024 and 0<=v<1024:
                mask[max(0,v-2):v+3,max(0,u-2):u+3] = False
    rz,rx = np.indices(mask.shape)
    # Restrict detection to the residential blocks visible around the core.
    mask &= ((rx<cell(25)) | (rz<cell(-101)) | (rz>cell(161)))
    mask &= ((rx-cell(-52))**2+(rz-cell(0))**2)<(202/pitch)**2
    # Close isolated gaps inside roofs without connecting across tree belts.
    neighbours = sum(np.roll(mask.astype(np.uint8),s,axis=a) for a in (0,1) for s in (-1,1))
    mask |= neighbours==4
    mask[[0,-1],:] = False
    mask[:,[0,-1]] = False
    axes = np.array([[[cos(t),-sin(t)],[sin(t),cos(t)]] for t in np.arange(0,pi/2,pi/36)])
    roofs = []
    for j,i in zip(*np.nonzero(mask)):
        if not mask[j,i]:
            continue
        todo = [(int(i),int(j))]
        cells = []
        mask[j,i] = False
        while todo:
            a,b = todo.pop()
            cells.append((a,b))
            for u,v in ((a-1,b),(a+1,b),(a,b-1),(a,b+1)):
                if mask[v,u]:
                    mask[v,u] = False
                    todo.append((u,v))
        # Connected terraces frequently merge into one bright patch. Split
        # a long patch along its own major axis where few roof pixels remain.
        patches = [np.asarray(cells)]
        while patches:
            cells = patches.pop()
            if len(cells)<10:
                continue
            pts = (cells+.5)*pitch-EDGE
            projected = pts @ axes
            spans = np.ptp(projected,axis=1)+pitch*.84
            k = np.argmin(spans.prod(axis=1))
            w,d = spans[k]
            if min(w,d)<1.01:
                continue
            if max(w,d)>6.65 or w*d>len(cells)*pitch*pitch*1.89:
                if len(cells)<24:
                    continue
                coord = projected[k,:,int(d>w)]
                hist,bins = np.histogram(coord,bins=max(6,round(max(w,d)/pitch)))
                start = len(hist)//3
                pos = start+np.argmin(hist[start:-start])
                left = coord<(bins[pos]+bins[pos+1])/2
                if left.any() and not left.all():
                    patches.extend((cells[left],cells[~left]))
                continue
            x,z = (projected[k].min(axis=0)+projected[k].max(axis=0))*.5 @ axes[k].T
            poly = (np.array(rect(0,0,w*.965,d*.965))@axes[k].T+[x,z]).tolist()
            shade = float(np.mean(brightness[cells[:,1],cells[:,0]]))
            roofs.append((hypot(x+70,z+38),poly,shade))
    for _,poly,shade in sorted(roofs)[:1510]:
        heights = [street(*u) for u in poly]
        base = min(heights)-.044
        top = max(heights)+(rand(.69,.91) if shade<.636 else rand(1.17,1.64))
        panel(poly,base,top-base,HOMES,True)
        roof = "Roofscape" if shade>.523 else "ContextBrick"
        if rng.random()<.23:
            roof = pick(["ContextStone","Porcelain","Paving","Gravel"])
        surface(poly,top,roof)
    print("Aerial roof patches with estimated heights",min(len(roofs),1510))


def valley_lights():
    # Small clusters in distant developed areas only. Reject shaded woodland,
    # cliffs and the fully modelled core. The app fades these with streetlamps.
    sat = bpy.data.images["macro_sierra_uv.jpg"]
    values = np.empty(len(sat.pixels),np.float32)
    sat.pixels.foreach_get(values)
    photo = values.reshape(sat.size[1],sat.size[0],4)[::-1,:,:3]
    n = 0
    for _ in range(23000):
        x,z = rand(-625,1120),rand(-300,820)
        if max(abs(x),abs(z))<226:
            continue
        i,j = int((x-X0)/SPAN*sat.size[0]),int((z-Z0)/SPAN*sat.size[1])
        sample = photo[j-1:j+2,i-1:i+2]
        if sample.mean()<.445 or np.ptp(sample.mean(axis=(0,1)))>.112:
            continue
        y = ground(x,z)
        if y>47:
            continue
        w = rand(.19,.69)
        surface(rect(x,z,w*1.53,w),y+.19,"PromenadeLight")
        n += 1
        if n>=2950:
            break


def city():
    for key,b in WAYS.items():
        if key in (SOFIA,SAQQARA):
            landmark(b)
        elif key not in (AR,DA):
            skyline(b)
    nube()
    # The masterplan shows a dark L-shaped hotel above the commercial plinth,
    # with an open swimming terrace on its southern side.
    lobby = WAYS[579719169]
    y = lobby["groundY"]+lobby["heightUnits"]
    p = [(-35.9,-15.6),(-22.1,-15.6),(-22.1,-11.8),(-32.0,-11.8),(-32.0,-2.1),(-35.9,-2.1)]
    box(-27.13,-13.75,y-2.93,10.08,3.68,2.93,"Smoke")
    for k in range(9):
        facade(p,y+k*.76,.593,["BlueGlass","Smoke","Spandrel"],.21,True)
        panel(p,y+k*.76+.593,.167,"Anodized",True)
    surface(p,y+9*.76,CONC)
    box(-27.2,-6.7,street(-27.2,-6.7)-.57,9.42,10.21,2.98,"Pewter")
    deck = street(-27.2,-6.7)+2.41
    pool(-28.1,-6.26,deck,2.11,5.57)
    garden(-23.44,-6.18,deck,.6,7.44,4)
    # Offset every lamp toward the right shoulder of its carriageway.
    for route in traffic():
        pts = route["points"]
        for j in range(1,len(pts)-1,3):
            x,_,z = pts[j]
            if max(abs(x),abs(z)) > 188:
                continue
            dx,dz = pts[j+1][0]-pts[j-1][0],pts[j+1][2]-pts[j-1][2]
            k = (.69 if "Roble" in route["name"] else 1.01)/max(.001,hypot(dx,dz))
            x,z = x-dz*k,z+dx*k
            y = street(x,z)
            pole = ellipse(x,z,.023,.023,4)
            panel(pole,y,.96,"Anodized",True)
            box(x,z,y+.96,.14,.14,.075,"PromenadeLight")
    for i in range(20):
        a = tau*i/20
        x,z = -37.86+6.5*cos(a),85.7+6.6*sin(a)
        box(x,z,street(x,z),.088,.088,.35,"PromenadeLight")
    trees()
    roof_relief()


# Registered to arboleda.mx/masterplan, the Parque Residencial plan p.7
# (assets.easybroker.com/property_files/2243370/131197/PARQUES.pdf) and
# ventumpc.com/wp-content/uploads/2022/08/mapa-ubicacion.svg. The office
# buildings across Ricardo Margáin are distinct and remain in the city.
def glazing(x,z,y,w,d,h,nx,nz,penthouse=False):
    corners = rect(x,z,w,d)
    for side,(a,b) in enumerate(zip(corners,corners[1:]+corners[:1])):
        n = nx if side%2==0 else nz
        dx,dz = (b[0]-a[0])/n,(b[1]-a[1])/n
        for j in range(n):
            u,v = a[0]+j*dx,a[1]+j*dz
            f = .022/hypot(dx,dz)
            end = u+dx*(1-f),v+dz*(1-f)
            mat = pick([GOLD,GOLD,GOLD,DARK]) if penthouse else pick([WARM,SOFT,DARK,DARK,DARK])
            panel([(u,v),end],y,h,mat)
            panel([end,(u+dx,v+dz)],y,h,"Anodized")


def balustrade(p,y,closed=True,cap=BRASS):
    panel(p,y,.211,RAIL,closed)
    panel(p,y+.211,.014,cap,closed)


def pergola(x,z,y,w,d,h):
    for a in (-1,1):
        for b in (-1,1):
            box(x+a*(w/2-.05),z+b*(d/2-.05),y,.052,.052,h,BRASS)
        box(x,z+a*(d/2-.05),y+h-.065,w,.055,.065,BRASS)
    for k in range(15):
        box(x+w*(k/14-.5),z,y+h,.047,d,.047,BRASS)


def pool(x,z,y,w,d):
    box(x,z,y,w,d,.095,LIME,.06)
    surface(rect(x,z,w-.14,d-.14,.05),y+.103,WATER)


def base_block(x,z,y,w,d,top):
    box(x,z,y-.47,w,d,.55,CONC,.13)
    glazing(x,z,y+.08,w-.59,d-.58,top-y-.21,10,7)
    for side in (-1,1):
        for i in range(7):
            box(x+(w-.37)*(i/6-.5),z+side*(d/2-.134),y+.08,.122,.19,top-y-.21,STONE)
    box(x,z,y+.08,w-.92,d-.92,top-y-.21,"Smoke")
    box(x,z,top-.13,w,d,.13,LIME,.13,WOOD)


def residence(x,z,base,top,w,d,levels,style):
    arbol,ventum = style=="arbol",style=="ventum"
    nx,nz = (7,9) if arbol else (6,5) if ventum else (7,5)
    stone = "Ivory" if arbol or ventum else LIME
    recess = .476 if arbol else .562 if ventum else .474
    step = (top-base)/levels
    for k in range(levels):
        y = base+k*step
        tier = int(ventum and k>=levels-2)+int(k==levels-1)
        a,b = w-.32*tier,d-.42*tier
        glazing(x,z,y,a-2*recess,b-2*recess,step-.091,nx,nz,k==levels-1)
        box(x,z,y+step-.091,a,b,.091,stone,.034,WOOD if style=="dahlia" else STONE)
        if arbol and k in (7,16,25,31):
            # Alternating open-air garden loggias at the cantilevered corners.
            end = -1 if k%2 else 1
            for side in (-1,1):
                u,v = x+end*(a/2-.65),z+side*(b/2-.24)
                box(u,v,y,1.04,.32,.109,CONC)
                for j in range(3):
                    tree(u+(j-1)*.293,v,y+.109,rand(.28,.456))
        if style=="dahlia":
            for side in (-1,1):
                # Slatted privacy shutters terminating the walnut loggias.
                for j in range(4):
                    box(x+side*(a/2-.29-.079*j),z-side*(b/2-.11),y,
                        .038,.127,step-.091,WOOD)
        for sign in (-1,1):
            if arbol:
                for end in (-1,1):
                    u,v = x+end*(a/2-.048),z+sign*(b/2-.048)
                    balustrade([(u-end*1.53,v),(u,v),(u,v-sign*1.62)],y,False,"Anodized")
                    for path in [[(u-end*.77,v),(u-end*.754,v)],
                                 [(u,v-sign*.814),(u,v-sign*.798)]]:
                        panel(path,y,.215,"Anodized")
            else:
                balustrade([(x-sign*(a/2-.067),z+sign*(b/2-.052)),
                            (x+sign*(a/2-.067),z+sign*(b/2-.052))],y,False)
                if ventum:
                    balustrade([(x+sign*(a/2-.055),z-b*.46),
                                (x+sign*(a/2-.055),z+b*.46)],y,False)
    # Full-height piers with real depth cast shadows into each loggia.
    for sign in (-1,1):
        for axis,n,span,depth in [(0,nx,w,d),(1,nz,d,w)]:
            for j in range(n+1):
                if arbol and j in (0,n):
                    continue
                if not arbol and not ventum and j%2 and j!=n:
                    continue
                u = (j/n-.5)*(span-.154)
                v = sign*(depth/2-recess*.49+.008)
                width = .107 if arbol else .108 if ventum else .166
                if ventum and j in (0,n):
                    width = .147
                if j in (1,n-1) and arbol:
                    width = .23
                run = top-base-(2 if ventum else 1)*step
                if axis:
                    box(x+v,z+u,base,recess,width,run,stone)
                else:
                    box(x+u,z+v,base,width,recess,run,stone)
        if arbol:
            box(x+sign*(w/2-.166),z,base,.377,1.27,top-base,"Ivory")
        else:
            box(x+sign*(w/2-.163),z,base,.35,.72,top-base-step,STONE)
    if ventum:
        # Ivory return walls frame the wider end balconies in the street photo.
        for side in (-1,1):
            for end in (-1,1):
                box(x+side*(w/2-.19),z+end*(d/2-.173),base,.36,.306,
                    top-base-2*step,"Ivory")
    balustrade(rect(x,z,w-.86,d-1.04),top)


def cabana(x,z,y):
    for side in (-1,1):
        box(x+.39*side,z,y,.583,.198,.065,WOOD)
        box(x+.39*side,z,y+.065,.562,.193,.055,"Cushion")
        box(x+.39*side,z+.087,y+.12,.561,.041,.124,"Cushion")
    box(x,z-.314,y,.442,.243,.114,STONE)


def arbol():
    x,y,z = WAYS[AR]["center"]
    base_block(x,z,y,9.6,11.4,y+1.02)
    base_block(x,z,y+1.42,8.2,9.81,y+1.96)
    for s in (-1,1):
        garden(x+3.66*s,z,y+1.96,.52,6.63,5)
        garden(x,z+s*5.23,y+1.02,7.38,.55,4)
    residence(x,z,y+1.96,y+25.45,6.23,8.05,33,"arbol")
    # 687 square metres at the 5 m/unit scale, excluding the terrace.
    glazing(x,z,y+25.45,5.2,687/(25*5.2),1.02,7,7,True)
    box(x,z,y+26.47,5.52,5.65,.143,"Ivory",.092,WOOD)
    pergola(x-.87,z+.22,y+26.613,2.65,2.03,.48)
    # A recessed illuminated cornice behind the bronze brise-soleil.
    panel(rect(x,z,5.261,5.361),y+26.415,.037,"PromenadeLight",True)
    for side in (-1,1):
        for j in range(12):
            box(x+side*2.669,z-2.35+j*.096,y+25.45,.105,.028,1.015,BRASS)
    cabana(x-.87,z+.32,y+26.613)
    pool(x+1.58,z-.32,y+26.613,1.43,3.95)
    panel([(x+2.299,z-2.213),(x+2.299,z+1.575)],y+26.628,.089,WATER)
    garden(x-1.2,z-1.92,y+26.613,2.19,.44,0)
    balustrade(rect(x,z,5.43,5.56),y+26.613)


def dahlia():
    x,y,z = WAYS[DA]["center"]
    # Align the long facades with the diagonal boulevard and the shared wall
    # of Uvah. Work locally before applying one rigid plan rotation.
    p = WAYS[DA]["polygon"]
    dx,dz = p[1][0]-p[0][0],p[1][1]-p[0][1]
    length = hypot(dx,dz)
    c,s = dx/length,dz/length
    base_block(0,0,y,5.81,4.66,y+1.02)
    residence(0,0,y+1.02,y+12.32,5.52,4.07,15,"dahlia")
    for side in (-1,1):
        garden(0,side*2.19,y+1.02,4.37,.24,3)
    # Recess the drop-off underneath the main podium footprint.
    box(0,-2.122,y+.672,3.12,.404,.083,LIME,soffit=WOOD)
    box(0,-2.279,y+.637,2.87,.068,.035,BRASS)
    for side in (-1,1):
        box(side*1.433,-2.261,y+.08,.067,.077,.592,BRASS)
        box(side*.851,-2.245,y+.63,.96,.036,.021,"PromenadeLight")
    pergola(-.89,0,y+12.32,2.05,1.76,.43)
    cabana(-.891,.145,y+12.32)
    for j in range(5):
        tree(-1.66+j*.47,1.353,y+12.32,.265)
    box(-.72,1.355,y+12.32,2.39,.258,.098,LIME)
    pool(1.36,0,y+12.32,1.31,2.33)
    x,z = x+c*.71+s*.47,z+s*.71-c*.47
    B.vertices = [native(x+c*u+s*v,z+s*u-c*v,h) for u,v,h in B.vertices]
    assert all(inside(u,-v,p) for u,v,h in B.vertices if h<y+1.021)


def ventum():
    # The Ventum star sits between Botánica and the circular court, on an
    # unbuilt parcel in this OSM vintage. Leave the neighbours to the west.
    x,z = -35.92,65.11
    y = street(x,z)
    base_block(x,z,y,20.24,13.72,y+1.34)
    for dx,dz,height,n in [(-6.33,-2.11,20,23),(0,1.37,23,27),(6.43,-1.84,17,20)]:
        residence(x+dx,z+dz,y+1.34,y+height,5.35,5.03,n,"ventum")
        box(x+dx,z+dz,y+height,2.83,2.71,.38,CONC,.07)
        pergola(x+dx,z+dz,y+height+.38,2.64,1.85,.39)
    for side in (-1,1):
        garden(x,z+side*6.18,y+1.34,18.8,.74,10)
        garden(x+side*9.55,z,y+1.34,.71,10.6,6)
        for j in range(11):
            box(x+(j-5)*1.61,z+side*5.56,y+1.34,.069,.069,.32,"PromenadeLight")
    pool(x,z-3.58,y+1.34,4.61,1.71)
    for side in (-1,1):
        garden(x+side*3.214,z-3.678,y+1.34,.61,2.73,3)
        garden(x+side*5.748,z+3.189,y+1.34,3.543,.52,4)
        pergola(x+side*6.204,z+1.86,y+1.34,3.013,1.634,.594)
        cabana(x+side*6.204,z+1.86,y+1.34)
    balustrade(rect(x,z,20.12,13.6),y+1.34)


def pack_attributes(file):
    """Use signed normalized bytes with glTF's required four-byte alignment.

    Pack unit-square architectural UVs as normalized unsigned shorts.
    Preserve float positions, all GIS UVs, repeated UVs and triangle indices.
    """
    data = file.read_bytes()
    n = struct.unpack_from("<I",data,12)[0]
    g = json.loads(data[20:20+n])
    normal_views, uv_views = {}, {}
    for prim in g["meshes"][0]["primitives"]:
        acc = g["accessors"][prim["attributes"]["NORMAL"]]
        normal_views[acc["bufferView"]] = acc
        if g["materials"][prim["material"]]["name"] not in MAPS:
            uv = g["accessors"][prim["attributes"]["TEXCOORD_0"]]
            uv_views[uv["bufferView"]] = uv
    binary = bytearray()
    for index,view in enumerate(g["bufferViews"]):
        start = 28+n+view.get("byteOffset",0)
        chunk = data[start:start+view["byteLength"]]
        if index in normal_views:
            acc = normal_views[index]
            assert acc["componentType"]==5126 and len(chunk)==acc["count"]*12
            values = np.frombuffer(chunk,"<f4").reshape(-1,3)
            quant = np.zeros((len(values),4),np.int8)
            quant[:,:3] = np.rint(values*127)
            chunk = quant.tobytes()
            acc.update(componentType=5120,normalized=True)
            view["byteStride"] = 4
        elif index in uv_views:
            acc = uv_views[index]
            assert acc["componentType"]==5126 and len(chunk)==acc["count"]*8
            values = np.frombuffer(chunk,"<f4")
            if values.min()>=0 and values.max()<=1:
                chunk = np.rint(values*65535).astype("<u2").tobytes()
                acc.update(componentType=5123,normalized=True)
                view["byteStride"] = 4
        view.update(byteOffset=len(binary),byteLength=len(chunk))
        binary.extend(chunk)
        binary.extend(bytes(-len(binary)%4))
    g["buffers"][0]["byteLength"] = len(binary)
    for key in ("extensionsUsed","extensionsRequired"):
        g.setdefault(key,[]).append("KHR_mesh_quantization")
    doc = json.dumps(g,separators=(",",":")).encode()
    doc += b" "*(-len(doc)%4)
    file.write_bytes(struct.pack("<4sIII4s",b"glTF",2,28+len(doc)+len(binary),len(doc),b"JSON")
                     +doc+struct.pack("<I4s",len(binary),b"BIN\0")+binary)


def verify_glb(file, obj):
    data = file.read_bytes()
    tag, version, size, n, kind = struct.unpack_from("<4sIII4s", data)
    assert (tag,version,size,kind)==(b'glTF',2,len(data),b'JSON')
    g = json.loads(data[20:20+n])
    offset = 28+n
    assert len(g["nodes"])==1 and set(g["nodes"][0]) <= {"mesh","name"}
    assert g["nodes"][0]["mesh"]==0
    union = []
    plan_vertices = set()
    grid = {}
    triangles = 0
    for prim in g["meshes"][0]["primitives"]:
        acc = g["accessors"][prim["attributes"]["POSITION"]]
        view = g["bufferViews"][acc["bufferView"]]
        assert acc["componentType"]==5126 and acc["type"]=="VEC3"
        verts = np.ndarray((acc["count"],3),dtype="<f4",buffer=data,
                           offset=offset+view.get("byteOffset",0)+acc.get("byteOffset",0),
                           strides=(view.get("byteStride",12),4))
        if file.stem=="surrounding-city":
            plan_vertices.update((round(float(x),3),round(float(z),3)) for x,z in verts[:,[0,2]])
        label = g["materials"][prim["material"]]["name"]
        if label in MAPS:
            _,left,north,span = MAPS[label]
            uv_acc = g["accessors"][prim["attributes"]["TEXCOORD_0"]]
            uview = g["bufferViews"][uv_acc["bufferView"]]
            uv = np.ndarray((uv_acc["count"],2),dtype="<f4",buffer=data,
                offset=offset+uview.get("byteOffset",0)+uv_acc.get("byteOffset",0),
                strides=(uview.get("byteStride",8),4))
            np.testing.assert_allclose(uv,(verts[:,[0,2]]-[left,north])/span,atol=2e-7)
            np.testing.assert_allclose(uv.min(axis=0),[0,0],atol=1e-6)
            np.testing.assert_allclose(uv.max(axis=0),[1,1],atol=1e-6)
            pbr = g["materials"][prim["material"]]["pbrMetallicRoughness"]
            img = g["images"][g["textures"][pbr["baseColorTexture"]["index"]]["source"]]
            assert img["name"] in {"Sierra-bedding","Foothill-scrub","District-mineral"}
            if label=="Campestre_Esri":
                residual = [y-ground(x,z) for x,y,z in verts.astype(float)]
                assert min(residual)>-.016 and abs(max(residual)-.08)<1e-4
            else:
                grid.update({(float(x),float(z)):y for x,y,z in verts})
            print("Verified baked texture and north-up UVs",label)
        bounds = np.array([verts.min(axis=0),verts.max(axis=0)])
        np.testing.assert_allclose(bounds,[acc["min"],acc["max"]],rtol=0,atol=1e-5)
        union.append(bounds)
        triangles += g["accessors"][prim["indices"]]["count"]//3
    got = np.array([np.min(union,axis=(0,1)),np.max(union,axis=(0,1))])
    corners = np.array([yup(p) for p in obj.bound_box])
    expected = np.array([corners.min(axis=0),corners.max(axis=0)])
    np.testing.assert_allclose(got, expected,rtol=0,atol=.00001)
    mats = {m["name"]:m for m in g["materials"]}
    assert len(mats)==len(g["materials"])
    if file.stem.startswith("tower"):
        assert {WARM,SOFT,GOLD,DARK,RAIL,STONE,LIME,BRASS,WOOD,CONC,WATER} <= mats.keys()
        glass = mats[DARK]["pbrMetallicRoughness"]
        np.testing.assert_allclose([glass["roughnessFactor"],glass["metallicFactor"]],[.06,.32])
    if file.stem=="surrounding-city":
        assert CITY in mats
        for key,b in WAYS.items():
            if key not in (AR,DA):
                assert all(tuple(p) in plan_vertices for p in b["polygon"]), key
        # The courtyard should land over the ring independently observed in
        # the north-up photograph. The nearby circular water feature is SW.
        ring = np.array(WAYS[RING]["polygon"])
        px = ((ring.min(axis=0)+ring.max(axis=0))*.5/440+.5)*2048
        assert np.linalg.norm(px-[850,1420])<6
        print("Verified 236 original context footprints. Ring center in Esri pixels",px)
    for name in mats.keys() & GLOWS.keys():
        color, strength = GLOWS[name]
        np.testing.assert_allclose(mats[name]["emissiveFactor"],np.array(rgb(color)[:3])*strength,atol=1e-5)
    for img in g["images"]:
        buf = g["bufferViews"][img["bufferView"]]
        start = offset+buf.get("byteOffset",0)
        assert img["mimeType"] in ("image/jpeg","image/png") and "uri" not in img
        assert data[start:start+buf["byteLength"]] == (CACHE/(img["name"]+
            (".png" if img["mimeType"]=="image/png" else ".jpg"))).read_bytes()
    for key in mats.keys() & (GLASS|MINERAL|set(LEAVES)):
        info = mats[key]
        assert "baseColorTexture" in info["pbrMetallicRoughness"]
        if key in MINERAL:
            assert "metallicRoughnessTexture" in info["pbrMetallicRoughness"] and "normalTexture" in info
        if key in LEAVES:
            assert info["alphaMode"]=="MASK" and info["doubleSided"]
        if key in GLOWS:
            assert "emissiveTexture" in info
    if file.stem=="terrain-and-sierra":
        surveyed = [[grid[X0+i*STEP,Z0+j*STEP] for i in range(161)] for j in range(161)]
        np.testing.assert_allclose(surveyed,H,rtol=0,atol=.00003)
        assert all("normalTexture" in mats[k] for k in ("Sierra_Esri","Sierra_Foothills"))
        for img in ("Sierra-normal","Sierra-bedding","District-mineral"):
            assert tuple(bpy.data.images[img+".jpg"].size)==(2048,2048)
    print(file.name,len(data),"bytes,",triangles,"triangles,",len(mats),"materials, verified",got.tolist(),flush=True)
    return got.astype(float),triangles


def build():
    global B
    assets = {}
    triangles = 0
    for name,gen in [("terrain-and-sierra",terrain),("surrounding-city",city),("tower-arbol",arbol),
                     ("tower-dahlia",dahlia),("tower-punto-central",ventum)]:
        rng.seed(91738+len(assets))
        B = Batch(name)
        gen()
        obj = B.finish()
        bpy.context.view_layer.update()
        bpy.ops.object.select_all(action='DESELECT')
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        path = OUT / (name+".glb")
        result = bpy.ops.export_scene.gltf(filepath=str(path), export_format='GLB', export_yup=True,
            use_selection=True, export_animations=False, export_texcoords=True, export_normals=True,
            export_skins=False, export_morph=False, export_cameras=False, export_lights=False,
            export_materials='EXPORT')
        assert result=={'FINISHED'}
        pack_attributes(path)
        assets[name],count = verify_glb(path,obj)
        triangles += count
    total = sum((OUT/(name+".glb")).stat().st_size for name in assets)
    print("Combined GLB size",total,"triangles",triangles,flush=True)
    assert triangles<360_000,triangles
    towers = {}
    for ident,name,delta in [("torre-arbol","tower-arbol",(-37,13,-48)),
                             ("torre-dahlia","tower-dahlia",(-34,11,7)),
                             ("punto-central","tower-punto-central",(-41,19,-36))]:
        lo,hi = assets[name]
        center = (lo+hi)/2
        pin = center.copy()
        pin[1] = hi[1]+2.78
        if ident=="punto-central":
            pin[2] = 66.48
        # In Three.js the view right vector is forward x world-up.
        # Aim to the right by half the open drawer width at 1280 px.
        offset = np.array([delta[2]*.235,1.36,-delta[0]*.235])
        target = center+offset
        towers[ident] = dict(modelUrl="/models/"+name+".glb",center=center.tolist(),
            pinPosition=pin.tolist(),cameraPosition=(center+delta).tolist(),
            cameraTarget=target.tolist(),heightUnits=hi[1]-lo[1])
    presets = dict(overview=dict(position=[-145,65,-127],target=[5,31,23]),
                   arboleda=dict(position=[-79,33,-28],target=[-16,15,33]),
                   skylineLow=dict(position=[30,12,-36],target=[0,14,42]))
    manifest = dict(scaleMetersPerUnit=5,cameraPresets=presets,towers=towers,trafficPaths=traffic(),
                    emissiveMaterials=dict(hero=[WARM,SOFT,GOLD],context=[CITY]))
    path = OUT/"scene-manifest.json"
    path.write_text(json.dumps(manifest,indent=2,ensure_ascii=False)+"\n",encoding="utf8")
    saved = json.loads(path.read_text())
    dg = bpy.context.evaluated_depsgraph_get()
    buildings = BVHTree.FromObject(bpy.data.objects["surrounding-city"],dg)
    for key,tower in saved["towers"].items():
        lo,hi = assets[Path(tower["modelUrl"]).stem]
        obj = bpy.data.objects[Path(tower["modelUrl"]).stem]
        assert not buildings.overlap(BVHTree.FromObject(obj,dg)), key
        assert tower["heightUnits"]==hi[1]-lo[1]
        assert np.array_equal(tower["center"],(lo+hi)/2)
        assert tower["pinPosition"][1]==hi[1]+2.78
        assert all(lo[i]<=tower["pinPosition"][i]<=hi[i] for i in (0,2))
        for pos,aim in [(tower["cameraPosition"],tower["cameraTarget"]),
                        (presets["overview"]["position"],presets["overview"]["target"])]:
            eye = np.array(pos,dtype=float)
            origin = Vector(native(eye[0],eye[2],eye[1]))
            for height in (-.35,0,.35):
                x,y,z = tower["center"]
                direction = Vector(native(x,z,y+height*tower["heightUnits"]))-origin
                hit = scene.ray_cast(dg,origin,direction.normalized(),distance=direction.length)
                assert hit[0] and hit[4].name==obj.name,(key,hit[4])
            fwd = np.array(aim)-eye
            fwd /= np.linalg.norm(fwd)
            right = np.cross(fwd,[0,1,0])
            right /= np.linalg.norm(right)
            up = np.cross(right,fwd)
            pin = np.array(tower["pinPosition"])+[0,.4,0]-eye
            scale = (pin @ fwd)*tan(radians(20))
            print(key,"pin px",round(640+360*(pin @ right)/scale),round(360-360*(pin @ up)/scale))
            assert abs(pin @ up)<.99*scale and abs(pin @ right)<.96*scale*16/9
    for path in saved["trafficPaths"]:
        for x,y,z in path["points"]:
            assert abs(street(x,z)+.05-y)<.0002
    assert total<15_000_000,total
    print("Verified all centers, pins, tower sightlines, context clearance and 8 road paths.")
    return presets["overview"]


with tempfile.TemporaryDirectory(prefix="san-pedro-") as cache:
    CACHE = Path(cache)
    bake_land()
    bake_finishes()
    bake_leaves()
    bake_houses()
    overview = build()
    for img in bpy.data.images:
        if Path(img.filepath).parent == CACHE:
            img.pack()


def view_vector(coords):
    return Vector((coords[0],-coords[2],coords[1]))


def previews(preset):
    # Lighting, sky and distance haze belong exclusively to these proof renders.
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 36
    scene.cycles.filter_width = .93
    scene.cycles.seed = 512
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 5
    scene.cycles.diffuse_bounces = 2
    scene.cycles.glossy_bounces = 2
    scene.cycles.transparent_max_bounces = 6
    scene.render.resolution_x, scene.render.resolution_y = 1280,720
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    scene.render.dither_intensity = 1.0
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = 'AgX - Medium High Contrast'
    cam = bpy.data.cameras.new("Site camera")
    camera = bpy.data.objects.new("Overview",cam)
    scene.collection.objects.link(camera)
    scene.camera = camera
    cam.clip_end = 4000
    cam.angle = 2*atan(16/9*tan(radians(20)))
    camera.location = view_vector(preset["position"])
    camera.rotation_euler = (view_vector(preset["target"])-camera.location).to_track_quat('-Z','Y').to_euler()
    sun = bpy.data.lights.new("Key", "SUN")
    obj = bpy.data.objects.new("Key",sun)
    scene.collection.objects.link(obj)
    obj.rotation_euler = Vector((.76,-.48,-.69)).to_track_quat('-Z','Y').to_euler()
    sun.angle = radians(1.6)
    world = scene.world = bpy.data.worlds.new("Santa Catarina valley")
    nodes, link = world.node_tree.nodes, world.node_tree.links.new
    bg = nodes.get("Background")
    tex = nodes.new("ShaderNodeTexCoord")
    sep = nodes.new("ShaderNodeSeparateXYZ")
    link(tex.outputs["Normal"],sep.inputs[0])
    remap = nodes.new("ShaderNodeMapRange")
    remap.inputs[1].default_value = -.242
    remap.inputs[2].default_value = -.018
    link(sep.outputs["Z"],remap.inputs[0])
    ramp = nodes.new("ShaderNodeValToRGB")
    link(remap.outputs[0],ramp.inputs[0])
    link(ramp.outputs[0],bg.inputs[0])
    haze = {}
    for name,m in M.items():
        nodes, link = m.node_tree.nodes,m.node_tree.links.new
        distance = nodes.new("ShaderNodeCameraData")
        remap = nodes.new("ShaderNodeMapRange")
        remap.inputs[1].default_value = 196
        remap.inputs[2].default_value = 2100
        remap.inputs[4].default_value = .49
        link(distance.outputs["View Distance"],remap.inputs[0])
        mix = nodes.new("ShaderNodeMixShader")
        fog = nodes.new("ShaderNodeEmission")
        link(remap.outputs[0],mix.inputs[0])
        link(nodes["Principled BSDF"].outputs[0],mix.inputs[1])
        link(fog.outputs[0],mix.inputs[2])
        link(mix.outputs[0],nodes["Material Output"].inputs["Surface"])
        haze[name] = fog
    for evening in [False,True]:
        moment = "evening" if evening else "day"
        sun.energy = 1.2 if evening else 4.4
        sun.color = rgb("9ac2ff" if evening else "fff0d6")[:3]
        bg.inputs["Strength"].default_value = .73 if evening else .88
        ramp.color_ramp.elements[0].color = rgb("263964" if evening else "4380bd")
        ramp.color_ramp.elements[1].color = rgb("a3a3bf" if evening else "dbe9f8")
        for name,m in M.items():
            haze[name].inputs[0].default_value = rgb("647198" if evening else "82a3c3")
            haze[name].inputs[1].default_value = .74 if evening else .89
            if name in GLOWS:
                power = {GOLD:5.2,WARM:4.4,SOFT:1.78,CITY:2.9,HOMES:2.7,"PromenadeLight":7.5}
                p = m.node_tree.nodes["Principled BSDF"].inputs
                p["Emission Strength"].default_value = power[name] if evening else GLOWS[name][1]*.12
        scene.view_settings.exposure = -.03 if evening else .10
        scene.render.filepath = str(HERE/f"preview_{moment}.png")
        bpy.ops.render.render(write_still=True)


if "--models-only" not in sys.argv:
    previews(overview)

