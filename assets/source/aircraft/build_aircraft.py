"""Builds the jumbo and twin-prop station aircraft, their .blend sources and the game GLBs.

  Blender --background --python assets/source/aircraft/build_aircraft.py -- [preview folder]

Shapes come from the approved Sunburst concepts in docs/eatventure-plan/station-art:
the jumbo's sections were measured from the Tripo reconstruction of that concept, the
twin-prop's from its orthographic sheet. Paint is solid vertex colour on the station material.
"""
import sys, math, json
from pathlib import Path
import numpy as np
import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(HERE))
from aircraft_kit import (Part, Fuselage, Lifting, round_tip, revolve, hull, hull_rows, window, beam, bake_light,
                          corners, write_glb)

ROOT = HERE.parents[2]
PREVIEW = Path(sys.argv[sys.argv.index('--') + 1]) if '--' in sys.argv and len(sys.argv) > sys.argv.index('--') + 1 else None

IVORY = (250, 243, 233); WING = (242, 236, 227); GLASS = (62, 66, 71); FRAME = (203, 193, 180)
LIP = (214, 211, 206); DARK = (44, 44, 46); FAN = (104, 104, 106); METAL = (178, 171, 162)
TIRE = (44, 42, 40); HUB = (158, 153, 146); CABIN = (58, 50, 46); FLOOR = (176, 160, 142); INNER = (222, 212, 198)
VIOLET = (130, 73, 174); ROSE = (221, 131, 176); PROP = (52, 50, 48)


def stations(x0, x1, step, tips, keep=()):
    xs = [x0 + d for d in tips] + [x1 - d for d in tips]
    a, b = x0 + tips[-1], x1 - tips[-1]; n = round((b - a) / step)
    xs += [a + (b - a) * i / n for i in range(1, n)]
    xs = [x for x in xs if all(abs(x - k) > step * .3 for k in keep)] + list(keep)
    return np.array(sorted(xs))


def wheel(part, x, y, z, r, w, seg=14):
    pr = [(-.5 * w, 0), (-.5 * w, .52 * r), (-.5 * w, .84 * r), (-.3 * w, r), (.3 * w, r), (.5 * w, .84 * r), (.5 * w, .52 * r), (.5 * w, 0)]
    revolve(part, (x, y, z), (0, 0, 1), pr, [HUB, TIRE, TIRE, TIRE, TIRE, TIRE, HUB], sharp=(1, 6), seg=seg, ref=(1, 0, 0))


def gear(part, x, z, top, r, w, pairs=((0, 0),), track=.075):
    """A strut on a truck of wheel pairs, standing on the ground."""
    revolve(part, (x, 0, z), (0, 1, 0), [(r, .034), (top, .042)], [METAL], seg=10, ref=(1, 0, 0))
    for dx, _ in pairs:
        if track: revolve(part, (x + dx, r, z - track), (0, 0, 1), [(0, .022), (2 * track, .022)], [METAL], seg=8, ref=(1, 0, 0))
        for side in ((-1, 1) if track else (0,)): wheel(part, x + dx, r, z + side * track, r, w)
    if len(pairs) > 1:
        lo = min(p[0] for p in pairs); hi = max(p[0] for p in pairs)
        revolve(part, (x + lo, r, z), (1, 0, 0), [(0, .026), (hi - lo, .026)], [METAL], seg=8)


def door_recess(part, fus, lo, hi, rows_lo, rows_hi, depth):
    """The dark cabin seen through the open door, with jambs that follow the hull."""
    for x, rows, n in ((lo, rows_lo, (1, 0, 0)), (hi, rows_hi, (-1, 0, 0))):
        edge = fus.eval(np.full(len(rows), x), rows); back = edge.copy(); back[:, 2] = depth
        part.grid(np.stack([edge, back]), np.tile(n, (2, len(rows), 1)), CABIN)
    a, b = fus.eval(lo, rows_lo[0]), fus.eval(hi, rows_hi[0]); c, d = fus.eval(lo, rows_lo[-1]), fus.eval(hi, rows_hi[-1])
    flat = lambda p: (p[0], p[1], depth)
    part.add([a, b, flat(b), flat(a)], [(0, 1, 0)] * 4, [(0, 1, 2, 3)], [FLOOR])
    part.add([c, d, flat(d), flat(c)], [(0, -1, 0)] * 4, [(0, 1, 2, 3)], [CABIN])
    part.add([flat(a), flat(b), flat(d), flat(c)], [(0, 0, 1)] * 4, [(0, 1, 2, 3)], [CABIN])


