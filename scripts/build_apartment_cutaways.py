"""Build the nine photo-informed apartment studies and their camera metadata.

Dependencies: Blender 5.2, cwebp and gltfpack 1.3 (or set GLTFPACK).
    blender -b --factory-startup --python-exit-code 1 -P scripts/build_apartment_cutaways.py
Append "-- --textures" to regenerate common surfaces or "-- <listing-id>" to
build one model. All coordinate data and GLBs come from the same floor plans.
"""
from math import pi
from pathlib import Path
import json
import sys

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0,str(ROOT/'scripts'))
from apartment_finishes import FINISHES, generate_textures
from apartment_fittings import Interior
from build_torre_arbol_penthouse_3d import penthouse


def build(args):
    if '--textures' in args or not (FINISHES/'marble.webp').exists():
        generate_textures()
    path = ROOT/'src/data/apartmentPlans.json'
    plans = json.loads(path.read_text()) if path.exists() else {}
    ids = [s for s in args if not s.startswith('--')]
    for factory in FACTORIES:
        a = factory()
        if ids and a.name not in ids:
            continue
        photo_ids = [photo for room in a.rooms.values() for photo in room['photos']]
        expected = [int(p.stem) for p in (ROOT/'public/assets/listings'/a.name).glob('*.webp')]
        assert sorted(photo_ids)==sorted(expected), (a.name,photo_ids,expected)
        plans[a.name] = a.export()
    assert all(i in plans for i in ids)
    path.write_text(json.dumps(plans, ensure_ascii=False, indent=2)+'\n')


def dana_suite():
    # Compact hotel-like suite. Pale stone shower, paired corner panes,
    # one-wall kitchen and fluted media partition (photos 01–05).
    a = Interior('torre-dana-47', 7.4, 47, stone='Limestone', wood='Walnut', height=2.78)
    l, r, b, f = a.left, a.right, a.back, a.facade
    a.shell(-.28, left_solid=True)
    a.divider(-.28,b,-1.95)
    a.divider(-.28,-.86,1.69)
    a.door(-.28,2.254,-pi/2,1.128)
    a.wall(l,-1.86,-.78)
    a.door(-1.254,-.78,width=1.212)
    a.vanity(-2.87,b+.101,1.29)
    a.shower(-1.251,b+.111)
    a.bed(-2.34,-.666,1.65,accent='Taupe')
    a.curtain(-3.32,f-.146,.443)
    a.box(-.739,1.136,.004,.476,1.276,.732,'Oak',.012)
    a.box(-.739,1.136,.738,.551,1.312,.065,'Quartz')
    a.lamp(-.72,.68,.816,.475)
    a.kitchen(1.746,b+.12,3.63,0,upper='Anthracite',stone='Travertine',wall='Verde')
    a.media(3.601,.168,2.312,-pi/2)
    a.sofa(.407,.914,2.224,pi/2,'Boucle','Cognac',False)
    a.box(1.392,.886,.002,1.724,2.463,.028,'Wool')
    a.box(1.812,.706,.045,.544,1.13,.336,'Walnut',.045)
    a.styling(1.746,.719,.381)
    a.contact(1.784,.706,.54,1.13)
    a.plant(3.106,2.572,1.5)
    a.curtain(.1,f-.144,.595)
    a.cove(1.721,.44,3.137,4)
    a.stop('recamara',(-2.21,1.21),(-1.081,2.383),(-2.41,1.02,.104),[1,3])
    a.stop('bano',(-2.28,-1.95),(-2.561,-1.494),(-2.29,1.22,-3.24),[2])
    a.stop('cocina',(1.873,-2.43),(1.951,-.617),(1.313,1.26,-2.935),[4])
    a.stop('sala',(1.971,.78),(1.913,2.421),(.946,.93,.361),[5,6])
    return a


