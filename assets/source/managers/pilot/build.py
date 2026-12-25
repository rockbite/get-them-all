"""Build the aviator, export a single rigid-skinned mesh, and render review views."""

import argparse
from math import asin, atan2, degrees, cos, pi, radians, sin, sqrt
from pathlib import Path
import sys

import bmesh
import bpy
from mathutils import Vector

parser = argparse.ArgumentParser()
parser.add_argument("--output", type=Path, required=True)
parser.add_argument("--ui", action="store_true", help="Export the shaded, animated UI pilot")
parser.add_argument("--flat-goggles", action="store_true")
parser.add_argument("--bake-goggles", action="store_true")
parser.add_argument("--thin-cap", action="store_true")
parser.add_argument("--draft", action="store_true")
options = parser.parse_args(sys.argv[sys.argv.index("--") + 1 :])
if options.bake_goggles and (options.flat_goggles or options.draft):
    parser.error("--bake-goggles needs the raised source and full export")
if options.ui and (options.bake_goggles or options.thin_cap or options.flat_goggles or options.draft):
    parser.error("--ui uses the modeled goggles, padded cap and full export")
out = options.output.resolve()
out.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
made = []
bone = "Torso"


def linear(hex_color):
    rgb = bytes.fromhex(hex_color)
    return tuple(
        (v / 255 / 12.92 if v / 255 < 0.04045 else ((v / 255 + 0.055) / 1.055) ** 2.4) for v in rgb
    ) + (1,)


mat = bpy.data.materials.new("Dyed clay")
mat.diffuse_color = (0.35, 0.24, 0.17, 1)
mat.use_nodes = True
bsdf = mat.node_tree.nodes.get("Principled BSDF")
bsdf.inputs["Roughness"].default_value = 0.58
attribute = mat.node_tree.nodes.new("ShaderNodeVertexColor")
attribute.layer_name = "Pigment"
mat.node_tree.links.new(attribute.outputs["Color"], bsdf.inputs["Base Color"])


def mesh(name, vertices, faces, colors):
    data = bpy.data.meshes.new(name)
    data.from_pydata(vertices, [], faces)
    data.update()
    color = data.color_attributes.new(name="Pigment", type="FLOAT_COLOR", domain="POINT")
    palette = (
        [linear(colors)] * len(vertices) if isinstance(colors, str) else [linear(c) for c in colors]
    )
    color.data.foreach_set("color", [channel for rgba in palette for channel in rgba])
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    data.materials.append(mat)
    for poly in data.polygons:
        poly.use_smooth = True
    group = obj.vertex_groups.new(name=bone)
    group.add(list(range(len(vertices))), 1, "REPLACE")
    made.append(obj)
    return obj


def loops(name, rings, color, caps=True, top=False):
    n = len(rings[0])
    faces = [tuple(reversed(range(n)))] if caps else []
    for j in range(len(rings) - 1):
        for i in range(n):
            a, b = j * n + i, j * n + (i + 1) % n
            faces.append((a, b, b + n, a + n))
    if caps or top:
        faces.append(tuple(range((len(rings) - 1) * n, len(rings) * n)))
    return mesh(name, [v for ring in rings for v in ring], faces, color)


def lathe(name, profile, center, color, n=20, lean=0):
    x, y, z = center
    rings = [
        [
            (x + lean * h + rx * sin(2 * pi * i / n), y - ry * cos(2 * pi * i / n), z + h)
            for i in range(n)
        ]
        for h, rx, ry in profile
    ]
    return loops(name, rings, color)


def ellipsoid(name, center, radii, color, n=28, rows=16):
    x, y, z = radii
    profile = [
        (z * sin(a), x * cos(a), y * cos(a))
        for a in [radians(-88 + 176 * i / rows) for i in range(rows + 1)]
    ]
    return lathe(name, profile, center, color, n)


