"""Build the open-top clay transport cage for Dinosaur Breakout.

Run python3 assets/source/lte/dinosaur-breakout/build-clay-cage.py --version N.
Concept: docs/lte/dinosaur-cage-concept/cage-open-with-dino.png, without the base.

The cage is in game units and fits the green Allosaurus's idle loop. It keeps the
v9 cage's footprint, its hinge and its two vertex-colored meshes: Body and a hinge-local
Gate. TransportCage relies on these for the drop, the gate swing and the tip over the skid.
The bottom is open, with no sill or runners. Rods are 8-sided with smooth normals. Blocks are chamfered with flat faces.
"""
from argparse import ArgumentParser
from importlib.util import module_from_spec, spec_from_file_location
from math import cos, sin, tau
from pathlib import Path

here = Path(__file__).resolve().parent
spec = spec_from_file_location("cage_geometry", here / "build-cage.py")
geo = module_from_spec(spec)
spec.loader.exec_module(geo)
unit, cross, sub, dot, linear = geo.unit, geo.cross, geo.sub, geo.dot, geo.linear

# The accent is the event's door paint (skin.json scene). The frame is a little darker and
# cooler than the walkers so the bars stay readable inside a crowd.
ORANGE = "E8A246"  # Door color
FRAME = "35393D"   # Bars, posts and rims

# Fitted to the v9 cage so the Allosaurus, the hinge and the skid edge do not move.
HINGE = (-.6864, 0, 2.3986)
X = .74             # Post and side-bar plane
FRONT, BACK = 2.3986, -2.163
TOP = 2.40          # Top rim height
FLOOR = .088        # Height of the bottom rim. The bottom stays open: the Allosaurus stands on the plaza.
ROD = .062          # Bar radius
POST = .088         # Post and rim radius


def rod(mesh, a, b, radius, color, sides=8):
    """A smooth-shaded round rod. Its flat end caps are usually buried in a joint."""
    axis = unit(sub(b, a))
    helper = (0, 1, 0) if abs(axis[1]) < .9 else (1, 0, 0)
    u = unit(cross(axis, helper))
    v = cross(axis, u)
    paint = linear(color)
    dirs = [tuple(cos(i*tau/sides)*u[j] + sin(i*tau/sides)*v[j] for j in range(3)) for i in range(sides)]
    base = len(mesh.positions)
    for end in (a, b):
        for d in dirs:
            mesh.positions.append(sub(tuple(end[j] + radius*d[j] for j in range(3)), mesh.origin))
            mesh.normals.append(d)
            mesh.colors.append(paint)
    for i in range(sides):
        k = (i+1) % sides
        mesh.indices.extend((base+i, base+k, base+sides+k, base+i, base+sides+k, base+sides+i))
    for end, sign in ((a, -1), (b, 1)):
        mesh.face([tuple(end[j] + radius*d[j] for j in range(3)) for d in dirs],
                  tuple(sign*x for x in axis), color)


def block(mesh, center, size, color, chamfer=.06):
    """A chamfered box: an octagonal extrusion along X with chamfered ends."""
    cx, cy, cz = center
    hx, hy, hz = (s/2 for s in size)
    c = min(chamfer, hx*.45, hy*.45, hz*.45)
    profile = [(-hz+c, -hy), (hz-c, -hy), (hz, -hy+c), (hz, hy-c),
               (hz-c, hy), (-hz+c, hy), (-hz, hy-c), (-hz, -hy+c)]
    def ring(x, inset):
        return [(x, cy + y*(1 - inset/hy if y else 1), cz + z*(1 - inset/hz)) for z, y in profile]
    rings = [ring(cx-hx, c), ring(cx-hx+c, 0), ring(cx+hx-c, 0), ring(cx+hx, c)]
    mesh.face(rings[0], (-1, 0, 0), color)
    mesh.face(rings[3], (1, 0, 0), color)
    for r in range(3):
        for i in range(8):
            k = (i+1) % 8
            quad = [rings[r][i], rings[r][k], rings[r+1][k], rings[r+1][i]]
            mid = tuple(sum(p[j] for p in quad)/4 for j in range(3))
            mesh.face(quad, sub(mid, center), color)


def build():
    body, gate = geo.Mesh("Body"), geo.Mesh("Gate", HINGE)
    mid = (FRONT + BACK) / 2

    # No floor or sill. A thin bottom rim joins the posts on the sides and back.
    # The front is open below the gate, whose own bottom rail meets the ground.
    for side in (-1, 1):
        rod(body, (side*X, FLOOR, BACK), (side*X, FLOOR, FRONT), POST, FRAME)
    rod(body, (-X, FLOOR, BACK), (X, FLOOR, BACK), POST, FRAME)

    corners = [(sx*X, z) for z in (BACK, FRONT) for sx in (-1, 1)]
    for x, z in corners:
        rod(body, (x, FLOOR, z), (x, TOP, z), POST, FRAME)
        # Orange caps at all eight corners.
        for y in (FLOOR, TOP):
            block(body, (x, y, z), (.25, .22, .25), ORANGE, .07)

    # Top rim. The front rail above the gate belongs to the body.
    for side in (-1, 1):
        rod(body, (side*X, TOP, BACK), (side*X, TOP, FRONT), POST, FRAME)
    for z in (BACK, FRONT):
        rod(body, (-X, TOP, z), (X, TOP, z), POST, FRAME)

    # Five widely spaced bars a side, three at the back. All stand on the bottom rim.
    span = FRONT - BACK
    for side in (-1, 1):
        for i in range(1, 6):
            z = BACK + span*i/6
            rod(body, (side*X, FLOOR, z), (side*X, TOP, z), ROD, FRAME)
    for x in (-X/2, 0, X/2):
        rod(body, (x, FLOOR, BACK), (x, TOP, BACK), ROD, FRAME)

    # Open roof: three crossbars, nothing on top.
    for z in (BACK + span*.22, mid, FRONT - span*.22):
        rod(body, (-X, TOP, z), (X, TOP, z), ROD+.01, FRAME)

    # Orange hinge collars on the front-left post.
    for y in (.70, 2.0):
        rod(body, (-X, y-.09, FRONT), (-X, y+.09, FRONT), POST+.025, ORANGE)

    # Gate: hinge-local. A frame, three bars and the orange latch on the free side.
    stile_l, stile_r = -X+.13, X-.08
    low, high = FLOOR, TOP-.17
    z = FRONT
    for x in (stile_l, stile_r):
        rod(gate, (x, low, z), (x, high, z), ROD+.01, FRAME)
    for y in (low, high):
        rod(gate, (stile_l, y, z), (stile_r, y, z), ROD+.01, FRAME)
    for i in range(1, 4):
        x = stile_l + (stile_r - stile_l)*i/4
        rod(gate, (x, low, z), (x, high, z), ROD, FRAME)
    for y in (.70, 2.0):
        rod(gate, (-X+.02, y, z), (stile_l, y, z), ROD, FRAME)
    block(gate, (stile_r-.08, 1.32, z+.07), (.26, .34, .12), ORANGE, .05)
    return [body, gate]


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--version", required=True, help="skin version directory to write cage.glb into")
    args = parser.parse_args()
    meshes = build()
    for m in meshes:
        print(f"{m.name}: {len(m.indices)//3} triangles")
    geo.write_glb(meshes, geo.SKINS / args.version / "cage.glb", generator="Clay transport cage",
                  material="Painted clay", roughness=.88, metallic=0, packed=True)