def dana_family():
    a = Interior('torre-dana-caty',13.6,136,8.7,wood='Walnut',height=2.9)
    l, r, b, f = a.left, a.right, a.back, a.facade
    a.shell(-1.48)
    a.divider(-1.48,b,-1.596)
    a.divider(-1.48,-.268,f)
    a.door(-1.48,-.932,-pi/2,1.328)
    a.wall(l,-2.84,-.25)
    a.door(-2.166,-.25,width=1.348)
    a.bed(-4.53,-.139,1.918,accent='Cobalt',hero=True)
    a.wardrobe(-1.69,1.91,2.553,-pi/2)
    a.curtain(-6.228,f-.186,.843)
    a.bed(-5.539,b+.161,1.338,accent='Taupe')
    a.bed(-3.192,b+.161,1.318,accent='Taupe')
    a.wardrobe(-4.664,-.378,3.863,pi)
    a.divider(1.876,b,-1.838)
    a.wall(-1.48,.551,-1.49)
    a.door(1.185,-1.49,width=1.26)
    a.bed(.046,b+.111,1.414,accent='Ink')
    a.kitchen(4.262,b+.114,4.523,0,upper='Anthracite',stone='Verde',wall='Travertine')
    a.dining(3.745,-1.696,2.217,mat='Verde',seat='Boucle')
    a.lounge(1.284,1.524,2.915,pi/2,mat='Boucle',accent='Taupe')
    a.media(6.62,1.654,2.318,-pi/2)
    a.curtain(-.906,f-.215,.793)
    a.curtain(5.992,f-.215,1.047)
    a.cove(2.59,1.673,6.61,4)
    for z in (.48,1.36,2.24):
        a.art(-1.382,z,.627,.813,1.128,pi/2)
    a.stop('sala',(1.62,2.056),(4.965,.449),(.397,1.098,2.108),[1,5,6])
    a.stop('comedor',(3.86,-2.194),(1.657,-.696),(4.393,1.081,-2.827),[2])
    a.stop('doble',(-4.19,-2.68),(-2.464,-1.785),(-4.746,1.08,-3.241),[3])
    a.stop('recamara',(-4.34,1.824),(-3.31,3.385),(-4.859,1.12,.871),[4])
    return a


def suites(a, split, *, bath=False, closet=False, hero_tone='Taupe'):
    """Private wing with recessed suite entries and a glazed end wall."""
    l, b, f = a.left, a.back, a.facade
    w, d = split-l, f-b
    z = b+d*.421
    mid = l+w*.5
    hall = 1.334
    for start,end in [(b,z-.72),(z+hall+.42,f)]:
        a.divider(split,start,end)
    for x in (l,mid):
        span = w/2
        a.wall(x,x+span-1.127,z)
        a.door(x+span-.565,z,width=1.13)
        a.bed(x+span*.475,b+.113,min(1.794,span-.95),accent='Taupe' if x==l else 'Ink')
        if z-b > 3.93:
            a.wardrobe(x+span*.34,z-.121,span-.135-1.127,pi)
    a.divider(mid,b,z)
    start = z+hall
    a.wall(l,split-1.29,start)
    a.door(split-.645,start,width=1.29)
    bx = l+w*.321
    a.bed(bx,start+.119,min(2.082,w*.292),accent=hero_tone,hero=True)
    a.curtain(l+.737,f-.196,1.261)
    a.curtain(split-.65,f-.196,1.087)
    if f-start > 5.1:
        a.plant(l+.806,f-.903,1.979)
    if bath or closet:
        wall = l+w*.609
        a.divider(wall,start,start+1.9)
        a.divider(wall,start+3.07,f)
        a.door(wall,start+2.485,-pi/2,1.17)
        if closet:
            a.wardrobe(split-.106,(start+f)/2,f-start-.354,-pi/2,open_shelves=True)
            a.wardrobe((wall+split)*.5,start+.11,split-wall-.256,open_shelves=True)
        if bath:
            a.vanity(split-.12,start+1.41,min(2.11,f-start-1.1),-pi/2)
            if f-start>4.67:
                a.bath((wall+split)*.5,f-.766)
    else:
        a.wardrobe(split-.154,(start+f)*.5+.54,f-start-1.451,-pi/2)
    a.cove(bx,(start+f)/2,min(w*.477,4.51),f-start-.94)
    return bx, start


