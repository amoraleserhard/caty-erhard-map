"""Blender 5 background build, Meshopt round-trip check and contact sheets for zones 8–15.

Run with blender --background --python scripts/build_gta_fabric_west.py
All texture synthesis is in memory. Only the two GLBs and two proof PNGs are written.
"""
import gzip
import json
import math
import os
import struct
import subprocess
import tempfile
import zlib
from collections import Counter
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt, tessellate_polygon

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / 'public' / 'models'
SHARDS = (
    ('midwest', 'west_mid_z8_z9_z10_z11', 7239, 3_300_000),
    ('farwest', 'far_west_z12_z13_z14_z15', 8695, 3_500_000),
)
GLTFPACK = os.environ.get('GLTFPACK',
    '/Users/atina/.t3/userdata/providers/antigravity/ac0a3dfd6dddb20962cecff6ee5fe65e19d3923be20e52c5ab52ff877f7e4c32/antigravity-acp/brain/105b27d1-2b43-4c6e-9c93-99509145a201/scratch/bin/gltfpack')
WAVE2_EXCLUDED_IDS = {
    'c5ec2f99-6d5',
    '1bea0d13-6bd',
    '816b0263-fc6',
}
MODERN = ('EAE2D5', 'C6BEB0', 'DBD0BC', 'EFECE4')
HISTORIC = ('E6D5BE', 'DFC9AE', 'E8DCC8', 'EFECE4')
ROOFS = ('B9AB99', 'D9CEB9', 'C7BFB3', 'E0D9CE', 'B6ADA1')
# Keep the night-light prefix without triggering the viewer's WindowGlow_
# uniform roughness override. The ORM texture sets both glass and masonry.
NAMES = {
    'loggia': 'ContextWindowGlow-Residential_Loggia',
    'screen': 'ContextWindowGlow-Residential_Limestone',
    'casco': 'ContextWindowGlow-Residential_Casco',
    'office': 'ContextWindowGlow',
    'roof': 'Azotea_Limestone',
    'base': 'Facade_Cantera',
    'clay': 'Azotea_Terracotta',
    'plant': 'Azotea_Penthouse',
}


def texture(nodes, name, data, noncolor=False):
    n = data.shape[0]
    im = bpy.data.images.new(name, n, n, alpha=False)
    if noncolor:
        im.colorspace_settings.name = 'Non-Color'
    rgba = np.ones((n, n, 4), np.float32)
    rgba[:, :, :3] = np.clip(data, 0, 255) / 255
    im.pixels.foreach_set(rgba.ravel())
    im.pack()
    node = nodes.new('ShaderNodeTexImage')
    node.image = im
    node.extension = 'REPEAT'
    return node.outputs['Color']


def relief(height):
    """Periodic bevel filter followed by central differences in Blender's +V-up grid."""
    for axis in (0, 1):
        height = (np.roll(height, 1, axis) + 2*height + np.roll(height, -1, axis))*.25
    dx, dy = [(np.roll(height, 1, axis) - np.roll(height, -1, axis))*.5 for axis in (1, 0)]
    normal = np.stack((dx, dy, np.ones_like(dx)), axis=-1)
    return 127.5*(1 + normal / np.linalg.norm(normal, axis=-1, keepdims=True))


