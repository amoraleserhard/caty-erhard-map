"""Galerías Valle Oriente. Blender 5.2 + @gltf-transform/cli 4.5.1 (npm).
GLTF_TRANSFORM=/path/to/node_modules/.bin/gltf-transform blender -b --python-exit-code 1 -P scripts/build_hero_landmarks_wave3_2026.py

5 m per unit. OSM controls the plan. Heights, roof plant and cladding are
estimates from the photographs and aerial below, not construction drawings.
The other eight requested sites are already authored. Do not layer new
shells over modern-corridor (Sofía), skyline perimeter (Saqqara), city
(Avalanz, Helicon, Magma, Plaza Fiesta), corridor landmarks (Equus) or
san-pedro-west (Vía Cordillera).
"""
import gzip
import json
import math
import os
from pathlib import Path
import shutil
import struct
import subprocess
from tempfile import TemporaryDirectory

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import numpy as np

HERE = Path(__file__).resolve().parent
MODELS = HERE.parent / 'public/models'
OUT = MODELS / 'hero-landmarks-wave3-2026.glb'
MASK = MODELS / 'hero-landmarks-wave3-masks.json'
CLI = shutil.which(os.environ.get('GLTF_TRANSFORM', 'gltf-transform'))
if not CLI:
    raise RuntimeError('Set GLTF_TRANSFORM to the npm gltf-transform executable')
NAME = 'Galerías Valle Oriente'
PHOTOS = [
    'https://allux.com.mx/comercial/122-galerias-valle-oriente/',
    'https://allux.com.mx/wp-content/uploads/2023/10/gvo_main_demo-rec1.jpg',
    'https://pbs.twimg.com/media/E0KRvyqWYAIqUVj.jpg',
    'https://pbs.twimg.com/media/EOQpN18W4AAr5RM.jpg',
    'https://www.realestatemarket.com.mx/images/micrositios/fibra_uno/galerias_valle_oriente/galerias_valle_oriente_01.jpg',
    'https://static.getoccupi.com/uploads/mall_photo/photo/11475/valle_oriente.jpg',
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export?bbox=-11167146,2954123,-11166666,2954603&bboxSR=3857&imageSR=3857&size=960,960&format=jpg&f=image',
]
dem = json.loads((HERE / 'sierra_dem_grid_full.json').read_bytes())
survey = json.loads((HERE / 'san_pedro_2026_buildings_osm.json').read_bytes())
site = next(r for r in survey['buildings'] if r['osmId'] == 141532961)
X, Z = site['centerXZ']
plan = site['footprintXZ']
assert len(plan) == 39 and survey['scaleMetersPerUnit'] == dem['metersPerUnit'] == 5
az = math.atan2(plan[30][1]-plan[31][1], plan[30][0]-plan[31][0])
C, S = math.cos(az), math.sin(az)


def grade(x, z):
    u = (x-dem['xMinUnits'])*(dem['nx']-1)/(dem['xMaxUnits']-dem['xMinUnits'])
    v = (z-dem['zMinUnits'])*(dem['nz']-1)/(dem['zMaxUnits']-dem['zMinUnits'])
    i, j = int(u), int(v)
    return sum(dem['heightsUnits'][j+b][i+a]*abs(1-a-u+i)*abs(1-b-v+j)
               for a in (0, 1) for b in (0, 1))


Y = grade(X, Z)
outline = [((x-X)*C+(z-Z)*S, (z-Z)*C-(x-X)*S) for x, z in plan]


def world(u, v, h):
    return (X+C*u-S*v, -Z-S*u-C*v, Y+h)


def terrain(u, v):
    x, y, _ = world(u, v, 0)
    return grade(x, -y)-Y


# Bilinear DEM extrema on each full cell occur at corners. Bound the
# entire skirt including projections and allow for mesh quantization.
def skirt_bottom():
    def cuts(a, b, start, end, n):
        return [a, b] + [x for x in np.linspace(start, end, n) if a < x < b]
    xs = cuts(min(x for x,z in plan)-3, max(x for x,z in plan)+3,
              dem['xMinUnits'], dem['xMaxUnits'], dem['nx'])
    zs = cuts(min(z for x,z in plan)-3, max(z for x,z in plan)+3,
              dem['zMinUnits'], dem['zMaxUnits'], dem['nz'])
    return min(grade(x,z) for x in xs for z in zs)-Y-.405