def nube_garden():
    a = Interior('torre-la-nube-venta',21.6,443.51,151.38,'Parquet','Oak',3.12)
    b, f, r = a.back, a.facade, a.right
    a.shell(-2.52,garden=True)
    suites(a,-2.52,bath=True,hero_tone='Ink')
    a.kitchen(4.003,b+.103,8.822,4.177,wall='Travertine')
    a.wall(-2.52,6.01,-5.97)
    a.art(.208,-5.841,3.138,1.746,.834)
    a.lounge(1.117,-1.573,3.627,mat='Boucle',accent='Cognac',chaise=False)
    a.chair(3.583,.189,.97,'Ink')
    a.chair(3.691,-.581,.96,'Ink')
    a.plant(-1.127,1.891,2.57)
    a.plant(9.811,2.03,2.261)
    a.dining(7.541,.157,2.141,mat='Espresso',seat='Ink',circular=True)
    a.shelving(4.566,-5.858,2.246)
    a.curtain(r-.922,f-.253,1.417)
    a.curtain(4.89,f-.253,1.208)
    a.cove(1.832,-1.046,6.166,6.191)
    a.cove(7.93,-1.198,4.065,6.49)
    a.lounge(5.41,6.471,3.127,mat='Ink',accent='Taupe',chaise=False)
    a.dining(-4.831,6.741,2.75,mat='Walnut',seat='Velvet',lit=False)
    for x in (-8.776,-1.837,8.444):
        a.plant(x,8.963,2.425)
    a.stop('terraza',(-4.821,6.66),(-1.214,5.051),(-6.913,1.29,7.892),[1])
    a.stop('sala',(1.03,-.539),(4.75,1.979),(.372,1.03,-1.914),[2,3])
    a.stop('comedor',(7.637,.049),(5.315,-2.482),(7.798,1.074,.579),[4,6])
    a.stop('jardin',(5.62,6.847),(9.184,7.513),(4.57,1.016,6.863),[5])
    return a


def nube_rental():
    a = Interior('torre-la-nube-renta',15.8,175.22,9.49,'Limestone','Oak',3.03)
    a.shell(-.43)
    bx, start = suites(a,-.43)
    a.kitchen(3.769,a.back+.119,6.896,3.678,upper='Lacquer',wall='Quartz')
    a.dining(5.66,-.603,1.789,mat='Travertine',circular=True)
    a.lounge(2.248,2.558,3.081,pi/2,mat='Boucle',accent='Cobalt',chaise=False)
    a.media(7.762,2.811,3.085,-pi/2)
    a.curtain(.322,a.facade-.224,1.056)
    a.plant(6.693,4.118,1.885)
    a.cove(3.788,2.528,6.936,3.801)
    a.cove(3.811,-3.292,6.101,2.73)
    a.stop('sala',(2.671,2.657),(1.264,.143),(3.351,1.089,3.966),[1,2])
    a.stop('recamara',(bx,start+1.98),(-3.392,3.839),(bx,1.068,start+1.032),[3,4])
    a.stop('cocina',(3.698,-3.21),(.732,-.667),(4.487,1.19,-3.88),[5,6])
    return a


