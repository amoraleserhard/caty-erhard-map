"""Offline San Pedro ground layers. Run in Blender 5.2 with a Python 3
containing Pillow and NumPy on PATH (or set GTA_TEXTURE_PYTHON).
All geometry is built directly in Y-up metres / 5, including the Draco input.
"""
import io
import json
import logging
import math
import os
from pathlib import Path
import random
import struct
import subprocess
import sys
from collections import Counter, defaultdict

import numpy as np

HERE = Path(__file__).resolve().parent
DATA = HERE / 'gta_data'
OUT = HERE.parent / 'public/models'
GRID = json.loads((HERE / 'sierra_dem_grid_full.json').read_bytes())
H = GRID['heightsUnits']
NX, NZ = GRID['nx'], GRID['nz']
X0, X1, Z0, Z1 = [GRID[k+'Units'] for k in ('xMin','xMax','zMin','zMax')]
DX, DZ = (X1-X0)/(NX-1), (Z1-Z0)/(NZ-1)
FEATURES = json.loads((DATA / 'roads_and_landscape_sp.json').read_bytes())
ZONES = json.loads((HERE.parent/'data/san-pedro-map-data.json').read_bytes())['zones']
FABRIC = [f['p'] for path in sorted(DATA.glob('fabric_*.json')) for f in json.loads(path.read_bytes())]
BOXES = json.loads((DATA/'existing_footprints.json').read_bytes())['boxes']
assert (NX,NZ,GRID['metersPerUnit'],len(ZONES)) == (223,201,5,15)
assert all(X0 <= x <= X1 and Z0 <= z <= Z1 for zone in ZONES for x,y,z in zone['polygonWorld3D'])


