"""Build five +Z-forward, grounded clay ranger vehicles for Dinosaur Breakout.

Run python3 assets/source/lte/dinosaur-breakout/build-ranger-vehicles.py [output.glb].
The meshes are in world units and each has one opaque vertex-colored draw.

The shapes follow the approved concepts in docs/lte/dinosaur-ranger-vehicle-concepts:
chunky toy bodies made of a few smooth rounded boxes, the same build as the campaign
vehicles' RoundedBoxGeometry. The four passenger vehicles use about 2,900 to 3,700
triangles each. The six-wheel tow truck uses about 5,600 including its boom and hook.
Each vehicle keeps the footprint of the fleet it replaces, so the bus service's doors
and boarding paths still start inside its body.
"""
from argparse import ArgumentParser
from importlib.util import module_from_spec, spec_from_file_location
from math import atan2, cos, hypot, pi, sin, sqrt, tan
from pathlib import Path

here = Path(__file__).resolve().parent
spec = spec_from_file_location("ranger_geometry", here / "build-cage.py")
geo = module_from_spec(spec)
spec.loader.exec_module(geo)

# Shared fleet paint. Bodies stay light so the vehicles do not read dim beside the campaign set.
IVORY, CHARCOAL, GLASS, HUB = "F2E9DC", "3A3A3C", "56646E", "EFE6D6"
RED = "C93945"


def unit(v):
    length = sqrt(sum(x*x for x in v)) or 1
    return tuple(x/length for x in v)


def smooth_face(m, pts, normals, color):
    """Add a convex polygon with per-vertex normals, wound to face its normals."""
    face = geo.cross(geo.sub(pts[1], pts[0]), geo.sub(pts[2], pts[0]))
    mean = tuple(sum(n[i] for n in normals) for i in range(3))
    if geo.dot(face, mean) < 0:
        pts, normals = list(reversed(pts)), list(reversed(normals))
    base = len(m.positions)
    m.positions.extend(geo.sub(p, m.origin) for p in pts)
    m.normals.extend(unit(n) for n in normals)
    m.colors.extend([geo.linear(color)] * len(pts))
    for i in range(1, len(pts)-1):
        m.indices.extend((base, base+i, base+i+1))


def rbox(m, color, x, y, z, w, h, d, r=.08, seg=1):
    """A rounded box with smooth corners: each face grid has 2*seg+1 spans, like RoundedBoxGeometry."""
    half = (w/2, h/2, d/2)
    r = min(r, *(v*.999 for v in half)) if seg else 0
    inner = tuple(v-r for v in half)
    center = (x, y, z)
    if not seg or r <= 0:
        stations = lambda k: [-half[k], half[k]]
    else:
        def stations(k):
            arc = [inner[k] + r*tan(pi/4*i/seg) for i in range(seg+1)]
            return [-v for v in reversed(arc)] + arc
    def place(p):
        c = tuple(max(-inner[i], min(inner[i], p[i])) for i in range(3))
        n = unit(tuple(p[i]-c[i] for i in range(3)))
        if r <= 0:
            return tuple(center[i]+p[i] for i in range(3)), n
        return tuple(center[i]+c[i]+n[i]*r for i in range(3)), n
    for axis in range(3):
        u, v = [k for k in range(3) if k != axis]
        us, vs = stations(u), stations(v)
        for sign in (-1, 1):
            grid = []
            for a in us:
                row = []
                for b in vs:
                    p = [0, 0, 0]
                    p[axis], p[u], p[v] = sign*half[axis], a, b
                    if r <= 0:
                        n = [0, 0, 0]; n[axis] = sign
                        row.append((tuple(center[i]+p[i] for i in range(3)), tuple(n)))
                    else:
                        row.append(place(p))
                grid.append(row)
            for i in range(len(us)-1):
                for j in range(len(vs)-1):
                    q = [grid[i][j], grid[i+1][j], grid[i+1][j+1], grid[i][j+1]]
                    smooth_face(m, [c[0] for c in q], [c[1] for c in q], color)


