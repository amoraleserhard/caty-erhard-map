"""Build just the 2026 infill and listing models in Blender 5.

Plans are east/south, elevation last, five metres per unit. Dimensions and
locations transcribed from arboleda_2026_dossier.json. Unsurveyed facade,
landscape and amenity details are interpretations of the supplied masterplan
and Moneo Brock's Ventum elevations. No online or private inputs required.
Mesh, texture baking and GLB packing utilities adapted from build_san_pedro_3d.
Run with blender --background --python scripts/build_2026_hero_and_corridor.py
Append -- --models-only to skip proofs.
"""
from pathlib import Path
from math import sin, cos, pi, tau, radians, hypot
import json
import random
import struct
import sys
import tempfile

import bpy
import numpy as np
from mathutils import Vector

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "public" / "models"
OUT.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
rng = random.Random(91738)
rand = rng.uniform
pick = rng.choice
M = {}
DARK, WARM, SOFT, GOLD = "FacadeGlass_Dark", "WindowGlow_Warm", "WindowGlow_Soft", "WindowGlow_Penthouse"
STONE, LIME, CONC, BRASS, WOOD = ["Facade_" + s for s in ("Travertine", "Limestone", "Concrete", "Bronze", "Timber")]
RAIL, WATER, CITY = "Railing_Glass", "Water_Pool_Hero", "ContextWindowGlow"
LEAVES = ["LiveOak", "Laurel", "Ash", "Evergreen", "Olive"]
GLOWS = {WARM: ("ffcf8b", .15), SOFT: ("ffe3b8", .1), GOLD: ("ffbe6b", .21),
         CITY: ("ffd599", .11), "PromenadeLight": ("ffce84", .5)}


def rgb(code):
    def linear(c):
        c = int(c, 16) / 255
        return c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4
    return tuple(linear(code[i:i+2]) for i in (0, 2, 4)) + (1.,)


def material(name, color, rough=.76, metal=0, alpha=1):
    m = bpy.data.materials.new(name)
    # Keep open sheets visible from both sides. Cull opaque solids on the GPU.
    m.use_backface_culling = name not in {RAIL,BRASS,"Anodized","Bark",WOOD,"Slate"}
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



PARK = "Water_Pool_Park"
CLAD = "Champagne"
BACK = "Drapery"
SILVER = "Glass_Platinum"
MINERAL = {STONE,LIME,CLAD,"Paving","Brick","Basalt","Ivory","Sand"}
SOFIA, STEEL = "FacadeGlass_Sofia", "Graphite"
GLASS = { "Glass_Midnight", BACK, CITY, WARM, SOFT, GOLD, SILVER, "Glass_Shadow", "Glass_Amber"}
material(SOFIA,"a6d2eb",.083,.48,.32)
material("Facade_Bronze_Satin","b69972",.35,.57)
material("Glass_Midnight","6286a1",.12,.48)
material(STEEL,"323e49",.34,.48)
material("Pearl","edece6",.27,.32)
material("Evergreen","375842")
material("Olive","99a366")
material("Sand","dec5aa")
material("Cove","ffd499",.62)
material(DARK,"426179",.082,.43,.423)
material(RAIL,"6d9dad",.09,.35,.54)
material(SILVER,"d1edff",.074,.5)
material("Glass_Shadow","84949f",.10,.34)
material("Glass_Amber","b4a79a",.115,.34)
material(BACK,"a2a5a1",.57)
for key in (CITY,WARM,SOFT,GOLD):
    material(key,"c4bab0",.11,.25)
for key in (WATER,PARK):
    material(key,"1cb5bb",.095,.22)
material(BRASS,"806143",.32,.62)
material("Anodized","3b302b",.31,.51)
material("Slate","83909b",.32,.64)
for key,value in {
    STONE:"e0c9a6", LIME:"f2e4ca", CLAD:"ccb390", "Ivory":"f8f1e3",
    CONC:"a19584", WOOD:"ae7046", "PromenadeLight":"ffe8bb",
    "LiveOak":"476535", "Laurel":"6a7b42", "Ash":"829455",
    "Bark":"574433", "Understory":"30432a", "Paving":"d7cdbb", "Brick":"cd997c",
    "Basalt":"65594f","Meadow":"859b58","Myrtle":"56683c","Cushion":"f5e6cd",
    "Coping":"c3b399","Drive":"736f67","Stucco":"e2dacc"
}.items():
    material(key,value)
M["Cushion"].use_backface_culling = False
M[STEEL].use_backface_culling = False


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
            elif name in {"Meadow","Myrtle","Drive"}:
                mapping = [(x/14,v/14) for x,v,_ in coords]
            elif name in GLASS and len(coords)==4 and coords[0][2]!=coords[1][2]:
                a,b,c,d = coords
                length = hypot(d[0]-a[0],d[1]-a[1])
                bays = max(1,round(length/1.1))
                u = jitter.randrange(8)/8
                v = 1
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


def bake_finishes():
    n = 256
    u = (np.arange(n,dtype=np.float32)[None,:]+.5)/n
    v = u.T
    grain,pores,wash = [noise(n,p) for p in (1,4,25)]
    vein = np.sin(126*v+2.1*wash+.27*pores)+.44*np.sin(v*537+wash)
    joint = ((u*4%1<.019)|(v*3%1<.016))
    under = .21*np.exp(-v*17)+.25*np.exp(-(1-v)*10)
    relief = .027*grain+.021*pores+.018*wash+.019*vein-.13*joint
    blocks = noise_rng.uniform(-.062,.06,(3,4))[(v*3).astype(int),(u*4).astype(int)]
    # Iron-rich strata and lighter calcite veins cross the individual cut blocks.
    stratum = np.tanh(1.6*wash+.38*vein)
    stone = (.93+blocks+relief-under)[:,:,None]*np.array([1,.993,.981])
    stone += stratum[:,:,None]*np.array([.013,-.004,-.032])
    albedo = bake("Ashlar",stone,88)
    orm = bake("Ashlar-ORM",np.stack([np.ones_like(grain),.77+relief,np.zeros_like(grain)],2),80,True)
    normals = bake("Ashlar-normal",normal_map(relief*1.32),82,True)
    for key in MINERAL:
        texture(key,albedo,tint=True)
        texture(key,orm,"Roughness")
        texture(key,normals,"Normal")
    timber = noise_rng.uniform(.79,.96,16)[(v*16).astype(int)]+.047*np.sin(v*514+wash*2)+.033*grain-.23*(v*16%1<.064)
    texture(WOOD,bake("Walnut",np.repeat(timber[:,:,None],3,axis=2)),tint=True)
    # Eight apartments across the strip, each with three separate panes.
    # UVs select complete bays. Occlusion, drapes and lamps share mullion masks.
    x = (np.arange(768)[None,:]+.5)/96
    y = (np.arange(96)[:,None]+.5)/96
    pane = (3*x).astype(int)
    t = (3*x)%1
    frame = (t<.04)|(t>.965)|(y<.055)|(y>.927)
    curtain = t < noise_rng.uniform(0,.88,24)[pane]
    folds = .78+.21*np.sin(t*47+pane+.54*np.sin(8*t+y))
    ambient = (.34+.66*np.sin(np.pi*y)**.48)*(.84+.16*np.sin(np.pi*t))
    reflect = (.95+.11*np.cos(4*x+3*y)+.057*np.sin(31*x+y*2)
               +.15*(.5-y)+.15*curtain*folds)*ambient
    reflection = reflect[:,:,None]*np.array([.415,.519,.577])
    reflection += (curtain*folds*ambient)[:,:,None]*np.array([.21,.142,.065])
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

    n = 512
    grass = .82+.064*noise(n,1)+.036*noise(n,4)+.041*noise(n,24)+.052*noise(n,61)
    turf = bake("Buffalograss",np.repeat(grass[:,:,None],3,axis=2),82)
    for name in ("Meadow","Myrtle","Drive"):
        texture(name,turf,tint=True)