charcoal = "3c3c3d"
olive = "666047"
leather = "af8055"
strap = "46382f"
for side, label in [(-1, "L"), (1, "R")]:
    bone = "Leg." + label
    lathe(
        "Boot " + label,
        [
            (0, 0.027, 0.033),
            (0.006, 0.043, 0.05),
            (0.019, 0.055, 0.061),
            (0.045, 0.062, 0.068),
            (0.105, 0.065, 0.070),
            (0.15, 0.073, 0.074),
            (0.217, 0.078, 0.073),
            (0.25, 0.040, 0.045),
        ],
        (side * 0.101, -0.003, 0),
        charcoal,
        18,
        -side * 0.036,
    )

bone = "Torso"
coat = [
    (0.153, 0.147, 0.111),
    (0.158, 0.185, 0.139),
    (0.171, 0.202, 0.15),
    (0.194, 0.205, 0.154),
    (0.285, 0.209, 0.16),
    (0.37, 0.204, 0.158),
    (0.431, 0.185, 0.143),
    (0.486, 0.148, 0.116),
    (0.518, 0.117, 0.092),
    (0.523, 0.096, 0.078),
]
lathe("Flight jacket", coat, (0, 0, 0), olive, 32)


def coat_point(angle, z, offset=0):
    for (z0, x0, y0), (z1, x1, y1) in zip(coat, coat[1:]):
        if z <= z1:
            w = max(0, (z - z0) / (z1 - z0))
            return (
                (x0 + (x1 - x0) * w + offset) * sin(angle),
                -(y0 + (y1 - y0) * w + offset) * cos(angle),
                z,
            )
    return coat_point(angle, coat[-1][0] - 0.00001, offset)


def panel(name, outline, color, depth):
    # Nested outlines round the edge and keep each panel flush with the curved coat.
    ca = sum(p[0] for p in outline) / len(outline)
    cz = sum(p[1] for p in outline) / len(outline)
    rings = [
        [coat_point(radians(ca + (a - ca) * s), cz + (z - cz) * s, offset) for a, z in outline]
        for s, offset in [(1, -0.001), (1, depth * 0.45), (0.93, depth), (0.68, depth + 0.001)]
    ]
    n = len(outline)
    vertices = [v for ring in rings for v in ring]
    center = len(vertices)
    vertices.append(coat_point(radians(ca), cz, depth + 0.002))
    faces = [
        (j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i)
        for j in range(len(rings) - 1)
        for i in range(n)
    ]
    faces.extend(
        ((len(rings) - 1) * n + i, (len(rings) - 1) * n + (i + 1) % n, center) for i in range(n)
    )
    return mesh(name, vertices, faces, color)


panel(
    "Dark undershirt",
    [(0, 0.383), (19, 0.444), (25, 0.505), (-25, 0.505), (-19, 0.444)],
    charcoal,
    0.006,
)

for side, label in [(-1, "L"), (1, "R")]:
    bone = "Arm." + label
    lathe(
        "Gloved hand " + label,
        [
            (0, 0.019, 0.022),
            (0.008, 0.036, 0.038),
            (0.029, 0.049, 0.052),
            (0.063, 0.051, 0.055),
            (0.088, 0.035, 0.042),
        ],
        (side * 0.219, -0.013, 0.217),
        charcoal,
        16,
    )
    lathe(
        "Jacket sleeve " + label,
        [
            (0, 0.050, 0.055),
            (0.008, 0.058, 0.063),
            (0.036, 0.061, 0.064),
            (0.105, 0.058, 0.061),
            (0.158, 0.049, 0.055),
            (0.193, 0.032, 0.042),
            (0.204, 0.014, 0.023),
        ],
        (side * 0.222, -0.005, 0.251),
        olive,
        18,
        -side * 0.24,
    )
    bone = "Torso"
    a = side * 37
    pocket = [
        (-16, 0.224),
        (-13, 0.216),
        (12, 0.216),
        (16, 0.225),
        (16, 0.324),
        (12, 0.333),
        (-13, 0.333),
        (-16, 0.326),
    ]
    panel("Patch pocket " + label, [(a + d, z) for d, z in pocket], "70694e", 0.008)
    flap = [
        (-17, 0.323),
        (-14, 0.311),
        (-3, 0.304),
        (11, 0.306),
        (17, 0.314),
        (17, 0.344),
        (12, 0.348),
        (-14, 0.348),
        (-17, 0.344),
    ]
    panel("Pocket flap " + label, [(a + d, z) for d, z in flap], "817658", 0.012)
    collar = [
        (4, 0.39),
        (14, 0.41),
        (27, 0.42),
        (42, 0.407),
        (51, 0.402),
        (57, 0.405),
        (73, 0.438),
        (94, 0.479),
        (95, 0.493),
        (71, 0.504),
        (46, 0.503),
        (24, 0.463),
    ]
    contour = [(side * a, z) for a, z in collar]
    panel("Folded collar " + label, contour if side == 1 else contour[::-1], "ad966b", 0.017)