def material(kind):
    """One repeating bay per wall tile. Emission follows individual panes only."""
    mat = bpy.data.materials.new(NAMES[kind])
    mat.use_backface_culling = True
    nodes = mat.node_tree.nodes
    link = mat.node_tree.links.new
    bs = nodes.get('Principled BSDF').inputs

    v, u = (np.indices((512, 512)) + .5) / 512
    rgb = np.full((*u.shape, 3), 252., dtype=np.float32)
    glow = np.zeros((*u.shape, 1), dtype=np.float32)
    orm = np.full_like(rgb, (255, 219, 0))
    height = np.zeros_like(u)
    # Seamless, seeded limewash variation at multiple scales.
    rng = np.random.default_rng(812)
    patina = np.zeros_like(u)
    for size in (8, 32, 128, 256):
        field = rng.standard_normal((size, size))
        x, y = u*size, v*size
        i, j = x.astype(int), y.astype(int)
        a, b = x-i, y-j
        patina += ((1-b)*((1-a)*field[j,i] + a*field[j,(i+1)%size]) +
                   b*((1-a)*field[(j+1)%size,i] + a*field[(j+1)%size,(i+1)%size]))
    if kind == 'casco':
        wear = np.maximum(0, patina-1)
        rgb -= (8 + wear[...,None]*np.array([11,15,19]))
        height += .17*patina - .52*wear
    elif kind != 'plant':
        height += .055*patina
        rgb += patina[...,None]*1.6
    # Fine rhythmic blocks with staggered joints and saw-cut highlights.
    cols, rows = (6, 6) if kind == 'roof' else (4, 7)
    s = (u*cols + .5*(np.floor(v*rows) % 2)) % 1
    t = v*rows % 1
    grain = np.sin(2*math.pi*(u*7 + v*3)) + np.cos(2*math.pi*(u*4 - v*11))
    if kind in ('base', 'roof', 'screen', 'office'):
        rgb -= (np.floor(u*cols + .5*(np.floor(v*rows) % 2)) % 2)[..., None]*5
        joint = (s < .017) | (t < .031)
        rgb[joint] = 198 if kind != 'roof' else 214
        height[joint] -= 1.9
        height[t > .96] += .32
        rgb[(t > .96)] = 255
    if kind == 'plant':
        # Lower strip: ventilated service enclosure. Upper tile: intake grilles.
        rgb[v < .25] = (166, 157, 144)
        rgb[(v < .22) & (v > .035) & (u > .14) & (u < .86)] = (72, 75, 72)
        rgb[(v < .22) & (v > .035) & (v*64 % 1 < .26)] = (181, 174, 161)
        rgb[(v < .25) & (u*6 % 1 < .036)] = (220, 212, 193)
        radius = np.hypot(u*2 % 1 - .5, (v-.625)*2)
        rgb[radius < .414] = (148, 143, 132)
        rgb[radius < .368] = (69, 73, 72)
        rgb[(radius < .36) & ((radius*26 % 1 < .21) | (u*32 % 1 < .12))] = 158
        rgb[radius < .082] = 191
        height[v < .25] = (rgb[v < .25,0]-160)/48
        height[radius < .414] = 2
        height[radius < .368] = -2
        height[(radius < .36) & (rgb[...,0] == 158)] = .3
        height[radius < .082] = 2.6
        orm[:] = (255, 147, 64)
    elif kind == 'clay':
        # Barrel tiles and the raised lip of each overlapping course.
        rib = .5 + .5*np.cos(2*math.pi*u*12)
        course = v*8 % 1
        height += 5*rib + 2.3*(1-course)
        rgb *= (.78 + .2*rib + .04*course)[...,None]
        rgb[course > .94] *= .68
    elif kind == 'roof':
        height[(v < .018) | (u < .014)] -= 1.6
        rgb[(v < .018) | (u < .014)] = 187
        rgb[(v > .982) | (u > .986)] = 242
    elif kind == 'base':
        rgb *= .96
    else:
        def box(x0, x1, y0, y1, color, level):
            mask = (u >= x0) & (u < x1) & (v >= y0) & (v < y1)
            rgb[mask] = color
            height[mask] = level

        def glazing(left, right, low, high, panes, heritage=False):
            # Chamfered stone reveal, shadow under lintel, bronze frames and fins.
            box(left-.019, right+.019, low-.028, high+.038, (185, 177, 161), 1.2)
            box(left-.008, right+.011, low-.018, high+.018, (73, 58, 45), -2)
            box(left-.027, right+.026, low-.052, low-.026, (255, 251, 241), 4)
            x, y = (u-left)/(right-left), (v-low)/(high-low)
            inside = (x >= 0) & (x < 1) & (y >= 0) & (y < 1)
            panel = np.floor(x*panes)
            a = x*panes - panel
            rgb[inside] = (53, 46, 39)
            rgb[inside & (a < .026)] = (174, 140, 98)
            pane = inside & (a > .05) & (a < .98) & (abs(y-.76) > .013)
            height[inside] = -2.8
            height[pane] = -5.6
            # Specular highlights stay flat across the panes. Drapery, ceiling,
            # warm back walls and pools of lamplight sit behind the glass.
            room = (panel + round(left*13)) % 5
            lamp = np.exp(-((a-.62)**2*14 + (y-.41)**2*28))
            ceiling = np.clip((y-.66)*4, 0, .78)
            wall = (1-ceiling) * np.clip((a-.08)*6, 0, 1)
            drape = np.clip((.22+.05*(room%3)-a)*17, 0, 1)*(.72+.23*np.cos(47*a))
            light = np.take([.95, .17, .66, .38, .08], room.astype(int))
            interior = wall*(.17+light*(.65*lamp+.27)) + drape*(1-ceiling)*.54
            sky = np.array((40, 82, 115) if kind == 'office' else (34, 65, 89))
            rgb[pane] = (sky*(.62+.69*y[pane,None]) +
                         interior[pane,None]*np.array((130,94,58)))
            if heritage:
                bars = pane & (((x*9 % 1) < .15) | (abs(y-.22) < .009) |
                               (abs(y-.65) < .009)) & (y < .74)
                rgb[bars] = (45, 38, 31)
                height[bars] = 1.4
                pane &= ~bars
            orm[pane] = (255, .06*255, .22*255)
            glow[pane, 0] = 255*(light*(.26+.52*wall+.35*lamp)*(1-.68*drape))[pane]
        if kind == 'casco':
            for center in (.25, .75):
                glazing(center-.105, center+.105, .15, .76, 2, True)
                box(center-.141, center+.141, .80, .844, (255, 252, 244), 3)
            height[v > .88] = -1
            height[v > .924] = 3
            height[(v > .96) & (v < .975)] = 1
            rgb[v > .88] *= .74
            rgb[v > .924] = (221, 148, 109)
            rgb[(v > .96) & (v < .975)] = (205, 191, 168)
        elif kind == 'office':
            glazing(.033, .967, .122, .869, 5)
            rgb[v < .054] = (65, 61, 54)
            rgb[v > .95] = 255
            height[v > .95] = 2
        elif kind == 'screen':
            glazing(.105, .53, .16, .79, 3)
            glazing(.719, .881, .16, .79, 1)
            height[(u > .585) & (u < .66)] = 2.7
            rgb[(u > .585) & (u < .66)] = (118, 100, 81)
        else:
            glazing(.086, .797, .158, .803, 4)
            rgb[(u > .82) & (u < .946)] = (99, 78, 58)
            rgb[(u > .82) & (u < .946) & ((u*54 % 1) < .31)] = (169, 135, 96)
            height[(u > .82) & (u < .946)] = np.where((u*54 % 1 < .31), 3, -1)[(u > .82) & (u < .946)]
            rgb[(v > .861) & (v < .92)] *= .71
        mask = texture(nodes, kind+'-windows', glow)
        link(mask, bs['Emission Color'])
        bs['Emission Strength'].default_value = .02
    split = nodes.new('ShaderNodeSeparateColor')
    link(texture(nodes, kind+'-orm', orm, True), split.inputs[0])
    link(split.outputs[1], bs['Roughness'])
    link(split.outputs[2], bs['Metallic'])
    normal = nodes.new('ShaderNodeNormalMap')
    normal.space = 'TANGENT'
    link(texture(nodes, kind+'-normal', relief(height), True), normal.inputs['Color'])
    link(normal.outputs['Normal'], bs['Normal'])
    rgb += np.round(grain)[..., None]*2
    link(texture(nodes, kind+'-albedo', rgb), bs['Base Color'])
    return mat