def wheel(m, x, y, z, side, radius=.50, width=.34, around=14):
    """A fat clay tyre with rounded shoulders and a domed ivory hub, facing out along +/-X."""
    hw, corner, hub = width/2, .11, radius*.52
    # Profile rows run from the inner sidewall, over the tread, to the outer sidewall:
    # (offset along the axle, radius, normal along the axle, radial normal).
    rows = [(-hw, hub, -1, 0), (-hw, radius-corner, -1, 0)]
    for a in (pi/4,):
        rows.append((-hw+corner-corner*cos(a), radius-corner+corner*sin(a), -cos(a), sin(a)))
    rows += [(-hw+corner, radius, 0, 1), (hw-corner, radius, 0, 1)]
    for a in (pi/4,):
        rows.append((hw-corner+corner*cos(a), radius-corner+corner*sin(a), cos(a), sin(a)))
    rows += [(hw, radius-corner, 1, 0), (hw, hub, 1, 0)]
    def point(offset, rad, angle):
        return (x+side*offset, y+rad*cos(angle), z+rad*sin(angle))
    def normal(na, nr, angle):
        return (side*na, nr*cos(angle), nr*sin(angle))
    for (o0, r0, a0, b0), (o1, r1, a1, b1) in zip(rows, rows[1:]):
        for i in range(around):
            t0, t1 = 2*pi*i/around, 2*pi*(i+1)/around
            smooth_face(m, [point(o0, r0, t0), point(o0, r0, t1), point(o1, r1, t1), point(o1, r1, t0)],
                        [normal(a0, b0, t0), normal(a0, b0, t1), normal(a1, b1, t1), normal(a1, b1, t0)], CHARCOAL)
    # A low dome reads as a plain hub disc from the station camera.
    tip = (x+side*(hw+.035), y, z)
    for i in range(around):
        t0, t1 = 2*pi*i/around, 2*pi*(i+1)/around
        smooth_face(m, [point(hw+.004, hub, t0), point(hw+.004, hub, t1), tip],
                    [normal(.7, .7, t0), normal(.7, .7, t1), (side, 0, 0)], HUB)


def wheels(m, axle, track=.94):
    for side in (-1, 1):
        for zz in (-axle, axle):
            wheel(m, side*track, .50, zz, side)


GLYPHS = {
    "A": [[(-.15, -.19), (0, .19), (.15, -.19)], [(-.08, -.05), (.08, -.05)]],
    "B": [[(-.13, -.18), (-.13, .18), (.055, .18), (.13, .13), (.13, .065), (.05, .012), (-.13, .012)],
          [(.045, .012), (.14, -.045), (.14, -.125), (.075, -.18), (-.13, -.18)]],
    "C": [[(.13, .12), (.065, .18), (-.065, .18), (-.14, .1), (-.14, -.10), (-.065, -.18), (.065, -.18), (.13, -.12)]],
    "D": [[(-.13, -.18), (-.13, .18), (.035, .18), (.14, .085), (.14, -.085), (.035, -.18), (-.13, -.18)]],
    "E": [[(-.12, -.17), (-.12, .17), (.13, .17)], [(-.12, .008), (.085, .008)], [(-.12, -.17), (.13, -.17)]],
}


def badge(m, top, z, letter, plate=IVORY, ink=CHARCOAL):
    """A round bonnet badge with one bold letter. Its top faces the cab, as on the old fleet code."""
    radius, around = .34, 16
    rim = [(radius*cos(2*pi*i/around), top, z+radius*sin(2*pi*i/around)) for i in range(around)]
    lift = [(px, top+.022, pz) for px, _, pz in rim]
    for i in range(around):
        k = (i+1) % around
        out = (rim[i][0]+rim[k][0], 0, rim[i][2]+rim[k][2]-2*z)
        m.face([rim[i], rim[k], lift[k], lift[i]], out, plate)
    m.face(lift, (0, 1, 0), plate)
    y = top+.030
    for stroke in GLYPHS[letter]:
        # A joined strip gives one solid stroke. Separate caps would overlap and flicker.
        normals = []
        for (x1, y1), (x2, y2) in zip(stroke, stroke[1:]):
            length = hypot(x2-x1, y2-y1)
            normals.append((-(y2-y1)/length, (x2-x1)/length))
        closed = stroke[0] == stroke[-1]
        edges = []
        for index, (sx, sy) in enumerate(stroke):
            prev = normals[index-1] if index else normals[-1] if closed else normals[0]
            nxt = normals[index] if index < len(normals) else normals[0] if closed else normals[-1]
            scale = .046 / (1+prev[0]*nxt[0]+prev[1]*nxt[1])
            nx, ny = (prev[0]+nxt[0])*scale, (prev[1]+nxt[1])*scale
            edges.append([(1.25*(sx+sign*nx), y, z-1.25*(sy+sign*ny)) for sign in (-1, 1)])
        for a, b in zip(edges, edges[1:]):
            m.face([a[0], a[1], b[1], b[0]], (0, 1, 0), ink)


