"""Transit worker in an open saffron waistcoat and a soft peaked cap."""

from math import cos, pi, radians, sin


def character(m):
    m.ell("Blank head", (0, -.015, .729), (.279, .254, .280), "3a3839", "skin")
    m.lathe("Undershirt", (0, 0, 0), [
        (.151, .148, .119), (.165, .193, .146), (.188, .201, .151),
        (.276, .207, .158), (.370, .204, .156), (.431, .184, .144),
        (.484, .148, .115), (.516, .110, .089)
    ], "333132", "skin", "Torso")
    for side, label in [(-1, "L"), (1, "R")]:
        m.lathe("Trouser leg " + label, (side*.10, 0, 0), [
            (0, .034, .042), (.008, .049, .055), (.028, .058, .065),
            (.12, .068, .072), (.235, .072, .075)
        ], "373536", "skin", "Leg." + label)
        m.lathe("Bare arm " + label, (side*.218, -.005, .20), [
            (0, .011, .012), (.009, .040, .041), (.032, .054, .056),
            (.065, .062, .064), (.107, .064, .066), (.174, .058, .060),
            (.215, .048, .052), (.251, .028, .034), (.259, .012, .016)
        ], "363435", "skin", "Arm." + label, rot=(0, -side*12, 0))

    # One continuous waistcoat drapes from either front edge around the back.
    # The opening widens at the chest and the front hem turns up at the corners.
    rows = [
        (.175, .198, .152, 9), (.182, .211, .161, 6),
        (.204, .215, .164, 5), (.276, .218, .168, 5),
        (.325, .218, .166, 8), (.370, .214, .166, 14),
        (.431, .196, .154, 24), (.484, .157, .125, 34),
        (.514, .120, .096, 42)
    ]
    n = 16 if m.low else 40
    verts = []
    faces = []
    for row, (z, rx, ry, gap) in enumerate(rows):
        for i in range(n + 1):
            t = i / n
            angle = radians(gap) + (2*pi - 2*radians(gap))*t
            corner = max(0, 1 - min(t, 1-t)*22)
            hem = .008 * corner if row == 0 else 0
            verts.append((rx*sin(angle), -ry*cos(angle), z + hem))
            if row and i:
                a = (row-1)*(n+1) + i-1
                faces.append((a, a+1, a+n+2, a+n+1))
    m.mesh("Open curved waistcoat", verts, faces, "ffa130", bone="Torso")

    # The crown narrows under the brow and overhangs its small curved bill.
    m.lathe("Slouched cap crown", (0, -.005, .877), [
        (-.021, .244, .221), (-.008, .273, .252), (.024, .280, .256),
        (.068, .268, .249), (.113, .234, .223), (.145, .184, .177),
        (.170, .118, .115), (.18, .045, .042), (.181, .006, .006)
    ], "343235", rot=(-6, 5, 0))

    steps = 10 if m.low else 22
    verts, faces = [], []
    for row, (span, y, z) in enumerate([
        (.239, -.102, .882), (.246, -.188, .885), (.226, -.275, .878),
        (.202, -.315, .861), (.196, -.314, .852), (.184, -.278, .853)
    ]):
        for i in range(steps+1):
            a = -pi/2 + pi*i/steps
            verts.append((span*sin(a), -.079 + (y+.079)*cos(a),
                          z - .019*sin(a)**2))
            if row and i:
                p = (row-1)*(steps+1) + i-1
                faces.append((p, p+steps+1, p+steps+2, p+1))
    m.mesh("Curved cloth peak", verts, faces, "3b383b")
