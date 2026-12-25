from math import cos, pi, sin


def character(m):
    m.body(coat="353334", legs="302f30", hands="353334", head="39383a")

    def tailoring(name, color, outline, lift):
        m.patch(name, [(x, m.coat_point(x, z, lift), z) for x, z in outline], color)

    shirt = []
    rows = [(.357,.005),(.395,.042),(.432,.068),(.46,.087),(.487,.104),(.507,.108)]
    for z, width in rows:
        for fraction in (-1, -.5, 0, .5, 1):
            x = width*fraction
            shirt.append((x, m.coat_point(x, z, .006), z))
    faces = [(r*5+i,r*5+i+1,r*5+i+6,r*5+i+5) for r in range(len(rows)-1) for i in range(4)]
    m.mesh("Ivory shirt", shirt, faces, "e9dfcb", "cloth", "Torso")
    tailoring("Left notch lapel", "403e3f", [(-.108,.492),(-.144,.449),(-.121,.435),(-.136,.421),(-.019,.326),(-.065,.414)], .012)
    tailoring("Right notch lapel", "403e3f", [(.098,.492),(.143,.453),(.119,.438),(.129,.425),(.018,.337),(.067,.420)], .012)
    tailoring("Black necktie", "282627", [(-.022,.452),(0,.472),(.022,.452),(.013,.429),(.022,.401),(0,.381),(-.019,.401),(-.011,.429)], .010)

    # Follow the shoulders and both sides of the coat with a continuous bias-cut sash.
    count = 24 if m.low else 64
    def stripe(name, low, high, color):
        verts = []
        for i in range(count):
            a = 2*pi*i/count
            s, c = sin(a), cos(a)
            z = .353 + .146*s - .014*c*c
            rx = .212 - .043*max(0,s)**2
            for t in (low, high):
                x = (rx + .009*(1-t*t))*s - .019*t*abs(c)
                y = -(.167 - .020*max(0,s)**2 + .010*(1-t*t))*c
                verts.append((x,y,z + .048*t*(1-.65*max(0,s)**4)))
        faces = [(2*i,2*((i+1)%count),2*((i+1)%count)+1,2*i+1) for i in range(count)]
        m.mesh(name, verts, faces, color, "cloth", "Torso")

    stripe("Lower gold braid", -1, -.73, "dfab56")
    stripe("Burgundy civic sash", -.73, .73, "7e3345")
    stripe("Upper gold braid", .73, 1, "dfab56")
