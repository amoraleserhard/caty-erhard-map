"""Blender 5.2, background mode. Build, round-trip and photograph zones 1–7. Shared geometry and audits for zones 1–15.

Coordinates stay in the input grid (5 m/unit). Only the material batches and
aggregate counts leave Blender. No addresses, source ids or building names.

Requires gltf-transform (tested with @gltf-transform/cli 4.5.1) on PATH, or
set GLTF_TRANSFORM to its executable. Build the road and terrain models first.
Run with blender --background --python scripts/build_gta_fabric_east_central.py
"""
from array import array
from collections import Counter, defaultdict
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
GLTF_TRANSFORM = os.environ.get('GLTF_TRANSFORM', 'gltf-transform')
SHARDS = {
    'midwest': ('fabric_west_mid_z8_z9_z10_z11', 7239, 3_400_000),
    'farwest': ('fabric_far_west_z12_z13_z14_z15', 8695, 3_750_000),
    'east': ('fabric_east_z1_z2_z3', 6190, 3_050_000),
    'central': ('fabric_central_z4_z5_z6_z7', 9407, 4_300_000),
}
WAVE2_EXCLUDED_IDS = {
    'c5ec2f99-6d5',
    '1bea0d13-6bd',
    '816b0263-fc6',
    '65d08079-c7b',
    'b3ce53a1-5b2',
    'ba56b53f-a0c',
    'a844c0da-976',
    'effb62e4-ad6',
}
# Hyphen avoids the viewer's WindowGlow_ roughness override on masonry.
NAMES = {
    'tower': 'ContextWindowGlow-CurtainWall',
    'casco': 'ContextWindowGlow-Sillar',
    'bone': 'ContextWindowGlow-Villa',
    'lime': 'ContextWindowGlow-Travertine',
    'charcoal': 'ContextWindowGlow-Concrete',
    'stone': 'Facade_Cantera',
    'roof': 'Roof_AzoteaAndTiles',
    'water': 'Pool_Water',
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

    panes = 0

    def glass(x, y, w, h, bays, tones):
        nonlocal panes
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
            depth = .54 + .46*back - .36*ceiling - .25*floor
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
            office = kind == 'tower'
            cool = (32, 83, 90) if office else (35, 56, 69)
            room = cool + tone*np.array((65, 25, -7))
            rgb[mask] = (depth[:,None]*room + folds[:,None]*(56, 48, 39)
                         + lamp[:,None]*(57, 34, 12) + t[:,None]*(6, 11, 16))
            # Two of four or five rooms per residential repeat. The ceiling
            # strip reflects office luminaires, but the spandrel stays dark.
            if tone >= .48:
                tint = (238, 243, 255) if office else ((255,206,133) if panes%2 else (255,185,99))
                intensity = (.17+.72*depth+.15*folds+.58*lamp)*(.7+.4*tone)
                if office:
                    intensity += .35*((t>.78) & (t<.85))
                light[mask] = np.minimum(intensity,1)[:,None]*tint
            panes += 1
            orm[mask] = (255, 29 if office else 36, 94 if office else 57)
            bar = block(a+.001, y+.008, .004, h-.016, (161, 137, 103), .047)
            orm[bar] = (255, 94, 154)
        block(x-.013, y-.023, w+.026, .012, (216, 201, 180), .079)

    rgb[:] = (249, 246, 238)
    if kind == 'water':
        # Sunlit ripple interference on the shallow steps beside the coping.
        ripple = np.sin(44*u+3*np.sin(v*17)) + np.sin(63*v+2*np.cos(u*25))
        rgb[:] = (13, 186, 195)
        rgb += ripple[...,None]*9
        rgb[(u<.16) | (v<.065) | (v>.935) | (u>.935)] += (34,27,14)
        height[:] = ripple*.013
        orm[:] = (255, 24, 55)
    elif kind == 'roof':
        # Lower half is one flat terrace. Upper half contains barrel tiles,
        # tinted by vertex colour for terracotta or slate.
        rgb[:] = (219, 215, 205)
        joints = (u*12%1<.034) | (v*12%1<.034)
        height[joints] = -.036
        rgb[joints] -= 26
        tile = v > .5
        rib = .5+.5*np.cos(2*np.pi*u*36)
        course = v*32%1
        height[tile] = (.064*rib+.045*(1-course))[tile]
        rgb[tile] = (185+52*rib+16*course-57*(course<.12))[tile,None]
        # Inset skylight with a bronze frame and paired louvered condensers.
        block(.66,.24,.22,.14,(96,82,67))
        pane = block(.67,.25,.2,.12,(63,91,101),-.18)
        orm[pane] = (255,39,96)
        for x in (.714,.766,.818):
            block(x,.24,.008,.14,(213,207,190),.095)
        for x in (.105,.202):
            block(x,.105,.092,.102,(141,132,116),.028)
            block(x,.116,.086,.091,(238,234,218),.24)
            radial = np.hypot(u-x-.043,v-.161)
            grille = radial<.036
            rgb[grille] = (48,52,53)
            rgb[grille & (radial%.009<.004)] = 143
            height[grille] = .156
    elif kind == 'stone':
        rgb[:] = (199, 191, 178)
        joints = (u*4 % 1 < .015) | (v*3 % 1 < .018)
        rgb[joints] = (144, 135, 121)
        height[joints] = -.016
        rgb[((u*8 % 1-.5)**2 + (v*6 % 1-.5)**2) < .001] = (131, 123, 110)
    elif kind == 'tower':
        rgb[:] = (49,61,64)
        block(0,.034,1,.032,(200,190,172),.1)
        block(0,.138,1,.024,(129,106,75),.08)
        for i in range(2):
            glass(.022+i*.5,.187,.456,.758,3,((.09,.8,.71),(.16,.23,.67))[i])
            block(i*.5,0,.012,1,(173,149,112),.12)
    elif kind == 'charcoal':
        rgb[:] = (112,119,124)
        seams = v*14%1<.06
        rgb[seams] -= 18
        height[seams] = -.012
        block(.102,.037,.88,.887,(43,45,48))
        glass(.129,.066,.817,.801,5,(.76,.4,.09,.23,.84))
        block(0,.941,1,.059,(61,64,66),.11)
    elif kind == 'casco':
        rgb[:] = (239,202,163)
        joints = ((u*6+np.floor(v*10)*.5)%1<.02) | (v*10%1<.038)
        rgb[joints] -= 26
        height[joints] = -.014
        for i in range(2):
            x = .09+.5*i
            block(x-.034,.148,.388,.671,(201,157,114),.094)
            glass(x,.183,.32,.594,2,((.03,.67),(.84,.26))[i])
            block(x-.05,.806,.42,.048,(252,230,196),.146)
        block(0,.92,1,.08,(152,86,54),.11)
    else:
        if kind == 'lime':
            rgb[:] = (232, 205, 164)
            joints = ((u*5+np.floor(v*8)*.5) % 1 < .016) | (v*8 % 1 < .024)
            rgb[joints] -= 18
            height[joints] = -.009
            block(.684, .06, .225, .845, (118, 91, 68))
            for x in np.arange(.69, .901, .024):
                block(x, .06, .009, .845, (74, 57, 44), .068)
            glass(.064, .187, .559, .64, 4, (.09,.77,.36,.65))
        else:
            block(.026, .083, .19, .822, (199, 191, 178))
            glass(.073, .268, .092, .474, 1, (.11,))
            glass(.266, .148, .668, .616, 4, (.76,.64,.04,.05))
            block(.242, .108, .71, .031, (147, 132, 111))
        block(0, .896, 1, .05, (175, 162, 145))
        block(0, .942, 1, .013, (101, 88, 73))
        block(0, .955, 1, .045, (237, 230, 217), .092)
    if kind in ('bone','lime','charcoal'):
        strip = block(.13,.881,.49,.012,(173,124,75),.06)
        light[strip] = (207,132,65)
    rgb += grain[..., None]
    height += grain*.00042*(orm[:,:,1]>200)
    # Periodic bevel filter. Blender pixels run bottom-up, so +V is +Y.
    for axis in (0, 1):
        height = (np.roll(height, 1, axis)+2*height+np.roll(height, -1, axis))*.25
    metres = (19,19) if kind == 'roof' else (6,3.4)
    slopes = [(np.roll(height, 1, axis)-np.roll(height, -1, axis))*size/(2*length)
              for axis,length in zip((1,0),metres)]
    normal = np.stack((*slopes, np.ones_like(height)), axis=-1)
    normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
    return rgb, light, orm, 127.5*(normal+1)


def material(kind):
    mat = bpy.data.materials.new(NAMES[kind])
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
        shader.inputs['Emission Strength'].default_value = .95
    return mat


def edges(poly):
    return zip(poly, poly[1:]+poly[:1])


def area(poly):
    return .5*sum(a*d-b*c for (a,b),(c,d) in edges(poly))


def load_boxes():
    grid = defaultdict(list)
    boxes = json.loads((DATA/'existing_footprints.json').read_text())['boxes']
    assert len(boxes) >= 498
    # Allow for up to half a 15-bit quantization cell per axis.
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
        self.tint = (1,1,1)

    def face(self, points, coords, shading=None):
        start = len(self.points)
        self.points.extend(points)
        self.faces.append(tuple(range(start, len(self.points))))
        self.uv.extend(coords)
        for f in shading if shading is not None else [1]*len(points):
            self.ao.extend(component*f for component in self.tint)

    def walls(self, poly, lo, hi, phase=0, *, grade=None):
        # Split the wall only at AO stops. UVs stay continuous across each cut.
        levels = {lo, hi}
        if grade is not None and lo < grade+.6 < hi-.045:
            levels.add(grade+.6)

        def shade(z):
            t = 1 if grade is None else min(1,max(0,(z-grade)/.6))
            return .55+.45*t

        # Fit complete floors and bays so openings end at a jamb or sill.
        floors = (hi-lo)*5/3.4
        if self.kind != 'stone':
            floors = max(1, round(floors))
        rows = [(z, (z-lo)*floors/(hi-lo), shade(z)) for z in sorted(levels)]
        bays = 2 if self.kind in ('tower','casco') else 1
        for a,b in edges(poly):
            u = dist(a,b)*5/6
            if self.kind != 'stone':
                u = max(1, round(u*bays))/bays
            for (bottom,v,f),(top,w,g) in zip(rows,rows[1:]):
                self.face([(*a,bottom), (*b,bottom), (*b,top), (*a,top)],
                          (phase,v, phase+u,v, phase+u,w, phase,w), (f,f,g,g))

    def cap(self, poly, height, uv=(.01,.014,.99,.486)):
        # Align roof details to the long edge and leave an atlas gutter.
        basis = max(edges(poly),key=lambda edge: dist(*edge))
        (a,b),(c,d) = basis
        xy = [(x*(c-a)+y*(d-b),y*(c-a)-x*(d-b)) for x,y in poly]
        xs,ys = zip(*xy)
        x0,x1,y0,y1 = min(xs),max(xs),min(ys),max(ys)
        u,v,r,s = uv
        self.face([(*q,height) for q in poly],
                  [k for x,y in xy for k in (u+(r-u)*(x-x0)/(x1-x0),v+(s-v)*(y-y0)/(y1-y0))])

    def create(self):
        kind = self.kind
        mesh = bpy.data.meshes.new(kind)
        mesh.from_pydata(self.points, [], self.faces)
        # Repeating UVs exceed [0,1] and are left as floats by glTF Transform.
        # Snap masonry joints to 1/32 tile and glazing to a texel before packing.
        scale = 32 if kind=='stone' else 512
        uv = np.rint(np.asarray(self.uv)*scale)/scale
        mesh.uv_layers.new().data.foreach_set('uv', uv)
        if kind != 'water':
            color = mesh.color_attributes.new(name='Finish', type='FLOAT_COLOR', domain='POINT')
            rgba = np.ones((len(self.points),4), np.float32)
            rgba[:,:3] = np.asarray(self.ao).reshape(-1,3)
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
                 min(.58,wide*.31),min(.31,deep*.28))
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
    top = height+.106
    batch.walls(poly,height,top)
    # Sloped coping drains inward. The inner arris meets the membrane.
    for (a,b),(d,c) in zip(edges(poly),edges(inner)):
        u = dist(a,b)*5/6
        batch.face([(*a,top),(*b,top),(*c,height),(*d,height)], (0,0,u,0,u,.06,0,.06))



