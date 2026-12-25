"""Short silver temples, rounded ears, open smile and a tailored navy suit."""
from math import cos, exp, pi, radians, sin, sqrt
from random import Random


def haircut(m):
    # A straight barbered hairline turns down to the sideburns at both temples.
    edge = [(0,49), (22,48), (39,46), (47,44), (50,41),
            (53,29), (59,22), (65,19), (72,9), (78,3), (85,3), (93,12),
            (106,11), (125,-8), (148,-15), (180,-19)]
    count, levels = (28,5) if m.low else (72,14)
    rng = Random(1907)
    verts, faces, tones = [], [], []
    for row in range(levels+1):
        for i in range(count):
            angle = i*2*pi/count
            az = min(i,count-i)*360/count
            for (a,z0),(b,z1) in zip(edge,edge[1:]):
                if az <= b:
                    hairline = radians(z0+(z1-z0)*(az-a)/(b-a))
                    break
            t = row / (levels+1)
            elev = hairline+(pi/2-hairline)*t
            grain = rng.uniform(-1,1)
            shell = (.002 if row == 0 else .007) + (.00045*grain if not m.low else 0)
            verts.append(((.279+shell)*cos(elev)*sin(angle),
                          -.015-(.254+shell)*cos(elev)*cos(angle),
                          .729+(.280+shell)*sin(elev)))
            silver = exp(-((az-88)/41)**4) * max(0,1.28-1.75*t)
            tones.append(round(37+90*min(1,silver)+grain*(6+11*silver)))
    verts.append((0,-.015,1.016))
    tones.append(39)
    for r in range(levels):
        for i in range(count):
            a, b = r*count+i, r*count+(i+1)%count
            faces.append((a,b,b+count,a+count))
    for i in range(count):
        faces.append((levels*count+i,levels*count+(i+1)%count,len(verts)-1))
    hair = m.mesh('Cropped salt and pepper hair',verts,faces,'383638')
    pigment = hair.data.color_attributes['Pigment']
    for dot, shade in zip(pigment.data,tones):
        dot.color_srgb = (shade/255,(shade-1)/255,shade/255,1)


def ears(m):
    # The rim returns inward around a recessed concha rather than protruding as a ball.
    for side in (-1,1):
        n = 12 if m.low else 24
        vertices, faces = [], []
        for width,height,depth in ((.10,.13,.024),(.82,.85,.016),(1,1,-.002),
                                   (.94,.96,-.022),(.68,.72,-.036),(.36,.43,-.024),(.03,.04,-.019)):
            for i in range(n):
                a = i*2*pi/n
                x = .057*width*cos(a)
                z = .077*height*sin(a)
                vertices.append((side*(.279+x+z*.12),-.023+depth+x*.42,.692+z))
        for r in range(6):
            for i in range(n):
                a,b = r*n+i,r*n+(i+1)%n
                face = (a,b,b+n,a+n)
                faces.append(face if side > 0 else tuple(reversed(face)))
        m.mesh('Rounded ear and inset bowl',vertices,faces,'373434','skin')


def smile(m):
    n = 10 if m.low else 24
    def face_y(x,z,lift):
        return -.015-.254*sqrt(max(0,1-(x/.279)**2-((z-.729)/.280)**2))-lift
    # Both lips sweep up at the corners; the single warm tooth surface tapers to a point.
    for name,width,middle,span,depth,tint in (
            ('Smile recess',.102,.623,.042,.003,'292525'),
            ('Ivory smile',.090,.627,.030,.007,'F4E5D4')):
        vertices, faces = [], []
        for i in range(n+1):
            t = 2*i/n-1
            x = width*t
            z = middle+.029*t*t
            height = .001+span*(1-t*t)
            for v in (-.5,0,.5):
                zz = z+height*v
                vertices.append((x,face_y(x,zz,depth+(1-abs(2*v))*.002),zz))
        for i in range(n):
            for j in range(2):
                k = i*3+j
                faces.append((k,k+3,k+4,k+1))
        m.mesh(name,vertices,faces,tint,'ceramic' if name=='Ivory smile' else 'skin')


def uniform(m):
    # Join cross-sections over the curve of the torso so wide cloth pieces stay visible.
    def panel(name,rows,shade,lift):
        verts, faces = [], []
        for z,xa,xb in rows:
            for i in range(5):
                x=xa+(xb-xa)*i/4
                verts.append((x,m.coat_point(x,z,lift),z))
        for r in range(len(rows)-1):
            for c in range(4):
                k=r*5+c
                faces.append((k,k+1,k+6,k+5))
        m.mesh(name,verts,faces,shade,'cloth','Torso')
    panel('White shirt',[(.230,-.001,.001),(.316,-.047,.047),(.414,-.086,.086),(.487,-.10,.10)],'F7F2E7',.007)
    panel('Silk tie blade',[(.224,-.001,.001),(.251,-.023,.023),(.302,-.035,.035),(.397,-.015,.015)],'315785',.014)
    panel('Silk tie knot',[(.386,-.015,.015),(.398,-.023,.023),(.420,-.027,.027),(.435,-.015,.015)],'3C638E',.018)
    for s in (-1,1):
        def sym(name, rows, shade,lift):
            panel(name,[(z,min(s*a,s*b),max(s*a,s*b)) for z,a,b in rows],shade,lift)
        sym('Pointed white collar',[(.383,.042,.045),(.410,.021,.063),(.440,.004,.084),(.485,.046,.096)],'FFFAEF',.015)
        sym('Notched navy lapel',[(.208,.001,.004),(.290,.031,.061),(.361,.061,.114),
                                (.388,.071,.133),(.401,.077,.107),(.405,.079,.137),(.465,.094,.130),(.482,.098,.110)],
            '2C3548',.016)
        sym('Pocket flap',[(.236,.104,.168),(.244,.095,.180),(.263,.097,.177)],'283348',.009)
    m.ell('Horn button',(.014,m.coat_point(.014,.208,.011),.208),(.013,.005,.012),'1F2533','leather','Torso')
    # A stripe pin on the left lapel. The enamel surface follows the jacket beneath it.
    left,right,bt,top=.079,.142,.352,.395
    def rect(name,l,r,b,t,tint,lift):
        panel(name,[(b,l,r),(t,l,r)],tint,lift)
    rect('Lapel pin frame',left-.003,right+.003,bt-.003,top+.003,'AD7957',.023)
    rect('Ivory flag enamel',left,right,bt,top,'F9EDDF',.025)
    stripe=(top-bt)/13
    for i in range(7):
        rect('Flag stripe',left,right,bt+2*i*stripe,bt+(2*i+1)*stripe,'BA4640',.026)
    rect('Blue canton',left,left+.028,bt+6*stripe,top,'335380',.029)
    if not m.low:
        for row in range(3):
            for col in range(4):
                x=left+.003+col*.006+(row%2)*.002
                z=top-.004-row*.006
                rect('Star',x,x+.0025,z-.0025,z,'EEEADD',.030)


def character(m):
    m.body(coat='252D40',sleeves='273044',legs='302E2E',hands='343231',head='383535')
    haircut(m)
    ears(m)
    smile(m)
    uniform(m)
