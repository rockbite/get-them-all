from math import cos, pi, radians, sin


WHITE = 'eeebe6'
INK = '24242a'
GOLD = 'e6aa3c'


def cap_ring(m, name, profile, color, material):
    """The front of the cap rises above the temples like a navy combination cover."""
    count = 16 if m.low else 44
    points = []
    for rx, ry, height, pitch, shift in profile:
        for i in range(count):
            angle = 2 * pi * i / count
            points.append((rx * sin(angle), shift - ry * cos(angle), height + pitch * cos(angle)))
    faces = [tuple(range(count - 1, -1, -1))]
    for j in range(len(profile) - 1):
        for i in range(count):
            k = (i + 1) % count
            faces.append((j * count + i, j * count + k, (j + 1) * count + k, (j + 1) * count + i))
    faces.append(tuple(range(len(points) - count, len(points))))
    m.mesh(name, points, faces, color, material)


def make_cap(m):
    cap_ring(m, 'Ivory combination cover', [
        (.271, .247, .882, .030, -.008),
        (.294, .270, .890, .031, -.015),
        (.321, .297, .915, .038, -.020),
        (.327, .303, .947, .042, -.021),
        (.313, .288, .982, .043, -.021),
        (.276, .257, 1.019, .042, -.023),
        (.203, .190, 1.047, .031, -.025),
        (.116, .109, 1.064, .018, -.026),
        (.035, .034, 1.071, .005, -.026),
    ], WHITE, 'cloth')
    cap_ring(m, 'Black mohair band', [
        (.251, .226, .806, .043, -.014),
        (.269, .244, .807, .043, -.014),
        (.278, .252, .819, .045, -.014),
        (.278, .254, .877, .043, -.014),
        (.274, .251, .890, .041, -.014),
    ], INK, 'cloth')

    # Build the visor as a crescent with a downturned rounded outer lip.
    count = 10 if m.low else 36
    vertices = []
    for i in range(count + 1):
        a = (i / count - .5) * pi
        c = max(0, cos(a))
        for extension, height in [(0, .004), (.82, .004), (1, -.003), (.99, -.016), (.84, -.021), (0, -.013)]:
            vertices.append(((.274 + .036 * c * extension) * sin(a),
                             -.014 - .249 * cos(a) - .091 * c ** 1.35 * extension,
                             .819 + .048 * c - .033 * c * extension + height))
    faces = []
    for i in range(count):
        for j in range(6):
            k = (j + 1) % 6
            faces.append((6 * i + j, 6 * i + k, 6 * (i + 1) + k, 6 * (i + 1) + j))
    faces.extend([tuple(range(5, -1, -1)), tuple(range(count * 6, count * 6 + 6))])
    m.mesh('Patent leather peak', vertices, faces, INK, 'leather')

    cord = []
    for i in range(13 if m.low else 27):
        a = -.99 * pi / 2 + .99 * pi * i / (12 if m.low else 26)
        cord.append((.281 * sin(a), -.016 - .260 * cos(a), .838 + .052 * cos(a)))
    m.tube('Raised gold chinstrap', cord, .013, GOLD, 'metal')
    for s in (-1, 1):
        m.ell('Chinstrap stud', (s * .278, -.028, .839), (.009, .020, .021), GOLD, 'metal')
        # Gold foliage lies flat on the crown of the peak.
        if not m.low:
            stem = [(s * x, y, z) for x, y, z in [
                (.013, -.325, .847), (.060, -.321, .846), (.105, -.305, .845),
                (.154, -.280, .842), (.193, -.244, .840)]]
            m.tube('Oak spray stem', stem, .0034, GOLD, 'metal')
        for idx, (x, y, z) in enumerate([
                (.045, -.321, .850), (.083, -.313, .849), (.121, -.296, .847),
                (.157, -.274, .844), (.184, -.248, .840)]):
            if m.low and idx % 2:
                continue
            for row in (-1, 1):
                a = radians(s * (row * 26 + idx * 6))
                outline = [(-.025, 0), (-.010, -.0085), (.008, -.010), (.025, 0),
                           (.010, .009), (-.010, .0085), (0, 0)]
                points = []
                for j, (u, v) in enumerate(outline):
                    dx, dy = u * cos(a) - v * sin(a), u * sin(a) + v * cos(a)
                    points.append((s * x + dx, y + row * .009 + dy,
                                   z + row * .003 + .33 * dy + (.005 if j == 6 else 0)))
                m.mesh('Gold oak leaf', points, [(j, (j + 1) % 6, 6) for j in range(6)],
                       GOLD, 'metal')

    m.ell('Oval black cap badge', (0, -.319, .974), (.066, .027, .073), INK, 'leather', rot=(12, 0, 0))
    anchor_y = -.348
    m.tube('Anchor shank', [(0, anchor_y, 1.001), (0, anchor_y, .940)], .006, GOLD, 'metal')
    m.tube('Anchor stock', [(-.021, anchor_y, .984), (.021, anchor_y, .984)], .005, GOLD, 'metal')
    m.tube('Anchor arms', [(-.035, anchor_y, .962), (-.030, anchor_y, .949),
                          (-.017, anchor_y, .943), (0, anchor_y, .937),
                          (.017, anchor_y, .943), (.030, anchor_y, .949), (.035, anchor_y, .962)],
           .006, GOLD, 'metal')
    ring_count = 7 if m.low else 16
    ring = [(.010 * cos(2 * pi * i / ring_count), anchor_y, 1.001 + .010 * sin(2 * pi * i / ring_count))
            for i in range(ring_count + 1)]
    m.tube('Anchor eye', ring, .0038, GOLD, 'metal')


