"""Pressure helmet with a rolled ivory seal, dark faceplate and blue suit markings."""
from math import copysign, cos, pi, sin, sqrt


def helmet(m):
    n = 24 if m.low else 64
    rx, ry, rz = .321, .288, .304
    zc = .675
    angles = [2*pi*i/n for i in range(n)]

    def oval(t, exponent):
        return copysign(abs(cos(t))**exponent, cos(t)), copysign(abs(sin(t))**exponent, sin(t))

    def face(t, scale=1, relief=0):
        u, v = oval(t, .765)
        x, z = .275*u*scale, .211*v*scale + .004
        y = -ry*sqrt(max(.001, 1-(x/rx)**2-(z/rz)**2)) - relief
        return x, y, zc + z

    def loft(name, rows, color, mat, cap_back=False, cap_front=False):
        verts = [p for row in rows for p in row]
        faces = []
        for j in range(len(rows)-1):
            for i in range(n):
                a, b = j*n+i, j*n+(i+1)%n
                faces.append((a, b, b+n, a+n))
        if cap_back:
            faces.append(tuple(reversed(range(n))))
        if cap_front:
            faces.append(tuple(range(len(verts)-n, len(verts))))
        m.mesh(name, verts, faces, color, mat, 'Head')

    # Begin at the back and follow the enclosing sphere through its equator.
    back = [.09,.55,1.08,pi/2] if m.low else [.025,.22,.42,.62,.82,1.02,1.22,1.42,pi/2]
    rows = [[(rx*sin(u)*cos(t), ry*cos(u), zc+rz*sin(u)*sin(t)) for t in angles] for u in back]
    for fraction in ([.5, 1] if m.low else [.2,.4,.6,.8,1]):
        row = []
        for t in angles:
            ex, ey, ez = face(t, 1.045)
            radial = sqrt((ex/rx)**2 + ((ez-zc)/rz)**2)
            x = (1-fraction)*rx*cos(t) + fraction*ex/radial
            z = (1-fraction)*rz*sin(t) + fraction*(ez-zc)/radial
            y = fraction*ey
            s = sqrt(1-(y/ry)**2)/sqrt((x/rx)**2+(z/rz)**2)
            row.append((s*x,y,zc+s*z))
        rows.append(row)
    loft('Pressure helmet shell', rows, 'F3E7D3', 'ceramic', cap_back=True)

    def band(name, rings, color, material, capped=False):
        loft(name, [[face(t, scale, lift) for t in angles] for scale, lift in rings], color, material, cap_front=capped)

    band('Raised rolled helmet surround', [(1.046,.000), (1.04,.010), (1.021,.017),(.996,.018),(.977,.008)], 'F7ECD9', 'ceramic')
    band('Faceplate locking gasket', [(.978,.009),(.967,.012),(.942,.012)], '292627', 'rubber')
    radii = [.944,.65,.28,.025] if m.low else [.944,.87,.75,.60,.45,.29,.14,.02]
    band('Smoked panoramic faceplate', [(s,.013+(1-s)*.003) for s in radii], '28282C', 'lens', capped=True)

    for side in (-1,1):
        m.ell('Padded helmet ear cover', (side*.302,.003,.658), (.038,.099,.099), 'EFE3CF', 'ceramic')
        if not m.low:
            m.ell('Ear cover outer cap', (side*.328,.002,.659), (.014,.079,.082), 'EEE1CB', 'ceramic')


