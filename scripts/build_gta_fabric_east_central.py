"""Blender 5.2, background mode. Build, round-trip and photograph zones 1–7.

Coordinates stay in the input grid (5 m/unit). Only the material batches and
aggregate counts leave Blender. No addresses, source ids or building names.
"""
from array import array
from collections import defaultdict
from hashlib import blake2s
import json
from math import dist, hypot, floor
from pathlib import Path
import struct
import sys
import traceback

import bpy
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt, tessellate_polygon
import numpy as np

HERE = Path(__file__).resolve().parent
DATA = HERE / 'gta_data'
MODELS = HERE.parent / 'public' / 'models'
SHARDS = {
    'east': ('fabric_east_z1_z2_z3', 6190, 6500000),
    'central': ('fabric_central_z4_z5_z6_z7', 9407, 7500000),
}
WAVE2_EXCLUDED_IDS = {
    '65d08079-c7b',
    'b3ce53a1-5b2',
    'ba56b53f-a0c',
    'a844c0da-976',
    'effb62e4-ad6',
}
NAMES = {
    'tower': 'ContextWindowGlow_Glass',
    'shop': 'ContextWindowGlow_Retail',
    'office': 'ContextWindowGlow',
    'bone': 'ContextWindowGlow_Residential',
    'lime': 'ContextWindowGlow_Residential_Limestone',
    'stone': 'Facade_Concrete',
    'roof': 'Roof_Membrane',
    'slate': 'Roof_Slate',
}


