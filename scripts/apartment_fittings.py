"""Architectural details and millwork for the nine cutaway models."""
from math import pi, tau, sin, cos, ceil

from apartment_geometry import Apartment


class Interior(Apartment):
    def shell(self, private, *, back_glass=0, pergola=False, garden=False, left_solid=False):
        l, r, b, f, front, h = self.left, self.right, self.back, self.facade, self.front, self.height
        # The reflective surface covers only the stone in the social wing.
        # Keep balcony pavers, bedroom timber and rugs outside this plane.
        gloss = {'Marquina': 1, 'Verde': .85, 'Limestone': .36}.get(self.stone, 0)
        self.polish = dict(x=(private+r)/2, z=(b+f)/2, width=r-private, depth=f-b, gloss=gloss)
        self.box(0, 0, -.42, self.w+.18, self.d+.18, .28, 'Travertine', .038)
        self.box(0, 0, -.14, self.w+.205, self.d+.205, .043, 'Brass')
        self.box(0, 0, -.097, self.w+.17, self.d+.17, .047, 'Anodized')
        self.box((l+private)/2, (b+f)/2, -.05, private-l, f-b, .05, 'Smoked')
        self.box((private+r)/2, (b+f)/2, -.05, r-private, f-b, .05, self.stone)
        # Solid lid, coffer, perimeter channel and lights share a lift pivot.
        with self.roof():
            self.box(0, (b+f)/2, h, self.w+.24, f-b+.24, .21, 'Ceiling', .041)
            self.box(0, (b+f)/2, h+.21, self.w+.19, f-b+.19, .065, 'Travertine')
            self.box(0, (b+f)/2, h+.275, self.w-.42, f-b-.42, .031, 'Paving')
            for z in (b+.16,f-.16):
                self.box(0,z,h-.085,self.w,.3,.09,'Ceiling')
                self.box(0,z+(.16 if z==b+.16 else -.16),h-.058,self.w-.55,.042,.04,'Cove')
            for x in (l+.16,r-.16):
                self.box(x,(b+f)/2,h-.085,.3,f-b-.6,.09,'Ceiling')
                self.box(x+(.16 if x==l+.16 else -.16),(b+f)/2,h-.058,.042,f-b-.55,.04,'Cove')
            nx, nz = ceil(self.w/2.67), ceil((f-b)/2.68)
            for i in range(nx):
                for j in range(nz):
                    x, z = l+(i+.5)*self.w/nx, b+(j+.5)*(f-b)/nz
                    self.cylinder(x,z,h-.017,.07,.018,'Anodized',12)
                    self.cylinder(x,z,h-.02,.053,.006,'Cove',12)
        self.wall(l, r-back_glass, b)
        if back_glass:
            self.windows(r-back_glass,r,b)
        self.windows(l, r, f)
        # Side lights to the bedrooms and bath. Keep a solid headboard segment.
        if left_solid:
            self.divider(l,b,f)
        else:
            self.sideglass(l,b,f)
        self.sideglass(r,b,f)
        if f < front:
            self.box(0,(f+front)/2,-.05,self.w,front-f,.05,'Paving')
            self.windows(l,r,front,rail=True)
            for x in [l,r]:
                self.sideglass(x,f,front,rail=True)
            if front-f > 1.18:
                for x in (l+.53, r-.53):
                    self.box(x,(f+front)/2,0,.66,front-f-.25,.43,'Travertine',.055)
                    self.box(x,(f+front)/2,.43,.55,front-f-.4,.022,'Charcoal')
                    count = ceil((front-f)/.92)
                    for i in range(count):
                        self.plant(x, f+.61+(front-f-1.22)*i/max(1,count-1),
                                   self.rng.uniform(.52,1.27), .44, pot=False)
            if garden:
                self.box(0,front-.32,0,self.w-1.7,.6,.6,'Travertine')
                for i in range(22):
                    self.plant((self.w-2.4)*(i/21-.5),front-.32,self.rng.uniform(.55,1.15),.6,False)
            if pergola:
                start = .25 if self.w > 18 else -self.w*.18
                for x in (start, r-.82):
                    self.box(x,front-.74,0,.16,.16,h,'Lacquer',.014)
                    self.box(x,(f+front-.63)/2,h-.14,.17,front-f-.6,.16,'Lacquer')
                self.box((start+r-.82)/2,front-.74,h-.15,r-.66-start,.18,.16,'Lacquer')
                for i in range(ceil((r-.82-start)/.29)+1):
                    self.box(start+i*.29,(f+front-.59)/2,h,.1,front-f-.59,.105,'Lacquer')

    def wall(self, left, right, z, mat='Plaster', width=.14):
        x, length = (left+right)/2, right-left
        if length <= 0:
            return
        self.box(x,z,0,length,width,self.height,mat,.014)
        self.box(x,z,.006,length,width+.037,.081,'Walnut' if mat=='Plaster' else 'Anodized')
        self.box(x,z,self.height-.029,length+.006,width+.008,.03,'Travertine')
        self.contact(x,z,length,width,.52,.23)

    def divider(self, x, a, b, mat='Plaster'):
        with self.local(x, 0, -pi/2):
            self.wall(a,b,0,mat)

    def door(self, x, z, angle=0, width=1.07):
        with self.local(x,z,angle):
            h = self.height-.41
            for side in (-1,1):
                self.box(side*(width/2-.036),0,0,.072,.19,h,self.wood)
            self.box(0,0,h,width,.15,self.height-h,'Plaster')
            self.box(0,0,h-.045,width,.19,.052,self.wood)

    def windows(self, a, b, z, rail=False):
        h = 1.03 if rail else self.height
        count = max(1,round((b-a)/(1.77 if rail else 2.05)))
        # Single panes avoid double refraction and transparent sorting seams.
        self.surface([(a,.06,z),(b,.06,z),(b,h-.035,z),(a,h-.035,z)], [(0,1,2,3)], 'Glazing')
        trim = 'Titanium' if rail or self.name=='torre-arbol-penthouse' else 'Anodized'
        for y in (0,h-.046):
            self.box((a+b)/2,z,y,b-a,.084,.048,trim)
        for i in range(count+1):
            self.box(a+(b-a)*i/count,z,0,.025 if rail else .052,.09,h,trim)
        if not rail:
            self.contact((a+b)/2,z,b-a,.07,.41,.15)

    def sideglass(self, x, a, b, rail=False):
        with self.local(x,0,-pi/2):
            self.windows(a,b,0,rail)

    def curtain(self, x, z, w=.82, angle=0):
        with self.local(x,z,angle):
            h = self.height
            self.box(0,0,h-.13,w+.04,.17,.067,'Anodized')
            for j in range(40):
                def edge(i):
                    t = (i/40-.5)
                    fold = .071*cos(i*8*tau/40)+.012*sin(t*13)
                    return [(t*w,.035+.009*sin(t*8),fold),(t*w*.91,h-.1,.79*fold)]
                v, u = edge(j), edge(j+1)
                self.surface([v[0],u[0],u[1],v[1]],[(0,1,2,3)],'Drape')
            self.contact(0,0,w,.17,.48,.22)

    def cove(self, x, z, w, d):
        # The recessed plane rides the lid. Its slightly lowered border catches bounce.
        with self.roof():
            y = self.height-.081
            self.box(x,z,y,w,d,.082,'Ceiling',.045)
            for side in (-1,1):
                self.box(x,z+side*(d*.5+.027),y+.024,w+.06,.037,.04,'Cove')
                self.box(x+side*(w*.5+.027),z,y+.024,.037,d+.06,.04,'Cove')
            self.lights.append([round(x,3), round(z,3), round(max(w,d)*.5,2)])

    def pendant(self, x, z, y=2.03, r=.13, shade=False):
        with self.roof():
            self.cylinder(x,z,y,.009,self.height-y,'Brass',7)
            self.cylinder(x,z,self.height-.125,.065,.13,'Anodized')
            self.cylinder(x,z,y+r*.53,.043,.109,'Brass',10)
            self.soft(x,z,y,r*2,r*2,r*2,'Frost',1,n=16)
            if shade:
                self.lathe(x,z,[(y+.012,r*1.5),(y+r*1.15,r*.49)],'Brass',20)

    def plant(self, x, z, h=1.55, base=0, pot=True):
        # Folded and drooping leaf blades on branching, tapered stems.
        rng = self.rng
        if pot:
            w = min(.28,h*.16)
            self.lathe(x,z,[(base,w*.76),(base+h*.23,w),(base+h*.265,w*.98)],
                       rng.choice(['Travertine','Charcoal','Terracotta']),16)
            self.cylinder(x,z,base+h*.265,w*.9,.008,'Charcoal')
            self.contact(x,z,w*1.42,w*1.42,.74,w)
        for j in range(4):
            a = tau*j/4+rng.uniform(-.4,.4)
            spread = h*rng.uniform(.07,.21)
            tx, tz, top = x+spread*cos(a), z+spread*sin(a), base+h*rng.uniform(.73,.98)
            self.stem((x,base+.001,z),(tx,top,tz),h*.0085,'Walnut')
            for k in range(8):
                f = .43+.55*k/7
                bx, bz, y = x+(tx-x)*f, z+(tz-z)*f, base+(top-base)*f
                ang = a+k*2.4
                dx, dz = cos(ang), sin(ang)
                l = h*rng.uniform(.135,.262)
                rise = rng.uniform(-.23,.92)
                pts = [(bx,y,bz)]
                for ratio in (.37,.72):
                    for side in (-1,0,1):
                        edge = side*.2*l
                        pts.append((bx+l*ratio*dx-dz*edge, y+l*(ratio*rise+.19-.072*abs(side)),
                                    bz+l*ratio*dz+dx*edge))
                pts.append((bx+l*dx,y+l*(rise-.028),bz+l*dz))
                self.surface(pts,[(0,1,2),(0,2,3),(1,4,5,2),(2,5,6,3),(4,7,5),(5,7,6)],
                             rng.choice(['Leaf','Leaf','Sage','Laurel']))

    def art(self, x, z, w=1.65, h=1.3, base=.96, angle=0):
        with self.local(x,z,angle):
            self.box(0,0,base,w,.054,h,'Anodized')
            self.box(0,.029,base+.024,w-.051,.012,h-.048,'Duvet')
            self.box(0,.038,base+.08,w-.16,.012,h-.16,'Canvas')

    def lamp(self, x, z, base, h=.56):
        self.cylinder(x,z,base,h*.21,.025,'Brass',20)
        self.cylinder(x,z,base,h*.027,h*.74,'Brass',9)
        self.lathe(x,z,[(base+h*.59,h*.33),(base+h,h*.248)],'Frost',24)

    def styling(self, x, z, base):
        for i in range(3):
            with self.local(x,z,-.05+i*.12):
                self.box(0,0,base+.037*i,.34-i*.024,.255,.037,
                         ['Espresso','Lacquer','Cobalt'][i],.006)
        self.lathe(x+.056,z,[(base+.11,.057),(base+.164,.079),(base+.233,.03),
                              (base+.297,.033)],'Brass',18)

    def flutes(self, x, z, base, w, h, mat='Walnut'):
        self.box(x,z,base,w,.068,h,'Espresso')
        n = max(2, round(w/.079))
        for i in range(n):
            self.box(x+w*((i+.5)/n-.5),z+.043,base,w/n*.72,.057,h,mat)

    def shelving(self, x, z, w, h=2.62, angle=0, bar=False):
        with self.local(x,z,angle):
            self.box(0,0,0,w,.08,h,'Espresso')
            self.box(0,.22,0,w,.43,.51,self.wood,.022)
            n = max(1, round(w/.75))
            for i in range(n+1):
                self.box(-w/2+i*w/n,.23,.51,.049,.429,h-.51,self.wood)
            step = (h-.51)/4
            for j in range(5):
                base = .51+step*j
                self.box(0,.23,base,w,.445,.043,self.wood)
                if j:
                    self.box(0,.36,base-.02,w,.017,.022,'Cove')
                if j==4:
                    break
                for i in range(n):
                    bx = w*((i+.5)/n-.5)
                    if bar or (j+i)%3==0:
                        for k in [-1,0,1] if bar else [0]:
                            r = .046 if bar else .09
                            self.lathe(bx+k*.135,.23,[(base+.043,r),(base+.22,r),
                                                     (base+.26,.026),(base+.35,.024)],
                                       self.rng.choice(['Cobalt','Brass','Ceramic','Terracotta']),12)
                    else:
                        for k in range(5):
                            self.box(bx+(k-2)*.067,.245,base+.043,.064,.215,
                                     self.rng.uniform(.184,.351),
                                     self.rng.choice(['Cobalt','Ochre','Plaster','Anodized']))
            self.contact(0,.22,w,.45)

    def kitchen(self, x, z, width, island=0, *, upper='Lacquer', stone='Quartz',
                pendant=True, wall='Plaster', fridge=True):
        # A fitted run faces +Z. The hob, splashback, storage, cutlery drawers,
        # built-in ovens and stone waterfall island are separate surfaces.
        w = width
        with self.local(x,z):
            self.box(0,.325,0,w,.65,.9,self.wood,.026)
            self.box(0,.33,.89,w+.021,.697,.061,stone,.02)
            self.box(0,.068,.953,w,.094,.733,wall)
            self.box(0,.285,1.69,w,.49,self.height-1.82,upper,.011)
            self.box(0,.475,1.642,w-.2,.03,.035,'Cove')
            self.contact(0,.33,w,.68,.81,.26)
            n = max(3,round(w/.67))
            s = w/n
            for i in range(n):
                bx = w*((i+.5)/n-.5)
                self.box(bx,.544,1.662,s-.015,.035,self.height-1.804,upper,.011)
                self.box(bx,.661,.118,s-.012,.033,.735,self.wood,.011)
                self.box(bx,.685,.804,s*.64,.018,.014,'Brass')
                if i % 4==1:
                    for j in (1,2):
                        self.box(bx,.68,.118+j*.245,s-.02,.01,.013,'Anthracite')
            if fridge:
                self.box(-w/2+s*.55,.41,0,s*1.1,.719,self.height-.13,'Titanium',.025)
                self.box(-w/2+s*.55,.774,.72,s*1.1,.02,.034,'Anthracite')
                for dx in (-.044,.044):
                    self.box(-w/2+s*.55+dx,.803,.898,.022,.05,.72,'Titanium')
                self.box(w/2-s*.5,.41,0,s,.702,self.height-.13,self.wood)
                for y in (.74,1.42):
                    self.box(w/2-s*.5,.77,y,s-.024,.05,.601,'Screen',.019)
                    self.box(w/2-s*.5,.813,y+.49,s-.066,.051,.033,'Titanium')
            self.box(0,.415,.949,.82,.469,.015,'Screen',.029)
            for dx in (-.204,.194):
                for dz in (.31,.518):
                    self.cylinder(dx,dz,.962,.088,.014,'Anodized')
            self.box(0,.249,1.62,.92,.528,.067,'Titanium',.015)
            self.plant(w*.25,.389,.55,.954)
            self.styling(-w*.26,.33,.954)
            if island:
                iz = 2.42
                self.box(0,iz,.055,island-.12,.83,.88,self.wood,.029)
                self.box(0,iz,.927,island,1.14,.09,stone,.026)
                self.contact(0,iz,island,.9,.76,.36)
                for side in (-1,1):
                    self.box((island*.5-.044)*side,iz,.004,.088,1.14,.938,stone,.018)
                self.box(0,iz+.43,.142,island-.28,.02,.69,'Espresso')
                count = max(2,int(island/.59))
                for i in range(count+1):
                    self.box((island-.29)*(i/count-.5),iz+.491,.095,.04,.158,.77,self.wood)
                self.box(0,iz+.49,.45,island-.24,.183,.05,self.wood)
                self.box(0,iz+.49,.104,island-.24,.183,.05,self.wood)
                for i in range(count):
                    self.cylinder((island-.29)*((i+.5)/count-.5),iz+.491,.18,.067,.15,
                                  'Ceramic' if i%2 else 'Brass',10)
                self.box(.16,iz-.14,1.018,.67,.397,.012,'Titanium',.029)
                self.box(.16,iz-.14,1.03,.611,.342,.013,'Anthracite',.021)
                self.cylinder(.16,iz-.397,1.014,.018,.367,'Chrome')
                self.box(.16,iz-.307,1.351,.033,.219,.032,'Chrome',.014)
                self.cylinder(.16,iz-.2,1.275,.016,.089,'Chrome')
                self.lathe(-island*.27,iz+.09,[(1.018,.11),(1.11,.202),(1.14,.208)],
                           'Espresso',22)
                for i in range(5):
                    self.soft(-island*.27+.113*cos(i*1.5),iz+.09+.109*sin(i*1.5),
                              1.151,.113,.114,.122,'Velvet' if i%2 else 'Ochre',1,n=8)
                if pendant:
                    for j in [-1,0,1]:
                        self.pendant(j*island*.29,iz,2.135,.122)
                for i in range(min(3,int(island/1.1))):
                    self.chair((i-(min(3,int(island/1.1))-1)/2)*.83,iz+.81,
                               0,'Taupe',bar=True)

    def chair(self, x, z, angle=0, mat='Ink', bar=False):
        with self.local(x,z,angle):
            y = .68 if bar else .411
            for dx in (-1,1):
                for dz in (-1,1):
                    self.stem((dx*.231,.014,dz*.225),(dx*.177,y,dz*.157),.022,'Anodized')
            self.soft(0,0,y+.046,.562,.529,.134,mat,.43,n=12)
            self.soft(0,.207,y+.258,.55,.139,.435,mat,.48,.032,n=14)
            self.contact(0,0,.41,.41,.29,.15)

    def dining(self, x, z, length=2.7, angle=0, mat='Espresso', seat='Taupe', circular=False, lit=True):
        with self.local(x,z,angle):
            self.contact(0,0,length,.76,.31,.48)
            if circular:
                self.lathe(0,0,[(0,.46),(.12,.37),(.6,.27),(.722,.43)],'Brass',24)
                self.cylinder(0,0,.719,length*.5,.084,mat,40)
                for i in range(6):
                    t = tau*i/6
                    self.chair((length/2+.21)*sin(t),(length/2+.21)*cos(t),t,seat)
            else:
                for dx in (-1,1):
                    self.box(length*.307*dx,0,.025,.189,.77,.71,'Espresso',.068)
                    self.contact(length*.307*dx,0,.21,.72)
                self.box(0,0,.719,length,1.085,.086,mat,.109)
                count = max(2,round(length/.82))
                for i in range(count):
                    for side in (-1,1):
                        px = length*((i+.5)/count-.5)
                        self.chair(px,side*.77,0 if side==1 else pi,seat)
                        self.cylinder(px,side*.354,.804,.128,.017,'Ceramic',18)
                        self.cylinder(px,side*.354,.821,.087,.014,'Lacquer',16)
                        self.cylinder(px+.19,side*.322,.807,.04,.129,'Brass',10)
            self.plant(0,0,.52,.808)
            if lit:
                for j in (-1,0,1):
                    self.pendant(j*length*.246,0,2.04+.125*sin(j*3.8),.159 if not j else .121)

    def sofa(self, x, z, w=3.3, angle=0, mat='Boucle', accent='Taupe', chaise=True):
        with self.local(x,z,angle):
            self.contact(0,0,w-.14,.94,.82,.34)
            self.box(0,0,.044,w-.18,.87,.13,'Espresso',.044)
            self.soft(0,0,.219,w,1.02,.269,mat,.25,folds=.006,n=24)
            self.soft(0,-.39,.55,w-.15,.28,.765,mat,.29,-.039,n=20)
            n = max(2,round(w/1.06))
            span = (w-.354)/n
            for i in range(n):
                px = span*(i+.5-n/2)
                deep = chaise and i==n-1
                if deep:
                    self.box(px,.76,.144,span,.861,.201,mat,.062)
                    self.contact(px,.831,span,.83,.67,.32)
                self.soft(px,.482 if deep else .081,.413,span-.013,1.639 if deep else .831,.204,
                          mat,.31,folds=.008,n=20)
                self.soft(px,-.206,.72,span,.252,.535,mat,.48,-.065,.011,n=18)
            for side in (-1,1):
                self.soft(side*(w*.5-.103),0,.451,.23,.988,.482,mat,.39,n=16)
                with self.local(side*(w*.5-.459),.062,side*.24):
                    self.soft(0,0,.717,.545,.251,.493,accent,.62,-.093,.018,n=18)
            self.soft(-w*.5+.8,.078,.644,.49,.266,.29,'Duvet',.46,-.038,.006,n=16)

    def lounge(self, x, z, w=3.35, angle=0, mat='Boucle', accent='Taupe', chaise=True):
        with self.local(x,z,angle):
            self.box(0,.563,.004,w+.84,3.39,.034,'Wool',.098)
            self.sofa(0,-.394,w,0,mat,accent,chaise)
            for dx, dz, radius, base, material in [(-.34,1.08,.589,.37,'Travertine'),(.368,1.45,.341,.302,'Walnut')]:
                self.lathe(dx,dz,[(.04,radius*.67),(.104,radius*.619),(base,radius*.55)],'Espresso',28)
                self.lathe(dx,dz,[(base,radius*.947),(base+.028,radius),(base+.079,radius),
                                   (base+.091,radius*.98)],material,36)
                self.contact(dx,dz,radius*1.04,radius*1.04,.79,.24)
            self.styling(-.31,1,.465)
            self.plant(.35,1.41,.32,.4)
            self.plant(-w*.5-.444,-.46,1.78)
            self.cylinder(w*.5+.444,-.465,.021,.308,.418,'Walnut',24)
            self.lamp(w*.5+.444,-.465,.442,.697)

    def media(self, x, z, w, angle=0, library=False):
        with self.local(x,z,angle):
            self.flutes(0,0,.052,w,self.height-.1,self.wood)
            self.box(0,.302,.103,w-.155,.463,.42,self.wood,.024)
            self.box(0,.514,.404,w-.18,.02,.025,'Brass')
            self.box(0,.104,.79,1.87,.064,1.06,'Anodized',.016)
            self.box(0,.143,.811,1.82,.026,1.018,'Screen',.011)
            self.contact(0,.21,w,.56)
            if library:
                for side in (-1,1):
                    self.shelving(side*(w/2-.465),.077,.93,self.height-.19)
            else:
                self.styling(-w*.31,.351,.533)
                self.plant(w*.316,.32,.52,.523)

    def bed(self, x, z, w=2.04, angle=0, accent='Taupe', hero=False):
        # Headboard at the local origin with the foot extending toward +Z.
        with self.local(x,z,angle):
            self.box(0,1.45,.005,w+1.44,2.699,.028,'Wool',.031)
            self.contact(0,1.25,w-.04,2.122,.87,.397)
            if hero:
                self.flutes(0,.04,.124,w+1.56,self.height-.29,self.wood)
                self.box(0,.131,1.378,w+1.489,.064,.036,'Cove')
            self.box(0,.163,.11,w+(.94 if hero else .083),.198,1.251,accent,.035)
            self.box(0,1.28,.055,w-.135,2,.172,'Espresso',.039)
            self.box(0,1.246,.189,w+.068,2.127,.233,accent,.063)
            self.soft(0,1.255,.494,w,2.107,.298,'Duvet',.22,n=24)
            # Layered comforter and plumped pillows, with a deeper hem at the foot.
            self.soft(0,1.595,.589,w+.131,1.665,.26,'Duvet',.252,folds=.026,n=36)
            self.soft(0,1.914,.698,w+.168,.542,.105,accent,.245,folds=.012,n=32)
            for side in (-1,1):
                self.soft(side*w*.256,.52,.858,w*.49,.319,.535,'Duvet',.54,-.105,.015)
                self.soft(side*w*.193,.743,.775,w*.347,.244,.357,accent,.54,-.071,.015)
                bx = side*(w*.5+.396)
                self.box(bx,.421,.066,.609,.49,.463,self.wood,.029)
                self.box(bx,.673,.204,.525,.011,.018,'Brass')
                self.contact(bx,.421,.563,.462,.61,.184)
                if hero and self.name=='torre-dahlia':
                    self.pendant(bx,.428,1.574,.131,True)
                else:
                    self.lamp(bx,.435,.532)
            if not hero:
                self.art(0,.124,min(w*.9,1.38),.722,1.6)

    def wardrobe(self, x, z, w, angle=0, open_shelves=False):
        with self.local(x,z,angle):
            h = self.height-.08
            self.box(0,0,0,w,.076,h,self.wood)
            self.contact(0,.275,w,.55)
            n = max(2, round(w/.8))
            for i in range(n+1):
                self.box(w*(i/n-.5),.28,0,.037,.552,h,self.wood)
            for i in range(n):
                dx = w*((i+.5)/n-.5)
                if not open_shelves:
                    self.box(dx,.551,.05,w/n-.018,.059,h-.064,self.wood,.009)
                    self.box(dx+w/n*.343,.594,.926,.015,.024,.313,'Brass')
                else:
                    for y in (.046,.26,.48,.7,h-.548,h-.073):
                        self.box(dx,.28,y,w/n,.54,.041,self.wood)
                    self.box(dx,.538,.081,w/n-.047,.023,.634,self.wood)
                    self.box(dx,.29,h-.711,w/n,.032,.031,'Brass')
                    self.box(dx,.472,h-.582,w/n,.03,.046,'Cove')
                    for j in range(5):
                        self.soft(dx+(j-2)*.101,.291,h-1.24,.106,.453,.907,
                                  self.rng.choice(['Duvet','Cobalt','Cognac','Taupe','Ink']),.36,n=8)

    def vanity(self, x, z, w=2.35, angle=0):
        with self.local(x,z,angle):
            self.contact(0,.272,w,.58,.68,.31)
            self.box(0,.293,.214,w,.555,.572,self.wood,.036)
            self.box(0,.3,.78,w+.03,.617,.103,'Quartz',.026)
            for dx in (-.24,.24) if w>1.8 else (0,):
                self.lathe(dx*w,.341,[(.883,.222),(.952,.293),(.999,.29),(.998,.252),(.9,.184)],
                           'Ceramic',24,.594)
                self.cylinder(dx*w,.127,.884,.019,.319,'Titanium')
                self.box(dx*w,.202,1.173,.041,.178,.03,'Titanium')
            self.box(0,.029,1.076,w,.061,1.25,'Cove',.027)
            self.box(0,.068,1.105,w-.063,.021,1.189,'Chrome',.016)
            self.plant(w*.399,.329,.387,.891)

    def bath(self, x, z, angle=0):
        with self.local(x,z,angle):
            self.lathe(0,0,[(.014,.737),(.18,.81),(.47,.937),(.599,.961),(.639,.946),
                           (.625,.881),(.35,.787),(.133,.666)],'Ceramic',42,.482)
            self.cylinder(-.47,0,.132,.045,.005,'Titanium')
            self.cylinder(1.02,0,0,.024,.85,'Chrome')
            self.box(.91,0,.821,.264,.052,.041,'Chrome',.016)
            self.contact(0,0,1.35,.652,.81,.24)
            self.plant(-1.26,.032,1.268)

    def shower(self, x, z, angle=0):
        with self.local(x,z,angle):
            self.box(0,.571,0,1.415,1.121,.06,'Travertine')
            self.box(0,.562,.061,1.317,.028,.038,'Titanium')
            self.windows(-.715,.715,1.122)
            self.sideglass(.715,0,1.122)
            self.cylinder(0,.409,2.258,.192,.048,'Titanium',24)
            self.box(0,.211,2.302,.031,.44,.032,'Titanium')
            self.box(-.41,.199,1.24,.313,.264,.051,'Quartz')
            self.cylinder(-.41,.211,1.286,.048,.171,'Espresso')
