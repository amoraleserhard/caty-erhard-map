"""blender -b -t 6 -P scripts/build_aaa_props_2026.py (gltfpack on PATH).

Model in metres, using (right, forward, height). Blender -Y becomes glTF +Z.
Keep opaque trim in a single vertex-coloured primitive per model. The
separate paint and glass primitives can then use independent BRDFs.
"""
import gzip
import json
import os
import subprocess
import tempfile
from math import pi, sin, cos, sqrt, tau
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
WHITE, INK, TIRE, ALLOY = 'f3f4ef', '17212b', '242528', 'b7c6cf'
GLASS, RED, LED, GOLD = '163349', 'b91f24', 'e4faff', 'd29b50'
SIDES = (-1, 1)


def rgb(hexcode):
    return tuple(((int(hexcode[i:i+2], 16)/255 + .055)/1.055)**2.4 for i in (0, 2, 4))


def material(name, metal, rough, colored=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    shader = nodes.get('Principled BSDF')
    shader.inputs['Metallic'].default_value = metal
    shader.inputs['Roughness'].default_value = rough
    if colored:
        attr = nodes.new('ShaderNodeVertexColor')
        attr.layer_name = 'Tint'
        mat.node_tree.links.new(attr.outputs['Color'], shader.inputs['Base Color'])
        if name == 'Contact':
            mat.surface_render_method = 'BLENDED'
            mat.node_tree.links.new(attr.outputs['Alpha'], shader.inputs['Alpha'])
    else:
        shader.inputs['Base Color'].default_value = (*rgb(GLASS if name == 'Glass' else 'ffffff'), 1)
    return mat


paint = material('Paint', .55, .22)
glass = material('Glass', .15, .06)
trim = material('Trim', .31, .33, True)
ao = material('Contact', 0, 1, True)


class Model:
    def __init__(self, name, mat=trim):
        self.name, self.mat = name, mat
        self.verts, self.faces, self.colors, self.smooth = [], [], [], []

    def solid(self, rings, color, smooth=True, caps=True):
        n = len(rings[0])
        for j, ring in enumerate(rings):
            start = len(self.verts)
            self.verts.extend((x, -y, z) for x, y, z in ring)
            tint = (*rgb(color), 1) if isinstance(color, str) else color[j]
            self.colors.extend([tint]*n)
            if j:
                for i in range(n):
                    a, b = start+i, start+(i+1) % n
                    self.faces.append((a-n, b-n, b, a))
                    self.smooth.append(smooth)
            if caps and j in (0, len(rings)-1):
                self.faces.append(tuple(range(start, start+n)))
                self.smooth.append(False)

    def rod(self, a, b, radius, color=INK, n=8, end=None):
        axis = (Vector(b)-Vector(a)).normalized()
        u = axis.orthogonal().normalized()
        v = axis.cross(u)
        self.solid([[Vector(p)+r*(u*cos(t*tau/n)+v*sin(t*tau/n)) for t in range(n)]
                    for p, r in [(a, radius), (b, end if end is not None else radius)]], color)

    def slab(self, p, size, color, bevel=.012):
        x, y, z = p
        w, d, h = (v/2 for v in size)
        r = min(bevel, .9*w, .9*d, .9*h)
        rings = []
        for dz, inset in [(-h, r), (-h+r, 0), (h-r, 0), (h, r)]:
            a, b = w-inset, d-inset
            c = max(.001, r-inset)
            rings.append([(x+i, y+j, z+dz) for i, j in [
                (a-c, b), (-a+c, b), (-a, b-c), (-a, -b+c),
                (-a+c, -b), (a-c, -b), (a, -b+c), (a, b-c)]])
        self.solid(rings, color, False)

    def finish(self):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.verts, [], self.faces)
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        bm.to_mesh(mesh)
        bm.free()
        for poly, smooth in zip(mesh.polygons, self.smooth):
            poly.use_smooth = smooth
        if self.mat in (trim, ao):
            colors = mesh.color_attributes.new(name='Tint', type='FLOAT_COLOR', domain='POINT')
            colors.data.foreach_set('color', [c for rgba in self.colors for c in rgba])
            mesh.color_attributes.active_color = colors
        mesh.materials.append(self.mat)
        obj = bpy.data.objects.new(self.name, mesh)
        scene.collection.objects.link(obj)
        return obj