def edges(poly):
    return zip(poly, poly[1:] + poly[:1])


def cross(a, b):
    return (a.conjugate()*b).imag


def inset(poly, width):
    """Offset a short parapet return. Shrink the offset at narrow notches."""
    directions = [(b-a)/abs(b-a) for a, b in edges(poly)]
    shifts = []
    for i, d in enumerate(directions):
        prev = directions[i-1]
        shifts.append(1j*(prev+d)/max(.35, 1+(prev.conjugate()*d).real))
    for scale in (1, .5, .25, .125):
        inner = [p + width*scale*s for p, s in zip(poly, shifts)]
        if any(((b-a)*d.conjugate()).real < .005 for (a, b), d in zip(edges(inner), directions)):
            continue
        if len(poly) > 4 and any(
            cross(b-a, c-a)*cross(b-a, d-a) < 0 and cross(d-c, a-c)*cross(d-c, b-c) < 0
            for i, (a, b) in enumerate(edges(inner)) for c, d in list(edges(inner))[i+2:]
        ):
            continue
        return inner
    return None


def terrace(poly):
    """Fit the largest grid rectangle inside a concave roof, aligned to its longest edge.

    Exclude all cells crossed by the perimeter, including reentrant corners. The
    histogram scan then finds a contiguous support for the entire upper volume.
    """
    axis = max((b-a for a, b in edges(poly)), key=abs)
    axis /= abs(axis)
    origin = poly[0]
    local = [(p-origin)/axis for p in poly]
    x0, x1 = min(p.real for p in local), max(p.real for p in local)
    y0, y1 = min(p.imag for p in local), max(p.imag for p in local)
    n = 32
    dx, dy = (x1-x0)/n, (y1-y0)/n
    grid = [complex((p.real-x0)/dx, (p.imag-y0)/dy) for p in local]
    heights = [0]*(n+1)
    best = 0
    rect = None
    for j in range(n):
        hits, blocked = [], set()
        for a, b in edges(grid):
            if a.imag > b.imag:
                a, b = b, a
            if a.imag >= j+1 or b.imag <= j:
                continue
            slope = (b.real-a.real)/(b.imag-a.imag) if b.imag != a.imag else 0
            if a.imag <= j+.5 < b.imag:
                hits.append(a.real + (j+.5-a.imag)*slope)
            left = a.real + max(0, j-a.imag)*slope
            right = b.real - max(0, b.imag-j-1)*slope
            lo, hi = sorted((left, right))
            blocked.update(range(math.floor(lo), math.ceil(hi)))
        hits.sort()
        stack = []
        for i in range(n+1):
            inside = i < n and i not in blocked and sum(x < i+.5 for x in hits) % 2
            h = heights[i] = heights[i]+1 if inside else 0
            start = i
            while stack and stack[-1][1] > h:
                start, count = stack.pop()
                if (i-start)*count > best:
                    best = (i-start)*count
                    rect = start, i, j+1-count, j+1
            if h and (not stack or stack[-1][1] < h):
                stack.append((start, h))
    if not rect:
        raise ValueError(f'No supported terrace at {origin}')
    a, b, c, d = rect
    return [origin + axis*complex(x0+i*dx, y0+j*dy) for i, j in ((a,c),(b,c),(b,d),(a,d))]


