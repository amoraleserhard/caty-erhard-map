"""Offline San Pedro ground layers. Run in Blender 5.2 with a Python 3
containing Pillow and NumPy on PATH (or set GTA_TEXTURE_PYTHON).
All geometry is built directly in Y-up metres / 5, then converted to Blender axes for export.
"""
import io
import json
import gzip
import tempfile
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


def satellite():
    """Project the complete DEM footprint to a north-up Google satellite plate."""
    from concurrent.futures import ThreadPoolExecutor
    import time
    import urllib.request
    from PIL import Image

    env = dict(line.split('=', 1) for line in (HERE.parent/'.env.local').read_text().splitlines()
               if '=' in line and not line.startswith('#'))
    key = env['VITE_GOOGLE_MAPS_API_KEY'].strip().strip('"')
    def request(path, body=None):
        req = urllib.request.Request('https://tile.googleapis.com/v1/'+path+'key='+key,
            data=body, headers={'Content-Type':'application/json','Referer':'http://127.0.0.1:5179/'})
        for retry in range(4):
            try:
                with urllib.request.urlopen(req, timeout=20) as response:
                    return response.read()
            except OSError as error:
                if retry == 3 or getattr(error, 'code', 500) in (400,401,403):
                    raise RuntimeError(f"Satellite request failed ({getattr(error,'code','network')})") from None
                time.sleep(2**retry)

    session = json.loads(request('createSession?',json.dumps(dict(
        mapType='satellite',language='es-MX',region='MX')).encode()))['session']
    size=256
    def pixel(x,z,zoom):
        lat = math.radians(GRID['originLat']-5*z/111132.92)
        lon = GRID['originLon']+5*x/(111412.84*math.cos(math.radians(GRID['originLat'])))
        scale = size*(2**zoom)
        return (lon+180)/360*scale, (1-math.asinh(math.tan(lat))/math.pi)*scale/2
    def mosaic(zoom,left,top,right,bottom):
        x0,y0 = pixel(X0+left*DX,Z0+top*DZ,zoom)
        x1,y1 = pixel(X0+right*DX,Z0+bottom*DZ,zoom)
        i0,j0 = math.floor(x0/size),math.floor(y0/size)
        nx,ny = math.ceil(x1/size)-i0,math.ceil(y1/size)-j0
        plate = Image.new('RGB',(nx*size,ny*size))
        def tile(ij):
            i,j = ij
            raw = request(f'2dtiles/{zoom}/{i+i0}/{j+j0}?session={session}&')
            image = Image.open(io.BytesIO(raw)).convert('RGB')
            assert image.size == (size,size)
            return image,(i*size,j*size)
        print('Google satellite',nx,ny,'tiles at z',zoom,flush=True)
        with ThreadPoolExecutor(max_workers=10) as pool:
            for image, xy in pool.map(tile, ((i,j) for i in range(nx) for j in range(ny))):
                plate.paste(image,xy)
        def crop(i,j,k,l):
            ax,ay=pixel(X0+i*DX,Z0+j*DZ,zoom)
            bx,by=pixel(X0+k*DX,Z0+l*DZ,zoom)
            box=(ax-i0*size,ay-j0*size,bx-i0*size,by-j0*size)
            width=round(4096*(U_COORD[k]-U_COORD[i]))
            height=round(2048*(V_COORD[l]-V_COORD[j]))
            return plate.resize((width,height),Image.Resampling.LANCZOS,box=box)
        return crop

    # Concentrate pixels around Campestre without splitting the DEM (the
    # runtime identifies it by the complete, shared rectangular vertex grid).
    atlas=Image.new('RGB',(4096,2048))
    overview=mosaic(15,0,0,NX-1,NZ-1)
    for i,k in zip(COLS,COLS[1:]):
        for j,l in zip(ROWS,ROWS[1:]):
            atlas.paste(overview(i,j,k,l),(round(U_COORD[i]*4096),round(V_COORD[j]*2048)))
    i,k=COLS[1:3]
    j,l=ROWS[2:4]
    focus=mosaic(16,i,j,k,l)(i,j,k,l)
    y,x=np.indices((focus.height,focus.width))
    border=np.minimum(np.minimum(x,focus.width-1-x),np.minimum(y,focus.height-1-y))
    mask=Image.fromarray(np.uint8(255*fade(border/28)))
    atlas.paste(focus,(round(U_COORD[i]*4096),round(V_COORD[j]*2048)),mask)
    return atlas