def grade_sampler():
    """Sample the same decoded, quantized terrain triangles seen by the viewer."""
    from mathutils.bvhtree import BVHTree
    reset()
    path = MODELS/'gta-terrain-sierra-2026.glb'
    assert bpy.ops.import_scene.gltf(filepath=str(path)) == {'FINISHED'}
    bpy.context.view_layer.update()
    terrain = next(o for o in bpy.context.scene.objects if o.type=='MESH'
                   and o.data.materials[0].name=='Sierra_Limestone_Pine')
    terrain.data.transform(terrain.matrix_world)
    tree = BVHTree.FromPolygons([v.co[:] for v in terrain.data.vertices],
                               [f.vertices[:] for f in terrain.data.polygons],all_triangles=True)
    reset()

    def grade(x,y):
        point,_,_,_ = tree.ray_cast((x,y,1000),(0,0,-1))
        assert point is not None, (x,y)
        return point.z
    return grade


def surface_range(poly, grade):
    # Include the long edges of campuses and hillside retaining walls.
    samples = [grade(x+(u-x)*i/n,y+(v-y)*i/n)
               for (x,y),(u,v) in edges(poly)
               for n in (1+int(hypot(u-x,v-y)/.5),) for i in range(n)]
    return min(samples),max(samples)


def residential(r):
    if r['c'] not in ('','house','residential') or r['h']>=11:
        return False
    return bool(r['c']) or r['z'] not in (1,3,6,7,13,14,15) or r['a']<550