def shrink(rect, along, across):
    center = sum(rect)/4
    u, v = (rect[1]-rect[0])*along/2, (rect[3]-rect[0])*across/2
    return [center-u-v, center+u-v, center+u+v, center-u+v]


class Batch:
    def __init__(self):
        self.points, self.faces, self.uv, self.colors, self.ao = [], [], [], [], []

    def face(self, points, uv, color, ao=None):
        i = len(self.points)
        self.faces.append(tuple(range(i, i+len(points))))
        self.points.extend((p.real, p.imag, z) for p, z in points)
        self.uv.extend(uv)
        self.colors.extend([color]*len(points))
        self.ao.extend(ao if ao is not None else [1.]*len(points))

    def walls(self, poly, bottom, top, color, grade=None, skirt=False):
        v = (top-bottom)*5/3.4
        # End full bays at corners and full storeys at cornices. Keep the
        # texture continuous across the intermediate AO support rings.
        if grade is not None:
            v = max(1, round(v))
        levels = [bottom, top]
        if grade is not None:
            levels.insert(1, top-.10)
            if bottom < grade+1.4 < top-.14:
                levels.insert(1, grade+1.4)

        def tint(z):
            if skirt:
                return .58
            if grade is None:
                return 1.
            ground = .58 + .42*min(1., max(0., (z-grade)/1.4))
            return ground*(.88 if z == top else 1.)

        for a, b in edges(poly):
            u = abs(b-a)*5/6
            if grade is None:
                # Terminate stone courses at corners, avoiding partial joints.
                u = max(.25, round(u*4)/4)
            elif u >= .55:
                u = max(1, round(u))
            else:
                # A narrow return gets a plain strip of the same masonry.
                u = .022
            for low, high in zip(levels, levels[1:]):
                y0, y1 = v*(low-bottom)/(top-bottom), v*(high-bottom)/(top-bottom)
                self.face(((a,low),(b,low),(b,high),(a,high)),
                          ((0,y0),(u,y0),(u,y1),(0,y1)), color,
                          (tint(low),tint(low),tint(high),tint(high)))

    def lid(self, poly, z, color):
        local = [p-poly[0] for p in poly]
        triangles = tessellate_polygon([[Vector((p.real,p.imag)) for p in local]])
        for i, j, k in triangles:
            if cross(poly[j]-poly[i], poly[k]-poly[i]) < 0:
                j, k = k, j
            self.face([(poly[idx],z) for idx in (i,j,k)],
                      [(local[idx].real*.625,local[idx].imag*.625) for idx in (i,j,k)], color)

    def finish(self, kind, mat, center):
        mesh = bpy.data.meshes.new(kind)
        mesh.from_pydata((np.asarray(self.points)-center).tolist(), [], self.faces)
        mesh.uv_layers.new().data.foreach_set('uv', np.asarray(self.uv, np.float32).ravel())
        attr = mesh.color_attributes.new(name='Finish', type='BYTE_COLOR', domain='POINT')
        palette, indices = np.unique(self.colors, return_inverse=True)
        colors = np.array([list(bytes.fromhex(c+'FF')) for c in palette], np.float32)/255
        # Bake in linear light before Blender's BYTE_COLOR encoding.
        colors[:,:3] = ((colors[:,:3]+.055)/1.055)**2.4
        colors = colors[indices.ravel()]
        colors[:,:3] *= np.asarray(self.ao, np.float32)[:,None]
        attr.data.foreach_set('color', colors.ravel())
        mesh.color_attributes.active_color = attr
        mesh.materials.append(mat)
        obj = bpy.data.objects.new(kind, mesh)
        obj.location = center
        bpy.context.scene.collection.objects.link(obj)
        return sum(len(face)-2 for face in self.faces)


