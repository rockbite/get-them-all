"""Single-breasted charcoal suit, dark acetate spectacles and an attaché case."""
from math import cos, radians, sin


def tailored_panel(m, name, rows, color, lift):
    vertices = []
    columns = 3 if m.low else 6
    for z, left, right in rows:
        for column in range(columns):
            t = column / (columns - 1)
            x = left + (right - left) * t
            vertices.append((x, m.coat_point(x, z, lift), z))
    faces = []
    for i in range(len(rows) - 1):
        for j in range(columns - 1):
            p = columns * i + j
            faces.append((p, p + 1, p + columns + 1, p + columns))
    m.mesh(name, vertices, faces, color, "cloth", "Torso")


def glasses(m):
    # Each rim rounds inward around a recessed, opaque smoked lens.
    contour = [(-.079,.052),(.061,.052),(.076,.046),(.082,.035),(.073,-.027),
               (.067,-.041),(.055,-.048),(-.052,-.048),(-.065,-.043),
               (-.073,-.033),(-.087,.026),(-.087,.039)]
    for sign in (-1, 1):
        def at(u, v, relief):
            x = sign * (.112 + u)
            return (x, -.282 + .9 * x*x - relief, .746 + v)
        vertices = []
        rings = ((1,1,-.005),(1,1,.004),(.95,.92,.010),(.81,.73,.010),
                 (.76,.66,.005),(.76,.66,-.004))
        for sx, sz, relief in rings:
            vertices.extend(at(u*sx, v*sz, relief) for u, v in contour)
        n = len(contour)
        faces = []
        for j in range(len(rings)):
            for i in range(n):
                a = j*n+i
                b = j*n+(i+1)%n
                c = ((j+1)%len(rings))*n
                face = (a,b,c+(i+1)%n,c+i)
                faces.append(face[::-1] if sign == 1 else face)
        m.mesh("Thick acetate rim", vertices, faces, "28282b", "rubber")
        lens = [at(u*.83,v*.78,-.001) for u,v in contour] + [at(0,0,.004)]
        faces = [(n,(i+1)%n,i) for i in range(n)]
        m.mesh("Smoke lens",lens,[f if sign == 1 else f[::-1] for f in faces],
               "38383a","lens")
        m.tube("Acetate temple",[(sign*.185,-.248,.772),(sign*.216,-.202,.770),
               (sign*.246,-.142,.759),(sign*.254,-.125,.758)], .013,"2e2c2e","rubber")
    m.tube("Saddle bridge",[(-.032,-.284,.763),(-.017,-.287,.769),
           (.017,-.287,.769),(.032,-.284,.763)],.010,"28282b","rubber")


def briefcase(m):
    cx, cy = .242, -.012
    angle = radians(-15)
    def position(x, y, z):
        return (cx + x*cos(angle) - y*sin(angle), cy + x*sin(angle) + y*cos(angle), z)

    # Form a rounded leather shell with a small recessed joint around the lid.
    center_z, length, height = .130, .224, .163
    corner = .024
    segments = 2 if m.low else 4
    vertices = []
    rings = [(-.042,.012),(-.040,.006),(-.034,.001),(-.025,0),(.012,0),
             (.015,.002),(.018,0),(.028,0),(.034,.002),(.039,.007),(.040,.012)]
    for x, inset in rings:
        radius = corner - inset
        for side_y, side_z, start in ((1,1,0),(-1,1,90),(-1,-1,180),(1,-1,270)):
            corner_y = side_y * (length/2 - corner)
            corner_z = center_z + side_z * (height/2 - corner)
            for step in range(segments + 1):
                a = radians(start + 90*step/segments)
                vertices.append(position(x, corner_y + radius*cos(a), corner_z + radius*sin(a)))
    sides = 4*(segments + 1)
    faces = [tuple(reversed(range(sides)))]
    for ring in range(len(rings) - 1):
        for i in range(sides):
            a = ring*sides + i
            b = ring*sides + (i+1)%sides
            faces.append((a,b,b+sides,a+sides))
    faces.append(tuple(range(len(vertices)-sides,len(vertices))))
    m.mesh("Rounded attaché case",vertices,faces,"403c3d","leather","Arm.R")
    handle = [(0,-.051,.204),(0,-.050,.220),(0,-.046,.228),
              (0,-.036,.232),(0,.036,.232),(0,.046,.228),
              (0,.050,.220),(0,.051,.204)]
    m.tube("Short leather handle",[position(*p) for p in handle],.010,"353134","leather","Arm.R")


def character(m):
    m.body(coat="323236", sleeves="343438", legs="2e2e32", hands="383639",head="39383a")
    for part in m.parts:
        if part.name == "Hand R":
            part.location.x = .235
            part.scale = (.86, .86, .88)
        elif part.name == "Sleeve R":
            part.location.x += .013
            part.rotation_euler.y = radians(-22)
        elif part.name == "Coat":
            for vertex in part.data.vertices:
                x, y, z = vertex.co
                if y < -.07 and z < .20:
                    vertex.co.z += .023 * max(0, 1 - abs(x)/.068) * max(0, (.20-z)/.046)
    tailored_panel(m, "Shirt front", [(.280,-.004,.004),(.416,-.066,.065),
                   (.505,-.102,.101)], "eae4da",.010)
    tailored_panel(m, "Silk tie", [(.286,-.002,.002),(.320,-.026,.025),
                   (.407,-.016,.014),(.435,-.011,.011)], "315b59",.018)
    tailored_panel(m,"Windsor knot",[(.411,-.013,.013),(.432,-.024,.024),
                   (.452,-.015,.015)],"38605d",.021)
    for sign in (-1,1):
        def panel(name, rows, pigment, lift):
            fitted = [(z,min(sign*a,sign*b),max(sign*a,sign*b)) for z,a,b in rows]
            tailored_panel(m,name,fitted,pigment,lift)
        panel("Jacket skirt",[(.148,.069,.095),(.154,.044,.146),
              (.165,.024,.176),(.188,.009,.188),(.228,.001,.193),
              (.278,.000,.194),(.340,.026,.189),(.399,.110,.172),
              (.424,.147,.160)],"36363a",.0045)
        panel("Shirt collar",[(.400,.047,.049),(.434,.017,.070),
              (.476,.008,.095),(.503,.025,.089)],"f3ede4",.023)
        panel("Notched lapel",[(.278,.002,.005),(.324,.019,.054),
              (.391,.050,.126),(.410,.061,.114),(.412,.064,.140),
              (.465,.085,.153),(.493,.090,.124)],"3e3d41",.016)
    m.ell("Horn button",(.006,m.coat_point(.006,.257,.013),.257),
          (.015,.009,.015),"302e30","rubber","Torso")
    glasses(m)
    briefcase(m)