panel("Jacket opening", [(-2.5, 0.17), (2.5, 0.17), (2.7, 0.402), (-2.7, 0.402)], "443e32", 0.002)
panel("Zip pull", [(-2, 0.348), (2, 0.348), (2.7, 0.377), (-1, 0.38)], "9d8967", 0.006)

bone = "Head"
ellipsoid("Faceless head", (0, -0.015, 0.729), (0.279, 0.254, 0.295), charcoal, 32, 21)
rx, ry, rz, zc = 0.307, 0.295, 0.316, 0.729


def cap_point(a, p, offset=0):
    return Vector(
        ((rx + offset) * sin(p) * sin(a), -(ry + offset) * sin(p) * cos(a), zc + (rz + offset) * cos(p))
    )


def bottom(a):
    angle = abs(atan2(sin(a), cos(a))) * 180 / pi
    t = min(1, max(0, (angle - 32) / 49))
    smooth = t * t * (3 - 2 * t)
    return radians(72 + 5 * (1 - cos(a)) + 56 * smooth - 14 * max(0, (angle - 94) / 86))


segments = 48
angles = [2 * pi * i / segments for i in range(segments)]
# Trace the soft opening under the brow, turn its edge inward, then close the crown.
rings = []
# The exposed leather turns back to the head. The round return reads from the
# side and from below; the color along the inner welt keeps it legible in front.
edge_profile = [
    (-0.044, -0.044),
    (-0.040, 0.005),
    (-0.032, 0.032),
    (-0.020, 0.045),
    (-0.006, 0.041),
    (0.005, 0.018),
    (0.010, -0.015),
    (0.010, -0.055),
    (0.006, -0.096),
    (0.001, -0.15),
]
if options.thin_cap:
    edge_profile = [(-0.004, 0), (0, -0.012)]
for inset, delta in edge_profile:
    rings.append([cap_point(a, bottom(a) + delta, inset) for a in angles])
for t in [0.85, 0.76, 0.67, 0.56, 0.45, 0.34, 0.24, 0.14, 0.065, 0.008]:
    rings.append([cap_point(a, bottom(a) * t) for a in angles])
edge_colors = [
    "78583d",
    "846347",
    "946d4c",
    "a77c54",
    "b78a60",
    "be9167",
    "bd8e63",
    "b8895f",
    "b18359",
    leather,
]
if options.thin_cap:
    edge_colors = [leather] * len(edge_profile)
cap_colors = edge_colors + [leather] * (len(rings) - len(edge_colors))
loops("Leather flying helmet", rings, [c for c in cap_colors for _ in angles], caps=False, top=True)


def oval_outline(t, power=1):
    return tuple((1 if u >= 0 else -1) * abs(u) ** power for u in (cos(t), sin(t)))


def dish(name, center, right, up, normal, w, h, profile, colors, n=24, power=0.83):
    rings = []
    for s, d in profile:
        ring = []
        for i in range(n):
            u, v = oval_outline(2 * pi * i / n, power)
            ring.append(center + right * (u * w * s) + up * (v * h * s) + normal * d)
        rings.append(ring)
    return loops(name, rings, [c for c in colors for _ in range(n)])