def parapet(batches, poly, z, color, coping, historic=False):
    roof_batch = batches['clay' if color == 'CB8967' else 'roof']
    inner = inset(poly, .048 if historic else .036)
    if inner is None:
        roof_batch.lid(poly, z, color)
        return
    trim = batches['base']
    for (a,b), (c,d) in zip(edges(poly), edges(inner)):
        u = max(.25, round(abs(b-a)*4)/4)
        trim.face(((a,z),(b,z),(d,z),(c,z)),
                  [(0,.04),(u,.04),(u,.09),(0,.09)], coping)
    roof = z - (.082 if historic else .062)
    trim.walls(inner[::-1], roof, z, coping)
    roof_batch.lid(inner, roof, color)


def building(batches, r):
    seed = zlib.crc32(r['id'].encode())
    poly = [complex(x,-z) for x,z in r['p']]
    if sum(cross(a,b) for a,b in edges(poly)) < 0:
        poly.reverse()
    area, h = r['a'], r['h']
    old = r['z'] == 12
    office = r['z'] >= 13 and (h >= 12 or area > 550)
    style = 'casco' if old else 'office' if office else ('screen','loggia')[seed % 2]
    palette = HISTORIC if old else MODERN
    paint = palette[(seed >> 2) % 4]
    clay = old and seed % 6 == 0
    coping = 'C47A50' if clay else palette[(seed >> 7) % 4]
    roof_color = 'CB8967' if clay else ROOFS[(seed >> 4) % len(ROOFS)]
    base = max(r['y'], r['ymax']-.43)
    grade = base
    top = base + h/5
    step = h >= 12 or (area > 240 and h >= 5.4)
    mech = h >= 12 or area > 400
    rect = terrace(poly) if step or mech else None
    batches['base'].walls(poly, r['ymin']-.7, base, paint, skirt=True)
    if step:
        split = base + (min(2.04, h*.32/5) if h >= 12 else (h-min(3.4,h/2))/5)
        batches[style].walls(poly, base, split, paint, grade)
        parapet(batches, poly, split, roof_color, coping, old)
        poly = shrink(rect, .89 if office else .94, .83 if seed & 4 else .93)
        base = split-.062 if not old else split-.082
        paint = palette[(seed >> 10) % 4]
        if not old and not office:
            style = 'screen' if style == 'loggia' else 'loggia'
    cornice = .066 if old else .038
    batches[style].walls(poly, base, top-cornice, paint, grade)
    batches['base'].walls(poly, top-cornice, top, coping)
    parapet(batches, poly, top, roof_color, coping, old)
    if mech:
        # Keep the fan pair circular on narrow wings and limit plant size on campuses.
        if abs(rect[1]-rect[0]) < abs(rect[3]-rect[0]):
            rect = rect[1:] + rect[:1]
        length, width = abs(rect[1]-rect[0]), abs(rect[3]-rect[0])
        depth = min(.88 if h >= 12 else .62, length*.245, width*.50)
        cap = shrink(rect, 2*depth/length, depth/width)
        z = top + (.56 if h >= 12 else .32)
        plant = batches['plant']
        for a,b in edges(cap):
            u = max(1, round(abs(a-b)*5/4))
            plant.face(((a,top-.082),(b,top-.082),(b,z),(a,z)),
                       ((0,.003),(u,.003),(u,.247),(0,.247)), paint)
        plant.face([(p,z) for p in cap], ((0,.255),(1,.255),(1,.995),(0,.995)), 'DDD7CB')


def export(path, records):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    # Local coordinates preserve narrow returns and mask padding at 14 bits.
    # Keep each building intact, sharing materials between spatial batches.
    width, x0, z0 = (420, 80, 40) if records[0]['z'] < 12 else (440, 400, 40)
    tiles = {}
    for r in records:
        x,z = r['p'][0]
        key = (math.floor((x-x0)/width), math.floor((z-z0)/width))
        tiles.setdefault(key, []).append(r)
    materials = {}
    triangles = 0
    for (i,j), group in tiles.items():
        center = (x0+(i+.5)*width, -z0-(j+.5)*width, 0)
        batches = {kind: Batch() for kind in NAMES}
        for r in group:
            building(batches, r)
        for kind, batch in batches.items():
            if batch.faces:
                if kind not in materials:
                    materials[kind] = material(kind)
                triangles += batch.finish(kind, materials[kind], center)
    print(path.name, 'geometry', triangles, flush=True)
    bpy.context.view_layer.update()
    result = bpy.ops.export_scene.gltf(
        filepath=str(path), export_format='GLB', export_yup=True,
        export_animations=False, export_skins=False, export_morph=False,
        export_materials='EXPORT', export_vertex_color='ACTIVE',
        export_image_format='WEBP', export_image_quality=80,
        export_draco_mesh_compression_enable=False,
    )
    assert result == {'FINISHED'}
    print('Exported', path.name, path.stat().st_size, flush=True)
    return triangles


