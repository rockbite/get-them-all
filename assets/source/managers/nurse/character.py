"""Periwinkle scrubs with a bound V neck, rounded short sleeves and clipped ID."""

from math import cos, pi, sin, sqrt


# Each ring specifies the height, width radius and depth radius of the tunic.
TUNIC = [
    (.160, .164, .126), (.164, .190, .142), (.172, .209, .155),
    (.187, .216, .158), (.295, .211, .160), (.370, .201, .156),
    (.430, .187, .146), (.486, .158, .126), (.535, .116, .095)
]


def section(z):
    for (lo, x0, y0), (hi, x1, y1) in zip(TUNIC, TUNIC[1:]):
        if z <= hi:
            t = max(0, (z-lo)/(hi-lo))
            return x0+(x1-x0)*t, y0+(y1-y0)*t
    return TUNIC[-1][1:]


def rings(m, name, loops, color, material, bone, cap_bottom=False, cap_top=False):
    size = len(loops[0])
    faces = []
    for j in range(len(loops)-1):
        for i in range(size):
            a = j*size+i
            b = j*size+(i+1)%size
            faces.append((a,b,b+size,a+size))
    if cap_bottom:
        faces.append(tuple(reversed(range(size))))
    if cap_top:
        faces.append(tuple(range((len(loops)-1)*size, len(loops)*size)))
    return m.mesh(name, [v for ring in loops for v in ring], faces, color, material, bone)


def character(m):
    scrub = "576aad"
    skin = "363436"
    sides = 14 if m.low else 40
    angles = [2*pi*i/sides for i in range(sides)]

    # The neckline is cut into the same tunic surface. Its black inset meets the
    # binding edge point for point, and continues under the head around the back.
    def neck_z(t):
        return .423 + .112 * (abs(sin(t)) if cos(t) > 0 else 1)

    def tunic_loop(height, outset=0):
        loop = []
        for t in angles:
            z = height(t)
            rx, ry = section(z)
            loop.append(((rx+outset)*sin(t), -(ry+outset)*cos(t), z))
        return loop

    torso_rows = (TUNIC[0], TUNIC[2], TUNIC[5]) if m.low else TUNIC[:6]
    loops = [tunic_loop(lambda t: z) for z, _, _ in torso_rows]
    for blend in ((.55, 1) if m.low else (.45, .78, 1)):
        loops.append(tunic_loop(lambda t: .370 + (neck_z(t)-.020-.370)*blend))
    rings(m, "Scrub tunic", loops, scrub, "cloth", "Torso", cap_bottom=True)
    seam = tunic_loop(lambda t: neck_z(t), .0015)
    rings(m, "V neck binding", [loops[-1], tunic_loop(lambda t: neck_z(t)-.013, .0015), seam],
          "6375b7", "cloth", "Torso")
    neck_top = [(.095*sin(t), -.080*cos(t), .546) for t in angles]
    rings(m, "Neck inside tunic", [seam, neck_top], skin, "skin", "Torso", cap_top=True)
    m.ell("Face", (0,-.015,.739), (.279,.254,.270), skin, "skin")
    m.ell("Side ponytail", (.218,.137,.567), (.096,.096,.097), skin, "skin")

    for sign, side in [(-1, "L"), (1, "R")]:
        arm = "Arm." + side
        leg = "Leg." + side
        # Successive section centers move medially all the way under the chin;
        # the top cut is entirely inside the tunic. Cuffs rise over the outer arm.
        sleeve = []
        sleeve_rows = [
            (.313,.215,.053,.067,.018), (.318,.216,.059,.073,.020),
            (.329,.214,.061,.075,.019), (.365,.201,.060,.075,.017),
            (.406,.183,.058,.072,.013), (.447,.161,.053,.067,.009),
            (.478,.141,.046,.062,.006), (.505,.119,.038,.052,.003),
            (.525,.100,.030,.044,0), (.544,.074,.020,.031,0),
        ]
        if m.low:
            sleeve_rows = [sleeve_rows[i] for i in (0, 2, 4, 6, 9)]
        for z, center, rx, ry, tilt in sleeve_rows:
            sleeve.append([(sign*center+rx*sin(t), -.005-ry*cos(t), z+tilt*sign*sin(t)+.012*max(0, min(1, (.46-z)/.08)))
                           for t in angles[::2]])
        rings(m, "Short sleeve " + side, sleeve, scrub, "cloth", arm, True, True)
        m.lathe("Rounded forearm " + side, (sign*.224,-.002,.016), [
            (.201,.009,.013), (.205,.027,.033), (.216,.042,.048),
            (.236,.051,.054), (.270,.056,.060), (.306,.055,.063),
            (.332,.050,.058), (.349,.037,.046)
        ][::2 if m.low else 1], skin, "skin", arm, sides=8 if m.low else 24)
        m.lathe("Foot " + side, (sign*.099,-.003,0), [
            (.005,.018,.027), (.009,.038,.045), (.019,.054,.056),
            (.040,.066,.069), (.074,.077,.077), (.118,.078,.079),
            (.148,.064,.064)
        ][::2 if m.low else 1], skin, "rubber", leg, sides=8 if m.low else 24)
        m.lathe("Scrub trousers " + side, (sign*.099,0,0), [
            (.095,.076,.078), (.099,.081,.084), (.118,.084,.087),
            (.157,.085,.086), (.190,.078,.081)
        ][::2 if m.low else 1], "52619e", "cloth", leg, sides=8 if m.low else 24)

    def at(x,z,lift):
        rx, ry = section(z)
        return x, -ry*sqrt(max(0,1-(x/rx)**2))-lift, z

    def panel(name, rows, color, lift):
        vertices = []
        faces = []
        samples = (0,.5,1) if m.low else (0,.25,.5,.75,1)
        count = len(samples)
        for z,left,right in rows:
            i = len(vertices)
            vertices.extend(at(left+(right-left)*t,z,lift) for t in samples)
            if i:
                faces.extend((j-count,j-count+1,j+1,j) for j in range(i,i+count-1))
        m.mesh(name, vertices, faces, color, "cloth", "Torso")

    for sign, side in [(-1,"L"), (1,"R")]:
        cx = sign*.111
        panel("Rounded patch pocket " + side, [
            (.203,cx-.035,cx+.035), (.207,cx-.047,cx+.047),
            (.213,cx-.054,cx+.054), (.222,cx-.057,cx+.057),
            (.297,cx-.057,cx+.057), (.302,cx-.052,cx+.052)
        ], "596aab", .004)
        panel("Pocket welt " + side, [
            (.282,cx-.057,cx+.057), (.297,cx-.057,cx+.057), (.302,cx-.052,cx+.052)
        ], "6274b3", .006)

    m.box("Ivory badge", at(.104,.370,.012), (.097,.016,.066), "f6e9d9",
          "ceramic", bevel=.007, rot=(-6,3,22))
    m.box("Badge clip", at(.103,.409,.019), (.022,.018,.040), "434044",
          "rubber", bevel=.007, rot=(-6,3,22))
