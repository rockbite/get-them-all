"""Replace both eyecups with shallow cups and bake one shared tangent-space tile."""

from math import cos, pi, sin
import bpy
from mathutils import Vector


def simplify_goggles(objects, material, output):
    sides = 20
    size = 128
    image = bpy.data.images.new("Goggle relief", width=size, height=size, alpha=False)
    image.colorspace_settings.name = "Non-Color"
    nodes = material.node_tree.nodes
    texture = nodes.new("ShaderNodeTexImage")
    texture.image = image
    nodes.active = texture

    for eye in [obj for obj in objects if obj.name in ("Goggle L", "Goggle R")]:
        high = eye.data
        # The third source ring is the full-width rubber wall. Its principal
        # axes define the same local UV orientation on both eyes.
        rim = [v.co.copy() for v in high.vertices[48:72]]
        center = sum(rim, Vector()) / len(rim)
        right, up = rim[0] - center, rim[6] - center
        outward = right.cross(up).normalized()
        profile = [
            (0.96, -0.025, 0),
            (1, 0.007, 2),
            (0.93, 0.010, 5),
            (0.79, 0.010, 6),
            (0.72, 0.010, 8),
            (0.27, 0.010, 9),
        ]
        verts, colors, uv = [], [], []
        for r, depth, source_ring in profile:
            ink = high.color_attributes["Pigment"].data[source_ring * 24].color[:]
            for i in range(sides):
                t = 2 * pi * i / sides
                x, y = [u**0.83 if u >= 0 else -(abs(u) ** 0.83) for u in (cos(t), sin(t))]
                verts.append(center + r * (x * right + y * up) + depth * outward)
                colors.append(ink)
                uv.append((0.5 + 0.42 * r * x, 0.5 + 0.42 * r * y))

        faces = [
            (
                row * sides + i,
                row * sides + (i + 1) % sides,
                (row + 1) * sides + (i + 1) % sides,
                (row + 1) * sides + i,
            )
            for row in range(len(profile) - 1)
            for i in range(sides)
        ]
        faces.append(tuple(range(len(verts) - sides, len(verts))))
        low = bpy.data.meshes.new(eye.name + " shallow cup")
        low.from_pydata(verts, [], faces)
        low.materials.append(material)
        low.update()
        attr = low.color_attributes.new(name="Pigment", type="FLOAT_COLOR", domain="POINT")
        attr.data.foreach_set("color", [v for rgba in colors for v in rgba])
        coords = low.uv_layers.new(name="Relief")
        for face in low.polygons:
            # Separate the front normals from the wall. Only the front receives the bake.
            face.use_smooth = True
            for k in face.loop_indices:
                coords.data[k].uv = (
                    uv[low.loops[k].vertex_index] if face.index >= sides else (0.02, 0.02)
                )

        for edge in low.edges:
            edge.use_edge_sharp = all(index // sides == 1 for index in edge.vertices)
        if eye.name == "Goggle R":
            # Keep the complete colored low cup for export, bake on its forward
            # faces only so a side wall cannot overwrite the neutral UV sample.
            target = low.copy()
            import bmesh

            bm = bmesh.new()
            bm.from_mesh(target)
            bm.faces.ensure_lookup_table()
            bmesh.ops.delete(bm, geom=list(bm.faces)[:sides], context="FACES")
            bm.to_mesh(target)
            bm.free()
            receiver = bpy.data.objects.new("Bake receiver", target)
            bpy.context.scene.collection.objects.link(receiver)
            bpy.ops.object.select_all(action="DESELECT")
            eye.select_set(True)
            receiver.select_set(True)
            bpy.context.view_layer.objects.active = receiver
            bpy.ops.object.bake(
                type="NORMAL",
                normal_space="TANGENT",
                use_selected_to_active=True,
                cage_extrusion=0.055,
                max_ray_distance=0.095,
                margin=3,
                use_clear=True,
            )
            bpy.data.objects.remove(receiver, do_unlink=True)
            bpy.data.meshes.remove(target)
        eye.data = low
        eye.vertex_groups.new(name="Head").add(list(range(len(verts))), 1, "REPLACE")

    # Use a neutral patch for all untextured surfaces on the same material.
    pixels = list(image.pixels[:])
    for y in range(8):
        for x in range(8):
            k = 4 * (y * size + x)
            pixels[k : k + 4] = [0.5, 0.5, 1, 1]
    image.pixels[:] = pixels
    image.filepath_raw = str(output / "goggle-normal.png")
    image.file_format = "PNG"
    image.save()
    image.pack()
    for obj in objects:
        if not obj.data.uv_layers:
            obj.data.uv_layers.new(name="Relief", do_init=False).data.foreach_set(
                "uv", [0.02, 0.02] * len(obj.data.loops)
            )
    normal = nodes.new("ShaderNodeNormalMap")
    normal.uv_map = "Relief"
    material.node_tree.links.new(texture.outputs["Color"], normal.inputs["Color"])
    material.node_tree.links.new(
        normal.outputs["Normal"], nodes.get("Principled BSDF").inputs["Normal"]
    )
    bpy.ops.object.select_all(action="DESELECT")
