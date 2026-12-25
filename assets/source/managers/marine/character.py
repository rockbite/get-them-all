"""Olive field helmet, raised smoke goggles, and a three-pocket sand chest rig."""
from math import cos, pi, sin


def character(m):
    olive, fabric, edging = "68694b", "575b43", "515437"
    sand, webbing, pocket = "ba965e", "bb955a", "c6a06a"
    m.body(coat=fabric, sleeves="62664b", legs="393a35", hands="353536", head="39383a")
    count = 16 if m.low else 48

    # The rolled lip rises across the eyebrows and drops below the temples.
    def ring_shell(name, rows, color, material, cap_bottom=False, cap_top=False):
        verts = []
        for rx, ry, height, lift in rows:
            for i in range(count):
                a = 2 * pi * i / count
                brow = min(1, max(0, (cos(a) - .25) / .48))
                brow = brow * brow * (3 - 2 * brow)
                verts.append((rx * sin(a), -.015 - ry * cos(a), height + lift * brow))
        faces = [tuple(reversed(range(count)))] if cap_bottom else []
        for row in range(len(rows) - 1):
            for i in range(count):
                j = (i + 1) % count
                first = row * count
                faces.append((first + i, first + j, first + count + j, first + count + i))
        if cap_top:
            faces.append(tuple(range(len(verts) - count, len(verts))))
        m.mesh(name, verts, faces, color, material, "Head")

    ring_shell("Helmet flared lower edge", [
        (.275, .255, .703, .113), (.306, .281, .708, .113),
        (.316, .291, .722, .113), (.314, .289, .745, .107),
        (.300, .281, .770, .088)], edging, "rubber", cap_bottom=True)
    ring_shell("Ballistic helmet shell", [
        (.311, .287, .722, .114), (.315, .290, .738, .110),
        (.309, .285, .784, .075), (.301, .278, .840, .024),
        (.288, .269, .890, .003), (.265, .250, .937, 0),
        (.225, .213, .984, 0), (.165, .157, 1.030, 0),
        (.089, .084, 1.058, 0), (.012, .012, 1.069, 0)], olive, "cloth", cap_top=True)
    ring_shell("Olive elastic headband", [
        (.305, .284, .798, .070), (.312, .289, .800, .070),
        (.308, .288, .824, .068), (.303, .284, .855, .057),
        (.296, .276, .861, .050)], "57593d", "cloth")

    # Both goggles wrap around the crown and rake back onto its dome.
    def front_y(x, z):
        return -.252 + .44 * (abs(x) - .115) + .64 * (z - .934) + .55 * (abs(x) - .115) ** 2

    for side, limb in [(-1, "L"), (1, "R")]:
        verts = []
        steps = 14 if m.low else 40
        def goggle_ring(scale, raise_y):
            line = []
            for i in range(steps):
                a = 2 * pi * i / steps
                u = (1 if cos(a) > 0 else -1) * abs(cos(a)) ** .56
                v = (1 if sin(a) > 0 else -1) * abs(sin(a)) ** .56
                # Near the nose the lower corners are tapered toward the bridge.
                x = side * (.115 + scale * (.099 * u + .010 * max(0, -v)))
                z = .934 + scale * (.075 * v - .005 * u)
                line.append((x, front_y(x, z) - raise_y, z))
            return line

        for scale, raise_y in [(1.00, .008), (1.045, .022), (1., .036), (.81, .039), (.77, .032)]:
            verts.extend(goggle_ring(scale, raise_y))
        faces = []
        for row in range(4):
            for i in range(steps):
                j = (i + 1) % steps
                first = row * steps
                poly = (first + i, first + j, first + steps + j, first + steps + i)
                faces.append(poly if side > 0 else poly[::-1])
        m.mesh("Rolled protective eyecup " + limb, verts, faces, "303032", "rubber", "Head")
        edge = goggle_ring(.78, .032)
        center = (side * .115, front_y(side * .115, .934) - .038, .934)
        lens_faces = [(i, (i + 1) % steps, steps) for i in range(steps)]
        if side < 0:
            lens_faces = [face[::-1] for face in lens_faces]
        m.mesh("Smoked lens " + limb, edge + [center], lens_faces, "302f32", "lens", "Head")
        m.box("Strap adjuster " + limb, (side * .300, .023, .833),
              (.023, .073, .070), edging, "rubber", "Head", .009)
    bridge = [(-.049,.964),(-.026,.974),(0,.969),(.026,.974),(.049,.964),
              (.033,.925),(.016,.930),(0,.938),(-.016,.930),(-.033,.925)]
    m.patch("Molded goggle saddle", [(x,front_y(x,z)-.031,z) for x,z in bridge],
            "303032", "rubber", "Head", .022)
    def coat_panel(name, outline, color):
        cx = sum(x for x, z in outline) / len(outline)
        cz = sum(z for x, z in outline) / len(outline)
        vertices = []
        faces = []
        for scale in (1, .52):
            for x, z in outline:
                x, z = cx + (x-cx)*scale, cz + (z-cz)*scale
                vertices.append((x,m.coat_point(x,z,.007),z))
        n = len(outline)
        vertices.append((cx,m.coat_point(cx,cz,.007),cz))
        for i in range(n):
            j = (i+1) % n
            faces += [(i,j,n+j,n+i),(n+i,n+j,2*n)]
        m.mesh(name,vertices,faces,color,"cloth","Torso")

    coat_panel("Undershirt neckline", [(0,.408),(.070,.469),(.052,.491),
               (-.052,.491),(-.070,.469)], "3d4037")
    coat_panel("Sand chest panel", [(-.157,.317),(0,.314),(.157,.317),
               (.143,.368),(.095,.381),(0,.381),(-.095,.381),(-.143,.368)], sand)

    m.lathe("Waist of chest rig", (0, -.001, .299), [(-.047, .181, .145),
            (-.039, .215, .149), (.032, .209, .158), (.042, .192, .145)], sand, "cloth", "Torso")
    for side, limb in [(-1, "L"), (1, "R")]:
        points = []
        for x, y, z, width in [(side*.125,-.154,.288,.053), (side*.108,-.153,.377,.053),
                                 (side*.103,-.140,.415,.055), (side*.119,-.095,.475,.052),
                                 (side*.135,-.015,.492,.052), (side*.120,.079,.474,.052),
                                 (side*.111,.141,.391,.053), (side*.120,.152,.301,.053)]:
            points.extend([(x-width/2,y,z), (x+width/2,y,z)])
        faces = [(i, i+1, i+3, i+2) for i in range(0, len(points)-2, 2)]
        m.mesh("Woven shoulder strap " + limb, points, faces, webbing, "cloth", "Torso")
        m.lathe("Fatigue trouser " + limb, (side*.111, .002, .122), [
            (-.049,.073,.078), (-.040,.080,.083), (.050,.091,.090),
            (.092,.088,.089)], fabric, "cloth", "Leg."+limb)
        m.box("Cargo pocket " + limb, (side*.170,-.016,.150), (.048,.103,.076),
              olive,"cloth","Leg."+limb,.014)
    for i in (-1,0,1):
        angle = i * 17
        x = i * .106
        y = -.162 + abs(i) * .019
        m.box("Chest pocket " + str(i), (x,y,.291), (.102,.066,.135),
              pocket,"cloth","Torso",.014,(0,0,angle))
        m.box("Pocket flap " + str(i), (x+i*.003,y-.020,.324), (.097,.042,.059),
              "c9a570","cloth","Torso",.013,(0,0,angle))
        if not m.low:
            m.ell("Pocket snap " + str(i), (x+i*.009,y-.042,.306),(.006,.003,.006),
                  "a48551","metal","Torso")
