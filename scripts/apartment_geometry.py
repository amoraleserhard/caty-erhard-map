"""Batched Blender geometry for photo-informed, metric apartment studies.

The authoring API uses Three's X/Y/Z axes (Y up). Conversion to Blender happens
once, before glTF export. Each material is a single draw per architectural group.
"""
from collections import defaultdict
from contextlib import contextmanager
from math import cos, sin, pi, tau, ceil, sqrt
from pathlib import Path
from random import Random
import os
import subprocess
import tempfile

import bpy
import numpy as np

from apartment_finishes import MODELS, MATERIALS, finish_glb, linear, webp


class Apartment:
    def __init__(self, name, width, area, terrace=0, stone='Limestone', wood='Oak', height=3):
        self.name, self.w, self.d = name, width, area/width
        self.left, self.right = -width/2, width/2
        self.back, self.front = -self.d/2, self.d/2
        self.facade = self.front - terrace/width
        self.height, self.stone, self.wood = height, stone, wood
        self.transform = (0, 0, 0)
        self.layer = 'Apartment'
        self.batches = defaultdict(lambda: ([], [], []))
        self.rng = Random(17)
        self.contacts = []
        self.rooms = {}
        self.lights = []

    @contextmanager
    def local(self, x, z, angle=0):
        original = self.transform
        self.transform = (*self.world(x, z), angle + original[2])
        yield
        self.transform = original

    @contextmanager
    def roof(self):
        self.layer = 'RoofCutawayGroup'
        yield
        self.layer = 'Apartment'

    def world(self, x, z):
        px, pz, a = self.transform
        return px + cos(a)*x + sin(a)*z, pz - sin(a)*x + cos(a)*z

    def surface(self, vertices, faces, mat, smooth=False):
        points, polys, flags = self.batches[(self.layer, mat)]
        base = len(points)
        for x, y, z in vertices:
            wx, wz = self.world(x, z)
            points.append((wx, -wz, y))
        polys.extend(tuple(base+i for i in face) for face in faces)
        flags.extend([smooth]*len(faces))

    def profile(self, rings, mat, smooth=False, caps=True):
        """Loft successive horizontal sections, including reversed inner shells."""
        n = len(rings[0])
        faces = []
        for level in range(len(rings)-1):
            for i in range(n):
                j = (i+1) % n
                k = n*level
                faces.append((k+i, k+n+i, k+n+j, k+j))
        if caps:
            faces.extend([tuple(range(n)), tuple(reversed(range(n*(len(rings)-1), n*len(rings))))])
        self.surface([v for r in rings for v in r], faces, mat, smooth)

    def box(self, x, z, base, w, d, h, mat, r=0):
        assert min(w, d, h) > 0, (x, z, base, w, d, h)
        a, b = w/2, d/2
        if not r:
            self.profile([[(x-a, y, z-b), (x+a, y, z-b), (x+a, y, z+b), (x-a, y, z+b)]
                          for y in [base, base+h]], mat)
            return
        # Corner rounding and edge roll have independent radii on tabletops.
        r = min(a*.97, b*.97, r)
        edge = min(h*.35, r*.58, .038)
        rings = []
        sections = 3 if r > .048 else 1
        for y, size in [(0, r-edge), (edge, r), (h-edge, r), (h, r-edge)]:
            ring = []
            for j, (sx, sz) in enumerate([(1,1), (-1,1), (-1,-1), (1,-1)]):
                for k in range(sections+1):
                    t = (j+k/sections)*pi/2
                    ring.append((x+sx*(a-r)+size*cos(t), base+y, z+sz*(b-r)+size*sin(t)))
            rings.append(ring)
        self.profile(rings, mat)

    def lathe(self, x, z, levels, mat, segments=18, aspect=1, smooth=False):
        self.profile([[(x+r*cos(tau*i/segments), y, z+aspect*r*sin(tau*i/segments))
                       for i in range(segments)] for y, r in levels], mat, smooth)

    def cylinder(self, x, z, base, r, h, mat, n=14):
        self.lathe(x, z, [(base,r),(base+h,r)], mat, n)

    def soft(self, x, z, y, w, d, h, mat, power=.45, lean=0, folds=0, n=16):
        """Subtly gathered superellipsoids for cushions, pillows and linen."""
        def signed(v):
            return (1 if v >= 0 else -1)*abs(v)**power
        rings = []
        for j in range(9):
            t = pi*(j/8-.5)*.996
            b = signed(sin(t))
            size = signed(cos(t))
            pts = []
            for i in range(n):
                a = tau*i/n
                u, v = signed(cos(a))*size, signed(sin(a))*size
                crease = folds*(.62*sin(19*u + v*9)+.38*sin(27*v-u*4))
                pts.append((x+w*u*.5, y+(h*.5+crease)*b, z+v*d*.5+b*lean))
            rings.append(pts)
        self.profile(rings, mat, True)

    def stem(self, start, end, r, mat):
        # Slender tapered branches, splayed legs and lamp arms.
        axis = np.subtract(end, start)
        axis /= np.linalg.norm(axis)
        across = np.cross(axis, (0, 0, 1) if abs(axis[2]) < .9 else (1, 0, 0))
        across /= np.linalg.norm(across)
        side = np.cross(across, axis)
        ring = [r*(cos(i*tau/6)*across+sin(i*tau/6)*side) for i in range(6)]
        self.profile([[p+q for q in ring] for p in [start, end]], mat)

    def contact(self, x, z, w, d, opacity=.68, falloff=.21):
        self.contacts.append((*self.world(x, z), self.transform[2], w, d, opacity, falloff))

    def bake_contacts(self, name):
        # Signed distance to oriented footprints, evaluated only inside each
        # influence rectangle. A narrow crevice lobe and a wider penumbra.
        n = 768 if self.w > 19 else 512
        v, u = np.mgrid[:n, :n]
        x = ((u+.5)/n-.5)*self.w
        z = ((v+.5)/n-.5)*self.d
        ao = np.ones_like(x)
        for cx, cz, angle, w, d, strength, sigma in self.contacts:
            extent = sqrt(w*w+d*d)/2 + sigma*2.4
            left, right = [int(max(0,min(n,(q/self.w+.5)*n))) for q in [cx-extent,cx+extent]]
            top, bottom = [int(max(0,min(n,(q/self.d+.5)*n))) for q in [cz-extent,cz+extent]]
            rect = np.s_[top:bottom,left:right]
            dx, dz = x[rect]-cx, z[rect]-cz
            dist = np.hypot(np.maximum(0, np.abs(dx*cos(angle)-dz*sin(angle))-w/2),
                            np.maximum(0, np.abs(dz*cos(angle)+dx*sin(angle))-d/2))
            ao[rect] *= 1-strength*(.6*np.exp(-(dist/sigma)**2)+.4*np.exp(-dist/.065))
        webp(name, np.repeat(np.maximum(.1, ao)[...,None], 3, axis=-1), 88)

    def stop(self, key, pin, eye, target, photos):
        assert key not in self.rooms and self.left < eye[0] < self.right and self.back < eye[1] < self.front
        self.rooms[key] = dict(hotspotPosition=[pin[0], 1.6, pin[1]],
                               fpPosition=[eye[0], 1.65, eye[1]], fpTarget=list(target), photos=photos)

    def build_meshes(self):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        collection = bpy.context.scene.collection
        groups = {}
        for (layer, mat), (verts, faces, smooth) in self.batches.items():
            if layer not in groups:
                groups[layer] = bpy.data.objects.new(layer, None)
                collection.objects.link(groups[layer])
            mesh = bpy.data.meshes.new(f'{layer}_{mat}')
            mesh.from_pydata(verts, [], faces)
            mesh.update()
            mesh.polygons.foreach_set('use_smooth', smooth)
            obj = bpy.data.objects.new(mesh.name, mesh)
            obj.parent = groups[layer]
            collection.objects.link(obj)
            tint, roughness, metal, tile, repeat = MATERIALS[mat]
            material = bpy.data.materials.get(mat) or bpy.data.materials.new(mat)
            material.diffuse_color = (*linear(tint), 1)
            material.roughness = roughness
            material.metallic = metal
            mesh.materials.append(material)
            # World-continuous metre-scaled box projections, even over the
            # rounded edge strips. UV1 maps a single occlusion bake per plan.
            loop_count = len(mesh.loops)
            idx = np.empty(loop_count, dtype=np.int32)
            mesh.loops.foreach_get('vertex_index', idx)
            px, py, pz = np.asarray(verts, dtype=np.float32)[idx].T
            normals = np.empty(len(faces)*3, dtype=np.float32)
            mesh.polygons.foreach_get('normal', normals)
            axis = np.repeat(np.abs(normals.reshape(-1, 3)).argmax(1), [len(f) for f in faces])
            side = np.where(axis == 0, py, px)
            U = np.where(axis == 2, px, side)
            V = np.where(axis == 2, py, pz)
            if tile == 'timber':
                U, V = V, U
            uv = mesh.uv_layers.new(name='Finish')
            uv.data.foreach_set('uv', (np.c_[U, V]/repeat).astype(np.float32).ravel())
            if mat in ('Marquina', 'Verde', 'Smoked', 'Parquet', 'Limestone', 'Paving', 'Wool'):
                ao = mesh.uv_layers.new(name='Contact')
                ao.data.foreach_set('uv', np.c_[px/self.w+.5, py/self.d+.5].astype(np.float32).ravel())

    def export(self):
        self.build_meshes()
        ao_name = f'{self.name}-ao'
        self.bake_contacts(ao_name)
        output = MODELS / f'{self.name}-3d.glb'
        with tempfile.TemporaryDirectory(dir=MODELS) as tmp:
            raw = Path(tmp)/'blender.glb'
            packed = Path(tmp)/'compressed.glb'
            bpy.ops.export_scene.gltf(filepath=str(raw), export_format='GLB',
                                      export_yup=True, export_texcoords=True,
                                      export_normals=True, export_animations=False,
                                      export_materials='EXPORT')
            subprocess.run([os.environ.get('GLTFPACK','gltfpack'), '-i', str(raw), '-o', str(packed),
                            # Finishes are attached after packing, so the packer
                            # cannot store UV dequantization on the texture slots.
                            # Keep both tiled UVs and the unit-square AO atlas exact.
                            '-cc', '-ce', 'ext', '-kn', '-km', '-kv', '-vp', '16', '-vtf',
                            '-vn', '10'], check=True)
            finish_glb(packed, output, ao_name)
        print(f'Built {output.name}: {output.stat().st_size//1024} KiB, {len(self.rooms)} stops')
        return dict(width=self.w, depth=round(self.d, 4), ceiling=self.height,
                    polish=self.polish, lights=self.lights, rooms=self.rooms)