COAT = [
    (.149, .162, .133), (.153, .191, .151), (.162, .207, .163),
    (.182, .213, .171), (.232, .218, .178), (.290, .215, .176),
    (.351, .208, .167), (.401, .194, .154), (.445, .170, .132),
    (.480, .147, .115), (.506, .113, .090),
]


def jacket_front(x, z, relief):
    for (lower, w0, d0), (upper, w1, d1) in zip(COAT, COAT[1:]):
        if z <= upper:
            t = max(0, (z - lower) / (upper - lower))
            width = w0 + t * (w1 - w0)
            return -(d0 + t * (d1 - d0)) * (1 - (x / width) ** 2) ** .5 - relief
    return jacket_front(x, COAT[-1][0], relief)


def fitted_panel(m, name, side, outline, color, relief):
    cx = sum(x for x, _ in outline) / len(outline)
    cz = sum(z for _, z in outline) / len(outline)
    vertices = []
    for inset, depth in ((1, -.001), (1, relief * .65), (.94, relief), (.58, relief + .001)):
        for x, z in outline:
            x, z = side * (cx + (x - cx) * inset), cz + (z - cz) * inset
            vertices.append((x, jacket_front(x, z, depth), z))
    n = len(outline)
    faces = [(j*n+i, j*n+(i+1)%n, (j+1)*n+(i+1)%n, (j+1)*n+i)
             for j in range(3) for i in range(n)]
    vertices.append((side * cx, jacket_front(cx, cz, relief+.002), cz))
    faces.extend((3*n+i, 3*n+(i+1)%n, 4*n) for i in range(n))
    if side < 0:
        faces = [face[::-1] for face in faces]
    m.mesh(name, vertices, faces, color, 'cloth', 'Torso')