def clip_districts(records, boxes):
    """Centers were filtered upstream. Cut boundary lots against padded district masks."""
    changed = 0
    for r in records:
        ring = r['p']
        xs, zs = zip(*ring)
        lo, hi, south, north = min(xs), max(xs), min(zs), max(zs)
        cuts = [(x0,x1,z0,z1) for x0,x1,z0,z1 in boxes
                if lo < x1+.02 and hi > x0-.02 and south < z1+.02 and north > z0-.02]
        if not cuts:
            continue
        if sum(a*d-b*c for (a,b),(c,d) in edges(ring)) < 0:
            ring = ring[::-1]
        points = [Vector(p) for p in ring]
        faces = [list(range(len(ring)))]
        for x0,x1,z0,z1 in cuts:
            faces.append(list(range(len(points),len(points)+4)))
            points.extend(Vector(p) for p in ((x0-.02,z0-.02),(x1+.02,z0-.02),
                                              (x1+.02,z1+.02),(x0-.02,z1+.02)))
        verts, _, regions, _, _, owners = delaunay_2d_cdt(points, [], faces, 4, 1e-6)
        pieces = [[tuple(verts[i]) for i in face] for face, ids in zip(regions, owners)
                  if ids == [0]]
        assert pieces, r['id']
        # Never create a second building from a detached sliver.
        def area(poly):
            return abs(sum(a*d-b*c for (a,b),(c,d) in edges(poly)))/2
        keep = max(pieces, key=area)
        if area(keep) < area(ring)-.0001:
            r['p'] = keep
            changed += 1
    print('Boundary lots trimmed:', changed, flush=True)


def check_exclusions(mesh, enu, boxes):
    """Separating axis test between projected Meshopt triangles and district boxes."""
    indices = np.empty((len(mesh.polygons), 3), np.int32)
    mesh.loops.foreach_get('vertex_index', indices.ravel())
    tri = enu[:,[0,2]][indices]
    lo, hi = tri.min(axis=1), tri.max(axis=1)
    order = np.argsort(lo[:,0])
    sorted_x = lo[order,0]
    width = (hi[:,0]-lo[:,0]).max()
    for x0,x1,z0,z1 in boxes:
        left, right = np.searchsorted(sorted_x, (x0-width, x1))
        idx = order[left:right]
        idx = idx[(hi[idx,0]>x0) & (hi[idx,1]>z0) & (lo[idx,1]<z1)]
        if not len(idx):
            continue
        local = tri[idx] - ((x0+x1)/2,(z0+z1)/2)
        normal = (np.roll(local, 1, axis=1)-local)[:,:,::-1] * (1,-1)
        projection = normal @ local.transpose(0,2,1)
        extent = abs(normal) @ np.array(((x1-x0)/2,(z1-z0)/2))
        separate = (projection.min(axis=2)>extent) | (projection.max(axis=2)<-extent)
        assert separate.any(axis=1).all(), (mesh.name, x0, z0)