def contact(name, width, length):
    # Baked vertex opacity for standalone viewers. In the map all cards are
    # replaced by one shared instanced radial texture including pedestrians.
    m = Model(name+'_AO', ao)
    profile = [(.002, .78), (.44, .72), (.67, .55), (.85, .15), (1, 0)]
    m.solid([[(width*r*cos(t*pi/12)*.74, length*r*sin(t*pi/12)*.72, .02)
              for t in range(24)] for r, _ in profile],
            [(0, 0, 0, alpha) for _, alpha in profile], False, caps=False)
    return m.finish()


def wheels(m, w, axle, r):
    for side in SIDES:
        for y in (-axle, axle):
            def disc(profile, color, n=16):
                m.solid([[(side*(w+x*r), y+rad*r*cos(i*tau/n), r+rad*r*sin(i*tau/n))
                          for i in range(n)] for x, rad in profile], color)
            disc([(-.67, .89), (-.56, 1), (-.11, 1), (.02, .9), (.04, .66)], TIRE)
            disc([(.042, .69), (.065, .64)], ALLOY)
            disc([(.066, .56), (.07, .54)], INK)
            disc([(.071, .2), (.11, .16)], ALLOY, 8)
            for i in range(5):
                t = i*tau/5
                m.rod((side*(w+.079*r), y, r),
                      (side*(w+.079*r), y+.6*r*sin(t), r+.6*r*cos(t)), .068*r, ALLOY, 4)


def crest(x):
    return (1 if x > 0 else -1)*abs(x)**.42