def atlas(kind):
    """One 6 x 3.4 m repeat. Correlate roughness, emission and albedo by pane."""
    size = 512
    v, u = (np.indices((size, size)) + .5) / size
    rgb = np.empty((size, size, 3), np.float32)
    light = np.zeros_like(rgb)
    orm = np.empty_like(rgb)
    orm[:] = (255, 210, 0)
    rng = np.random.default_rng(729)
    grain = rng.integers(-3, 4, (128, 128)).repeat(4, 0).repeat(4, 1)
    grain = grain + rng.integers(-2, 3, (32, 32)).repeat(16, 0).repeat(16, 1)

    def block(x, y, w, h, color):
        mask = (u >= x) & (u < x+w) & (v >= y) & (v < y+h)
        rgb[mask] = color
        return mask

    def glass(x, y, w, h, bays, tones):
        block(x-.012, y-.024, w+.024, h+.054, (168, 153, 134))
        block(x-.006, y-.01, w+.012, h+.026, (49, 43, 38))
        for i in range(bays):
            a, b = x + i*w/bays, w/bays
            mask = block(a+.005, y+.012, b-.01, h-.024, (55, 65, 67))
            t = (v[mask]-y)/h
            s = (u[mask]-a)/b
            # Sky gradient, distant reflected roof line, interior blinds and jamb AO.
            value = (15*t + 17*(t > .41+.065*np.sin(8*s+2*i)) +
                     6*(s < .19) + 4*(s > .86) - 20*(t > .88) -
                     13*(s < .095) + 5*(i % 3))
            if kind == 'tower':
                rgb[mask] = (32, 53, 65)
            else:
                rgb[mask] = (36, 42, 44)
            rgb[mask] += value[:, None]
            orm[mask] = (255, 57, 92)
            intensity = tones[i % len(tones)] * (.78+.22*(s > .22)) * (1-.35*(t > .83))
            light[mask] = intensity[:, None] * np.array([255, 219, 168])
            block(a+.002, y+.008, .003, h-.016, (149, 131, 109))
        block(x-.013, y-.023, w+.026, .012, (216, 201, 180))

    rgb[:] = (234, 226, 213)
    if kind in ('roof','slate'):
        rgb[:] = (194, 187, 172) if kind == 'roof' else (135, 139, 136)
        rgb += ((u*8 % 1 < .026)*-14 + (v*4 % 1 < .017)*-11 +
                (u*4 % 1 < .49)*3)[..., None]
        # Flashing, small louvered condenser and a glazed light well.
        equipment = [(.15, .29, .16, .23)]
        if kind == 'roof':
            equipment.append((.68, .69, .19, .16))
        else:
            equipment.append((.37, .29, .16, .23))
        for x, y, w, h in equipment:
            block(x-.023, y-.034, w+.033, h+.05, (122, 117, 107))
            block(x, y, w, h, (222, 217, 205))
            block(x+.012, y+.018, w-.024, h-.036, (86, 96, 98))
            if x < .5:
                radial = np.hypot((u-x-w/2)*1.75, v-y-h/2)
                rgb[(radial < .083) & (radial % .017 < .007)] = (154, 154, 146)
            else:
                block(x+w/2, y, .009, h, (206, 197, 183))
        rgb += rng.integers(-5, 6, (256,256)).repeat(2,0).repeat(2,1)[..., None]
    elif kind == 'stone':
        rgb[:] = (199, 191, 178)
        rgb[(u*4 % 1 < .01) | (v*3 % 1 < .018)] = (144, 135, 121)
        rgb[((u*8 % 1-.5)**2 + (v*6 % 1-.5)**2) < .001] = (131, 123, 110)
    elif kind == 'tower':
        rgb[:] = (141, 146, 140)
        block(0, .01, 1, .16, (66, 76, 79))
        block(0, .155, 1, .032, (219, 201, 174))
        for i in range(2):
            glass(.029+i*.5, .215, .442, .704, 2, ((.03,.09), (.76,.5))[i])
            block(i*.5, 0, .019, 1, (230, 216, 190))
            block(i*.5+.019, 0, .008, 1, (125, 106, 87))
    elif kind == 'shop':
        rgb[:] = (219, 201, 171)
        glass(.055, .035, .89, .728, 5, (.62,.8,.21,.34,.75))
        block(.05, .59, .9, .017, (48, 37, 31))
        block(.025, .788, .95, .092, (84, 67, 55))
        block(.025, .87, .95, .012, (180, 151, 112))
    elif kind == 'office':
        rgb[:] = (225, 213, 192)
        for i in range(3):
            glass(.038+i/3, .233, .255, .56, 2, ((.06,.04), (.65,.8), (.21,.12))[i])
        block(0, .92, 1, .028, (167, 150, 130))
    else:
        if kind == 'lime':
            rgb[:] = (221, 210, 190)
            rgb[((u*5+np.floor(v*8)*.5) % 1 < .012) | (v*8 % 1 < .019)] -= 18
            block(.684, .06, .225, .845, (118, 91, 68))
            for x in np.arange(.69, .901, .024):
                block(x, .06, .009, .845, (74, 57, 44))
            glass(.064, .187, .559, .64, 3, (.09,.57,.65))
        else:
            block(.026, .083, .19, .822, (199, 191, 178))
            glass(.073, .268, .092, .474, 1, (.11,))
            glass(.266, .298, .668, .433, 4, (.66,.45,.04,.05))
            block(.242, .228, .71, .031, (147, 132, 111))
        block(0, .896, 1, .05, (175, 162, 145))
        block(0, .942, 1, .013, (101, 88, 73))
        block(0, .955, 1, .045, (237, 230, 217))
    rgb += grain[..., None]
    return rgb, light, orm


def material(kind):
    mat = bpy.data.materials.new(NAMES[kind])
    mat.use_nodes = True
    mat.use_backface_culling = True
    tree = mat.node_tree
    shader = tree.nodes.get('Principled BSDF')

    def texture(label, pixels, data=False):
        h, w = pixels.shape[:2]
        image = bpy.data.images.new(kind+'_'+label, width=w, height=h, alpha=False, is_data=data)
        if data:
            image.colorspace_settings.name = 'Non-Color'
        rgba = np.ones((h, w, 4), np.float32)
        colors = np.clip(pixels, 0, 255)/255
        # Byte-backed images store encoded sRGB samples, including on pack().
        rgba[:, :, :3] = colors
        image.pixels.foreach_set(rgba.ravel())
        image.pack()
        node = tree.nodes.new('ShaderNodeTexImage')
        node.image = image
        return node.outputs[0]

    rgb, light, orm = atlas(kind)
    tree.links.new(texture('albedo', rgb), shader.inputs['Base Color'])
    shader.inputs['Roughness'].default_value = .82
    if light.any():
        split = tree.nodes.new('ShaderNodeSeparateColor')
        tree.links.new(texture('orm', orm, True), split.inputs[0])
        tree.links.new(split.outputs[1], shader.inputs['Roughness'])
        tree.links.new(split.outputs[2], shader.inputs['Metallic'])
        tree.links.new(texture('windows', light), shader.inputs['Emission Color'])
        shader.inputs['Emission Strength'].default_value = .22
    return mat


