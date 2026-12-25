"""Transit dispatcher in an open blue vest with a padded talkback headset."""

from math import cos, pi, sin


def character(m):
    charcoal = "333234"
    vest = "4D82B3"
    headset = "393739"
    # The dispatcher wears a sleeveless vest over the plain, unbroken clay arms.
    m.ell("Face", (0, -.015, .729), (.279, .254, .280), "383739", "skin")
    m.lathe("Blue vest", (0, 0, 0), [
        (.163, .174, .137), (.169, .195, .150), (.184, .202, .153),
        (.276, .208, .158), (.370, .204, .157), (.431, .184, .144),
        (.484, .148, .115), (.516, .110, .089),
    ], vest, bone="Torso", sides=16 if m.low else 32)
    for sign, label in [(-1, "L"), (1, "R")]:
        m.lathe("Arm " + label, (sign * .227, -.016, .214), [
            (0, .019, .029), (.012, .039, .043), (.030, .053, .054),
            (.075, .057, .060), (.137, .054, .059), (.193, .043, .051),
            (.230, .022, .032), (.242, .010, .015),
        ], charcoal, "skin", "Arm." + label, (0, -sign * 12, 0),
                sides=9 if m.low else 20)
        m.lathe("Leg " + label, (sign * .101, -.003, 0), [
            (0, .032, .039), (.008, .047, .054), (.030, .058, .062),
            (.135, .067, .074), (.205, .072, .075),
        ], charcoal, "skin", "Leg." + label, sides=9 if m.low else 18)

    # The undershirt follows the chest curvature, widening into the scooped neck.
    profile = [
        (.157, .039), (.167, .050), (.175, .039), (.187, .030), (.205, .029), (.236, .028),
        (.300, .028), (.342, .030), (.378, .042), (.423, .061),
        (.465, .082), (.491, .086), (.511, .074),
    ]
    m.lathe("Undershirt hem", (0, 0, 0), [
        (.148, .141, .109), (.153, .172, .133), (.164, .193, .149),
        (.173, .192, .146),
    ], charcoal, "skin", "Torso")
    verts, faces = [], []
    count = 6 if m.low else 12
    for z, half_width in profile:
        for i in range(count + 1):
            x = (2 * i / count - 1) * half_width
            verts.append((x, m.coat_point(x, z, .005), z))
    for row in range(len(profile) - 1):
        for i in range(count):
            a = row * (count + 1) + i
            faces.append((a, a + 1, a + count + 2, a + count + 1))
    m.mesh("Visible shirt between open vest fronts", verts, faces,
           charcoal, "cloth", "Torso")

    # Broad padded band, rounded across its width and tightly fitted to the crown.
    segments, sides = (14, 6) if m.low else (32, 12)
    verts, faces = [], []
    for i in range(segments + 1):
        angle = pi * i / segments
        for j in range(sides):
            cross = 2 * pi * j / sides
            x = (.280 + .023 * cos(cross)) * cos(angle)
            z = .734 + (.280 + .023 * cos(cross)) * sin(angle)
            verts.append((x, -.037 + .057 * sin(cross), z))
    for i in range(segments):
        for j in range(sides):
            k = (j + 1) % sides
            a, b = i * sides, (i + 1) * sides
            faces.append((a+j, a+k, b+k, b+j))
    m.mesh("Padded over-head band", verts, faces, headset, "rubber")

    for side in (-1, 1):
        def cup(name, base, rings, color, material):
            m.lathe(name, (side * base, -.018, .737), rings, color, material,
                    "Head", (0, side * 90, 0))
        cup("Soft inner ear cushion", .238, [
            (0, .081, .063), (.006, .100, .078),
            (.020, .106, .081), (.033, .101, .080),
        ], "302E31", "rubber")
        cup("Rounded earpiece", .261, [
            (0, .100, .078), (.010, .109, .083), (.032, .110, .084),
            (.053, .100, .078), (.063, .075, .061), (.065, .040, .036),
        ], "464345", "rubber")

    boom = [
        (.289, -.062, .687), (.289, -.088, .675), (.278, -.116, .661),
        (.257, -.150, .645), (.232, -.184, .631), (.203, -.212, .621),
        (.167, -.236, .616), (.135, -.249, .615),
    ]
    m.tube("Flexible microphone boom", boom[::2] + [boom[-1]] if m.low else boom,
           .016, "444143", "rubber")
    m.box("Foam microphone", (.111, -.254, .616), (.108, .065, .068),
          "454244", "rubber", "Head", .031, (0, -4, 10))
