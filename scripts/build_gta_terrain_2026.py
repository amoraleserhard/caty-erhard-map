"""Offline San Pedro ground layers. Run in Blender 5.2 with a Python 3
containing Pillow and NumPy on PATH (or set GTA_TEXTURE_PYTHON).
GTA_NODE_DIR points at a Node workspace with @gltf-transform/{core,extensions,
functions} 4.5.1 and meshoptimizer 1.3.0. Set GLTFPACK to gltfpack 0.22.
An optional GTA_MAP_DIR reuses this script's baked WebPs and basin.npy.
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


def satellite(tmp):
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
            height=round(3072*(V_COORD[l]-V_COORD[j]))
            return plate.resize((width,height),Image.Resampling.LANCZOS,box=box)
        return crop

    # Include the real Monterrey basin and the long folds beyond La M.
    # z11 Terrarium gives ~70 m posts. Only the exterior uses these heights.
    cx,cz=(X0+X1)/2,(Z0+Z1)/2
    for zoom,name in [(13,'basin'),(11,'heights')]:
        x0,y0=pixel(cx-5700,cz-5700,zoom)
        x1,y1=pixel(cx+5700,cz+5700,zoom)
        i0,j0=math.floor(x0/256),math.floor(y0/256)
        nx,ny=math.ceil(x1/256)-i0,math.ceil(y1/256)-j0
        image=Image.new('RGB',(nx*256,ny*256))
        def fetch(q):
            i,j=q
            if name=='heights':
                url=f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{zoom}/{i+i0}/{j+j0}.png'
                with urllib.request.urlopen(url,timeout=30) as f:
                    raw=f.read()
            else:
                raw=request(f'2dtiles/{zoom}/{i+i0}/{j+j0}?session={session}&')
            return Image.open(io.BytesIO(raw)).convert('RGB'),(i*256,j*256)
        with ThreadPoolExecutor(max_workers=8) as pool:
            for tile,xy in pool.map(fetch,((i,j) for j in range(ny) for i in range(nx))):
                image.paste(tile,xy)
        image.save(tmp/(name+'.png'))
        (tmp/(name+'.json')).write_text(json.dumps([x0-i0*256,y0-j0*256,x1-x0,y1-y0]))


    atlas=Image.new('RGB',(4096,3072))
    overview=mosaic(15,0,0,NX-1,NZ-1)
    # One continuous high-zoom mosaic for the inhabited valley. The same
    # breakpoints in both plates keep the transition registered to the DEM.
    focus=mosaic(16,COLS[1],ROWS[1],COLS[-2],ROWS[3])
    for i,k in zip(COLS,COLS[1:]):
        for j,l in zip(ROWS,ROWS[1:]):
            xy=(round(U_COORD[i]*4096),round(V_COORD[j]*3072))
            atlas.paste(overview(i,j,k,l),xy)
            if COLS[1]<=i<COLS[-2] and ROWS[1]<=j<ROWS[3]:
                tile=focus(i,j,k,l)
                y,x=np.ogrid[:tile.height,:tile.width]
                x=x+xy[0]
                y=y+xy[1]
                border=np.minimum(np.minimum(x-U_COORD[COLS[1]]*4096,U_COORD[COLS[-2]]*4096-x),
                                  np.minimum(y-V_COORD[ROWS[1]]*3072,V_COORD[ROWS[3]]*3072-y))
                atlas.paste(tile,xy,Image.fromarray(np.uint8(255*fade(border/30))))
    return atlas


# Breakpoints coincide with DEM posts so UV interpolation remains exact.
COLS=[0,27,93,180,222]
ROWS=[0,44,60,96,119,169,200]
U_COORD=np.interp(np.arange(NX),COLS,[0,215,1310,3650,4096])/4096
V_COORD=np.interp(np.arange(NZ),ROWS,[0,345,626,1598,1968,2840,3072])/3072


def fade(a):
    t=np.clip(a,0,1)
    return t*t*(3-2*t)


def mix(a,b,t):
    return a+(b-a)*t[...,None]


def save_image(path, data, budget=None):
    from PIL import Image
    image=Image.fromarray(np.uint8(np.clip(data,0,255)))
    if not budget and path.name not in ('Stripe-color.webp','Trim-color.webp','Mown-color.webp'):
        image=image.resize((256,256),Image.Resampling.LANCZOS)
    lo,hi=10,84
    while lo<=hi:
        quality=(lo+hi)//2 if budget else 75
        stream=io.BytesIO()
        image.save(stream,format='WEBP',quality=quality,method=4)
        if not budget or stream.tell()<=budget or quality==10:
            best=quality,stream.getvalue()
            if not budget:
                break
            lo=quality+1
        else:
            hi=quality-1
    print(path.name,image.size,best[0],len(best[1]),flush=True)
    path.write_bytes(best[1])


def terrain_maps(tmp):
    from PIL import Image, ImageFilter
    source=os.getenv('GTA_ATLAS')
    if source:
        plate=Image.open(source)
        for key in ['basin','heights']:
            for ext in ['png','json']:
                file=Path(source).with_name(key+'.'+ext)
                if file.parent!=tmp:
                    (tmp/file.name).write_bytes(file.read_bytes())
    else:
        plate=satellite(tmp)
    assert plate.size==(4096,3072)
    plate=plate.filter(ImageFilter.UnsharpMask(radius=1.15,percent=62,threshold=5))
    rng=np.random.default_rng(20261216)
    w,h=2048,1536
    rows=np.interp((np.arange(h)+.5)/h,V_COORD,np.arange(NZ))
    cols=np.interp((np.arange(w)+.5)/w,U_COORD,np.arange(NX))
    def field(grid):
        i,j=cols.astype(int),rows.astype(int)
        x=grid[:,i]+(grid[:,i+1]-grid[:,i])*(cols-i).astype('f')
        return x[j]+(x[j+1]-x[j])*(rows-j).astype('f')[:,None]
    dem=np.array(H,'f')
    elev=field(dem)
    gz,gx=[field(v) for v in np.gradient(dem,DZ,DX)]
    # Include one-sided grades on knife edges, where central differences cancel.
    grade=np.hypot(gz,gx)
    steep=np.maximum(grade,field(np.maximum.reduce([
        np.abs(dem-np.roll(dem,s,k))/step for k,step in enumerate((DZ,DX)) for s in (-1,1)])))
    def noise(scale):
        return np.asarray(Image.fromarray(rng.standard_normal((h//scale,w//scale),dtype='f')).resize(
            (w,h),Image.Resampling.BICUBIC))
    a,b,c,d=[noise(s) for s in (30,10,3,1)]
    border=np.minimum(np.minimum(rows,NZ-1-rows)[:,None],np.minimum(cols,NX-1-cols))
    forest=np.maximum(fade((elev-30+4*a+2*b)/56),fade((steep-.21)/.235))*fade(border/11).astype('f')
    # Bedding follows a tilted world-space plane. As slope rises, elevation
    # replaces plan distance for detail, breaking up the stretched ortho image.
    east=(cols*DX).astype('f')
    north=(-rows[:,None]*DZ).astype('f')
    phase=elev+.081*east-.045*north+1.2*b+.35*c
    strata=.74*np.sin(phase*1.26)+.26*np.sin(phase*2.55+.7*b)
    cliff=fade((steep-.36+.072*a+.081*b+.046*c+.04*strata)/.43)
    fissure=np.minimum(0,c+.45*d+.32*strata)
    relief=elev+forest*((.41*b+.28*c+.17*d)*(1-cliff)+
                        cliff*(1.05*b+.71*c+.72*strata+.26*d+.32*fissure))
    rz,rx=np.gradient(relief,rows*DZ,cols*DX)
    tx=(gx-rx)/np.sqrt(1+gx*gx)
    ty=(rz*(1+gx*gx)-gz*(1+gx*rx))/np.sqrt((1+gx*gx)*(1+grade**2))
    tz=(1+gx*rx+gz*rz)/np.sqrt(1+grade**2)
    local=np.stack((tx,ty,tz),axis=2)
    local/=np.linalg.norm(local,axis=2,keepdims=True)
    local=mix(np.array([0,0,1],'f'),local,forest)
    save_image(tmp/'Sierra-normal.webp',127.5+127.5*local,170000)
    base=np.asarray(plate.resize((w,h)),dtype='f')
    grass=fade((base[:,:,1]-base[:,:,0]+2)/22)
    rough=.74+.09*grass+.026*b+forest*(.12-.17*cliff+.046*c+.04*strata)
    save_image(tmp/'Sierra-rough.webp',np.asarray(Image.fromarray(255*rough).resize((1024,768))),42500)
    pine=mix(np.array([28,51,42],'f'),np.array([97,117,70],'f'),fade(.49+.23*a+.22*b))
    limestone=np.array([175,166,145],'f')+(10*a+11*b+19*strata+14*fissure)[...,None]
    rock=mix(pine,limestone,cliff)+(9*c+7*d)[...,None]
    def up(arr):
        return np.asarray(Image.fromarray(arr).resize(plate.size,Image.Resampling.BICUBIC),dtype='f')
    mountain=up(np.uint8(np.clip(rock,0,255)))
    alpha=up(forest*(.46+.43*cliff))
    # Soft terrain concavity occlusion plus a short contact shadow at dark
    # crown/building edges. Preserve sunlit concrete and the valley's warm soil.
    blur=np.asarray(plate.resize((w,h)).filter(ImageFilter.GaussianBlur(2)),dtype='f')
    concavity=sum(np.roll(dem,s,k) for k in (0,1) for s in (-1,1))/4-dem
    ao=.092*fade(field(concavity)/7)+.073*fade((blur-base).mean(axis=2)/39)
    rgb=np.asarray(plate,dtype='f')*np.array([.98,.968,.93],'f')+np.array([9,10,9],'f')
    rgb=mix(rgb,mountain,alpha)*(1-up(ao)[...,None])
    # Fade microcontrast over the outermost posts to match the lower-zoom belt.
    blurred=up(np.asarray(plate.resize((1220,915))))
    rgb=mix(blurred,rgb,up(fade(border/10).astype('f')))
    save_image(tmp/'Sierra-color.webp',rgb,int(os.getenv('GTA_COLOR_BYTES','1810000')))
    paint_basin(tmp)


def paint_basin(tmp):
    from PIL import Image
    cx,cz=(X0+X1)/2,(Z0+Z1)/2
    def sample(name,x,z):
        data=np.asarray(Image.open(tmp/(name+'.png')))
        x0,y0,w,h=json.loads((tmp/(name+'.json')).read_text())
        u=x0+w*(.5+(x-cx)/11400)-.5
        v=y0+h*(.5+(z-cz)/11400)-.5
        i,j=u.astype(int),v.astype(int)
        def row(k):
            return mix(data[k,i].astype('f'),data[k,i+1].astype('f'),u-i)
        return mix(row(j),row(j+1),v-j)
    border=([(i,0) for i in range(NX-1)]+[(NX-1,j) for j in range(NZ-1)]
            +[(i,NZ-1) for i in range(NX-1,0,-1)]+[(0,NZ-1-j) for j in range(NZ-1)]+[(0,0)])
    px=np.array([X0+DX*i for i,j in border])-cx
    pz=np.array([Z0+DZ*j for i,j in border])-cz
    y=np.array([H[j][i] for i,j in border])
    rings=np.array([-2,0,*(np.linspace(.05,1,35)**1.72*3330),4000,5800,9300,16000,21500])
    def project(x,z,r):
        radius=np.hypot(x,z)
        # Ease the outer rectangular corners into circular rings.
        scale=1+(r+fade(r/3000)*(2050-radius))/radius
        return cx+x*scale,cz+z*scale
    r=rings[:,None]
    x,z=project(px,pz,r)
    rgb=sample('heights',*project(px,pz,np.minimum(3330,r)))
    dem=(rgb@np.array([256,1,1/256])-32768-GRID['baseElevM'])/5
    h=dem+(y-dem[1])*(1-fade(r/180))-fade((r-3300)/10000)*920
    h[0]=y-4
    assert np.max(np.hypot(np.diff(x[1]),np.diff(z[1])))<18
    np.save(tmp/'basin.npy',np.stack((x,h,z),axis=-1))
    t=np.linspace(0,len(border)-1,3072)
    r=np.interp(np.linspace(1,len(rings)-1,448),np.arange(len(rings)),rings)[:,None]
    x,z=project(np.interp(t,np.arange(len(border)),px),np.interp(t,np.arange(len(border)),pz),
                np.minimum(3330,r))
    color=sample('basin',x,z)*[.98,.968,.93]+[9,10,9]
    haze=fade(r/4200)
    save_image(tmp/'Basin-color.webp',mix(color,np.array([159,178,186]),haze),120000)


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
    asphalt=np.array([56,60,63],'f')+(grit-5*wear)[...,None]
    maps('Asphalt',asphalt*1.04,.038*grain+.019*dust,np.clip(.76-.19*wear+.012*small,.55,.78))
    stripe=((np.abs(x-.5)<.011)&(np.abs(y-.5)<.172)) | (np.abs(np.abs(x-.5)-.467)<.005)
    asphalt[stripe]=np.array([220,217,196],'f')+grit[stripe,None]
    save_image(tmp/'Stripe-color.webp',asphalt)
    # Clover patches, irrigation falloff and fine grass blades on two scales.
    turf=np.array([105,155,74],'f')+(9*large+4*small+4*grain+3*dust)[...,None]
    turf+=np.array([13,5,-4],'f')*noise(5)[...,None]
    maps('Grass',turf,.045*grain+.023*dust,.91+.015*small+.018*large)
    cut=np.tanh(11*np.sin(8*math.pi*(y+.035*np.sin(2*math.pi*x))))
    save_image(tmp/'Mown-color.webp',turf+cut[...,None]*np.array([12,15,7],'f'))
    # World-registered contact occlusion from actual Campestre trees. The
    # narrow fairway tips and pond banks need softer, darker rough alongside.
    from PIL import ImageDraw,ImageFilter
    occlusion=Image.new('L',(1024,1024))
    draw=ImageDraw.Draw(occlusion)
    for a,_,b,scale,_ in json.loads((OUT/'gta-trees-2026.json').read_bytes())['trees']:
        if 0<a<340 and -65<b<265:
            u,v=3*a,3*(b+65)
            r=4.3*scale
            draw.ellipse((u-r,v-r,u+r,v+r),fill=86)
    shade=np.asarray(occlusion.filter(ImageFilter.GaussianBlur(3.4)))/255
    coarse=noise(19)
    meadow=turf+coarse[...,None]*np.array([10,13,4],'f')
    rough=np.asarray(Image.fromarray(np.uint8(np.clip(meadow,0,255))).resize((1024,1024)))
    save_image(tmp/'Club-color.webp',rough*(1-shade[...,None]),64000)
    # Staggered rectangular travertine slabs with recessed joints and pores.
    def joint(v):
        return np.minimum(v%1,1-v%1)
    gap=fade((.044-np.minimum(joint(8*y),2*joint(4*x+.5*(np.floor(8*y)%2))))/.034)
    pores=np.maximum(grain-1,0)
    stone=np.array([211,200,175],'f')+(3*large+2*small+2*dust-43*gap-7*pores)[...,None]
    # Cut out the carriageway under the raised trim. Retaining the same
    # clipped quad topology avoids a second set of long, thin shoulder strips.
    curb=np.dstack((stone*.83,255*(np.abs(x-.5)>.407)))
    save_image(tmp/'Trim-color.webp',curb)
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
# Five metres per unit. Keep the pavement at 14 cm, shoulders at 18 cm.
levels = dict(Park=.006, Meadow=.004, Campus=.005, Walk=.019, Pitch=.009,
              Rough=.005, Fairway=.009, Putting=.013, Bunker=.015, Water_Pool=.017,
              Santa_Catarina_Gravel=.009, Riverbed=.006, Riparian=.003,
              Curb=.0345, Residential=.021, Street=.024, Avenue=.028, Berm=.011)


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


def simplify(points,tolerance=.135):
    # Keep the street centreline within 0.68 m of the source.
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
            # Bake the lane markings so narrow paint lines survive quantization.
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
    if kind=='Bunker':
        terrace(ring,center,kind,[(1,.066),(.84,.085),(.68,.025),(.46,.003)])
    else:
        polygon(ring,kind)
    other.register(ring,.6)


def terrace(ring,center,name,profile):
    # Contour strips follow both the local grade and the designed section.
    mesh=layers[name]
    last=None
    for scale,lift in profile:
        ids=[]
        for x,z in ring:
            x=center[0]+(x-center[0])*scale
            z=center[1]+(z-center[1])*scale
            ids.append(len(mesh.vertices))
            mesh.vertices.append((x,ground(x,z)+levels[name]+lift,z))
        if last:
            for i in range(len(ids)):
                mesh.indices.extend((last[i-1],ids[i-1],last[i],last[i],ids[i-1],ids[i]))
        last=ids
    mid=len(mesh.vertices)
    x,z=center
    mesh.vertices.append((x,ground(x,z)+levels[name]+profile[-1][1],z))
    for i in range(len(ids)):
        mesh.indices.extend((mid,ids[i],ids[i-1]))


def park_gardens():
    # Elliptical lawns and reflecting pools are design features, not survey
    # boundaries. Keep the existing tree positions and route around their trunks.
    trees=json.loads(MANIFEST.read_bytes())['trees']
    sites=[
        ('Parque Rufino Tamayo', (520,102), 36,14,.05),
        ('Parque El Capitán',(-190,-390),26,7,.59),
        ('Parque Mississippi',(-182,-174),14,5,1.87),
        ('Parque Bosques Del Valle',(-443,79),19,14,.32)]
    for name,(x,z),rx,rz,angle in sites:
        park=next(points(f) for f in FEATURES['parks'] if f['n']==name and inside(x,z,points(f)))
        trunks=[(a,b) for a,_,b,*_ in trees if abs(a-x)<50 and abs(b-z)<50]
        def xy(u,v):
            return (x+u*math.cos(angle)-v*math.sin(angle),z+v*math.cos(angle)+u*math.sin(angle))
        def loop(u,v,a,b):
            ring=[]
            for k in range(48):
                t=k*math.pi/24
                r=1+.074*math.sin(3*t)+.048*math.sin(5*t)
                ring.append(xy(u+a*r*math.cos(t),v+b*r*math.sin(t)))
            return ring
        path=loop(0,0,rx,rz)
        # Pull in the turns where the parcel necks down.
        for i,q in enumerate(path):
            while not inside(*q,park):
                q=move(q,unit(q,(x,z)),.45)
            path[i]=q
        ribbon(path+[path[0]],.63,'Walk')
        for u,v in [(-.55*rx,-.33*rz),(.49*rx,.37*rz),(.24*rx,-.51*rz)]:
            center=xy(u,v)
            edge=loop(u,v,rx*.235,rz*.26)
            if all(inside(*q,park) for q in edge):
                terrace(edge,center,'Berm',[(1,0),(.83,.1),(.66,.12),(.48,.25),(.33,.26)])
        # Largest clear pocket inside the loop, respecting existing footpaths.
        def score(q):
            if not inside(*q,park) or other.hit(*q):
                return -1
            return min((math.dist(q,t) for t in trunks),default=5)
        u,v=max(((a*rx,b*rz) for a in np.arange(-.65,.66,.07) for b in np.arange(-.56,.57,.08)),
                key=lambda q:score(xy(*q)))
        radius=min(rx*.24,rz*.45,score(xy(u,v))-.18)
        assert radius>.7,name
        pond=loop(u,v,radius,.74*radius)
        polygon(pond,'Water_Pool')
        ribbon(pond+[pond[0]],.22,'Walk')
        print(name,'pond',xy(u,v),'radius',round(radius,2),flush=True)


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


def basin(tmp):
    """Continue every perimeter post into a rounded horizon beyond camera far."""
    part=Surface()
    rings=np.load(tmp/'basin.npy')
    count=rings.shape[1]
    for k,row in enumerate(rings):
        part.vertices.extend(row)
        part.uv.extend(zip(np.linspace(0,1,count),[max(0,k-1)/(len(rings)-2)]*count))
        if k:
            for i in range(count-1):
                q=(k-1)*count+i
                part.indices.extend((q,q+1,q+count,q+1,q+count+1,q+count))
    return part


def ridge(tmp):
    """Split only high Sierra cells outside all inhabited zones and plantings."""
    mesh=Surface()
    cells=set()
    for j in range(117,174):
        for i in range(1,NX-2):
            h=[H[v][u] for v in (j,j+1) for u in (i,i+1)]
            if min(h)>211 and max(h)>224:
                cells.add((i,j))
    # Keep the original grid addressable for terrainHeight(). The packer
    # removes only the covered index triples after quantizing the full grid.
    (tmp/'crest.json').write_text(json.dumps(sorted(j*NX+i for i,j in cells)))
    n=3
    def vertex(a,b):
        if (a,b) in mesh.ids:
            return mesh.ids[a,b]
        i,j=a//n,b//n
        u,v=a/n,b/n
        x,z=X0+u*DX,Z0+v*DZ
        edge=(a%n==0 and ((i-1,j) not in cells or (i,j) not in cells) or
              b%n==0 and ((i,j-1) not in cells or (i,j) not in cells))
        y=ground(x,z)
        if not edge and (a%n or b%n):
            folded=math.sin(x*.158+z*.117+.52*math.sin(.071*z))
            y+=2.5*folded+1.65*math.cos(x*.39-z*.22)+1.25
        idx=len(mesh.vertices)
        mesh.ids[a,b]=idx
        mesh.vertices.append((x,y,z))
        mesh.uv.append((np.interp(u,np.arange(NX),U_COORD),np.interp(v,np.arange(NZ),V_COORD)))
        return idx
    for i,j in sorted(cells):
        # Leave external edges unsplit. A fan on boundary cells meets adjacent
        # posts exactly even after integer position quantization.
        sides=[(i,j-1),(i+1,j),(i,j+1),(i-1,j)]
        if not all(q in cells for q in sides):
            ring=[]
            for q,(x,z,dx,dz) in zip(sides,[(0,0,1,0),(n,0,0,1),(n,n,-1,0),(0,n,0,-1)]):
                for k in range(n if q in cells else 1):
                    ring.append(vertex(i*n+x+k*dx,j*n+z+k*dz))
            c=vertex(i*n+1,j*n+1)
            for k,b in enumerate(ring):
                mesh.indices.extend((c,b,ring[k-1]))
        else:
            for a in range(i*n,i*n+n):
                for b in range(j*n,j*n+n):
                    p,q,r,s=vertex(a,b),vertex(a,b+1),vertex(a+1,b),vertex(a+1,b+1)
                    mesh.indices.extend((p,q,r,r,q,s))
    return mesh


def make_ground(tmp):
    mesh=Surface()
    for j,row in enumerate(H):
        for i,h in enumerate(row):
            mesh.vertices.append((X0+i*DX,h,Z0+j*DZ))
            if i<NX-1 and j<NZ-1:
                k=j*NX+i
                mesh.indices.extend((k,k+NX,k+1,k+1,k+NX,k+NX+1))
    return {'Sierra_Limestone_Pine':mesh,'Chipinque':ridge(tmp)}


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
    'Sierra_Limestone_Pine':('Sierra',1), 'Chipinque':('Sierra',1), 'Basin':('Basin',1), 'Avenue':('Asphalt',1),
    'Street':('Asphalt',.8), 'Residential':('Asphalt',1),
    'Curb':('Stone',1), 'Walk':('Stone',1), 'Bunker':('Sand',1),
    'Berm':('Grass',.72), 'Park':('Grass',.55), 'Rough':('Grass',.35), 'Fairway':('Grass',.79),
    'Putting':('Grass',1.0), 'Pitch':('Grass',.63), 'Meadow':('Grass',.68),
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
        key={'Avenue':'Stripe','Curb':'Trim','Fairway':'Mown','Rough':'Club'}.get(name,family) if channel=='color' else family
        node=nodes.new('ShaderNodeTexImage')
        node.image=bpy.data.images.load(str(tmp/f'{key}-{channel}.webp'),check_existing=True)
        if family in ('Sierra','Basin'):
            node.extension='EXTEND'
        if channel!='color':
            node.image.colorspace_settings.name='Non-Color'
        if name=='Curb' and channel=='color':
            link(node.outputs['Alpha'],bsdf.inputs['Alpha'])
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
    if family=='Basin':
        bsdf.inputs['Roughness'].default_value=.88
        return mat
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
    if name not in ('Basin','Chipinque','Berm','Bunker'):
        mesh.normals_split_custom_set_from_vertices(normals.tolist())
    mesh.materials.append(material(tmp,name))
    if name in SURFACES:
        if name=='Sierra_Limestone_Pine':
            uv=np.column_stack((np.tile(U_COORD,NZ),np.repeat(V_COORD,NX)))
        elif name in ('Basin','Chipinque'):
            uv=np.asarray(part.uv)
        elif name=='Rough':
            uv=(pos[:,[0,2]]+[0,65])*3/1024
        elif part.uv:
            uv=np.asarray(part.uv)
            step=[64,32] if name=='Avenue' else [32,8]
            uv=np.round(uv*step)/step
        else:
            period={'Fairway':14,'Park':32,'Walk':1.6,'Bunker':3,'Putting':4}.get(name,9)
            uv=pos[:,[0,2]]/period
        uv[:,1]=1-uv[:,1]
        layer=mesh.uv_layers.new()
        layer.data.foreach_set('uv',np.ascontiguousarray(uv[faces.ravel()],dtype='f').ravel())
    obj=bpy.data.objects.new(name,mesh)
    bpy.context.collection.objects.link(obj)
    obj.visible_shadow=name in ('Sierra_Limestone_Pine','Chipinque','Basin')
    obj['metersPerUnit']=GRID['metersPerUnit']
    obj['sources']='Google Maps satellite / San Pedro DEM' if name in ('Sierra_Limestone_Pine','Chipinque') else 'Google Maps satellite / AWS Terrain Tiles (Terrarium)' if name=='Basin' else 'Overture Maps / OpenStreetMap contributors'
    obj.select_set(True)


def export_piece(tmp,parts,file,bits):
    bpy.ops.object.select_all(action='DESELECT')
    for name,part in parts.items():
        build_object(tmp,name,part)
    raw=tmp/'raw.glb'
    output=tmp/file
    result=bpy.ops.export_scene.gltf(filepath=str(raw),export_format='GLB',use_selection=True,
        export_yup=True,export_draco_mesh_compression_enable=False,export_image_format='WEBP',
        export_image_quality=80,export_normals=True,export_texcoords=True,
        export_materials='EXPORT',export_extras=True)
    assert result=={'FINISHED'}
    subprocess.run([str(GLTFPACK),'-i',str(raw),'-o',str(output),
                    '-cc','-kn','-km','-ke','-vp',str(bits),'-vt','12','-vn','8'],check=True)


# Use independent bounds for the skirt. Re-quantizing the city with a
# 40 km horizon would move every terrain post and invalidate the tree survey.
PACK=r"""
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS,EXTMeshoptCompression} from '@gltf-transform/extensions';
import {mergeDocuments,unpartition} from '@gltf-transform/functions';
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer';
import fs from 'node:fs';
await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready]);
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder});
const [tmp,target,grid,levelsJSON]=process.argv.slice(1);
const levels=JSON.parse(levelsJSON);
const doc=await io.read(tmp+'/packed.glb'), root=doc.getRoot();
const xyz=(a,m,i)=>a.getElement(i,[]).map((v,j)=>Math.fround(v*m[5*j]+m[12+j]));
function terrain(d){
    const node=d.getRoot().listNodes().find(n=>n.getName()==='Sierra_Limestone_Pine');
    const n=node.getMesh()?node:node.listChildren()[0];
    const p=n.getMesh().listPrimitives()[0], a=p.getAttribute('POSITION'), m=n.getWorldMatrix();
    const points=Array.from({length:a.getCount()},(_,i)=>xyz(a,m,i));
    const rows=points.slice().sort((a,b)=>a[2]-b[2]||a[0]-b[0]);
    if(rows.length!==223*201) throw Error('Missing DEM posts');
    return {points,rows,p};
}
if(!grid){
    const {points,p}=terrain(doc);
    const cells=new Set(JSON.parse(fs.readFileSync(tmp+'/crest.json','utf8')));
    const indices=p.getIndices(), arr=indices.getArray(), out=[];
    const key=points.map(([x,,z])=>Math.round((x+2500)*222/3900)+223*Math.round((z+1300)/17.5));
    for(let i=0;i<arr.length;i+=3){
        const a=key[arr[i]],b=key[arr[i+1]],c=key[arr[i+2]];
        const cell=Math.min(a%223,b%223,c%223)+223*Math.floor(Math.min(a,b,c)/223);
        if(!cells.has(cell)) out.push(arr[i],arr[i+1],arr[i+2]);
    }
    if(arr.length-out.length!==cells.size*6)throw Error('Incorrect crest coverage');
    indices.setArray(new arr.constructor(out));
    mergeDocuments(doc,await io.read(tmp+'/basin.glb'));
    const [main,outer]=root.listScenes();
    for(const n of outer.listChildren())main.addChild(n);
    outer.dispose();
    await doc.transform(unpartition());
}else{
    const {rows}=terrain(await io.read(grid));
    // Sample the decoded grid at the final, rounded street coordinates.
    function height(x,z){
        let i=Math.max(0,Math.min(221,Math.floor((x+2500)*222/3900)));
        let j=Math.max(0,Math.min(199,Math.floor((z+1300)/17.5)));
        if(i && x<rows[i][0])i--; else if(i<221 && x>rows[i+1][0])i++;
        if(j && z<rows[j*223][2])j--; else if(j<199 && z>rows[(j+1)*223][2])j++;
        const k=j*223+i, a=rows[k],b=rows[k+1],c=rows[k+223],d=rows[k+224];
        const u=(x-a[0])/(b[0]-a[0]),v=(z-a[2])/(c[2]-a[2]);
        return u+v<=1?a[1]*(1-u-v)+b[1]*u+c[1]*v:d[1]*(u+v-1)+b[1]*(1-v)+c[1]*(1-u);
    }
    // All cut vertices start on a DEM grid edge. Snap the rounded
    // carriageway back to that edge before interpolating its elevation.
    const step=3900/16383/4;
    function align(x,z){
        const u=(x+2500)*222/3900, v=(z+1300)/17.5;
        const i=Math.max(0,Math.min(221,Math.floor(u))),j=Math.max(0,Math.min(199,Math.floor(v)));
        const a=rows[j*223+i],b=rows[j*223+i+1],c=rows[(j+1)*223+i];
        const dx=b[0]-a[0],dz=c[2]-a[2];
        let s=Math.round((u-i)*dx/step), t=Math.round((v-j)*dz/step);
        if(Math.abs(u-Math.round(u))<.0032) s=Math.round((Math.round(u)-i)*dx/step);
        if(Math.abs(v-Math.round(v))<.0032) t=Math.round((Math.round(v)-j)*dz/step);
        if(Math.abs(u+v-i-j-1)<.0064){
            let best=Infinity;
            for(let k=Math.max(0,s-3);k<=Math.min(Math.round(dx/step),s+3);k++){
                const h=(1-k*step/dx)*dz/step;
                const d=Math.abs(h-Math.round(h))+.01*Math.abs(k-s);
                if(d<best){ best=d; t=Math.round(h); }
            }
            s=Math.round((1-t*step/dz)*dx/step);
        }
        return [Math.round((a[0]+2500)/step)+s,Math.round((a[2]+1300)/step)+t];
    }
    // Normalized USHORT positions preserve the authored offsets at runtime.
    // Allocate the full 16 bits to each layer's own vertical range.
    root.listMaterials().find(m=>m.getName()==='Curb').setAlphaMode('MASK').setAlphaCutoff(.5);
    const profiles=JSON.parse(fs.readFileSync(tmp+'/profiles.json','utf8'));
    for(const node of root.listNodes().filter(n=>n.getMesh())){
        const p=node.getMesh().listPrimitives()[0], name=p.getMaterial().getName();
        const a=p.getAttribute('POSITION'), m=node.getWorldMatrix(), normal=p.getAttribute('NORMAL');
        const data=a.getArray(), ys=[];
        const avenue=name==='Avenue'||name==='Curb';
        let min=Infinity,max=-Infinity;
        for(let i=0;i<a.getCount();i++){
            let [x,,z]=xyz(a,m,i);
            if(avenue){
                const [ix,iz]=align(x,z);
                data[i*3]=ix; data[i*3+2]=iz;
                x=ix*step-2500; z=iz*step-1300;
            }
            let lift=levels[name];
            if(profiles[name]){
                const key=Math.round(x)+','+Math.round(z);
                const candidates=profiles[name][key];
                let best=Infinity;
                for(const [u,v,h] of candidates){
                    const dist=(u-x)**2+(z-v)**2;
                    if(dist<best){best=dist; lift=levels[name]+h;}
                }
            }
            const y=height(x,z)+lift;
            ys.push(y); min=Math.min(min,y); max=Math.max(max,y);
        }
        const span=Math.max(122,max-min), scale=(avenue?step:node.getScale()[0])*65535;
        for(let i=0;i<a.getCount();i++){
            data[3*i+1]=Math.round(65535*(ys[i]-min)/span);
            const [x,y,z]=normal.getElement(i,[]), h=y*span/scale;
            const len=Math.hypot(x,h,z);
            normal.setElement(i,[x/len,h/len,z/len]);
        }
        a.setNormalized(true);
        const [x,,z]=node.getTranslation();
        node.setTranslation(avenue?[-2500,min,-1300]:[x,min,z]).setScale([scale,span,scale]);
    }
}
doc.createExtension(EXTMeshoptCompression).setRequired(true);
await io.write(target,doc);
"""


def pack(tmp,path,grid):
    profiles={}
    for name in ('Berm','Bunker'):
        if name not in layers:
            continue
        bins=defaultdict(list)
        for x,y,z in layers[name].vertices:
            for i in range(math.floor(x),math.floor(x)+2):
                for j in range(math.floor(z),math.floor(z)+2):
                    bins[f'{i},{j}'].append([x,z,y-ground(x,z)-levels[name]])
        profiles[name]=bins
    (tmp/'profiles.json').write_text(json.dumps(profiles))
    subprocess.run(['node','--input-type=module','-e',PACK,str(tmp),str(tmp/path.name),
                    str(grid) if grid else '',json.dumps(levels)],
                   cwd=os.getenv('GTA_NODE_DIR',HERE.parent),check=True)


def export(tmp,path,parts,grid=None):
    if not grid:
        export_piece(tmp,{'Basin':basin(tmp)},'basin.glb',16)
    export_piece(tmp,parts,'packed.glb',15 if grid else 14)
    pack(tmp,path,grid)
    output=tmp/path.name

    data=output.read_bytes()
    doc=json.loads(data[20:20+int.from_bytes(data[12:16],'little')])
    sizes=len(data),len(gzip.compress(data,compresslevel=6))
    print(path.name,'raw/gzip',sizes,'images',sum(doc['bufferViews'][im['bufferView']]['byteLength']
        for im in doc['images']),len(doc['images']),doc['extensionsUsed'],flush=True)
    assert {'EXT_meshopt_compression','EXT_texture_webp'}<=set(doc['extensionsUsed'])
    assert all(im['mimeType']=='image/webp' for im in doc['images'])
    assert {m['name'] for m in doc['materials']}==set(parts)|({'Basin'} if not grid else set())
    for mat in doc['materials']:
        if mat['name'] in SURFACES and mat['name']!='Basin':
            pbr=mat['pbrMetallicRoughness']
            assert 'normalTexture' in mat and 'metallicRoughnessTexture' in pbr and 'baseColorTexture' in pbr,mat
            factor=pbr.get('baseColorFactor',[1])[0]
            assert abs(factor-SURFACES[mat['name']][1])<1e-4,(mat['name'],factor)
    return sizes


def render(file,center,offset,width):
    scene=bpy.context.scene
    scene.render.engine='CYCLES'
    scene.cycles.samples=6
    scene.cycles.use_denoising=False
    scene.cycles.max_bounces=1
    scene.render.resolution_x=1920
    scene.render.resolution_y=1250
    scene.render.resolution_percentage=100
    scene.view_settings.view_transform='Standard'
    scene.world=bpy.data.worlds.new('Horizon')
    scene.world.node_tree.nodes.get('Background').inputs['Color'].default_value=(.52,.67,.8,1)
    scene.world.node_tree.nodes.get('Background').inputs['Strength'].default_value=.75
    bpy.ops.object.light_add(type='SUN',location=(0,0,1000))
    sun=bpy.context.object
    sun.data.energy=2.25
    sun.data.angle=.05
    sun.rotation_euler=Vector((.55,-.4,-.95)).to_track_quat('-Z','Y').to_euler()
    bpy.ops.object.camera_add(location=Vector(center)+Vector(offset))
    cam=bpy.context.object
    if 'terrain' in file:
        cam.data.type='PERSP'
        cam.data.lens=36*Vector(offset).length/width
    else:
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
        cache=os.environ.get('GTA_MAP_DIR')
        if cache:
            for f in Path(cache).glob('*.*'):
                if f.suffix in ('.webp','.npy'):
                    (tmp/f.name).write_bytes(f.read_bytes())
        painter=None if cache else texture_process(tmp)
        streets()
        landscape()
        plant()
        park_gardens()
        if painter and painter.wait():
            raise RuntimeError('Texture generation failed')
        if '--roads-only' not in sys.argv:
            terrain=export(tmp,TERRAIN,make_ground(tmp))
            render('preview_gta_terrain_2026.png',(-415,-20,45),(-660,1550,705),3020)
        roads=export(tmp,STREETS,layers,TERRAIN if '--roads-only' in sys.argv else tmp/TERRAIN.name)
        if '--roads-only' in sys.argv:
            return
        render('preview_gta_roads_2026.png',(185,-20,4),(320,-1100,1370),840)
        assert roads[1]+terrain[1]<=4500000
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