def edges(poly):
    return zip(poly, poly[1:]+poly[:1])


def area(poly):
    return .5*sum(a*d-b*c for (a,b),(c,d) in edges(poly))


def load_boxes():
    grid = defaultdict(list)
    for b in json.loads((DATA/'existing_footprints.json').read_text())['boxes']:
        x0, x1, z0, z1 = b['x0']-.018, b['x1']+.018, b['z0']-.018, b['z1']+.018
        for i in range(floor(x0/16), floor(x1/16)+1):
            for j in range(floor(z0/16), floor(z1/16)+1):
                grid[i,j].append((x0,x1,-z1,-z0))
    return grid


def footprint(record, grid):
    poly = [(x,-z) for x,z in record['p']]
    if area(poly) < 0:
        poly.reverse()
    xs, ys = zip(*poly)
    boxes = {b for i in range(floor(min(xs)/16), floor(max(xs)/16)+1)
             for j in range(floor(-max(ys)/16), floor(-min(ys)/16)+1)
             for b in grid.get((i,j), ())
             if min(xs)<b[1] and max(xs)>b[0] and min(ys)<b[3] and max(ys)>b[2]}
    if not boxes:
        return poly
    # Upstream excludes by centroid. Cut crossing edges against the expanded
    # exclusion rectangles, retaining the largest connected exterior.
    pts = list(map(Vector, poly))
    faces = [list(range(len(pts)))]
    for a,b,c,d in sorted(boxes):
        faces.append(list(range(len(pts),len(pts)+4)))
        pts.extend(map(Vector, [(a,c),(b,c),(b,d),(a,d)]))
    verts, _, cells, _, _, owners = delaunay_2d_cdt(pts, [], faces, 4, 1e-5)
    parts = [[tuple(verts[i]) for i in cell] for cell, tags in zip(cells, owners)
             if list(tags) == [0]]
    assert parts, record['id']
    return max(parts, key=area)


class Batch:
    def __init__(self):
        self.points = []
        self.faces = []
        self.uv = array('f')

    def face(self, points, coords):
        start = len(self.points)
        self.points.extend(points)
        self.faces.append(tuple(range(start, len(self.points))))
        self.uv.extend(coords)

    def walls(self, poly, lo, hi, phase=0, offset=0):
        v = (hi-lo)*5/3.4
        for a,b in edges(poly):
            u = dist(a,b)*5/6
            self.face([(*a,lo), (*b,lo), (*b,hi), (*a,hi)],
                      (phase,offset, phase+u,offset, phase+u,offset+v, phase,offset+v))

    def cap(self, poly, height, scale=1):
        x,y = poly[0]
        self.face([(*q,height) for q in poly],
                  [k for a,b in poly for k in ((a-x)/scale,(b-y)/scale)])

    def create(self, kind):
        mesh = bpy.data.meshes.new(kind)
        mesh.from_pydata(self.points, [], self.faces)
        mesh.uv_layers.new().data.foreach_set('uv', self.uv)
        mesh.materials.append(material(kind))
        bpy.context.collection.objects.link(bpy.data.objects.new(kind, mesh))
        return sum(len(f)-2 for f in self.faces)


