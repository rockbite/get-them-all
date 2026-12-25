"""Burgundy bellhop with a peaked cap, gilt band and piped waistcoat."""

from math import copysign, cos, pi, radians, sin


def cap_crown(m):
    # The sweatband is oval. Above it the crown flares into a soft rectangle.
    sections = 16 if m.low else 40
    rings = [
        (.957, .248, .212, 2.35, .006),
        (.970, .259, .221, 2.50, .008),
        (1.060, .291, .242, 3.15, .012),
        (1.087, .299, .248, 3.50, .014),
        (1.099, .297, .246, 3.55, .014),
        (1.110, .285, .235, 3.50, .013),
        (1.123, .248, .207, 3.25, .012),
        (1.132, .145, .117, 2.80, .008),
    ]
    if m.low:
        rings = [rings[i] for i in (0, 2, 4, 6)]
    verts = []
    faces = []
    for z, rx, ry, power, rake in rings:
        for i in range(sections):
            a = 2 * pi * i / sections
            x = copysign(abs(cos(a)) ** (2 / power), cos(a))
            y = copysign(abs(sin(a)) ** (2 / power), sin(a))
            verts.append((rx * x, ry * y - .010, z - rake * y))
    for row in range(len(rings) - 1):
        for i in range(sections):
            j = (i + 1) % sections
            base = row * sections
            faces.append((base + i, base + j, base + sections + j, base + sections + i))
    faces.append(tuple(reversed(range(sections))))
    faces.append(tuple(range(len(verts) - sections, len(verts))))
    m.mesh("Burgundy cushion crown", verts, faces, "572E39")


def visor(m):
    # The peak bows down away from the forehead and tapers out at the temples.
    count = 13 if m.low else 29
    verts = []
    for i in range(count):
        a = radians(-83 + 166 * i / (count - 1))
        spread = max(0, cos(a)) ** .72
        for forward, drop in ((0, 0), (.94, -.034), (1, -.040), (.94, -.047), (0, -.011)):
            x = (.253 + .032 * forward * spread) * sin(a)
            y = -.01 - (.218 + .139 * forward * spread) * cos(a)
            z = .917 + drop * spread + .002 * sin(a) ** 2
            verts.append((x, y, z))
    faces = []
    for i in range(count - 1):
        for k in range(5):
            j = (k + 1) % 5
            faces.append((5 * i + k, 5 * i + j, 5 * (i + 1) + j, 5 * (i + 1) + k))
    faces.append(tuple(reversed(range(5))))
    faces.append(tuple(range(len(verts) - 5, len(verts))))
    m.mesh("Curved oxblood leather peak", verts, faces, "392B30", "leather")


def character(m):
    gold = "DCAB60"
    coat = "59313E"
    m.body(coat=coat, sleeves="383739", hands="383739", head="393839", legs="39383A")
    # Bare arms make a single smooth contour below the sleeveless vest.
    import bpy
    for part in m.parts[:]:
        if part.vertex_groups[0].name in ("Arm.L", "Arm.R"):
            m.parts.remove(part)
            bpy.data.objects.remove(part, do_unlink=True)
    arm_profile = [(0, .006, .008), (.007, .032, .036), (.020, .046, .049),
                   (.043, .056, .057), (.080, .059, .061), (.145, .055, .059),
                   (.190, .044, .046), (.221, .021, .027), (.228, .007, .009)]
    for sign, label in [(-1, "L"), (1, "R")]:
        m.lathe("Bare arm " + label, (sign * .230, -.007, .225),
                arm_profile[::2] if m.low else arm_profile, "383739", "skin", "Arm." + label,
                (0, -sign * 13, 0), sides=9 if m.low else 18)
    cap_crown(m)
    m.lathe("Oxblood cap band", (0, -.010, 0), [
        (.903, .243, .210), (.907, .254, .219), (.916, .259, .224),
        (.955, .257, .220), (.972, .252, .217)
    ], "3A292B", "leather")
    visor(m)

    # A flat brass chinstrap hugs the front and terminates beneath two stud heads.
    arc = 10 if m.low else 24
    verts = []
    faces = []
    for i in range(arc + 1):
        a = radians(-63 + 126 * i / arc)
        for z in (.925, .945):
            verts.append((.262 * sin(a), -.010 - .227 * cos(a), z))
    for i in range(arc):
        faces.append((2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1))
    m.mesh("Brass cap chinstrap", verts, faces, gold, "metal")
    for sign in (-1, 1):
        a = radians(sign * 63)
        m.ell("Cap button", (.263 * sin(a), -.010 - .228 * cos(a), .935),
              (.025, .012, .025), gold, "metal", "Head", (0, 0, sign * 61))

    def front(x, z, lift=.006):
        return (x, m.coat_point(x, z, lift), z)

    def panel(name, outline, color, lift):
        m.patch(name, [front(x, z, lift) for x, z in outline], color)

    panel("Inset below the collar",
          [(-.085, .503), (.085, .503), (.061, .456), (0, .360), (-.057, .441)],
          "302629", .005)
    panel("Tie blade",
          [(-.012, .454), (.013, .454), (.023, .414), (.001, .380), (-.022, .411)],
          "46373A", .012)
    panel("Tie knot", [(-.027, .476), (.025, .476), (.014, .447), (-.012, .447)],
          "392E32", .015)
    for sign in (-1, 1):
        panel("Ivory shirt collar",
              [(sign * .091, .503), (sign * .015, .505), (sign * .004, .480),
               (sign * .039, .431), (sign * .080, .471)], "EFE4D0", .017)

    # The gold piping turns up each open edge of the vest and around its neckline.
    for sign in (-1, 1):
        edge = [(sign * x, z) for x, z in
                ((.100, .505), (.082, .475), (.060, .441), (.030, .401),
                 (.013, .375), (.012, .349), (.012, .192), (.016, .179), (.026, .175))]
        m.tube("Gilt vest opening", [front(x, z, .010) for x, z in edge],
               .0055 if m.low else .006, gold, "cloth", "Torso")
    for index, z in enumerate((.214, .283, .351), start=1):
        m.ell("Domed brass button %s" % index, front(.054, z, .013),
              (.022, .011, .022), gold, "metal", "Torso", (0, 0, 12))

    # Leave a break at the front where the two piped edges turn upward.
    count = 16 if m.low else 40
    verts = []
    for i in range(count + 1):
        a = radians(7 + 346 * i / count)
        for z, rx, ry in ((.167, .200, .150), (.172, .205, .155), (.181, .207, .157)):
            verts.append((rx * sin(a), -ry * cos(a), z))
    faces = [(3 * i + row, 3 * i + row + 3, 3 * i + row + 4, 3 * i + row + 1)
             for i in range(count) for row in range(2)]
    m.mesh("Gold hem of the waistcoat", verts, faces, gold, "cloth", "Torso")
