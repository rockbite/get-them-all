"""The Sheikh's ivory ghutra, double agal and gold-edged midnight bisht."""
from math import cos, sin, pi, sqrt

IVORY = "F6EBDA"
GOLD = "DBAF62"
TEAL = "163842"
SKIN = "946342"


def surface(m, name, rows, columns, point, color, material="cloth", bone="Head"):
    vertices = [point(row / rows, col / columns)
                for row in range(rows + 1) for col in range(columns + 1)]
    faces = []
    for row in range(rows):
        for col in range(columns):
            a = row * (columns + 1) + col
            faces.append((a, a + 1, a + columns + 2, a + columns + 1))
    return m.mesh(name, vertices, faces, color, material, bone)


def headdress(m):
    # A continuous cloth surface falls away from the brow into long folded side panels.
    def drape(t, u):
        a = (2 * u - 1) * pi
        drop = min(1, max(0, (abs(a) - .52) / .94))
        drop = drop * drop * (3 - 2 * drop)
        edge = .955 - .515 * drop + .019 * cos(8 * a)
        z = 1.035 + (edge - 1.035) * t
        radius = sqrt(max(0, 1 - ((max(z, .73) - .73) / .305) ** 2))
        fold = drop * t ** 2 * (.012 * cos(12 * a) + .016)
        return ((.29 * radius + fold) * sin(a),
                -.015 - (.269 * radius + fold) * cos(a), z)
    surface(m, "Folded ivory ghutra", 10 if m.low else 18, 32 if m.low else 64, drape, IVORY)
    # A separate crown keeps the folded triangles closed after field-mesh decimation.
    m.ell("Ivory crown", (0, -.015, .958), (.211, .198, .086), IVORY)
    for z, rx, ry in ((.940, .229, .217), (.969, .212, .198)):
        points = [(rx * sin(a * pi/16), -.015 - ry * cos(a * pi/16), z)
                  for a in range(33)]
        m.tube("Woven black agal", points, .018, "221F22")


def bisht(m):
    def robe(t, u, start=-pi, end=pi, lift=0):
        a = start + (end - start) * u
        return ((.200 + .014*sin(pi*t) - .045*t**4 + lift)*sin(a),
                -(.153 + .011*sin(pi*t) - .034*t**4 + lift)*cos(a), .069 + .441*t)
    surface(m, "Ivory thobe", 5, 24, robe, IVORY, bone="Torso")
    opening = .34
    def cloak(t, u, lift=.008):
        return robe(t, u, opening, 2*pi - opening, lift)
    surface(m, "Open midnight bisht", 6, 28, cloak, TEAL, bone="Torso")
    for start, end in ((opening, opening+.135), (2*pi-opening-.135, 2*pi-opening)):
        surface(m, "Gold woven facing", 6, 3,
                lambda t, u: robe(t, u, start, end, .0115), GOLD, bone="Torso")
    surface(m, "Gold hem", 1, 28, lambda t, u: cloak(.036*t, u, .0115), GOLD, bone="Torso")


def character(m):
    m.body(coat=IVORY, sleeves=TEAL, legs="342E30", hands=SKIN, head=SKIN)
    bisht(m)
    headdress(m)
    for side in (-1, 1):
        m.ell("Ear", (side*.269, -.072, .719), (.047, .038, .058), SKIN, "skin")

    def beard(t, u):
        a = (u*2-1)*1.30
        elevation = -.53 + .49 * (abs(a)/1.30)**2 - .63*(1-t)
        return (.285*cos(elevation)*sin(a), -.015-.261*cos(elevation)*cos(a),
                .729+.285*sin(elevation))
    surface(m, "Sculpted close beard", 4, 24, beard, "3D302D")
    def smile(t, u):
        x = (2*u-1)*.074
        z = .640 + .023*(2*u-1)**2 + (t-.5)*.025*(1-(2*u-1)**2)
        return (x, -.015-.264*sqrt(1-(x/.279)**2-((z-.729)/.280)**2)-.005, z)
    surface(m, "Ivory smile", 2, 14, smile, "FFF2DE", "ceramic")