def bounds(poly):
    xs,ys = zip(*poly)
    return min(xs),max(xs),min(ys),max(ys)


def cells(box):
    x,X,y,Y = box
    return ((i,j) for i in range(floor(x/8),floor(X/8)+1)
                  for j in range(floor(y/8),floor(Y/8)+1))


class YardIndex:
    """Reserve whole patios, including the coping and a quantization buffer.

    Conservative AABBs enclose every source footprint, landmark, and decoded
    street triangle. Check oriented patios against those boxes on both patio
    axes as well. Any ambiguous contact rejects the location.
    """
    def __init__(self, records):
        self.grid = defaultdict(set)
        for r in records:
            poly = tuple((x,-z) for x,z in r['p'])
            self.add(bounds(poly),poly)
        for b in json.loads((DATA/'existing_footprints.json').read_text())['boxes']:
            self.add((b['x0'],b['x1'],-b['z1'],-b['z0']))
        reset()
        path = MODELS/'gta-roads-parks-2026.glb'
        assert bpy.ops.import_scene.gltf(filepath=str(path)) == {'FINISHED'}
        bpy.context.view_layer.update()
        streets = {'Avenue','Curb','Residential','Street','Walk','Water_Pool'}
        seen = set()
        for obj in bpy.context.scene.objects:
            if obj.type!='MESH' or obj.data.materials[0].name not in streets:
                continue
            mesh = obj.data
            seen.add(mesh.materials[0].name)
            xyz = np.empty((len(mesh.vertices),3), np.float32)
            mesh.vertices.foreach_get('co',xyz.ravel())
            m = np.asarray(obj.matrix_world)
            xy = xyz @ m[:2,:3].T + m[:2,3]
            indices = np.empty(len(mesh.loops),np.int32)
            mesh.loops.foreach_get('vertex_index',indices)
            tri = xy[indices].reshape(-1,3,2)
            for (x,y),(X,Y) in zip(tri.min(1).tolist(),tri.max(1).tolist()):
                self.add((x,X,y,Y))
        assert streets<=seen, seen
        reset()

    def add(self,box,poly=()):
        for key in cells(box):
            self.grid[key].add((*box,poly))

    def clear(self,poly):
        # 0.2 grid units (1 m) covers the maximal combined rounding error
        # of two adjacent 15-bit shards, plus a pedestrian clearance.
        pad = .2
        x,X,y,Y = bounds(poly)
        cx,cy = (x+X)/2,(y+Y)/2
        search = (x-pad,X+pad,y-pad,Y+pad)
        axes = [((a-c)/l,(b-d)/l,l/2+pad) for (a,b),(c,d) in list(edges(poly))[:2]
                for l in (hypot(a-c,b-d),)]
        for key in cells(search):
            for a,b,c,d,ring in self.grid.get(key,()):
                if a>X+pad or b<x-pad or c>Y+pad or d<y-pad:
                    continue
                if all(abs((a+b-2*cx)*u+(c+d-2*cy)*v) <=
                       2*w+(b-a)*abs(u)+(d-c)*abs(v) for u,v,w in axes):
                    if ring:
                        for u,v,w in axes:
                            q = [(i-cx)*u+(j-cy)*v for i,j in ring]
                            if min(q)>w or max(q)<-w:
                                break
                        else:
                            return False
                    else:
                        return False
        return True