def boarding_stairs(name, sill, run, width, steps, truck):
    """Steps from the door sill down to the apron. The origin is the foot of the hull under the door."""
    part = Part(name); tread = run / steps
    for i in range(steps):
        top = sill * (1 - i / steps); z = tread * (i + .5)
        beam(part, (-width / 2, top - .034, z), (width / 2, top - .034, z), tread + .02, .068, IVORY)
    for side in (-1, 1):
        x = side * width * .5
        beam(part, (x, sill - .05, 0), (x, -.02, run * .97), .034, .085, METAL)
        if not truck: continue
        rail = lambda t, lift: (x, sill * (1 - t) + lift, run * t)
        beam(part, rail(-.02, .30), rail(.97, .30), .03, .032, METAL)
        for t in (.03, .5, .94): revolve(part, rail(t, 0), (0, 1, 0), [(0, .016), (.30, .016)], [(150, 138, 124)], seg=8, ref=(1, 0, 0))
        beam(part, (side * width * .46, .095, .03), (side * width * .46, .095, run * .93), .045, .05, (198, 188, 174))
        revolve(part, (side * width * .46, .095, .05), (0, 1, 0), [(0, .02), (sill - .2, .02)], [METAL], seg=8, ref=(1, 0, 0))
        for z in (.08, run * .88): wheel(part, side * width * .5, .058, z, .058, .045, seg=12)
    return part


def engine(part, front, y, z, r, length):
    L, R = length, r
    pr = [(-.2 * L, 0), (.03 * L, .36 * R), (.03 * L, .46 * R), (.16 * L, .52 * R), (.16 * L, .74 * R), (.19 * L, .79 * R),
          (.40 * L, .93 * R), (.62 * L, R), (.86 * L, .985 * R), (.95 * L, .94 * R), (L, .85 * R), (.985 * L, .765 * R),
          (.93 * L, .72 * R), (.72 * L, .70 * R), (.72 * L, .26 * R), (.80 * L, .17 * R), (.87 * L, 0)]
    cols = [(92, 90, 88), DARK, METAL, DARK, IVORY, IVORY, IVORY, IVORY, IVORY, LIP, LIP, DARK, DARK, FAN, HUB, HUB]
    revolve(part, (front - L, y, z), (1, 0, 0), pr, cols, sharp=(1, 2, 3, 4, 5, 9, 11, 13, 14), seg=22)