# Breakpoints coincide with DEM posts so UV interpolation remains exact.
COLS=[0,136,160,222]
ROWS=[0,14,64,86,129,200]
U_COORD=np.interp(np.arange(NX),COLS,[0,2256,3088,4096])/4096
V_COORD=np.interp(np.arange(NZ),ROWS,[0,110,690,1310,1792,2048])/2048


def fade(a):
    t=np.clip(a,0,1)
    return t*t*(3-2*t)


def mix(a,b,t):
    return a+(b-a)*t[...,None]


def save_image(path, data, budget=None):
    from PIL import Image
    image=Image.fromarray(np.uint8(np.clip(data,0,255)))
    for quality in ((80,70,60,52,48,44,40,36,32,28,20) if budget else (76,)):
        stream=io.BytesIO()
        image.save(stream,format='WEBP',quality=quality,method=5)
        if not budget or stream.tell()<=budget:
            break
    print(path.name, image.size, quality, stream.tell(),flush=True)
    path.write_bytes(stream.getvalue())


def terrain_maps(tmp):
    from PIL import Image, ImageFilter
    plate=satellite().filter(ImageFilter.UnsharpMask(radius=1.05,percent=45,threshold=4))
    rng=np.random.default_rng(20261216)
    w,h=2048,1024
    rows=np.interp((np.arange(h)+.5)/h,V_COORD,np.arange(NZ))
    cols=np.interp((np.arange(w)+.5)/w,U_COORD,np.arange(NX))
    def field(grid):
        # Sample the same world coordinates as the albedo at half resolution.
        i,j=cols.astype(int),rows.astype(int)
        x=grid[:,i]+(grid[:,i+1]-grid[:,i])*(cols-i).astype('f')
        return x[j]+(x[j+1]-x[j])*(rows-j).astype('f')[:,None]
    dem=np.array(H,'f')
    elev=field(dem)
    gz,gx=[field(v) for v in np.gradient(dem,DZ,DX)]
    grade=np.hypot(gz,gx)
    def noise(scale):
        return np.asarray(Image.fromarray(rng.standard_normal((h//scale,w//scale),dtype='f')).resize(
            (w,h),Image.Resampling.BICUBIC))
    a,b,c,d=[noise(s) for s in (27,9,3,1)]
    forest=fade((elev-35+3*a+2*b)/47)*fade(.24+grade*2.4+(elev-45)/90)
    strata=np.sin(.89*elev+.023*np.arange(w,dtype='f')+2.1*b+.57*c)
    cliff=fade((grade-.48+.096*a+.076*b+.04*c+.04*strata)/.41)
    # Residual relief in the local TBN frame. The mesh normals already
    # contain the low-frequency DEM gradient. U is east, Blender V north.
    relief=elev+forest*((.34*b+.26*c+.116*d)*(1-cliff)+cliff*(.95*b+.61*c+.52*strata+.19*d))
    rz,rx=np.gradient(relief,rows*DZ,cols*DX)
    tx=(gx-rx)/np.sqrt(1+gx*gx)
    # N=(-gx,1,-gz), T=(1,gx,0), B=N cross T; project (-rx,1,-rz).
    ty=(rz*(1+gx*gx)-gz*(1+gx*rx))/np.sqrt((1+gx*gx)*(1+grade**2))
    tz=(1+gx*rx+gz*rz)/np.sqrt(1+grade**2)
    local=np.stack((tx,ty,tz),axis=2)
    local/=np.linalg.norm(local,axis=2,keepdims=True)
    local=mix(np.array([0,0,1],'f'),local,forest)
    save_image(tmp/'Sierra-normal.webp',127.5+127.5*local,205000)
    rough=.79+forest*(.13-.16*cliff+.024*b+.015*c)
    save_image(tmp/'Sierra-rough.webp',255*rough,38000)
    pine=mix(np.array([39,64,49],'f'),np.array([104,122,73],'f'),fade(.54+.26*a+.19*b))
    limestone=np.array([182,174,153],'f')+(10*a+10*b+12*strata)[...,None]
    rock=mix(pine,limestone,cliff)+(7*c+4*d)[...,None]
    def up(arr):
        return np.asarray(Image.fromarray(arr).resize(plate.size,Image.Resampling.BICUBIC),dtype='f')
    mountain=up(np.uint8(np.clip(rock,0,255)))
    alpha=up(forest*(.33+.31*cliff))
    rgb=np.asarray(plate,dtype='f')
    # Lift tree shadows without turning sunlit rooftops white.
    rgb=rgb*.91+np.array([17,17,14],dtype='f')
    save_image(tmp/'Sierra-color.webp',mix(rgb,mountain,alpha),1670000)


def surface_maps(tmp):
    """Periodic value noise and finite differences share texels across each edge."""
    from PIL import Image
    rng=np.random.default_rng(4881)
    def noise(n):
        tile=np.pad(rng.standard_normal((n,n),dtype='f'),2,mode='wrap')
        return np.asarray(Image.fromarray(tile).resize((512,512),Image.Resampling.BICUBIC,
                                                      box=(2,2,n+2,n+2)))
    y,x=np.mgrid[:512,:512].astype('f')/512
    large,small,grain,dust=[noise(n) for n in (9,46,175,512)]
    def maps(name,rgb,relief,rough):
        dx,dy=[np.roll(relief,1,k)-np.roll(relief,-1,k) for k in (1,0)]
        vec=np.stack((dx,-dy,np.ones_like(dx)),axis=-1)
        vec/=np.linalg.norm(vec,axis=2,keepdims=True)
        save_image(tmp/(name+'-color.webp'),rgb)
        save_image(tmp/(name+'-normal.webp'),127.5+127.5*vec)
        save_image(tmp/(name+'-rough.webp'),255*rough)
    wear=np.exp(-((np.abs(np.mod(2*x,1)-.5)-.235)/.105)**2)
    grit=2*large+2*small+3*grain+4*dust
    asphalt=np.array([64,67,70],'f')+(grit-5*wear)[...,None]
    maps('Asphalt',asphalt*1.2,.038*grain+.019*dust,np.clip(.76-.19*wear+.012*small,.55,.78))
    stripe=(np.abs(x-.5)<.018)&(np.abs(y-.5)<.215)
    asphalt[stripe]=np.array([241,239,223],'f')+grit[stripe,None]
    save_image(tmp/'Stripe-color.webp',asphalt)
    turf=np.array([100,154,79],'f')+(5*large+4*small+5*grain+4*dust)[...,None]
    maps('Grass',turf,.045*grain+.023*dust,.91+.015*small+.018*large)
    cut=np.tanh(11*np.sin(8*math.pi*y))
    save_image(tmp/'Mown-color.webp',turf+cut[...,None]*np.array([11,13,7],'f'))
    # Staggered rectangular travertine slabs with recessed joints and pores.
    def joint(v):
        return np.minimum(v%1,1-v%1)
    gap=fade((.044-np.minimum(joint(8*y),2*joint(4*x+.5*(np.floor(8*y)%2))))/.034)
    pores=np.maximum(grain-1,0)
    stone=np.array([211,200,175],'f')+(3*large+2*small+2*dust-43*gap-7*pores)[...,None]
    maps('Stone',stone,-.24*gap-.025*pores+.012*dust,.69+.13*gap+.025*large)
    sand=np.array([236,218,180],'f')+(4*large+3*grain+5*dust)[...,None]
    maps('Sand',sand,.018*grain+.03*dust,.87+.018*large)


if __name__=='__main__' and '--paint' in sys.argv:
    tmp=Path(sys.argv[-1])
    surface_maps(tmp)
    if '--roads-only' not in sys.argv:
        terrain_maps(tmp)
    sys.exit(0)


import bpy
from mathutils import Vector, geometry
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
        self.uv=[]

    def face(self,ring,name):
        ids=[]
        for x,z,*uv in ring:
            key=(round(x,5),round(z,5),*map(lambda v:round(v,5),uv))
            idx=self.ids.get(key)
            if idx is None:
                idx=len(self.vertices)
                self.ids[key]=idx
                self.vertices.append((x,ground(x,z)+levels[name],z))
                if uv:
                    self.uv.append(uv)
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
            q=tuple(u+(v-u)*t for u,v in zip(a,b))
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
            for part in split(cell,[(x-X0)/DX+(z-Z0)/DZ-i-j-1 for x,z,*_ in cell]):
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
    v=0.
    for k,((a,b),(c,d)) in enumerate(zip(joins,joins[1:])):
        if name in ('Avenue','Street','Residential','Curb'):
            # Clip the UVs together with the road. Both kerbs and wheel
            # tracks follow the bends; reset only at a whole tile boundary.
            span=math.dist(p[k],p[k+1])/(2.65 if name=='Avenue' else width)
            if v+span>24:
                v%=1
            end=v+span
            drape([(*a,0.,v),(*b,1.,v),(*d,1.,end),(*c,0.,end)],name)
            v=end
        else:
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


def simplify(points,tolerance=.12):
    # Keep deviations below the decoder's position step (1.05 m).
    if len(points)<3:
        return points
    d,i=max((distance_sq(*q,points[0],points[-1]),k) for k,q in enumerate(points[1:-1],1))
    if d<tolerance**2 and points[0]!=points[-1]:
        return [points[0],points[-1]]
    return simplify(points[:i+1],tolerance)[:-1]+simplify(points[i:],tolerance)


def streets():
    counts=Counter()
    for f in FEATURES['roads']:
        p=points(f)
        centerline=simplify(p)
        c,n=f['c'],f['n'].lower()
        if c in ('motorway','trunk','primary') or any(key in n for key in avenues):
            kind='Avenue'
            w={'motorway':3.6,'trunk':3.0,'primary':2.65}.get(c,2.45)
            ribbon(centerline,w+.58,'Curb',.1)
            # Bake Stripe into the avenue tile. A 14-bit city-wide position
            # step is ~1.05 m: standalone paint triangles otherwise collapse.
        elif c in ('secondary','tertiary'):
            kind,w='Street',2.0 if c=='secondary' else 1.65
        else:
            kind,w='Residential',1.10
        counts[kind]+=1
        ribbon(centerline,w,kind,w*.27)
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
    """Replay the original planting against the survey, never write the manifest."""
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
    assert json.loads(payload)==json.loads(MANIFEST.read_bytes()), 'Planting differs from the preserved tree survey'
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


GLTFPACK=Path(os.getenv('GLTFPACK',
    '/Users/atina/.t3/userdata/providers/antigravity/ac0a3dfd6dddb20962cecff6ee5fe65e19d3923be20e52c5ab52ff877f7e4c32/'
    'antigravity-acp/brain/105b27d1-2b43-4c6e-9c93-99509145a201/scratch/bin/gltfpack'))


def texture_process(tmp):
    choices=[os.environ.get('GTA_TEXTURE_PYTHON')] if os.environ.get('GTA_TEXTURE_PYTHON') else [
        str(Path(folder)/'python3') for folder in os.get_exec_path() if (Path(folder)/'python3').is_file()]
    for python in dict.fromkeys(choices):
        if subprocess.run([python,'-B','-c','import numpy,PIL'],stderr=subprocess.DEVNULL).returncode==0:
            args=['--roads-only'] if '--roads-only' in sys.argv else []
            return subprocess.Popen([python,'-B',str(Path(__file__).resolve()),'--paint',*args,str(tmp)])
    raise RuntimeError('Set GTA_TEXTURE_PYTHON to a Python 3 with numpy and Pillow')


# Reuse packed maps, varying linear multipliers rather than shipping duplicates.
SURFACES={
    'Sierra_Limestone_Pine':('Sierra',1), 'Avenue':('Asphalt',1),
    'Street':('Asphalt',.8), 'Residential':('Asphalt',1),
    'Curb':('Stone',1), 'Walk':('Stone',1), 'Bunker':('Sand',1),
    'Park':('Grass',.5), 'Rough':('Grass',.38), 'Fairway':('Grass',.71),
    'Putting':('Grass',1), 'Pitch':('Grass',.63), 'Meadow':('Grass',.68),
}


def material(tmp,name):
    mat=bpy.data.materials.new(name)
    mat.use_backface_culling=True
    nodes=mat.node_tree.nodes
    link=mat.node_tree.links.new
    bsdf=nodes.get('Principled BSDF')
    if name not in SURFACES:
        color=np.frombuffer(bytes.fromhex(palette[name]),np.uint8)/255
        rgb=np.where(color>.04045,((color+.055)/1.055)**2.4,color/12.92)
        bsdf.inputs['Base Color'].default_value=(*rgb,1.)
        bsdf.inputs['Roughness'].default_value=.31 if name=='Water_Pool' else .88
        return mat
    family,factor=SURFACES[name]
    def tex(channel):
        key={'Avenue':'Stripe','Fairway':'Mown'}.get(name,family) if channel=='color' else family
        node=nodes.new('ShaderNodeTexImage')
        node.image=bpy.data.images.load(str(tmp/f'{key}-{channel}.webp'),check_existing=True)
        if family=='Sierra':
            node.extension='EXTEND'
        if channel!='color':
            node.image.colorspace_settings.name='Non-Color'
        return node.outputs['Color']
    color=tex('color')
    if factor!=1:
        tint=nodes.new('ShaderNodeMix')
        tint.data_type='RGBA'
        tint.blend_type='MULTIPLY'
        tint.inputs[0].default_value=1
        tint.inputs[7].default_value=(factor,factor,factor,1.)
        link(color,tint.inputs[6])
        color=tint.outputs[2]
    link(color,bsdf.inputs['Base Color'])
    separate=nodes.new('ShaderNodeSeparateColor')
    link(tex('rough'),separate.inputs[0])
    link(separate.outputs['Green'],bsdf.inputs['Roughness'])
    bump=nodes.new('ShaderNodeNormalMap')
    link(tex('normal'),bump.inputs['Color'])
    link(bump.outputs['Normal'],bsdf.inputs['Normal'])
    return mat


def build_object(tmp,name,part):
    pos=np.asarray(part.vertices,dtype='f')
    mesh=bpy.data.meshes.new(name)
    xyz=np.column_stack((pos[:,0],-pos[:,2],pos[:,1]))
    faces=np.asarray(part.indices,dtype=np.int32).reshape(-1,3)
    mesh.from_pydata(xyz.tolist(),[],faces.tolist(),shade_flat=False)
    mesh.update()
    # Shared DEM normals suppress tiny creases along clipped slivers.
    gz,gx=np.gradient(np.asarray(H),DZ,DX)
    i=np.clip(np.rint((pos[:,0]-X0)/DX).astype(int),0,NX-1)
    j=np.clip(np.rint((pos[:,2]-Z0)/DZ).astype(int),0,NZ-1)
    normals=np.column_stack((-gx[j,i],gz[j,i],np.ones(len(i))))
    normals/=np.linalg.norm(normals,axis=1,keepdims=True)
    mesh.normals_split_custom_set_from_vertices(normals.tolist())
    mesh.materials.append(material(tmp,name))
    if name in SURFACES:
        if name=='Sierra_Limestone_Pine':
            uv=np.column_stack((np.tile(U_COORD,NZ),np.repeat(V_COORD,NX)))
        elif part.uv:
            uv=np.asarray(part.uv)
            step=[64,32] if name=='Avenue' else [32,8]
            uv=np.round(uv*step)/step
        else:
            period={'Fairway':20,'Walk':1.6,'Bunker':3,'Putting':4}.get(name,9)
            uv=pos[:,[0,2]]/period
        uv[:,1]=1-uv[:,1]
        layer=mesh.uv_layers.new()
        layer.data.foreach_set('uv',np.ascontiguousarray(uv[faces.ravel()],dtype='f').ravel())
    obj=bpy.data.objects.new(name,mesh)
    bpy.context.collection.objects.link(obj)
    obj.visible_shadow=name=='Sierra_Limestone_Pine'
    obj['metersPerUnit']=GRID['metersPerUnit']
    obj['sources']='Google Maps satellite / San Pedro DEM' if name=='Sierra_Limestone_Pine' else 'Overture Maps / OpenStreetMap contributors'
    obj.select_set(True)


def export(tmp,path,parts):
    bpy.ops.object.select_all(action='DESELECT')
    for name,part in parts.items():
        build_object(tmp,name,part)
    raw=tmp/('raw-'+path.name)
    output=tmp/path.name
    result=bpy.ops.export_scene.gltf(filepath=str(raw),export_format='GLB',use_selection=True,
        export_yup=True,export_draco_mesh_compression_enable=False,export_image_format='WEBP',
        export_image_quality=80,export_normals=True,export_texcoords=True,
        export_materials='EXPORT',export_extras=True)
    assert result=={'FINISHED'}
    subprocess.run([str(GLTFPACK),'-i',str(raw),'-o',str(output),
                    '-cc','-kn','-km','-ke','-vp','14','-vt','12','-vn','8'],check=True)
    data=output.read_bytes()
    doc=json.loads(data[20:20+int.from_bytes(data[12:16],'little')])
    sizes=len(data),len(gzip.compress(data,compresslevel=6))
    print(path.name,'raw/gzip',sizes,'images',sum(doc['bufferViews'][im['bufferView']]['byteLength']
        for im in doc['images']),len(doc['images']),doc['extensionsUsed'],flush=True)
    assert {'EXT_meshopt_compression','EXT_texture_webp'}<=set(doc['extensionsUsed'])
    assert all(im['mimeType']=='image/webp' for im in doc['images'])
    assert {m['name'] for m in doc['materials']}==set(parts)
    for mat in doc['materials']:
        if mat['name'] in SURFACES:
            pbr=mat['pbrMetallicRoughness']
            assert 'normalTexture' in mat and 'metallicRoughnessTexture' in pbr and 'baseColorTexture' in pbr,mat
            factor=pbr.get('baseColorFactor',[1])[0]
            assert abs(factor-SURFACES[mat['name']][1])<1e-4,(mat['name'],factor)
    return sizes


def render(file,center,offset,width):
    scene=bpy.context.scene
    scene.render.engine='CYCLES'
    scene.cycles.samples=4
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
    with tempfile.TemporaryDirectory() as folder:
        tmp=Path(folder)
        painter=texture_process(tmp)
        streets()
        landscape()
        plant()
        if painter.wait():
            raise RuntimeError('Texture generation failed')
        if '--roads-only' not in sys.argv:
            terrain=export(tmp,TERRAIN,make_ground())
            render('preview_gta_terrain_2026.png',(-540,-470,100),(340,4800,3280),3850)
        roads=export(tmp,STREETS,layers)
        if '--roads-only' in sys.argv:
            return
        render('preview_gta_roads_parks_2026.png',(73,-25,7),(-210,-800,810),395)
        assert terrain[0]<=3000000 and terrain[1]<=2200000
        assert roads[0]<=2500000 and roads[1]<=1600000 and roads[1]+terrain[1]<=3500000
        for path in (TERRAIN,STREETS):
            path.write_bytes((tmp/path.name).read_bytes())


if __name__=='__main__':
    try:
        build()
    except Exception:
        import traceback
        traceback.print_exc()
        sys.stdout.flush()
        sys.stderr.flush()
        os._exit(1)  # Blender otherwise exits successfully on Python exceptions.