def yard_candidates(poly):
    for (x,y),(a,b) in sorted(edges(poly),key=lambda e:-dist(*e)):
        length = hypot(a-x,b-y)
        if length < 1.5:
            continue
        c,s = (a-x)/length,(b-y)/length
        w,h = min(.87,length*.46),.445
        for offset in (.5,.25,.75):
            u,v = x+offset*(a-x)+s*(h+.34),y+offset*(b-y)-c*(h+.34)
            yield [(u+c*i-s*j,v+s*i+c*j) for i,j in ((-w,-h),(w,-h),(w,h),(-w,h))]


def reserve_yards(shards,grade):
    # Same global order in either builder, including lots on shard boundaries.
    index = YardIndex([r for group in shards.values() for r in group])
    yards = {}
    for name,records in shards.items():
        large = [r for r in records if residential(r) and r['a']>=260
                 and r['id'] not in WAVE2_EXCLUDED_IDS]
        target = round(len(large)*.135)
        count = 0
        for r in sorted(large,key=lambda r:blake2s(r['id'].encode()).digest()):
            poly = [(x,-z) for x,z in r['p']]
            if area(poly)<0:
                poly.reverse()
            for patio in yard_candidates(poly):
                if not index.clear(patio):
                    continue
                lo,hi = surface_range(patio,grade)
                if hi-lo>.45:
                    continue
                yards[r['id']] = (patio,lo,hi)
                index.add(bounds(patio))
                count += 1
                break
            if count == target:
                break
        print(name, count,'clear pools /',len(large),'large homes',flush=True)
        assert .12<=count/len(large)<=.15
    return yards


