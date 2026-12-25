"""Transit driver in the orange-banded service cap."""
from math import cos, pi, radians, sin


def character(m):
    charcoal = '383635'
    m.ell('Blank head', (0, -.015, .729), (.279, .256, .280), charcoal, 'skin')
    m.lathe('Body', (0, 0, 0), [
        (.145, .085, .080), (.152, .145, .117), (.168, .181, .146),
        (.199, .198, .157), (.254, .203, .165), (.370, .182, .144),
        (.451, .145, .118), (.510, .096, .085)
    ], charcoal, 'skin', 'Torso')
    for sign, side in ((-1, 'L'), (1, 'R')):
        m.lathe('Leg ' + side, (sign * .104, 0, 0), [
            (.002, .034, .041), (.008, .047, .052), (.020, .054, .060),
            (.071, .059, .065), (.181, .069, .074), (.217, .063, .066)
        ], charcoal, 'skin', 'Leg.' + side, sides=9 if m.low else 20)
        m.lathe('Arm ' + side, (sign * .219, .001, .223), [
            (0, .021, .024), (.008, .039, .039), (.025, .049, .050),
            (.061, .055, .058), (.112, .056, .059), (.170, .049, .052),
            (.215, .037, .040), (.245, .012, .015),
        ], charcoal, 'skin', 'Arm.' + side, rot=(0, -sign * 15, 0))

    mount = (.013, -.012, .890)
    slope = (5, 9, 2)
    def hat(name, profile, color):
        return m.lathe(name, mount, profile, color, 'cloth', 'Head',
                       rot=slope, sides=20 if m.low else 48)

    hat('Cap welt and fitted band', [
        (-.006, .232, .209), (0, .242, .217), (.013, .244, .220),
        (.040, .246, .222), (.061, .248, .224),
    ], '272421')
    hat('Orange woven band', [
        (.018, .244, .220), (.020, .246, .222), (.042, .248, .224),
        (.046, .248, .224),
    ], 'fb9f36')
    hat('Flat topped service crown', [
        (.045, .248, .224), (.049, .250, .227), (.102, .264, .240),
        (.125, .272, .246), (.133, .272, .246), (.140, .264, .239),
        (.144, .242, .222), (.147, .164, .148), (.147, .040, .036),
    ], '29282c')

    # The rounded bill leaves the headband tangent at the temples and dips
    # over the forehead. Its rolled lip catches a narrow rim of studio light.
    segments = 14 if m.low else 34
    verts, faces = [], []
    loops = ((0,.003), (.60,.005), (.96,.003), (1,-.002), (.98,-.010), (0,-.009))
    for i in range(segments + 1):
        a = (i / segments - .5) * pi * 1.12
        front = max(0, cos(a))
        for s, z in loops:
            verts.append(((.239 + .026 * s) * sin(a),
                          -(.219 + .163 * (front ** .55) * s) * cos(a),
                          z - .038 * front * s))
    n = len(loops)
    for i in range(segments):
        for j in range(n):
            a, b = i*n+j, i*n+(j+1)%n
            faces.append((a, b, b+n, a+n))
    faces.extend((tuple(reversed(range(n))), tuple(range(segments*n, (segments+1)*n))))
    peak = m.mesh('Rounded black peak', verts, faces, '39383d', 'cloth')
    peak.location = mount
    peak.rotation_euler = tuple(map(radians, slope))