def bake_leaves():
    # Ragged sprays of individually lit leaflets. Opaque cutouts depth-test
    # against each other, including the crossed sheets of an upright cypress.
    n = 128
    u = np.linspace(-1,1,n)[None,:]
    v = u.T
    leaf,tuft,branch = [noise(n,p) for p in (1,4,12)]
    # Taper the alpha mask before the UV boundary, even on dense tufts.
    silhouette = np.hypot(u,v)+.071*leaf+.095*tuft+.114*branch
    silhouette += .46*np.maximum(0,(np.maximum(abs(u),abs(v))-.82)/.18)
    mask = (silhouette<.826)&(leaf+.61*tuft>-1.44)
    luminance = np.clip(.81-.19*v+.16*tuft+.136*leaf+.097*branch,.34,1)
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
        # Staggered lateral fans around a tall leader, with shaded lower forks.
        if h>1:
            for j in range(7):
                angle = phase+j*2.4
                radius = h*(.102-.01*j)
                u,v = x+radius*cos(angle),z+radius*sin(angle)
                level = y+h*(.3+.098*j)
                spray(u,v,level,radius*1.32,h*.159,angle+pi/2,1.16,
                      ("Evergreen","LiveOak","Laurel")[j//3])
                i = len(B.vertices)
                B.vertices.extend([native(x,z,level-h*t) for t in (.17,.12)]+[native(u,v,level)])
                B.face((i,i+1,i+2),"Bark")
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
        if h>1:
            # Fork again above the primary bough. Smaller sun-facing leaf
            # clusters break the silhouette independently of the lower crown.
            a = angle+(.61 if k%2 else -.72)
            r = h*.156
            px,pz = u+r*cos(a),v+r*sin(a)
            i = len(B.vertices)
            B.vertices.extend([native(u,v,level),native(u,v,level-h*.057),
                               native(px,pz,level+h*.129)])
            B.face((i,i+1,i+2),"Bark")
            spray(px,pz,level+h*.129,width*.65,h*.169,a+.79,.68,
                  "Ash" if cos(a)<-.3 else "Laurel")
        spray(u,v,level,width,h*.259,angle+pi/2,rand(.48,1.32),tone)
        spray(u,v,level-h*.07,width*.97,h*.295,angle,rand(-.49,.28),
              pick([tone,"LiveOak","Understory"]))
    spray(x,z,y+h*.82,h*.438,h*.246,phase,.84,pick(["Ash",tone]))
    spray(x,z,y+h*.79,h*.401,h*.334,phase+1.41,-.45,tone)


def garden(x,z,y,w,d,count,scale=1):
    box(x,z,y,w,d,.105,STONE,.04)
    start = len(B.vertices)
    box(x,z,y+.105,w-.065,d-.065,.076,"Bark",.09)
    for j in range(count):
        t = (j+.5)/count-.5
        tree(x+t*max(w-d,0),z+t*max(d-w,0),y+.18,scale*rand(.52,1.12))
    # Keep rooftop planting inside its parapet and the surveyed plan bounds.
    for j in range(start,len(B.vertices)):
        u,v,h = B.vertices[j]
        B.vertices[j] = (x+w*.5*np.tanh((u-x)*2/w) if w<1 else u,
                         -z+d*.5*np.tanh((v+z)*2/d) if d<1 else v,h)

def balustrade(p,y,closed=True,cap=BRASS):
    panel(p,y,.211,RAIL,closed)
    panel(p,y+.211,.014,cap,closed)


def pergola(x,z,y,w,d,h):
    for a in (-1,1):
        for b in (-1,1):
            box(x+a*(w/2-.05),z+b*(d/2-.05),y,.052,.052,h,BRASS)
        box(x,z+a*(d/2-.05),y+h-.065,w,.055,.065,BRASS)
    for k in range(15):
        box(x+w*(k/14-.5),z,y+h,.047,d,.047,WOOD)


def agave(x,z,y):
    base = B.ring(ellipse(x,z,.074,.074,8),y)
    rim = B.ring(ellipse(x,z,.106,.106,8),y+.138)
    sides(base,rim,"Sand")
    B.face(rim[::-1],"Understory")
    for j in range(11):
        a = j*2.4
        r = .168-.011*j
        i = len(B.vertices)
        for t in (-.028,.028):
            B.vertices.append(native(x+t*sin(a),z-t*cos(a),y+.139))
        B.vertices.append(native(x+r*cos(a),z+r*sin(a),y+.209+.016*j))
        B.face((i,i+1,i+2),"Olive" if j%3 else "Evergreen")


def screen(x,z,y,w):
    panel([(x-w/2,z),(x+w/2,z)],y,.337,RAIL)
    for side in (-1,1):
        u = x+side*w/2
        box(u,z,y,.037,.043,.344,BRASS)
        box(u,z,y+.255,.042,.048,.063,"PromenadeLight")
        agave(u,z+.166,y)


def cabana(x,z,y):
    for side in (-1,1):
        box(x+.39*side,z,y,.583,.198,.065,WOOD)
        box(x+.39*side,z,y+.065,.562,.193,.055,"Cushion")
        box(x+.39*side,z+.087,y+.12,.561,.041,.124,"Cushion")
    box(x,z-.314,y,.442,.243,.114,STONE)

def pack_attributes(file):
    """Use signed normalized bytes with glTF's required four-byte alignment.

    Pack unit-square architectural UVs as normalized unsigned shorts.
    Preserve float positions, repeated UVs and triangle indices.
    """
    data = file.read_bytes()
    n = struct.unpack_from("<I",data,12)[0]
    g = json.loads(data[20:20+n])
    # Blender exports tangents even without a normal map and empty UVs on
    # plain metals. Remove only unused streams, retaining water shader UVs.
    primitives = g["meshes"][0]["primitives"]
    for prim in primitives:
        mat = g["materials"][prim["material"]]
        if "normalTexture" not in mat:
            prim["attributes"].pop("TANGENT",None)
        if "Texture" not in json.dumps(mat) and mat["name"] not in (WATER,PARK):
            prim["attributes"].pop("TEXCOORD_0",None)

    def compact(key,refs):
        active = sorted({obj[field] for obj,field in refs})
        remap = {old:i for i,old in enumerate(active)}
        g[key] = [g[key][old] for old in active]
        for obj,field in refs:
            obj[field] = remap[obj[field]]

    compact("accessors",[(p,"indices") for p in primitives]+
            [(p["attributes"],k) for p in primitives for k in p["attributes"]])
    compact("bufferViews",[(a,"bufferView") for a in g["accessors"]+g["images"]])
    normal_views, uv_views, tangent_views = {}, {}, {}
    for prim in g["meshes"][0]["primitives"]:
        acc = g["accessors"][prim["attributes"]["NORMAL"]]
        normal_views[acc["bufferView"]] = acc
        if "TANGENT" in prim["attributes"]:
            tan = g["accessors"][prim["attributes"]["TANGENT"]]
            tangent_views[tan["bufferView"]] = tan
        if "TEXCOORD_0" in prim["attributes"]:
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
        elif index in tangent_views:
            acc = tangent_views[index]
            assert acc["componentType"]==5126 and len(chunk)==acc["count"]*16
            chunk = np.rint(np.frombuffer(chunk,"<f4")*127).astype("i1").tobytes()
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



# Local plans are rigidly transformed only after all detail has been modelled.
def place(start,x,z,ground=0,angle=0):
    c,s = cos(angle),sin(angle)
    for i in range(start,len(B.vertices)):
        u,v,h = B.vertices[i]
        B.vertices[i] = native(x+c*u+s*v,z+s*u-c*v,ground+h)


def edges(p):
    return zip(p,p[1:]+p[:1])


def shrink(p,f):
    return [(x*f,z*f) for x,z in p]


def ledge(x,z,y,w,d,h,stone=LIME,cut=.055):
    """Downstand with a small chamfer catching light above the teak false ceiling."""
    bevel = min(.019,h*.23)
    p = rect(x,z,w,d,cut)
    inner = rect(x,z,w-2*bevel,d-2*bevel,max(.006,cut-.006))
    a = B.ring(inner,y-h)
    b = B.ring(p,y-h+bevel)
    c = B.ring(p,y-bevel)
    e = B.ring(inner,y)
    B.face(a,WOOD)
    sides(a,b,stone)
    sides(b,c,stone)
    sides(c,e,stone)
    B.face(e[::-1],"Paving")


def pool(x,z,y,w,d,mat=WATER):
    box(x,z,y,w,d,.047,"Basalt",.08)
    surface(rect(x,z,w-.12,d-.12,.055),y+.052,mat)
    for sign in (-1,1):
        box(x,z+sign*(d/2-.035),y+.045,w,.07,.055,"Ivory")
        box(x+sign*(w/2-.035),z,y+.045,.07,d-.14,.055,"Ivory")


def rooms(p,y,h,hero=True,pent=False,glass="Glass_Shadow",density=.22,skin=None):
    """Lit suites are groups of panes with a separate cut-out emission map."""
    if skin:
        panel(p,y,h,skin,True)
        p = shrink(p,.951)
    for side,(a,b) in enumerate(edges(p)):
        dx,dz = b[0]-a[0],b[1]-a[1]
        count = max(1,round(hypot(dx,dz)/.91))
        preferred = rng.randrange(count)
        for j in range(count):
            start = (a[0]+dx*j/count,a[1]+dz*j/count)
            end = (a[0]+dx*(j+1)/count,a[1]+dz*(j+1)/count)
            light = rng.random()<density
            if pent and (j==preferred and (count>1 or side%5 in (1,2))):
                light = True
            mat = pick([glass,glass,glass,"Glass_Amber"]) if not hero else BACK
            if light:
                mat = CITY if not (hero or skin) else GOLD if pent else pick([WARM,SOFT,SOFT])
            if (hero or skin) and (light or (side+j)%3==1):
                # A folded linen return stands between the pane and the back
                # wall. Local outward normals also follow the curved façades.
                scale = .081/hypot(dx,dz)
                u,v = start
                a1 = (u+dz*scale,v-dx*scale)
                a2 = (a1[0]+dx*.147/count,a1[1]+dz*.147/count)
                panel([start,a1,a2],y+.018,h-.045,"Cushion")
            panel([start,end],y,h,mat)


def envelope(x,z,w,d,bottom,top,nx,nz):
    """Continuous front glass. Each floor has an independent back wall,
    slab and ceiling. The bronze T sections stand proud of the reveal."""
    p = rect(x,z,w,d)
    panel(p,bottom,top-bottom,DARK,True)
    for i,(a,b) in enumerate(edges(p)):
        n = nz if i%2 else nx
        for k in range(n):
            u = a[0]+(b[0]-a[0])*k/n
            v = a[1]+(b[1]-a[1])*k/n
            box(u,v,bottom,.087 if i%2 else .022,.022 if i%2 else .087,top-bottom,"Anodized")
            # Slim pressure caps on the outer face of the recessed dark T.
            if k:
                sign = 1 if i in (1,2) else -1
                box(u+sign*.047*(i%2),v+sign*.047*(1-i%2),bottom,
                    .014 if i%2 else .034,.034 if i%2 else .014,top-bottom,"Facade_Bronze_Satin" if k%4==1 else BRASS)


def floorplate(x,z,y,w,d,h,pent=False):
    rooms(rect(x,z,w-.42,d-.42),y,h,True,pent,density=.32)
    # Warm timber reveals and bounced light on the underside of the slab.
    B.face(B.ring(rect(x,z,w-.018,d-.018),y+h-.008),"Cove")
    for sign in (-1,1):
        for axis in (0,1):
            a,b = (d,w) if axis else (w,d)
            v = sign*(b*.5-.105)
            run = [(-a*.454,v),(a*.454,v)]
            if axis:
                run = [(q,p) for p,q in run]
            if (sign>0) != bool(axis):
                run.reverse()
            panel([(x+u,z+t) for u,t in run],y+h-.055,.04,"Cove")
    # Recess corner suites behind the outer pane, including the return.
    for sign in (-1,1):
        if pent or rng.random()<.48:
            length = rand(.57,1.19)
            u = x+sign*(w/2-.138)
            v = z-sign*(d/2-.138)
            glow = GOLD if pent else pick([WARM,SOFT])
            panel([(u-sign*length,v),(u,v),(u,v+sign*.69)],y+.022,h-.086,glow)
            box(u-sign*length*.5,v,y+h-.075,length,.09,.024,WOOD)
    # Perimeter recess, apartment party walls and pale blinds behind the curtain wall.
    for side in (-1,1):
        for axis in (0,1):
            span,depth = (w,d) if not axis else (d,w)
            u = side*span*.21
            v = side*(depth/2-.115)
            if axis:
                box(x+v,z+u,y,.216,.034,h,"Coping")
            else:
                box(x+u,z+v,y,.034,.216,h,"Coping")
            if rng.random()<.42:
                t = rand(-.34,.34)*span
                a = side*(depth/2-.043)
                length = rand(.29,.83)
                if axis:
                    panel([(x+a,z+t),(x+a,z+t+length*side)],y+.025,h-.045,WOOD)
                else:
                    panel([(x+t,z+a),(x+t+length*side,z+a)],y+.025,h-.045,WOOD)


def lobby(x,z,y,w,d,h,stone,hero=True):
    box(x,z,y,w-.83,d-.83,h-.078,"Basalt")
    rooms(rect(x,z,w-.68,d-.68),y,h-.077,hero,density=.27)
    for axis in (0,1):
        span,depth = (w,d) if not axis else (d,w)
        n = max(3,round(span/1.43))
        for k in range(n+1):
            u = (k/n-.5)*(span-.45)
            for sign in (-1,1):
                v = sign*(depth/2-.195)
                if axis:
                    box(x+v,z+u,y,.29,.135,h-.08,stone)
                else:
                    box(x+u,z+v,y,.135,.29,h-.08,stone)
    ledge(x,z,y+h,w,d,.097,stone,.17)


def plinth(x,z,w,d):
    box(x,z,-2.5,w,d,2.505,"Basalt",.18)


def mechanical(x,z,y,w,d,h,mat=CLAD):
    box(x,z,y,w,d,h-.023,mat,.07)
    box(x,z,y+h-.045,w+.07,d+.07,.045,"Ivory")
    # Paired intake grilles sit below a parapet of pale coping.
    n = 1 if w<1.95 else 2 if d>w*.7 else 3
    for i in range(n):
        u = x+((i+.5)/n-.5)*w*.832
        if mat=="Ivory" or mat=="Brick" or d<1.6:
            plate(ellipse(u,z,min(w/n,d)*.297,min(w/n,d)*.297,14),y+h,.01,"Basalt")
            for j in range(5):
                t = tau*j/5
                surface([(u,z),(u+.217*cos(t),z+.217*sin(t)),(u+.181*cos(t+.87),z+.181*sin(t+.87))],y+h+.017,"Slate")
        else:
            box(u,z,y+h,w*.71/n,d*.72,.009,"Basalt")
            for k in range(9):
                box(u,z+(k-4)*d*.076,y+h+.009,w*.685/n,.041,.008,"Slate")


def arbol():
    plinth(0,0,10.85,13.65)
    pitch = .73
    for k in range(5):
        w,d = 10.85-.88*k,13.65-.96*k
        lobby(0,0,k*pitch,w,d,pitch,STONE)
        y = (k+1)*pitch
        for sign in (-1,1):
            garden(sign*(w/2-.19),.52*sign,y,.32,d-1.58,8)
            if k!=0 or sign==1:
                garden(0,sign*(d/2-.205),y,w-1.05,.35,6)
    # Project the swimming terrace into the park at the first setback.
    ledge(0,-6.73,pitch+.008,6.97,1.56,.16)
    pool(0,-6.69,pitch,5.63,1.29)
    for j in (-1,0,1):
        chaise(j*.58,-5.71,pitch+.008)
    for sign in (-1,1):
        garden(3.13*sign,-6.7,pitch,.47,1.36,3)
    bottom,top = pitch*5,24.43
    # Levels 6–34. Paired front bays flank a deeply recessed vertical reveal.
    envelope(0,0,5.42,7.34,bottom,top,13,17)
    for k in range(29):
        y = bottom+(top-bottom)*k/29
        step = (top-bottom)/29
        floorplate(0,0,y,5.42,7.34,step-.076)
        ledge(0,0,y+step,5.86,7.73,.063,STONE if k%6==2 else CLAD)
        # The two full-height projecting oriels are unequal on the long elevations.
        for side in (-1,1):
            for axis in (0,1):
                for half in (-1,1):
                    span = 1.94 if axis else 1.29
                    center = half*(span/2+.347)
                    distance = (3.038 if axis else 4.037)+(.048 if half==side else -.03)
                    start = len(B.vertices)
                    outline = rect(center,side*(distance-.177),span,.39)
                    panel(outline,y,step-.072,DARK,True)
                    pane = pick([SILVER,"Glass_Shadow",BACK,SOFT,WARM])
                    panel(rect(center,side*(distance-.177),span-.126,.22),y,step-.072,pane,True)
                    box(center,side*(distance+.022),y,.025,.031,step-.08,
                        BRASS if k%3 else "Facade_Bronze_Satin")
                    box(center,side*(distance-.163),y+step-.08,span+.04,.439,.074,CLAD)
                    if axis:
                        place(start,0,0,0,pi/2)
        for sx in (-1,1):
            for sz in (-1,1):
                u,v = sx*3.18,sz*4.21
                box(sx*2.394,sz*3.448,y-.082,1.69,1.64,.086,LIME,.047,WOOD)
                balustrade([(sx*1.62,v),(u,v),(u,sz*2.67)],y,False,"Anodized")
                if (k+sx*3+sz*2)%9==0:
                    box(sx*2.33,sz*4.027,y,.92,.195,.13,CLAD)
                    for j in (-1,0,1):
                        tree(sx*2.33+j*.28,sz*4.025,y+.13,rand(.23,.43))
    for sign in (-1,1):
        for axis in (0,1):
            span,depth = (6.3,8.32) if not axis else (8.32,6.3)
            for t in [-.467,-.267,-.156,-.046,.046,.156,.267,.467]:
                width = .13 if abs(t)>.4 else .201 if abs(t)==.267 else .093
                u,v = t*span,sign*(depth/2-.192)
                if axis:
                    box(v,u,bottom,.459,width,top-bottom-.012,LIME,.016)
                else:
                    box(u,v,bottom,width,.459,top-bottom-.012,LIME,.016)
            # Shadow joint splits the paired stone frames all the way to the roof.
            if axis:
                box(sign*2.859,0,bottom,.308,.582,top-bottom,"Anodized")
            else:
                box(0,sign*3.781,bottom,.474,.271,top-bottom,"Anodized")
        for t in (-1.87,-.85,.85,1.87):
            box(sign*3.061,t,bottom,.151,.04,top-bottom-.03,BRASS)
        for t in (-1.288,-.608,.608,1.288):
            box(t,sign*4.052,bottom,.142,.126,top-bottom-.03,LIME,.012)
        # Framing returns rise above the setback on the taller rear volume.
        box(sign*2.81,1.04,top,.31,4.95,1.69,STONE,.032)
        for j in range(4):
            z = -1.16+j*1.095
            outside = sign*2.978
            panel([(outside,z+.861),(outside,z)] if sign<0 else [(outside,z),(outside,z+.861)],
                  top+.269,1.124,GOLD if j==2 else SILVER)
        for j in range(5):
            box(sign*2.973,-1.21+j*1.095,top,.098,.077,1.688,LIME)
        ledge(0,2.034,top+.094,5.86,3.86,.105,LIME)
    # Levels 35–36 share an open double-height terrace and a stepped colonnade.
    balustrade(rect(0,0,6.08,8.01),top)
    envelope(0,1.13,4.94,4.64,top,26.035,11,10)
    floorplate(0,1.13,top,4.94,4.64,1.6,True)
    for sign in (-1,1):
        for j in range(5):
            box(sign*2.614,-2.19+j*1.371,top,.255,.23,1.641,LIME,.016)
        garden(sign*2.54,-3.32,top,.63,1.09,2)
        for j in (-1,0,1):
            box(j*1.48,sign*2.826+.665,top,.215,.233,1.639,LIME,.018)
    pergola(.21,-3.068,top,1.74,1.332,.773)
    screen(.21,-3.931,top,2.048)
    cabana(.35,-3.27,top)
    ledge(0,.665,26.17,5.99,5.99,.164,"Ivory")
    for j in range(10):
        box(-2.25+j*.494,-1.82,25.95,.055,1.06,.068,BRASS)
    for side in (-1,1):
        for j in range(3):
            box(side*1.446,-2.876-j*.287,top,.561,.198,.094,WOOD)
            box(side*1.446,-2.876-j*.287,top+.094,.546,.185,.05,"Cushion")
    panel([(-2.49,-2.304),(2.49,-2.304)],26.01,.026,"PromenadeLight")
    mechanical(.12,.74,26.17,3.35,3.46,.213)
    for j in range(11):
        box(-2.23+j*.446,-1.705,26.17,.031,.91,.064,"Pearl")
    for side in (-1,1):
        box(2.324*side,.63,26.17,.321,4.44,.08,"Myrtle")
    for sign in (-1,1):
        box(sign*2.81,.665,26.17,.128,5.86,.23,"Ivory")
        box(0,.665+sign*2.861,26.17,5.52,.137,.23,"Ivory")


def dahlia():
    plinth(0,0,7.58,7.18)
    lobby(0,0,0,7.58,7.18,.8,STONE)
    for sign in (-1,1):
        garden(sign*3.54,0,.8,.41,5.94,8)
    deck = 10.91
    envelope(0,0,6.02,5.44,.8,deck,13,11)
    for k in range(15):
        step = (deck-.8)/15
        y = .8+k*step
        floorplate(0,0,y,6.02,5.44,step-.09,k==14)
        ledge(0,0,y+step,7.05,6.66,.097,"Ivory" if k%5==1 else LIME)
        for sign in (-1,1):
            balustrade([(-3.412,sign*3.273),(3.412,sign*3.273)],y,False)
            balustrade([(sign*3.47,-3.18),(sign*3.47,3.18)],y,False)
            # Movable cedar shutters, stacked into double-floor groups.
            t = [-2.73,.46,1.31,2.29,-.99][(k//2+(sign+1))%5]
            for j in range(5):
                box(t+j*.067,sign*3.065,y,.028,.125,step-.097,WOOD)
            if (k+sign)%4==0:
                box(sign*3.29,-.92,y,.24,1.2,.125,STONE)
                for j in (-1,0,1):
                    tree(sign*3.28,-.92+j*.37,y+.125,.37)
    for sign in (-1,1):
        for t,width in [(-3.34,.27),(-1.952,.58),(-.36,.152),(.94,.183),(2.106,.68),(3.34,.27)]:
            box(t*sign,sign*3.039,.8,width,.717,deck-.83,"Ivory",.02)
        for t,width in [(-2.93,.34),(-1.84,.183),(.18,.87),(1.85,.18),(2.98,.32)]:
            box(sign*3.241,t*sign,.8,.67,width,deck-.83,STONE,.022)
        garden(sign*3.049,0,deck,.42,5.82,12,.37)
        for k in range(5):
            box(sign*(2.262+.076*k),sign*3.406,.812,.036,.058,deck-.831,BRASS)
        for level in (3,8,13):
            h = .8+level*(deck-.8)/15
            box(sign*1.456,sign*3.119,h,.816,.205,.133,"Coping")
            for idx in range(4):
                tree(sign*1.456+(idx-1.5)*.187,sign*3.119,h+.133,rand(.224,.381))
        box(sign*1.87,1.419,deck,.16,1.848,.48,STONE)
    balustrade(rect(0,0,6.9,6.49),deck)
    for j in range(4):
        box(-2.418+j*.663,-2.782,deck,.57,.26,.073,WOOD)
        box(-2.418+j*.663,-2.782,deck+.073,.545,.24,.052,"Cushion")
    pergola(-.91,-1.15,deck,3.21,2.41,.643)
    screen(-.91,-2.432,deck,3.34)
    cabana(-.86,-1.11,deck)
    for k in range(8):
        box(-.67+k*.32,2.302,deck,.058,.092,.503,BRASS)
    for j in range(4):
        chaise(.89+j*.264,-1.26,deck)
    for j in range(3):
        garden(-2.35,1.11+j*.63,deck,.74,.49,3,.368)
    mechanical(.56,1.41,deck,2.56,1.735,.602)
    pool(2.31,-.81,deck,.78,3.54)
    ledge(.28,-3.63,.724,3.69,.795,.105,STONE)
    for sign in (-1,1):
        box(.28+sign*1.588,-3.86,0,.073,.075,.63,BRASS)


def chaise(x,z,y):
    box(x,z,y,.195,.488,.049,WOOD)
    box(x,z,y+.049,.18,.478,.044,"Cushion")
    box(x,z+.137,y+.093,.173,.172,.045,"Cushion")
    box(x,z-.123,y+.093,.182,.083,.013,"Slate")


def shade(x,z,y):
    box(x,z,y,.026,.026,.57,BRASS)
    lip = B.ring(ellipse(x,z,.362,.362,10),y+.48)
    peak = B.ring([(x,z)],y+.576)[0]
    for a,b in edges(lip):
        B.face((b,a,peak),"Cushion")


def ventum():
    # The broad amenity level bends slightly toward the circular court.
    plinth(0,0,22.45,10.84)
    for k in range(2):
        lobby(0,0,k*.73,22.45-.38*k,10.84-.29*k,.73,STONE)
    y = 1.46
    ledge(0,-5.27,y+.008,10.08,2.26,.21,LIME,.33)
    pool(.02,-5.386,y,8.43,1.46)
    # Deck chairs, umbrella ribs, individual planters and stone pool stairs.
    for side in (-1,1):
        garden(side*4.844,-4.977,y,.393,1.218,3,.66)
        for j in range(3):
            u = side*(.88+j*1.114)
            chaise(u-.164,-4.121,y)
            chaise(u+.164,-4.121,y)
            shade(u,-3.814,y)
        for j in range(3):
            box(side*(4.282+.107*j),-5.886,y+.009,.104,.65,.075-.018*j,STONE)
        garden(side*2.884,-2.81,y,.34,1.719,4,.75)
        tree(side*2.884,-2.68,y+.181,1.53)
    for j in range(4):
        box(0,-4.214+j*.144,y+.001,1.011,.138,.029,STONE)
    for sign in (-1,1):
        garden(sign*10.35,0,y,.936,8.99,12)
        garden(sign*5.2,4.82,y,9.52,.71,11)
        garden(sign*8,-4.64,y,4.95,.71,7)
        pergola(sign*6.64,3.18,y,3.3,1.95,.78)
        cabana(sign*6.64,3.24,y)
        for k in range(5):
            tree(sign*(3.6+k*1.39),4.783,y+.19,rand(1.01,1.73))
    balustrade([(-10.95,-5.17),(-10.95,5.17),(10.95,5.17),(10.95,-5.17)],y,False)
    for i,(dx,dz,angle,n,top) in enumerate([(-6.97,-.68,.155,16,12.),(0,.58,0,20,14.8),
                                         (6.97,-.68,-.155,24,17.6)]):
        start = len(B.vertices)
        cap = top-.46
        w,d = [(6.06,3.81),(6.2,3.94),(6.21,3.98)][i]
        a,b = w-1.02,d-.916
        envelope(0,0,a,b,y,cap,13,7)
        # Both common levels are included in the respective building level counts.
        for k in range(n-2):
            pitch = (cap-y)/(n-2)
            v = y+k*pitch
            floorplate(0,0,v,a,b,pitch-.094,k==n-3)
            # One wide offset living terrace projects through the perimeter band.
            bias = [-.51,.33,.62][i]
            outline = [(-w/2+.16,-d/2),(bias-1.09,-d/2),(bias-1.09,-d/2-.35),
                       (bias+1.09,-d/2-.35),(bias+1.09,-d/2),(w/2-.16,-d/2),
                       (w/2,-d/2+.16),(w/2,d/2-.16),(w/2-.16,d/2),(-w/2+.16,d/2),
                       (-w/2,d/2-.16),(-w/2,-d/2+.16)]
            plate(outline,v+pitch-.103,.103,"Ivory" if k%7==2 else LIME,WOOD)
            # Teak-lined fascia under projecting family rooms, with a bronze drip edge.
            box(bias,-d/2-.354,v+pitch-.12,2.162,.054,.033,BRASS)
            box(bias,-d/2-.114,v+pitch-.126,2.12,.498,.03,WOOD)
            if k%4 in (1,2):
                for f in range(4):
                    box(bias-.944+f*.071,-d/2-.062,v,.036,.123,pitch-.134,WOOD)
            balustrade(shrink(outline,.979),v)
            if k%3==i:
                box(bias+.657,-d/2-.163,v,.634,.23,.102,STONE)
                for j in (-1,0,1):
                    tree(bias+.657+j*.215,-d/2-.163,v+.102,rand(.24,.407))
        for sign in (-1,1):
            # Stone bookends and thin bronze ribs as in the architect's elevations.
            box(sign*(w/2-.246),.132,y,.442,1.21,cap-y-.028,STONE,.028)
            for j in (-1,1):
                box(sign*(w/2-.192),j*(d/2-.192),y,.297,.29,cap-y-.028,LIME,.028)
            for t in [-2.27,-1.46,-.74,.03,.8,1.54,2.27]:
                if sign<0 and abs(t-bias)<1.09:
                    continue
                box(t,sign*(d/2-.19),y,.061,.327,cap-y-.028,BRASS)
            box(bias+sign*1.132,-d/2+.071,y,.117,.324,cap-y-.028,CLAD)
        balustrade(rect(0,0,w-.22,d-.22),cap)
        for side in (-1,1):
            box(side*(w/2-.146),.006,cap,.129,d-.21,.298,STONE)
            box(side*(w/2-.236),-d/2+.168,cap,.277,.184,.298,STONE)
        box(-.2,1.305,cap,3.71,.328,.131,"Coping")
        for k in range(12):
            tree(-1.89+k*.303,1.305,cap+.131,rand(.16,.244))
        mechanical(-bias*.68,.25,cap,2.73,1.86,.443)
        for j in range(5):
            chaise(-1.32+j*.42,-1.36,cap)
        for j in range(4):
            box(1.89+j*.141,-.08,cap,.042,2.07,.216,"Pearl")
        panel([(-1.65,-d/2+.056),(1.68,-d/2+.056)],cap+.023,.013,"PromenadeLight")
        for j in range(7):
            box(-2.31+j*.108,-.105,cap,.04,2.14,.37,BRASS)
        screen(-.22,-d/2+.036,cap,3.47)
        # A low timber sun screen fits within the original crown height.
        pergola(1.805,-1.38,cap,1.07,.77,.387)
        chaise(1.614,-1.38,cap)
        chaise(1.951,-1.38,cap)
        place(start,dx,dz,0,angle)
        assert abs(max(v[2] for v in B.vertices[start:])-top)<1e-6


def curved_cloud():
    # Two broad bows meet at a concave waist, with a continuous ribbon balcony.
    p = []
    for j in range(36):
        t = tau*j/36
        p.append((2.8*cos(t)*(.778+.415*sin(2*t)**2),3.6*sin(t)))
    plate(p,-2.5,2.51,"Basalt")
    pitch = 25.54/35
    for k in range(35):
        y = pitch*k
        rooms(shrink(p,.915),y,pitch-.066,False,k==34,SILVER,.29 if k==34 else .165,DARK)
        plate(p,y+pitch-.071,.071,"Ivory","Coping")
        panel(shrink(p,.983),y+.004,.195,RAIL,True)
        if k in (0,10,22,34):
            panel(shrink(p,1.008),y+pitch-.112,.101,CLAD,True)
    for j,(x,z) in enumerate(p):
        box(x*.903,z*.903,0,.102 if j%3==0 else .049,.103 if j%3==0 else .047,25.54,
            "Ivory" if j%3==0 else "Slate")
    for side in (-1,1):
        box(side*2.059,0,0,.31,.723,25.71,LIME,.09)
    balustrade(shrink(p,.965),25.54)
    pool(-.88,0,25.54,1.454,4.47,PARK)
    screen(.664,-2.524,25.54,1.426)
    for j in range(3):
        chaise(.319+j*.307,-1.746,25.54)
    agave(1.46,.12,25.54)
    mechanical(.71,.95,25.54,1.52,2.12,.443,"Ivory")
    for j in range(5):
        box(.12+j*.26,-1.78,25.871,.065,1.46,.053,WOOD)
    for x in (.12,1.16):
        for z in (-2.35,-1.21):
            box(x,z,25.54,.049,.049,.34,BRASS)
    for k in range(6):
        box(-1.53+k*.26,-2.276,25.646,.114,.045,.033,"PromenadeLight")
        box(-1.53+k*.26,2.276,25.646,.114,.045,.033,"PromenadeLight")


def context(w,d,n,top,style):
    stone = {"Cassea":"Ivory","Uvah":STONE,"Magnolia":CLAD}[style]
    plinth(0,0,w,d)
    pitch = (top-.39)/n
    shade = "Glass_Shadow"
    for k in range(n):
        y = k*pitch
        rooms(rect(0,0,w-.64,d-.64),y,pitch-.079,False,False,shade,.173)
        box(0,0,y+pitch-.086,w,d,.086,stone,.047,WOOD)
        for sign in (-1,1):
            panel([(-w*.459,sign*(d/2-.06)),(w*.459,sign*(d/2-.06))],y,.197,RAIL)
            panel([(sign*(w/2-.06),-d*.45),(sign*(w/2-.06),d*.45)],y,.202,RAIL)
    for axis in (0,1):
        span,depth = (w,d) if not axis else (d,w)
        count = 6 if style=="Cassea" else 5
        for j in range(count+1):
            width = .11 if j%3==0 else .05
            if j in (0,count):
                width = .253
            for sign in (-1,1):
                u,v = (j/count-.5)*(span-.29),sign*(depth/2-.13)
                mat = stone if j%3==0 or j in (0,count) else BRASS
                if axis:
                    box(v,u,0,.314,width,top-.389,mat)
                else:
                    box(u,v,0,width,.314,top-.389,mat)
    if style=="Cassea":
        for sign in (-1,1):
            box(sign*(w/2-.14),sign*.59,0,.46,.818,top-.17,stone,.026)
            box(sign*.75,sign*(d/2-.091),0,.318,.28,top-.231,stone,.026)
    mechanical(.117,.18,top-.39,w*.543,d*.47,.373,stone)
    balustrade(rect(0,0,w-.14,d-.14),top-.39)


def ribbon(plan,y,height,mat,soffit="Coping"):
    """Continuous fascia with separate slab faces, including the soffit."""
    a,b = B.ring(plan,y-height),B.ring(plan,y)
    B.face(a,soffit)
    B.face(b[::-1],mat)
    sides(a,b,mat)


def hedge(x,z,y,w,d,count,scale=.26):
    """Planter with upright sprays and foliage cascading over the lip."""
    box(x,z,y,w,d,.126,"Sand")
    surface(rect(x,z,w-.032,d-.032),y+.128,"Understory")
    for i in range(count):
        u,v = x+((i+.5)/count-.5)*w,z+rand(-.29,.29)*d
        r = scale*rand(.66,1.18)
        spray(u,v,y+.164,r,r*.74,rand(-.45,.45),1.23,pick(LEAVES))
        spray(u,v,y+.152,r,r*.91,rand(0,pi),rand(-.2,.38),pick(LEAVES))
        if i%3==0:
            spray(u,z-d*.55,y+.082,r*.47,r*.74,.04,1.38,"LiveOak")


def sofia(sofia_plan):
    # Paired, diagonally offset leaves. The re-entrant seams and projecting
    # corners follow OSM 579403480 rather than an elliptical approximation.
    # Expand the actual survey along its outward edge normals. Interpolate
    # each long bow separately so the central notches retain their sharp tips.
    plan = [(x-11.75,z-26.74) for x,z in sofia_plan]
    normals = []
    for (x,z),(u,v) in edges(plan):
        length = hypot(v-z,u-x)
        normals.append(((v-z)/length,(x-u)/length))
    offset = []
    for i,(x,z) in enumerate(plan):
        a,b = normals[i-1]
        c,d = normals[i]
        scale = .216/(1+a*c+b*d)
        offset.append((x+scale*(a+c),z+scale*(b+d)))
    points = []
    assert len(plan)==20, "Review Sofía bow control points after a survey update"
    for i in range(0,20,5):
        corner,a,b,c,d,end = [offset[j%20] for j in range(i,i+6)]
        for p,q,r in [(corner,a,b),(c,d,end)]:
            # Quadratic passing through q at the midpoint.
            for t in (0,.25,.5,.75):
                points.append(tuple(u*(1-t)*(1-2*t)+4*t*(1-t)*v+t*(2*t-1)*w
                                    for u,v,w in zip(p,q,r)))
            if p==corner:
                points.append(b)

    def profile(k,overhang):
        taper = max(0,k-37)*.016
        return [(x*(1-taper)+overhang*(x/3.3)*(.93+.33*sin(z*.88+k*.135)),
                 z*(1-taper)+overhang*(z/5.45)*(1+.34*cos(x*1.37-k*.17)))
                for x,z in points]

    # Test the entire mapped outline, including the setbacks between leaves.
    def clearance(x,z):
        nearest = 1e6
        inside = False
        for (a,b),(c,d) in edges(points):
            u,v = c-a,d-b
            t = max(0,min(1,((x-a)*u+(z-b)*v)/(u*u+v*v)))
            nearest = min(nearest,hypot(x-a-t*u,z-b-t*v))
            if (b>z)!=(d>z) and x<a+(z-b)*u/v:
                inside = not inside
        return nearest if inside else -nearest

    margin = min(clearance(x+(u-x)*i/20,z+(v-z)*i/20)
                 for (x,z),(u,v) in edges(plan) for i in range(20))
    print("Sofía OSM clearance (m)",margin*5)
    assert margin>.119,margin

    plate(profile(0,.137),-2.8,2.81,"Basalt")
    pitch = .729
    # Lower office floors have shallower reveals and a cool ribbon spandrel.
    for k in range(40):
        y = k*pitch
        office = k<12
        glass = profile(k,.056 if office else 0)
        rooms(glass,y,pitch-.074,False,k==39,SILVER,.114 if office else .218,SOFIA)
        outline = profile(k,.179 if office else .363)
        ribbon(outline,y+pitch,.087 if office else .106,"Pearl","Ivory")
        if office:
            panel(profile(k,.084),y+pitch-.207,.124,"Glass_Midnight",True)
        else:
            panel(profile(k,.292),y,.205,RAIL,True)
    # Projecting open-air transfer deck, with two long beds of roof planting.
    h = 12*pitch
    ribbon(profile(12,.95),h+.018,.197,"Ivory")
    for side in (-1,1):
        # Plant the exposed long edges too, leaving the shadow seam visible.
        start = len(B.vertices)
        for x in (-2.54,2.58):
            hedge(x,-3.657,h+.023,3.04,.248,12,.221)
            for j in range(4):
                tree(x-1.04+.69*j,-3.649,h+.152,rand(.319,.59))
        place(start,0,0,0,side*pi/2)
        start = len(B.vertices)
        hedge(0,-5.646,h+.02,4.7,.35,18,.39)
        pergola(-1.31,-5.303,h+.021,1.66,.506,.547)
        screen(1.296,-5.462,h+.021,1.416)
        for u in (-1.712,-.922,.996,1.592):
            box(u,-5.289,h+.022,.526,.181,.087,WOOD)
            box(u,-5.289,h+.109,.519,.178,.053,"Cushion")
        for j in range(6):
            tree(-1.8+j*.69,-5.64,h+.15,rand(.38,.78))
        place(start,0,0,0,0 if side<0 else pi)
        for t in (-.042,.042):
            box(side*(3.455+t),.306*side,0,.052,.155,pitch*36,"Pearl")
    h = 40*pitch
    balustrade(profile(40,.26),h,True,"Pearl")
    rooms(profile(40,-.32),h,.627,False,True,SILVER,skin=SOFIA)
    ribbon(profile(40,-.188),h+.718,.091,"Pearl")
    # Two curved screens hide the rooftop equipment, rising to opposite tips.
    for i0 in (0,18):
        arc = profile(40,-.265)[i0:i0+16]
        a,b = B.ring(arc,h+.718),B.ring(arc,30)
        for i,idx in enumerate(b):
            x,z,_ = B.vertices[idx]
            B.vertices[idx] = (x,z,30-.101*(i/15)**1.5)
        sides(a,b,"Slate",closed=False)
    mechanical(.12,.19,h+.718,3.07,5.17,.105,"Ivory")
    for side in (-1,1):
        for j in range(9):
            box(1.99*side,(j-4)*.551,h+.719,.42,.054,.069,"Slate")
        index = 0 if side<0 else 18
        panel(profile(40,-.307)[index:index+9],
              h+.732,.019,"PromenadeLight")
    ledge(-.51,-5.95,.916,4.43,1.64,.087,"Pearl")
    for side in (-1,1):
        box(-.51+side*1.98,-6.41,-.12,.085,.085,.953,"Slate")


def residences(luna):
    """Luna's pale asymmetric loggias and Dana's recessed twin glass bays."""
    w,d,n,top = (5.2,6,32,23.6) if luna else (5,5.6,28,20.4)
    mat = LIME if luna else STEEL
    plinth(0,0,w,d)
    lobby(0,0,0,w,d,.94,mat,False)
    cap = top-.83
    step = (cap-.94)/(n-2)
    for k in range(n-2):
        y = .94+k*step
        rooms(rect(0,0,w-.62,d-.63),y,step-.06,False,k==n-3,SILVER,.205,DARK)
        ribbon(rect(0,0,w-.27,d-.26),y+step,.063,mat,WOOD)
        for side in (-1,1):
            # A bright central oriel interrupts the inset balconies. Dana's
            # graphite fins extend past the glazing to frame the sky terrace.
            bias = side*(.29 if luna else .48)
            bay = 2.24 if luna else 1.97
            v = side*(d/2-.104)
            panel(rect(bias,v,bay,.452),y,step-.046,
                  pick([SILVER,"Glass_Midnight",SILVER,CITY,"Glass_Shadow"]),True)
            box(bias,v,y+step-.049,bay+.06,.473,.049,CLAD if luna else "Slate")
            t = (k//3+side)%4
            reach = .314 if luna and t in (0,1) else .126
            x = -side*(w/2-.751)
            z = side*(d/2-.57+reach)
            box(x,z,y-.07,1.657,1.25,.073,LIME if luna else "Slate",0,WOOD)
            balustrade([(x+side*.81,z+side*.588),(x-side*.78,z+side*.588),
                        (x-side*.78,z-side*.48)],y,False,BRASS if luna else STEEL)
            if (k+side)%7==0:
                hedge(x,z+side*.39,y,1.23,.21,5,.191)
    for side in (-1,1):
        for j in range(3):
            u = side*((.29 if luna else .48)+(j-1)*(.99 if not luna else 1.12))
            box(u,side*(d/2+.108),.94,.047 if j==1 else .137,.173,cap-.94,mat)
        for j,t in enumerate([-.459,-.258,-.04,.073,.223,.453]):
            width = [.126,.052,.553,.078,.065,.241][j]
            box(side*(w/2-.157),t*d*side,.94,.416,width,cap-.94,
                (STONE if luna else LIME) if j==2 else mat)
        box(side*(w/2-.28),side*(d/2-.133),.94,.373,.351,cap-.54,mat)
        box(side*(w/2-.203),.52*side,cap,.181,3.61,.689,mat)
        hedge(0,side*(d/2-.365),cap,w-1.14,.244,9,.196)
    balustrade(rect(0,0,w-.31,d-.29),cap)
    rooms(rect(.11,.12,w-1.45,d-1.77),cap,.625,False,True,SILVER)
    ribbon(rect(.11,.12,w-.8,d-1.06),cap+.721,.098,mat,WOOD)
    mechanical(0,.19,cap+.721,2.15,2.31,.092,"Ivory")


def roble():
    # Separate concrete volumes around the planted central court. Stepping
    # back every two to three floors exposes deep, inhabited garden terraces.
    for x,z,w,d,n,angle in [(-3.82,0,8.4,2.74,10,-pi/2),(3.82,0,8.4,2.74,7,pi/2),
                             (0,-2.99,4.86,2.42,8,0),(0,3.17,4.86,2.06,6,pi)]:
        start = len(B.vertices)
        plinth(0,0,w,d)
        lobby(0,0,0,w,d,.897,STONE,False)
        step = .697
        for k in range(n-1):
            y = .897+k*step
            setback = .43*(k//3)
            span = w-2*setback
            skin = ("Sand","Brick",STONE)[(k//3+int(n))%3]
            rooms(rect(0,.061,span-.38,d-.54),y,step-.081,False,False,SILVER,.22)
            box(0,0,y+step-.097,span,d,.097,skin,0,WOOD)
            count = round(span/1.94)
            for j in range(count+1):
                u = (j/count-.5)*(span-.217)
                box(u,-d/2+.22,y,.221,.51,step,skin)
            panel([(-span*.498,-d/2+.047),(span*.498,-d/2+.047)],y,.205,RAIL)
            if k%3==2 or k==n-2:
                hedge(0,-d/2+.085,y+step,span-.17,.317,round(span*3.3),.28)
            elif k%3==1:
                hedge(span*.21,-d/2-.045,y,span*.43,.236,8,.205)
            if k%3==0:
                box(-span*.27,-d/2+.16,y,span*.228,.48,step,skin)
        mechanical(0,.127,.897+(n-1)*step,w*.31,d*.52,.26,"Sand")
        place(start,x,z,0,angle)
    box(0,0,-.24,4.9,4.53,.307,"Paving")
    for sign in (-1,1):
        for j in range(4):
            tree(sign*1.44,j*.78-1.1,.068,1.73)
    for j in range(8):
        box(-4.84+j*1.38,-4.734,0,.121,.125,.827,STONE)
    box(0,-4.52,.82,10.5,1.12,.094,"Sand",0,WOOD)


def clubhouse():
    plinth(0,0,7.6,4.4)
    for k in range(3):
        rooms(rect(0,0,6.96,3.87),k*.667,.611,False,density=.396)
        box(0,0,k*.667+.611,7.2,4,.056,WOOD)
    for j in range(13):
        for sign in (-1,1):
            box(-3.43+j*.571,sign*2.051,0,.06,.073,2.028,BRASS)
    # Folded standing-seam silver roof floats above a timber clerestory.
    for left,right,lo,hi in [(-4.25,-.79,2.5,2.11),(-.79,4.25,2.11,2.6)]:
        p = [(left,-2.55),(right,-2.55),(right,2.55),(left,2.55)]
        start = len(B.vertices)
        plate(p,0,.107,"Slate",WOOD)
        for j in range(start,len(B.vertices)):
            x,z,h = B.vertices[j]
            B.vertices[j] = (x,z,h+lo+(hi-lo)*(x-left)/(right-left)-.107)
        for j in range(1,15):
            t = j/15
            box(left+t*(right-left),0,lo+t*(hi-lo)-.002,.019,5.1,.018,"Slate")


def spline(points,steps=9):
    p = [points[0],*points,points[-1]]
    result = []
    for a,b,c,d in zip(p,p[1:],p[2:],p[3:]):
        for j in range(steps):
            t = j/steps
            result.append(tuple(v+.5*t*(w-u+t*(2*u-5*v+4*w-q+t*(3*(v-w)+q-u)))
                                for u,v,w,q in zip(a,b,c,d)))
    return result+[points[-1]]


def path(points,width,y,mat="Paving",border=True):
    p = spline(points)
    a,b = [],[]
    for j,(x,z) in enumerate(p):
        u,v = p[max(0,j-1)]
        r,s = p[min(j+1,len(p)-1)]
        scale = width*.5/hypot(r-u,s-v)
        dx,dz = (s-v)*scale,(u-r)*scale
        a.append((x+dx,z+dz))
        b.append((x-dx,z-dz))
    left,right = B.ring(a,y),B.ring(b,y)
    # Grade the approach gently to avoid a coplanar seam at the loop closure.
    for side in (left,right):
        for i,index in enumerate(side):
            x,v,h = B.vertices[index]
            B.vertices[index] = (x,v,h+.002*i/len(side))
    for j in range(1,len(p)):
        B.face((left[j-1],right[j-1],right[j],left[j]),mat)
    if border:
        for run in (a,b):
            panel(run,y-.034,.045,"Coping")
    return p


def marriott():
    # Three podium storeys with a recessed sky lobby. The two perpendicular
    # guest wings shelter a west-facing pool terrace, open toward the Paseo.
    plinth(0,0,12.8,12.22)
    lobby(0,0,0,12.8,12.22,.89,STONE,False)
    for k in range(2):
        y = .89+.862*k
        w,d = 12.48-.47*k,11.97-.26*k
        rooms(rect(0,0,w-.47,d-.48),y,.742,False,False,"Glass_Midnight",.46)
        box(0,0,y+.736,w,d,.126,STEEL,0,WOOD)
        for sign in (-1,1):
            for j in range(13):
                box((j-6)*.926,sign*(d/2-.16),y,.051,.172,.74,STEEL)
                box(sign*(w/2-.164),(j-6)*.873,y,.166,.05,.74,STEEL)
    h = 2.614
    surface(rect(0,0,11.88,11.56),h+.004,"Paving")
    balustrade(rect(0,0,11.87,11.55),h)
    for wing,(x,z,w,d) in enumerate([(3.74,0,3.98,11.4),(-2.02,3.67,7.51,4.05)]):
        for k in range(8):
            y = h+k*.675
            rooms(rect(x,z,w-.135,d-.135),y,.599,False,False,"Glass_Midnight",.131)
            box(x,z,y+.585,w,d,.09,STEEL)
            panel(rect(x,z,w+.008,d+.008),y+.61,.026,BRASS,True)
            # Shielded downlights at selected guest bays, staggered by floor.
            bays = round((w if wing else d)/.52)
            for j in range(bays):
                if (j*7+k*3+wing)%11 not in (0,2,5):
                    continue
                t = (j+.5)/bays-.5
                if wing:
                    u,v = x+t*(w-.095),z-d/2-.009
                    panel([(u-.071,v),(u+.071,v)],y+.551,.021,"PromenadeLight")
                else:
                    u,v = x-w/2-.009,z+t*(d-.095)
                    panel([(u,v+.071),(u,v-.071)],y+.551,.021,"PromenadeLight")
        for side in (-1,1):
            for j in range(round(w/.52)+1):
                u = x+(j/round(w/.52)-.5)*(w-.095)
                box(u,z+side*(d/2-.034),h,.063,.141,5.42,STEEL)
            for j in range(round(d/.52)+1):
                v = z+(j/round(d/.52)-.5)*(d-.095)
                box(x+side*(w/2-.034),v,h,.131,.063,5.42,STEEL)
        surface(rect(x,z,w-.18,d-.18),h+5.407,"Coping")
        panel(rect(x,z,w-.046,d-.046),h+5.4,.171,STEEL,True)
        mechanical(x,z,h+5.41,w*.63,d*.44,.162,"Ivory")
        for side in (-1,1):
            box(x+side*(w/2-.106),z,h+5.405,.153,d-.19,.175,STEEL)
            box(x,z+side*(d/2-.106),h+5.405,w-.19,.153,.175,STEEL)
        for j in range(5):
            box(x+(j-2)*w*.121,z-d*.363,h+5.417,w*.089,d*.133,.065,"Slate")
    # Pool coping, submerged stair and glass infinity wall. A teak island
    # separates the loungers from the smaller sheltered cabana court.
    pool(-3.87,-2.17,h+.008,2.83,6.06,PARK)
    for j in range(3):
        box(-3.86,.696-j*.114,h+.062,2.62,.089,.015,"Pearl")
    for j in range(9):
        box(-5.272,-4.88+j*.658,h+.107,.043,.113,.019,"PromenadeLight")
    panel([(-5.308,.77),(-5.308,-5.09)],h+.013,.071,RAIL)
    box(-.66,-2.22,h+.01,3.26,5.98,.034,WOOD)
    for j in range(7):
        for side in (-1,1):
            chaise(-1.63+side*.137,-4.72+j*.786,h+.044)
        if j%2==0:
            shade(-1.233,-4.72+j*.786,h+.044)
    pergola(.284,-1.07,h+.044,1.86,3.86,.755)
    for j in range(2):
        cabana(.274,-1.91+j*1.69,h+.044)
    for j in range(3):
        hedge(-4.1+j*2.2,1.274,h+.013,2.02,.379,7,.313)
    for side in (-1,1):
        box(side*3.58,-6.65,0,.098,.105,.844,STEEL)
    # Glass fins and a floating bronze fascia over the valet lay-by.
    surface(rect(0,-6.896,7.68,1.672),.913,RAIL)
    for j in range(13):
        box((j-6)*.64,-6.894,.841,.037,1.704,.069,BRASS)
    for z in (-7.736,-6.108):
        box(0,z,.834,7.75,.061,.099,STEEL)
    for side in (-1,1):
        for j in range(4):
            bollard(side*(1.75+j*.521),-6.238,-.073)
        # Linen privacy panels gather at the cabana posts.
        for j in range(3):
            u = .284+side*(.858-.019*j)
            panel([(u,-2.946+j*.055),(u,-2.896+j*.055)],h+.071,.692,"Cushion")
        agave(.284+side*.699,-2.755,h+.044)
        chaise(-2.083,-4.663+(side+1)*.58,h+.044)
    panel([(-3.85,-7.746),(3.85,-7.746)],.845,.032,"PromenadeLight")


def cytrus():
    # A bow front with a second, finer white brise-soleil above each slab.
    plan = [(-3.64,-4.36),(3.64,-4.36),(3.64,3.19)]
    plan.extend((3.64*cos(pi*i/14),3.19+1.38*sin(pi*i/14)) for i in range(1,15))
    plate(plan,-2.5,2.515,"Basalt")
    for k in range(13):
        y = k*.749
        rooms(shrink(plan,.941),y,.684,False,False,SILVER,.144)
        ribbon(plan,y+.749,.08,"Pearl")
        if k:
            panel(shrink(plan,.995),y+.526,.043,"Pearl",True)
    for x in (-3.54,3.54):
        box(x,-1.74,0,.24,2.33,9.829,"Ivory")
    balustrade(shrink(plan,.969),9.737)
    mechanical(-.71,-1.34,9.737,4.07,4.56,.34,"Ivory")
    for side in (-1,1):
        box(2.998*side,-.83,9.737,.249,6.49,.318,"Pearl")
    terrace(-.23,5.314,.01,4.517,True)
    box(0,4.41,.778,5.7,1.342,.105,"Pearl",0,WOOD)


def mentha():
    plinth(0,0,9.46,10.39)
    lobby(0,0,0,9.46,10.39,.89,LIME,False)
    for k in range(5):
        w,d = 9.24-.318*k,10.19-.632*k
        y = .89+.76*k
        rooms(rect(0,0,w-.69,d-.76),y,.67,False,False,SILVER,.31)
        box(0,0,y+.663,w,d,.097,LIME,.139,WOOD)
        for sign in (-1,1):
            for j in range(5):
                box((j-2)*(w-.72)/4,sign*(d/2-.293),y,.15,.37,.671,STONE)
            panel([(sign*(w/2-.074),-d*.47),(sign*(w/2-.074),d*.47)],y,.21,RAIL)
            hedge(.58*sign,sign*(d/2-.116),y+.76,w*.674,.251,12,.213)
    mechanical(0,.48,4.69,4.4,3.64,.363,"Ivory")
    pergola(0,-2.65,4.69,5.24,1.18,.536)
    festoon(0,-3.19,5.175,5.14)
    cabana(0,-2.566,4.69)
    terrace(-.14,-6.013,.014,5.18,False)


def bollard(x,z,y):
    box(x,z,y,.063,.063,.165,"Anodized")
    box(x,z,y+.165,.065,.065,.029,"PromenadeLight")


def lamp(x,z,y):
    box(x,z,y,.073,.073,.134,BRASS)
    box(x,z,y+.134,.034,.034,.872,"Anodized")
    box(x,z-.112,y+.98,.061,.289,.041,"Anodized")
    box(x,z-.178,y+.953,.056,.146,.027,"PromenadeLight")


def festoon(x,z,y,w):
    # A suspended cable with individual pendants, anchored at both ends.
    run = []
    for j in range(13):
        t = j/12-.5
        u,v = x+t*w,y-.093*(1-4*t*t)
        run.append(B.ring([(u,z),(u,z+.006)],v))
        if j%2:
            plate(ellipse(u,z,.027,.027,5),v-.046,.045,"PromenadeLight")
    for a,b in zip(run,run[1:]):
        B.face((a[0],a[1],b[1],b[0]),"Anodized")


def terrace(x,z,y,w,charcoal):
    box(x,z,y,w,1.282,.059,WOOD)
    count = max(2,int(w/1.08))
    for j in range(count):
        u = x+w*((j+.5)/count-.5)
        v = z+(.078 if j%2 else -.091)
        box(u,v,y+.059,.037,.037,.128,STEEL)
        surface(ellipse(u,v,.169,.169,8),y+.19,"Cushion")
        for side in (-1,1):
            box(u+side*.218,v,y+.059,.122,.159,.096,WOOD)
            box(u+side*.269,v,y+.155,.027,.164,.077,"Cushion")
        if j%2 or count==2:
            box(u,v,y+.191,.021,.021,.436,STEEL)
            lip = B.ring(ellipse(u,v,.441,.441,8),y+.562)
            peak = B.ring([(u,v)],y+.684)[0]
            for a,b in edges(lip):
                B.face((b,a,peak),STEEL if charcoal else "Cushion")
    hedge(x,z-.598,y+.06,w-.09,.136,count*3,.137)


def pavilion(w,d,n,style):
    """Street entrances face local north. Setbacks open onto dining decks."""
    box(0,0,-.24,w,d,.268,"Paving")
    for k in range(n):
        y = k*.884+.028
        span = w-(.99 if k and style%2 else 0)
        v = .35 if k else 0
        depth = d-2*v
        rooms(rect(0,v,span-.39,depth-.48),y,.791,False,False,SILVER,.64)
        skin = (LIME,STEEL,"Sand")[style%3]
        box(0,v,y+.783,span+.192,depth+.191,.101,skin,0,WOOD)
        for sign in (-1,1):
            # A mix of thin steel and heavy stone jambs between shop demises.
            count = max(3,round(span/1.18))
            for j in range(count+1):
                u = (j/count-.5)*(span-.25)
                pier = j%3==0
                box(u,v+sign*(depth/2-.112),y,.132 if pier else .036,
                    .237 if pier else .127,.798,LIME if pier else STEEL)
            box(sign*(span/2-.144),.17,y,.32,depth*.42,.79,STONE)
        for j in range(8):
            box(-span*.405+j*.104,v-depth/2-.046,y,.045,.146,.79,WOOD)
        panel([(-span*.283,v-depth/2-.103),(span*.42,v-depth/2-.103)],
              y+.804,.022,"PromenadeLight")
        if k:
            balustrade([(-span*.48,-d/2),(span*.48,-d/2)],y,False,STEEL)
    top = n*.884+.028
    surface(rect(0,.34,span-.12,d-.892),top+.004,"Coping")
    panel(rect(0,.34,span-.046,d-.804),top,.109,skin,True)
    # Splayed steel supports and the thin oversailing canopy seen above
    # the island restaurants. A slot of sky separates the two roof planes.
    if style in (0,3,6,7,10):
        length = span*.67
        for side in (-1,1):
            u = side*length*.48
            foot = B.ring(rect(u,-d/2-1.23,.072,.074),0)
            head = B.ring(rect(u+.21*side,-d/2-1.49,.088,.083),top+.16)
            sides(foot,head,STEEL)
        box(0,-d/2-.437,top+.112,length+.84,2.35,.081,"Slate",0,WOOD)
        for j in range(9):
            box((j-4)*length/8,-d/2-.43,top+.193,.022,2.35,.016,"Pearl")
        panel([(-length*.5,-d/2-1.617),(length*.5,-d/2-1.617)],top+.12,.017,"PromenadeLight")
    # Three roof uses visible from above the Paseo. Planted roof gardens,
    # clerestory strips and shaded dining lounges alternate along the street.
    if style in (1,4,7,9):
        surface(rect(0,.37,span-.26,d-1.08),top+.013,"Myrtle")
        for j in range(3):
            hedge(.1,-d/2+1.23+j*.61,top+.021,span-.64,.40,12,.26)
        box(-span*.24,.4,top+.016,span*.278,d*.59,.167,"Coping")
        for j in range(6):
            box(-span*.24,-.45+j*.33,top+.184,span*.239,.101,.019,"Slate")
    elif style in (0,3,5,10):
        balustrade(rect(0,.35,span-.124,d-.872),top+.008)
        pergola(-span*.19,.72,top+.011,span*.512,d*.427,.692)
        cabana(-span*.19,.787,top+.011)
        terrace(.13,-d/2+1.548,top+.014,span-.77,style==5)
        for j in (-1,1):
            tree(span*.385,1.094+j*.398,top+.015,.879)
    else:
        for side in (-1,1):
            box(span*.19*side,.57,top+.008,span*.273,d*.513,.116,"Slate")
            for j in range(6):
                box(span*.19*side+(j-2.5)*span*.045,.57,top+.124,.023,d*.513,.023,"Pearl")
        hedge(0,-d/2+.862,top+.016,span-.183,.312,17,.275)
    # Cantilevered wood blades over the glazed shopfront and a planted dining rail.
    canopy = w*(.41,.61,.76,.52)[style%4]
    x = w*(.205,-.136,.054,-.184)[style%4]
    if style%3==1:
        box(x,-d/2-.48,.846,canopy+.14,1.46,.055,STEEL,0,WOOD)
    for j in range(12):
        box(x+(j/11-.5)*canopy,-d/2-.542,.771,.066,1.355,.069,WOOD)
    for sign in (-1,1):
        box(x+sign*canopy*.48,-d/2-.947,0,.056,.056,.775,STEEL)
    box(x,-d/2-1.149,.702,canopy+.16,.068,.079,STEEL)
    festoon(x,-d/2-1.182,.757,canopy*.96)
    terrace(0,-d/2-.91,.023,w*.871,style%3==1)
    hedge(0,d/2-.055,top+.009,span*.837,.223,12,.186)


def visitors():
    """Small groups at the crossings and fountain, scaled to the shop entrances."""
    crowd = random.Random(810)
    for x,z,n in [(-53.16,-14.79,2),(-48.1,-14.54,3),(-43.8,-14.29,2),
                  (-37.38,-14.61,2),(-33.74,-14.27,2),(-26.42,-14.23,3),
                  (-20.52,-14.11,2),(-40.63,-6.05,3),(-34.14,-6.31,2),
                  (-44.06,5.17,2),(-28.65,1.17,2),(-25.15,2.34,2),
                  (-34.07,16.37,3),(-49.15,16.67,2),(-28.35,13.46,3)]:
        for j in range(n):
            u,v = x+.184*j,z+crowd.uniform(-.124,.124)
            base = grade(v)+(.03 if v< -14.57 else .066)
            start = len(B.vertices)
            size = crowd.uniform(.304,.375)
            coat = crowd.choice(["Cushion","Brick","Slate",STEEL,"Cove","Olive"])
            for sign in (-1,1):
                foot = B.ring(ellipse(.019*sign,sign*.044,.013,.015,4),0)
                hip = B.ring(ellipse(.017*sign,0,.019,.021,4),size*.502)
                sides(foot,hip,STEEL)
            a = B.ring(ellipse(0,0,.038,.029,6),size*.426)
            b = B.ring(ellipse(0,0,.054,.032,6),size*.827)
            sides(a,b,coat)
            B.face(b[::-1],coat)
            a = B.ring(ellipse(0,.008,.019,.019,6),size*.807)
            b = B.ring(ellipse(0,.008,.025,.025,6),size*.956)
            sides(a,b,"Sand")
            B.face(b[::-1],"Bark")
            place(start,u,v,base,crowd.uniform(-pi,pi))


def paseo():
    # The two rows either side of the hotel turn inward to face the pedestrian
    # spine. The broadest gap is the fountain court between Mentha and the JW.
    entries = [
        (-49.14,-10.38,6.02,4.66,2,0),
        (-41.47,-10.49,7.1,4.08,2,0),
        (-32.57,-10.12,7.85,4.63,3,0),
        (-23.49,-10.1,7.45,4.58,2,0),
        (-48.09,-2.76,5.91,4.64,2,pi/2),
        (-48.03,5.12,6.07,4.51,2,pi/2),
        (-49.54,12.74,6.84,4.68,2,pi),
        (-39.34,12.62,8.84,4.45,2,pi),
        (-24.23,-2.48,7.66,4.51,3,pi),
        (-16.65,5.46,7.02,5.19,2,-pi/2),
        (-14.33,13.01,6.94,4.01,2,pi),
    ]
    for style,(x,z,w,d,n,a) in enumerate(entries):
        start = len(B.vertices)
        pavilion(w,d,n,style)
        place(start,x,z,grade(z)+.061,a)
    for x,z in [(-43.64,-5.94),(-30.21,-5.91),(-52.14,-4.11),(-44.39,4.26),
                (-42.91,8.79),(-31.05,8.83),(-21.35,1.73),(-19.92,4.36),(-53.09,9.67)]:
        lamp(x,z,grade(z)+.054)
        for side in (-1,1):
            bollard(x+side*.347,z,grade(z)+.054)
    # Long shallow rills with steps down to a lower water level and pin jets.
    for x,z,w,d in [(-44.12,1.13,.813,4.41),(-31.21,12.95,1.35,4.16),
                    (-22.83,3.17,4.37,1.15),(-50.45,-6.44,3.81,.983)]:
        start = len(B.vertices)
        for j in range(3):
            box(x,z,.049+j*.027,w+.57-j*.19,d+.57-j*.19,.028,"Ivory",.085)
        # Recess the water between the four coping stones.
        surface(rect(x,z,w,d,.074),.135,PARK)
        for side in (-1,1):
            box(x+side*(w/2+.027),z,.131,.054,d+.098,.064,"Sand")
            box(x,z+side*(d/2+.027),.131,w,.054,.064,"Sand")
        for j in range(6):
            u,v = x+(j-2.5)*max(0,w-1)/6,z+(j-2.5)*max(0,d-1)/6
            box(u,v,.137,.035,.034,.176+.117*sin(j*.651),PARK)
        conform(start)
    # Connect the eastern entry to Luna and Roble rather than terminating
    # the Paseo in an empty grass verge.
    start = len(B.vertices)
    path([(-19.08,-5.21),(-12.22,-2.39),(-7.88,1.24),(-7.58,9.39),(-9,15.94)],1.92,.069,"Drive")
    path([(-14.34,-1.53),(-11.31,3.77),(-11.2,9.36),(-9.71,14.76)],.81,.077)
    path([(-61.97,20.21),(-61.06,22.01),(-57.83,22.27),(-54.69,23.43)],1.61,.081,"Drive")
    conform(start)
    for x,z,dx,dz,count in [(-51.66,-6.31,0,2.74,8),(-42.53,9.21,2.12,0,6),
                            (-29.42,-4.12,0,2.13,7),(-52.18,17.42,2.36,0,17),
                            (-40.74,-6.86,2.21,0,10),(-18.92,-4.81,0,2.39,4),
                            (-60.74,11.46,2.24,0,3),(-57.11,14.25,0,2.26,4),
                            (-9.54,2.64,0,2.21,5),(-12.53,1.19,0,2.13,5),
                            (-16.72,-3.11,1.93,1.34,6),(-5.69,-11.32,0,2.24,6),
                            (-25.81,4.74,2.11,0,3),(-20.86,6.24,0,2.19,5)]:
        for i in range(count):
            u,v = x+dx*i,z+dz*i
            y = grade(v)+.057
            plate(ellipse(u,v,.53,.53,10),y,.095,"Sand")
            surface(ellipse(u,v,.448,.448,10),y+.099,"Myrtle")
            tree(u,v,y+.1,rand(1.39,2.28))
            box(u+.46,v,y+.096,.061,.061,.297,STEEL)
            box(u+.46,v,y+.393,.064,.064,.092,"PromenadeLight")


def grade(z):
    return -.35+(z+15)*.7/65


def conform(start,datum=0):
    for j in range(start,len(B.vertices)):
        x,v,h = B.vertices[j]
        B.vertices[j] = (x,v,grade(-v)+h-datum)


def streetscape():
    # Open-bottom terrain patch. Banks fan out under the adjacent tile mesh
    # instead of exposing an extrusion when a terrain tile resolves lower.
    start = len(B.vertices)
    boundary = [(-63.31,-16.77),(-55,-16.66),(-39,-16.23),(-22,-16.1),
                (-6.1,-15.86),(-3.44,-14.72),(-2.1,-12.41),(-1.54,9.49),
                (-2.07,16.54),(-3.74,28.12),(-4.22,45.86),(-6.55,51.74),
                (-11.97,54.6),(-29.61,55.91),(-41.95,54.43),(-49,52.67),
                (-53.92,47.2),(-55.2,38.37),(-57.42,31.34),(-61.19,25.41),
                (-62.97,16.38),(-64.1,6.94),(-64.55,-12.68)]
    surface(boundary,0,"Meadow")
    crest = B.ring(boundary,0)
    for t,drop in [(.51,-.056),(1.38,-.29),(2.46,-.88)]:
        p = []
        for i,(x,z) in enumerate(boundary):
            a,b = boundary[i-1]
            u,v = boundary[(i+1)%len(boundary)]
            s = t*(1+.18*sin(i*5.6))/hypot(u-a,v-b)
            p.append((x+s*(v-b),z-s*(u-a)))
        rim = B.ring(p,drop)
        sides(rim,crest,"Myrtle" if t>1 else "Meadow")
        crest = rim
    # Travertine running through the retail village and onto the park.
    surface([(-62.15,-14.38),(-5.1,-14.29),(-4.17,-3.61),(-8.81,1.1),
             (-8.67,16.33),(-19.35,17.54),(-32.62,16.99),(-45.52,17.71),
             (-53.55,16.38),(-56.87,10.89),(-61.94,9.32)],.054,"Paving")
    # Avenue, shoulder and beveled pedestrian curb follow the same elevation.
    avenue = [(-62.44,21.71),(-62.93,9.88),(-63.38,-10.63),(-62.98,-15.41),
              (-58.67,-16.01),(-42,-15.51),(-20,-15.39),(-5,-15.26)]
    path(avenue,1.99,.009,"Coping",False)
    path(avenue,1.78,.023,"Drive",False)
    path(avenue,.028,.031,"Coping",False)
    path([(-61.78,-14.21),(-52,-14.15),(-30,-14.05),(-5.41,-13.99)],.93,.061,"Paving")
    a,b = [(-60.54,-14.61),(-5.3,-14.46)],[(-60.54,-14.54),(-5.3,-14.39)]
    sides(B.ring(a,.019),B.ring(b,.079),"Ivory",closed=False)
    for j in range(2,24):
        x = -59.89+j*2.251
        if j not in (3,10,17):
            tree(x,-14.204+.003*(x+60),.057,rand(1.05,1.65))
        else:
            center = {3:-15.871,10:-15.462,17:-15.401}[j]
            for i in range(8):
                surface(rect(x,center+(i-3.5)*.211,.839,.115),.045,"Ivory")
        if j%2:
            lamp(x+.621,-14.249,.056)
    for x,z in [(-45.86,-15.613),(-33.43,-15.436),(-26.38,-15.414),(-16.31,-15.366)]:
        box(x,z,.03,3.26,.273,.048,"Paving",.125)
        surface(rect(x,z,3.15,.212,.101),.081,"Myrtle")
        for j in range(11):
            spray(x+(j-5)*.268,z,.151,.176,.139,j*2.4,1.08,LEAVES[j%5])
    for j in range(16):
        v = -12.34+j*2.23
        if v> -5.96:
            tree(-61.64,v,.052,rand(1.13,1.92))
    for j in range(29):
        x = -58+j*1.826
        surface(rect(x,-15.92,.741,.024),.039,"Stucco")
    for j in range(28):
        z = 13.51+j*1.389
        x = -61.98+min(1,max(0,(z-23)/13))*7.78+max(0,z-44)*.448
        tree(x+rand(-.47,.47),z,0,rand(1.48,2.55))
    conform(start)


def park():
    streetscape()
    start = len(B.vertices)
    routes = []
    for i,(width,pts) in enumerate([
        (1.74,[(-59,15.9),(-55.38,24.94),(-53.18,35),(-52.7,45),(-48.51,51.64),
               (-39,52.73),(-31,47.14),(-23.67,41.74),(-21.18,34),(-17.13,28),(-17,18)]),
        (1.33,[(-55.8,17.1),(-42,18.93),(-30,18.52),(-19,18.37),(-9.5,17.73),(-3.12,15.67)]),
        (1.38,[(-8.36,51.78),(-6.94,39),(-5.69,28),(-5.72,16.3)]),
    ]):
        path(pts,width+.38,.177+i*.003,"Coping",False)
        routes.append((path(pts,width,.19+i*.003,"Drive",False),width/2))
    walks = [
        [(-51.67,33),(-46,32),(-40,28),(-35,22),(-30,20),(-21,20),(-15,23)],
        [(-47,16),(-43,22),(-39,28),(-34,32),(-29,36),(-22,35),(-14,31),(-6,32)],
        [(-42,42),(-42,36),(-40,30),(-34,28),(-25,26),(-16,29)],
        [(-32,16),(-28,19),(-25,25),(-26,32),(-29,39),(-28,45),(-27,51)],
        [(-51,38),(-43,36),(-34,38),(-27,42),(-22,46)],
        [(-15,51),(-10,44),(-9,35),(-12,32),(-13,27)],
        [(-58,19),(-54,21),(-47,22),(-42,24),(-39,27)],
    ]
    for i,pts in enumerate(walks):
        width = .69 if i%3 else 1.09
        routes.append((path(pts,width,.202+i*.003),width/2))
    conform(start,.12)
    # Keep buildings and pool surfaces level. Embed each approach into the slope.
    for x,z,w,d,h in [(-39.5,48,6.78,6.58,.95),(-48.5,48,5.56,6.38,.85),
                      (-27.5,52.37,6.57,6.47,.95),(-16.36,46.54,12.16,14.68,.82),
                      (-46.82,41.15,8.49,7.91,.35),(-11,24,7.26,8.48,.25),
                      (-11.5,-8.5,11.29,10.07,grade(-8.5)+.139),(-48,26,8.78,5.96,.19)]:
        base = grade(z-d/2)-.057
        box(x,z,base,w,d,h-base,CONC,.418)
        surface(rect(x,z,w-.037,d-.037,.418),h+.001,"Paving")
        for j in range(5):
            box(x,z-d/2-.056-j*.107,base,w*.41,.112,(h-base)*(5-j)/6,"Paving")
    start = len(B.vertices)
    # Oval water garden, split by a low timber crossing with adjacent seating.
    basin = [(-36.1+3.17*cos(i*tau/48)+.76*sin(i*tau/24),24.1+3.17*sin(i*tau/48))
             for i in range(48)]
    plate(basin,.142,.119,"Ivory")
    surface([(-36.1+(x+36.1)*.927,24.1+(z-24.1)*.929) for x,z in basin],.267,PARK)
    box(-36.44,25.36,.281,6.86,.717,.049,WOOD)
    for j in range(12):
        box(-39.47+j*.544,25.36,.332,.018,.717,.011,BRASS)
    place(start,0,0,grade(24)-.06)
    start = len(B.vertices)
    for x,z in [(-42,31),(-30,20),(-33,38),(-50,20)]:
        plate(ellipse(x,z,1.97,1.97,32),.129,.088,"Paving")
        plate(ellipse(x,z,.99,.99,24),.217,.158,"Coping")
        surface(ellipse(x,z,.89,.89,24),.377,"Myrtle")
        tree(x,z,.38,2.48)
    # Low crescent benches, path markers and shade trees at the water's edge.
    for j in range(13):
        t = pi*(.9+j*.077)
        x,z = -36.1+3.58*cos(t)+.74*sin(2*t),24.1+3.58*sin(t)
        idx = len(B.vertices)
        box(0,0,.174,.222,.643,.106,"Basalt")
        box(0,0,.28,.267,.667,.039,WOOD)
        box(0,.27,.32,.201,.035,.013,"PromenadeLight")
        place(idx,x,z,0,t)
    # Groves leave the open lawn, routes and all building envelopes clear.
    exclusions = [(-36,24.1,3.78,3.55),(-11.5,-8.5,7.3,4.77),(-4,8,3.21,3.62),
                  (-25,10,3.12,3.29),(-11,24,3.92,4.47),(-48,26,4.54,3.01),
                  (-16.36,46.54,6.3,7.59),(-46.82,41.15,4.55,4.22),(-48.5,48,3.17,3.49),
                  (-39.5,48,3.68,3.61),(-27.5,53,3.54,4.08),(-32.8,31.7,3.63,2.87)]
    sites = []
    for j in range(3600):
        x,z = rand(-53.6,-5.7),rand(19.08,50.68)
        if any(abs(x-u)<w and abs(z-v)<d for u,v,w,d in exclusions):
            continue
        if any((x-u)**2+(z-v)**2<1.74 for u,v in sites):
            continue
        if any(any((x-u)**2+(z-v)**2<(r+.34)**2 for u,v in line) for line,r in routes):
            continue
        sites.append((x,z))
        h = rand(1.14,2.96)
        if j%3:
            surface(ellipse(x,z,h*.51,h*.38,11),.122+j*.000003,"Myrtle")
        tree(x,z,.12,h)
        if len(sites)==194:
            break
    for i,(line,r) in enumerate(routes[3:]):
        for j in range(4,len(line)-1,7):
            x,z = line[j]
            a,b = line[j+1]
            k = (r+.093)/hypot(a-x,b-z)
            u,v = x+(b-z)*k,z-(a-x)*k
            box(u,v,.12,.061,.061,.292,"Anodized")
            box(u,v,.412,.068,.068,.072,"PromenadeLight")


    conform(start,.12)


def corridor(sofia_plan):
    park()
    paseo()
    visitors()
    for name,x,z,h,fn in [
        ("JW Marriott",-37,2,grade(2)+.134,marriott),
        ("Cytrus",-58.6,-10.6,grade(-10.6)+.11,cytrus),
        ("Mentha",-57,3.4,grade(3.4)+.12,mentha),
        ("Sofía",11.75,26.74,-.08,lambda:sofia(sofia_plan)),
        ("La Nube",-11,24,.25,curved_cloud),
        ("Luna",-4,8,.15,lambda:residences(True)),
        ("Dana",-25,10,.1,lambda:residences(False)),
        ("Roble 700",-11.5,-8.5,grade(-8.5)+.14,roble),
        ("Cassea",-39.5,48,.95,lambda:context(5.6,5.6,18,13.2,"Cassea")),
        ("Uvah",-48.5,48,.85,lambda:context(4.8,5.6,7,5.2,"Uvah")),
        ("Magnolia",-27.5,53,.95,lambda:context(4.8,5.2,9,6.4,"Magnolia")),
        ("Oum",-48,26,.19,clubhouse)]:
        start = len(B.vertices)
        fn()
        place(start,x,z,h)
        print(name,"Y",min(p[2] for p in B.vertices[start:]),max(p[2] for p in B.vertices[start:]))


ASSETS = [
    ("tower-arbol",arbol,(-16.36,46.54,.82),27.22,2400000),
    ("tower-dahlia",dahlia,(-46.82,41.15,.35),11.95,1500000),
    ("tower-punto-central",ventum,(-35.92,65.11,1.35),18.95,2500000),
    ("modern-corridor-2026",corridor,(0,0,0),29.92,6500000),
]


def verify_cameras(manifest):
    dg = bpy.context.evaluated_depsgraph_get()
    for i,key in enumerate(("torre-arbol","torre-dahlia","punto-central")):
        a = manifest["towers"][key]
        name,_,(x,z,ground),top,_ = ASSETS[i]
        pin = a["pinPosition"]
        assert abs(a["center"][1]+a["heightUnits"]*.5-top-.12)<1e-5
        pos = a["cameraPosition"]
        origin = Vector(native(pos[0],pos[2],pos[1]))
        for fraction in (.24,.52,.82):
            target = Vector(native(x,z,ground+fraction*(top-ground)))
            line = target-origin
            result = scene.ray_cast(dg,origin,line.normalized(),distance=line.length)
            assert result[0] and result[4].name==name,(name,fraction,result[4])
        print("CAMERA",key,"pin",pin,"clear sightlines")


def build():
    global B
    # Keep the listing models west of Sofía and everything north of the ring.
    gis = json.loads((HERE/"san_pedro_gis.json").read_text())
    plans = {b["id"]: b["polygon"] for b in gis["buildings"]}
    sofia_west = min(x for x,z in plans[579403480])
    ring_north = min(z for x,z in plans[434056238])
    for i,(name,fn,(x,z,y),top,limit) in enumerate(ASSETS):
        rng.seed(91738+i)
        B = Batch(name)
        if i<3:
            fn()
            place(0,x,z,y)
        else:
            fn(plans[579403480])
        obj = B.finish()
        obj.modifiers.new("Tessellate caps","TRIANGULATE").min_vertices = 5
        bpy.context.view_layer.update()
        bpy.ops.object.select_all(action='DESELECT')
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        file = CACHE/(name+".glb")
        bpy.ops.export_scene.gltf(filepath=str(file),export_format="GLB",use_selection=True,
            export_yup=True,export_apply=True,export_animations=False,export_texcoords=True,export_normals=True,export_tangents=True,
            export_skins=False,export_morph=False,export_cameras=False,export_lights=False,
            export_materials="EXPORT")
        pack_attributes(file)
        raw = file.read_bytes()
        doc = json.loads(raw[20:20+struct.unpack_from("<I",raw,12)[0]])
        primitives = doc["meshes"][0]["primitives"]
        acc = doc["accessors"]
        positions = [acc[p["attributes"]["POSITION"]] for p in primitives]
        lo = np.min([p["min"] for p in positions],axis=0)
        hi = np.max([p["max"] for p in positions],axis=0)
        print("VERIFIED",name,len(raw),lo,hi,"triangles",sum(acc[p["indices"]]["count"]//3 for p in primitives),flush=True)
        assert np.allclose([lo,hi],[np.min([yup(v) for v in B.vertices],axis=0),
                                    np.max([yup(v) for v in B.vertices],axis=0)],atol=1e-5)
        assert abs(lo[1]-(y-2.5 if i<3 else -2.88))<1e-5 and abs(hi[1]-top)<1e-5
        assert hi[0]<(sofia_west if i<3 else 25) and hi[2]<ring_north
        assert len(raw)<=limit,(name,len(raw))
        mats = {m["name"] for m in doc["materials"]}
        assert ({WARM,SOFT,GOLD,DARK,RAIL,WATER} if i<3 else {CITY,PARK,SOFIA})<=mats
    verify_cameras(json.loads((OUT/"scene-manifest.json").read_text()))
    for name,*_ in ASSETS:
        (OUT/(name+".glb")).write_bytes((CACHE/(name+".glb")).read_bytes())


def proofs():
    """Render the exported bytes back through Blender. No preview lights ship."""
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    for m in list(bpy.data.materials):
        bpy.data.materials.remove(m)
    for name,*_ in ASSETS:
        bpy.ops.import_scene.gltf(filepath=str(OUT/(name+".glb")))
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    draft = "--draft" in sys.argv
    scene.cycles.samples = 6 if draft else 16
    scene.cycles.max_bounces = 4
    scene.cycles.transparent_max_bounces = 20
    scene.cycles.use_denoising = True
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.render.dither_intensity = 1
    cam = bpy.data.cameras.new("Verification")
    camera = bpy.data.objects.new("Verification",cam)
    scene.collection.objects.link(camera)
    scene.camera = camera
    cam.type = 'ORTHO'
    cam.clip_end = 1000
    sun = bpy.data.lights.new("Sun","SUN")
    key = bpy.data.objects.new("Sun",sun)
    scene.collection.objects.link(key)
    key.rotation_euler = Vector((.94,.22,-.79)).to_track_quat('-Z','Y').to_euler()
    sun.angle = radians(3.1)
    scene.world = bpy.data.worlds.new("Sky")
    bg = scene.world.node_tree.nodes.get("Background")
    bpy.ops.mesh.primitive_plane_add(size=850,location=(0,0,grade(0)-.055))
    ground = bpy.context.object
    ground.rotation_euler.x = -np.arctan(.7/65)
    matte = bpy.data.materials.new("Display base")
    matte.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = rgb("9a9c90")
    ground.data.materials.append(matte)

    def lighting(night=False):
        sun.energy = .83 if night else 4.65
        sun.color = rgb("accbff" if night else "ffe2bb")[:3]
        bg.inputs[0].default_value = rgb("7a94cd" if night else "cce3ff")
        bg.inputs[1].default_value = .53 if night else .67
        for m in bpy.data.materials:
            name = m.name.split(".")[0]
            if name in (WATER,PARK):
                p = m.node_tree.nodes.get("Principled BSDF").inputs
                p["Emission Color"].default_value = rgb("21c8da")
                p["Emission Strength"].default_value = .88 if night else .013
            if name in GLOWS:
                p = m.node_tree.nodes.get("Principled BSDF").inputs
                intensity = {GOLD:9.,WARM:8.,SOFT:4.,CITY:3.2,"PromenadeLight":4.1}
                p["Emission Strength"].default_value = intensity[name]/GLOWS[name][1] if night else .04

    def render(path,center,direction,span,width,height):
        x,z,h = center
        focus = Vector(native(x,z,h))
        vec = Vector(native(*direction)).normalized()*160
        camera.location = focus+vec
        camera.rotation_euler = (-vec).to_track_quat('-Z','Y').to_euler()
        cam.ortho_scale = span
        scene.render.resolution_x = width
        scene.render.resolution_y = height
        scene.render.filepath = str(path)
        bpy.ops.render.render(write_still=True)

    lighting()
    width = 1200 if draft else 1900
    render(HERE/"preview_2026_v8_day.png",(-24,25,8.25),(-1,-.48,.68),115,width,int(width*.75))
    render(HERE/"preview_2026_v8_roble_closeup.png",(-36,-3,3.4),(-.48,-1,.78),43,
           1450 if draft else 2200,1088 if draft else 1650)
    lighting(True)
    render(HERE/"preview_2026_v8_evening.png",(-24,24,7),(-1,-.73,.515),114,width,int(width*.68))


with tempfile.TemporaryDirectory(prefix="arboleda-") as tmp:
    CACHE = Path(tmp)
    bake_finishes()
    bake_leaves()
    build()
    if "--models-only" not in sys.argv:
        proofs()