def dahlia():
    a = Interior('torre-dahlia',17.4,222.82,10.89,'Marquina','Espresso',3.09)
    l,b,f = a.left,a.back,a.facade
    a.shell(-.85)
    # A dressing gallery separates the primary suite and the vanity.
    a.divider(-.85,b,-2.351)
    a.divider(-.85,-1.176,f)
    a.wall(l,-5.83,-1.973)
    a.wall(-4.683,-2.112,-1.973)
    a.divider(-4.851,b,-1.973)
    a.bed(-6.756,b+.14,1.725,accent='Ink',hero=True)
    a.bed(-2.907,b+.14,1.666,accent='Ink')
    a.wall(l,-4.122,-.668)
    a.wall(-2.923,-.85,-.668)
    a.divider(-4.081,-.667,1.467)
    a.divider(-4.081,2.692,f)
    a.wall(-4.081,-2.647,2.719)
    a.vanity(-2.55,-.571,2.625)
    a.wardrobe(-.984,3.179,4.827,-pi/2,open_shelves=True)
    a.wardrobe(-3.974,4.245,2.743,pi/2,open_shelves=True)
    a.bed(-6.427,-.54,2.081,accent='Ink',hero=True)
    a.cove(-6.364,2.3,3.528,5.31)
    a.curtain(-8.147,f-.184,.79)
    a.plant(-5.02,4.783,1.42)
    a.kitchen(2.998,b+.115,6.751,3.739,upper='Walnut')
    a.cove(3.275,-4.186,6.718,3.14)
    a.lounge(2.407,3.252,3.006,-pi/2,'Boucle','Cognac',False)
    a.media(-.742,2.457,4.837,pi/2,library=True)
    a.curtain(3.17,f-.248,1.108)
    a.dining(6.459,2.324,2.027,mat='Verde',seat='Taupe',circular=True)
    a.cove(4.139,2.663,7.101,4.267)
    a.shelving(7.78,-4.761,1.473,2.804,pi,bar=True)
    a.box(7.822,-2.619,.023,1.551,.639,1.042,'Travertine',.031)
    a.box(7.822,-2.619,1.065,1.627,.801,.074,'Verde',.031)
    a.chair(7.387,-1.896,bar=True)
    a.chair(8.176,-1.896,bar=True)
    a.plant(7.579,4.535,1.881)
    a.stop('sala',(1.647,2.498),(3.431,-.493),(.61,1.106,2.513),[1,2])
    a.stop('comedor',(6.371,2.31),(4.763,4.694),(6.868,1.233,1.379),[3])
    a.stop('bar',(7.566,-2.817),(6.469,-.443),(7.732,1.351,-3.796),[4])
    a.stop('cocina',(2.831,-3.886),(.16,-1.216),(3.813,1.18,-4.599),[5])
    a.stop('recamara',(-6.284,1.706),(-5.569,3.673),(-6.816,1.151,.875),[6])
    a.stop('bano',(-2.309,.403),(-3.001,1.663),(-2.356,1.317,-.413),[7])
    a.stop('vestidor',(-2.317,4.169),(-2.371,3.943),(-1.444,1.4,5.051),[8,9,12])
    a.stop('visitas',(-6.63,-4.26),(-5.63,-2.805),(-6.788,1.124,-5.415),[10,11])
    return a


def ventum():
    a = Interior('punto-central-ventum',25.6,430,66.56,'Parquet','Walnut',3.23)
    b,f = a.back,a.facade
    a.shell(-2.96,back_glass=7.926)
    bx,start = suites(a,-2.96,closet=True)
    a.kitchen(.955,b+.12,7.177,4.374,wall='Quartz',pendant=False)
    a.cove(.95,-5.811,6.462,3.813)
    a.wall(4.872,9.601,-2.601,'Walnut')
    a.divider(4.88,b,-2.601)
    a.shelving(5.026,-5.486,4.905,2.723,pi/2,bar=True)
    a.lounge(8.921,-5.482,3.134,pi/2,'Taupe','Cognac',False)
    a.dining(8.876,1.244,3.38,mat='Walnut',seat='Taupe')
    a.lounge(1.371,2.733,4.141,angle=pi,mat='Boucle',accent='Velvet')
    a.cove(2.401,2.134,8.491,5.711)
    a.curtain(-2.041,f-.236,1.324)
    a.curtain(11.88,f-.236,1.393)
    a.art(7.212,-2.506,2.446,1.494,.878)
    a.plant(11.531,3.696,2.241)
    a.plant(-1.867,4.71,1.724)
    a.chair(7.514,6.761,pi,'Boucle')
    a.chair(8.437,6.761,pi,'Boucle')
    a.stop('sala',(1.42,2.591),(-1.651,-.761),(3.396,1.091,3.318),[7])
    a.stop('cocina',(.841,-5.974),(-1.994,-2.407),(1.311,1.091,-5.983),[8])
    a.stop('recamara',(bx,start+2),(-7.983,4.316),(bx,1.136,start+1.021),[9])
    a.stop('vestidor',(-4.614,2.184),(-5.41,4.337),(-4.267,1.217,1.118),[11,10])
    a.stop('terraza',(5.71,6.993),(4.647,7.124),(11.31,1.18,8.571),[12,1])
    a.stop('club',(8.661,-5.47),(11.926,-3.445),(7.825,1.114,-5.712),[3,2,4,5,6])
    return a