def dress_sleeve(m, side, suffix):
    bone = 'Arm.' + suffix
    n = 14 if m.low else 28
    # Cuff and upper arm blend into the same domed shoulder that carries the board.
    rows = [(.251, .231, .063, .078), (.255, .232, .067, .081),
            (.264, .230, .069, .082), (.304, .215, .077, .093),
            (.336, .187, .099, .106), (.361, .158, .116, .120)]
    for angle in (12, 24, 36, 48, 60, 72, 83, 89):
        a = radians(angle)
        rows.append((.361 + .140 * sin(a), .158, .116 * cos(a), .120 * cos(a)))
    vertices = [(side * (cx + rx * sin(2*pi*i/n)), -.006 - ry*cos(2*pi*i/n), z)
                for z, cx, rx, ry in rows for i in range(n)]
    faces = [tuple(reversed(range(n))), tuple(range(len(vertices)-n, len(vertices)))]
    faces.extend((j*n+i, j*n+(i+1)%n, (j+1)*n+(i+1)%n, (j+1)*n+i)
                 for j in range(len(rows)-1) for i in range(n))
    if side < 0:
        faces = [face[::-1] for face in faces]
    m.mesh('Rounded dress sleeve ' + suffix, vertices, faces, WHITE, 'cloth', bone)
    m.ell('Glove ' + suffix, (side * .231, -.008, .252), (.055, .064, .070),
          '323136', 'skin', bone)

    def shoulder(x, y, h):
        x = .158 + (x - .158) * (1 - ((y + .006) / .120)**2)**.5
        radius = ((x-.158)/.116)**2 + ((y+.006)/.120)**2
        return (side*x, y, .361 + .140*max(.001, 1-radius)**.5 + h)

    # Subdivided board follows the shoulder in both directions, including during shoulder rotation.
    def strip(name, xs, color, height, rounded_ends=False):
        ys = [-.111, -.106, -.092, -.074, -.048, -.023, .001, .012]
        points = []
        for lift in (height-.020, height):
            for j, x in enumerate(xs):
                for i, y in enumerate(ys):
                    rounding = .008 if rounded_ends and j in (0, len(xs)-1) else 0
                    v = y + (rounding if i == 0 else -rounding if i == len(ys)-1 else 0)
                    points.append(shoulder(x, v, lift))
        w, l = len(ys), len(xs)
        offset = w*l
        faces = []
        for j in range(l-1):
            for i in range(w-1):
                a=j*w+i
                faces.append((offset+a, offset+a+w, offset+a+w+1, offset+a+1))
        perimeter = list(range(0, offset, w)) + list(range(offset-w+1, offset))
        perimeter += list(range(offset-w-1, w-2, -w)) + list(range(w-2, 0, -1))
        faces += [(a, b, offset+b, offset+a) for a,b in zip(perimeter, perimeter[1:]+perimeter[:1])]
        m.mesh(name+' '+suffix, points, faces if side>0 else [f[::-1] for f in faces], color, 'cloth' if rounded_ends else 'metal', bone)
    strip('Draped black epaulette', [.119,.134,.159,.184,.211,.228,.249,.266], INK, .018, True)
    for x in (.226, .247):
        strip('Gold lace', [x-.006, x, x+.006], GOLD, .023)
    points = [shoulder(.173, -.072, .026)]
    for i in range(10):
        a=pi/2+i*pi/5
        radius=.028 if i%2==0 else .012
        points.append(shoulder(.173+radius*cos(a), -.072+radius*sin(a), .026))
    faces=[(0,1+i,1+(i+1)%10) for i in range(10)]
    m.mesh('Gold command star '+suffix, points, faces if side>0 else [f[::-1] for f in faces], GOLD, 'metal', bone)


def character(m):
    m.ell('Face', (0,-.015,.729), (.279,.254,.280), '39383a', 'skin')
    make_cap(m)
    m.lathe('Tailored service jacket', (0,0,0), COAT, WHITE, 'cloth', 'Torso',
            sides=18 if m.low else 36)
    for side, suffix in [(-1, 'L'), (1, 'R')]:
        m.lathe('Shoe '+suffix, (side*.099,-.009,0),
                [(0,.037,.041),(.008,.054,.061),(.039,.065,.067),(.070,.066,.068),(.099,.062,.064)],
                '323136','leather','Leg.'+suffix)
        m.lathe('Dress trouser '+suffix, (side*.099,0,.051),
                [(0,.076,.079),(.007,.083,.084),(.049,.090,.088),(.099,.094,.092),(.133,.084,.084)],
                'dfdbd4','cloth','Leg.'+suffix)
        dress_sleeve(m, side, suffix)
        fitted_panel(m, 'Stand collar', side,
                     [(.006,.415),(.049,.422),(.091,.439),(.118,.455),(.124,.485),(.084,.508),(.008,.474)],
                     'f5f2eb', .008)
        x = side * .115
        m.box('Sewn pocket '+suffix, (x,jacket_front(x,.264,.001),.264),
              (.119,.023,.099), 'e7e2db','cloth','Torso', .011, rot=(0,0,side*26))
        m.box('Pocket flap '+suffix, (x,jacket_front(x,.301,.014),.301),
              (.122,.023,.038), 'f4f0ea','cloth','Torso', .011, rot=(0,0,side*26))
    if not m.low:
        seam=[(0,jacket_front(0,z,.002),z) for z in (.166,.221,.30,.38,.433)]
        m.tube('Jacket placket edge',seam,.0025,'cec7bd','cloth','Torso')
    for z in (.211,.291,.372):
        m.ell('Gilt jacket button',(.006,jacket_front(0,z,.006),z),
              (.016,.008,.018),GOLD,'metal','Torso')
