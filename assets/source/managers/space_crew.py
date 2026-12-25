"""Shared proportions and costume pieces for the seven humans in Alien Pickup."""
from math import sin, cos, tau, pi, sqrt

INK = "251E32"
BOOT = "36293B"
IVORY = "FFF1D5"
GOLD = "FFB437"
WHITE = "FFFFFF"
SIDES = [(-1, "L"), (1, "R")]


def human(m, skin, coat, legs=BOOT, sleeves=None, hands=None, boots=BOOT, ears=True):
    m.body(coat=coat, sleeves=sleeves, legs=legs, hands=hands or skin, head=skin,
           head_scale=(1, 1, .94))
    for side, lr in SIDES:
        m.ell("Shoe", (side*.097, -.022, .059), (.086, .104, .062),
              boots, "leather", "Leg."+lr)
        if ears:
            m.ell("Ear", (side*.27, -.02, .675), (.043, .041, .058), skin, "skin")


def surface(x, z):
    return -.015 - .254*sqrt(max(.01, 1-(x/.279)**2-((z-.729)/.263)**2))


def face(m, hair, nose, brow=0, eye=.041, freckles=False, smile=.013, blush=None):
    for side, _ in SIDES:
        x = .108*side
        y = surface(x, .696)
        if eye:
            m.ell("Eye", (x, y, .696), (eye, .022, eye*1.39), INK, "lens",
                  rot=(0, 0, side*22))
            if not m.low:
                m.ell("Catchlight", (x+.003, y-.021, .716), (.009, .005, .011), WHITE, "ceramic")
                m.ell("Brow", (x, surface(x, .79)-.007, .79), (.054, .011, .015),
                      hair, "cloth", rot=(0, -side*brow, side*22))
        if blush:
            x = .161*side
            m.ell("Cheek", (x, surface(x, .624), .624), (.038, .009, .017),
                  blush, "skin", rot=(20, 0, side*34))
        if freckles and not m.low:
            for a, z in [(.15, .628), (.176, .637), (.165, .61)]:
                m.ell("Freckle", (side*a, surface(a, z)-.006, z),
                      (.006, .005, .006), hair, "cloth")
    m.ell("Nose", (0, -.261, .643), (.032, .027, .023), nose, "skin")
    if smile is not None:
        m.tube("Smile", [(t*.042, surface(t*.042, .588+smile*t*t)-.003, .588+smile*t*t)
                         for t in (-1, -.5, 0, .5, 1)], .0065, "622F38", "rubber")


def hairline(m, color, height=1.035, base=.809):
    m.ell("Back of hair", (0, .07, .771), (.286, .216, .223), color)
    dome(m, "Hair", (0, -.003, base+.046), (.29, .253, height-base-.046), color)
    for s, _ in SIDES:
        m.ell("Temple", (.244*s, -.095, .773), (.047, .067, .097), color, rot=(0, 0, s*27))


def star(m, x, y, z, radius, color=GOLD, bone="Torso", points=5):
    # Keep all points of the badge below the simplifier's threshold.
    vertices = [(x+sin(i*pi/points)*r, y, z+cos(i*pi/points)*r)
                for i in range(2*points) for r in [radius*(.51 if i % 2 else 1)]]
    m.mesh("Star", vertices+[(x, y-.007, z)], [(len(vertices), (i+1) % len(vertices), i)
           for i in range(len(vertices))], color, "ceramic", bone)


def lapels(m, shirt, lapel):
    m.patch("Shirt", [(x, -.168, z) for x, z in
            [(-.092, .47), (.092, .47), (0, .262)]], shirt)
    for side, _ in SIDES:
        m.patch("Turned collar", [(side*x, m.coat_point(x, z, .03), z)
                for x, z in [(.089, .475), (.141, .403), (.091, .39),
                             (.119, .364), (.006, .247)]], lapel, depth=.009)


def strap(m, color):
    for side, _ in SIDES:
        m.tube("Shoulder strap", [(side*.134, -.09, .455), (side*.107, -.14, .394),
               (side*.077, -.173, .338), (side*.05, -.183, .298)],
               .012, color, "leather", "Torso")


def headset(m, shell, cushion, accent, mic=False):
    for side, _ in SIDES:
        m.ell("Padded earcup", (side*.28, -.027, .707), (.057, .105, .119),
              cushion, "leather")
        m.ell("Earphone", (side*.314, -.029, .707), (.048, .089, .1), shell, "ceramic")
        m.ell("Outer button", (side*.355, -.03, .707), (.013, .049, .053), accent, "ceramic")
    if mic:
        m.tube("Boom", [(.32, -.07, .67), (.279, -.179, .581), (.174, -.245, .56),
                        (.11, -.269, .567)], .011, BOOT, "rubber")
        m.ell("Microphone", (.102, -.269, .567), (.051, .027, .027), INK, "rubber")


def dome(m, name, center, radii, tint, rot=(0, 0, 0)):
    # More of the decimator's fixed budget goes to the outer hair silhouette.
    angles = [i*pi/18 for i in range(-9, 10)]
    x, y, z = radii
    return m.lathe(name, center, [(z*sin(a), x*cos(a), y*cos(a)) for a in angles],
                   tint, rot=rot, sides=22 if m.low else 40)
