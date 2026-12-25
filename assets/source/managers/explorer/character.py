"""The field naturalist wears a belled canvas sun hat and a red trail pack."""

from math import cos, pi, sin


def hat(m):
    # The back falls over the neck while the upturned front leaves the face open.
    def shell(name, rows, color):
        sides = 16 if m.low else 40
        if m.low and len(rows) > 4:
            rows = [rows[i] for i in (0, 2, 3, 5, len(rows)-1)] if len(rows) == 8 else rows[::2]
        vertices = []
        for z, rx, ry, rake in rows:
            for i in range(sides):
                a = i * 2 * pi / sides
                x, y = rx * cos(a), ry * sin(a)
                vertices.append((x - .013, y - .004, z - 1.43 * rake * y - .06 * x - .025 * (rx / .369)**3 * cos(a)**2))
        faces = [tuple(reversed(range(sides)))]
        for row in range(len(rows) - 1):
            for i in range(sides):
                a = row * sides + i
                b = row * sides + (i + 1) % sides
                faces.append((a, b, b + sides, a + sides))
        faces.append(tuple(range(len(vertices) - sides, len(vertices))))
        m.mesh(name, vertices, faces, color)

    shell('Sun hat | rolled sand brim', [
        (.82, .244, .231, .35), (.787, .343, .32, .43),
        (.789, .36, .337, .45), (.797, .369, .343, .45),
        (.808, .366, .341, .45), (.835, .327, .304, .39),
        (.857, .307, .285, .353), (.862, .301, .279, .35)
    ], 'd6b488')
    shell('Sun hat | crown', [(.939, .263, .244, .279), (.951, .26, .241, .27),
                             (.982, .245, .226, .20), (1.026, .218, .201, .13),
                             (1.052, .169, .158, .09), (1.065, .10, .098, .065),
                             (1.068, .045, .043, .065)], 'e6c399')
    shell('Sun hat | garnet grosgrain', [(.862, .303, .282, .35),
                                        (.868, .302, .281, .35),
                                        (.938, .265, .246, .279),
                                        (.942, .263, .244, .279)], '9b4b4e')


def rucksack(m):
    def bag(name, y, rows, color):
        sides = 10 if m.low else 14
        if m.low:
            rows = [rows[0], rows[2], rows[-3], rows[-1]]
        vertices = []
        for z, rx, ry in rows:
            for i in range(sides):
                a = i * 2 * pi / sides
                c, s = cos(a), sin(a)
                vertices.append((rx * (1 if c >= 0 else -1) * abs(c) ** .67,
                                 y + ry * (1 if s >= 0 else -1) * abs(s) ** .73, z))
        faces = [tuple(reversed(range(sides)))]
        for row in range(len(rows) - 1):
            for i in range(sides):
                a = row * sides + i
                b = row * sides + (i + 1) % sides
                faces.append((a, b, b + sides, a + sides))
        faces.append(tuple(range(len(vertices) - sides, len(vertices))))
        m.mesh(name, vertices, faces, color, bone='Torso')

    bag('Canvas rucksack', .194, [(.164, .123, .078), (.172, .185, .124),
        (.201, .219, .149), (.324, .230, .155), (.434, .223, .149),
        (.495, .207, .131), (.529, .156, .088)], '9d484c')
    bag('Rucksack cover flap', .221, [(.338, .185, .134), (.348, .217, .14),
        (.373, .231, .143), (.468, .228, .132), (.508, .202, .109),
        (.533, .15, .080), (.541, .096, .048)], 'b05a5c')

    for sign, side in [(-1, 'L'), (1, 'R')]:
        if not m.low:
            # The little flap turns down each gusset. Its lower edge casts a seam
            # over the otherwise continuous red side of the pack.
            yz = [(.151,.353),(.168,.341),(.241,.338),(.270,.345),(.28,.365),
                  (.264,.423),(.249,.461),(.232,.481),(.191,.493),(.166,.483),(.153,.457)]
            vertices=[]
            for scale, lift in [(1,0),(.95,.008),(.64,.014)]:
                for y,z in yz:
                    y=.211+(y-.211)*scale
                    z=.414+(z-.414)*scale
                    x=.228-.13*abs(y-.211)-.15*max(0,z-.418)
                    vertices.append((sign*(x+lift),y,z))
            n=len(yz)
            vertices.append((sign*.244,.211,.414))
            faces=[(j*n+i,j*n+(i+1)%n,(j+1)*n+(i+1)%n,(j+1)*n+i)
                   for j in range(2) for i in range(n)]
            faces.extend((2*n+i,2*n+(i+1)%n,3*n) for i in range(n))
            m.mesh('Rucksack side flap ' + side, vertices,
                   faces if sign==1 else [tuple(reversed(f)) for f in faces],
                   'a05054',bone='Torso')
        # The padded shoulder straps have a flat central web and rounded selvages.
        path = [(.173, .166, .221), (.180, .026, .264), (.171, -.049, .300),
                (.165, -.093, .338), (.157, -.123, .386), (.158, -.111, .448),
                (.158, -.070, .481), (.16, -.012, .50), (.153, .052, .498),
                (.154, .114, .478), (.156, .162, .457)]
        if m.low:
            path = [path[i] for i in (0, 2, 4, 6, 8, 10)]
        vertices = []
        for j, (x, y, z) in enumerate(path):
            p0, p1 = path[max(0, j-1)], path[min(len(path)-1, j+1)]
            dy, dz = p1[1] - p0[1], p1[2] - p0[2]
            length = (dy * dy + dz * dz) ** .5
            for k in range(6):
                a = 2 * pi * k / 6
                vertices.append((sign*x + .032 * cos(a), y + .013 * sin(a)*dz/length,
                                 z - .013 * sin(a)*dy/length))
        faces = [(6*j+k, 6*j+(k+1)%6, 6*(j+1)+(k+1)%6, 6*(j+1)+k)
                 for j in range(len(path)-1) for k in range(6)]
        m.mesh('Padded shoulder strap ' + side, vertices, faces, 'aa5558', bone='Torso')


