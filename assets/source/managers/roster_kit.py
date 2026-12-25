"""Build one manager's field mesh, animated UI master and GLB-derived review images."""

import math
from pathlib import Path
import runpy
import sys

import bmesh
import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
SLUG = sys.argv[sys.argv.index("--") + 1]
SRC = HERE / SLUG
ART = REPO / "docs/manager/roster" / SLUG
ART.mkdir(parents=True, exist_ok=True)
sys.dont_write_bytecode = True
sys.path.insert(0, str(HERE / "pilot"))
from ui_asset import make_idle
from skin_finish import apply_skin_finish, skin_pigment

SURFACES = {
    "cloth": (0.83, 0),
    "leather": (0.45, 0),
    "metal": (0.32, 0.83),
    "lens": (0.19, 0),
    "ceramic": (0.39, 0),
    "skin": (0.96, 0),
    "rubber": (0.68, 0),
}
BONES = {"Head", "Torso", "Leg.L", "Leg.R", "Arm.L", "Arm.R"}
COAT = [
    (0.154, 0.151, 0.119),
    (0.162, 0.191, 0.145),
    (0.182, 0.201, 0.152),
    (0.276, 0.208, 0.158),
    (0.370, 0.204, 0.157),
    (0.431, 0.184, 0.144),
    (0.484, 0.148, 0.115),
    (0.516, 0.110, 0.089),
]


def setup():
    bpy.ops.wm.open_mainfile(filepath=str(HERE / "pilot/pilot.blend"))
    for obj in list(bpy.context.scene.objects):
        if obj.type in {"MESH", "ARMATURE"}:
            bpy.data.objects.remove(obj, do_unlink=True)
    bpy.ops.outliner.orphans_purge(do_recursive=True)
    bpy.context.preferences.filepaths.save_version = 0
    scene = bpy.context.scene
    scene.cycles.samples = 16
    scene.render.threads_mode = "FIXED"
    scene.render.threads = 2
    scene.render.film_transparent = True
    scene.render.resolution_percentage = 100
    return scene


def rgb(value):
    value = value.lstrip("#")
    if len(value) == 3:
        value = "".join(c * 2 for c in value)
    return tuple(
        ((i / 255 + 0.055) / 1.055) ** 2.4 if i / 255 > 0.04045 else i / 255 / 12.92
        for i in bytes.fromhex(value)
    ) + (1,)