def car(kind, w, h, axle, r, belt, rear, nose, deck, brow):
    name = 'Vehicle_'+kind
    body, detail, cabin = Model(name+'_Body', paint), Model(name+'_Detail'), Model(name+'_Glass', glass)
    utility = kind in ('SUV', 'Van')
    coupe = kind == 'Coupe'
    # A continuous coachbuilt shell with real openings in its lower edge.
    stations = [-2.25, -2.21, -2.12, -1.96, -.56, .12, .63, 1.96, 2.12, 2.21, 2.25]
    for a in (-axle, axle):
        stations.extend(a+(r+.046)*cos(i*pi/10) for i in range(11))
    rings = []
    for y in sorted(stations):
        u = max(0, (abs(y)-1.92)/.33)
        a = w*(1-.105*u**3)
        hood = belt-(.15 if coupe else .105)*max(0, (y-.9)/1.35)**2-.05*u**4
        gap = (r+.046)**2-(abs(y)-axle)**2
        low = r+sqrt(max(0, gap)) if gap >= -1e-6 else .165
        low = min(low, hood-.075)
        side = [(a*.93, low), (a*.985, low+.024), (a, .47*low+.53*hood),
                (a*.997, hood-.056), (a*.96, hood-.012), (a*.76, hood+.025)]
        rings.append([(x, y, z) for x, z in side+[(0, hood+.044)]+[(-x, z) for x, z in reversed(side)]])
    body.solid(rings, WHITE)
    detail.slab((0, 0, .31), (w*1.52, 4.26, .28), INK, .065)
    wheels(detail, w, axle, r)
    # Tumblehome and rake vary front to rear. Re-use the belt for chrome
    # window surrounds and paint-coloured A and C pillars.
    def pane(t):
        width = w*(.95-(.088 if utility else .166)*t)
        back = rear+(deck-rear)*t**1.18
        front = nose+(brow-nose)*t**1.08
        z = belt+.005+(h-belt-.075)*t
        return width, back, front, z

    def roof_ring(t, inset=0, lift=0):
        a, b, c, z = pane(t)
        return [((a-inset)*crest(cos(i*pi/12)), (c+b)/2+((c-b)/2-inset)*crest(sin(i*pi/12)),
                 z+lift) for i in range(24)]
    cabin.solid([roof_ring(t) for t in (0, .2, .57, .88, 1)], GLASS)
    body.solid([roof_ring(1, a, dz) for a, dz in [(-.018, -.03), (-.014, .016), (.05, .055), (.23, .075)]], WHITE)
    for s in SIDES:
        for k in [0, 1]:
            def pillar(t):
                a, b, c, z = pane(t)
                return (s*a*.908, (b+.095*(c-b)) if k == 0 else c-.095*(c-b), z)
            for lo, hi in [(0, .5), (.5, 1)]:
                body.rod(pillar(lo), pillar(hi), .061 if not k else .041, WHITE)
        for f in ([.44, .69] if utility else [.51]):
            def post(t):
                a, b, c, z = pane(t)
                return s*a, b+f*(c-b), z
            detail.rod(post(0), post(1), .046, INK, 6)
        detail.rod((s*.948*w, rear+.26, belt+.026), (s*.948*w, nose-.26, belt+.026), .017, ALLOY)
        detail.slab((s*w, nose-.39, belt+.09), (.225, .135, .094), INK, .04)
        detail.slab((s*.958*w, 0, .216), (.113, 1.72, .067), INK)
        for y in ([.1] if coupe else [-.78, .24]):
            detail.slab((s*.998*w, y, belt-.104), (.028, .19, .035), ALLOY)
        if utility:
            detail.rod((s*w*.695, deck+.19, h+.017), (s*w*.695, brow-.12, h+.017), .035, ALLOY)
        for a in (-axle, axle):
            arc = [(s*w, a+(r+.03)*cos(i*pi/10), r+(r+.03)*sin(i*pi/10)) for i in range(11)]
            for p, q in zip(arc, arc[1:]):
                detail.rod(p, q, .025, INK if utility else '525962', 5)
        for end, color, z in [(1, LED, belt-.23), (-1, RED, belt-.13)]:
            detail.slab((s*w*.675, end*2.244, z), (.405, .069, .109), INK, .033)
            detail.slab((s*w*.675, end*2.28, z+.008), (.366, .016, .046), color)
    for end in SIDES:
        detail.slab((0, end*2.245, .265), (w*1.73, .093, .112), INK, .044)
        detail.slab((0, end*2.29, .274), (w*1.49, .015, .023), ALLOY)
    grille = .443 if coupe else belt-.27 if utility else .511
    height = .188 if coupe else .399 if utility else .31
    detail.slab((0, 2.248, grille), (.81, .062, height), ALLOY, .03)
    detail.slab((0, 2.28, grille), (.766, .02, height-.044), INK)
    if utility or coupe:
        for j in (-1, 0, 1):
            detail.slab((0, 2.293, grille+j*height*.206), (.75, .014, .019), ALLOY)
    else:
        for j in range(-4, 5):
            detail.slab((j*.079, 2.293, grille), (.017, .014, .245), ALLOY)
    detail.rod((0,2.298,grille), (0,2.314,grille), .063, ALLOY, 12)
    detail.rod((0,2.315,grille), (0,2.32,grille), .04, INK, 12)
    detail.slab((0, -2.26, .51), (.39, .023, .125), WHITE)
    return [body.finish(), detail.finish(), cabin.finish(), contact(name, 2*w, 4.5)]


