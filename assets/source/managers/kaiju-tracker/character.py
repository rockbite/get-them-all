"""Expedition scout in a soft kaiju hood with quilted spines and brass field glasses."""
from math import cos, pi, sin


def character(m):
    olive, dark, tan = '788052','314B49','C9A679'
    m.body(coat=tan, sleeves=tan, legs='55583F', hands='3B3939', head='363537', head_scale=(.95,.95,.95))
    # The front edge rolls inward across the cheeks without covering the charcoal face.
    rings=[(-.222,.724,.231,.179),(-.239,.727,.252,.199),(-.231,.737,.270,.219),
           (-.195,.744,.291,.233),(-.12,.753,.310,.252),(-.015,.758,.319,.266),
           (.096,.754,.300,.251),(.179,.744,.255,.22),(.231,.726,.187,.166),
           (.26,.719,.109,.096),(.268,.718,.018,.019)]
    pts,faces=[],[]
    n=20 if m.low else 42
    for y,cz,rx,rz in rings:
        for i in range(n):
            a=2*pi*i/n; x=rx*cos(a)
            wrap=.068*(x/.27)**2*max(0,min(1,-y/.20))
            pts.append((x,y+wrap,cz+rz*sin(a)))
    for r in range(len(rings)-1):
        for i in range(n):
            a=r*n+i;b=r*n+(i+1)%n
            faces.append((a,a+n,b+n,b))
    faces.append(tuple(reversed(range(len(pts)-n,len(pts)))))
    m.mesh('Dinosaur hood and turned-back rolled hem',pts,faces,olive,'cloth')

    # Each stuffed dorsal scute tapers into a rounded tip and is visibly thicker at the base.
    for j,(y,z,h,theta) in enumerate(((-.092,.995,.160,-12),(.039,.997,.150,-31),
                                      (.165,.942,.136,-56),(.243,.862,.103,-75))):
        m.lathe('Soft dorsal scute '+str(j),(0,y,z),
                [(-.013,.039,.083),(.005,.048,.079),(h*.31,.045,.063),
                 (h*.68,.033,.038),(h*.92,.016,.018),(h,.007,.009)],
                dark,'cloth','Head',(theta,0,0))
    for sign,label in [(-1,'L'),(1,'R')]:
        m.ell('Button eye '+label,(sign*.149,-.187,.923),(.029,.015,.029),'363435','rubber',rot=(-21,0,sign*24))
        m.box('Cargo leg pocket '+label,(sign*.134,-.055,.147),(.094,.04,.067),'65674A','cloth','Leg.'+label,.010,(5,0,sign*14))
        m.box('Utility pocket '+label,(sign*.118,m.coat_point(sign*.118,.283,.009),.283),
              (.081,.027,.091),'C1A075','cloth','Torso',.013,(2,0,sign*30))
        m.box('Pocket flap '+label,(sign*.118,m.coat_point(sign*.118,.318,.016),.318),
              (.088,.026,.031),'D1B388','cloth','Torso',.012,(2,0,sign*30))

    # Soft diagonal folds follow the round chest and hang into a raised point.
    scarf_pts,scarf_faces=[],[]
    sides=18 if m.low else 36
    for z,rx,ry,dip in [(.474,.120,.119,.072),(.487,.135,.127,.065),(.505,.142,.130,.035),(.522,.130,.121,.008)]:
        for i in range(sides):
            a=2*pi*i/sides; front=max(0,cos(a))
            zz=z-dip*front**5
            scarf_pts.append((rx*sin(a),-(ry+.044*front)*cos(a),zz))
    for j in range(3):
        for i in range(sides):
            a=j*sides+i;b=j*sides+(i+1)%sides
            scarf_faces.append((a,b,b+sides,a+sides))
    m.mesh('Folded rust neckerchief',scarf_pts,scarf_faces,'A25542','cloth','Torso')
    chest=[(.143,.462),(.111,.416),(.079,.382),(.044,.346),(.010,.316),(-.028,.285),(-.061,.25)]
    verts=[(x+shift,m.coat_point(x+shift,z,.013),z) for x,z in chest for shift in (-.025,.025)]
    m.mesh('Instrument shoulder sling',verts,[(i,i+1,i+3,i+2) for i in range(0,len(verts)-2,2)],'634A37','leather','Torso')
    m.box('Shoulder buckle',(.085,-.155,.378),(.064,.020,.040),'BD995A','metal','Torso',.005,(10,-34,19))
    m.box('Binocular bridge',(0,-.190,.254),(.135,.033,.024),dark,'rubber','Torso',.007)
    for x,label in ((-.052,'L'),(.052,'R')):
        m.lathe('Field glass barrel '+label,(x,-.195,.254),
                [(-.079,.049,.049),(-.071,.050,.050),(-.020,.045,.045),(.030,.041,.041),
                 (.049,.037,.037)],dark,'leather','Torso', (9,0,0))
        m.lathe('Brass eyecup '+label,(x,-.203,.307),
                [(-.017,.041,.04),(.003,.04,.04),(.010,.029,.029),(.022,.027,.027)],
                'BC904C','metal','Torso',(9,0,0))
        m.lathe('Brass lens rim '+label,(x,-.181,.178),
                [(-.014,.048,.048),(-.008,.052,.052),(.008,.052,.052),(.014,.051,.051)],
                'C99F55','metal','Torso',(9,0,0))

    # An enamel claw patch sits on the visible right shoulder.
    m.box('Tracker shoulder shield',(.195,-.061,.418),(.076,.025,.083),'A38756','leather','Arm.R',.018,(2,-22,-10))
    for i in range(3):
        x=.172+i*.018
        m.patch('Gilded claw '+str(i),[(x,-.083,.439),(x+.012,-.087,.444),(x+.015,-.087,.398)],
                'DABC77','metal','Arm.R')