def jacket(m):
    def patch(name, outline, color, lift):
        # Map a fan and a rounded border onto the curved jacket front.
        center = tuple(sum(p[axis] for p in outline)/len(outline) for axis in (0,1))
        points = []
        for i,(x,z) in enumerate(outline):
            x2,z2=outline[(i+1)%len(outline)]
            steps = max(1,round(((x-x2)**2 + (z-z2)**2)**.5 / (.045 if m.low else .027)))
            points.extend((x+(x2-x)*j/steps,z+(z2-z)*j/steps) for j in range(steps))
        if sum(x*points[(i+1)%len(points)][1]-z*points[(i+1)%len(points)][0]
               for i,(x,z) in enumerate(points)) < 0:
            points.reverse()
        vertices=[]
        for scale,offset in [(1,.001),(.96,lift),(.48,lift+.001)]:
            for x,z in points:
                x=center[0]+(x-center[0])*scale
                z=center[1]+(z-center[1])*scale
                vertices.append((x,m.coat_point(x,z,offset),z))
        n=len(points)
        faces=[(j*n+i,j*n+(i+1)%n,(j+1)*n+(i+1)%n,(j+1)*n+i)
               for j in range(2) for i in range(n)]
        vertices.append((center[0],m.coat_point(*center,lift+.001),center[1]))
        faces.extend((2*n+i,2*n+(i+1)%n,3*n) for i in range(n))
        m.mesh(name,vertices,faces,color,bone='Torso')

    patch('Ivory undershirt', [(-.091,.49),(.091,.49),(.069,.457),(0,.365),(-.063,.452)], 'e4dac7', .006)
    for sign, side in [(-1, 'L'), (1, 'R')]:
        def mirror(name, points, color, lift):
            patch(name+' '+side, [(sign*x,z) for x,z in points], color, lift)
        mirror('Folded collar', [(.004,.364),(.057,.426),(.105,.438),(.117,.461),(.092,.488),(.061,.484)], '508288', .012)
        mirror('Pocket', [(.061,.272),(.153,.273),(.154,.205),(.143,.192),(.076,.19),(.062,.20)], '3e6c74', .008)
        mirror('Pocket flap', [(.059,.279),(.154,.28),(.155,.254),(.147,.246),(.07,.244),(.06,.249)], '528088', .014)
    m.tube('Coil zip', [(0, m.coat_point(0,z,.006), z) for z in [.165,.21,.29,.34,.368]], .0036, '345960', bone='Torso')
    if not m.low:
        m.ell('Zip pull', (0,m.coat_point(0,.348,.012),.348),(.006,.004,.013),'48666a','metal','Torso')


def sleeves(m):
    # The near side shows a short bell sleeve and a mitten tilted with its cuff.
    for side, label in [(-1, 'L'), (1, 'R')]:
        joint = 'Arm.' + label
        tilt = (5, -side*19, 0)
        cuff = (side*.216, -.018, .283)
        rings = [
            (0, .049, .054), (.004, .058, .063), (.011, .063, .065),
            (.029, .064, .066), (.074, .060, .066), (.116, .054, .060),
            (.152, .044, .052), (.179, .033, .040), (.196, .015, .022),
        ]
        m.lathe('Cotton field sleeve ' + label, cuff, rings[::2] if m.low else rings,
                '497a7e', 'cloth', joint, tilt, sides=10 if m.low else 22)
        m.lathe('Hemmed cuff ' + label, cuff,
                [(0,.049,.054),(.003,.06,.062),(.009,.063,.066),(.013,.063,.066)],
                '416c70','cloth',joint,tilt,sides=10 if m.low else 22)
        m.ell('Rounded mitten ' + label, (side*.218, -.014, .273),
              (.054,.057,.071),'383738','skin',joint,(3,side*13,0))


def character(m):
    m.body(coat='46787d', head='393838', arms=False)
    sleeves(m)
    hat(m)
    rucksack(m)
    jacket(m)

    # Bring the coat and pack down over the short, broad boots. Apply the same
    # fit to the curved jacket panels and straps so they stay flush.
    for part in m.parts:
        joint = part.vertex_groups[0].name
        if joint == 'Head':
            part.location.z -= .043
        elif joint.startswith('Leg.'):
            part.scale = (1.065, 1.09, .855)
            part.location.x *= 1.045
            if not m.low:
                rounding = part.modifiers.new("Soft shoe sole", 'SUBSURF')
                rounding.levels = 1
        elif joint == 'Torso':
            part.scale = (1.035, 1.045, .94)
            part.location.x *= 1.035
            part.location.y *= 1.045
            part.location.z = part.location.z * .94 - .012
            if not m.low and part.name in {'Canvas rucksack','Rucksack cover flap'}:
                rounding = part.modifiers.new("Rounded canvas corners", 'SUBSURF')
                rounding.levels = 1
        else:
            part.location.z = part.location.z * .94 - .012
            part.scale.z *= .94
