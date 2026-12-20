"""Torre Árbol penthouse, photo-informed study of EB-XL0394.

Run with Blender 5 in background mode. Shared tooling and regenerating every
apartment are documented in build_apartment_cutaways.py. All measurements in
metres. The furnished plan is illustrative, including the separate club study.
"""
from math import pi
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from apartment_fittings import Interior


def penthouse():
    a = Interior('torre-arbol-penthouse', 30, 687.18, 151.98, 'Marquina', 'Walnut', 3.36)
    l, r, b, f = a.left, a.right, a.back, a.facade
    a.shell(-5.36, back_glass=17.49, pergola=True)

    # Private wing. Separate the bedroom thresholds from the central passage.
    for z1, z2 in [(b,-6.38),(-5.16,-2.23),(-1.06,.35),(1.62,f)]:
        a.divider(-5.36,z1,z2)
    a.door(-5.36,-1.64,-pi/2,1.17)
    a.door(-5.36,.985,-pi/2,1.27)
    for x in [l,-10.15]:
        a.wall(x,x+3.45,-5.16)
        a.door(x+4.04,-5.16,width=1.18)
        a.bed(x+2.19,b+.11,1.69,accent='Taupe')
        a.wardrobe(x+1.77,-5.27,3.25,pi)
    a.divider(-10.15,b,-5.15)
    a.wall(l,-7.25,.35)
    a.divider(-10.16,-5.15,-2.55)
    a.divider(-10.16,-1.34,.35)
    a.door(-10.16,-1.945,-pi/2,1.21)
    a.vanity(-11.94,-5,2.73)
    a.bath(-13.96,-1.94,-pi/2)
    a.wardrobe(-7.93,-5.01,3.93,open_shelves=True)
    a.wardrobe(-8.77,.23,2.55,pi)
    a.bed(-11.19,.5,2.29,accent='Taupe',hero=True)
    a.cove(-10.43,3.26,7.29,4.29)
    a.plant(-14.16,5.5,1.93)
    a.curtain(-14.17,f-.25,1.26)
    a.curtain(-6.21,f-.25,1.21)
    a.media(-5.5,3.82,3.22,-pi/2)

    # Facing elevator doors, oak-clad portals and the glazed end of the lobby.
    for x, side in [(-2.48,1),(2.42,-1)]:
        a.divider(x,b,-7.28,'Espresso')
        with a.local(x+side*.12,-9.07,pi/2*side):
            a.box(0,0,0,2.086,.131,2.81,'Anodized')
            for dx in (-.398,.398):
                a.box(dx,.087,.005,.783,.048,2.59,'Titanium')
            a.box(0,.084,2.65,.266,.022,.036,'Cove')
            a.box(1.21,.03,1.21,.113,.051,.214,'Brass')
    a.wall(-2.48,5.04,-5.93,'Plaster')
    a.cove(-.02,-8.5,3.18,4.46)
    a.art(-5.23,-3.64,1.63,1.35,.96,pi/2)
    a.plant(-4.64,-4.81,1.37)
    a.kitchen(1.26,-5.84,7.18,5.25,upper='Lacquer',wall='Quartz',pendant=False)
    a.cove(1.26,-3.62,6.85,3.84)
    a.dining(10.26,-2.16,3.84,mat='Espresso',seat='Boucle')
    a.lounge(5.12,1.88,4.33,mat='Boucle',accent='Taupe')
    a.cove(6.01,2.57,8.14,4.38)
    a.lounge(-1.71,3.62,2.72,angle=pi/2,mat='Taupe',accent='Ink',chaise=False)
    for x, z in [(6.31,-4.6),(11.95,4.71)]:
        a.cylinder(x,z,0,.295,a.height,'Travertine',32)
        a.contact(x,z,.5,.5,.7,.35)
    a.curtain(13.93,f-.23,1.5)
    a.plant(13.8,4.82,2.24)
    a.curtain(-4.45,f-.23,1.28)
    a.plant(12.93,-4.82,1.9)
    a.lounge(7.79,8.28,3.52,mat='Taupe',accent='Velvet',chaise=False)
    a.dining(-6.74,8.98,2.17,mat='Travertine',circular=True,lit=False)
    # A distinct club vignette for the shared amenity photos, never a claimed
    # private room. Its glass wall makes the change of programme legible.
    a.wall(5,11.13,-5.93,'Espresso')
    a.wall(12.51,r,-5.93)
    a.shelving(4.82,-8.9,3.94,2.84,pi/2,bar=True)
    a.box(6.42,-8.91,.01,.82,3.58,1.03,'Oak',.037)
    a.box(6.42,-8.91,1.04,1.16,3.74,.083,'Travertine',.032)
    a.contact(6.42,-8.91,.82,3.58)
    for z in [-10,-8.9,-7.8]:
        a.chair(7.32,z,pi/2,'Ink',bar=True)
        a.pendant(6.45,z,2.23,.122)
    a.dining(11.66,-8.92,1.99,mat='Walnut',circular=True)

    a.stop('vestibulo',(0,-8.85),(-.14,-7.25),(.24,1.36,-11.28),[6,4])
    a.stop('cocina',(1.24,-3.23),(-2.63,-.14),(1.67,1.17,-3.68),[1])
    a.stop('sala',(6.25,2.82),(2.05,-.43),(7.54,1.12,3.44),[3,5])
    a.stop('terraza',(6.4,8.83),(3.15,8.52),(9.98,1.21,9.57),[2])
    a.stop('recamara',(-10.88,3.45),(-7.85,4.86),(-11.79,1.19,1.74),[7,8])
    a.stop('bano',(-12.62,-2.16),(-11.18,-.78),(-14.14,.951,-2.43),[9])
    a.stop('amenidades',(9.41,-8.85),(10.17,-7.07),(6.03,1.32,-9.27),[11,12,10])
    return a


if __name__ == '__main__':
    from build_apartment_cutaways import build
    build(['torre-arbol-penthouse'])