def verify(path, records, triangles, limit, boxes):
    from mathutils.kdtree import KDTree

    with path.open('rb') as f:
        magic, version, size, length, kind = struct.unpack('<4sIII4s', f.read(20))
        assert (magic, version, size, kind) == (b'glTF', 2, path.stat().st_size, b'JSON')
        doc = json.loads(f.read(length))
    prims = [p for m in doc['meshes'] for p in m['primitives']]
    assert len(doc['materials']) <= 8
    assert {'EXT_meshopt_compression','EXT_texture_webp'} <= set(doc['extensionsRequired'])
    for p in prims:
        for index in [p['indices'], *p['attributes'].values()]:
            view = doc['bufferViews'][doc['accessors'][index]['bufferView']]
            assert 'EXT_meshopt_compression' in view['extensions']
    assert all('COLOR_0' in p['attributes'] for p in prims)
    assert all('bufferView' in im and im['mimeType'] == 'image/webp' for im in doc['images'])
    for m in doc['materials']:
        assert not m.get('doubleSided', False)
        assert 'normalTexture' in m and 'metallicRoughnessTexture' in m['pbrMetallicRoughness']
        if 'ContextWindowGlow' in m['name']:
            assert 'emissiveTexture' in m and 'metallicRoughnessTexture' in m['pbrMetallicRoughness']
    bpy.ops.wm.read_factory_settings(use_empty=True)
    assert bpy.ops.import_scene.gltf(filepath=str(path)) == {'FINISHED'}
    bpy.context.view_layer.update()
    assert all(tuple(im.size) == (512,512) for im in bpy.data.images if im.type == 'IMAGE')
    skirts, colors = [], []
    decoded = 0
    bounds = []
    for obj in bpy.context.scene.objects:
        if obj.type != 'MESH':
            continue
        mesh = obj.data
        assert mesh.color_attributes and mesh.uv_layers
        decoded += len(mesh.polygons)
        xyz = np.empty((len(mesh.vertices), 3), np.float32)
        mesh.vertices.foreach_get('co', xyz.ravel())
        matrix = np.asarray(obj.matrix_world)
        xyz = xyz @ matrix[:3,:3].T + matrix[:3,3]
        assert np.isfinite(xyz).all()
        enu = xyz[:, [0,2,1]] * (1,1,-1)
        check_exclusions(mesh, enu, boxes)
        bounds.extend((enu.min(axis=0), enu.max(axis=0)))
        if mesh.materials[0].name == NAMES['base']:
            skirts.append(enu)
            attr = mesh.color_attributes[0]
            rgba = np.empty((len(attr.data),4), np.float32)
            attr.data.foreach_get('color', rgba.ravel())
            if attr.domain == 'CORNER':
                indices = np.empty(len(mesh.loops), np.int32)
                mesh.loops.foreach_get('vertex_index', indices)
                per_vertex = np.empty((len(xyz),4), np.float32)
                per_vertex[indices] = rgba
                rgba = per_vertex
            colors.append(rgba[:,:3])
    xyz = np.concatenate(skirts)
    tree = KDTree(len(xyz))
    for i, p in enumerate(xyz):
        tree.insert(p, i)
    tree.balance()
    # Test the actual linear COLOR_0 at every skirt against the building's
    # unshaded paint, allowing for byte quantization and shared corners.
    colors = np.concatenate(colors)
    error = 0.
    for r in records:
        palette = HISTORIC if r['z'] == 12 else MODERN
        paint = palette[(zlib.crc32(r['id'].encode()) >> 2) % 4]
        srgb = np.array(list(bytes.fromhex(paint)))/255
        expected = .58*((srgb+.055)/1.055)**2.4
        for x,z in r['p']:
            point = (x,r['ymin']-.7,z)
            _, index, distance = tree.find(point)
            error = max(error, distance)
            if np.max(abs(colors[index]-expected)) > .01:
                assert any(np.max(abs(colors[i]-expected)) <= .01
                           for _,i,_ in tree.find_range(point, .025)), r['id']
    print('Round trip:', triangles, decoded, 'max skirt error', error, flush=True)
    assert error < .025, error
    assert triangles == decoded, (triangles, decoded)
    lo, hi = np.min(bounds, axis=0), np.max(bounds, axis=0)
    corners = np.array([p for r in records for p in r['p']])
    assert np.allclose(lo[[0,2]], corners.min(axis=0), atol=.016, rtol=0)
    assert np.allclose(hi[[0,2]], corners.max(axis=0), atol=.016, rtol=0)
    print('VERIFIED', path.name, dict(sorted(Counter(r['z'] for r in records).items())),
          len(records), 'buildings,', decoded, 'triangles,', len(prims), 'draws,',
          len(doc['images']), 'textures,', size, 'bytes, ENU', lo.round(5), hi.round(5),
          'max skirt error', round(error, 6), flush=True)
    compressed = len(gzip.compress(path.read_bytes(), compresslevel=6))
    print('gzip', compressed, 'materials', len(doc['materials']), 'zero overlaps with', len(boxes), 'boxes', flush=True)
    assert compressed <= limit, compressed


