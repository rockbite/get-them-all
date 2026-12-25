"""Author the manager upgrade action on the Conductor, then sample it for Three.js.

Run with Blender 5.2: blender -b --python-exit-code 1 -P bake_celebration.py
Append -- --preview-blend PATH to save a separate, editable copy with the action.
"""
import argparse
import json
import sys
from math import radians
from pathlib import Path

import bpy
from mathutils import Euler, Matrix, Quaternion

SOURCE = Path(__file__).resolve().parent
MODEL = SOURCE / "rail-conductor/rail-conductor-ui.blend"
OUTPUT = SOURCE.parents[1] / "runtime/managers/celebration.json"
FPS = 30
END = 28
LIFTOFF = 6
CONTACT = 18
NEUTRAL = (0, 0, 0)

# Pitch, yaw and roll in the game's Y-up space. The screen-left fist leads the
# jump. The opposite heel kicks back and the head follows the landing a beat late.
ROTATION_KEYS = {
    "Torso": [
        (0, NEUTRAL), (4, (21, -7, 5)), (5, (21, -7, 5)),
        (9, (-15, 10, -12)), (13, (-10, 8, -8)), (17, (-6, 3, -5)),
        (20, (18, -4, 5)), (23, (-5, 2, -2)), (END, NEUTRAL),
    ],
    "Head": [
        (0, NEUTRAL), (2, (-5, -2, 1)), (6, (13, 4, 3)), (8, (10, 3, 3)),
        (12, (-11, -8, -12)), (15, (-8, -6, -8)), (19, (-7, -3, -4)),
        (22, (14, 2, 3)), (25, (-4, 0, -1)), (END, NEUTRAL),
    ],
    "Arm.L": [
        (0, NEUTRAL), (5, (41, 4, -13)), (6, (33, 2, -21)),
        (10, (-32, -11, -143)), (12, (-26, -8, -126)), (15, (-25, -8, -124)),
        (18, (-14, -4, -87)), (22, (16, 2, -6)), (25, (-5, 0, -15)), (END, NEUTRAL),
    ],
    "Arm.R": [
        (0, NEUTRAL), (6, (39, 4, 16)), (10, (10, 2, 46)),
        (12, (19, 6, 65)), (15, (15, 3, 53)), (19, (-10, 0, 35)),
        (23, (9, 0, 4)), (26, (-2, 0, 8)), (END, NEUTRAL),
    ],
    "Leg.L": [
        (LIFTOFF, NEUTRAL), (10, (-15, 0, -9)), (14, (-10, 0, -7)),
        (CONTACT, NEUTRAL),
    ],
    "Leg.R": [
        (LIFTOFF, NEUTRAL), (11, (59, -11, 35)), (14, (49, -9, 30)),
        (16, (30, -5, 16)), (CONTACT, NEUTRAL),
    ],
}
# Torso movement lowers the coat over the planted boots at anticipation and impact.
TORSO_HEIGHT = [(0, 0), (4, -.095), (5, -.095), (8, .021), (12, .012),
                (17, .014), (CONTACT, .008), (20, -.081), (23, .018), (26, -.004), (END, 0)]
# (frame, height, velocity in model units per frame). The two apex keys
# leave time to read the fist. Contact interrupts the falling velocity.
FLIGHT = [(LIFTOFF, 0, .073), (11, .19, 0), (13, .187, -.006), (CONTACT, 0, -.072)]


def build_action(rig):
    rig.animation_data.action.use_fake_user = True  # retain the original idle in review copies
    action = bpy.data.actions.new("Jump for joy")
    rig.animation_data.action = action
    for bone in rig.pose.bones:
        bone.matrix_basis = Matrix.Identity(4)

    # Convert model-space swings to each rigid part's local rest axes.
    to_blender = Quaternion((1, 0, 0), radians(90))
    for name, keys in ROTATION_KEYS.items():
        bone = rig.pose.bones[name]
        bone.rotation_mode = "QUATERNION"
        basis = to_blender.inverted() @ bone.bone.matrix_local.to_quaternion()
        previous = Quaternion()
        for frame, angles in keys:
            swing = Euler(tuple(map(radians, angles)), "YXZ").to_quaternion()
            local = basis.inverted() @ swing @ basis
            local.make_compatible(previous)
            bone.rotation_quaternion = local
            bone.keyframe_insert("rotation_quaternion", frame=frame, group=name)
            previous = local

    torso = rig.pose.bones["Torso"]
    for frame, height in TORSO_HEIGHT:
        torso.location = (0, height, 0)
        torso.keyframe_insert("location", frame=frame, group="Torso")

    root = rig.pose.bones["Root"]
    for frame, height, _ in FLIGHT:
        root.location.y = height
        root.keyframe_insert("location", index=1, frame=frame, group="Root")

    slot = rig.animation_data.action_slot
    channels = action.layers[0].strips[0].channelbag(slot).fcurves
    for curve in channels:
        for i, key in enumerate(curve.keyframe_points):
            key.interpolation = "BEZIER"
            if curve.group.name == "Root":
                frame, height, slope = FLIGHT[i]
                key.handle_left_type = key.handle_right_type = "FREE"
                if i:
                    dx = (frame - FLIGHT[i - 1][0]) / 3
                    key.handle_left = (frame - dx, height - dx * slope)
                if i + 1 < len(FLIGHT):
                    dx = (FLIGHT[i + 1][0] - frame) / 3
                    key.handle_right = (frame + dx, height + dx * slope)
            else:
                key.handle_left_type = key.handle_right_type = "AUTO_CLAMPED"
                # Break the outgoing tangent at the push and at impact so the
                # torso can change direction while the cap is still catching up.
                if curve.group.name == "Torso" and key.co.x in (5, CONTACT):
                    key.handle_right_type = "VECTOR"


def bake(scene, rig):
    times = []
    positions = {"Root": [], "Torso": []}
    rotations = {name.replace(".", ""): [] for name in ROTATION_KEYS}
    # Sample the rapid launch and recoil between the editable 30 fps pose keys.
    for sample in range(2 * END + 1):
        frame, half = divmod(sample, 2)
        scene.frame_set(frame, subframe=half / 2)
        times.append(round(sample / (2 * FPS), 6))
        for name, track in positions.items():
            track.extend(round(v, 6) for v in rig.pose.bones[name].location)
        for name in ROTATION_KEYS:
            q = rig.pose.bones[name].rotation_quaternion.normalized()
            rotations[name.replace(".", "")].extend(round(v, 6) for v in (q.x, q.y, q.z, q.w))
    OUTPUT.write_text(json.dumps(dict(times=times, positions=positions, rotations=rotations),
                                 separators=(",", ":")) + "\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--preview-blend", type=Path)
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
    bpy.ops.wm.open_mainfile(filepath=str(MODEL))
    scene = bpy.context.scene
    rig = next(obj for obj in scene.objects if obj.type == "ARMATURE")
    scene.frame_start, scene.frame_end, scene.render.fps = 0, END, FPS
    build_action(rig)
    bake(scene, rig)
    if args.preview_blend:
        preview = args.preview_blend.resolve()
        if preview == MODEL.resolve():
            raise ValueError("Use a separate file for the animated review copy")
        scene.frame_set(0)
        bpy.ops.wm.save_as_mainfile(filepath=str(preview), copy=True)