for side, label in [(-1, "L"), (1, "R")]:
    a = radians(side * 90)
    center = cap_point(a, radians(106))
    normal = Vector((side, 0, -0.12)).normalized()
    tangent = Vector((0, side, 0))
    up = normal.cross(tangent)
    dish(
        "Ear pad " + label,
        center,
        tangent,
        up,
        normal,
        0.092,
        0.103,
        [(1, -0.013), (1, 0), (0.94, 0.011), (0.76, 0.022), (0.28, 0.03)],
        ["866040", "9c7350", "b08660", "b48a65", "b68b64"],
        24,
        0.95,
    )


def strap_center(a):
    # The strap wraps lower around the sides than across the forehead.
    return radians(50 + 38 * (1 - cos(a)) * 0.50 + 9 * sin(a) ** 2)


rings = [
    [cap_point(a, strap_center(a) + dp, offset) for a in angles]
    for dp, offset in [
        (0.105, -0.004),
        (0.113, 0.003),
        (0.094, 0.011),
        (-0.094, 0.011),
        (-0.113, 0.003),
        (-0.105, -0.004),
    ]
]
loops("Goggle strap", rings, strap, caps=False)


# A single saddle connects both eyecups over the brow. Its bottom edge rises
# over the nose. Short keepers show how the strap fastens to each eyecup.
def head_patch(name, center_a, center_p, half_a, half_p, lift, color, bridge=False):
    outline = [
        (-0.84, -1),
        (0.84, -1),
        (1, -0.72),
        (1, 0.72),
        (0.78, 1),
        (0, 1),
        (-0.78, 1),
        (-1, 0.72),
        (-1, -0.72),
    ]
    rings = []
    for scale, depth in [
        (1, lift - 0.010),
        (1, lift - 0.003),
        (0.93, lift + 0.001),
        (0.54, lift + 0.003),
    ]:
        ring = []
        for u, v in outline:
            arch = 0.065 * (1 - abs(u)) * max(v, 0) if bridge else 0
            ring.append(
                cap_point(center_a + half_a * u * scale, center_p + (half_p * v - arch) * scale, depth)
            )
        rings.append(ring)
    # Reversing the outline puts the convex painted face on the outside.
    loops(name, [r[::-1] for r in rings], color)


head_patch("Leather nose bridge", 0, radians(53), radians(17), radians(9), 0.023, "564336", True)
for side in (-1, 1):
    angle = radians(58 * side)
    head_patch("Strap keeper " + str(side), angle, strap_center(angle), 0.071, 0.135, 0.018, "605043")

for side, label in [(-1, "L"), (1, "R")]:
    a = radians(side * 27)
    p = radians(49)
    center = cap_point(a, p, 0.008)
    normal = Vector((sin(p) * sin(a) / rx, -sin(p) * cos(a) / ry, cos(p) / rz)).normalized()
    right = Vector((cos(a), sin(a), 0))
    up = normal.cross(right).normalized()
    cant = radians(-side * 11)
    right, up = right * cos(cant) + up * sin(cant), up * cos(cant) - right * sin(cant)
    if options.flat_goggles:
        profile = [(1, -0.010), (1, 0.002), (0.83, 0.002), (0.78, 0.002), (0.34, 0.003)]
    else:
        profile = [
            (0.91, -0.020),
            (1, -0.006),
            (1, 0.013),
            (0.94, 0.023),
            (0.96, 0.03),
            (0.91, 0.039),
            (0.78, 0.038),
            (0.73, 0.029),
            (0.68, 0.026),
            (0.4, 0.035),
            (0.13, 0.040),
        ]
    colors = (
        ["493a30", "594638", "846f5b", "373232", "504b49"]
        if options.flat_goggles
        else [
            "40342d",
            "48392f",
            "58463a",
            "4e4036",
            "7e6856",
            "9b816b",
            "89715e",
            "57463a",
            "393638",
            "48464b",
            "4e4c50",
        ]
    )
    dish("Goggle " + label, center, right, up, normal, 0.113, 0.092, profile, colors, n=24)


