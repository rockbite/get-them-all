"""Sealed yellow suit with a rolled hood opening and convex smoked visor."""

from math import copysign, cos, pi, sin


def helmet_loft(m, name, sections, pigment, material, front_cap=False, rear_cap=False):
    # Front-facing rounded rectangles gradually turn into circular rear sections.
    if m.low:
        sections = [sections[i] for i in sorted({0, *range(1, len(sections), 2), len(sections) - 1})]
    sides = 16 if m.low else 40
    vertices = []
    faces = []
    for depth, height, half_width, half_height, exponent in sections:
        for index in range(sides):
            angle = 2 * pi * index / sides
            x = copysign(abs(cos(angle)) ** exponent, cos(angle))
            z = copysign(abs(sin(angle)) ** exponent, sin(angle))
            # The window wraps toward either temple instead of reading as a flat plate.
            front = min(1, max(0, (-depth - .055) / .180))
            wrap = .052 * (x * half_width / .25) ** 2 * front
            vertices.append((half_width * x * (1 + .047 * front), depth + wrap,
                             height + half_height * (z + .085 * front * max(0, z))))
    for row in range(len(sections) - 1):
        start = row * sides
        for index in range(sides):
            here = start + index
            next_here = start + (index + 1) % sides
            faces.append((here, here + sides, next_here + sides, next_here))
    if front_cap:
        faces.append(tuple(range(sides)))
    if rear_cap:
        rear = (len(sections) - 1) * sides
        faces.append(tuple(rear + index for index in reversed(range(sides))))
    m.mesh(name, vertices, faces, pigment, material, 'Head')


def character(m):
    yellow = 'FFBD1A'
    trim = 'FFC332'
    black = '282627'

    def suit_piece(name, origin, rows, color, material, bone, rot=(0, 0, 0)):
        if m.low:
            rows = [rows[i] for i in sorted({0, *range(1, len(rows), 2), len(rows) - 1})]
        sides = (12 if bone == 'Torso' else 8) if m.low else 24
        m.lathe(name, origin, rows, color, material, bone, rot, sides=sides)

    for side, sign in [('L', -1), ('R', 1)]:
        leg = 'Leg.' + side
        arm = 'Arm.' + side
        foot = (.111 * sign, -.007, 0)
        suit_piece('Rubber sole ' + side, foot, [
            (.004, .056, .063), (.014, .067, .075), (.042, .076, .085),
            (.071, .079, .087), (.091, .075, .084)
        ], black, 'rubber', leg)
        suit_piece('Coverall trouser ' + side, foot, [
            (.067, .076, .084), (.074, .081, .09), (.115, .088, .094),
            (.158, .087, .089), (.181, .076, .074), (.209, .061, .06)
        ], yellow, 'cloth', leg)
        suit_piece('Sealed mitten ' + side, (sign * .224, -.005, .262), [
            (-.073, .015, .024), (-.068, .031, .039), (-.049, .043, .05),
            (-.015, .052, .055), (.014, .05, .054), (.032, .041, .048)
        ], black, 'rubber', arm, (0, -sign * 11, 0))
        suit_piece('Coverall sleeve ' + side, (sign * .207, -.002, .355), [
            (-.093, .052, .061), (-.088, .058, .065), (-.051, .06, .071),
            (.013, .056, .075), (.066, .052, .074), (.10, .038, .058),
            (.135, .018, .031)
        ], yellow, 'cloth', arm, (0, -sign * 13, 0))

    body_rows = [
        (.153, .162, .128), (.161, .186, .145), (.182, .199, .155),
        (.206, .201, .156), (.29, .199, .153), (.362, .193, .147),
        (.421, .18, .138), (.465, .152, .122), (.491, .111, .103)
    ]
    suit_piece('Coverall jacket', (0, 0, 0), body_rows, yellow, 'cloth', 'Torso')
    suit_piece('Raised hem binding', (0, 0, 0), [
        (.17, .194, .153), (.174, .201, .157), (.181, .204, .159),
        (.199, .204, .159), (.204, .201, .157)
    ], trim, 'cloth', 'Torso')
    # The center storm flap rises over the lower hem and folds under the neck seal.
    zipper = []
    for z, width, depth in body_rows[1:]:
        zipper.extend([(-.014, -depth - .003, z), (.013, -depth - .005, z)])
    faces = [(i, i+1, i+3, i+2) for i in range(0, len(zipper)-2, 2)]
    m.mesh('Storm flap', zipper, faces, trim, 'cloth', 'Torso')
    if not m.low:
        m.tube('Storm flap welt', [zipper[i] for i in range(1, len(zipper), 2)],
               .003, 'D99A2D', 'cloth', 'Torso')
    suit_piece('Gathered neck seal', (0, -.001, .461), [
        (-.04, .127, .11), (-.028, .138, .115), (-.012, .146, .119),
        (0, .155, .126), (.02, .15, .126), (.045, .136, .11)
    ], 'E8A929', 'cloth', 'Torso')

    helmet_loft(m, 'One piece yellow hood', [
        (-.241, .718, .249, .199, .64), (-.208, .725, .265, .217, .69),
        (-.143, .738, .289, .251, .78), (-.054, .746, .305, .278, .89),
        (.038, .751, .301, .283, .97), (.125, .754, .272, .264, 1),
        (.19, .754, .23, .225, 1), (.24, .751, .164, .173, 1),
        (.266, .748, .09, .096, 1), (.274, .746, .024, .028, 1)
    ], yellow, 'cloth', rear_cap=True)
    helmet_loft(m, 'Rolled yellow window binding', [
        (-.265, .718, .221, .168, .63), (-.273, .718, .227, .176, .63),
        (-.273, .718, .235, .183, .63), (-.266, .718, .244, .193, .63),
        (-.253, .718, .249, .198, .64), (-.237, .718, .251, .201, .64)
    ], trim, 'cloth')
    helmet_loft(m, 'Inner rubber gasket', [
        (-.274, .719, .212, .16, .62), (-.275, .719, .219, .166, .62),
        (-.27, .719, .224, .171, .63), (-.26, .719, .226, .173, .63)
    ], '2B2721', 'rubber')
    helmet_loft(m, 'Convex smoke black face shield', [
        (-.332, .721, .039, .031, .85), (-.328, .721, .10, .077, .8),
        (-.317, .72, .159, .122, .72), (-.300, .72, .196, .15, .65),
        (-.278, .719, .213, .162, .62), (-.27, .719, .216, .165, .62)
    ], '363330', 'lens', front_cap=True)