def cart():
    m, screen = Model('GolfCart_Mesh'), Model('GolfCart_Glass', glass)
    wheels(m, .593, .726, .244)
    m.slab((0, 0, .275), (1.08, 2.07, .139), INK, .063)
    m.slab((0, -.56, .512), (1.06, .79, .36), WHITE, .14)
    m.solid([[(x*crest(cos(i*pi/10)), y+d*crest(sin(i*pi/10)), z) for i in range(20)]
             for x, y, d, z in [(.52,.76,.33,.34),(.59,.76,.345,.58),(.545,.723,.31,.69),(.5,.643,.215,.77)]], WHITE)
    m.slab((0, 1.046, .4), (1.08, .126, .122), INK, .046)
    m.slab((0, .016, 1.789), (1.27, 1.98, .109), 'fff7e5', .053)
    m.slab((0, 0, 1.734), (1.21, 1.9, .037), INK)
    m.rod((.263,.593,.563), (.263,.27,.925), .025)
    m.rod((.263,.28,.909), (.263,.25,.947), .153)
    # Seated driver, with a peaked cap and hands on the steering wheel.
    polo, skin = '347772', 'c08961'
    def oval(z, y, w, d):
        return [(.263+w*cos(i*pi/8), y+d*sin(i*pi/8), z) for i in range(16)]
    m.solid([oval(.788,-.278,.168,.138), oval(1.17,-.239,.206,.135),
             oval(1.236,-.217,.143,.119), oval(1.249,-.211,.074,.074)], polo)
    m.solid([oval(1.231,-.207,.068,.072), oval(1.317,-.172,.093,.105),
             oval(1.433,-.185,.107,.119), oval(1.477,-.192,.089,.098)], skin)
    m.solid([oval(1.424,-.189,.113,.123), oval(1.467,-.189,.111,.124),
             oval(1.51,-.189,.07,.071)], WHITE)
    m.slab((.263,-.058,1.432), (.178,.141,.021), WHITE)
    for s in SIDES:
        shoulder = (.263+s*.174,-.217,1.164)
        elbow = (.263+s*.211,-.015,1.024)
        m.rod(shoulder, elbow, .07, polo, 8, .048)
        m.rod(elbow, (.263+s*.106,.253,.976), .044, skin, 8, .031)
        knee = (.263+s*.106,.127,.761)
        m.rod((.263+s*.091,-.29,.838), knee, .096, '344453')
        m.rod(knee, (.263+s*.107,.245,.405), .071, '344453', 8, .046)
    screen.solid([[(s*.515, y+q*.015, z) for s,q in [(1,1),(-1,1),(-1,-1),(1,-1)]]
                  for y,z in [(.707,.74),(.576,1.36)]], GLASS)
    for s in SIDES:
        m.slab((s*.364, 1.084, .563), (.231, .04, .077), LED)
        m.rod((s*.521,.72,.65), (s*.521,.5,1.76), .027)
        m.rod((s*.496,-.68,.55), (s*.496,-.71,1.76), .032)
        m.slab((s*.262,-.276,.739), (.493,.451,.126), 'e2be8c', .061)
        m.slab((s*.262,-.526,.954), (.486,.139,.436), 'e2be8c', .065)
        m.rod((s*.225,-.884,.469), (s*.225,-1.104,1.205), .155, '834b32' if s>0 else '24493e', 12)
        for z in (.68, 1.09):
            y = -.884-(z-.469)*.3
            m.rod((s*.225,y,z), (s*.225,y-.019,z+.063), .164, GOLD)
        for j in (-1,0,1):
            tip = (s*.225+.091*j,-1.19,1.485+.064*j)
            m.rod((s*.225,-1.1,1.16), tip, .012, ALLOY)
            m.slab(tip, (.084,.061,.049), INK)
    return [m.finish(), screen.finish(), contact('GolfCart', 1.2, 2.24)]


