"""Pandemic rescue officer with a painted ceramic helmet and fitted optical shield."""
from math import cos, pi, sin, sqrt


def character(m):
    coral, ivory, teal = 'CC554C', 'F5E7D2', '223F40'
    m.body(coat=coral, sleeves=coral, legs='214344', hands='343638')
    rows = [(.77,.294,.270),(.783,.302,.280),(.823,.306,.280),(.888,.29,.267),
            (.957,.24,.225),(1.006,.16,.151),(1.035,.085,.081),(1.043,.012,.012)]
    def shell_piece(name, profile, pigment):
        count = 24 if m.low else 48
        verts, faces = [], []
        for z, xr, yr in profile:
            for i in range(count):
                a=2*pi*i/count
                rise=.063*(1+cos(a))/2*max(0,(.958-z)/.188)
                verts.append((xr*sin(a),-.004-yr*cos(a),z+rise))
        for j in range(len(profile)-1):
            for i in range(count):
                a=j*count+i; b=j*count+(i+1)%count
                faces.append((a,b,b+count,a+count))
        faces.append(tuple(range(len(verts)-count,len(verts))))
        m.mesh(name,verts,faces,pigment,'ceramic')
    shell_piece('Ivory rescue dome',rows,ivory)
    shell_piece('Overhanging helmet lip',[(.77,.293,.274),(.773,.313,.298),
            (.781,.318,.301),(.793,.31,.289),(.8,.30,.277)],'E4D8B7')
    # Separate close-spaced strips follow the curvature of the forehead paint.
    vertices = []
    stripe_rows=rows[2:]
    for z,xr,yr in stripe_rows:
        for u in (-1,-.5,0,.5,1):
            x=min(.057,xr*.95)*u
            c=sqrt(max(.015,1-(x/xr)**2))
            rise=.063*(1+c)/2*max(0,(.958-z)/.188)
            vertices.append((x,-.004-yr*c-.005,z+rise+.004))
    faces=[(r*5+i,r*5+i+1,r*5+i+6,r*5+i+5) for r in range(len(stripe_rows)-1) for i in range(4)]
    m.mesh('Coral helmet stripe',vertices,faces,coral,'ceramic')
    m.box('Medical crest',(0,-.287,.900),(.122,.027,.115),coral,'ceramic','Head',.018,(-13,42,0))
    m.box('Crest cross upright',(0,-.307,.901),(.021,.009,.081),ivory,'ceramic','Head',.002,(-13,0,0))
    m.box('Crest cross arms',(0,-.308,.901),(.076,.009,.022),ivory,'ceramic','Head',.002,(-13,0,0))

    m.lathe('Wide visor webbing',(0,-.012,0),[(.701,.280,.253),(.712,.287,.260),
            (.759,.289,.260),(.768,.280,.253)],teal,'rubber')
    def shield(name, rings, color, material, cap=False):
        count = 28 if m.low else 52
        vertices,faces = [],[]
        for width,height,offset in rings:
            for i in range(count):
                a=2*pi*i/count
                x=width*(1 if cos(a)>=0 else -1)*abs(cos(a))**.66
                z=height*(1 if sin(a)>=0 else -1)*abs(sin(a))**.70
                z+=max(0,1-abs(x)/.09)*max(0,-z)*.40
                y=-.298 + .112*(x/.255)**2-offset
                vertices.append((x,y,.745+z))
        for j in range(len(rings)-1):
            for i in range(count):
                a=j*count+i; b=j*count+(i+1)%count
                faces.append((a,b,b+count,a+count))
        if cap: faces.append(tuple(range(len(vertices)-count,len(vertices))))
        m.mesh(name,vertices,faces,color,material)
    shield('Cream goggle frame',[(.249,.094,-.006),(.255,.099,0),(.252,.098,.005),
            (.233,.079,.008),(.229,.077,.005)],ivory,'ceramic')
    shield('Petrol wraparound lens',[(.232,.080,.005),(.198,.070,.012),(.106,.044,.017),
            (.008,.005,.019)],'274344','lens',True)
    m.lathe('Reflective coat band',(0,0,0),[(.205,.204,.155),(.22,.208,.16),
            (.239,.208,.160),(.244,.205,.156)],ivory,'cloth','Torso')
    path=[(-.132,.445),(-.098,.407),(-.056,.365),(-.012,.326),(.031,.287),(.078,.245),(.121,.205)]
    verts=[(x+shift,m.coat_point(x+shift,z,.011),z) for x,z in path for shift in (-.020,.020)]
    m.mesh('Rescue bag shoulder webbing',verts,[(i,i+1,i+3,i+2) for i in range(0,len(verts)-2,2)],teal,'cloth','Torso')
    m.box('Sterile field satchel',(.128,-.129,.213),(.151,.074,.114),ivory,'cloth','Torso',.025,(4,-10,15))
    m.box('Satchel closure',(.126,-.167,.229),(.125,.012,.036),'E4D6A8','leather','Torso',.006,(4,-10,15))
    m.box('Satchel clasp',(.128,-.179,.215),(.026,.012,.023),teal,'metal','Torso',.004)

    for side,label in ((-1,'L'),(1,'R')):
        m.ell('Helmet padded earpiece '+label,(side*.268,.003,.747),(.052,.103,.119),ivory,'ceramic')
        m.ell('Earpiece inset '+label,(side*.309,-.010,.748),(.016,.067,.072),'454142','rubber')
        m.box('Jacket pocket '+label,(side*.11,m.coat_point(side*.11,.356,.008),.356),
              (.084,.019,.054),'CC554C','cloth','Torso',.010,(3,0,side*23))
        m.box('Thigh pocket '+label,(side*.130,-.059,.148),(.100,.035,.072),'325352','cloth','Leg.'+label,.012,(3,0,side*8))
        m.lathe('Reflective sleeve '+label,(side*.214,-.006,.258),
                [(.043,.063,.066),(.048,.065,.068),(.083,.061,.065),(.088,.059,.061)],
                ivory,'cloth','Arm.'+label,rot=(0,-side*19,0))
        m.patch('Collar '+label,[(side*x,m.coat_point(side*x,z,.018),z) for x,z in
                [(.012,.415),(.122,.469),(.083,.498),(.040,.492)]],'DB655C')
    m.box('Bag cross upright',(.138,-.184,.193),(.019,.010,.057),coral,'ceramic','Torso',.003)
    m.box('Bag cross arms',(.138,-.185,.193),(.057,.010,.018),coral,'ceramic','Torso',.003)