def chassis(m, body, half, axle, bonnet_back, letter, plate=IVORY, ink=CHARCOAL, body_top=1.22):
    """Wheels, the rounded lower body, a raised bonnet with its badge, and charcoal bumpers."""
    wheels(m, axle)
    low = .36
    rbox(m, body, 0, (low+body_top)/2, 0, 1.86, body_top-low, 2*half, .17, 2)
    bonnet_front = half-.04
    rbox(m, body, 0, body_top+.06, (bonnet_back+bonnet_front)/2, 1.78, .24, bonnet_front-bonnet_back, .11, 2)
    for end in (-1, 1):
        rbox(m, CHARCOAL, 0, .52, end*(half+.04), 1.92, .26, .24, .10, 1)
    badge(m, body_top+.18, (bonnet_back+bonnet_front)/2, letter, plate, ink)


def windscreen(m, body, z, bottom, top, width=1.80):
    rbox(m, body, 0, (bottom+top)/2, z, width, top-bottom, .14, .06, 1)
    rbox(m, GLASS, 0, (bottom+top)/2+.02, z+.06, width-.30, top-bottom-.18, .05, .02, 1)


def jeep():
    m = geo.Mesh("RangerJeep")
    body, floor = "97B061", "7F9752"
    half, axle = 1.86, 1.18
    chassis(m, body, half, axle, .50, "A", body_top=1.02)
    # Open tub: a darker floor, low side walls and a tail wall around two ivory seats.
    rbox(m, floor, 0, 1.03, -.68, 1.48, .04, 2.30, .02, 1)
    for side in (-1, 1):
        rbox(m, body, side*.84, 1.20, -.70, .20, .36, 2.32, .08, 1)
        rbox(m, IVORY, side*.40, 1.17, -.30, .60, .20, .62, .08, 1)
        rbox(m, IVORY, side*.40, 1.50, -.60, .60, .62, .18, .08, 1)
        # Integral rounded roll bar over the seats.
        rbox(m, IVORY, side*.80, 1.66, -.98, .17, .86, .17, .08, 1)
    rbox(m, body, 0, 1.20, -1.78, 1.86, .36, .20, .08, 1)
    rbox(m, IVORY, 0, 2.02, -.98, 1.77, .17, .17, .08, 1)
    windscreen(m, body, .40, 1.14, 1.86)
    return m


def pickup():
    m = geo.Mesh("FieldPickup")
    body = "D9954D"
    half, axle = 2.22, 1.39
    chassis(m, body, half, axle, .95, "B")
    # A rounded ivory cab with one large windscreen and a side window on each door.
    rbox(m, IVORY, 0, 1.62, .32, 1.78, .80, 1.26, .17, 2)
    rbox(m, GLASS, 0, 1.70, .94, 1.42, .44, .06, .03, 1)
    for side in (-1, 1):
        rbox(m, GLASS, side*.89, 1.72, .38, .05, .38, .72, .03, 1)
        rbox(m, body, side*.85, 1.40, -1.28, .20, .36, 1.88, .08, 1)
    rbox(m, body, 0, 1.40, -2.12, 1.86, .36, .20, .08, 1)
    # One big plain crate in the open bed.
    rbox(m, IVORY, 0, 1.58, -1.22, 1.10, .72, 1.10, .13, 2)
    return m


def medical():
    m = geo.Mesh("Medical4x4")
    half, axle = 2.18, 1.38
    chassis(m, IVORY, half, axle, 1.12, "C", RED, IVORY)
    # Short cab, tall rounded care box and one thick red belt stripe around the body.
    rbox(m, IVORY, 0, 1.64, .64, 1.80, .84, .98, .17, 2)
    rbox(m, GLASS, 0, 1.72, 1.14, 1.42, .44, .06, .03, 1)
    for side in (-1, 1):
        rbox(m, GLASS, side*.91, 1.74, .66, .05, .36, .54, .03, 1)
    rbox(m, IVORY, 0, 1.63, -1.02, 1.94, 1.22, 2.30, .19, 2)
    rbox(m, RED, 0, 1.10, -.04, 1.98, .17, 4.30, .06, 1)
    rbox(m, RED, 0, 2.15, .64, .52, .18, .34, .07, 1)
    for side in (-1, 1):
        rbox(m, RED, side*.975, 1.74, -1.06, .03, .56, .18, 0, 0)
        rbox(m, RED, side*.975, 1.74, -1.06, .03, .18, .56, 0, 0)
    return m