def airliner():
    m = Model('Airliner_Mesh')
    navy, cyan = '14345c', '19a5b5'
    def barrel(x, sections, color, n=24):
        m.solid([[(x+r*cos(i*tau/n), y, z+r*sin(i*tau/n)) for i in range(n)]
                 for y,z,r in sections], color)
    barrel(0, [(-21,4.72,.21),(-20,4.56,.58),(-17,4.22,1.18),(-14,3.78,1.8),
               (-11,3.6,2.06),(-9,3.6,2.14),(13,3.6,2.14),(15,3.56,2.08),
               (16.5,3.45,1.89),(17.8,3.23,1.53),(18.8,3.05,1.05),(19.36,3,.56),(19.57,3,.09)], WHITE)
    # Wrap the flight deck band around the taper rather than using a flat visor.
    m.solid([[(r*cos(t), y, z+r*sin(t)) for t in (.16,.23,.48,.56,.82,1.06,1.32,pi/2,pi-1.32,pi-1.06,pi-.82,pi-.56,pi-.48,pi-.23,pi-.16)]
             for y,z,r in [(16.15,3.48,1.96),(16.5,3.45,1.923),(17.8,3.23,1.56),(18.35,3.13,1.314)]], navy)
    def foil(s, stations, color):
        m.solid([[(s*x, y+d*f, z+h*g) for f,g in
                  [(-.5,0),(-.14,.84),(.31,1),(.5,.25),(.49,-.36),(.26,-.69),(-.13,-.45)]]
                 for x,y,z,d,h in stations], color)
    for s in SIDES:
        m.slab((s*2.127,1.25,3.83), (.047,24.1,.388), navy)
        for j in range(34):
            m.slab((s*2.155,-10.3+j*.697,3.846), (.023,.273,.294), '83a4b9')
        m.rod((s*2.078,-10.4,3.09), (s*2.078,13,3.09), .063, cyan)
        foil(s, [(.79,.42,2.84,9,.64),(5,-.27,2.97,6.22,.46),
                 (11,-3.59,3.34,3.7,.27),(18.2,-7.48,4.29,1.88,.116)], 'd0dce6')
        foil(s, [(18.15,-7.47,4.28,1.9,.13),(18.78,-7.99,4.61,1.68,.11),
                 (19.42,-8.96,6.23,.8,.08)], navy)
        foil(s, [(19.39,-8.95,6.2,.83,.08),(19.54,-9.18,6.56,.7,.037)], cyan)
        foil(s, [(.33,-16.33,4.31,4.8,.32),(7.87,-19.65,5.39,1.33,.095)], 'c0cedc')
        x = s*7.6
        m.rod((x,-1.7,3.13), (x,1.23,2.39), .351, ALLOY)
        barrel(x, [(-2,1.42,.77),(-1.38,1.42,1.01),(-.25,1.42,1.35),(1.57,1.42,1.42),(2.42,1.42,1.31)], navy, 20)
        barrel(x, [(2.4,1.42,1.32),(2.57,1.42,1.29),(2.61,1.42,1.18)], ALLOY, 20)
        barrel(x, [(2.615,1.42,1.113),(2.62,1.42,1.113)], INK, 20)
        for j in range(12):
            t = j*pi/6
            m.rod((x,2.634,1.42), (x+cos(t),2.634,1.42+sin(t)), .052, '485365', 4)
        m.rod((x,2.64,1.42), (x,2.84,1.42), .265, ALLOY, 12, .07)
        barrel(x, [(-2.57,1.42,.49),(-2,1.42,.74)], '506274', 16)
    def fin(stations, color):
        m.solid([[(w*i, y+d*j, z) for i,j in [(0,-.5),(1,.2),(0,.5),(-1,.2)]]
                 for z,y,d,w in stations], color)
    fin([(4.53,-15.84,8.47,.52),(6.1,-16.97,5.76,.42),(10.81,-19.84,2.85,.21)], navy)
    fin([(10.8,-19.84,2.85,.21),(11.68,-20.41,2.22,.13)], cyan)
    fin([(7.44,-17.84,2.92,.467),(9.88,-19.12,.69,.31)], GOLD)
    return [m.finish()]


def lamp():
    m = Model('Streetlamp_Pole')
    bronze = '493e37'
    # Five-sided continuous sweep. The luminaire centre is .8 m down the arm.
    m.solid([[(r*cos(i*tau/5), y+r*sin(i*tau/5)*cos(t), z-r*sin(i*tau/5)*sin(t))
              for i in range(5)] for y,z,r,t in
             [(0,0,.119,0),(0,.35,.098,0),(0,.46,.067,0),(0,3.89,.044,0),
              (.061,4.136,.043,.5),(.23,4.29,.042,1.14),(.41,4.33,.042,pi/2),(.88,4.33,.042,pi/2)]], bronze)
    m.rod((0,.55,4.311), (0,1.015,4.311), .097, bronze, 5)
    m.rod((0,.619,4.244), (0,.974,4.244), .065, 'ffce80', 5)
    return [m.finish()]


