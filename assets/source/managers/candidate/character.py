"""Public Service candidate, with a raised mitten and pleated campaign rosette."""
from math import cos, exp, pi, radians, sin, sqrt

from mathutils import Quaternion


def character(m):
    burgundy = "533a48"
    # Each cuff follows the wrist while the sleeve fattens at the elbow.
    # Rows run from the mitten to the shoulder, with their axes in the XZ plane.
    def sleeve(name, rows, joint):
        sides = 10 if m.low else 22
        vertices = []
        for i, (x,y,z,radius,depth) in enumerate(rows):
            before = rows[max(0,i-1)]
            after = rows[min(len(rows)-1,i+1)]
            dx,dz = after[0]-before[0],after[2]-before[2]
            length = sqrt(dx*dx+dz*dz)
            for j in range(sides):
                angle = 2*pi*j/sides
                vertices.append((x+dz/length*radius*sin(angle),
                                 y-depth*cos(angle),z-dx/length*radius*sin(angle)))
        faces = [tuple(reversed(range(sides)))]
        faces.extend((r*sides+j,r*sides+(j+1)%sides,(r+1)*sides+(j+1)%sides,
                      (r+1)*sides+j) for r in range(len(rows)-1) for j in range(sides))
        faces.append(tuple(range(len(vertices)-sides,len(vertices))))
        m.mesh(name, vertices, faces, burgundy, "cloth", joint)

    sleeve("Waving sleeve", [(-.309,-.068,.509,.051,.057),(-.303,-.063,.501,.062,.062),
          (-.285,-.052,.467,.069,.069),(-.248,-.036,.427,.073,.071),
          (-.210,-.011,.406,.071,.067),(-.170,.005,.414,.044,.050),
          (-.155,.013,.432,.022,.025)], "Arm.L")
    m.ell("Raised ivory hand",(-.321,-.081,.540),(.059,.061,.066),"f6e8d4","skin","Arm.L",
          rot=(0,19,0))
    sleeve("Relaxed sleeve",[(.244,-.014,.253,.046,.052),(.244,-.013,.262,.059,.062),
          (.241,-.010,.293,.069,.070),(.231,-.006,.334,.072,.073),
          (.208,-.003,.394,.066,.070),(.177,.002,.438,.058,.063),
          (.151,.004,.466,.030,.038)], "Arm.R")
    m.ell("Relaxed hand",(.244,-.015,.251),(.051,.053,.045),"393639","skin","Arm.R")
    foot = [(0,.030,.035),(.004,.041,.042),(.015,.060,.058),
            (.046,.075,.072),(.113,.088,.083),(.179,.096,.087),(.215,.090,.083)]
    for sign,side in [(-1,"L"),(1,"R")]:
        m.lathe("Trouser "+side,(sign*.117,0,0),foot,"49353f","cloth","Leg."+side,
                rot=(0,-sign*3,0),sides=12 if m.low else 22)
    m.ell("Face",(0,-.015,.730),(.286,.254,.278),"373638","skin")
    coat = [(.158,.155,.131),(.164,.198,.152),(.177,.217,.164),(.198,.223,.169),
            (.269,.225,.171),(.347,.216,.168),(.413,.195,.156),(.465,.165,.133),
            (.496,.132,.111),(.515,.102,.094)]

    def coat_front(x,z,lift):
        for (z0,rx0,ry0),(z1,rx1,ry1) in zip(coat,coat[1:]):
            if z<=z1:
                f=max(0,(z-z0)/(z1-z0))
                rx=rx0+(rx1-rx0)*f
                ry=ry0+(ry1-ry0)*f
                return -ry*sqrt(max(.012,1-(x/rx)**2))-lift
        return coat_front(x,coat[-1][0],lift)

    jacket=m.lathe("Rounded blazer",(0,0,0),coat,burgundy,"cloth","Torso",
                   sides=24 if m.low else 48)
    for vertex in jacket.data.vertices:
        x,y,z=vertex.co
        # Lift the front panels at their meeting point to open the buttoned hem.
        if y<0 and z<.24:
            front=max(0,-y/.16)
            flare=exp(-((x+.018)/.036)**2)
            vertex.co.z += .034*front*flare*max(0,1-(z-.158)/.082)
    # The dark inner cloth visible between the open tails of the blazer.
    m.lathe("Dark waist",(0,0,.179),[(-.043,.145,.116),(-.029,.182,.139),
            (.018,.185,.146)],"44313a","cloth","Torso",sides=14 if m.low else 24)

    def panel(name, rows, color, lift):
        # Build across the chest curvature so broad panels stay above the coat.
        vertices = []
        for left, right, z in rows:
            for x in (left, (left + right) / 2, right):
                vertices.append((x, coat_front(x, z, lift), z))
        faces = []
        for row in range(len(rows) - 1):
            for column in range(2):
                i = row * 3 + column
                faces.append((i, i + 3, i + 4, i + 1))
        m.mesh(name, vertices, faces, color, "cloth", "Torso")

    panel("Ivory shirt", [(-.108,.109,.491),(-.092,.086,.443),
                           (-.054,.057,.373),(-.015,.013,.294)], "f3e8d8", .016)
    panel("Broad gold tie", [(-.017,.017,.429),(-.015,.015,.405),
                              (-.033,.032,.331),(-.003,.004,.280)], "d5a346", .023)
    panel("Knot", [(-.024,.023,.461),(-.032,.031,.443),(-.016,.014,.416)],
          "c59746", .028)
    panel("Left collar", [(-.099,-.02,.486),(-.079,-.013,.465),
                           (-.06,-.035,.445),(-.053,-.052,.428)], "fff7e8", .031)
    panel("Right collar", [(.018,.10,.486),(.012,.078,.465),(.035,.061,.445),
                            (.052,.054,.428)], "fff7e8", .031)
    panel("Left notched lapel", [(-.130,-.09,.482),(-.153,-.080,.444),
          (-.128,-.065,.422),(-.153,-.059,.411),(-.108,-.049,.373),
          (-.018,-.016,.277)], "5e4452", .028)
    panel("Right notched lapel", [(.091,.13,.482),(.076,.151,.445),
          (.060,.125,.422),(.050,.143,.411),(.026,.104,.370),
          (-.019,.034,.303),(-.024,-.020,.266)], "604552", .030)
    # The overlap closes at the button and opens into a short curved vent.
    vent = [(-.016,.243),(-.015,.221),(-.012,.203)]
    m.tube("Jacket overlap", [(x,coat_front(x,z,.006),z) for x,z in vent],
           .0027,"41303b","cloth","Torso")
    m.ell("Covered jacket button", (-.015, coat_front(-.015,.244,.012), .244), (.018,.009,.019),
          "45303c", "leather", "Torso")

    # The medal sits flush on the rounded breast. Local u/v span its face.
    center = (.122, coat_front(.122, .397, .031), .397)
    across = (.90,.435,0)
    up = (-.053,.109,.993)
    normal = (.432,-.894,.121)

    def medal_point(u,v,d):
        return tuple(center[i]+across[i]*u+up[i]*v+normal[i]*d for i in range(3))

    for sign in (-1,1):
        uv = [(sign*.003,-.012),(sign*.025,-.014),(sign*.043,-.093),
              (sign*.024,-.087),(sign*.013,-.099)]
        m.patch("Gold ribbon tail", [medal_point(u,v,.001) for u,v in uv],
                "d9ad51", "cloth", "Torso")
        stripe = [(sign*.020,-.024),(sign*.024,-.023),(sign*.041,-.092),
                  (sign*.037,-.090)]
        m.patch("Woven red edge", [medal_point(u,v,.003) for u,v in stripe],
                "a74e4a", "cloth", "Torso")
    petals = 9 if m.low else 14
    verts = []
    for radius, depth in ((.031,.001),(.048,.006),(.047,.014),(.030,.021)):
        for k in range(2 * petals):
            a = pi * k / petals
            r = radius * (1 if k%2 else .955)
            verts.append(medal_point(r*cos(a),r*sin(a),depth+(.002 if k%2 else 0)))
    n = 2 * petals
    faces = [(row*n+i,row*n+(i+1)%n,(row+1)*n+(i+1)%n,(row+1)*n+i)
             for row in range(3) for i in range(n)]
    m.mesh("Pleated claret rosette",verts,faces,"a44841","cloth","Torso",False)
    m.lathe("Gold rosette medallion",medal_point(0,0,.020),
            [(-.003,.027,.027),(.001,.031,.031),(.008,.030,.030),(.010,.025,.025)],
            "f0c777","metal","Torso",rot=(83,0,26),sides=12 if m.low else 26)

    # The suit fronts toward the audience while the far arm is held out sideways.
    turn = Quaternion((0,0,1), radians(8))
    for part in m.parts:
        if part.vertex_groups[0].name == "Torso":
            part.location = turn @ part.location
            part.rotation_euler = (turn @ part.rotation_euler.to_quaternion()).to_euler()