def shrink(poly,factor):
    x,y = (sum(col)/len(poly) for col in zip(*poly))
    return [(x+(a-x)*factor,y+(b-y)*factor) for a,b in poly]


def pool(batches,patio,lo,hi):
    stone = batches['stone']
    rim = hi+.084
    stone.walls(patio,lo-.44,rim,grade=hi)
    basin = shrink(patio,.74)
    for (a,b),(d,c) in zip(edges(patio),edges(basin)):
        stone.face([(*a,rim),(*b,rim),(*c,rim),(*d,rim)],(0,0,1,0,1,.15,0,.15))
    stone.walls(basin[::-1],hi-.01,rim)
    batches['water'].cap(basin,hi+.027,(0,0,1,1))


def pitched(batches,poly,deck,seed):
    # Split convex quadrilaterals along the long axis. The two end facets
    # become masonry gables when the ridge reaches the end walls.
    a,b,c,d = poly
    if dist(a,b)+dist(c,d)<dist(a,d)+dist(b,c):
        a,b,c,d = b,c,d,a
    gable = seed[2]<92
    inset = 0 if gable else min(.39,.36*(dist(a,d)+dist(b,c))/(dist(a,b)+dist(c,d)))
    z = deck+min(.72,.095*(dist(a,d)+dist(b,c)))
    left,right = [tuple(((1-t)*(i+j)+t*(k+l))/2 for i,j,k,l in zip(a,d,b,c))+(z,)
                  for t in (inset,1-inset)]
    roof = batches['roof']
    roof.tint = ((.25,.29,.34),(.79,.23,.096),(.64,.16,.068),(.91,.345,.16))[seed[5]%4]
    for i,j,p,q in ((a,b,left,right),(c,d,right,left)):
        roof.face([(*i,deck),(*j,deck),q,p],(0,.52,1,.52,1-inset,.987,inset,.987))
    for i,j,p in ((d,a,left),(b,c,right)):
        batches['stone' if gable else 'roof'].face([(*i,deck),(*j,deck),p],(0,.52,1,.52,.5,.987))
    return 'gable' if gable else 'hip'


def pergola(batch,room,z):
    # Cedar fins cantilever from the top of the terrace wall.
    a,b,c,d = room
    def point(t,s):
        return tuple(i+t*(j-i)+s*(k-i) for i,j,k in zip(a,b,d))
    batch.tint = (.46,.225,.099)
    for t in (.12,.28,.44,.60,.76):
        beam = [point(t,-.068),point(t+.065,-.068),point(t+.065,.21),point(t,.21)]
        batch.walls(beam,z-.046,z+.101)
        batch.cap(beam,z+.101)
        batch.cap(beam[::-1],z-.046)
    batch.tint = (1,1,1)