groups = [
    car('Sedan', .937, 1.445, 1.371, .338, .914, -1.609, 1.156, -.977, .476),
    car('SUV', 1.001, 1.792, 1.368, .388, 1.072, -2.041, 1.247, -1.694, .638),
    car('Coupe', .945, 1.279, 1.367, .346, .848, -1.854, 1.097, -.675, .305),
    car('Van', 1.012, 2.134, 1.451, .352, 1.139, -2.153, 1.707, -2.016, 1.197),
    cart(), airliner(), lamp()
]
with tempfile.TemporaryDirectory() as scratch:
    raw = Path(scratch)/'props.gltf'
    packed = Path(scratch)/'packed.glb'
    bpy.ops.export_scene.gltf(filepath=str(raw), export_format='GLTF_SEPARATE', export_yup=True,
                             export_vertex_color='ACTIVE', export_normals=True)
    # Blender 5 can export vertex alpha without marking the material blended.
    document = json.loads(raw.read_text())
    card = next(mat for mat in document['materials'] if mat['name'] == 'Contact')
    card['alphaMode'] = 'BLEND'
    # gltfpack otherwise folds a fully opaque base factor into OPAQUE even
    # though the exported vertex alpha fades from the centre to the rim.
    card['pbrMetallicRoughness']['baseColorFactor'] = [1, 1, 1, .98]
    raw.write_text(json.dumps(document))
    subprocess.run([os.getenv('GLTFPACK', 'gltfpack'), '-i', str(raw), '-o', str(packed),
                    '-cc', '-kn', '-km', '-vpf', '-vp', '16', '-vnf', '-kv'], check=True)
    size = len(gzip.compress(packed.read_bytes(), compresslevel=6))
    print('gzip bytes:', size, flush=True)
    assert size <= 550000
    (ROOT/'public/models/aaa-props-2026.glb').write_bytes(packed.read_bytes())

# Studio contact sheet. Arrange only after export so all the anchors stay
# coincident at the origin. The aircraft is shown at reduced scale.
for group, (x,y,yaw,scale,tint) in zip(groups, [
    (-5.21,-3.46,.78,1,'426596'), (0,-3.46,.79,1,'f6e9d3'),
    (5.23,-3.46,.85,1,'a3232b'), (-5.33,2.18,.86,1,'8b9ba5'),
    (-1.47,2.55,.56,1.38,WHITE), (4,3.06,-.59,.177,WHITE), (.43,2.48,-1.22,.83,WHITE)
]):
    for obj in group:
        obj.location = (x,y,0)
        obj.rotation_euler.z = yaw
        obj.scale = (scale,)*3
        if obj.data.materials[0] == paint:
            mat = paint.copy()
            shader = mat.node_tree.nodes.get('Principled BSDF')
            shader.inputs['Base Color'].default_value = (*rgb(tint),1)
            shader.inputs['Coat Weight'].default_value = 1
            obj.data.materials[0] = mat
        obj.hide_render = obj.name.endswith('_AO')

bpy.ops.mesh.primitive_plane_add(size=200, location=(0,0,-.002))
floor = material('Slate', .08, .63)
floor.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value = (.19,.218,.26,1)
bpy.context.object.data.materials.append(floor)
scene.world = bpy.data.worlds.new('Studio')
scene.world.color = (.39,.46,.59)
for p, energy, width, height in [((-7,-7,10), 2300, 8, 5), ((1,6,9),2700,12,3), ((9,-2,6),1150,6,2)]:
    bpy.ops.object.light_add(type='AREA', location=p)
    light = bpy.context.object
    light.rotation_euler = (-Vector(p)).to_track_quat('-Z', 'Y').to_euler()
    light.data.shape = 'RECTANGLE'
    light.data.size, light.data.size_y, light.data.energy = width, height, energy
bpy.ops.object.camera_add(location=(0,-22,14))
scene.camera = camera = bpy.context.object
camera.rotation_euler = (Vector((0,0,.65))-camera.location).to_track_quat('-Z','Y').to_euler()
camera.data.type = 'ORTHO'
camera.data.ortho_scale = 17.2
scene.render.engine = 'CYCLES'
scene.cycles.samples = 10
scene.cycles.use_denoising = True
scene.render.resolution_x, scene.render.resolution_y = 1800, 998
scene.render.resolution_percentage = 100
scene.render.filepath = str(ROOT/'scripts/preview_aaa_props_2026.png')
bpy.ops.render.render(write_still=True)