def build_jumbo():
    U = 7.68
    t = [(-.5005, .1249, .1251, .00002), (-.500, .121, .129, .004), (-.497, .113, .137, .0115), (-.490, .106, .143, .0175),
         (-.480, .1007, .147, .0215), (-.465, .0941, .150, .0252), (-.448, .0884, .152, .0285), (-.432, .0833, .153, .0312),
         (-.415, .0784, .154, .0345), (-.398, .0736, .1545, .0377), (-.382, .0689, .155, .0407), (-.365, .0643, .155, .0437),
         (-.349, .0601, .155, .0469), (-.332, .0560, .155, .0501), (-.315, .0520, .155, .0528), (-.299, .0481, .155, .0548),
         (-.282, .0446, .1552, .0560), (-.266, .0414, .1555, .0568), (-.249, .0387, .1560, .0575), (-.216, .0333, .1570, .0585),
         (-.183, .0305, .1579, .0593), (-.133, .0295, .1593, .0600), (-.050, .0292, .1617, .0607), (.000, .0290, .1622, .0610),
         (.100, .0288, .1628, .0610), (.166, .0290, .1632, .0610), (.183, .0292, .1638, .0610), (.199, .0296, .1664, .0610),
         (.216, .0300, .1723, .0609), (.232, .0304, .1768, .0607), (.249, .0308, .1799, .0607), (.266, .0312, .1814, .0605),
         (.282, .0318, .1817, .0602), (.299, .0326, .1818, .0597), (.315, .0337, .1816, .0588), (.332, .0345, .1810, .0577),
         (.349, .0355, .1801, .0565), (.365, .0368, .1788, .0553), (.382, .0392, .1767, .0529), (.398, .0424, .1730, .0499),
         (.415, .0474, .1657, .0464), (.432, .0525, .1560, .0425), (.448, .0583, .1440, .0373), (.465, .0659, .1324, .0304),
         (.481, .0760, .1221, .0225), (.492, .085, .113, .0155), (.498, .0949, .1076, .0078), (.500, .1005, .1025, .002),
         (.5004, .1014, .1016, .00002)]
    ramp = lambda x, a, b: float(np.clip((x - a) / (b - a), 0, 1)) ** 2 * (3 - 2 * float(np.clip((x - a) / (b - a), 0, 1)))
    table = [(x * U, b * U, (c + .3 * max(0, c - .164) * (x > .17)) * U, w * U,
              .5 - .07 * ramp(x, .17, .25) * (1 - ramp(x, .38, .47)), 2 + .25 * min(1, w / .045)) for x, b, c, w in t]
    fus = Fuselage(table)
    deck = 1.256

    def frac(k):
        def f(x):
            _, b, c, w, yw, n = fus.sec(x)
            return b + k * (np.minimum(c, deck) - b)
        return f
    band = lambda x: .078 * np.clip((3.62 - x) / .9, .12, 1) * np.clip((x + 3.5) / .8, .12, 1)
    # The game camera looks down at 55 degrees, so the livery sits a little higher on the flank than on the side sheet.
    stripe_lo = lambda x: frac(.47)(x) - band(np.asarray(x, float)) / 2
    stripe_hi = lambda x: frac(.47)(x) + band(np.asarray(x, float)) / 2
    sill = frac(.24); door_top = frac(.78); pane = frac(.645)
    levels = [sill, stripe_lo, stripe_hi, door_top]; divs = [4, 1, 1, 2, 6]

    door_x, aft_x, door_w = 1.98, -2.16, .37
    leaves = {door_x: Part('JumboDoor'), aft_x: Part('JumboAftDoor')}
    edges = [x + side * door_w / 2 for x in leaves for side in (-1, 1)]
    xs = stations(fus.x0, fus.x1, .16, [0, .004, .012, .03, .06, .105, .17, .26, .38, .52], keep=edges)
    paint = lambda b, x, side: VIOLET if b == 2 and -3.42 < x < 3.6 else IVORY
    body, panel = hull(fus, xs, levels, divs, paint,
                       door=lambda b, x: b in (1, 2, 3) and any(abs(x - d) < door_w / 2 for d in leaves))

    air = Part('JumboAirframe')
    for P, N, col, mask in body: air.grid(P, N, col, mask)
    P, N, col, mask = panel[0]
    for x, leaf in leaves.items():
        lo, hi = x - door_w / 2, x + door_w / 2
        mask_at_door = np.asarray(mask) & (np.abs((xs[:-1] + xs[1:]) / 2 - x) < door_w / 2)[:, None]
        leaf.grid(P, N, col, mask_at_door)
        leaf.grid(P - N * .012, -N, INNER, mask_at_door)
        rows_lo, _ = hull_rows(fus, [lo], levels, divs)
        rows_hi, _ = hull_rows(fus, [hi], levels, divs)
        door_recess(air, fus, lo, hi, rows_lo[0, 4:9], rows_hi[0, 4:9], .13)

    # Cabin windows, a small pane in every door, and the door outlines.
    doors = (aft_x, -.42, door_x)
    for side in (1, -1):
        for x in np.arange(-1.93, 3.44, .1075):
            if any(abs(x - d) < .255 for d in doors): continue
            fus.decal(air, side, window(x, float(pane(x)), .054, .078), GLASS)
        for x in np.linspace(1.87, 2.62, 8): fus.decal(air, side, window(x, 1.205, .054, .074), GLASS)
        for d in doors:
            surface = leaves.get(d, air) if side > 0 else air
            fus.decal(surface, side, window(d, float(pane(d)), .06, .084), GLASS, .005)
            fus.outline(air, side, d - door_w / 2 - .014, d + door_w / 2 + .014, float(sill(d)) - .014, float(door_top(d)) + .014, FRAME, .014, .07)
    # Bridge visor, three panes a side: a rear quarter light, a triangle, and the windshield wrapping to the centre post.
    low, top = 1.088, 1.236
    for side in (1, -1):
        fus.pane(air, side, [(3.055, low), (3.185, low), (3.185, top), (3.055, top)], GLASS, .026)
        fus.pane(air, side, [(3.205, low), (3.305, low), (3.205, top - .004)], GLASS, .014)
        fus.pane(air, side, [(3.232, top), (3.332, low), (3.37, low), (3.41, low), (3.46, low), (3.32, top), (3.275, top)], GLASS, .016, post=.022)

    # Wing-root fairing under the centre section.
    fair = Fuselage([(-.50, .33, .35, .001, .5, 2.4), (-.40, .29, .41, .28, .5, 2.4), (-.1, .235, .50, .50, .5, 2.6),
                     (.3, .205, .55, .58, .5, 2.8), (.9, .205, .56, .59, .5, 2.8), (1.35, .22, .53, .54, .5, 2.6),
                     (1.66, .26, .46, .38, .5, 2.4), (1.84, .33, .39, .001, .5, 2.4)])
    fx = stations(fair.x0, fair.x1, .22, [0, .02, .06, .13, .24])
    for P, N, col, mask in hull(fair, fx, [], [9], lambda b, x, s: IVORY)[0]: air.grid(P, N, col, mask)

    wing_y = lambda z: .52 + .145 * (z - .30)
    plan = [(.30, 1.64, .12, .25), (.54, 1.62, .17, .235), (1.00, 1.52, .26, .21), (1.31, 1.42, .31, .195),
            (1.92, 1.083, .30, .17), (2.23, .906, .23, .155), (2.84, .59, .10, .13), (3.15, .445, .03, .12),
            (3.38, .33, -.02, .10), (3.46, .29, -.04, .09)]
    for side in (1, -1):
        secs = [((le, wing_y(z), side * z), (te, wing_y(z), side * z), th) for z, le, te, th in plan]
        Lifting(round_tip(secs, (0, .12, side)), (0, 1, 0), camber=.16).skin(air, WING, around=24)
        # Upswept, violet-painted tip.
        zt, yt = 3.47, wing_y(3.46)
        let = [((.30, yt - .01, side * zt), (-.05, yt - .01, side * zt), .07),
               ((.17, yt + .13, side * (zt + .045)), (-.13, yt + .13, side * (zt + .045)), .05),
               ((-.03, yt + .40, side * (zt + .075)), (-.22, yt + .40, side * (zt + .075)), .034)]
        Lifting(round_tip(let, (0, 1, side * .15)), (0, -.18 * side, 1), taper=.3).skin(air, VIOLET, around=16)
        # Tailplane.
        tail = [((-2.50, 1.01, side * .05), (-3.43, 1.01, side * .05), .11), ((-2.56, 1.03, side * .30), (-3.43, 1.03, side * .30), .105),
                ((-3.07, 1.14, side * 1.42), (-3.42, 1.14, side * 1.42), .07)]
        Lifting(round_tip(tail, (0, .1, side)), (0, 1, 0), camber=.08).skin(air, WING, around=18)
        # Engines hang ahead of the leading edge on swept pylons.
        for z, front, yc, r, L in ((1.575, 1.77, .455, .258, .76), (2.50, 1.24, .625, .244, .72)):
            engine(air, front, yc, side * z, r, L)
            under = wing_y(z) - .03
            pylon = [((front - .22, yc + .5 * r, side * z), (front - L + .04, yc + .5 * r, side * z), .10),
                     ((front - .50, under, side * z), (front - L - .16, under, side * z), .075)]
            Lifting(pylon, (0, 0, 1), taper=.25).skin(air, IVORY, around=14)
        gear(air, .62, side * .62, .42, .098, .085, pairs=((-.12, 0), (.12, 0)), track=.068)
        gear(air, -.34, side * .27, .32, .098, .085, pairs=((-.12, 0), (.12, 0)), track=.068)
    gear(air, 2.90, 0, .40, .088, .075, track=.06)

    # Fin: the violet field sits behind a line parallel to the leading edge and above a rising diagonal.
    base, tip = 1.10, 2.78
    le = lambda y: -2.20 - .745 * (y - base); te = lambda y: -3.50 - .17 * (y - base)
    fin = Lifting(round_tip([((le(base), base, 0), (te(base), base, 0), .15), ((le(tip), tip, 0), (te(tip), tip, 0), .075)], (0, 1, 0)), (0, 0, 1), taper=.3)
    chord = lambda s: (le(base + s * (tip - base)) - te(base + s * (tip - base)))
    inset = lambda s: np.clip(.36 / chord(s), 0, .9)
    diag = lambda u, uc: .15 + .23 * np.clip((u - uc) / np.maximum(1 - uc, 1e-6), 0, 1)
    jc, J = 4, 11; cuts = [0, .5, 1, 1.25, 1.5, 1.75, 2, 3]          # row 2 is the diagonal, row 6 the cap line
    for sign in (1, -1):
        S = np.zeros((len(cuts), J + 1)); Uc = np.zeros_like(S)
        for _ in range(6):
            uc = inset(S); phi_c = np.arccos(1 - 2 * uc)
            j = np.arange(J + 1)[None, :]
            PH = np.where(j <= jc, phi_c * j / jc, phi_c + (np.pi - phi_c) * (j - jc) / (J - jc))
            u = (1 - np.cos(PH)) / 2; d = diag(u, uc)
            for i, c in enumerate(cuts):
                S[i] = d[i] * c if c <= 1 else (d[i] + (.93 - d[i]) * (c - 1) if c <= 2 else 1.0)
        fin.patch(air, sign * PH, S, lambda i, j: VIOLET if j >= jc and 2 <= i < 6 else IVORY)
    A, B = np.meshgrid(np.linspace(-np.pi, np.pi, 2 * J + 1), np.arange(1, len(fin.T), dtype=float))
    fin.patch(air, A, B, IVORY)

    spec = dict(length=round(fus.x1 - fus.x0, 2), span=6.96, halfWidth=round(float(fus.eval(door_x, fus.theta(door_x, sill(door_x)))[2]), 3),
                doorX=door_x, doorWidth=door_w, sill=round(float(sill(door_x)), 3), stairRun=.72, propellers=[])
    aft = dict(doorX=aft_x, sill=round(float(sill(aft_x)), 3),
               halfWidth=round(float(fus.eval(aft_x, fus.theta(aft_x, sill(aft_x)))[2]), 3))
    spec['aftExit'] = aft
    parts = {'JumboAirframe': air}
    origins, placed = {}, {}
    for prefix, exit in [('Jumbo', spec), ('JumboAft', aft)]:
        door_name, stair_name = prefix + 'Door', prefix + 'Stairs'
        x, height, z = exit['doorX'], exit['sill'], exit['halfWidth']
        parts[door_name] = leaves[x]
        parts[stair_name] = boarding_stairs(stair_name, height, spec['stairRun'], door_w + .03, 7, True)
        origins[door_name] = (x, height, z + .025)
        placed[stair_name] = (x, 0, z)
    return dict(name='jumbo', parts=parts, spec=spec, origin=origins, placed=placed)


