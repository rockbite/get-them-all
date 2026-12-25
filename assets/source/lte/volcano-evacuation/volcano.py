"""Static, low-poly Volcano Evacuation volcano.

Run from the repository root:
  blender --background --factory-startup --python assets/source/lte/volcano-evacuation/volcano.py -- \
    assets/source/lte/volcano-evacuation/volcano.blend backend/lte/skins/volcano-evacuation/4/monster.glb [preview.png]

Blender axes: +Z up, -Y is the face (glTF +Z), +X is the viewer's right. The base sits on the ground
at the origin. A broad cone with ten radial ridges that deepen into a lobed foot, a thick crater rim
around a lava pool about 60% of the top's width, and one flow that spills over the rim and runs down
a gully toward the bridge. The footprint (about 3.6 across, 2.6 deep) is held back at the front right
for the first lava bridge. The game shifts it 0.7 left of the encounter point.
Nodes: Cone (rock and base boulders), Lava (pool, flow, puddle), Eyes (glowing eyes, sockets and
raised brows), the Crater empty that anchors smoke, glow, the plug and the helicopter drop, and the
Spout empty where the road spill leaves the flow.
Vertex colours only, no textures or rig: animation is added later.
"""
import bpy, bmesh, math, os, sys
from mathutils import Vector, Matrix, noise
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import reset, lin, mix, material, mesh_object, export_glb, preview

args = sys.argv[sys.argv.index('--') + 1:]
out_blend, out_glb = args[0], args[1]
out_preview = args[2] if len(args) > 2 else None

reset()
rock = material('Volcano rock')
molten = material('Volcano lava', 0.4)

SIDES = 60
LOBES = 10
VALLEY = math.radians(75)   # the lava flow runs down this gully, toward the bridge
RIM = 6.1
POOL = 5.82
# (height, radius): straight-sided cone with a short flare at the foot, a rounded shoulder,
# a thick rim crest and a narrow throat down to the pool.
PROFILE = [(-0.12, 3.42), (0.12, 3.36), (0.45, 3.08), (1.0, 2.84), (2.0, 2.52), (3.0, 2.24),
           (4.0, 2.0), (5.0, 1.82), (5.6, 1.72), (5.95, 1.55), (RIM, 1.34), (6.07, 1.12),
           (5.92, 1.0), (5.74, 0.96)]
INSIDE = 2
FLOOR = 5.72
EYE_Z = 3.45


def smooth(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)


def window(x, lo, hi, fade):
    return smooth((x - lo + fade) / fade) * smooth((hi + fade - x) / fade)


def depth_scale(h):
    # The base is squashed front-to-back so it reaches the river bank but not into it.
    return 0.73 + 0.27 * min(1.0, max(0.0, h) / 4.5)


def ridge(angle):
    # Rounded ridges with creased gullies; one gully lines up with the lava flow.
    a = angle - VALLEY
    a += 0.13 * math.sin(3 * a + 1.1)
    return abs(math.sin(LOBES * a / 2)) ** 0.6 - 0.66


def relief(angle, h):
    u = h / RIM
    if u > 0.93:
        return 0.0
    amp = (0.07 + 0.27 * (1 - u) ** 1.1) * min(1.0, (0.93 - u) / 0.12)
    # Calm the ridges just around the eyes so they sit on a smooth forehead.
    a = math.atan2(math.sin(angle), math.cos(angle))
    face = window(abs(a), -1, 0.42, 0.25) * window(u, 0.47, 0.67, 0.07)
    return amp * (1 - 0.75 * face) * ridge(angle)


def wobble(angle, h):
    u = h / RIM
    if u > 0.9:
        return 1.0
    return 1.0 + 0.035 * noise.noise(Vector((math.cos(angle) * 1.4, math.sin(angle) * 1.4, u * 3.4 + 3.1)))


def clear_bridge(p):
    # The first bridge's near-left corner lies about 1.9 right and 1.75 in front of the
    # volcano. Hold the front-right skirt back so it meets the bank without covering planks.
    if p.y < 0:
        t = smooth((p.x - 0.5) / 1.1)
        p.y = max(p.y, -(2.62 - 1.0 * t))
    return p