def terrace(poly, seed):
    """Fit an oriented rectangle inside even deeply concave footprints.

    In local width/depth coordinates the first edge touched by an expanding
    square is at a vertex or where an edge crosses a diagonal.
    """
    a,b = max(edges(poly), key=lambda e: dist(*e))
    length = dist(a,b)
    c, s = (b[0]-a[0])/length, (b[1]-a[1])/length
    xy = [(x*c+y*s,y*c-x*s) for x,y in poly]
    xs,ys = zip(*xy)
    w,h = (max(xs)-min(xs))*.5, (max(ys)-min(ys))*.5
    cx,cy = min(xs)+w, min(ys)+h
    centers = [(cx,cy)]
    if len(xy) > 4:
        tris = [[xy[i] for i in tri] for tri in tessellate_polygon([list(map(Vector,xy))])]
        for tri in sorted(tris,key=lambda f: -abs(area(f)))[:4]:
            centers.append(tuple(sum(col)/3 for col in zip(*tri)))
    best = 0
    for x,y in centers:
        if not sum((b>y)!=(d>y) and x < a+(y-b)*(e-a)/(d-b)
                   for (a,b),(e,d) in edges(xy))%2:
            continue
        for ratio in (w/h, 1, 2.2, .48):
            scaled = [((a-x)/ratio,b-y) for a,b in xy]
            radius = min(max(abs(a),abs(b)) for a,b in scaled)
            for (a,b),(e,d) in edges(scaled):
                for sign in (-1,1):
                    i,j = a+sign*b,e+sign*d
                    if i*j < 0:
                        radius = min(radius, abs((i*e-j*a)/(i-j)))
            score = radius*radius*ratio
            if score > best:
                best = score
                origin = (x,y)
                wide,deep = radius*ratio,radius
    assert best > 0
    def rect(x,y,dx,dy):
        return [(a*c-b*s,a*s+b*c) for a,b in
                ((x-dx,y-dy),(x+dx,y-dy),(x+dx,y+dy),(x-dx,y+dy))]
    x,y = origin
    wide *= .74 + seed[1]*.0006
    deep *= .69 + seed[2]*.00072
    room = rect(x,y,wide,deep)
    plant = rect(x+wide*(.15 if seed[3]%2 else -.19),y+.13*deep,
                 min(.91,wide*.36),min(.66,deep*.38))
    return room, plant


def parapet(batch, poly, height):
    # Limited miters keep coping on the roof at acute corners.
    inner = []
    for i, p in enumerate(poly):
        a,b = poly[i-1],poly[(i+1)%len(poly)]
        la,lb = dist(a,p),dist(p,b)
        nx = (a[1]-p[1])/la + (p[1]-b[1])/lb
        ny = (p[0]-a[0])/la + (b[0]-p[0])/lb
        norm = max(1e-6, hypot(nx,ny))
        shift = min(.075/norm,.066,la*.24,lb*.24)/norm
        inner.append((p[0]+nx*shift,p[1]+ny*shift))
    top = height+.078
    batch.walls(poly,height,top)
    # Sloped coping drains inward. The inner arris meets the membrane.
    for (a,b),(d,c) in zip(edges(poly),edges(inner)):
        u = dist(a,b)*5/6
        batch.face([(*a,top),(*b,top),(*c,height),(*d,height)], (0,0,u,0,u,.06,0,.06))


def geometry(records, grid):
    batches = {k: Batch() for k in NAMES}
    stone = batches['stone']
    anchors = []
    cut = 0
    for r in records:
        poly = footprint(r,grid)
        cut += abs(area(poly)-abs(area(r['p'])))>.0001
        seed = blake2s(r['id'].encode(),digest_size=8).digest()
        height = r['h']*(.88+.24*seed[0]/255)/5
        grade = max(r['y'],r['ymax']-.22)
        low = r['ymin']-.6
        anchors.append([*poly[0],low])
        stone.walls(poly,low,grade)
        tower = r['h']>=12
        retail = (r['c'] in ('commercial','retail','school','college','hospital','office')
                  or (not r['c'] and r['z'] in (1,3,6,7) and r['a']>480))
        style = 'tower' if tower else 'office' if retail else ('bone','lime')[seed[3]%2]
        setback = r['a']>260 or r['h']>=11
        upper = min(.68,height*.39) if setback else 0
        deck = grade+height-upper
        start = grade
        if retail and not tower:
            start = min(deck,grade+.68)
            batches['shop'].walls(poly,grade,start)
        if deck-start>.01:
            # Keep slab bands aligned to the cornice, varying the bay phase.
            if tower:
                level = deck
                story = 0
                while level-start > .001:
                    sill = max(level-.68,start)
                    phase = ((seed[story%8]+story)%4)*.25
                    batches[style].walls(poly,sill,level,phase,1-(level-sill)*5/3.4)
                    story += 1
                    level = sill
            else:
                batches[style].walls(poly,start,deck,(seed[4]%4)*.25,1-(deck-start)*5/3.4)
        elif start < deck:
            stone.walls(poly,start,deck)
        roof = batches['roof' if seed[6]<168 else 'slate']
        roof.cap(poly,deck,3.2+seed[7]/180)
        parapet(stone,poly,deck)
        if setback:
            room, plant = terrace(poly,seed)
            crown = grade+height
            cladding = style
            if style in ('bone','lime') and seed[2]<145:
                cladding = 'lime' if style=='bone' else 'bone'
            batches[cladding].walls(room,deck,crown,0,1-upper*5/3.4)
            roof.cap(room[1:]+room[:1],crown,3.8+seed[1]/160)
            parapet(stone,room,crown)
            if r['a']>350 or tower:
                peak = crown+.28+.14*seed[5]/255
                stone.walls(plant,crown,peak)
                roof.cap(plant,peak,1.55)
    print('Exclusion cuts:',cut,flush=True)
    triangles = {k:batches.pop(k).create(k) for k in list(batches)}
    return triangles, np.asarray(anchors)