BASE = skirt_bottom()
STONE, LIGHT, COPPER, TRIM, METAL, BLACK, GLASS, MINT, WARM, ROOF, DARK, SIGN, GARDEN = range(13)
palette = [
    ('Facade_Travertine_Galerias','cbb9a4',.04,.71),
    ('Pearl limestone','e4dac9',.04,.62),
    ('Facade_Bronze_Sandstone','93604a',.23,.48),
    ('Porcelain','f4f5ef',.11,.41),
    ('Aluminium','a9b8be',.68,.31),
    ('Charcoal','182631',.29,.42),
    ('FacadeGlass_Arcade','285668',.44,.22),
    ('FacadeGlass_Jade','7fbdbe',.38,.21),
    ('WindowGlow_Warm','5e858d',.21,.24),
    ('Membrane','aaa9a2',.02,.79),
    ('Service court','6c7378',.08,.68),
    ('PromenadeLight_Letters','ffffff',0,.56),
    ('Terrace planters','506841',0,.85),
]
verts, faces, slots, coords = [], [], [], []


def face(points, slot, uv=None):
    k = len(verts)
    verts.extend(world(*p) for p in points)
    faces.append(tuple(range(k, len(verts))))
    slots.append(slot)
    if slot in (STONE,LIGHT):
        # Project on the longest horizontal axis of each vertical panel.
        axis = int(np.ptp([v[1] for v in points]) > np.ptp([v[0] for v in points]))
        uv = [(v[axis]/3.05, v[2]/2.12) for v in points]
        if all(v[2]==points[0][2] for v in points):
            uv = [(u/3.05,v/2.12) for u,v,h in points]
    coords.extend(uv or [(0,0)]*len(points))


def slab(p, lo, hi, slot, cap=None):
    assert hi > lo
    a = [(x,z,lo) for x,z in p]
    b = [(x,z,hi) for x,z in p]
    face(a, slot)
    face(b[::-1], slot if cap is None else cap)
    for i in range(len(p)):
        face([a[i],a[i-1],b[i-1],b[i]], slot)


def box(x,z,w,d,lo,hi,slot,angle=0,cap=None):
    c,s = math.cos(angle), math.sin(angle)
    slab([(x+u*c-v*s,z+u*s+v*c) for u,v in
          ((-w/2,-d/2),(w/2,-d/2),(w/2,d/2),(-w/2,d/2))],lo,hi,slot,cap)


def bar(a,b,width,lo,hi,slot):
    box((a[0]+b[0])/2,(a[1]+b[1])/2,math.dist(a,b),width,lo,hi,slot,
        math.atan2(b[1]-a[1],b[0]-a[0]))


def circle(x,z,r,lo,hi,slot,n=16):
    slab([(x+r*math.cos(i*math.tau/n), z+r*math.sin(i*math.tau/n))
          for i in range(n)],lo,hi,slot)


def line(a,b,t,off=0):
    dx,dz = b[0]-a[0], b[1]-a[1]
    return a[0]+t*dx+off*dz/math.hypot(dx,dz), a[1]+t*dz-off*dx/math.hypot(dx,dz)