def ring_point(angle, h, r):
    r *= wobble(angle, h) * (1 + relief(angle, h))
    # angle 0 faces the front (-Y); positive angles turn toward +X.
    return clear_bridge(Vector((math.sin(angle) * r, -math.cos(angle) * r * depth_scale(h), h)))


def rock_color(angle, h, inside):
    if inside:
        return lin(0x4b3431)
    if h < 0.05:
        return lin(0x7a5c55)
    u = h / RIM
    low, mid, top = lin(0x9c786f), lin(0x8b6960), lin(0x6f514c)
    c = mix(low, mid, u / 0.48) if u < 0.48 else mix(mid, top, (u - 0.48) / 0.52)
    # Darken the gullies a little so the ridges read from the game camera.
    r = relief(angle, h)
    return mix(c, tuple(x * 0.7 for x in c[:3]) + (1.0,), max(0.0, -r) / 0.16)


# --- Cone -----------------------------------------------------------------------------------
verts, faces, colors = [], [], []
for row, (h, r) in enumerate(PROFILE):
    inside = row >= len(PROFILE) - INSIDE
    for i in range(SIDES):
        a = 2 * math.pi * i / SIDES
        verts.append(ring_point(a, h, r))
        colors.append(rock_color(a, h, inside))
for row in range(len(PROFILE) - 1):
    for i in range(SIDES):
        j = (i + 1) % SIDES
        a, b = row * SIDES + i, row * SIDES + j
        faces.append((a, b, b + SIDES, a + SIDES))
center = len(verts)
verts.append(Vector((0, 0, FLOOR)))
colors.append(lin(0x4b3431))
last = (len(PROFILE) - 1) * SIDES
for i in range(SIDES):
    faces.append((last + i, last + (i + 1) % SIDES, center))
body_faces = len(faces)

# Rounded boulders around the base, clear of the lava flow and the bridge side.
BOULDERS = [(-72, 0.78, 0.92), (-128, 0.63, 0.93), (160, 0.69, 0.9), (-30, 0.53, 1.0), (112, 0.6, 0.9), (-98, 0.46, 1.12), (-8, 0.39, 0.98)]
for k, (deg, size, reach) in enumerate(BOULDERS):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
    a = math.radians(deg)
    pos = Vector((math.sin(a) * 3.35 * reach, -math.cos(a) * 2.45 * reach, size * 0.05))
    m = Matrix.Translation(pos) @ Matrix.Rotation(a * 1.7 + k, 4, 'Z') @ Matrix.Diagonal((size * 1.25, size, size * 0.72, 1))
    offset = len(verts)
    for v in bm.verts:
        p = m @ v.co
        verts.append(p)
        colors.append(mix(lin(0x86655d), lin(0xa88479), (p.z + 0.1) / (size * 0.9)))
    for f in bm.faces:
        faces.append(tuple(offset + v.index for v in f.verts))
    bm.free()

cone = mesh_object('Cone', verts, faces, colors, rock)
surface = BVHTree.FromPolygons([tuple(v) for v in verts], faces[:body_faces])


def on_surface(angle, h, lift):
    d = Vector((math.sin(angle), -math.cos(angle), 0))
    hit, normal, _, _ = surface.ray_cast(Vector((0, 0, h)) + d * 8, -d)
    return hit + normal * lift


def from_front(x, z, lift):
    hit, normal, _, _ = surface.ray_cast(Vector((x, -8, z)), Vector((0, 1, 0)))
    return hit + normal * lift


def add_face(ids, verts):
    # Face away from the cone's axis, whichever way the outline was listed.
    pts = [verts[i] for i in ids]
    n = Vector()
    for k, p in enumerate(pts):
        q = pts[(k + 1) % len(pts)]
        n += Vector(((p.y - q.y) * (p.z + q.z), (p.z - q.z) * (p.x + q.x), (p.x - q.x) * (p.y + q.y)))
    c = sum(pts, Vector()) / len(pts)
    out = Vector((c.x, c.y, 0))
    if c.z > RIM - 0.5 and out.length < 1.2:
        out = Vector((0, 0, 1))
    return tuple(ids) if n.dot(out) >= 0 else tuple(reversed(ids))