def export(path):
    result = bpy.ops.export_scene.gltf(
        filepath=str(path),export_format='GLB',export_yup=True,
        export_draco_mesh_compression_enable=True,export_draco_mesh_compression_level=9,
        export_draco_position_quantization=18,export_draco_normal_quantization=8,
        export_draco_texcoord_quantization=12,export_animations=False,
        export_image_format='AUTO',export_cameras=False,export_lights=False)
    assert result == {'FINISHED'}


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def verify(path, triangles, anchors):
    raw = path.read_bytes()
    doc = json.loads(raw[20:20+struct.unpack_from('<I',raw,12)[0]])
    primitives = [p for m in doc['meshes'] for p in m['primitives']]
    assert len(primitives)==len(doc['materials'])==len(NAMES)<=8
    assert all('KHR_draco_mesh_compression' in p['extensions'] for p in primitives)
    for mat in doc['materials']:
        assert not mat.get('doubleSided',False)
        assert 'baseColorTexture' in mat['pbrMetallicRoughness']
        if 'ContextWindowGlow' in mat['name']:
            assert 'emissiveTexture' in mat
            assert 'metallicRoughnessTexture' in mat['pbrMetallicRoughness']
    print('bytes',len(raw),'textures',[(i['name'],doc['bufferViews'][i['bufferView']]['byteLength'])
                                     for i in doc['images']],flush=True)
    reset()
    assert bpy.ops.import_scene.gltf(filepath=str(path)) == {'FINISHED'}
    totals = {}
    lo,hi = np.full(3,np.inf),np.full(3,-np.inf)
    for obj in bpy.context.scene.objects:
        mesh = obj.data
        kind = next(k for k,n in NAMES.items() if n==mesh.materials[0].name)
        totals[kind] = len(mesh.polygons)
        xyz = np.empty(len(mesh.vertices)*3,np.float32)
        mesh.vertices.foreach_get('co',xyz)
        xyz = xyz.reshape(-1,3)
        assert np.isfinite(xyz).all() and mesh.uv_layers
        if kind=='stone':
            # Match one independently predicted below-grade vertex per record
            # against the decoded mesh, allowing for Draco quantization.
            from mathutils.kdtree import KDTree
            tree = KDTree(len(xyz))
            for i,pt in enumerate(xyz):
                tree.insert(pt,i)
            tree.balance()
            errors = [tree.find(p)[2] for p in anchors]
            assert max(errors)<.005, max(errors)
        world = np.asarray(obj.matrix_world)
        coords = xyz @ world[:3,:3].T + world[:3,3]
        gltf = coords[:,[0,2,1]]*[1,1,-1]
        lo,hi = np.minimum(lo,gltf.min(0)),np.maximum(hi,gltf.max(0))
    print(path.name,len(anchors),'buildings',len(primitives),'draws',sum(totals.values()),
          'triangles',totals,'XYZ',lo.round(4),hi.round(4),flush=True)
    assert totals==triangles,triangles
    return len(raw)


