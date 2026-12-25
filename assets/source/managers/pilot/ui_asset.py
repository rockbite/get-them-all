"""The close-up pilot's materials, rigid idle and export. Called by build.py --ui."""

from math import cos, pi, radians, sin

import bpy
from skin_finish import apply_skin_finish, skin_pigment
from mathutils import Euler, Vector


def assign_surfaces(pieces, pigment_material):
    def surface(name, roughness, metallic=0):
        material = pigment_material.copy()
        material.name = name
        shader = material.node_tree.nodes.get("Principled BSDF")
        shader.inputs["Roughness"].default_value = roughness
        shader.inputs["Metallic"].default_value = metallic
        return material

    cloth = surface("Canvas", 0.82)
    skin = surface("Matte charcoal skin", 0.96)
    apply_skin_finish(skin.node_tree.nodes.get("Principled BSDF"))
    leather = surface("Flight leather", 0.44)
    brass = surface("Brushed bronze", 0.34, 0.84)
    lens = surface("Smoked optical lens", 0.17)
    for obj in pieces:
        slots = obj.data.materials
        slots.clear()
        if obj.name in ("Goggle L", "Goggle R"):
            # The original eyecup has eleven concentric rings. Assign the convex
            # lens, narrow metal bezel and leather mount while those rings exist.
            for material in (leather, brass, lens):
                slots.append(material)
            for poly in obj.data.polygons:
                row = min(poly.vertices) // 24
                poly.material_index = 2 if row >= 7 else 1 if row >= 3 else 0
        elif obj.name == "Faceless head" or obj.name.startswith("Gloved hand"):
            slots.append(skin)
            for pixel in obj.data.color_attributes["Pigment"].data:
                pixel.color = skin_pigment(pixel.color)
        elif obj.name == "Zip pull":
            slots.append(brass)
        elif obj.name.startswith(
            ("Leather", "Ear pad", "Goggle strap", "Strap keeper", "Boot ", "Gloved hand")
        ):
            slots.append(leather)
        else:
            slots.append(cloth)


def make_idle(rig):
    scene = bpy.context.scene
    scene.frame_start = 0
    scene.frame_end = 72
    scene.render.fps = 24
    for step in range(9):
        frame = 9 * step
        phase = (step % 8) * pi / 4
        glance = sin(phase)
        breath = cos(phase)
        # Rotations are authored in mannequin space, then converted to each
        # bone's actual local axes. This keeps mirrored shoulder pivots consistent.
        angles = {
            "Torso": (1.3 * breath, 1.5 * glance, 2.5 * glance),
            "Head": (2 * breath + 1.5 * sin(2 * phase), -2 * glance, 11 * glance),
            "Arm.L": (-3 * breath, 2.5 + 1.7 * glance, 0),
            "Arm.R": (3 * breath, -2.5 + 1.7 * glance, 0),
        }
        for name, euler in angles.items():
            pose = rig.pose.bones[name]
            local = pose.bone.matrix_local.to_quaternion()
            pose.rotation_mode = "QUATERNION"
            pose.rotation_quaternion = (
                local.inverted() @ Euler(tuple(map(radians, euler))).to_quaternion() @ local
            )
            pose.keyframe_insert(data_path="rotation_quaternion", frame=frame, group=name)
        torso = rig.pose.bones["Torso"]
        torso.location = torso.bone.matrix_local.to_quaternion().inverted() @ Vector(
            (0, 0, 0.0035 * breath)
        )
        torso.keyframe_insert(data_path="location", frame=frame, group="Torso")
    rig.animation_data.action.name = "UI_Idle"
    scene.frame_set(0)


def save_and_export(pieces, rig, output):
    make_idle(rig)
    # Save animation-ready source with named parts and material assignments.
    bpy.ops.object.select_all(action="DESELECT")
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.context.scene.render.filepath = "//pilot-ui.png"
    bpy.ops.wm.save_as_mainfile(filepath=str(output / "pilot-ui.blend"), compress=True)

    # Join in the bind pose. Keep the action on the rig through the GLB export.
    rig.select_set(False)
    for obj in pieces:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = pieces[0]
    bpy.ops.object.join()
    bpy.context.object.name = "Aviator UI"
    rig.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=str(output / "pilot-ui.glb"),
        use_selection=True,
        export_all_vertex_colors=True,
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_frame_range=True,
        export_force_sampling=True,
        export_optimize_animation_size=True,
        export_optimize_animation_keep_anim_armature=False,
    )
