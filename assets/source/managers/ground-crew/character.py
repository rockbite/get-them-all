"""Ramp worker in a fluorescent open vest and a six-panel baseball cap."""
import math


def character(m):
    m.body(coat="333234", legs="333235", head="383739", arms=False)
    # The reference has a single tapered arm from the exposed shoulder to the rounded tip.
    arm = [
        (.234,.226,-.024,.010,.012), (.239,.228,-.024,.027,.027),
        (.255,.231,-.025,.044,.043), (.283,.231,-.025,.058,.056),
        (.319,.226,-.022,.066,.065), (.359,.218,-.019,.066,.067),
        (.397,.206,-.016,.061,.062), (.435,.191,-.012,.052,.054),
        (.463,.176,-.009,.041,.046), (.481,.165,-.005,.027,.033),
        (.487,.159,-.002,.013,.018),
    ]
    for side, label in ((-1,"L"),(1,"R")):
        count = 10 if m.low else 20
        verts = []
        for z,x,y,rx,ry in arm:
            for i in range(count):
                angle = 2*math.pi*i/count
                verts.append((side*x+rx*math.sin(angle), y-ry*math.cos(angle), z))
        faces = [tuple(reversed(range(count)))]
        for j in range(len(arm)-1):
            for i in range(count):
                a = j*count+i
                b = j*count+(i+1)%count
                faces.append((a,b,b+count,a+count))
        faces.append(tuple(range(len(verts)-count,len(verts))))
        m.mesh("Bare arm "+label,verts,faces,"383739","skin","Arm."+label)

    crown = [(.827,.272,.244), (.835,.283,.254), (.863,.285,.256),
             (.907,.278,.251), (.955,.254,.230), (1.004,.213,.191),
             (1.048,.155,.140), (1.075,.084,.075), (1.084,.014,.013)]
    pivot = .835
    fitted = [(z-pivot,rx,ry) for z,rx,ry in crown]
    m.lathe("Six-panel charcoal cap", (0,-.020,pivot), fitted, "3e3d42", rot=(-6,0,0))
    # Shape the bill like a shallow saddle: the middle rises, and the two corners turn down.
    segments = 10 if m.low else 22
    vertices = []
    for edge in range(4):
        for i in range(segments+1):
            t = -1 + 2*i/segments
            angle = t*1.13
            x = .285*math.sin(angle)
            y = -.020 - .246*math.cos(angle)
            extended = edge in (1,2)
            if extended:
                y -= .091*(1-t*t)**.75 + .008
                x += .014*t
            z = .865 - .028*t*t - (.005+.018*t*t if extended else 0)
            vertices.append((x,y,z - (.014 if edge >= 2 else 0)))
    faces = []
    n = segments+1
    for row in range(4):
        other = (row+1)%4
        for i in range(segments):
            a = row*n+i
            b = other*n+i
            faces.append((a,b,b+1,a+1))
    faces.extend([(0,n,2*n,3*n),(n-1,4*n-1,3*n-1,2*n-1)])
    m.mesh("Curved baseball bill", vertices, faces, "3d3b40")
    if not m.low:
        tilt = math.radians(-6)
        for meridian in (-2.25,-.77,.77,2.25):
            seam = []
            for z,rx,ry in fitted[1:]:
                y = -(ry+.0004)*math.cos(meridian)
                seam.append(((rx+.0004)*math.sin(meridian),
                             -.020+y*math.cos(tilt)-z*math.sin(tilt),
                             pivot+y*math.sin(tilt)+z*math.cos(tilt)))
            m.tube("Cap panel seam",seam,.0018,"343338")
    m.ell("Cap button",(0,.006,1.083),(.025,.023,.009),"38373b")

    # Front opening, shoulder straps and armholes are cut into the same wrap.
    top = [(0,.346),(.25,.424),(.56,.490),(.83,.493),(1.00,.474),
           (1.23,.379),(1.51,.331),(1.72,.333),(2.01,.389),
           (2.27,.484),(2.51,.498),(2.84,.487),(math.pi,.483)]
    def height(a):
        for (a0,h0),(a1,h1) in zip(top,top[1:]):
            if a<=a1:
                return h0+(h1-h0)*(a-a0)/(a1-a0)
        return top[-1][1]
    outline = [(.154,.190,.146),(.167,.207,.158),(.21,.213,.164),
               (.28,.214,.165),(.34,.210,.165),(.38,.207,.162),
               (.43,.190,.152),(.48,.159,.127),(.505,.139,.117)]
    def jacket(a,z,side,lift):
        for (z0,x0,y0),(z1,x1,y1) in zip(outline,outline[1:]):
            if z<=z1:
                f=(z-z0)/(z1-z0)
                return (side*(x0+(x1-x0)*f+lift)*math.sin(a),
                        -(y0+(y1-y0)*f+lift)*math.cos(a), z)
    angles = sorted(set([.047]+[a for a,h in top[1:]]+
                        [i*math.pi/(14 if m.low else 26) for i in range(1,14 if m.low else 26)]))
    for side in (-1,1):
        def panel(name,limits,color,lift):
            verts=[]
            faces=[]
            for a in angles:
                for z in limits(a):
                    verts.append(jacket(a,z,side,lift))
            rows=len(limits(angles[0]))
            for i in range(len(angles)-1):
                for j in range(rows-1):
                    k=i*rows+j
                    face=(k,k+rows,k+rows+1,k+1)
                    faces.append(face if side==1 else tuple(reversed(face)))
            m.mesh(name,verts,faces,color,bone="Torso")
        panel("Lime vest panel",lambda a:[.158,.167,.210,.275,.319]+[.319+(height(a)-.319)*f for f in (.22,.43,.65,.85,1)],"c9e040",0)
        for z in (.202,.262):
            panel("Reflective waist band",lambda a,z=z:[z,z+.035],"cfcec0",.0022)
        # High-vis reflective webbing traces the shoulder on both sides of the arm opening.
        for lo,hi in ((.62,.88),(2.28,2.56)):
            aa=[lo,(lo+hi)/2,hi]
            verts=[jacket(a,z,side,.0025) for a in aa for z in (.299,.367,.400,.430,.456,height(a)-.002)]
            faces=[(i,i+6,i+7,i+1) for i in (*range(5),*range(6,11))]
            m.mesh("Reflective shoulder tape",verts,
                   faces if side==1 else [tuple(reversed(f)) for f in faces],"cfcec0",bone="Torso")

    p=(.125,-.139,.380)
    m.box("Clipped radio body",p,(.078,.037,.109),"2e2d30","rubber",bevel=.014,rot=(0,9,30))
    m.box("Radio speaker face",(.133,-.157,.391),(.055,.010,.046),"38373a","rubber",
          bevel=.009,rot=(0,9,30))
    m.tube("Radio antenna",[(.129,-.135,.416),(.138,-.131,.478)],.009,"333235","rubber","Torso")
    if not m.low:
        for z in (.378,.386,.394):
            m.box("Speaker grille",(.136,-.164,z),(.034,.003,.0025),"272729","rubber",
                  bevel=.0005,rot=(0,9,30))