def build_twin_prop():
    U = 4.75
    t = [(-.4925, .1939, .1941, .00002), (-.492, .188, .200, .004), (-.488, .183, .205, .009), (-.474, .176, .209, .0145),
         (-.445, .168, .211, .023), (-.40, .158, .2135, .033), (-.355, .147, .215, .043), (-.30, .132, .216, .054),
         (-.25, .1185, .2165, .064), (-.207, .107, .217, .071), (-.15, .092, .217, .0745), (-.07, .075, .217, .075),
         (0, .064, .217, .075), (.055, .058, .217, .075), (.2, .057, .217, .075), (.30, .058, .217, .075),
         (.327, .0585, .2145, .0748), (.37, .0595, .200, .072), (.384, .060, .1945, .070), (.418, .067, .177, .060),
         (.44, .075, .164, .050), (.465, .0895, .1485, .037), (.485, .104, .135, .022), (.497, .1145, .126, .009),
         (.5, .1185, .1215, .003), (.5004, .1199, .1201, .00002)]
    fus = Fuselage([(x * U, b * U, c * U, w * U, .5, 2 + .4 * min(1, w / .05)) for x, b, c, w in t])

    def frac(k):
        def f(x):
            _, b, c, w, yw, n = fus.sec(x)
            return b + k * (c - b)
        return f
    band = lambda x: .082 * np.clip((2.3 - x) / .9, .1, 1) * np.clip((x + 2.28) / 1.3, .1, 1)
    stripe_lo = lambda x: frac(.46)(x) - band(np.asarray(x, float)) / 2
    stripe_hi = lambda x: frac(.46)(x) + band(np.asarray(x, float)) / 2
    sill = frac(.15); door_top = frac(.84); pane = frac(.70)
    levels = [sill, stripe_lo, stripe_hi, door_top]; divs = [3, 1, 1, 3, 5]

    door_x, door_w = .90, .44; lo, hi = door_x - door_w / 2, door_x + door_w / 2
    xs = stations(fus.x0, fus.x1, .12, [0, .003, .009, .02, .04, .07, .11, .17, .25, .34], keep=(lo, hi))
    paint = lambda b, x, side: ROSE if b == 2 and -2.2 < x < 2.25 else IVORY
    body, panel = hull(fus, xs, levels, divs, paint, door=lambda b, x: b in (1, 2, 3) and lo < x < hi)
    air = Part('TwinPropAirframe'); door = Part('TwinPropDoor'); prop = Part('TwinPropPropeller')
    for P, N, col, mask in body: air.grid(P, N, col, mask)
    P, N, col, mask = panel[0]
    door.grid(P, N, col, mask); door.grid(P - N * .012, -N, INNER, mask)
    rows_lo, _ = hull_rows(fus, [lo], levels, divs); rows_hi, _ = hull_rows(fus, [hi], levels, divs)
    door_recess(air, fus, lo, hi, rows_lo[0, 3:9], rows_hi[0, 3:9], .10)

    for side in (1, -1):
        for x in (-.30, -.62, -.94, 1.33):
            fus.decal(air, side, window(x, float(pane(x)), .155, .15, .3, 3), GLASS)
        fus.outline(air, side, lo - .014, hi + .014, float(sill(door_x)) - .014, float(door_top(door_x)) + .014, FRAME, .014, .07)
        if side < 0: fus.decal(air, side, window(door_x, float(pane(door_x)), .14, .14, .3, 3), GLASS)
    fus.decal(door, 1, window(door_x, float(pane(door_x)), .14, .14, .3, 3), GLASS, .005)
    # Cockpit: a raked side light and a deep windshield that wraps the nose to a centre post.
    for side in (1, -1):
        fus.pane(air, side, [(1.525, .70), (1.788, .70), (1.652, .868), (1.525, .868)], GLASS, .035)
        fus.pane(air, side, [(1.692, .888), (1.868, .712), (1.975, .76), (1.99, 1.2), (1.80, 1.2)], GLASS, .03, post=.028)

    wing_y = lambda z: .47 + .062 * (z - .2)
    plan = [(.20, .20, -.48, .115), (.40, .20, -.48, .11), (1.0, .165, -.44, .10), (2.36, .10, -.30, .075)]
    nz, ny, hub = 1.0, .585, .545
    for side in (1, -1):
        secs = [((le, wing_y(z), side * z), (te, wing_y(z), side * z), th) for z, le, te, th in plan]
        Lifting(round_tip(secs, (0, .06, side)), (0, 1, 0), camber=.14).skin(air, IVORY, around=22)
        tail = [((-1.70, .915, side * .03), (-2.17, .915, side * .03), .07), ((-1.82, .935, side * .92), (-2.14, .935, side * .92), .05)]
        Lifting(round_tip(tail, (0, .03, side)), (0, 1, 0), camber=.06).skin(air, IVORY, around=16)
        nacelle = [(-.56, 0), (-.53, .04), (-.45, .085), (-.28, .13), (-.02, .158), (.24, .165), (.40, .16), (.49, .145), (hub - .03, .115), (hub - .03, .09)]
        revolve(air, (0, ny, side * nz), (1, 0, 0), nacelle, [IVORY] * 8 + [(120, 114, 106)], sharp=(8,), seg=24)
        gear(air, -.12, side * nz, .44, .125, .10, track=0)
    gear(air, 1.93, 0, .36, .095, .085, track=0)

    base, tip = .95, 1.78
    le = lambda y: -1.595 - .533 * (y - base); te = lambda y: -2.25 - .1506 * (y - base)
    fin = Lifting(round_tip([((le(base), base, 0), (te(base), base, 0), .075), ((le(tip), tip, 0), (te(tip), tip, 0), .046)], (0, 1, 0)), (0, 0, 1), taper=.3)
    chord = lambda s: le(base + s * (tip - base)) - te(base + s * (tip - base))
    S = np.repeat(np.array([0, .12, .24, .46, .68, .90, 1.0])[:, None], 11, 1)
    ua = np.clip(1 - .30 / chord(S), .05, .9); ub = np.clip(1 - .035 / chord(S), .1, .97)
    j = np.arange(11)[None, :]
    Uv = np.where(j <= 4, ua * j / 4, np.where(j <= 8, ua + (ub - ua) * (j - 4) / 4, ub + (1 - ub) * (j - 8) / 2))
    PH = np.arccos(1 - 2 * Uv)
    for sign in (1, -1): fin.patch(air, sign * PH, S, lambda i, j: ROSE if 4 <= j < 8 and 2 <= i < 5 else IVORY)
    A, B = np.meshgrid(np.linspace(-np.pi, np.pi, 21), np.arange(1, len(fin.T), dtype=float))
    fin.patch(air, A, B, IVORY)

    # Three-blade propeller around the origin; the stand spins it about x.
    revolve(prop, (-.03, 0, 0), (1, 0, 0), [(0, .095), (.02, .098), (.08, .085), (.145, .045), (.165, 0)], [PROP] * 4, seg=18)
    pitch = math.radians(32); c, s = math.cos(pitch), math.sin(pitch)
    for k in range(3):
        a = k * 2 * math.pi / 3; ca, sa = math.cos(a), math.sin(a)
        spin = lambda p: (p[0], p[1] * ca - p[2] * sa, p[1] * sa + p[2] * ca)
        blade = [((.03 + ch / 2 * s, r, ch / 2 * c), (.03 - ch / 2 * s, r, -ch / 2 * c), th)
                 for r, ch, th in ((.05, .06, .035), (.16, .105, .03), (.30, .115, .022), (.40, .085, .016))]
        blade = round_tip(blade, (0, 1, 0), steps=(40, 75, 89.5))
        blade = [(spin(l), spin(t), th) for l, t, th in blade]
        Lifting(blade, spin((c, 0, -s)), taper=.3).skin(prop, PROP, around=12)

    spec = dict(length=round(fus.x1 - fus.x0, 2), span=4.80, halfWidth=round(float(fus.eval(door_x, fus.theta(door_x, sill(door_x)))[2]), 3),
                doorX=door_x, doorWidth=door_w, sill=round(float(sill(door_x)), 3), stairRun=.60, propellers=[[hub, ny, nz], [hub, ny, -nz]])
    steps = boarding_stairs('TwinPropStairs', spec['sill'], spec['stairRun'], door_w - .03, 4, False)
    return dict(name='twin-prop', parts={'TwinPropAirframe': air, 'TwinPropDoor': door, 'TwinPropStairs': steps, 'TwinPropPropeller': prop},
                spec=spec, origin={'TwinPropDoor': (door_x, spec['sill'], spec['halfWidth'] + .025)},
                placed={'TwinPropStairs': (door_x, 0, spec['halfWidth'])})