def geometry(records, grid, yards, grade_at):
    batches = {k: Batch(k) for k in NAMES}
    stone,roof = batches['stone'],batches['roof']
    anchors,stats = [],Counter()
    for r in records:
        poly = footprint(r,grid)
        stats['cuts'] += abs(area(poly)-abs(area(r['p'])))>.0001
        seed = blake2s(r['id'].encode(),digest_size=8).digest()
        height = r['h']*(.91+.18*seed[0]/255)/5
        bottom,top = surface_range(poly,grade_at)
        grade = max(r['y'],top-.18)
        low = min(bottom,r['ymin'])-.46
        anchors.extend([(*p,low) for p in poly])
        stone.walls(poly,low,grade,grade=grade)
        home = residential(r)
        stats['homes'] += home
        historic = r['z']==12
        eligible = home and convex_quad(poly)
        slope = eligible and seed[3] < (158 if historic else 129 if r['z']>12 else 151)
        style = 'tower' if not home else (
            'casco' if (historic and seed[1]<195) or (slope and seed[1]<133) else
            'bone' if seed[4]<108 else 'lime' if seed[4]<191 else 'charcoal')
        stats[style] += 1
        setback = not slope and (r['a']>=240 or r['h']>=11)
        upper = min(.68,height*.43) if setback else 0
        crown = grade+height
        deck = crown-upper
        phase = (seed[6]%2)*.5 if style in ('casco','tower') else 0
        walls = batches[style]
        if not home:
            # Deep recessed storefront beneath the podium slab.
            start = min(deck,grade+.73)
            arcade = shrink(poly,.932) if convex_quad(poly) else poly
            walls.walls(arcade,grade,start,phase,grade=grade)
            if arcade!=poly:
                stone.cap(poly,grade)
                stone.cap(poly[::-1],start)
                stone.walls(poly,start,start+.074)
                start += .074
            if deck>start+.025:
                walls.walls(poly,start,deck,.5-phase,grade=grade)
        else:
            walls.walls(poly,grade,deck,phase,grade=grade)
        if r['id'] in yards:
            pool(batches,*yards[r['id']])
            stats['pools'] += 1
        if slope:
            stats[pitched(batches,poly,deck,seed)] += 1
            continue
        roof.tint = ((.95,.94,.92),(.67,.65,.61),(.49,.53,.56),(.84,.8,.73))[seed[5]%4]
        # Use alternate ends of the atlas for smaller roofs. Equipment
        # beneath a setback would otherwise be sliced by the upper room.
        blank = (.335,.02,.624,.48)
        roof_uv = (blank, (.01,.018,.61,.482), (.396,.018,.98,.482), (.01,.014,.99,.486))
        roof.cap(poly,deck,blank if setback else roof_uv[seed[1]%4])
        parapet(stone,poly,deck)
        if setback:
            room,plant = terrace(poly,seed)
            cladding = 'charcoal' if style=='bone' and seed[7]<125 else style
            # Set the glazing back under a projecting slab. All projections
            # stay inside the oriented rectangle fitted to the source lot.
            recess = home and style in ('bone','lime') and seed[2]<184
            if recess:
                inset = shrink(room,.79 if style=='lime' else .87)
                batches[cladding].walls(inset,deck,crown-.083,grade=grade)
                stone.cap(room[::-1],crown-.083)
                stone.walls(room,crown-.083,crown)
                stats['loggia'] += 1
            else:
                batches[cladding].walls(room,deck,crown,grade=grade)
            roof.cap(room,crown,roof_uv[2 if r['a']>365 else seed[0]%4])
            if home and seed[6]<65 and min(dist(*e) for e in edges(room))>1.6:
                pergola(stone,room,crown)
                stats['pergola'] += 1
            else:
                parapet(stone,room,crown)
            if not home or r['a']>365:
                peak = crown+(.46 if not home else .265)
                stone.walls(plant,crown,peak)
                roof.cap(plant,peak,(.093,.096,.307,.22))
    print('Architecture:',stats,flush=True)
    assert .30 <= (stats['hip']+stats['gable'])/stats['homes'] <= .4
    triangles = {k:batches.pop(k).create() for k in list(batches)}
    return triangles, np.asarray(anchors)


