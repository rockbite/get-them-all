"""Blue-banded rail conductor from the first row of the eight-manager sheet."""
from math import cos, radians, sin


def character(m):
    m.body(coat='202735', sleeves='222835', legs='28292a', hands='efe3d3', head='353434')

    for sign,side in [(-1,'L'),(1,'R')]:
        hand = next(part for part in m.parts if part.name == 'Hand '+side)
        hand.location.z -= .011
        m.ell('Glove thumb '+side,(sign*.193,-.046,.243),(.021,.021,.033),
              'efe3d3','skin','Arm.'+side, rot=(-12,sign*12,0))

    # The crown overhangs a fitted band. Tilting the whole ensemble leaves
    # one temple exposed and gives the other side its distinctive low brim.
    origin = (0, -.009, .874)
    tilt = (-11, 12.5, 0)

    def ring(name, rows, color, material='cloth'):
        m.lathe(name, origin, rows, color, material, 'Head', rot=tilt,
                sides=18 if m.low else 40)

    ring('Cap foundation', [(-.003,.255,.228),(.006,.264,.234),
                            (.047,.269,.240),(.065,.260,.240)], '20242d')
    ring('Sky blue grosgrain', [(.012,.274,.245),(.014,.275,.247),
                                (.041,.277,.250),(.044,.275,.248)], '5090c0')
    crown = [(.044,.266,.244),(.053,.281,.260),(.071,.302,.271),
             (.100,.315,.282),(.127,.312,.279),(.154,.297,.264),
             (.173,.266,.242),(.187,.211,.198),(.194,.119,.110),
             (.196,.015,.015)]
    crown = [(.053+(z-.044)*.91,rx,ry) for z,rx,ry in crown]
    ring('Rounded navy crown', crown[::2]+[crown[-1]] if m.low else crown, '202534')

    # Curved peak blends into the sweatband at each end, with a rolled
    # outer lip and a slight down-turn over the forehead.
    width = 12 if m.low else 32
    verts, faces = [], []
    for i in range(width + 1):
        a = radians(-94 + 188 * i / width)
        front = max(0, cos(a))
        for spread, height in [(0,.009),(.53,.014),(1,.006),(1,-.004),(.53,-.003),(0,-.003)]:
            x = sin(a) * (.261 + .010 * spread)
            y = -cos(a) * (.231 + .130 * spread * front**.45)
            z = height - .082 * spread * front**1.6
            verts.append((x,y,z))
    for i in range(width):
        for j in range(6):
            p = i*6+j
            q = i*6+(j+1)%6
            faces.append((p,q,q+6,p+6))
    faces.extend([tuple(reversed(range(6))),tuple(range(width*6,width*6+6))])
    visor = m.mesh('Downturned peak',verts,faces,'292d39','cloth','Head')
    # Split the peak's thin edge so its underside cannot darken the top.
    for edge in visor.data.edges:
        a,b = edge.vertices
        if a % 6 == b % 6 and a % 6 in (0,2,3,5):
            edge.use_edge_sharp = True
    visor.location = origin
    visor.rotation_euler = tuple(map(radians,tilt))

    def panel(name, rows, color, lift):
        verts = []
        faces = []
        for z, left, right in rows:
            for x in (left, (left+right)/2, right):
                verts.append((x,m.coat_point(x,z,lift),z))
        for i in range(len(rows)-1):
            for j in range(2):
                k = i*3+j
                faces.append((k,k+1,k+4,k+3))
        m.mesh(name, verts, faces, color,'cloth','Torso')

    panel('Ivory shirt',[(.329,-.002,.002),(.397,-.050,.050),
                         (.437,-.075,.075),(.465,-.079,.079),(.492,-.066,.066)],'e5dccd',.010)
    panel('Blue silk tie',[(.334,-.004,.003),(.361,-.024,.027),(.408,-.016,.018),
                           (.426,-.025,.025),(.454,-.019,.019)],'34688d',.018)
    for side in (-1,1):
        def lapel_rows(rows):
            return [(z,*sorted((side*x,side*y))) for z,x,y in rows]
        panel('Pressed shirt collar',lapel_rows([(.407,.026,.029),(.436,.012,.062),
                                                (.471,.036,.076)]),'f1e9df',.022)
        panel('Notched navy lapel',lapel_rows([(.319,0,.001),(.359,.030,.063),
                                              (.390,.053,.089),(.405,.065,.083),
                                              (.407,.067,.113),(.458,.095,.135),
                                              (.479,.098,.114)]),'252d3a',.011)

    panel('Jacket overlap',[(.164,-.002,.001),(.174,-.007,.002),
                            (.291,-.007,.002),(.322,-.002,.003)],'141c26',.004)
    for z in (.220,.282):
        m.ell('Pewter button',(0,m.coat_point(0,z,.008),z),(.018,.009,.018),
              'd8d2c8','metal','Torso')
    x,z = .111,.351
    m.box('Ivory badge',(x,m.coat_point(x,z,.006),z),(.073,.013,.025),
          'e7dec9','ceramic','Torso',bevel=.006,rot=(0,0,24))