# --- Lava: pool inside the rim, a flow down the gully, and a puddle at the base ---------------
verts, faces, colors = [], [], []

POOL_SIDES = 24
pool = []
for ring, (r, z, c) in enumerate([(0.55, POOL + 0.03, 0xffb83c), (1.04, POOL, 0xff6c16)]):
    for i in range(POOL_SIDES):
        a = 2 * math.pi * (i + 0.5 * ring) / POOL_SIDES
        pool.append((Vector((math.sin(a) * r, -math.cos(a) * r, z)), lin(c)))
start = len(verts)
verts.append(Vector((0, 0, POOL + 0.05)))
colors.append(lin(0xffd257))
for p, c in pool:
    verts.append(p)
    colors.append(c)
for i in range(POOL_SIDES):
    j = (i + 1) % POOL_SIDES
    inner_i, inner_j = start + 1 + i, start + 1 + j
    outer_i, outer_j = start + 1 + POOL_SIDES + i, start + 1 + POOL_SIDES + j
    faces += [(start, inner_i, inner_j), (inner_i, outer_i, inner_j), (inner_j, outer_i, outer_j)]

# The flow spills from the pool over the crest, then follows the gully to the ground.
FLOW = 16
rows = []
d = Vector((math.sin(VALLEY), -math.cos(VALLEY), 0))
across = Vector((math.cos(VALLEY), math.sin(VALLEY), 0))
for r, z, lift in [(0.86, POOL + 0.04, 0.0), (1.2, RIM, 0.075)]:
    p = d * r + Vector((0, 0, z))
    w = 0.36
    rows.append((p - across * w + Vector((0, 0, lift * 0.6)), p + Vector((0, 0, lift + 0.03)), p + across * w + Vector((0, 0, lift * 0.6)), 0.0))
for k in range(FLOW + 1):
    s = k / FLOW
    h = 5.98 - s * (5.98 - 0.1)
    a = VALLEY + math.radians(3.5) * math.sin(s * 4.6 + 0.4)
    radius = max(1.6, 3.4 - 1.75 * h / RIM)
    w = (0.4 + 0.07 * math.sin(s * 6.3) - 0.04 * s) / radius
    rows.append((on_surface(a - w, h, 0.035), on_surface(a, h, 0.08), on_surface(a + w, h, 0.035), s))
start = len(verts)
for left, mid, right, s in rows:
    edge = mix(lin(0xff5312), lin(0xe8400f), s)
    verts += [left, mid, right]
    colors += [edge, mix(lin(0xffc04a), lin(0xff8a22), s), edge]
for k in range(len(rows) - 1):
    a, b = start + 3 * k, start + 3 * (k + 1)
    faces.append(add_face((a, b, b + 1, a + 1), verts))
    faces.append(add_face((a + 1, b + 1, b + 2, a + 2), verts))

# Puddle where the flow meets the ground, spreading out from the foot of the cone.
foot = rows[-1][1]
out = Vector((foot.x, foot.y, 0)).normalized()
side_dir = Vector((-out.y, out.x, 0))
middle = Vector((foot.x, foot.y, 0)) + out * 0.42
start = len(verts)
verts.append(middle + Vector((0, 0, 0.085)))
colors.append(lin(0xffa62e))
for i in range(14):
    a = 2 * math.pi * i / 14
    radial = 0.44 * math.cos(a) * (1 + 0.12 * math.sin(3 * a))
    side = 0.68 * math.sin(a) * (1 + 0.1 * math.cos(2 * a))
    verts.append(middle + out * radial + side_dir * side + Vector((0, 0, 0.035)))
    colors.append(lin(0xec4910))
for i in range(14):
    faces.append((start, start + 1 + i, start + 1 + (i + 1) % 14))