def convex_quad(poly):
    return len(poly)==4 and all(area([poly[i-2],poly[i-1],p])>.035 for i,p in enumerate(poly))


def export(path):
    with TemporaryDirectory() as tmp:
        raw = Path(tmp)/'raw.glb'
        result = bpy.ops.export_scene.gltf(
            filepath=str(raw),export_format='GLB',export_yup=True,
            export_draco_mesh_compression_enable=False,export_meshopt_compression_enable=False,
            export_animations=False,export_vertex_color='ACTIVE',
            export_image_format='AUTO',
            export_cameras=False,export_lights=False)
        assert result == {'FINISHED'}
        webp = Path(tmp)/'webp.glb'
        subprocess.run([GLTF_TRANSFORM,'webp',str(raw),str(webp),'--quality','81'],check=True)
        # Share the quantization grid between cladding, coping and roof so
        # their edges meet exactly in world space after decoding.
        subprocess.run([GLTF_TRANSFORM,'meshopt',str(webp),str(path),
                        '--quantization-volume','scene','--quantize-position','15',
                        '--quantize-normal','8'],check=True)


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


def verify_yards(kind,coords,patios):
    # The reserved rectangle is separated from every obstacle by >= 0.2.
    # Bound the error at each decoded corner (and hence its convex hull)
    # to < 0.08. Two adjacent shards still have disjoint patio/lot envelopes.
    from mathutils.kdtree import KDTree
    tree = KDTree(len(coords))
    for i,point in enumerate(coords):
        tree.insert(point,i)
    tree.balance()
    expected = []
    for patio,lo,hi in patios:
        if kind=='water':
            expected.extend((*p,hi+.027) for p in shrink(patio,.74))
        else:
            expected.extend((*p,z) for z in (lo-.44,hi+.084) for p in patio)
    errors = [tree.find(p)[2] for p in expected]
    assert max(errors)<.08, (kind,max(errors))
    print('Verified patio corners',kind,len(errors),'max error',max(errors),flush=True)
    return tree


def verify(path, triangles, anchors, count, grade_at, patios):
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
        for index in [prim['indices'],*prim['attributes'].values()]:
            view = doc['bufferViews'][doc['accessors'][index]['bufferView']]
            assert 'EXT_meshopt_compression' in view['extensions']
        if doc['materials'][prim['material']]['name']!=NAMES['water']:
            assert 'COLOR_0' in prim['attributes'], prim
    for mat in doc['materials']:
        assert not mat.get('doubleSided',False)
        assert 'normalTexture' in mat
        assert 'metallicRoughnessTexture' in mat['pbrMetallicRoughness']
        assert 'baseColorTexture' in mat['pbrMetallicRoughness']
        if 'ContextWindowGlow' in mat['name']:
            assert 'emissiveTexture' in mat and min(mat['emissiveFactor'])>=.85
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
        if kind!='water':
            attr = mesh.color_attributes.active_color
            rgba = np.empty(len(attr.data)*4,np.float32)
            attr.data.foreach_get('color',rgba)
            green = rgba[1::4]
            print('AO',kind,green.min(),green.max(),flush=True)
            assert green.min() < .9 and green.max() > green.min()
        if kind=='water':
            assert len(mesh.polygons)==2*len(patios)
            verify_yards(kind,coords,patios)
        if kind=='stone':
            # Match every below-grade corner of every footprint
            # against the decoded mesh, allowing for Meshopt quantization.
            tree = verify_yards(kind,coords,patios)
            matches = [tree.find(p) for p in anchors]
            errors = [err for _,_,err in matches]
            embed = min(grade_at(x,y)-z for (x,y,z),_,_ in matches)
            print('Minimum decoded foundation depth (m)',embed*5,flush=True)
            assert embed>=.3, embed
            print('Foundation vertices',len(errors),'max error',max(errors),flush=True)
            assert max(errors)<.08, max(errors)
        gltf = coords[:,[0,2,1]]*[1,1,-1]
        lo,hi = np.minimum(lo,gltf.min(0)),np.maximum(hi,gltf.max(0))
    print(path.name,count,'buildings',len(primitives),'draws',sum(totals.values()),
          'triangles',totals,'XYZ',lo.round(4),hi.round(4),flush=True)
    assert totals==triangles,triangles
    print('0 collisions across all',len(json.loads((DATA/'existing_footprints.json').read_text())['boxes']),'exclusions',flush=True)
    return size


