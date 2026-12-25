from math import cos, pi, sin


def character(m):
    m.body(coat="505039", sleeves="4d4f39", legs="393735", hands="393735", head="373538")
    for sign, side in [(-1, "L"), (1, "R")]:
        leg = "Leg." + side
        m.lathe("Trouser " + side, (sign * .10, 0, .06), [
            (0, .06, .065), (.008, .071, .074), (.10, .077, .078), (.143, .069, .071)
        ], "4c4d36", bone=leg)
        m.box("Cargo pocket " + side, (sign * .143, -.046, .113), (.073, .044, .071),
              "54553d", bone=leg, rot=(0, 0, sign * 35))
        m.box("Cargo flap " + side, (sign * .148, -.053, .145), (.077, .046, .028),
              "57583f", bone=leg, rot=(0, 0, sign * 35))

    def on_coat(name, outline, color, lift):
        pts = [(x, m.coat_point(x, z, lift), z) for x, z in outline]
        m.patch(name, pts, color, depth=lift)

    on_coat("Dark inner shirt", [(-.082, .47), (0, .471), (.082, .47), (.045, .408), (0, .356), (-.045, .408)], "343430", .020)
    for sign, side in [(-1, "L"), (1, "R")]:
        coords = [(.001, .355), (.046, .443), (.101, .465), (.143, .44),
                  (.115, .391), (.083, .399), (.084, .382)]
        on_coat("Notched collar " + side, [(sign * x, z) for x, z in coords], "595b41", .016)
        coords = [(.04, .329), (.155, .329), (.154, .234), (.146, .222), (.052, .221), (.041, .230)]
        on_coat("Bellows pocket " + side, [(sign * x, z) for x, z in coords], "595a40", .015)
        coords = [(.039, .34), (.156, .34), (.154, .308), (.096, .299), (.041, .307)]
        on_coat("Scalloped flap " + side, [(sign * x, z) for x, z in coords], "585a40", .024)
    on_coat("Center front seam", [(-.009, .362), (.004, .354), (.004, .179), (-.006, .180)],
            "474934", .004)

    m.lathe("Bound beret band", (0, -.01, .84), [
        (-.01, .256, .239), (-.005, .266, .25), (.015, .27, .251), (.031, .256, .241)
    ], "393c2c", rot=(0, 3, 0))

    # Successive cloth sections lean toward the high side of the beret.
    rings = [
        (.837, .266, .248, -.006, .012),
        (.866, .297, .266, -.017, .071),
        (.894, .307, .268, -.016, .079),
        (.945, .294, .259, -.006, .091),
        (.990, .249, .224, .007, .082),
        (1.031, .188, .171, .029, .059),
        (1.062, .106, .103, .052, .030),
        (1.071, .028, .032, .073, .007),
    ]
    count = 16 if m.low else 36
    verts = []
    for z, rx, ry, offset, slope in rings:
        for i in range(count):
            angle = 2 * pi * i / count
            verts.append((offset + rx * sin(angle), -.01 - ry * cos(angle),
                          z + slope * sin(angle) + .007 * cos(angle)))
    faces = [tuple(reversed(range(count)))]
    for r in range(len(rings) - 1):
        for i in range(count):
            a, b = r * count + i, r * count + (i + 1) % count
            faces.append((a, b, b + count, a + count))
    faces.append(tuple(range(len(verts) - count, len(verts))))
    m.mesh("Swept wool beret", verts, faces, "444835")

    # The shield follows the right brow and is pillowed slightly at its center.
    shield = [(-.046, .042), (-.021, .048), (0, .056), (.022, .048), (.047, .043),
              (.045, -.013), (.034, -.036), (.008, -.056), (0, -.060),
              (-.033, -.043), (-.047, -.024)]
    def badge_pt(u, v, relief):
        return (.207 + u * .80, -.199 + u * .68 + v * .12 - relief, 1.009 + v)
    verts = [badge_pt(u, v, 0) for u, v in shield] + [
        badge_pt(.87 * u, .87 * v, .007) for u, v in shield] + [badge_pt(0, 0, .012)]
    n = len(shield)
    faces = []
    for i in range(n):
        j = (i + 1) % n
        faces.extend([(j, i, i+n, j+n), (j+n, i+n, 2*n)])
    m.mesh("Beret shield", verts, faces, "95915c", material="cloth")