class Manager:
    def __init__(self, low):
        self.low = low
        self.parts = []
        self.materials = {}

    def mesh(self, name, vertices, faces, color, material="cloth", bone="Head", smooth=True):
        if bone not in BONES:
            raise ValueError(f"{name}: unknown joint {bone}")
        key = "field" if self.low else material
        if key not in self.materials:
            rough, metal = SURFACES.get(key, (0.63, 0))
            mat = bpy.data.materials.new(key.capitalize())
            mat.use_nodes = True
            shader = mat.node_tree.nodes.get("Principled BSDF")
            shader.inputs["Roughness"].default_value = rough
            shader.inputs["Metallic"].default_value = metal
            if key in {"skin", "field"}:
                apply_skin_finish(shader)
            attr = mat.node_tree.nodes.new("ShaderNodeVertexColor")
            attr.layer_name = "Pigment"
            mat.node_tree.links.new(attr.outputs["Color"], shader.inputs["Base Color"])
            self.materials[key] = mat
        data = bpy.data.meshes.new(name)
        data.from_pydata(vertices, [], faces)
        data.update()
        data.materials.append(self.materials[key])
        ink = data.color_attributes.new(name="Pigment", type="BYTE_COLOR", domain="POINT")
        pigment = skin_pigment(rgb(color)) if material == "skin" else rgb(color)
        ink.data.foreach_set("color", list(pigment) * len(data.vertices))
        for face in data.polygons:
            face.use_smooth = smooth
        obj = bpy.data.objects.new(name, data)
        bpy.context.scene.collection.objects.link(obj)
        obj.vertex_groups.new(name=bone).add(list(range(len(vertices))), 1, "REPLACE")
        self.parts.append(obj)
        return obj

    def lathe(
        self, name, center, rows, color, material="cloth", bone="Head", rot=(0, 0, 0), sides=None
    ):
        n = sides or (12 if self.low else 28)
        pts = []
        for z, rx, ry in rows:
            for i in range(n):
                theta = 2 * math.pi * i / n
                pts.append((max(0.0001, rx) * math.sin(theta), -max(0.0001, ry) * math.cos(theta), z))
        faces = [tuple(reversed(range(n)))]
        for r in range(len(rows) - 1):
            for i in range(n):
                a = r * n + i
                b = r * n + (i + 1) % n
                faces.append((a, b, b + n, a + n))
        faces.append(tuple(range(len(pts) - n, len(pts))))
        o = self.mesh(name, pts, faces, color, material, bone)
        o.location = center
        o.rotation_euler = tuple(map(math.radians, rot))
        return o

    def ell(self, name, center, radii, color, material="cloth", bone="Head", rot=(0, 0, 0)):
        rx, ry, rz = radii
        large = max(radii) > 0.17
        steps = (6 if large else 4) if self.low else (12 if large else 8)
        n = (16 if large else 10) if self.low else (28 if large else 18)
        if not self.low and name == "Face":
            n, steps = 36, 18
        rows = []
        for i in range(steps + 1):
            phi = math.radians(-89 + 178 * i / steps)
            rows.append((rz * math.sin(phi), rx * math.cos(phi), ry * math.cos(phi)))
        obj = self.lathe(name, center, rows, color, material, bone, rot, n)
        normals = [
            Vector((v.co.x / rx**2, v.co.y / ry**2, v.co.z / rz**2)).normalized()
            for v in obj.data.vertices
        ]
        obj.data.normals_split_custom_set_from_vertices(normals)
        return obj

    def box(self, name, center, size, color, material="cloth", bone="Torso", bevel=0.01, rot=(0, 0, 0)):
        x, y, z = (v / 2 for v in size)
        pts = [
            (-x, -y, -z),
            (x, -y, -z),
            (x, y, -z),
            (-x, y, -z),
            (-x, -y, z),
            (x, -y, z),
            (x, y, z),
            (-x, y, z),
        ]
        faces = [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
        o = self.mesh(name, pts, faces, color, material, bone, False)
        o.location = center
        o.rotation_euler = tuple(map(math.radians, rot))
        if bevel > 0:
            m = o.modifiers.new("Rounded edges", "BEVEL")
            m.width = min(bevel, min(size) * 0.48)
            m.segments = 1 if self.low else 3
            m.harden_normals = True
        return o

    def patch(self, name, points, color, material="cloth", bone="Torso", depth=0.003):
        n = len(points)
        pts = list(points) + [(x, y + max(0.0001, depth), z) for x, y, z in points]
        faces = [tuple(range(n)), tuple(reversed(range(n, 2 * n)))]
        faces.extend((i, n + i, n + (i + 1) % n, (i + 1) % n) for i in range(n))
        o = self.mesh(name, pts, faces, color, material, bone, False)
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        bm.to_mesh(o.data)
        bm.free()
        return o

    def tube(self, name, points, radius, color, material="cloth", bone="Head"):
        points = [Vector(p) for p in points]
        if len(points) < 2:
            return None
        n = 5 if self.low else 9
        pts = []
        last = None
        for k, pt in enumerate(points):
            tang = (points[min(k + 1, len(points) - 1)] - points[max(0, k - 1)]).normalized()
            if tang.length < 0.1:
                tang = Vector((0, 0, 1))
            if last is None:
                ref = Vector((0, 1, 0)) if abs(tang.y) < 0.9 else Vector((1, 0, 0))
                axis = tang.cross(ref).normalized()
            else:
                axis = (last - tang * last.dot(tang)).normalized()
            alt = tang.cross(axis)
            last = axis
            pts.extend(
                pt
                + radius * (axis * math.cos(2 * math.pi * i / n) + alt * math.sin(2 * math.pi * i / n))
                for i in range(n)
            )
        faces = [tuple(reversed(range(n))), tuple(range(len(pts) - n, len(pts)))]
        for k in range(len(points) - 1):
            for i in range(n):
                a = k * n + i
                b = k * n + (i + 1) % n
                faces.append((a, b, b + n, a + n))
        return self.mesh(name, pts, faces, color, material, bone)

    def coat_point(self, x, z, lift=0.003):
        for (z0, rx0, ry0), (z1, rx1, ry1) in zip(COAT, COAT[1:]):
            if z <= z1:
                t = max(0, (z - z0) / (z1 - z0))
                rx = rx0 + (rx1 - rx0) * t
                ry = ry0 + (ry1 - ry0) * t
                return -ry * math.sqrt(max(0.015, 1 - (x / rx) ** 2)) - lift
        return self.coat_point(x, COAT[-1][0] - 0.00001, lift)

    def body(
        self,
        coat="38383a",
        sleeves=None,
        legs="363639",
        hands="363639",
        head="39383a",
        head_scale=(1, 1, 1),
        arms=True,
    ):
        leg = [
            (0.001, 0.026, 0.031),
            (0.008, 0.043, 0.050),
            (0.025, 0.060, 0.065),
            (0.058, 0.071, 0.074),
            (0.128, 0.078, 0.078),
            (0.196, 0.080, 0.079),
            (0.245, 0.067, 0.067),
        ]
        sleeve = [
            (0, 0.049, 0.052),
            (0.010, 0.056, 0.059),
            (0.044, 0.061, 0.064),
            (0.096, 0.058, 0.061),
            (0.151, 0.051, 0.055),
            (0.196, 0.038, 0.044),
            (0.232, 0.024, 0.031),
            (0.254, 0.010, 0.016),
        ]
        for sign, label in [(-1, "L"), (1, "R")]:
            self.lathe(
                "Leg " + label,
                (sign * 0.097, 0, 0),
                leg[::2] if self.low else leg,
                legs,
                "cloth",
                "Leg." + label,
                sides=8 if self.low else 16,
            )
            if not arms:
                continue
            self.ell(
                "Hand " + label,
                (sign * 0.215, -0.011, 0.258),
                (0.051, 0.055, 0.062),
                hands,
                "skin",
                "Arm." + label,
            )
            self.lathe(
                "Sleeve " + label,
                (sign * 0.214, -0.006, 0.258),
                sleeve[::2] + [sleeve[-1]] if self.low else sleeve,
                sleeves or coat,
                "cloth",
                "Arm." + label,
                rot=(0, -sign * 19, 0),
                sides=9 if self.low else 18,
            )
        self.lathe(
            "Coat",
            (0, 0, 0),
            COAT[::2] + [COAT[-1]] if self.low else COAT,
            coat,
            "cloth",
            "Torso",
            sides=14 if self.low else 24,
        )
        self.ell(
            "Face",
            (0, -0.015, 0.729),
            tuple(a * b for a, b in zip((0.279, 0.254, 0.280), head_scale)),
            head,
            "skin",
        )


def finish_meshes(m):
    bpy.ops.object.select_all(action="DESELECT")
    for o in m.parts:
        bpy.context.view_layer.objects.active = o
        for modifier in list(o.modifiers):
            bpy.ops.object.modifier_apply(modifier=modifier.name)
        o.data.calc_loop_triangles()
    counts = [len(o.data.loop_triangles) for o in m.parts]
    limit = 1060 if m.low else 3600
    # The bare round face is a large unbroken outline in the UI portrait.
    # Keep its evenly spaced rings when no fitted headpiece covers the crown.
    exposed = not m.low and all(
        o.name == "Face"
        or o.vertex_groups[0].name != "Head"
        or max((o.matrix_world @ v.co).z for v in o.data.vertices) < 1.015
        for o in m.parts
    )
    reserve = sum(
        count if exposed and o.name == "Face" else min(count, 12) for o, count in zip(m.parts, counts)
    )
    portion = max(0.09, min(1, (limit - reserve) / max(1, sum(counts) - reserve)))
    for o, count in zip(m.parts, counts):
        if count > 14 and portion < 0.99 and not (exposed and o.name == "Face"):
            bpy.context.view_layer.objects.active = o
            dec = o.modifiers.new("Field silhouette" if m.low else "UI silhouette", "DECIMATE")
            dec.ratio = (12 + (count - 12) * portion) / count
            bpy.ops.object.modifier_apply(modifier=dec.name)


def rig_parts(m):
    rig = bpy.data.objects.new(SLUG + " rig", bpy.data.armatures.new("Manager skeleton"))
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    spec = [("Torso", (0, 0, 0.19), (0, 0, 0.49), None), ("Head", (0, 0, 0.49), (0, 0, 0.84), "Torso")]
    for side, lr in [(-1, "L"), (1, "R")]:
        spec.extend(
            [
                ("Arm." + lr, (side * 0.19, 0, 0.43), (side * 0.22, 0, 0.25), "Torso"),
                ("Leg." + lr, (side * 0.1, 0, 0.21), (side * 0.1, 0, 0.05), None),
            ]
        )
    if not m.low:
        spec = [("Root", (0, 0, 0), (0, 0, 0.10), None)] + [
            (n, h, t, p or "Root") for n, h, t, p in spec
        ]
    for n, h, t, p in spec:
        b = rig.data.edit_bones.new(n)
        b.head = h
        b.tail = t
        b.use_deform = n != "Root"
        if p:
            b.parent = rig.data.edit_bones[p]
    bpy.ops.object.mode_set(mode="OBJECT")
    for o in m.parts:
        o.parent = rig
        mod = o.modifiers.new("Rigid pivot", "ARMATURE")
        mod.object = rig
    if not m.low:
        make_idle(rig)
    bpy.context.view_layer.update()
    return rig


def frame(scene, height, icon=False, field=False):
    cam = scene.camera
    center = height * (0.635 if icon else 0.5)
    target = Vector((0, 0, center))
    yaw = math.radians(24)
    angle = math.asin(0.815) if field else math.radians(12)
    cam.location = target + 3 * Vector(
        (math.sin(yaw) * math.cos(angle), -math.cos(yaw) * math.cos(angle), math.sin(angle))
    )
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.ortho_scale = height * (0.86 if icon else 1.19)


def render(scene, height, name, icon=False, field=False):
    frame(scene, height, icon, field)
    scene.render.resolution_x = scene.render.resolution_y = 360 if field else 512
    scene.render.filepath = str(ART / (name + ".png"))
    bpy.ops.render.render(write_still=True)


def build(low):
    scene = setup()
    m = Manager(low)
    runpy.run_path(str(SRC / "character.py"))["character"](m)
    finish_meshes(m)
    rig = rig_parts(m)
    height = max((o.matrix_world @ v.co).z for o in m.parts for v in o.data.vertices)
    frame(scene, height)
    if not low:
        # Store an editable rig and named pieces. Each exported primitive carries
        # only the shared surface and pigment data needed for its outfit.
        bpy.ops.object.select_all(action="DESELECT")
        bpy.context.view_layer.objects.active = rig
        rig.select_set(True)
        scene.render.filepath = "//portrait.png"
        bpy.ops.wm.save_as_mainfile(filepath=str(SRC / (SLUG + "-ui.blend")), compress=True)
    bpy.ops.object.select_all(action="DESELECT")
    for o in m.parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = m.parts[0]
    bpy.ops.object.join()
    joined = bpy.context.object
    joined.name = SLUG + (" field" if low else " UI")
    rig.select_set(True)
    path = SRC / (SLUG + ("-field.glb" if low else "-ui.glb"))
    bpy.ops.export_scene.gltf(
        filepath=str(path),
        use_selection=True,
        export_all_vertex_colors=True,
        export_animations=not low,
        export_animation_mode="ACTIONS",
        export_frame_range=True,
        export_force_sampling=True,
        export_optimize_animation_size=True,
        export_optimize_animation_keep_anim_armature=False,
    )
    bpy.data.objects.remove(joined, do_unlink=True)
    bpy.data.objects.remove(rig, do_unlink=True)
    bpy.ops.import_scene.gltf(filepath=str(path))
    scene.frame_set(0)
    if low:
        render(scene, height, "field", field=True)
    else:
        render(scene, height, "portrait")
        render(scene, height, "icon", icon=True)


if __name__ == "__main__":
    build(True)
    build(False)