def main(tmp,names):
    assert sum(limit for _,_,limit in SHARDS.values())<=14_500_000
    grid = load_boxes()
    grade = grade_sampler()
    shards = {name:json.loads((DATA/(source+'.json')).read_text()) for name,(source,_,_) in SHARDS.items()}
    yards = reserve_yards(shards,grade)
    for name in names:
        _,count,limit = SHARDS[name]
        records = [
            r for r in shards[name]
            if r['id'] not in WAVE2_EXCLUDED_IDS
        ]
        assert len(records)==len({r['id'] for r in records})==count
        path = Path(tmp)/f'gta-fabric-{name}-2026.glb'
        reset()
        triangles, anchors = geometry(records,grid,yards,grade)
        export(path)
        patios = [yards[r['id']] for r in records if r['id'] in yards]
        size = verify(path,triangles,anchors,count,grade,patios)
        assert size<=limit,(size,limit)
        photograph(name,proof_target(records,yards))
        (MODELS/path.name).write_bytes(path.read_bytes())


def proof_ground():
    # Environment references are imported only after export and verification.
    for layer in ('terrain-sierra','roads-parks'):
        path = MODELS/f'gta-{layer}-2026.glb'
        assert bpy.ops.import_scene.gltf(filepath=str(path)) == {'FINISHED'}


def proof_target(records,yards):
    # Focus on a cluster of patios in a dense neighbourhood, away from empty
    # landmark cut-outs. The proof remains representative if roads are rebuilt.
    centers = np.array([(sum(x for x,_ in r['p'])/len(r['p']),
                         -sum(z for _,z in r['p'])/len(r['p'])) for r in records])
    patios = np.array([(*np.mean(yards[r['id']][0],axis=0),yards[r['id']][2])
                       for r in records if r['id'] in yards])
    def score(p):
        nearby = np.linalg.norm(patios[:,:2]-p[:2],axis=1)
        homes = np.linalg.norm(centers-p[:2],axis=1)
        return (nearby<10).sum()*5+(homes<15).sum()*.25+(nearby<6).sum()*3
    x,y,z = max(patios,key=score)
    return (x,y,z+1.1)


def photograph(name,target):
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
    atmosphere.sun_elevation = .225
    scene.world.node_tree.links.new(atmosphere.outputs[0], sky.inputs[0])
    sky.inputs[1].default_value = .15
    bpy.ops.object.light_add(type='SUN')
    sun = bpy.context.object
    sun.data.energy = 5.2
    sun.data.angle = .085
    sun.data.color = (1,.765,.525)
    sun.rotation_euler = Vector((.65,-.44,-.47)).to_track_quat('-Z','Y').to_euler()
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

    def lighting(strength):
        for mat in bpy.data.materials:
            if mat.name.startswith('ContextWindowGlow'):
                shader = mat.node_tree.nodes.get('Principled BSDF')
                shader.inputs['Emission Strength'].default_value = strength

    lighting(.55)
    print('Proof target',target,flush=True)
    day = view(1500,790,target,(-23,32,38),33)
    scene.cycles.samples = 10
    sun.data.energy = .24
    sun.data.color = (.48,.61,1)
    scene.world.node_tree.links.remove(sky.inputs[0].links[0])
    sky.inputs[0].default_value = (.115,.195,.38,1)
    sky.inputs[1].default_value = .32
    lighting(1.65)
    night = view(1500,540,target,(-23,32,18),19)
    canvas = np.full((1340,1500,4), (.93,.897,.833,1),np.float32)
    canvas[550:] = day
    canvas[:540] = night
    image = bpy.data.images.new('Proof',width=1500,height=1340,alpha=False)
    image.pixels.foreach_set(canvas.ravel())
    image.filepath_raw = str(path)
    image.file_format = 'PNG'
    image.save()


def run(names):
    try:
        with TemporaryDirectory() as tmp:
            main(tmp,names)
    except Exception:
        traceback.print_exc()
        sys.exit(1)


if __name__ == '__main__':
    run(('east','central'))