def texture():
    """Paint a multi-scale relief and parcel atlas. Stream JPEG to Blender."""
    from PIL import Image, ImageDraw, ImageFilter
    w,h = 7800,7000
    rng = np.random.default_rng(20261216)
    def pixels(path):
        return [(round(2*(p[0]-X0)),round(2*(p[-1]-Z0))) for p in path]
    mask = Image.new('L',(w,h))
    draw = ImageDraw.Draw(mask)
    for f in FEATURES['roads']:
        draw.line(pixels(f['p']),255,width=40)
    for p in FABRIC:
        draw.polygon(pixels(p),255)
    mask = mask.filter(ImageFilter.GaussianBlur(23))
    relief = np.array(H,np.float32)
    gz,gx = np.gradient(relief,DZ,DX)
    # Align pixel centres with DEM posts, not with cell corners.
    def field(grid):
        return Image.fromarray(grid).resize((w,h),Image.Resampling.BICUBIC,
            box=(.5,.5,NX-.5,NZ-.5))
    height, grade = field(relief),field(np.hypot(gz,gx))
    fields = [Image.fromarray(rng.integers(0,256,(h//s,w//s),dtype='uint8')).resize(
        (w,h),Image.Resampling.BICUBIC) for s in (115,31,9,3)]
    atlas = Image.new('RGB',(w,h))
    u = np.arange(w,dtype='f')[None,:]
    def fade(a):
        t = np.clip(a,0,1)
        return t*t*(3-2*t)
    def mix(a,b,t):
        return a+(b-a)*t[...,None]
    def color(r,g,b):
        return np.array([r,g,b],'f')
    for row in range(0,h,128):
        box=(0,row,w,min(row+128,h))
        def patch(a):
            return np.asarray(a.crop(box),dtype='f')
        elev, slope, city = patch(height),patch(grade),patch(mask)/255
        a,b,c,d = [(patch(f)-128)/75 for f in fields]
        grain = rng.standard_normal(a.shape,dtype=np.float32)
        rough = .46*a+.32*b+.23*c+.17*d
        woods = fade((elev-17+13*rough)/36 + slope*1.45) * (1-.96*fade(city*1.75))
        pine = mix(color(33,63,51),color(88,111,64),fade(.46+rough*.51))
        # Exposed folded limestone follows local strike, fractured at two scales.
        bed = np.sin(elev*.79+u*.027+2.7*b+1.2*c)
        cliff = fade((slope-.39+rough*.16+bed*.035)/.42 + np.maximum(elev-190,0)*.0018)
        rock = color(174,174,153)+(15*bed+18*rough+7*d)[...,None]
        mountain = mix(pine,rock,cliff)+(5*c+5*d+2.5*grain)[...,None]
        basin = mix(color(142,155,119),color(197,195,171),fade(.57+rough*.37+city*.6))
        basin += (1.5*grain+2*d+2*c)[...,None]
        rgb = mix(basin,mountain,woods)
        atlas.paste(Image.fromarray(np.uint8(np.clip(rgb,0,255))),(0,row))
    draw = ImageDraw.Draw(atlas,'RGBA')
    for f in FEATURES['roads']:
        p=pixels(f['p'])
        draw.line(p,(209,202,181,173),width=7,joint='curve')
        draw.line(p,(146,149,143,211),width=3,joint='curve')
    for p in FABRIC:
        ring=pixels(p)
        draw.polygon([(x+1,y+1) for x,y in ring],(95,106,85,165))
        draw.polygon(ring,(220,211,193,225))
    for quality in (49,46,41,34):
        stream=io.BytesIO()
        atlas.save(stream,format='JPEG',quality=quality,optimize=True)
        print("JPEG",quality,stream.tell(),file=sys.stderr)
        if stream.tell() <= 5250000:
            sys.stdout.buffer.write(stream.getvalue())
            return
    raise ValueError('texture exceeded budget')


if __name__ == '__main__' and '--paint' in sys.argv:
    texture()
    sys.exit(0)

import bpy
from mathutils import Vector, geometry
from io_scene_gltf2.io.com import gltf2_io as gltf
from io_scene_gltf2.io.exp.binary_data import BinaryData
from io_scene_gltf2.io.exp.draco import encode_scene_primitives

TERRAIN = OUT/'gta-terrain-sierra-2026.glb'
STREETS = OUT/'gta-roads-parks-2026.glb'
MANIFEST = OUT/'gta-trees-2026.json'
RNG = random.Random(20261216)
palette = {
    'Sierra_Limestone_Pine':'ffffff', 'Avenue':'2c3037', 'Street':'353a42',
    'Residential':'4a4e54', 'Curb':'d6cab3', 'Stripe':'f6ebca',
    'Park':'3c6239', 'Meadow':'718652','Campus':'989e78','Walk':'d7c9ac',
    'Rough':'2f5537', 'Fairway':'3d6b38', 'Putting':'548c48','Bunker':'dfd0b0','Pitch':'56844a',
    'Water_Pool':'398c99', 'Santa_Catarina_Gravel':'b7b59f', 'Riverbed':'a5a791', 'Riparian':'768d63'
}
levels = dict(Park=.041, Meadow=.040, Campus=.040, Walk=.048, Pitch=.045,
              Rough=.040, Fairway=.043, Putting=.046, Bunker=.046, Water_Pool=.050,
              Santa_Catarina_Gravel=.046, Riverbed=.043, Riparian=.041,
              Curb=.060, Residential=.069, Street=.078, Avenue=.089, Stripe=.100)


def ground(x,z):
    # The two exact affine planes per cell meet on the NE-SW diagonal.
    u,v=(x-X0)/DX,(z-Z0)/DZ
    i,j=min(NX-2,max(0,int(u))),min(NZ-2,max(0,int(v)))
    u,v=u-i,v-j
    a,b=H[j],H[j+1]
    if u+v<=1:
        return a[i]*(1-u-v)+a[i+1]*u+b[i]*v
    return b[i+1]*(u+v-1)+a[i+1]*(1-v)+b[i]*(1-u)


class Surface:
    def __init__(self):
        self.vertices=[]
        self.indices=[]
        self.ids={}

    def face(self,ring,name):
        ids=[]
        for x,z in ring:
            key=(round(x,5),round(z,5))
            idx=self.ids.get(key)
            if idx is None:
                idx=len(self.vertices)
                self.ids[key]=idx
                self.vertices.append((x,ground(x,z)+levels[name],z))
            ids.append(idx)
        a=ids[0]
        x,_,z=self.vertices[a]
        for b,c in zip(ids[1:],ids[2:]):
            u,_,v=self.vertices[b]
            s,_,t=self.vertices[c]
            cross=(u-x)*(t-z)-(v-z)*(s-x)
            if abs(cross)>1e-7:
                self.indices.extend((a,c,b) if cross>0 else (a,b,c))


layers=defaultdict(Surface)


def split(p,dist):
    """Bisect convex polygons, returning both sides with shared cut points."""
    if min(dist)>=-1e-8:
        return [],p
    if max(dist)<=1e-8:
        return p,[]
    lo,hi=[],[]
    a,d=p[-1],dist[-1]
    for b,e in zip(p,dist):
        if d*e<0:
            t=d/(d-e)
            q=(a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t)
            lo.append(q)
            hi.append(q)
        if e<=0:
            lo.append(b)
        if e>=0:
            hi.append(b)
        a,d=b,e
    return lo,hi


def slices(p,axis,start,step,count):
    low=min(a[axis] for a in p)
    high=max(a[axis] for a in p)
    if low<start:
        _,p=split(p,[a[axis]-start for a in p])
    for i in range(max(0,math.floor((low-start)/step)),min(count,1+math.floor((high-start)/step))):
        cut=start+(i+1)*step
        if high<=cut:
            if p:
                yield i,p
            break
        piece,p=split(p,[a[axis]-cut for a in p])
        if piece:
            yield i,piece


def drape(p,name):
    for i,col in slices(p,0,X0,DX,NX-1):
        for j,cell in slices(col,1,Z0,DZ,NZ-1):
            for part in split(cell,[(x-X0)/DX+(z-Z0)/DZ-i-j-1 for x,z in cell]):
                if len(part)>=3:
                    layers[name].face(part,name)


def polygon(p,name):
    for a,b,c in geometry.tessellate_polygon([p]):
        drape([p[a],p[b],p[c]],name)


def points(f):
    p=[]
    for x,_,z in f['p']:
        if not p or p[-1]!=(x,z):
            p.append((x,z))
    if 's' in f and p[-1]==p[0]:
        p.pop()
    return p


def unit(a,b):
    length=math.dist(a,b)
    return (b[0]-a[0])/length,(b[1]-a[1])/length


def move(a,d,t):
    return a[0]+d[0]*t,a[1]+d[1]*t


def ribbon(p,width,name,extension=0):
    # Limit miter length at tight switchbacks.
    dirs=[unit(a,b) for a,b in zip(p,p[1:])]
    if not dirs:
        return
    joins=[]
    for i,q in enumerate(p):
        a,b=dirs[max(i-1,0)],dirs[min(i,len(dirs)-1)]
        k=.5*width/max(.62,1+a[0]*b[0]+a[1]*b[1])
        delta=(-(a[1]+b[1])*k,(a[0]+b[0])*k)
        if i==0 or i==len(p)-1:
            q=move(q,a,-extension if i==0 else extension)
        joins.append((move(q,delta,-1),move(q,delta,1)))
    for (a,b),(c,d) in zip(joins,joins[1:]):
        drape([a,b,d,c],name)


def bounds(p):
    x,z=zip(*p)
    return min(x),min(z),max(x),max(z)


def inside(x,z,p):
    result=False
    u,v=p[-1]
    for a,b in p:
        if (b>z)!=(v>z) and x<(u-a)*(z-b)/(v-b)+a:
            result=not result
        u,v=a,b
    return result


def distance_sq(x,z,a,b):
    dx,dz=b[0]-a[0],b[1]-a[1]
    u,v=x-a[0],z-a[1]
    t=max(0,min(1,(u*dx+v*dz)/(dx*dx+dz*dz or 1)))
    return (u-t*dx)**2+(v-t*dz)**2


class Obstacles:
    def __init__(self):
        self.bins=defaultdict(list)

    def register(self,p,radius=0):
        x,z,u,v=bounds(p)
        for i in range(math.floor((x-radius)/8),math.floor((u+radius)/8)+1):
            for j in range(math.floor((z-radius)/8),math.floor((v+radius)/8)+1):
                self.bins[i,j].append((p,radius**2))

    def line(self,p,width):
        for a,b in zip(p,p[1:]):
            self.register((a,b),width/2+.32)

    def hit(self,x,z):
        for p,r in self.bins.get((math.floor(x/8),math.floor(z/8)),()):
            if len(p)==2:
                if distance_sq(x,z,*p)<=r:
                    return True
            elif inside(x,z,p) or (r and any(distance_sq(x,z,a,p[i-1])<=r for i,a in enumerate(p))):
                return True
        return False


buildings,roads,other=Obstacles(),Obstacles(),Obstacles()
for ring in FABRIC:
    buildings.register(ring,.24)
for box in BOXES:
    x,u,z,v=[box[k] for k in ('x0','x1','z0','z1')]
    buildings.register([(x,z),(x,v),(u,v),(u,z)],.24)


def samples(p,spacing,start):
    for a,b in zip(p,p[1:]):
        length=math.dist(a,b)
        if length==0:
            continue
        d=unit(a,b)
        while start<length:
            yield move(a,d,start),(-d[1],d[0])
            start+=spacing
        start-=length


avenues=('lázaro cárdenas','morones prieto','gómez morín','vasconcelos','alfonso reyes',
         'roberto garza sada','humberto lobo','calzada del valle','calzada san pedro',
         'calzada mauricio fernández','clouthier','ricardo margáin')
street_trees=[]


def streets():
    counts=Counter()
    for f in FEATURES['roads']:
        p=points(f)
        c,n=f['c'],f['n'].lower()
        if c in ('motorway','trunk','primary') or any(key in n for key in avenues):
            kind='Avenue'
            w={'motorway':3.6,'trunk':3.0,'primary':2.65}.get(c,2.45)
            ribbon(p,w+.58,'Curb',.1)
            # Keep the dash phase across bends, leaving junctions clear.
            for q,normal in samples(p,2.65,1.48):
                tangent=(normal[1],-normal[0])
                if math.dist(q,p[-1])>1.25:
                    ribbon([move(q,tangent,-.55),move(q,tangent,.55)],.087,'Stripe')
        elif c in ('secondary','tertiary'):
            kind,w='Street',2.0 if c=='secondary' else 1.65
        else:
            kind,w='Residential',1.10
        counts[kind]+=1
        ribbon(p,w,kind,w*.27)
        roads.line(p,w+.58 if kind=='Avenue' else w)
        for q,normal in samples(p,4.3,RNG.uniform(.5,4.3)):
            street_trees.append(move(q,normal,RNG.choice((-1,1))*(w/2+RNG.uniform(.67,1.33))))
    print('Road segments',counts,flush=True)


def waterways():
    for f in FEATURES['water']:
        p=points(f)
        if f['t']=='poly':
            if p[0]==p[-1]:
                p.pop()
            # This broad survey polygon describes the entire channel
            # between the levees, including the dry portion of the riverbed.
            x,z,u,v=bounds(p)
            floodplain=f['c']=='water' and u-x>200 and z < -400 and v < -400
            polygon(p,'Riverbed' if floodplain else 'Water_Pool')
            other.register(p)
        else:
            if 'Santa Catarina' in f['n']:
                ribbon(p,26,'Riparian')
                ribbon(p,19,'Santa_Catarina_Gravel')
                w=4.7
                other.line(p,19)
            else:
                w={'river':2.6,'stream':1.05}.get(f['c'],.74)
            ribbon(p,w,'Water_Pool')
            other.line(p,w)


def oval(center,tangent,a,b,kind):
    ring=[]
    for i in range(24):
        t=i*math.pi/12
        n=(-tangent[1],tangent[0])
        ring.append(move(move(center,tangent,a*math.cos(t)),n,b*math.sin(t)*(1+.17*math.sin(3*t))))
    polygon(ring,kind)
    other.register(ring,.6)


def campestre():
    # The survey contains the outer course and hazards only. Art-directed
    # tee and pin pairs, fitted to the two lobes of the Club Campestre parcel.
    holes=[
        (39,14,39,124),(55,126,57,14),(74,11,72,119),(89,112,93,-11),
        (103,-12,102,71),(120,67,121,-31),(136,-18,137,53),
        (155,59,154,4),(177,12,169,82),(166,120,204,30),
        (220,43,183,144),(200,155,237,55),(255,66,218,168),
        (233,175,250,146),(261,117,274,80),(288,92,256,179),
        (271,196,295,124),(304,157,288,209)]
    for route in [
        [(31,9),(32,72),(31,118),(38,135),(71,130),(91,120),(115,106),(122,95)],
        [(82,-18),(78,-1),(82,24),(80,58),(82,87),(78,110),(71,130)],
        [(127,62),(130,38),(128,7),(131,-13),(120,-37)],
        [(158,111),(169,118),(174,135),(186,153),(203,166),(231,183),(263,194),(296,220)],
        [(160,82),(164,48),(166,22),(179,10),(209,27),(247,51),(286,77),(294,109),(302,155)]
    ]:
        ribbon(route,.52,'Walk')
        other.line(route,.52)
    for i,(x,z,u,v) in enumerate(holes):
        a,b=(x,z),(u,v)
        d=unit(a,b)
        n=(-d[1],d[0])
        length=math.dist(a,b)
        left,right=[],[]
        for j in range(21):
            t=j/20
            mid=move(move(a,d,length*t),n,1.45*math.sin(2*math.pi*t)*(-1)**i)
            r=math.sin(math.pi*t)**.45*(5+1.25*math.cos(4*math.pi*t+i))
            left.append(move(mid,n,r))
            right.append(move(mid,n,-r))
        ring=left+right[-2:0:-1]
        polygon(ring,'Fairway')
        other.register(ring)
        oval(b,d,4.4,3.4,'Putting')
        oval(move(move(b,d,-4.5),n,4.3*(-1)**i),d,2.7,1.24,'Bunker')
        oval(a,d,2.3,1.4,'Putting')


park_trees,median_trees,golf_trees=[],[],[]


def promenade(p,median):
    # Slice across the principal axis. Follow the widest interior span
    # and break at gaps, so jogs in irregular park boundaries survive.
    arr=np.asarray(p)
    center=arr.mean(axis=0)
    axis=np.linalg.eigh(np.cov(arr.T))[1][:,1]
    basis=np.array([axis,[-axis[1],axis[0]]])
    local=((arr-center)@basis.T).tolist()
    low,_,high,_=bounds(local)
    if high-low<9:
        return
    walk=[]
    def finish():
        if len(walk)>1:
            ribbon(walk,.54 if median else .42,'Walk')
            other.line(walk,.54)
        walk.clear()
    for t in np.arange(low+1.6,high-1,1.55 if median else 2.4):
        hits=[]
        for i,(x,y) in enumerate(local):
            u,v=local[i-1]
            if (x<t)!=(u<t):
                hits.append(y+(v-y)*(t-x)/(u-x))
        hits.sort()
        a,b=max(zip(hits[::2],hits[1::2]),key=lambda ab:ab[1]-ab[0],default=(0,0))
        if b-a<1.2:
            finish()
            continue
        s=(a+b)/2
        if not median:
            s+=min(2.1,(b-a)*.13)*math.sin(t*.19)
        q=tuple((center+t*axis+s*basis[1]).tolist())
        if walk and (math.dist(walk[-1],q)>5 or not inside(*move(q,unit(q,walk[-1]),math.dist(q,walk[-1])*.5),p)):
            finish()
        walk.append(q)
        if median:
            for side in (-1,1):
                median_trees.append(move(q,basis[1],side*min(1.78,(b-a)*.32)))
    finish()


def landscape():
    waterways()
    campestre()
    # Overture may return a named and an unnamed copy of one park.
    # Hazard polygons also duplicate the water layer at different sampling rates.
    lakes={tuple(round(v,1) for v in bounds(points(f))) for f in FEATURES['water'] if f['t']=='poly'}
    seen=set()
    for f in sorted(FEATURES['parks'],key=lambda f:not f['n']):
        p=points(f)
        key=frozenset(p)
        if key in seen or len(p)<3:
            continue
        seen.add(key)
        if f['c']=='water_hazard' and tuple(round(v,1) for v in bounds(p)) in lakes:
            continue
        x,z,u,v=bounds(p)
        if x>=X1 or u<=X0 or z>=Z1 or v<=Z0:
            continue
        kind={'pitch':'Pitch','water_hazard':'Water_Pool','green':'Putting',
              'golf_course':'Park','driving_range':'Fairway'}.get(f['c'],
             {'education':'Campus','pedestrian':'Walk','agriculture':'Meadow',
              'managed':'Meadow'}.get(f['s'],'Park'))
        golf=f['n']=='Club Campestre'
        if f['c']=='golf_course' and not golf:
            # A practice green nested in the main boundary.
            kind='Putting'
        polygon(p,'Rough' if golf else kind)
        if kind in ('Pitch','Water_Pool','Putting','Walk'):
            other.register(p)
            continue
        if kind not in ('Park','Meadow'):
            continue
        cx,cz=(x+u)/2,(z+v)/2
        median=not f['n'] and ((-620<cx<-22 and abs(cz-(.32*cx-74))<8) or
            (-545<cz<-67 and abs(cx-np.interp(cz,[-545,-375,-290,-135,-67],
                                                [-277,-287,-292,-343,-356]))<9))
        if median or (kind=='Park' and not golf and f['n']):
            promenade(p,median)
        if median:
            continue
        area=abs(sum(a*p[i-1][1]-b*p[i-1][0] for i,(a,b) in enumerate(p)))/2
        if area<5:
            continue
        # Cap attempts in skinny polygons to avoid density bias in large parks.
        count=min(6000,round(area/(5 if golf else 7 if f['n'] else 17)))
        for _ in range(6*count):
            if count==0:
                break
            q=RNG.uniform(x,u),RNG.uniform(z,v)
            if inside(*q,p):
                (golf_trees if golf else park_trees).append(q)
                count-=1


def plant():
    trees=[]
    planted=Obstacles()
    sources=Counter()
    def add(x,z,source):
        x,z=round(float(x),2),round(float(z),2)
        if not X0+1<x<X1-1 or not Z0+1<z<Z1-1:
            return False
        if roads.hit(x,z) or buildings.hit(x,z) or other.hit(x,z) or planted.hit(x,z):
            return False
        y=ground(x,z)
        pine=source=='sierra' or RNG.random() < (.62 if y>44 else .24 if source=='golf' else .015)
        species=2 if pine else int(RNG.random()<.43)
        scale=round(RNG.uniform(.65,1.75) if pine else RNG.uniform(.72,1.41),2)
        trees.append([x,round(y,2),z,scale,species])
        planted.register([(x,z),(x,z)],max(1.42,1.42*scale))
        sources[source]+=1
        return True
    for source,candidates,limit in [('median',median_trees,1300),('golf',golf_trees,1300),
                                    ('park',park_trees,4900)]:
        RNG.shuffle(candidates)
        for x,z in candidates:
            add(x,z,source)
            if sources[source]>=limit:
                break
    # Sample neighbourhoods independently so outlying residential zones retain cover.
    zones=[[(x,z) for x,y,z in zone['polygonWorld3D']] for zone in ZONES]
    boxes=[bounds(p) for p in zones]
    groups=defaultdict(list)
    for x,z in street_trees:
        for i,(a,b,c,d) in enumerate(boxes):
            if a<x<c and b<z<d and inside(x,z,zones[i]):
                groups[i].append((x,z))
                break
    for group in groups.values():
        RNG.shuffle(group)
    assert len(groups)==15
    while len(trees)<17100 and any(groups.values()):
        for i in range(15):
            if groups[i]:
                add(*groups[i].pop(),'street')
    # Group stands around seed points on both the Sierra and Mitras ridges.
    for _ in range(15000):
        x=RNG.uniform(-2150,1080)
        z=RNG.uniform(180,1330) if RNG.random()<.87 else RNG.uniform(-1270,-700)
        if not 38<ground(x,z)<190:
            continue
        for _ in range(RNG.randint(9,49)):
            a,b=RNG.gauss(x,12),RNG.gauss(z,12)
            if 30<ground(a,b)<210 and math.hypot(ground(a+1,b)-ground(a,b),ground(a,b+1)-ground(a,b))<.68:
                add(a,b,'sierra')
            if len(trees)>=24000:
                break
        if len(trees)>=24000:
            break
    assert len(trees)==24000
    coverage=[sum(1 for x,y,z,_,_ in trees if a<x<c and b<z<d and inside(x,z,p))
              for p,(a,b,c,d) in zip(zones,boxes)]
    assert min(coverage)>0
    assert not any(buildings.hit(x,z) or roads.hit(x,z) for x,y,z,_,_ in trees)
    payload=json.dumps(dict(count=len(trees),trees=trees),separators=(',',':')).encode()
    assert len(payload)<=1800000
    MANIFEST.write_bytes(payload)
    print('Trees',len(payload),'bytes',sources,'species',Counter(t[-1] for t in trees),
          'per zone',coverage,'road/building hits 0',flush=True)


def make_ground():
    mesh=Surface()
    for j,row in enumerate(H):
        for i,h in enumerate(row):
            mesh.vertices.append((X0+i*DX,h,Z0+j*DZ))
            if i<NX-1 and j<NZ-1:
                k=j*NX+i
                mesh.indices.extend((k,k+NX,k+1,k+1,k+NX,k+NX+1))
    return {'Sierra_Limestone_Pine':mesh}


def texture_process():
    choices=[os.environ.get('GTA_TEXTURE_PYTHON')] if os.environ.get('GTA_TEXTURE_PYTHON') else [
        str(Path(folder)/'python3') for folder in os.get_exec_path() if (Path(folder)/'python3').is_file()]
    for python in dict.fromkeys(choices):
        if subprocess.run([python,'-B','-c','import numpy,PIL'],stderr=subprocess.DEVNULL).returncode==0:
            return subprocess.Popen([python,'-B',str(Path(__file__).resolve()),'--paint'],stdout=subprocess.PIPE)
    raise RuntimeError('Set GTA_TEXTURE_PYTHON to a Python 3 with numpy and Pillow')


DRACO='KHR_draco_mesh_compression'


def export(path,parts,budget,jpg=None):
    """Use Blender's bundled Draco encoder, avoiding a second Y-up conversion."""
    doc=dict(asset=dict(version='2.0',generator='San Pedro / Blender 5.2'),
             scene=0,scenes=[dict(nodes=[])],nodes=[],meshes=[],materials=[],bufferViews=[],
             accessors=[],extensionsUsed=[DRACO],extensionsRequired=[DRACO],
             extras=dict(metersPerUnit=5,origin=[GRID['originLat'],GRID['originLon']],
                         sources='San Pedro DEM / Overture Maps / OpenStreetMap contributors'))
    binary=bytearray()
    def view(raw):
        doc['bufferViews'].append(dict(buffer=0,byteOffset=len(binary),byteLength=len(raw)))
        binary.extend(raw)
        binary.extend(bytes(-len(binary)%4))
        return len(doc['bufferViews'])-1

    def accessor(values,kind,position=False):
        return gltf.Accessor(buffer_view=BinaryData(values.tobytes()),byte_offset=None,
            component_type=5125 if kind=='SCALAR' else 5126,count=len(values),extensions=None,
            extras=None,min=values.min(axis=0).tolist() if position else None,
            max=values.max(axis=0).tolist() if position else None,name=None,
            normalized=False,sparse=None,type=kind)

    def store(a):
        desc=dict(componentType=a.component_type,type=a.type,count=a.count)
        if a.min is not None:
            desc.update(min=a.min,max=a.max)
        doc['accessors'].append(desc)
        return len(doc['accessors'])-1

    if jpg:
        doc['images']=[dict(mimeType='image/jpeg',bufferView=view(jpg))]
        doc['textures']=[dict(source=0,sampler=0)]
        doc['samplers']=[dict(wrapS=33071,wrapT=33071)]
    nodes=[]
    dz,dx=np.gradient(np.asarray(H),DZ,DX)
    for index,(name,mesh) in enumerate(parts.items()):
        color=np.frombuffer(bytes.fromhex(palette[name]),np.uint8)/255
        rgb=np.where(color>.04045,((color+.055)/1.055)**2.4,color/12.92)
        pbr=dict(baseColorFactor=[*rgb.tolist(),1],metallicFactor=0,roughnessFactor=.31 if name=='Water_Pool' else .88)
        if jpg:
            pbr['baseColorTexture']=dict(index=0)
        doc['materials'].append(dict(name=name,doubleSided=False,pbrMetallicRoughness=pbr))
        pos=np.asarray(mesh.vertices,dtype='<f4')
        i=np.clip(np.rint((pos[:,0]-X0)/DX).astype(int),0,NX-1)
        j=np.clip(np.rint((pos[:,2]-Z0)/DZ).astype(int),0,NZ-1)
        normals=np.column_stack((-dx[j,i],np.ones(len(pos)),-dz[j,i])).astype('<f4')
        normals/=np.linalg.norm(normals,axis=1,keepdims=True)
        attrs=dict(POSITION=accessor(pos,'VEC3',True),NORMAL=accessor(normals,'VEC3'))
        if jpg:
            uv=np.column_stack([i/(NX-1),j/(NZ-1)]).astype('<f4')
            attrs['TEXCOORD_0']=accessor(uv,'VEC2')
        indices=accessor(np.asarray(mesh.indices,dtype='<u4'),'SCALAR')
        prim=gltf.MeshPrimitive(attrs,None,None,indices,index,4,None)
        model=gltf.Mesh(None,None,name,[prim],None)
        nodes.append(gltf.Node(None,[],None,None,None,model,name,None,None,None,None,None))
    settings={'log':logging.getLogger('Ground'),'gltf_draco_mesh_compression_level':9,
              'gltf_draco_position_quantization':21,'gltf_draco_normal_quantization':10,
              'gltf_draco_texcoord_quantization':16,'gltf_draco_color_quantization':8,
              'gltf_draco_generic_quantization':12}
    encode_scene_primitives([gltf.Scene(None,None,None,nodes)],settings)
    for i,node in enumerate(nodes):
        prim=node.mesh.primitives[0]
        ext=prim.extensions[DRACO]
        ext['bufferView']=view(ext['bufferView'].data)
        desc=dict(attributes={k:store(v) for k,v in prim.attributes.items()},
                  indices=store(prim.indices),material=i,extensions={DRACO:ext})
        doc['meshes'].append(dict(name=node.name,primitives=[desc]))
        doc['nodes'].append(dict(name=node.name,mesh=i))
        doc['scenes'][0]['nodes'].append(i)
    doc['buffers']=[dict(byteLength=len(binary))]
    meta=json.dumps(doc,separators=(',',':')).encode()
    meta+=b' '*(-len(meta)%4)
    glb=struct.pack('<4sIII4s',b'glTF',2,len(meta)+len(binary)+28,len(meta),b'JSON')
    glb+=meta+struct.pack('<I4s',len(binary),b'BIN\0')+binary
    print(path.name,len(glb),'bytes',len(nodes),'Draco primitives',flush=True)
    assert len(glb)<=budget
    path.write_bytes(glb)


def decode(path):
    before=set(bpy.data.objects)
    assert bpy.ops.import_scene.gltf(filepath=str(path),import_pack_images=True)=={'FINISHED'}
    objects=[obj for obj in bpy.data.objects if obj not in before and obj.type=='MESH']
    assert len(objects)==(1 if path==TERRAIN else len(layers))
    vertices,triangles=0,0
    for obj in objects:
        mesh=obj.data
        vertices+=len(mesh.vertices)
        triangles+=len(mesh.polygons)
        xyz=np.empty((len(mesh.vertices),3),'f')
        mesh.vertices.foreach_get('co',xyz.ravel())
        assert np.isfinite(xyz).all()
        assert xyz[:,0].min()>=X0-.002 and xyz[:,0].max()<=X1+.002
        assert -xyz[:,1].max()>=Z0-.002 and -xyz[:,1].min()<=Z1+.002
        if path==TERRAIN:
            assert len(xyz)==NX*NZ and len(mesh.polygons)==2*(NX-1)*(NZ-1)
            assert np.allclose([xyz[:,0].min(),xyz[:,0].max(),-xyz[:,1].max(),-xyz[:,1].min()],
                               [X0,X1,Z0,Z1],atol=.003)
        else:
            name=mesh.materials[0].name
            if name in ('Residential','Street','Avenue'):
                from mathutils.bvhtree import BVHTree
                surface=BVHTree.FromPolygons(xyz.tolist(),[tuple(t.vertices) for t in mesh.polygons],all_triangles=True)
                hits=[(x,z) for x,y,z,_,_ in json.loads(MANIFEST.read_bytes())['trees']
                      if surface.ray_cast((x,-z,500),(0,0,-1))[0] is not None]
                print(name,'tree hits on decoded triangles',len(hits),flush=True)
                assert not hits,hits[:5]
            residual=np.array([float(y)-ground(float(x),-float(z)) for x,z,y in xyz])
            assert abs(residual-levels[name]).max()<.004,(name,residual.min(),residual.max())
    print('Reimport',path.name,vertices,'vertices',triangles,'triangles',flush=True)


def render(file,center,offset,width):
    scene=bpy.context.scene
    scene.render.engine='CYCLES'
    scene.cycles.samples=8
    scene.cycles.use_denoising=False
    scene.cycles.max_bounces=1
    scene.render.resolution_x=1920
    scene.render.resolution_y=1250
    scene.render.resolution_percentage=100
    scene.view_settings.view_transform='Standard'
    scene.world=bpy.data.worlds.new('Horizon')
    scene.world.node_tree.nodes.get('Background').inputs['Color'].default_value=(.46,.55,.60,1)
    scene.world.node_tree.nodes.get('Background').inputs['Strength'].default_value=.75
    bpy.ops.object.light_add(type='SUN',location=(0,0,1000))
    sun=bpy.context.object
    sun.data.energy=2.25
    sun.data.angle=.05
    sun.rotation_euler=Vector((.55,-.4,-.95)).to_track_quat('-Z','Y').to_euler()
    bpy.ops.object.camera_add(location=Vector(center)+Vector(offset))
    cam=bpy.context.object
    cam.data.type='ORTHO'
    cam.data.ortho_scale=width
    cam.data.clip_end=15000
    cam.rotation_euler=(-Vector(offset)).to_track_quat('-Z','Y').to_euler()
    scene.camera=cam
    scene.render.image_settings.file_format='PNG'
    scene.render.filepath=str(HERE/file)
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(sun,do_unlink=True)
    bpy.data.objects.remove(cam,do_unlink=True)


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    painter=texture_process()
    streets()
    landscape()
    plant()
    jpg=painter.communicate()[0]
    assert painter.returncode==0 and jpg[:2]==b'\xff\xd8'
    export(TERRAIN,make_ground(),6000000,jpg)
    export(STREETS,layers,5500000)
    decode(TERRAIN)
    render('preview_gta_terrain_2026.png',(-550,-450,100),(260,4800,3150),4190)
    decode(STREETS)
    render('preview_gta_roads_parks_2026.png',(-32,46,7),(-165,-600,1120),832)
    print('Verified terrain, roads, and planting manifest.',flush=True)


if __name__=='__main__':
    try:
        build()
    except Exception:
        import traceback
        traceback.print_exc()
        sys.stdout.flush()
        sys.stderr.flush()
        os._exit(1)  # Blender otherwise exits successfully on Python exceptions.