def safari():
    m = geo.Mesh("SafariTransport")
    body = "C9B27A"
    half, axle = 2.48, 1.60
    chassis(m, body, half, axle, 1.32, "D")
    windscreen(m, body, 1.18, 1.22, 1.86)
    # Open sides with low rails, two benches behind the driver and a flat ivory canopy on four posts.
    for side in (-1, 1):
        rbox(m, body, side*.85, 1.38, -.64, .20, .32, 3.56, .08, 1)
        for zz in (1.02, -2.30):
            rbox(m, body, side*.80, 1.78, zz, .14, 1.00, .14, .06, 1)
    rbox(m, body, 0, 1.38, -2.40, 1.86, .32, .20, .08, 1)
    for zz in (.52, -.62, -1.76):
        rbox(m, IVORY, 0, 1.33, zz, 1.46, .20, .54, .08, 1)
        rbox(m, IVORY, 0, 1.62, zz-.26, 1.46, .44, .16, .07, 1)
    rbox(m, IVORY, 0, 2.30, -.64, 1.92, .14, 3.62, .07, 2)
    return m


def recovery_wrecker():
    teal, dark, gold, chrome = "448F95", "365C65", "F4AC31", "D7D6C4"
    m = geo.Mesh("RecoveryWrecker")
    # Flat-front cab and tandem rear axles put the hook in silhouette.
    for side in (-1, 1):
        for z in (1.32, -.56, -1.49):
            wheel(m, side*.91, .44, z, side, radius=.44, width=.32)
    rbox(m, CHARCOAL, 0, .53, -.02, 1.80, .37, 4.56, .1, 2)
    rbox(m, teal, 0, .82, -.05, 1.9, .49, 4.48, .1, 2)
    for side in (-1, 1):
        rbox(m, dark, side*.85, 1.055, -.86, .25, .35, 2.55, .055)
        rbox(m, chrome, side*.97, .86, -.8, .095, .13, 2.44, .035)
        rbox(m, teal, side*.74, 1.01, 1.30, .57, .22, 1.31, .085, 2)
    rbox(m, teal, 0, 1.46, 1.29, 1.78, 1.09, 1.63, .15, 2)
    rbox(m, GLASS, 0, 1.64, 2.087, 1.42, .47, .07, .03)
    for side in (-1, 1):
        rbox(m, GLASS, side*.866, 1.66, 1.38, .075, .44, 1.02, .035)
        rbox(m, chrome, side*.58, 1.09, 2.115, .34, .13, .07, .025)
    rbox(m, CHARCOAL, 0, .92, 2.14, .81, .20, .08, .025)
    rbox(m, chrome, 0, .605, 2.27, 1.91, .22, .17, .06)
    rbox(m, teal, 0, 2.0, 1.29, 1.76, .14, 1.54, .06)
    badge(m, 2.076, 1.42, 'E', IVORY, CHARCOAL)
    rbox(m, CHARCOAL, 0, 2.10, .76, .99, .12, .23, .035)
    for side in (-1, 1):
        rbox(m, gold, side*.36, 2.185, .76, .27, .17, .21, .062, 2)
    # The raised yellow boom is large enough to read from the opening game camera.
    rbox(m, dark, 0, 1.13, -.72, 1.42, .23, 2.52, .09)
    rbox(m, gold, 0, 1.29, -.32, .72, .25, .85, .095, 2)
    m.beam((0, 1.41, -.13), (0, 2.55, -1.72), .49, .36, gold, bevel=.07)
    m.beam((0, 2.46, -1.60), (0, 2.69, -2.18), .32, .23, dark, bevel=.045)
    m.pin((-.22, 2.66, -2.16), (.22, 2.66, -2.16), .13, gold, across=(0, 1, 0))
    for side in (-1, 1):
        m.pin((side*.29, 1.26, -1.12), (side*.20, 1.99, -.99), .068, chrome)
    m.pin((0, 2.59, -2.19), (0, 1.90, -2.19), .037, CHARCOAL)
    rbox(m, gold, 0, 1.91, -2.19, .22, .23, .17, .055)
    chain = [(0, 1.83, -2.19), (0, 1.71, -2.19), (0, 1.64, -2.28), (0, 1.67, -2.39), (0, 1.77, -2.39)]
    for a, b in zip(chain, chain[1:]):
        m.beam(a, b, .105, .086, CHARCOAL, bevel=.018)
    return m


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("output", nargs="?", type=Path, default=geo.SKINS/"90"/"ranger-vehicles.glb")
    args = parser.parse_args()
    geo.write_glb([jeep(), pickup(), medical(), safari(), recovery_wrecker()], args.output,
                  generator="Ranger fleet with six-wheel recovery wrecker", material="Painted clay", roughness=.88, metallic=0, packed=True)