lava = mesh_object('Lava', verts, faces, colors, molten)

# --- Eyes: small glowing almonds in dark sockets under thick, raised angry brows ------------
verts, faces, colors = [], [], []


def domed(outline, lifts, tints):
    """Fan an outline (x, z) projected onto the face, with a raised middle."""
    cx = sum(p[0] for p in outline) / len(outline)
    cz = sum(p[1] for p in outline) / len(outline)
    start = len(verts)
    verts.append(from_front(cx, cz, lifts[2]))
    colors.append(lin(tints[2]))
    for p in outline:
        verts.append(from_front(cx + (p[0] - cx) * 0.55, cz + (p[1] - cz) * 0.55, lifts[1]))
        colors.append(lin(tints[1]))
    for p in outline:
        verts.append(from_front(p[0], p[1], lifts[0]))
        colors.append(lin(tints[0]))
    n = len(outline)
    for i in range(n):
        j = (i + 1) % n
        faces.append(add_face((start, start + 1 + i, start + 1 + j), verts))
        faces.append(add_face((start + 1 + i, start + 1 + n + i, start + 1 + n + j, start + 1 + j), verts))


def eye(side, grow):
    # An almond tipped so the inner corner sits lower than the outer one.
    tilt = math.radians(13)
    pts = []
    for k in range(14):
        t = 2 * math.pi * k / 14
        u = 0.44 * grow * math.cos(t)
        v = 0.24 * grow * math.sin(t) * (1 - 0.18 * math.cos(t) ** 2)
        u, v = u * math.cos(tilt) - v * math.sin(tilt), u * math.sin(tilt) + v * math.cos(tilt)
        pts.append((side * (0.72 + u), EYE_Z + v))
    return pts


def brow(side):
    # A thick bar from low beside the nose up to the outer temple, rounded at both ends.
    inner, outer = Vector((0.16, 0.16)), Vector((1.32, 0.5))
    axis = (outer - inner).normalized()
    normal = Vector((-axis.y, axis.x))
    top, bottom = [], []
    for k in range(9):
        t = k / 8
        c = inner.lerp(outer, t)
        half = 0.25 - 0.11 * t
        top.append(c + normal * half)
        bottom.append(c - normal * half)
    cap_out = [outer + axis * 0.14 * math.sin(math.pi * k / 4) + normal * (0.14 * math.cos(math.pi * k / 4)) for k in (1, 2, 3)]
    cap_in = [inner - axis * 0.25 * math.sin(math.pi * k / 4) - normal * (0.25 * math.cos(math.pi * k / 4)) for k in (1, 2, 3)]
    ring = top + cap_out + list(reversed(bottom)) + cap_in
    return [(side * p.x, EYE_Z + p.y) for p in ring]


for side in (-1, 1):
    domed(eye(side, 1.32), (0.02, 0.026, 0.03), (0x2f1d1b, 0x3a2522, 0x3a2522))
    domed(eye(side, 1.12), (0.04, 0.05, 0.055), (0xff6a10, 0xffa62a, 0xffe066))
    domed(brow(side), (0.04, 0.17, 0.2), (0x2c1b19, 0x47302c, 0x4e3530))

eyes = mesh_object('Eyes', verts, faces, colors, molten)

crater = bpy.data.objects.new('Crater', None)
crater.location = (0, 0, POOL + 0.04)
bpy.context.scene.collection.objects.link(crater)
# Where the flow meets the ground: the road spill starts here.
spout = bpy.data.objects.new('Spout', None)
spout.location = middle
bpy.context.scene.collection.objects.link(spout)

for ob in (cone, lava, eyes):
    ob.data.validate()
    ob.data.update()

bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(out_blend))
export_glb(os.path.abspath(out_glb))
stats = {ob.name: len(ob.data.polygons) for ob in (cone, lava, eyes)}
print('VOLCANO', stats, os.path.getsize(out_glb))
if out_preview:
    preview(os.path.abspath(out_preview), (0, 0, 2.9), 21, elevation=40, azimuth=20)
