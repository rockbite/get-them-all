"""Rebuild the pilot for field scale from its editable ring profiles."""

import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

source = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(source))
from skin_finish import apply_skin_finish, skin_pigment

output = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
output.parent.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=str(source / "pilot.blend"))
rig = bpy.data.objects["Pilot rig"]
parts = list(rig.children)
apply_skin_finish(parts[0].data.materials[0].node_tree.nodes.get("Principled BSDF"))


class Surface:
    """Sample the source's smooth normals and pigment onto a lower-density silhouette."""

    def __init__(self, obj):
        self.obj = obj
        self.source = obj.data
        self.pigment = self.source.color_attributes["Pigment"]
        self.points = []
        self.normals = []
        self.colors = []
        self.faces = []

    def point(self, position, normal, color):
        self.points.append(position)
        self.normals.append(normal.normalized())
        self.colors.append(color)
        return len(self.points) - 1

    def sample(self, index, following, t=0):
        a, b = self.source.vertices[index], self.source.vertices[following]
        ca, cb = self.pigment.data[index].color, self.pigment.data[following].color
        return self.point(
            a.co.lerp(b.co, t),
            a.normal.lerp(b.normal, t),
            tuple(u + (v - u) * t for u, v in zip(ca, cb)),
        )

    def ring(self, row, original_sides, sides):
        ids = []
        for i in range(sides):
            u = i * original_sides / sides
            j = int(u)
            ids.append(
                self.sample(
                    row * original_sides + j, row * original_sides + (j + 1) % original_sides, u - j
                )
            )
        return ids

    def strip(self, a, b):
        for i in range(len(a)):
            j = (i + 1) % len(a)
            self.faces.append((a[i], a[j], b[j], b[i]))

    def end(self, a, reverse=False, tip=None):
        # A single centered fan avoids long diagonals across a lens or crown.
        n = len(a)
        xyz = sum((self.points[i] for i in a), Vector()) / n
        normal = sum((self.normals[i] for i in a), Vector())
        color = tuple(sum(self.colors[i][j] for i in a) / n for j in range(4))
        if tip is not None:
            row, width = tip
            ids = range(row * width, (row + 1) * width)
            xyz = sum((self.source.vertices[i].co for i in ids), Vector()) / width
            normal = sum((self.source.vertices[i].normal for i in ids), Vector())
            color = self.pigment.data[row * width].color[:]
        center = self.point(xyz, normal, color)
        for i in range(n):
            face = (a[i], a[(i + 1) % n], center)
            self.faces.append(face[::-1] if reverse else face)

    def shell(self, old_sides, rows, sides, bottom=False, tip_row=None):
        rings = [self.ring(row, old_sides, sides) for row in rows]
        for a, b in zip(rings, rings[1:]):
            self.strip(a, b)
        if bottom:
            self.end(rings[0], reverse=True)
        if tip_row is not None:
            self.end(rings[-1], tip=(tip_row, old_sides))

    def visible_face(self):
        # The forehead, crown and upper back of the skull are always inside
        # the rigidly attached helmet. End the face just under its opening.
        sides = 16
        color = self.pigment.data[0].color[:]
        rings = []
        for fraction in (0.12, 0.39, 0.68, 1):
            ring = []
            for i in range(sides):
                a = 2 * math.pi * i / sides
                deg = abs(math.degrees(math.atan2(math.sin(a), math.cos(a))))
                t = min(1, max(0, (deg - 32) / 49))
                brim = (
                    72 + 5 * (1 - math.cos(a)) + 56 * t * t * (3 - 2 * t) - 14 * max(0, (deg - 94) / 86)
                )
                p = math.pi - fraction * (math.pi - math.radians(brim - 16))
                x = math.sin(p) * math.sin(a)
                y = -math.sin(p) * math.cos(a)
                z = math.cos(p)
                ring.append(
                    self.point(
                        Vector((0.279 * x, -0.015 + 0.254 * y, 0.729 + 0.295 * z)),
                        Vector((x / 0.279, y / 0.254, z / 0.295)),
                        color,
                    )
                )
            rings.append(ring)
        self.end(rings[0], reverse=True)
        for a, b in zip(rings, rings[1:]):
            self.strip(a, b)

    def finish(self):
        obj = self.obj
        joint = obj.vertex_groups[0].name
        data = bpy.data.meshes.new(obj.name + " field")
        data.from_pydata(self.points, [], self.faces)
        data.materials.append(self.source.materials[0])
        data.update()
        attr = data.color_attributes.new(name="Pigment", type="FLOAT_COLOR", domain="POINT")
        attr.data.foreach_set("color", [x for rgba in self.colors for x in rgba])
        for face in data.polygons:
            face.use_smooth = True
        data.normals_split_custom_set_from_vertices(self.normals)
        obj.data = data
        obj.vertex_groups.new(name=joint).add(list(range(len(self.points))), 1, "REPLACE")
        data.calc_loop_triangles()
        return len(data.loop_triangles)


# Source circumference, useful profile rings, field circumference, close bottom/top.
# Ends buried in the outfit are open. The backs of the eyecups remain visible in profile.
profiles = {
    "Boot": (18, [1, 3, 7], 8, True, None),
    "Flight jacket": (32, [1, 4, 6, 8], 10, True, None),
    "Jacket sleeve": (18, [0, 3, 6], 7, False, None),
    "Gloved hand": (16, [0, 2, 4], 6, True, None),
    "Leather flying helmet": (48, [2, 5, 8, 12, 14, 16], 20, False, 18),
    "Ear pad": (24, [0, 2], 12, False, 4),
    "Goggle": (24, [0, 5, 8], 12, True, 10),
    "Goggle strap": (48, [1, 2, 4], 16, False, None),
    "Leather nose bridge": (9, [2], 9, False, 2),
    "Strap keeper": (9, [2], 7, False, 2),
}
patches = {
    "Patch pocket": 8,
    "Pocket flap": 9,
    "Folded collar": 12,
    "Dark undershirt": 5,
    "Jacket opening": 4,
    "Zip pull": 4,
}

total = 0
for obj in parts:
    name = obj.name.rsplit(" ", 1)[0] if obj.name.split()[-1] in ("R", "L", "1", "-1") else obj.name
    surface = Surface(obj)
    if name == "Faceless head":
        surface.visible_face()
    elif name in patches:
        # A single curved color patch carries the pocket/flap/zip. The collar
        # projects above the shoulder and keeps its narrow outer wall.
        sides = patches[name]
        boundary = surface.ring(2, sides, sides)
        if name == "Folded collar":
            surface.strip(surface.ring(0, sides, sides), boundary)
        center = len(obj.data.vertices) - 1
        mid = surface.sample(center, center)
        for i in range(sides):
            surface.faces.append((boundary[i], boundary[(i + 1) % sides], mid))
    else:
        surface.shell(*profiles[name])
    if name in {"Faceless head", "Gloved hand"}:
        surface.colors = [skin_pigment(c) for c in surface.colors]
    count = surface.finish()
    print("FIELD", obj.name, count)
    total += count
print("FIELD TOTAL", total)

bpy.ops.object.select_all(action="DESELECT")
for obj in parts:
    obj.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
bpy.context.object.name = "Aviator field"
rig.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=str(output), use_selection=True, export_all_vertex_colors=True, export_animations=False
)