def to_blender(model):
    """One object per exported mesh, Z up, with the lit paint as its colour attribute."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    paint = bpy.data.materials.new('Station paint'); paint.use_nodes = True
    nodes = paint.node_tree.nodes; attr = nodes.new('ShaderNodeVertexColor'); attr.layer_name = 'Paint'
    bsdf = nodes.get('Principled BSDF'); paint.node_tree.links.new(attr.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = .36
    rig = bpy.data.objects.new(model['name'], None); bpy.context.collection.objects.link(rig)
    placed = [(name, part, model.get('placed', {}).get(name, (0, 0, 0))) for name, part in model['parts'].items() if 'Propeller' not in name]
    placed += [(f'TwinPropPropeller.{i}', model['parts']['TwinPropPropeller'], at) for i, at in enumerate(model['spec']['propellers'])]
    for name, part, at in placed:
        P, N = part.arrays(); P = P + np.array(at)
        me = bpy.data.meshes.new(name); me.from_pydata([(x, -z, y) for x, y, z in P], [], [list(f) for f in part.F]); me.update()
        for poly in me.polygons: poly.use_smooth = True
        color = me.color_attributes.new(name='Paint', type='FLOAT_COLOR', domain='CORNER')
        light = part.light if part.light is not None else np.ones(len(P)); k = 0
        # from_pydata keeps face order; faces may have been rotated, never reordered.
        for poly, base in zip(me.polygons, part.C):
            srgb = np.array(base) / 255; lin = np.where(srgb <= .04045, srgb / 12.92, ((srgb + .055) / 1.055) ** 2.4)
            for li in poly.loop_indices:
                color.data[li].color = (*(lin * light[me.loops[li].vertex_index]), 1)
        me.normals_split_custom_set_from_vertices([(x, -z, y) for x, y, z in N])
        me.materials.append(paint)
        obj = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(obj); obj.parent = rig
    return rig


def render(rig, prefix, length):
    sc = bpy.context.scene
    try: sc.render.engine = 'BLENDER_EEVEE'
    except TypeError: sc.render.engine = 'BLENDER_EEVEE_NEXT'
    sc.view_settings.view_transform = 'Standard'
    world = bpy.data.worlds.new('Plaza'); world.use_nodes = True; sc.world = world
    world.node_tree.nodes['Background'].inputs[0].default_value = (1, .97, .93, 1); world.node_tree.nodes['Background'].inputs[1].default_value = .75
    sun = bpy.data.objects.new('Key', bpy.data.lights.new('Key', 'SUN')); sun.data.energy = 2.6; sun.data.angle = .35
    sun.rotation_euler = (math.radians(38), math.radians(-12), math.radians(-32)); sc.collection.objects.link(sun)
    floor = bpy.data.materials.new('Plaza floor'); floor.use_nodes = True
    floor.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.905, .80, .69, 1)
    floor.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = .9
    bpy.ops.mesh.primitive_plane_add(size=80); bpy.context.object.data.materials.append(floor); ground = bpy.context.object
    cam = bpy.data.objects.new('Game camera', bpy.data.cameras.new('Game camera')); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.type = 'ORTHO'; cam.data.clip_end = 200

    def shot(name, direction, yaw, scale, size, target=(0, 0, .6)):
        rig.rotation_euler = (0, 0, math.radians(yaw)); cam.data.ortho_scale = scale
        d = Vector(direction).normalized(); cam.location = Vector(target) + d * 40
        cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
        sc.render.resolution_x, sc.render.resolution_y = size
        sc.render.filepath = str(PREVIEW / f'{prefix}-{name}.png'); bpy.ops.render.render(write_still=True)
    e = math.asin(.815)
    shot('game', (0, -math.cos(e), math.sin(e)), -27, length * 1.25, (1400, 1100))
    shot('concept', (0, -math.cos(math.radians(38)), math.sin(math.radians(38))), -27, length * 1.25, (1400, 1000))
    ground.hide_render = True
    shot('side', (0, -1, 0), 0, length * 1.1, (1600, 620), (0, 0, length * .16))
    shot('top', (0, 0, 1), 0, length * 1.1, (1600, 1600))
    shot('front', (1, 0, 0), 0, length * 1.0, (1600, 620), (0, 0, length * .16))
    shot('nose-side', (0, -1, 0), 0, length * .27, (1200, 800), (length * .385, 0, length * .14))
    shot('nose-top', (0, 0, 1), 0, length * .27, (1200, 800), (length * .385, 0, 0))
    ground.hide_render = False
    shot('nose', (.25, -math.cos(math.radians(40)), math.sin(math.radians(40))), -27, length * .34, (1200, 1000), (length * .33, -length * .16, length * .13))
    rig.rotation_euler = (0, 0, 0); ground.hide_render = False


specs = {}
for build in (build_jumbo, build_twin_prop):
    model = build(); name = model['name']; print(name)
    for p in model['parts'].values(): p.compact()
    bake_light([p for n, p in model['parts'].items() if n.endswith(('Airframe', 'Door'))])
    for n, p in model['parts'].items():
        if n.endswith('Stairs'): bake_light([p])
    objects = {n: corners(p, model.get('origin', {}).get(n, (0, 0, 0))) for n, p in model['parts'].items()}
    write_glb(ROOT / 'src/game/models' / f'{name}.glb', objects)
    specs[name] = model['spec']
    rig = to_blender(model)
    if PREVIEW: PREVIEW.mkdir(parents=True, exist_ok=True); render(rig, name, model['spec']['length'])
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(HERE / f'{name}.blend'), check_existing=False)
(ROOT / 'src/game/models/aircraft.json').write_text(json.dumps(specs, indent=2) + '\n')
