"""Chef with a gathered toque, double-breasted jacket and knotted neckerchief."""

from math import cos, pi, radians, sin, sqrt


def ring_surface(m, name, rings, color, bone):
    sides = len(rings[0])
    vertices = [point for ring in rings for point in ring]
    faces = []
    for row in range(len(rings) - 1):
        for index in range(sides):
            following = (index + 1) % sides
            a = row * sides
            b = a + sides
            faces.append((a + index, a + following, b + following, b + index))
    faces.append(tuple(reversed(range(sides))))
    start = (len(rings) - 1) * sides
    faces.append(tuple(start + index for index in range(sides)))
    m.mesh(name, vertices, faces, color, 'cloth', bone)


def toque(m):
    tilt = radians(8)

    def tilt_point(x, y, z):
        return (
            x * cos(tilt) + z * sin(tilt) + .005,
            y - .014,
            -x * sin(tilt) + z * cos(tilt) + .839,
        )

    # Sample the outer skin of seven overlapping cloth pillows. Their shared
    # surface forms deep gathers while keeping a single continuous crown.
    sides = 35 if m.low else 84
    lobes = 7
    sections = 7 if m.low else 16
    rings = []
    for row in range(sections + 1):
        elevation = radians(-88 + 176 * row / sections)
        planar, up = cos(elevation), sin(elevation)
        ring = []
        for index in range(sides):
            angle = 2 * pi * index / sides
            # A central pillow closes the middle where the gathered fabric meets.
            distance = 1 / sqrt((planar / .202) ** 2 + (up / .124) ** 2)
            for lobe in range(lobes):
                delta = angle - (lobe + .42) * 2 * pi / lobes
                radial = planar * cos(delta)
                across = planar * sin(delta)
                offset = .184
                a = (radial / .166) ** 2 + (across / .149) ** 2 + (up / .139) ** 2
                b = radial * offset / .166 ** 2
                c = (offset / .166) ** 2 - 1
                discriminant = b * b - a * c
                if discriminant >= 0:
                    distance = max(distance, (b + sqrt(discriminant)) / a)
            height = .202 + distance * up
            tucked_radius = .284 + 1.25 * max(0, height - .120)
            radius = min(distance * planar, tucked_radius)
            ring.append(tilt_point(radius * sin(angle), -radius * cos(angle) * .91, height))
        rings.append(ring)
    ring_surface(m, "Gathered crown puffs", rings, "FFF6E9", "Head")

    band = [
        (-.017, .269, .248), (-.014, .280, .255), (-.005, .286, .260),
        (.089, .291, .266), (.111, .289, .263), (.118, .279, .251),
    ]
    m.lathe("Soft rolled toque band", (.005, -.014, .839), band, "F7ECDD",
            rot=(0, 8, 0))


def neckerchief(m):
    sides = 18 if m.low else 40
    rings = []
    for offset, height in [(-.007, -.020), (.006, -.018), (.013, -.005),
                           (.010, .017), (.000, .037), (-.018, .048)]:
        ring = []
        for index in range(sides):
            angle = 2 * pi * index / sides
            front = max(0, cos(angle))
            z = .497 - .065 * front ** 3 + height
            ring.append(((.164 + offset) * sin(angle),
                         -(.134 + offset + .021 * front) * cos(angle), z))
        rings.append(ring)
    ring_surface(m, "Neckerchief wrapped under chin", rings, "B43925", "Torso")

    for sign, name in [(-1, "Left"), (1, "Right")]:
        # A tapered, rolled edge lets each fabric end curl away from the jacket.
        rings = []
        count = 6 if m.low else 12
        for t, width, depth in [(0, .003, .004), (.17, .018, .011),
                                (.43, .025, .014), (.72, .022, .014), (1, .009, .007)]:
            x = sign * (.072 - .065 * t)
            z = .340 + .086 * t + (.004 if sign < 0 else 0)
            y = m.coat_point(x, z, .018)
            ring = []
            for index in range(count):
                angle = 2 * pi * index / count
                ring.append((x + width * sin(angle), y - depth * cos(angle),
                             z + sign * .48 * width * sin(angle)))
            rings.append(ring)
        ring_surface(m, name + " pointed kerchief end", rings, "BD3F2A", "Torso")
    m.ell("Center scarf knot", (0, -.164, .427), (.030, .023, .032),
          "B83E2A", "cloth", "Torso", (0, 13, 0))


def character(m):
    m.body(coat="FAF1E4", head="363538", legs="333335", hands="363538")
    toque(m)
    neckerchief(m)

    # A shallow sewn edge and two pairs of cloth-covered buttons close the jacket.
    if not m.low:
        seam = [(-.080, .161), (-.079, .214), (-.077, .300),
                (-.072, .375), (-.056, .414)]
        m.tube("Jacket overlap seam",
               [(x, m.coat_point(x, z, .002), z) for x, z in seam],
               .0022, "DAD1C3", "cloth", "Torso")
    for x in (-.054, .061):
        for z in (.222, .301):
            m.ell("Fabric button", (x, m.coat_point(x, z, .006), z),
                  (.017, .010, .018), "EBDDCB", "cloth", "Torso")