def aim(obj, target):
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()


def area(name, pos, energy, size, color):
    data = bpy.data.lights.new(name, "AREA")
    data.energy = energy
    data.shape = "DISK"
    data.size = size
    data.color = color
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    obj.location = pos
    aim(obj, (0, 0, 0.65))


world = bpy.data.worlds.new("Warm studio")
scene.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.70, 0.74, 0.81, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.34
area("Large softbox", (-2.3, -3.4, 4), 385, 2.25, (1, 0.94, 0.85))
area("Fill", (2, -2, 2), 42, 2.6, (0.90, 0.94, 1))
area("Warm rim", (1, 2.1, 3), 120, 2.4, (1, 0.91, 0.80))

cam_data = bpy.data.cameras.new("Orthographic")
cam = bpy.data.objects.new("Portrait camera", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
cam_data.type = "ORTHO"


def camera(target_z, width, yaw, pitch):
    angle, elev = radians(yaw), radians(pitch)
    target = Vector((0, 0, target_z))
    cam.location = target + 3 * Vector((sin(angle) * cos(elev), -cos(angle) * cos(elev), sin(elev)))
    aim(cam, target)
    cam_data.ortho_scale = width


scene.render.engine = "CYCLES"
scene.cycles.samples = 12 if options.draft else 36
scene.cycles.use_denoising = True
scene.render.threads_mode = "FIXED"
scene.render.threads = 6
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"
scene.render.film_transparent = True
scene.render.image_settings.color_mode = "RGBA"
scene.render.resolution_percentage = 100


def render(name, resolution):
    scene.render.resolution_x = scene.render.resolution_y = resolution
    scene.render.filepath = str(out / (name + ".png"))
    bpy.ops.render.render(write_still=True)


if not options.ui:
    camera(0.522, 1.22, 26, 14)
    render("full", 360 if options.draft else 600)
    camera(0.51, 1.22, 24, degrees(asin(0.815)))
    render("field", 180 if options.draft else 300)
    if options.draft:
        sys.exit()

    camera(0.715, 0.85, 26, 14)
    render("icon", 512)
    camera(0.522, 1.22, 149, 12)
    render("reverse", 384)
camera(0.522, 1.22, 26, 14)

# Each source part is editable and rigidly attached to one of the six walk pivots.
arm = bpy.data.armatures.new("Manager pivots")
rig = bpy.data.objects.new("Pilot rig", arm)
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
rig.select_set(True)
bpy.ops.object.mode_set(mode="EDIT")
spec = [("Torso", (0, 0, 0.19), (0, 0, 0.49), None), ("Head", (0, 0, 0.49), (0, 0, 0.83), "Torso")]
for side, label in [(-1, "L"), (1, "R")]:
    spec.extend(
        [
            ("Leg." + label, (side * 0.10, 0, 0.21), (side * 0.10, 0, 0.05), None),
            ("Arm." + label, (side * 0.19, 0, 0.43), (side * 0.22, 0, 0.25), "Torso"),
        ]
    )
if options.ui:
    spec = [("Root", (0, 0, 0), (0, 0, 0.10), None)] + [
        (name, point, tip, parent or "Root") for name, point, tip, parent in spec
    ]
for name, point, tip, parent in spec:
    b = arm.edit_bones.new(name)
    b.use_deform = name != "Root"
    b.head = point
    b.tail = tip
    if parent:
        b.parent = arm.edit_bones[parent]
bpy.ops.object.mode_set(mode="OBJECT")
for obj in made:
    obj.parent = rig
    modifier = obj.modifiers.new("Rigid part", "ARMATURE")
    modifier.object = rig
bpy.ops.object.select_all(action="DESELECT")
bpy.context.view_layer.objects.active = made[0]
made[0].select_set(True)
for screen in bpy.data.screens:
    for region in screen.areas:
        if region.type == "VIEW_3D":
            region.spaces.active.region_3d.view_perspective = "CAMERA"
            region.spaces.active.shading.color_type = "VERTEX"
            region.spaces.active.overlay.show_overlays = False
scene.render.resolution_x = scene.render.resolution_y = 600
scene.render.filepath = "//pilot-full.png"
bpy.context.preferences.filepaths.save_version = 0
if options.ui:
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from ui_asset import assign_surfaces, save_and_export

    assign_surfaces(made, mat)
else:
    bpy.ops.wm.save_as_mainfile(filepath=str(out / "pilot.blend"), compress=True)
# Simplify each piece independently so that tiny props survive. Reduction runs
# after saving the editable master and before joining the game mesh.
if options.bake_goggles:
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from goggle_bake import simplify_goggles

    simplify_goggles(made, mat, out)

for obj in made:
    bpy.context.view_layer.objects.active = obj
    if options.bake_goggles and obj.name in ("Goggle L", "Goggle R"):
        obj.select_set(True)
        continue
    # Round rims and small rounded boot soles are particularly sensitive to
    # uneven decimation. Remove concentric support loops, keeping their outline.
    if obj.name.startswith(("Goggle L", "Goggle R", "Boot ")):
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bm.verts.ensure_lookup_table()
        rim_size = 18 if obj.name.startswith("Boot ") else 24
        discard = {2, 5} if rim_size == 18 else ({2} if options.flat_goggles else {3, 5, 8})
        interior = [
            e
            for e in bm.edges
            if e.verts[0].index // rim_size == e.verts[1].index // rim_size
            and e.verts[0].index // rim_size in discard
            and e.verts[0].index // rim_size not in (0, len(bm.verts) // rim_size - 1)
        ]
        bmesh.ops.dissolve_edges(bm, edges=interior, use_verts=True)
        bm.to_mesh(obj.data)
        bm.free()
        obj.select_set(True)
        continue
    modifier = obj.modifiers.new("Game silhouette", "DECIMATE")
    modifier.ratio = 0.30 if len(obj.data.vertices) > 140 else 0.58
    bpy.ops.object.modifier_move_to_index(modifier=modifier.name, index=0)
    bpy.ops.object.modifier_apply(modifier=modifier.name)
    obj.select_set(True)
if options.ui:
    save_and_export(made, rig, out)
    sys.exit()
bpy.context.view_layer.objects.active = made[0]
bpy.ops.object.join()
bpy.context.object.name = "Aviator"
if options.bake_goggles:
    # MikkTSpace tangent export needs triangles or quads on the evaluated mesh.
    triangulate = bpy.context.object.modifiers.new("Export triangles", "TRIANGULATE")
    bpy.ops.object.modifier_apply(modifier=triangulate.name)
rig.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=str(out / "pilot.glb"),
    use_selection=True,
    export_all_vertex_colors=True,
    export_animations=False,
    export_tangents=options.bake_goggles,
)


if options.bake_goggles:
    normal_input = bsdf.inputs["Normal"]
    mat.node_tree.links.remove(normal_input.links[0])
    bpy.ops.export_scene.gltf(
        filepath=str(out / "pilot-shallow.glb"),
        use_selection=True,
        export_all_vertex_colors=True,
        export_animations=False,
        export_texcoords=False,
    )

# Render the actual serialized asset. This also exercises vertex colors, world
# orientation and skin bindings after the glTF axis conversion and round trip.
rig.hide_render = True
bpy.context.view_layer.objects.active.hide_render = True
bpy.ops.import_scene.gltf(filepath=str(out / "pilot.glb"))
camera(0.522, 1.22, 26, 14)
render("game-mesh", 600)
camera(0.51, 1.22, 24, degrees(asin(0.815)))
render("game-field", 300)


if options.bake_goggles:
    imported = next(obj for obj in bpy.context.selected_objects if obj.type == "MESH")
    normal = next(
        node for node in imported.data.materials[0].node_tree.nodes if node.type == "NORMAL_MAP"
    )
    normal.inputs["Strength"].default_value = 0
    render("control-field", 300)
    camera(0.522, 1.22, 26, 14)
    render("control-mesh", 600)