def proof(name):
    """Two Cycles views of the decoded asset on the same DEM used to grade the lots."""
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 8
    scene.cycles.max_bounces = 2
    scene.cycles.use_denoising = True
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    path = HERE / f'preview_gta_fabric_{name}.png'
    scene.render.filepath = str(path)
    scene.world = bpy.data.worlds.new('Clear sky')
    nodes = scene.world.node_tree.nodes
    link = scene.world.node_tree.links.new
    sky = nodes.new('ShaderNodeTexCoord')
    altitude = nodes.new('ShaderNodeSeparateXYZ')
    link(sky.outputs['Normal'], altitude.inputs[0])
    gradient = nodes.new('ShaderNodeValToRGB')
    gradient.color_ramp.elements[0].color = (1.1, 1.27, 1.45, 1)
    gradient.color_ramp.elements[1].color = (.15, .36, .84, 1)
    link(altitude.outputs['Z'], gradient.inputs[0])
    link(gradient.outputs[0], nodes.get('Background').inputs['Color'])
    sun = bpy.data.lights.new('Late afternoon', 'SUN')
    sun.energy = 4.0
    sun.angle = .068
    sun.color = (1, .84, .65)
    light = bpy.data.objects.new('Sun', sun)
    scene.collection.objects.link(light)
    light.rotation_euler = Vector((.65, .44, -.78)).to_track_quat('-Z','Y').to_euler()

    dem = json.loads((HERE/'sierra_dem_grid_full.json').read_text())
    nx, nz = dem['nx'], dem['nz']
    xs = np.linspace(dem['xMinUnits'], dem['xMaxUnits'], nx)
    zs = np.linspace(dem['zMinUnits'], dem['zMaxUnits'], nz)
    mesh = bpy.data.meshes.new('Proof terrain')
    mesh.from_pydata([(x,-z,dem['heightsUnits'][j][i]) for j,z in enumerate(zs) for i,x in enumerate(xs)],
                     [], [(k,k+nx,k+nx+1,k+1) for j in range(nz-1) for k in range(j*nx,j*nx+nx-1)])
    ground = bpy.data.materials.new('Sage ground')
    ground.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value = (.18,.218,.156,1)
    mesh.materials.append(ground)
    scene.collection.objects.link(bpy.data.objects.new('Proof terrain', mesh))
    cam = bpy.data.cameras.new('Architectural plate')
    cam.type = 'ORTHO'
    cam.clip_end = 5000
    scene.camera = bpy.data.objects.new('View', cam)
    scene.collection.objects.link(scene.camera)

    def view(target, direction, width, w, h):
        cam.ortho_scale = width
        scene.camera.location = Vector(target) + Vector(direction).normalized()*width*2
        scene.camera.rotation_euler = (-Vector(direction)).to_track_quat('-Z','Y').to_euler()
        scene.render.resolution_x, scene.render.resolution_y = w, h
        assert bpy.ops.render.render(write_still=True) == {'FINISHED'}
        img = bpy.data.images.load(str(path), check_existing=False)
        pixels = np.empty((h,w,4), np.float32)
        img.pixels.foreach_get(pixels.ravel())
        bpy.data.images.remove(img)
        return pixels

    if name == 'midwest':
        wide = ((-592,-16,5.7), (-.42,-1,.93), 67)
        detail = ((-442.05,-32.15,4.34), (-.60,-1,.28), 5.5)
    else:
        wide = ((-1767,224,14), (-1,-.43,.78), 62)
        detail = ((-901.5,264.8,2.77), (-.86,-1,.36), 4.7)
    plate = view(*wide, 1440, 900)
    scene.cycles.samples = 16
    close = view(*detail, 800, 512)
    plate[20:544,608:1420,:3] = (.98,.96,.90)
    plate[26:538,614:1414] = close
    result = bpy.data.images.new('Proof', width=1440, height=900, alpha=False)
    result.pixels.foreach_set(plate.ravel())
    result.filepath_raw = str(path)
    result.file_format = 'PNG'
    result.save()


def main():
    masks = json.loads((HERE/'gta_data'/'existing_footprints.json').read_text())['boxes']
    boxes = [(m['x0'],m['x1'],m['z0'],m['z1']) for m in masks]
    assert len(boxes) == 498
    for name, source, count, limit in SHARDS:
        records = [
            r for r in json.loads((HERE/'gta_data'/f'fabric_{source}.json').read_text())
            if r['id'] not in WAVE2_EXCLUDED_IDS
        ]
        assert len(records) == len({r['id'] for r in records}) == count
        clip_districts(records, boxes)
        path = OUT / f'gta-fabric-{name}-2026.glb'
        with tempfile.TemporaryDirectory() as tmp:
            raw, packed = Path(tmp)/'raw.glb', Path(tmp)/path.name
            triangles = export(raw, records)
            subprocess.run([GLTFPACK, '-i', raw, '-o', packed, '-cc', '-kn', '-km', '-ke',
                            '-vp', '14', '-vt', '12', '-vn', '8'], check=True)
            verify(packed, records, triangles, limit, boxes)
            path.write_bytes(packed.read_bytes())
        proof(name)


if __name__ == '__main__':
    main()