def punto_sale():
    a = Interior('punto-central-430-venta',25,430,78.5,'Verde','Walnut',3.28)
    b,f = a.back,a.facade
    a.shell(-2.991,pergola=True)
    suites(a,-2.991,bath=True,hero_tone='Velvet')
    a.kitchen(4.615,b+.108,10.369,5.959,upper='Espresso',stone='Verde',wall='Travertine')
    a.cove(4.69,b+2.301,9.632,3.375)
    a.flutes(3.248,-3.117,0,9.477,3.222,'Walnut')
    a.art(3.039,-3,2.373,1.317,.984)
    a.lounge(7.466,1.001,4.763,mat='Boucle',accent='Velvet',chaise=False)
    a.dining(.655,1.91,2.984,mat='Verde',seat='Velvet')
    a.cove(4.141,1.079,11.706,5.941)
    a.curtain(11.324,f-.238,1.78)
    a.curtain(-2.141,f-.238,1.218)
    a.plant(10.586,-1.513,2.585)
    a.plant(-1.314,4.301,1.881)
    a.sofa(5.988,6.647,3.571,0,'Taupe','Velvet',False)
    a.chair(8.37,6.937,pi/2,'Velvet')
    a.stop('sala',(6.846,1.863),(3.101,3.97),(7.578,1.171,1.215),[1])
    a.stop('cocina',(4.595,-6.055),(1.757,-3.906),(5.247,1.164,-6.855),[4])
    a.stop('comedor',(.462,1.79),(3.141,-1.167),(.055,1.095,2.482),[5,6])
    a.stop('terraza',(5.617,7.075),(1.667,7.302),(8.257,1.221,8.298),[2,3])
    return a


def punto_courtyard():
    a = Interior('punto-central-218',17,218,32.43,'Limestone','Walnut',2.98)
    b,f = a.back,a.facade
    a.shell(-1.521)
    a.wall(-8.5,-2.763,-1.03)
    a.door(-2.116,-1.03,width=1.294)
    a.divider(-1.521,b,-2.136)
    a.divider(-1.521,-.871,f)
    a.door(-1.521,-1.503,-pi/2,1.265)
    a.bed(-6.104,-.921,1.997,accent='Ochre')
    a.wardrobe(-1.685,1.853,3.712,-pi/2)
    a.curtain(-7.769,f-.162,.987)
    a.bed(-6.423,b+.124,1.877,accent='Taupe')
    a.divider(-4.216,b,-2.259)
    a.vanity(-2.891,b+.134,1.964)
    a.shower(-4.01,-1.946,pi/2)
    a.kitchen(3.046,b+.118,7.15,3.707,upper='Walnut',pendant=False)
    a.media(1.483,-1.297,4.953)
    a.art(4.995,-1.29,1.71,1.367,.796)
    a.lounge(1.877,2.622,3.292,pi,'Taupe','Ink',False)
    a.dining(6.507,1.632,2.546,angle=pi/2,mat='Walnut',seat='Ink')
    a.cove(3.443,1.552,7.986,4.434)
    a.plant(7.737,-1.763,1.985)
    a.curtain(7.785,f-.204,1.082)
    a.curtain(-.65,f-.204,.943)
    a.chair(5.724,5.246,pi,'Boucle')
    a.chair(6.511,5.246,pi,'Boucle')
    a.stop('sala',(1.903,1.797),(-.587,2.449),(2.474,1.003,-.051),[1,6])
    a.stop('terraza',(3.763,5.477),(1.273,5.486),(7.497,1.151,7.171),[2,3])
    a.stop('recamara',(-5.815,1.811),(-3.607,3.1),(-6.31,1.036,.478),[4])
    a.stop('comedor',(6.422,1.301),(4.532,-.329),(6.975,1.023,2.692),[5])
    return a


FACTORIES = [penthouse, dana_family, dana_suite, nube_garden, nube_rental, dahlia,
             ventum, punto_sale, punto_courtyard]

if __name__ == '__main__':
    build(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])
