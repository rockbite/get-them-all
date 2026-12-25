from math import cos, pi, sin, sqrt


def character(m):
    teal = "55938d"
    charcoal = "383638"
    mask = "c0d1c9"
    m.body(coat=teal, legs=charcoal, head=charcoal, arms=False)

    def arm_part(name, rows, sign, bone, color, surface):
        # Rings follow the centerline of each arm. Tilting the hem upward on
        # the outside creates the diagonal opening of a loose scrub sleeve.
        sides = 12 if m.low else 26
        vertices, faces = [], []
        for z, cx, cy, rx, ry, tilt in rows:
            for k in range(sides):
                a = 2 * pi * k / sides
                vertices.append((sign * (cx + rx * sin(a)),
                                 cy - ry * cos(a), z + tilt * sin(a)))
        for row in range(len(rows) - 1):
            for k in range(sides):
                i = row * sides + k
                j = row * sides + (k + 1) % sides
                faces.append((i, j, j + sides, i + sides))
        faces.append(tuple(reversed(range(sides))))
        faces.append(tuple(range(len(vertices) - sides, len(vertices))))
        if sign < 0:
            faces = [face[::-1] for face in faces]
        m.mesh(name, vertices, faces, color, surface, bone)

    # Set the shoulder into the neck opening. Its outer edge flows into the
    # upper arm, while the underarm edge falls over the side of the tunic.
    sleeve = [
        (.317, .212, -.004, .052, .061, .021),
        (.319, .215, -.004, .065, .068, .025),
        (.325, .214, -.004, .066, .069, .025),
        (.369, .203, -.004, .063, .071, .023),
        (.408, .189, -.003, .060, .072, .018),
        (.443, .173, -.001, .057, .071, .012),
        (.471, .153,  .001, .054, .067, .007),
        (.496, .129,  .002, .047, .060, .002),
        (.512, .105,  .000, .033, .046, .000),
        (.517, .089,  .000, .012, .028, .000),
    ]
    forearm = [
        (.192, .221, -.013, .013, .016, .000),
        (.197, .224, -.013, .029, .031, .001),
        (.212, .228, -.013, .044, .046, .003),
        (.239, .232, -.012, .053, .054, .007),
        (.273, .230, -.008, .056, .057, .013),
        (.307, .222, -.006, .056, .059, .019),
        (.336, .213, -.004, .056, .060, .022),
        (.358, .204, -.004, .052, .054, .021),
    ]
    for sign, label in ((-1, "L"), (1, "R")):
        bone = "Arm." + label
        arm_part("Scrub sleeve " + label, sleeve, sign, bone, teal, "cloth")
        arm_part("Bare forearm " + label, forearm, sign, bone, charcoal, "skin")

    # A straight-walled theatre cap, tipped back and slightly to the right.
    # The band has its own raised edge and the recessed seam runs all the way around.
    cap_sides = 18 if m.low else 40
    def cap_piece(name, profile, color, close_top=False):
        vertices, faces = [], []
        for height, radius in profile:
            t = height / .239
            for k in range(cap_sides):
                a = 2 * pi * k / cap_sides
                x = .292 * radius * sin(a) + .018 * t
                y = -.009 - .275 * radius * cos(a) + .023 * t
                tilt = .128 * cos(a) - .013 * sin(a) + .052 * max(0, -cos(a))
                z = .750 + height + .024 * t + tilt * radius * (1 - .45 * t)
                vertices.append((x, y, z))
        for row in range(len(profile) - 1):
            for k in range(cap_sides):
                i = row * cap_sides + k
                j = row * cap_sides + (k + 1) % cap_sides
                faces.append((i, j, j + cap_sides, i + cap_sides))
        if close_top:
            faces.append(tuple(range(len(vertices) - cap_sides, len(vertices))))
        m.mesh(name, vertices, faces, color)

    cap_piece("Scrub cap turned lower band", [
        (.000, .963), (.002, .990), (.008, 1.006),
        (.018, 1.008), (.055, .995), (.062, .993),
    ], "609b94")
    cap_piece("Band edge catching the light", [
        (.060, .993), (.063, .994), (.065, .990),
    ], "72aaa1")
    cap_piece("Inset seam above band", [
        (.063, .988), (.068, .982), (.078, .978),
    ], "427b74")
    cap_piece("Straight sided scrub crown", [
        (.001, .951), (.060, .955), (.073, .968), (.079, .978), (.166, .943), (.190, .927),
        (.208, .892), (.225, .827), (.235, .734), (.239, .500), (.239, .130),
    ], "639c96", close_top=True)

    def face_point(a, z, lift):
        width = sqrt(max(.012, 1 - ((z - .729) / .280) ** 2))
        return ((.279 * width + lift) * sin(a), -.015 - (.254 * width + lift) * cos(a), z)

    # A tailored fabric panel gathers under the chin and stretches over the cheeks.
    steps = 7 if m.low else 16
    levels = [(0, .006), (.055, .013), (.13, .016), (.38, .019), (.58, .023),
              (.72, .022), (.84, .020), (.89, .014), (.96, .016), (1, .012)]
    if m.low:
        levels = [levels[i] for i in (0, 2, 4, 7, 9)]
    vertices, faces = [], []
    for t, depth in levels:
        for k in range(steps + 1):
            side = (2 * k / steps - 1)
            a = side * (.895 + .020 * cos((t - .5) * pi))
            z0 = .463 + .045 * side * side
            z1 = .657 - .011 * side * side
            z = z0 + t * (z1 - z0)
            vertices.append(face_point(a, z, depth + .004 * cos(side * pi * .5)))
    for row in range(len(levels) - 1):
        for k in range(steps):
            i = row * (steps + 1) + k
            faces.append((i, i + 1, i + steps + 2, i + steps + 1))
    m.mesh("Molded face mask", vertices, faces, mask)

    def fabric_band(name, stations, color):
        vertices, faces = [], []
        for a, z, width, lift in stations:
            for offset in (-width / 2, width / 2):
                vertices.append(face_point(a, z + offset, lift))
        for i in range(0, len(vertices) - 2, 2):
            faces.append((i, i + 2, i + 3, i + 1))
        m.mesh(name, vertices, faces, color)

    for sign, label in ((-1, "L"), (1, "R")):
        anchor = 2.05
        for upper in (True, False):
            stations = []
            for k in range(5 if m.low else 10):
                t = k / (4 if m.low else 9)
                a = sign * (.887 + t * (anchor - .887))
                z = (.637 + .129 * t ** 1.25 if upper else .517 + .249 * t ** 2.4)
                stations.append((a, z, .017 + .004 * t, .008))
            fabric_band(("Upper" if upper else "Lower") + " mask elastic " + label,
                        stations if sign > 0 else stations[::-1], "cbd7d0")
        # Stitched vertical binding at the mask-to-elastic join.
        seam = [face_point(sign * (.897 + .021 * sin(pi*t)), .509 + .136 * t, .016)
                for t in (0, .18, .50, .82, 1)]
        m.tube("Mask edge " + label, seam, .0055, "b6c8bf")

        m.lathe("Scrub trouser cuff " + label, (sign * .101, -.002, 0), [
            (.065, .061, .067), (.069, .075, .080), (.079, .078, .082),
            (.137, .087, .089), (.185, .094, .093), (.207, .085, .084),
        ], "66918b", "cloth", "Leg." + label, sides=9 if m.low else 18)

    def strip(name, rows, color, lift):
        vertices, faces = [], []
        spans = 3 if m.low else 6
        for z, left, right in rows:
            for k in range(spans + 1):
                x = left + (right - left) * k / spans
                vertices.append((x, m.coat_point(x, z, lift), z))
        for row in range(len(rows) - 1):
            for k in range(spans):
                i = row * (spans + 1) + k
                faces.append((i, i + 1, i + spans + 2, i + spans + 1))
        m.mesh(name, vertices, faces, color, "cloth", "Torso")

    # Rounded V insert conforms to the bell-shaped upper torso.
    collar = [(.376, .003), (.390, .019), (.421, .055), (.450, .077),
              (.478, .091), (.508, .098)]
    strip("Folded V-neck binding", [(z, -w, w) for z, w in collar], "598a84", .006)
    strip("Dark V-neck opening", [(z+.014, -w*.88, w*.88) for z, w in collar],
          charcoal, .008)

    for side, label in ((-1, "L"), (1, "R")):
        def pocket(name, rows, color, lift):
            strip(name + " " + label, [(z, min(side*x, side*y), max(side*x, side*y))
                                       for z, x, y in rows], color, lift)
        pocket("Lower scrub pocket", [
            (.203, .072, .132), (.207, .061, .143), (.217, .058, .146),
            (.280, .058, .147), (.291, .061, .145)
        ], "60938c", .008)
        pocket("Pocket welt", [
            (.273, .064, .142), (.277, .057, .148), (.289, .057, .148), (.294, .059, .145)
        ], "71a29b", .010)