def pressure_sleeve(m, side, arm, suit, blue):
    # The centerline curves back into the shoulder. The raised shoulder seam
    # drops down the armpit, leaving the outside of the arm predominantly ivory.
    sides = 12 if m.low else 24
    levels = [
        (.00,.227,-.015,.195,.013,.015),
        (.05,.229,-.016,.201,.033,.037),
        (.16,.231,-.018,.219,.051,.051),
        (.29,.231,-.019,.244,.059,.058),
        (.43,.224,-.017,.277,.063,.063),
        (.60,.210,-.012,.315,.066,.066),
        (.73,.194,-.006,.343,.064,.065),
        (.86,.170,.000,.368,.060,.062),
        (.95,.149,.004,.387,.050,.054),
        (1.0,.130,.007,.402,.035,.046),
    ]

    def point(t, a, lift):
        for p, q in zip(levels, levels[1:]):
            if t <= q[0] + .0001:
                f = (t-p[0])/(q[0]-p[0])
                x,y,z,rx,ry = [v+(w-v)*f for v,w in zip(p[1:],q[1:])]
                # Tilt each cross-section to follow the bend of the sleeve.
                tilt = .12+.93*t*t
                return (side*(x-.010+cos(a)*(rx+lift)*cos(tilt)), y+side*sin(a)*(ry+lift),
                        z+cos(a)*(rx+lift)*sin(tilt))

    def section(name, rows, color, close_first=False, close_last=False):
        verts = []
        for level, curve, lift in rows:
            for i in range(sides):
                a = 2*pi*i/sides
                seam = curve*(cos(a)+.32*side*sin(a))
                verts.append(point(level+seam, a, lift))
        faces = []
        for r in range(len(rows)-1):
            for i in range(sides):
                a, b = r*sides+i, r*sides+(i+1)%sides
                faces.append((a,b,b+sides,a+sides))
        if close_first:
            faces.append(tuple(reversed(range(sides))))
        if close_last:
            faces.append(tuple(range(len(verts)-sides,len(verts))))
        m.mesh(name,verts,faces,color,'cloth',arm)

    section('Rounded pressure mitten', [(0,0,0),(.05,0,0),(.16,0,0),(.29,0,0),(.37,0,0)], suit, close_first=True)
    section('Blue pressure cuff',[(.37,0,0),(.382,0,.0025),(.468,0,.003),(.48,0,0)],blue)
    section('Quilted ivory sleeve',[(.48,0,0),(.59,.025,0),(.65,.023,0),(.716,.042,0)],suit)
    section('Curved shoulder panel',[(.716,.042,0),(.743,.041,.002),(.82,.04,.003),(.90,.027,.0015),(.97,.012,0),(1,0,0)],blue,close_last=True)


def character(m):
    helmet(m)
    suit = 'EEE1CB'
    blue = '285F96'
    m.lathe('Insulated pressure suit', (0,0,0), [
        (.123,.058,.088),(.132,.122,.123),(.152,.172,.147),(.211,.200,.158),
        (.261,.200,.159),(.314,.184,.147),(.399,.161,.130),(.468,.126,.104),
    ],suit,'cloth','Torso')
    m.lathe('Padded waist belt', (0,0,0), [
        (.170,.193,.154),(.175,.201,.160),(.184,.204,.163),
        (.205,.205,.164),(.213,.202,.161),
    ],'E8DBC5','cloth','Torso')
    m.box('Wide belt clip',(0,-.164,.192),(.060,.022,.050),'F1E5CF','ceramic','Torso',.009)
    m.box('Chest control housing',(0,-.153,.293),(.186,.054,.134),'F7ECD7','ceramic','Torso',.019)
    for x, name, color in [(-.039,'Blue pressure control',blue),(.039,'Silver pressure control','B0ADAC')]:
        m.ell(name,(x,-.186,.295),(.027,.010,.027),color,'ceramic','Torso')
    for side, tag in [(-1,'L'), (1,'R')]:
        arm = 'Arm.'+tag
        pressure_sleeve(m,side,arm,suit,blue)
        m.ell('Inset mitten thumb',(side*.204,-.055,.228),(.028,.028,.041),suit,'cloth',arm,rot=(-12,-side*12,0))
        leg = 'Leg.'+tag
        center = (side*.098,-.013,0)
        boot_sections = [
            ('Soft rubber boot sole','393839','rubber',[(.002,.034,.043),(.009,.049,.059),(.026,.061,.069),(.045,.070,.078)]),
            ('Padded lower gaiter',suit,'cloth',[(.045,.070,.078),(.052,.075,.083),(.079,.086,.092),(.102,.088,.094)]),
            ('Blue boot band',blue,'cloth',[(.102,.088,.094),(.107,.091,.097),(.123,.093,.099),(.129,.092,.098)]),
            ('Rounded thigh',suit,'cloth',[(.129,.092,.098),(.145,.094,.100),(.165,.094,.099),(.184,.085,.091),(.200,.069,.078)]),
        ]
        sides = 12 if m.low else 22
        for index,(name,color,mat,rows) in enumerate(boot_sections):
            verts = []
            for z,rx,ry in rows:
                slope = min(z/.102,1)*.014
                for i in range(sides):
                    angle = 2*pi*i/sides
                    verts.append((center[0]+rx*cos(angle),center[1]+ry*sin(angle),
                                  z+slope*side*cos(angle)))
            faces = []
            for j in range(len(rows)-1):
                for i in range(sides):
                    a,b = j*sides+i,j*sides+(i+1)%sides
                    faces.append((a,b,b+sides,a+sides))
            if index == 0:
                faces.append(tuple(reversed(range(sides))))
            if index == len(boot_sections)-1:
                faces.append(tuple(range(len(verts)-sides,len(verts))))
            m.mesh(name,verts,faces,color,mat,leg)
    # The suit is short beneath the oversized helmet; keep the boot soles planted.
    for part in m.parts:
        if part.vertex_groups.get('Head') is None:
            part.location.z *= .92
            part.scale.z *= .92
