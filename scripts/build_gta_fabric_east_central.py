"""Blender 5.2, background mode. Build, round-trip and photograph zones 1–7.

Coordinates stay in the input grid (5 m/unit). Only the material batches and
aggregate counts leave Blender. No addresses, source ids or building names.
"""
from array import array
from collections import defaultdict
from hashlib import blake2s
import gzip
import json
import os
import subprocess
from tempfile import TemporaryDirectory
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
GLTFPACK = os.environ.get('GLTFPACK',
    '/Users/atina/.t3/userdata/providers/antigravity/ac0a3dfd6dddb20962cecff6ee5fe65e19d3923be20e52c5ab52ff877f7e4c32/antigravity-acp/brain/105b27d1-2b43-4c6e-9c93-99509145a201/scratch/bin/gltfpack')
SHARDS = {
    'east': ('fabric_east_z1_z2_z3', 6190, 3_000_000),
    'central': ('fabric_central_z4_z5_z6_z7', 9407, 4_200_000),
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
    matte = (255, 219, 0)
    orm[:] = matte
    height = np.zeros_like(u)  # metres
    rng = np.random.default_rng(729)
    grain = rng.integers(-3, 4, (128, 128)).repeat(4, 0).repeat(4, 1)
    grain = grain + rng.integers(-2, 3, (32, 32)).repeat(16, 0).repeat(16, 1)

    def block(x, y, w, h, color, level=.032):
        mask = (u >= x) & (u < x+w) & (v >= y) & (v < y+h)
        rgb[mask] = color
        height[mask] = level
        orm[mask] = matte
        light[mask] = 0
        return mask

    def glass(x, y, w, h, bays, tones):
        block(x-.012, y-.024, w+.024, h+.054, (168, 153, 134), .018)
        frame = block(x-.006, y-.01, w+.012, h+.026, (56, 47, 39), -.024)
        orm[frame] = (255, 105, 145)
        for i in range(bays):
            a, b = x + i*w/bays, w/bays
            mask = block(a+.005, y+.012, b-.01, h-.024, (55, 65, 67), -.18)
            t = (v[mask]-y-.012)/(h-.024)
            s = (u[mask]-a-.005)/(b-.01)
            tone = tones[i % len(tones)]
            # Perspective jambs, ceiling and a receding floor around the back wall.
            side = np.minimum(s, 1-s)
            ceiling = t > 1-np.minimum(.21, side*1.28)
            floor = t < np.minimum(.14, side*.84)
            back = (side > .164) & ~ceiling & ~floor
            depth = .66 + .34*back - .33*ceiling - .22*floor
            depth *= .7+.3*np.minimum(1, side*15)
            depth *= .87+.13*np.cos(3*(s-.28))
            # Partially drawn sheers and warm pools of lamplight vary by bay.
            left = (i+round(x*20)) % 2
            curtain = (s if left else 1-s) < .05 + .32*((tone*7)%1)
            folds = curtain*(.74+.18*np.sin(s*67)+.08*np.cos(s*113))
            dx = np.abs(s-(.68 if left else .32))
            lamp = np.exp(-(dx/.21)**2-((t-.39)/.24)**2)
            shade = (dx < .103-.38*(t-.36)) & (t > .36) & (t < .47)
            lamp = (lamp*.72 + .85*shade)*(tone > .48)
            # A few lowered shades cast horizontal bands across the rear wall.
            blind = (t > .62) & (tone < .24) & (i%2 == 0)
            depth += blind*(.18+.12*np.cos(t*165))
            cool = np.array((38, 68, 86) if kind=='tower' else (49, 69, 81))
            room = cool + tone*np.array((81, 39, 6))
            rgb[mask] = (depth[:,None]*room + folds[:,None]*(46, 44, 39)
                         + lamp[:,None]*(57, 34, 12) + t[:,None]*(6, 11, 16))
            intensity = tone*(depth*(.44+.22*back)+.18*folds+.77*lamp)
            light[mask] = intensity[:, None]*(255, 206, 144)
            orm[mask] = (255, 15, 56)
            bar = block(a+.001, y+.008, .004, h-.016, (161, 137, 103), .047)
            orm[bar] = (255, 94, 154)
        block(x-.013, y-.023, w+.026, .012, (216, 201, 180), .079)

    rgb[:] = (234, 226, 213)
    if kind in ('roof','slate'):
        rgb[:] = (194, 187, 172) if kind == 'roof' else (135, 139, 136)
        rgb += ((u*8 % 1 < .026)*-14 + (v*4 % 1 < .017)*-11 +
                (u*4 % 1 < .49)*3)[..., None]
        height[(u*8 % 1 < .026) | (v*4 % 1 < .017)] = .026
        # Flashing, small louvered condenser and a glazed light well.
        equipment = [(.15, .29, .16, .23)]
        if kind == 'roof':
            equipment.append((.68, .69, .19, .16))
        else:
            equipment.append((.37, .29, .16, .23))
        for x, y, w, h in equipment:
            block(x-.023, y-.034, w+.033, h+.05, (122, 117, 107), .008)
            block(x, y, w, h, (222, 217, 205), .28)
            grille = block(x+.012, y+.018, w-.024, h-.036, (66, 76, 78), .212)
            orm[grille] = (255, 101, 118)
            if x < .5:
                radial = np.hypot((u-x-w/2)*1.75, v-y-h/2)
                blades = grille & (radial < .083) & (radial % .017 < .007)
                rgb[blades] = (170, 170, 162)
                height[blades] = .264
            else:
                block(x+w/2, y, .009, h, (206, 197, 183), .295)
        rgb += rng.integers(-5, 6, (256,256)).repeat(2,0).repeat(2,1)[..., None]
    elif kind == 'stone':
        rgb[:] = (199, 191, 178)
        joints = (u*4 % 1 < .015) | (v*3 % 1 < .018)
        rgb[joints] = (144, 135, 121)
        height[joints] = -.016
        rgb[((u*8 % 1-.5)**2 + (v*6 % 1-.5)**2) < .001] = (131, 123, 110)
    elif kind == 'tower':
        rgb[:] = (141, 146, 140)
        block(0, .01, 1, .16, (66, 76, 79))
        block(0, .155, 1, .032, (219, 201, 174), .081)
        for i in range(2):
            glass(.029+i*.5, .215, .442, .704, 2, ((.03,.21), (.82,.43))[i])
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
            joints = ((u*5+np.floor(v*8)*.5) % 1 < .016) | (v*8 % 1 < .024)
            rgb[joints] -= 18
            height[joints] = -.009
            block(.684, .06, .225, .845, (118, 91, 68))
            for x in np.arange(.69, .901, .024):
                block(x, .06, .009, .845, (74, 57, 44), .068)
            glass(.064, .187, .559, .64, 3, (.09,.57,.65))
        else:
            block(.026, .083, .19, .822, (199, 191, 178))
            glass(.073, .268, .092, .474, 1, (.11,))
            glass(.266, .298, .668, .433, 4, (.66,.45,.04,.05))
            block(.242, .228, .71, .031, (147, 132, 111))
        block(0, .896, 1, .05, (175, 162, 145))
        block(0, .942, 1, .013, (101, 88, 73))
        block(0, .955, 1, .045, (237, 230, 217), .092)
    rgb += grain[..., None]
    # Periodic bevel filter. Blender pixels run bottom-up, so +V is +Y.
    for axis in (0, 1):
        height = (np.roll(height, 1, axis)+2*height+np.roll(height, -1, axis))*.25
    metres = (19,19) if kind in ('roof','slate') else (6,3.4)
    slopes = [(np.roll(height, 1, axis)-np.roll(height, -1, axis))*size/(2*length)
              for axis,length in zip((1,0),metres)]
    normal = np.stack((*slopes, np.ones_like(height)), axis=-1)
    normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
    return rgb, light, orm, 127.5*(normal+1)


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

    rgb, light, orm, normal = atlas(kind)
    bump = tree.nodes.new('ShaderNodeNormalMap')
    bump.space = 'TANGENT'
    tree.links.new(texture('normal', normal, True), bump.inputs['Color'])
    tree.links.new(bump.outputs['Normal'], shader.inputs['Normal'])
    tree.links.new(texture('albedo', rgb), shader.inputs['Base Color'])
    split = tree.nodes.new('ShaderNodeSeparateColor')
    tree.links.new(texture('orm', orm, True), split.inputs[0])
    tree.links.new(split.outputs[1], shader.inputs['Roughness'])
    tree.links.new(split.outputs[2], shader.inputs['Metallic'])
    if light.any():
        tree.links.new(texture('windows', light), shader.inputs['Emission Color'])
        shader.inputs['Emission Strength'].default_value = .22
    return mat


def edges(poly):
    return zip(poly, poly[1:]+poly[:1])


def area(poly):
    return .5*sum(a*d-b*c for (a,b),(c,d) in edges(poly))


def load_boxes():
    grid = defaultdict(list)
    boxes = json.loads((DATA/'existing_footprints.json').read_text())['boxes']
    assert len(boxes) == 498
    # Allow for up to half a 14-bit quantization cell per axis.
    for b in boxes:
        x0, x1, z0, z1 = b['x0']-.068, b['x1']+.068, b['z0']-.068, b['z1']+.068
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
    def __init__(self, kind):
        self.kind = kind
        self.points = []
        self.faces = []
        self.uv = array('f')
        self.ao = array('f')

    def face(self, points, coords, shading=None):
        start = len(self.points)
        self.points.extend(points)
        self.faces.append(tuple(range(start, len(self.points))))
        self.uv.extend(coords)
        self.ao.extend(shading if shading is not None else [1]*len(points))

    def walls(self, poly, lo, hi, phase=0, *, grade=None, cornice=None):
        # Split the wall only at AO stops. UVs stay continuous across each cut.
        levels = {lo, hi}
        if grade is not None:
            levels.update(z for z in (grade+.35, grade+1.4) if lo < z < hi)
        if cornice is not None and lo < cornice-.11 < hi:
            levels.add(cornice-.11)

        def shade(z):
            t = 1 if grade is None else min(1, max(0, (z-grade-.35)/1.05))
            shadow = 0 if cornice is None else max(0, 1-(cornice-z)/.11)
            return (.58+.42*t*t*(3-2*t))*(1-.12*shadow)

        # Fit complete floors and bays so openings end at a jamb or sill.
        floors = (hi-lo)*5/3.4
        if self.kind != 'stone':
            floors = max(1, round(floors))
        rows = [(z, (z-lo)*floors/(hi-lo), shade(z)) for z in sorted(levels)]
        bays = {'tower': 2, 'office': 3}.get(self.kind, 1)
        for a,b in edges(poly):
            u = dist(a,b)*5/6
            if self.kind != 'stone':
                u = max(1, round(u*bays))/bays
            for (bottom,v,f),(top,w,g) in zip(rows,rows[1:]):
                self.face([(*a,bottom), (*b,bottom), (*b,top), (*a,top)],
                          (phase,v, phase+u,v, phase+u,w, phase,w), (f,f,g,g))

    def cap(self, poly, height, scale=1):
        x,y = poly[0]
        self.face([(*q,height) for q in poly],
                  [k for a,b in poly for k in ((a-x)/scale,(b-y)/scale)])

    def create(self):
        kind = self.kind
        mesh = bpy.data.meshes.new(kind)
        mesh.from_pydata(self.points, [], self.faces)
        mesh.uv_layers.new().data.foreach_set('uv', self.uv)
        if kind not in ('roof', 'slate'):
            color = mesh.color_attributes.new(name='AO', type='FLOAT_COLOR', domain='POINT')
            ao = np.asarray(self.ao)
            rgba = np.ones((len(ao),4), np.float32)
            rgba[:, :3] -= (1-ao[:,None])*(.94,1,1.07)
            color.data.foreach_set('color',rgba.ravel())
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
    batches = {k: Batch(k) for k in NAMES}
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
        stone.walls(poly,low,grade,grade=grade)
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
            batches['shop'].walls(poly,grade,start,grade=grade,cornice=deck)
        if deck-start>.01:
            # Keep slab bands aligned to the cornice, varying the bay phase.
            if tower:
                stories = max(1, round((deck-start)/.68))
                levels = np.linspace(start,deck,stories+1)
                for story,(sill,level) in enumerate(zip(levels,levels[1:])):
                    phase = ((seed[story%8] >> (story//8)) & 1)*.5
                    batches[style].walls(poly,sill,level,phase,grade=grade,cornice=deck)
            else:
                phase = (seed[4]%3)/3 if style=='office' else 0
                batches[style].walls(poly,start,deck,phase,grade=grade,cornice=deck)
        elif start < deck:
            stone.walls(poly,start,deck,grade=grade,cornice=deck)
        roof = batches['roof' if seed[6]<168 else 'slate']
        roof.cap(poly,deck,3.2+seed[7]/180)
        parapet(stone,poly,deck)
        if setback:
            room, plant = terrace(poly,seed)
            crown = grade+height
            cladding = style
            if style in ('bone','lime') and seed[2]<145:
                cladding = 'lime' if style=='bone' else 'bone'
            batches[cladding].walls(room,deck,crown,grade=grade,cornice=crown)
            roof.cap(room[1:]+room[:1],crown,3.8+seed[1]/160)
            parapet(stone,room,crown)
            if r['a']>350 or tower:
                peak = crown+.28+.14*seed[5]/255
                stone.walls(plant,crown,peak,grade=grade,cornice=peak)
                roof.cap(plant,peak,1.55)
    print('Exclusion cuts:',cut,flush=True)
    triangles = {k:batches.pop(k).create() for k in list(batches)}
    return triangles, np.asarray(anchors)


def export(path):
    with TemporaryDirectory() as tmp:
        raw = Path(tmp)/'raw.glb'
        result = bpy.ops.export_scene.gltf(
            filepath=str(raw),export_format='GLB',export_yup=True,
            export_draco_mesh_compression_enable=False,export_meshopt_compression_enable=False,
            export_animations=False,export_vertex_color='ACTIVE',
            export_image_format='WEBP',export_image_quality=80,
            export_cameras=False,export_lights=False)
        assert result == {'FINISHED'}
        subprocess.run([GLTFPACK,'-i',str(raw),'-o',str(path),'-cc','-kn','-km','-ke',
                        '-vp','14','-vt','12','-vn','8'],check=True)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def check_exclusions(mesh, coords):
    """Separating axes in plan, including projected vertical faces and coping."""
    indices = np.empty(len(mesh.loops), np.int32)
    mesh.loops.foreach_get('vertex_index', indices)
    triangles = coords[indices,:2].reshape(-1,3,2)
    lo, hi = triangles.min(axis=1), triangles.max(axis=1)
    order = lo[:,0].argsort()
    x = lo[order,0]
    span = (hi[:,0]-lo[:,0]).max()
    hits = 0
    for box in json.loads((DATA/'existing_footprints.json').read_text())['boxes']:
        lower = np.array([box['x0'], -box['z1']])
        upper = np.array([box['x1'], -box['z0']])
        candidates = order[x.searchsorted(lower[0]-span):x.searchsorted(upper[0])]
        overlap = ((hi[candidates] > lower) & (lo[candidates] < upper)).all(axis=1)
        if not overlap.any():
            continue
        tri = triangles[candidates[overlap]] - (upper+lower)/2
        axes = (tri-np.roll(tri,1,axis=1))[:,:,::-1]*[1,-1]
        extent = np.abs(axes) @ ((upper-lower)/2)
        projection = axes @ tri.transpose(0,2,1)
        separate = ((projection.min(axis=2)>extent) | (projection.max(axis=2)<-extent))
        hits += int((~separate.any(axis=1)).sum())
    assert hits==0, (mesh.name, hits)


def verify(path, triangles, anchors):
    raw = path.read_bytes()
    doc = json.loads(raw[20:20+struct.unpack_from('<I',raw,12)[0]])
    primitives = [p for m in doc['meshes'] for p in m['primitives']]
    assert len(primitives)==len(doc['materials'])==len(NAMES)<=8
    size = len(gzip.compress(raw,compresslevel=6))
    print('gzip',size,doc['extensionsRequired'],flush=True)
    assert 'EXT_texture_webp' in doc['extensionsRequired']
    assert {m['name'] for m in doc['materials']} == set(NAMES.values())
    assert 'EXT_meshopt_compression' in doc['extensionsRequired']
    assert all(i['mimeType']=='image/webp' for i in doc['images'])
    for image in doc['images']:
        view = doc['bufferViews'][image['bufferView']]
        start = 28 + struct.unpack_from('<I',raw,12)[0] + view.get('byteOffset',0)
        assert raw[start:start+4]==b'RIFF' and raw[start+8:start+12]==b'WEBP'
    for prim in primitives:
        if not doc['materials'][prim['material']]['name'].startswith('Roof'):
            assert 'COLOR_0' in prim['attributes'], prim
    for mat in doc['materials']:
        assert not mat.get('doubleSided',False)
        assert 'normalTexture' in mat
        assert 'metallicRoughnessTexture' in mat['pbrMetallicRoughness']
        assert 'baseColorTexture' in mat['pbrMetallicRoughness']
        if 'ContextWindowGlow' in mat['name']:
            assert 'emissiveTexture' in mat
    print('bytes',len(raw),'WebP images',len(doc['images']),flush=True)
    reset()
    assert bpy.ops.import_scene.gltf(filepath=str(path)) == {'FINISHED'}
    assert all(tuple(img.size)==(512,512) for img in bpy.data.images if img.type=='IMAGE')
    totals = {}
    lo,hi = np.full(3,np.inf),np.full(3,-np.inf)
    for obj in bpy.context.scene.objects:
        if obj.type != "MESH":
            continue
        mesh = obj.data
        kind = next(k for k,n in NAMES.items() if n==mesh.materials[0].name)
        totals[kind] = len(mesh.polygons)
        xyz = np.empty(len(mesh.vertices)*3,np.float32)
        mesh.vertices.foreach_get('co',xyz)
        xyz = xyz.reshape(-1,3)
        assert np.isfinite(xyz).all() and mesh.uv_layers
        world = np.asarray(obj.matrix_world)
        coords = xyz @ world[:3,:3].T + world[:3,3]
        check_exclusions(mesh, coords)
        if kind not in ('roof', 'slate'):
            attr = mesh.color_attributes.active_color
            rgba = np.empty(len(attr.data)*4,np.float32)
            attr.data.foreach_get('color',rgba)
            green = rgba[1::4]
            print('AO',kind,green.min(),green.max(),flush=True)
            assert green.min() < .9 and green.max() > green.min()
        if kind=='stone':
            # Match one independently predicted below-grade vertex per record
            # against the decoded mesh, allowing for Meshopt quantization.
            from mathutils.kdtree import KDTree
            tree = KDTree(len(xyz))
            for i,pt in enumerate(coords):
                tree.insert(pt,i)
            tree.balance()
            errors = [tree.find(p)[2] for p in anchors]
            assert max(errors)<.061, max(errors)
        gltf = coords[:,[0,2,1]]*[1,1,-1]
        lo,hi = np.minimum(lo,gltf.min(0)),np.maximum(hi,gltf.max(0))
    print(path.name,len(anchors),'buildings',len(primitives),'draws',sum(totals.values()),
          'triangles',totals,'XYZ',lo.round(4),hi.round(4),flush=True)
    assert totals==triangles,triangles
    print('0 collisions across all 498 exclusions',flush=True)
    return size


def main(tmp):
    grid = load_boxes()
    for name,(source,count,limit) in SHARDS.items():
        records = [
            r for r in json.loads((DATA/(source+'.json')).read_text())
            if r['id'] not in WAVE2_EXCLUDED_IDS
        ]
        assert len(records)==len({r['id'] for r in records})==count
        path = Path(tmp)/f'gta-fabric-{name}-2026.glb'
        reset()
        triangles, anchors = geometry(records,grid)
        export(path)
        size = verify(path,triangles,anchors)
        assert size<=limit,(size,limit)
        photograph(name)
        (MODELS/path.name).write_bytes(path.read_bytes())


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
    scene.cycles.samples = 8
    scene.cycles.max_bounces = 2
    scene.cycles.use_denoising = True
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.filepath = str(path)
    scene.world = bpy.data.worlds.new('Daylight')
    scene.world.use_nodes = True
    sky = scene.world.node_tree.nodes.get('Background')
    atmosphere = scene.world.node_tree.nodes.new('ShaderNodeTexSky')
    atmosphere.sun_disc = False
    atmosphere.sun_elevation = .45
    scene.world.node_tree.links.new(atmosphere.outputs[0], sky.inputs[0])
    sky.inputs[1].default_value = .23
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
    detail = ((146.65,320.3,9),(3,-4,-1.2),4.5) if east else ((-140.78,-328.78,12.26),(.035,.44,.08),2.08)
    canvas = view(1440,900,*main_view)
    scene.cycles.samples = 16
    sun.data.energy = 1.7
    atmosphere.sun_elevation = .24
    sky.inputs[1].default_value = .26
    for mat in bpy.data.materials:
        if mat.name.startswith('ContextWindowGlow'):
            mat.node_tree.nodes.get('Principled BSDF').inputs['Emission Strength'].default_value = 1.42
    inset = view(660,460,*detail)
    canvas[24:492,748:1416] = (.94,.91,.83,1)
    canvas[28:488,752:1412] = inset
    image = bpy.data.images.new('Proof',width=1440,height=900,alpha=False)
    image.pixels.foreach_set(canvas.ravel())
    image.filepath_raw = str(path)
    image.file_format = 'PNG'
    image.save()


if __name__ == '__main__':
    try:
        with TemporaryDirectory() as tmp:
            main(tmp)
    except Exception:
        traceback.print_exc()
        sys.exit(1)