def curtain(a,b,lo,hi,rows=3,pitch=.41,lit=True):
    n = max(1,round(math.dist(a,b)/pitch))
    for j in range(rows):
        y = lo+j*(hi-lo)/rows
        top = lo+(j+1)*(hi-lo)/rows
        for i in range(n):
            left,right = line(a,b,i/n),line(a,b,(i+1)/n)
            mat = GLASS if i//4%3 else MINT
            if lit and (j==0 or j==1 and i//3%4!=2 or rows==2 and i%5>1):
                mat = WARM
            face([(*right,y),(*left,y),(*left,top),(*right,top)],mat,[(0,0),(1,0),(1,1),(0,1)])
        bar(a,b,.053,y-.016,y+.021,METAL)
    bar(a,b,.061,hi-.025,hi+.019,METAL)
    for i in range(n+1):
        box(*line(a,b,i/n),.034,.062,lo,hi,METAL)


def sign(a,b,lo,hi,row):
    # The observer faces south, so the image reads from east to west.
    t = 1-row/5
    face([(*b,lo),(*a,lo),(*a,hi),(*b,hi)],SIGN,[(0,t-.2),(1,t-.2),(1,t),(0,t)])


def envelope():
    # Projecting anchor bays, radial curved frontage and loading dock returns.
    slab(outline,BASE,3.01,STONE,ROOF)
    for i,a in enumerate(outline):
        b = outline[(i+1)%len(outline)]
        front = i <= 22
        h = (3.62 if i in (5,6,7,17,18,19,20,21,22) else 3.46) if front else 3.23
        bar(a,b,.127,2.97,h,STONE)
        bar(a,b,.155,h,h+.045,LIGHT)
        length = math.dist(a,b)
        for y in ([.26,1.32,2.38] if front else [1.32,2.38]):
            bar(line(a,b,0,.008),line(a,b,1,.008),.026,y,y+.026,LIGHT)
        for k in range(1,round(length/1.53)):
            box(*line(a,b,k/round(length/1.53),.011),.026,.026,-.52,3, LIGHT)
        if not front and length > 4:
            for k in range(1,round(length/2.1)):
                box(*line(a,b,k/round(length/2.1)),.18,.18,BASE,3.16,LIGHT)
        if i in (7,9,14,15,16):
            for y in (.47,1.46,2.44):
                bar(line(a,b,.075,.05),line(a,b,.925,.05),.092,y,y+.23,COPPER)
    # The street curves past a tall glazed opening between paired jade pylons.
    for i in (11,12):
        a,b = outline[i:i+2]
        l,r = line(a,b,.002,.1),line(a,b,.998,.1)
        curtain(l,r,-.55,1.85,5,.42)
        bar(l,r,.24,1.83,2.03,LIGHT)
        for y in (.43,.91,1.39):
            bar(line(l,r,0,.031),line(l,r,1,.031),.068,y,y+.056,METAL)
        bar(line(l,r,0,.37),line(l,r,1,.37),.815,.47,.55,BLACK)
        for k in range(12):
            bar(line(l,r,k/12,.12),line(l,r,k/12,.74),.045,.55,.586,METAL)
        bar(line(l,r,0,.77),line(l,r,1,.77),.085,.48,.57,METAL)
        for j in range(1,5):
            box(*line(l,r,j/5,.66),.072,.072,BASE,.49,BLACK)
    for x,z in (outline[11],outline[13]):
        box(x,z-.24,1.12,.97,BASE,3.06,MINT)
        for k in range(18):
            y = -.58+k*.213
            box(x,z-.24,1.16,1.01,y,y+.032,METAL)
        for dx in (-.54,0,.54):
            box(x+dx,z-.737,.026,.042,-.58,3.08,TRIM)
    # Two high limestone fascias with shadowed parking entries below.
    for i in (10,13):
        a,b = outline[i:i+2]
        l,r = line(a,b,.03,.145),line(a,b,.97,.145)
        bar(l,r,.19,.24,3.83,LIGHT)
        bar(l,r,.23,3.83,3.88,TRIM)
        bar(l,r,.041,-.94,.235,BLACK)
        for t in (0,.5,1):
            box(*line(l,r,t,.03),.19,.25,BASE,.245,LIGHT)
        for y in (1.29,2.38):
            bar(line(l,r,0,.1),line(l,r,1,.1),.025,y,y+.018,STONE)
        if i==13:
            sign(line(l,r,.11,.145),line(l,r,.935,.145),1.14,2.65,0)
        else:
            sign(line(l,r,.04,.148),line(l,r,.96,.148),1.36,2.4,0)
    # Eastern corner, lettered return over the vehicle portal.
    a,b = outline[20:23:2]
    bar(a,b,.104,BASE,.29,BLACK)
    for t in (.02,.98):
        box(*line(a,b,t),.19,.19,BASE,.31,LIGHT)
    for y,row in ((.96,2),(2.03,3)):
        sign(line(a,b,.09,.12),line(a,b,.91,.12),y,y+.68,row)
    a,b = outline[22:24]
    sign(line(a,b,.022,.12),line(a,b,.63,.12),1.45,3.39,1)
    a,b = outline[18:20]
    curtain(line(a,b,.14,.13),line(a,b,.72,.13),1.54,2.99,3,.45)
    # West courtyard with a steel fly roof, planted overlook and strip windows.
    a,b = outline[5:7]
    curtain(line(a,b,0,.13),line(a,b,1,.13),1.57,4.02,4)
    for y in (.29,1.32,2.35):
        box(-20.37,-7.67,3.47,1.22,y,y+.115,TRIM)
    for x in (-21.99,-18.75):
        for z in (-8.18,-6.23):
            circle(x,z,.083,BASE,4.43,TRIM)
    box(-20.37,-6.15,3.76,4.6,4.39,4.48,METAL,cap=TRIM)
    for k in range(10):
        box(-22.14+k*.39,-6.15,.047,4.61,4.28,4.4,TRIM)
    for k in range(11):
        box(-20.37,-8.36+k*.437,3.77,.046,4.32,4.4,TRIM)
    box(-20.37,-8.04,2.97,.28,2.45,2.59,DARK)
    for i in range(14):
        circle(-21.73+i*.208,-8.04,.137,2.58,2.76+.05*math.cos(2*i),GARDEN,8)
    a,b = outline[0:3:2]
    sign(line(a,b,.05,.14),line(a,b,.95,.14),1.43,2.88,1)
    for i in (23,26,28,30,32,33,37):
        a,b = outline[i],outline[i+1]
        curtain(line(a,b,.09,.1),line(a,b,.91,.1),1.79,2.84,2,.57)


def skylight(x,z,w,d,angle,height,bays):
    # The shopping gallery has a transverse raised lantern interrupted by
    # strips of green glass. Two oblique roof lights feed the anchor wings.
    c,s = math.cos(angle),math.sin(angle)
    def p(u,v):
        return x+c*u-s*v,z+s*u+c*v
    def block(u,v,width,depth,y,t,mat):
        box(*p(u,v),width,depth,y,t,mat,angle)
    eave = height-.38
    block(0,0,w,d,3,eave,TRIM)
    for signum in (-1,1):
        a,b = p(-w/2,signum*(d/2+.04)),p(w/2,signum*(d/2+.04))
        if signum > 0:
            a,b = b,a
        curtain(a,b,eave-.68,eave-.13,2,.48,False)
    for i in range(bays):
        lo,hi = -w/2+i*w/bays,-w/2+(i+1)*w/bays
        for k,(l,r) in enumerate(((lo,lo+w/bays*.32),(lo+w/bays*.32,hi))):
            for v0,v1,y0,y1 in ((-d/2,0,eave,height),(0,d/2,height,eave)):
                face([(*p(l,v0),y0),(*p(l,v1),y1),(*p(r,v1),y1),(*p(r,v0),y0)],
                     MINT if k==0 else TRIM)
                for u in ([l,(l+r)/2,r] if k==0 else [l]):
                    face([(*p(u-.022,v0),y0+.019),(*p(u-.022,v1),y1+.019),
                          (*p(u+.022,v1),y1+.019),(*p(u+.022,v0),y0+.019)],METAL)
                if k==0:
                    for j in range(1,6):
                        v = v0+(v1-v0)*j/6
                        y = y0+(y1-y0)*j/6
                        block((l+r)/2,v,r-l,.035,y,y+.024,METAL)
            if k==0:
                for side in (-1,1):
                    block((l+r)/2,side*(d/2+.042),r-l,.035,eave-.91,eave-.09,GLASS)
    for u in (-w/2,w/2):
        triangle = [(*p(u,-d/2),eave),(*p(u,0),height),(*p(u,d/2),eave)]
        face(triangle if u>0 else triangle[::-1],TRIM)
    block(0,0,w+.04,.105,height-.017,height+.04,METAL)


def plant(x,z):
    box(x,z,1.55,.85,3,3.11,DARK)
    box(x,z,1.39,.71,3.11,3.46,METAL,cap=LIGHT)
    for off in (-.333,.333):
        circle(x+off,z,.284,3.451,3.493,BLACK)
        circle(x+off,z,.072,3.49,3.515,METAL)
        for k in range(4):
            box(x+off,z,.518,.022,3.495,3.506,DARK,k*math.pi/4)
    for k in range(4):
        box(x,z-.36,1.32,.024,3.16+.071*k,3.188+.071*k,BLACK)


def roof():
    skylight(1.34,9,47.4,5.55,0,4.85,13)
    for side in (-1,1):
        skylight(1.2+side*15.9,1.36,9.91,5.98,side*.82,4.69,3)
    # The two taller anchor volumes flank a recessed plant slot.
    for x,w in ((-5.06,5.6),(4.59,11.51)):
        box(x,.21,w,11.91,3,4.33,LIGHT,cap=TRIM)
        for q in (-1,1):
            box(x+q*w*.5,.21,.086,11.92,4.32,4.49,TRIM)
        for i in range(1,round(w/.49)):
            box(x-w/2+i*w/round(w/.49),.21,.032,11.9,4.33,4.36,LIGHT)
        curtain((x-w/2,-5.78),(x+w/2,-5.78),3.21,4.03,3,.57,False)
    for i in range(6):
        box(-1.69,-4.3+i*1.6,.91,1.32,3,3.62,METAL)
    for x,z,count in [(-25.11,-1,4),(-16,-5.61,4),(-7.6,-7.13,8),
                      (12.4,-6,4),(23.35,-2.53,3),(-8,13,9),(-8,19,9)]:
        for j in range(count):
            plant(x+j*1.91,z)
        box(x+(count-1)*.955,z+.66,count*1.91,.29,3.01,3.24,METAL)
    for x in (-6.9,6.3):
        box(x,16.13,6,3.85,3,3.73,STONE,cap=TRIM)
        for j in range(12):
            box(x-2.7+j*.49,16.13,.33,3.49,3.73,3.8,DARK)
    for x in (-21,24.4):
        for i in range(6):
            box(x+i*.65,2.24,.44,4.71,3.01,3.29,METAL,cap=DARK)


def texture(bs, path, inputs):
    graph = bs.id_data
    node = graph.nodes.new('ShaderNodeTexImage')
    node.image = bpy.data.images.load(str(path))
    for output, socket in inputs:
        graph.links.new(node.outputs[output],bs.inputs[socket])


def materials(tmp):
    # Small cutout atlas keeps the oblique lettering readable without
    # quantizing tiny glyph triangles. Sharp ships with the npm glTF CLI.
    words = [('Liverpool',167,'normal'),('Valle Oriente',134,'normal'),
             ('chilis',174,'bold'),('H&M',174,'bold'),('GALERÍAS',115,'bold')]
    labels = ''.join(f'<text x="512" y="{i*256+180}" text-anchor="middle" '
                     f'font-family="Arial,sans-serif" font-weight="{weight}" '
                     f'font-size="{size}" fill="{("#ba1926" if i in (2,3) else "#201d28")}">'
                     f'{word.replace("&","&amp;")}</text>'
                     for i,(word,size,weight) in enumerate(words))
    svg = ('<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1280">'+labels+
           '<text x="512" y="312" text-anchor="middle" font-family="Arial,sans-serif" '
           'font-size="55" letter-spacing="26" fill="#201d28">GALERÍAS</text></svg>')
    subprocess.run(['node','-e',"""
        const { createRequire } = require('node:module');
        const sharp = createRequire(process.argv[1])('sharp');
        sharp(Buffer.from(process.argv[2])).png().toFile(process.argv[3]);
    """,str(Path(CLI).resolve()),svg,str(tmp/'letters.png')],check=True)
    # Warm display bays, ceiling strip lighting, shadowed shelving and jambs.
    y,x = np.mgrid[0:256,0:256]/256
    value = (.39+.45*y+.09*np.sin(x*19))*(1-.68*((x<.06)|(x>.94)|(y<.08)))
    value[(y>.76)&(y<.83)&(x>.14)&(x<.86)] = 1
    value[(y<.48)&(np.sin(29*x)>.03)] *= .42
    pixels = np.stack([value,value*.79,value*.52,np.ones_like(x)],axis=-1)
    img = bpy.data.images.new('Shop windows',width=256,height=256)
    img.pixels.foreach_set(pixels.astype('f').ravel())
    img.filepath_raw = str(tmp/'glow.png')
    img.file_format = 'PNG'
    img.save()
    rng = np.random.default_rng(141532961)
    u,v = np.mgrid[0:512,0:512]
    grain = rng.normal(0,.023,u.shape)+.013*np.sin(u*.45+np.sin(.088*v))
    tile = rng.uniform(.924,1,(4,4))[u//128,v//128]
    tile[(u%128==0)|(v%128==0)] *= .78
    for slot in (STONE,LIGHT):
        rgb = palette[slot][1]
        color = np.array([int(rgb[j:j+2],16)/255 for j in (0,2,4)])
        samples = np.ones((512,512,4),'f')
        samples[:,:,:3] = (tile+grain)[:,:,None]*color
        tilemap = bpy.data.images.new('Cut limestone',width=512,height=512)
        tilemap.pixels.foreach_set(samples.ravel())
        tilemap.filepath_raw = str(tmp/f'tile{slot}.png')
        tilemap.file_format = 'PNG'
        tilemap.save()
    for i,(name,rgb,metal,rough) in enumerate(palette):
        mat = bpy.data.materials.new(name)
        bs = mat.node_tree.nodes.get('Principled BSDF')
        bs.inputs['Base Color'].default_value = tuple((int(rgb[j:j+2],16)/255)**2.2 for j in (0,2,4))+(1,)
        bs.inputs['Metallic'].default_value = metal
        bs.inputs['Roughness'].default_value = rough
        if i in (STONE,LIGHT):
            texture(bs,tmp/f'tile{i}.png',[('Color','Base Color')])
        if i==SIGN:
            texture(bs,tmp/'letters.png',[('Color','Base Color'),('Alpha','Alpha')])
            mat.surface_render_method = 'DITHERED'
        if i==WARM:
            texture(bs,tmp/'glow.png',[('Color','Emission Color')])
            bs.inputs['Emission Strength'].default_value = .95
        yield mat


def build(tmp):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    envelope()
    roof()
    mesh = bpy.data.meshes.new(NAME)
    mesh.from_pydata(verts,[],faces)
    assert not mesh.validate(verbose=True)
    for mat in materials(tmp):
        mesh.materials.append(mat)
    mesh.polygons.foreach_set('material_index',np.asarray(slots,'i'))
    uv = mesh.uv_layers.new(name='UVMap')
    uv.data.foreach_set('uv',np.asarray(coords,'f').ravel())
    mesh.update()
    obj = bpy.data.objects.new(NAME,mesh)
    bpy.context.collection.objects.link(obj)
    obj['osmId'] = site['osmId']
    obj['photoURLs'] = PHOTOS
    obj['originXYZ'] = [X,Y,Z]
    obj['basis'] = 'OpenStreetMap contributors, DEM, estimated elevations from exterior photos'
    raw,webp,out = (tmp/name for name in ('raw.glb','webp.glb','optimized.glb'))
    assert bpy.ops.export_scene.gltf(filepath=str(raw),export_extras=True,export_animations=False,
               export_format='GLB',export_meshopt_compression_enable=False,
               export_draco_mesh_compression_enable=False)=={'FINISHED'}
    subprocess.run([CLI,'webp',str(raw),str(webp),'--quality','94'],check=True)
    subprocess.run([CLI,'meshopt',str(webp),str(out),'--quantize-position','16',
                    '--quantization-volume','scene','--quantize-normal','10'],check=True)
    data = out.read_bytes()
    doc = json.loads(data[20:20+struct.unpack_from('<I',data,12)[0]])
    calls = sum(len(m['primitives']) for m in doc['meshes'])
    size = len(gzip.compress(data,compresslevel=9,mtime=0))
    assert size <= 2500000 and calls <= 16
    assert {'EXT_texture_webp','EXT_meshopt_compression'} <= set(doc['extensionsRequired'])
    assert all(img['mimeType']=='image/webp' for img in doc['images'])
    warm = next(m for m in doc['materials'] if m['name']=='WindowGlow_Warm')
    assert 'emissiveTexture' in warm and abs(warm['emissiveFactor'][0]-.95)<.001, warm
    print('BUDGET',len(data),size,'gzip',calls,'draws',warm,flush=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    assert bpy.ops.import_scene.gltf(filepath=str(out))=={'FINISHED'}
    obj, = [ob for ob in bpy.context.scene.objects if ob.type=='MESH']
    bpy.context.view_layer.update()
    return obj, data


def geometry(ob):
    mesh = ob.data
    xyz = np.empty(3*len(mesh.vertices),'f')
    mesh.vertices.foreach_get('co',xyz)
    m = np.asarray(ob.matrix_world)
    xyz = xyz.reshape(-1,3) @ m[:3,:3].T + m[:3,3]
    tris = np.empty(3*len(mesh.loop_triangles),'i')
    mesh.loop_triangles.foreach_get('vertices',tris)
    return xyz,tris.reshape(-1,3)


def check(obj):
    xyz,tris = geometry(obj)
    assert np.isfinite(xyz).all() and tris.min()>=0 and tris.max()<len(xyz)
    a,b,c = xyz[tris].transpose(1,0,2)
    area = np.linalg.norm(np.cross(b-a,c-a),axis=1)
    assert area.min()>1e-10, (area.min(),(area<=1e-10).sum())
    lo,hi = xyz.min(0),xyz.max(0)
    assert abs(lo[2]-Y-BASE)<.002
    print('GEOMETRY',len(tris),'triangles',lo,hi,'DEM origin',X,Y,Z,flush=True)
    tree = BVHTree.FromPolygons(xyz,tris,all_triangles=True)
    hits = []
    for path in sorted(MODELS.glob('*.glb')):
        if path==OUT or 'terrain' in path.name or 'roads-parks' in path.name:
            continue
        before = set(bpy.data.objects)
        assert bpy.ops.import_scene.gltf(filepath=str(path))=={'FINISHED'}
        bpy.context.view_layer.update()
        additions = set(bpy.data.objects)-before
        candidates = 0
        for other in additions:
            if other.type!='MESH':
                continue
            p,t = geometry(other)
            if np.any(p.min(0)>hi) or np.any(p.max(0)<lo):
                continue
            for start in range(0,len(t),50000):
                points = p[t[start:start+50000]]
                select = ((points.min(1)<=hi)&(points.max(1)>=lo)).all(1)
                if not select.any():
                    continue
                cand = points[select].reshape(-1,3)
                candidates += len(cand)//3
                bvh = BVHTree.FromPolygons(cand,np.arange(len(cand)).reshape(-1,3),all_triangles=True)
                overlap = tree.overlap(bvh)
                if overlap:
                    hits.append((path.name,other.name,len(overlap)))
        print('CHECK',path.name,candidates,'candidate triangles',flush=True)
        for other in additions:
            bpy.data.objects.remove(other,do_unlink=True)
        bpy.data.orphans_purge(do_recursive=True)
    assert not hits,hits
    # A disjoint AABB proves absence of even contained footprints. Require
    # review of IDs if the source shards expand across the municipal line.
    ids,count = [],0
    shards = sorted((HERE/'gta_data').glob('fabric_*.json'))
    assert len(shards)>=4
    for shard in shards:
        for row in json.loads(shard.read_bytes()):
            count += 1
            xs,zs = zip(*row['p'])
            if min(xs)<=hi[0] and max(xs)>=lo[0] and min(zs)<=-lo[1] and max(zs)>=-hi[1]:
                ids.append(row['id'])
    print('FABRIC',count,'footprints, bounds candidates',ids,flush=True)
    assert not ids,ids
    lo,hi = lo.tolist(),hi.tolist()
    return dict(name=NAME,minX=round(lo[0]-.12,3),maxX=round(hi[0]+.12,3),
                minZ=round(-hi[1]-.12,3),maxZ=round(-lo[1]+.12,3),groundY=Y)


def proof(tmp):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 8
    scene.cycles.max_bounces = 3
    scene.cycles.use_denoising = True
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.world = bpy.data.worlds.new('Sky')
    bpy.ops.object.light_add(type='SUN')
    sun = bpy.context.object
    sun.data.angle = .14
    bpy.ops.object.camera_add()
    cam = bpy.context.object
    scene.camera = cam
    cam.data.type = 'ORTHO'
    cam.data.clip_end = 600
    # Proof-only DEM receiver, no floating tabletop and no flat plane
    # obscuring the lower parking entries on the downhill facade.
    ground = bpy.data.meshes.new('DEM receiver')
    axis = range(-85,86)
    n = len(axis)
    ground.from_pydata([world(u,v,terrain(u,v)) for v in axis for u in axis],[],
                       [(i,i+n,i+n+1,i+1) for i in range(n*(n-1)) if i%n<n-1])
    floor = bpy.data.objects.new('DEM receiver',ground)
    bpy.context.collection.objects.link(floor)
    stone = bpy.data.materials.new('Pavement')
    stone.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value = (.12,.15,.16,1)
    ground.materials.append(stone)
    w,h,gap = 1440,610,8
    scene.render.resolution_x,scene.render.resolution_y = w,h
    views = {
        'east': [((1,5,1.7),(.69,-1,.68),74),((22,-4,1.57),(.80,-1,.24),31)],
        'west': [((-12,-6,1.55),(-.62,-1,.36),41),((1,-8,1.4),(-.33,-1,.19),30)],
    }
    for side,panels in views.items():
        sheet = np.full((2*h+gap,w,4),.06,'f')
        sheet[:,:,3] = 1
        for i,(target,direction,scale) in enumerate(panels):
            night = side=='west' and i==1
            scene.world.color = (.038,.065,.15) if night else (.47,.59,.76)
            sun.data.energy = .21 if night else 3.35
            dx,dz,dh = direction
            light = Vector(world(.45 if side=='east' else -.42,-1,1.15))-Vector(world(0,0,0))
            sun.rotation_euler = (-light).to_track_quat('-Z','Y').to_euler()
            vec = Vector(world(dx,dz,dh))-Vector(world(0,0,0))
            cam.location = Vector(world(*target))+vec.normalized()*120
            cam.rotation_euler = (-vec).to_track_quat('-Z','Y').to_euler()
            cam.data.ortho_scale = scale
            path = tmp/f'{side}{i}.png'
            scene.render.filepath = str(path)
            bpy.ops.render.render(write_still=True)
            img = bpy.data.images.load(str(path),check_existing=False)
            pixels = np.empty(w*h*4,'f')
            img.pixels.foreach_get(pixels)
            offset = (1-i)*(h+gap)
            sheet[offset:offset+h] = pixels.reshape(h,w,4)
            bpy.data.images.remove(img)
        pic = bpy.data.images.new(side,width=w,height=len(sheet),float_buffer=True)
        pic.pixels.foreach_set(sheet.ravel())
        pic.filepath_raw = str(HERE/f'preview_wave3_landmarks_{side}.png')
        pic.file_format = 'PNG'
        pic.save()
        print('PROOF',pic.filepath_raw,flush=True)


with TemporaryDirectory() as work:
    obj,data = build(Path(work))
    mask = check(obj)
    proof(Path(work))
    OUT.write_bytes(data)
    MASK.write_text(json.dumps({'masks':[mask]},indent=2,ensure_ascii=False)+'\n')
    print('WAVE THREE VERIFIED',mask,flush=True)