def main():
    grid = load_boxes()
    for name,(source,count,limit) in SHARDS.items():
        records = [
            r for r in json.loads((DATA/(source+'.json')).read_text())
            if r['id'] not in WAVE2_EXCLUDED_IDS
        ]
        assert len(records)==len({r['id'] for r in records})==count
        path = MODELS/f'gta-fabric-{name}-2026.glb'
        reset()
        triangles, anchors = geometry(records,grid)
        export(path)
        size = verify(path,triangles,anchors)
        assert size<=limit,(size,limit)
        photograph(name)


def proof_ground():
    # Reproduce bilinear DEM on a fine grid, strictly for the photographs.
    dem = json.loads((HERE/'sierra_dem_grid_full.json').read_text())
    heights = np.asarray(dem['heightsUnits'])
    nz,nx = heights.shape
    x = np.linspace(dem['xMinUnits'], dem['xMaxUnits'], nx)
    z = np.linspace(dem['zMinUnits'], dem['zMaxUnits'], nz)
    pts = [(a,-b,heights[j,i]) for j,b in enumerate(z) for i,a in enumerate(x)]
    faces = [(k,k+nx,k+nx+1,k+1) for j in range(nz-1) for i in range(nx-1)
             for k in (j*nx+i,)]
    mesh = bpy.data.meshes.new('Proof grade')
    mesh.from_pydata(pts,[],faces)
    ground = bpy.data.materials.new('Proof grade')
    ground.use_nodes = True
    ground.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value = (.13,.177,.148,1)
    mesh.materials.append(ground)
    obj = bpy.data.objects.new('Proof grade',mesh)
    bpy.context.collection.objects.link(obj)
    subdiv = obj.modifiers.new('Bilinear','SUBSURF')
    subdiv.subdivision_type = 'SIMPLE'
    subdiv.render_levels = 2


def photograph(name):
    proof_ground()
    path = HERE/f'preview_gta_fabric_{name}.png'
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 5
    scene.cycles.max_bounces = 2
    scene.cycles.use_denoising = True
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.filepath = str(path)
    scene.world = bpy.data.worlds.new('Daylight')
    scene.world.use_nodes = True
    sky = scene.world.node_tree.nodes.get('Background')
    sky.inputs[0].default_value = (.55,.72,1,1)
    bpy.ops.object.light_add(type='SUN')
    sun = bpy.context.object
    sun.data.energy = 4.1
    sun.data.angle = .085
    sun.data.color = (1,.895,.78)
    sun.rotation_euler = Vector((.65,-.44,-.65)).to_track_quat('-Z','Y').to_euler()
    bpy.ops.object.camera_add()
    camera = scene.camera = bpy.context.object
    camera.data.type = 'ORTHO'
    camera.data.clip_end = 6000
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'

    def view(w,h,target,offset,span):
        scene.render.resolution_x,scene.render.resolution_y = w,h
        camera.data.ortho_scale = span
        camera.location = Vector(target)+Vector(offset)
        camera.rotation_euler = (-Vector(offset)).to_track_quat('-Z','Y').to_euler()
        bpy.ops.render.render(write_still=True)
        photo = bpy.data.images.load(str(path), check_existing=False)
        pixels = np.empty(w*h*4,np.float32)
        photo.pixels.foreach_get(pixels)
        bpy.data.images.remove(photo)
        return pixels.reshape(h,w,4)

    east = name=='east'
    main_view = ((139,-190,7),(23,55,41),54) if east else ((-495,301,-3),(38,62,50),64)
    detail = ((144.3,320.9,10),(11,-21,7),10) if east else ((-140.8,-333.2,12.6),(8,19,8),10)
    canvas = view(1440,900,*main_view)
    sun.data.energy = 1.7
    sky.inputs[0].default_value = (.24,.36,.56,1)
    for mat in bpy.data.materials:
        if mat.name.startswith('ContextWindowGlow'):
            mat.node_tree.nodes.get('Principled BSDF').inputs['Emission Strength'].default_value = 1.42
    inset = view(548,372,*detail)
    canvas[24:404,860:1416] = (.94,.91,.83,1)
    canvas[28:400,864:1412] = inset
    image = bpy.data.images.new('Proof',width=1440,height=900,alpha=False)
    image.pixels.foreach_set(canvas.ravel())
    image.filepath_raw = str(path)
    image.file_format = 'PNG'
    image.save()


if __name__ == '__main__':
    try:
        main()
    except Exception:
        traceback.print_exc()
        sys.exit(1)
