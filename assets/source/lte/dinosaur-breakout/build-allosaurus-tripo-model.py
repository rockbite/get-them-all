"""Turn the Tripo reconstruction of the chosen concept into the game's chubby Allosaurus mesh.

    "<Blender>/blender.exe" -b --python assets/source/lte/dinosaur-breakout/build-allosaurus-tripo-model.py -- <tripo.glb> <out dir>

The design is docs/lte/dinosaur-restyle-concept/sheet-a.png. Sunburst redrew it as one neutral
three-quarter view (tripo/input.png) and Tripo reconstructed that view (tripo/tripo-raw.glb).
Like the Monster Evacuation monster, the game mesh is a reduction of that smooth model to the
monster's budget (about 2,900 triangles) with its colour and surface normals baked to two small
textures. The material keeps v21's "Fern and sage painted clay" settings.

Everything below is in glTF space (+Y up, +Z forward, +X the dinosaur's left). The 24 joints keep
v21's names and hierarchy, so the game's bone lookups still work. The lower jaw is weighted wholly
to Jaw along the reconstruction's open mouth line, so the bite opens and shuts it.

Writes <out>/model.npz (game mesh, UVs, normals, skin weights, joints) plus paint.jpg and normals.jpg.
build-allosaurus-tripo.py turns these into the GLB and adds the clips.
"""
import math
import sys
from pathlib import Path

import bpy
import mathutils
import numpy as np

ARGS = sys.argv[sys.argv.index('--') + 1:]
SOURCE, OUT = Path(ARGS[0]), Path(ARGS[1])
OUT.mkdir(parents=True, exist_ok=True)
TRIANGLES = 2880  # the Monster Evacuation monster's count

# Tripo's model is 1 unit long and faces +X with +Z up after import. Scale it to the current
# dinosaur's height (2.2 to the brow horns), narrow its wide stance a little to fit the transport
# cage, and move it back so the hips sit over the origin like v21's.
SCALE = 2.2 / .556
NARROW = .92
BACK = -.25

# Joint positions before the move back (z), read from orthographic views of the scaled model.
JOINTS = {
    'Root': (0, 1.10, .25), 'Spine': (0, 1.30, .65), 'Neck': (0, 1.52, .92), 'Head': (0, 1.80, 1.10),
    'Jaw': (0, 1.73, 1.18),
    'ArmL': (.31, 1.18, .78), 'ForearmL': (.34, 1.05, 1.06), 'HandL': (.36, .93, 1.17),
    'ArmR': (-.31, 1.18, .78), 'ForearmR': (-.34, 1.05, 1.06), 'HandR': (-.36, .93, 1.17),
    'Tail1': (0, 1.12, -.15), 'Tail2': (0, 1.17, -.55), 'Tail3': (0, 1.25, -.95), 'Tail4': (0, 1.32, -1.35),
    'Tail5': (0, 1.37, -1.70),
    'ThighL': (.27, .95, .35), 'KneeL': (.42, .55, .45), 'CalfL': (.49, .25, .20), 'FootL': (.52, .07, .48),
    'ThighR': (-.27, .95, .35), 'KneeR': (-.42, .55, .45), 'CalfR': (-.49, .25, .20), 'FootR': (-.52, .07, .48),
}
PARENT = {
    'Spine': 'Root', 'Neck': 'Spine', 'Head': 'Neck', 'Jaw': 'Head',
    'ArmL': 'Spine', 'ForearmL': 'ArmL', 'HandL': 'ForearmL', 'ArmR': 'Spine', 'ForearmR': 'ArmR', 'HandR': 'ForearmR',
    'Tail1': 'Root', 'Tail2': 'Tail1', 'Tail3': 'Tail2', 'Tail4': 'Tail3', 'Tail5': 'Tail4',
    'ThighL': 'Root', 'KneeL': 'ThighL', 'CalfL': 'KneeL', 'FootL': 'CalfL',
    'ThighR': 'Root', 'KneeR': 'ThighR', 'CalfR': 'KneeR', 'FootR': 'CalfR',
}
# Where each bone's segment ends, for bone-heat skinning.
TAILS = {
    'Root': JOINTS['Spine'], 'Spine': JOINTS['Neck'], 'Neck': JOINTS['Head'], 'Head': (0, 1.66, 1.88),
    'Jaw': (0, 1.42, 1.76), 'Tail5': (0, 1.40, -1.97),
    'ArmL': JOINTS['ForearmL'], 'ForearmL': JOINTS['HandL'], 'HandL': (.36, .82, 1.25),
    'ArmR': JOINTS['ForearmR'], 'ForearmR': JOINTS['HandR'], 'HandR': (-.36, .82, 1.25),
    'ThighL': JOINTS['KneeL'], 'KneeL': JOINTS['CalfL'], 'CalfL': JOINTS['FootL'], 'FootL': (.53, .05, .68),
    'ThighR': JOINTS['KneeR'], 'KneeR': JOINTS['CalfR'], 'CalfR': JOINTS['FootR'], 'FootR': (-.53, .05, .68),
}
for k in range(1, 5):
    TAILS[f'Tail{k}'] = JOINTS[f'Tail{k + 1}']
MOUTH_GRIP = (0, 1.52, 1.72)
# The open mouth: the gap between the lips, from the hinge corner forward (z, y). Below it, ahead
# of the throat, is the lower jaw. In front of the lower teeth it drops under the upper teeth and lip.
SLIT = ((1.21, 1.726), (1.60, 1.640), (1.68, 1.555), (1.725, 1.545), (1.745, 1.47), (2.0, 1.45))


def moved(p):
    return (p[0], p[1], p[2] + BACK)


def slit_y(z):
    zs, ys = zip(*SLIT)
    behind = ys[0] + (z - zs[0]) * (ys[1] - ys[0]) / (zs[1] - zs[0])
    return np.where(z < zs[0], behind, np.interp(z, zs, ys))


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def select_only(*objects):
    bpy.ops.object.select_all(action='DESELECT')
    for ob in objects:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]


def apply_modifier(ob, kind, **settings):
    select_only(ob)
    mod = ob.modifiers.new(kind.lower(), kind)
    for k, v in settings.items():
        setattr(mod, k, v)
    bpy.ops.object.modifier_apply(modifier=mod.name)


def vertices(ob):
    co = np.empty(len(ob.data.vertices) * 3)
    ob.data.vertices.foreach_get('co', co)
    return co.reshape(-1, 3)


def set_vertices(ob, co):
    ob.data.vertices.foreach_set('co', co.ravel())
    ob.data.update()


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 16

    bpy.ops.import_scene.gltf(filepath=str(SOURCE))
    high = next(o for o in scene.objects if o.type == 'MESH')
    high.name = 'Tripo reconstruction'
    high.parent = None
    high.matrix_world = mathutils.Matrix.Identity(4)

    # --- into game space
    co = vertices(high)
    co = np.c_[co[:, 1] * NARROW, co[:, 2], co[:, 0]] * SCALE
    co[:, 1] -= co[:, 1].min()
    # Tripo bent the tail toward the dinosaur's right. Straighten it about the midline.
    z = co[:, 2]
    bins = np.arange(-2.0, 0.01, .05)
    centre = []
    for b in bins:
        m = (np.abs(z - b) < .04) & (co[:, 1] > .5)
        centre.append((co[m, 0].min() + co[m, 0].max()) / 2 if m.any() else 0)
    centre = np.array(centre) * smoothstep(-.05, -.35, bins)
    co[:, 0] -= np.interp(z, bins, centre, left=centre[0], right=0)
    print('tail bend removed, tip offset', round(float(centre[0]), 3))
    co[:, 2] += BACK
    set_vertices(high, co)
    print('high', len(high.data.polygons), 'faces; bounds', co.min(0).round(3), co.max(0).round(3))

    # --- game mesh: a copy, welded at Tripo's UV seams, reduced to the monster's budget
    low = high.copy()
    low.data = high.data.copy()
    low.name = 'Allosaurus skin'
    scene.collection.objects.link(low)
    select_only(low)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.remove_doubles(threshold=.0005)
    bpy.ops.mesh.delete_loose()
    bpy.ops.object.mode_set(mode='OBJECT')
    print('welded', len(low.data.vertices), 'vertices,', len(low.data.polygons), 'faces')
    apply_modifier(low, 'DECIMATE', ratio=TRIANGLES / len(high.data.polygons), use_collapse_triangulate=True)
    apply_modifier(low, 'TRIANGULATE')
    for poly in low.data.polygons:
        poly.use_smooth = True
    print('low', len(low.data.polygons), 'triangles,', len(low.data.vertices), 'vertices')

    # --- skeleton and skin weights
    arm_data = bpy.data.armatures.new('Allosaurus rig')
    rig = bpy.data.objects.new('Allosaurus rig', arm_data)
    scene.collection.objects.link(rig)
    select_only(rig)
    bpy.ops.object.mode_set(mode='EDIT')
    bones = {}
    for name, head in JOINTS.items():
        b = arm_data.edit_bones.new(name)
        b.head = moved(head)
        b.tail = moved(TAILS[name])
        bones[name] = b
    for name, parent in PARENT.items():
        bones[name].parent = bones[parent]
    bpy.ops.object.mode_set(mode='OBJECT')
    low.data.materials.clear()
    select_only(low)
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')

    names = list(JOINTS)
    lco = vertices(low)
    weights = np.zeros((len(lco), len(names)))
    for v in low.data.vertices:
        for g in v.groups:
            gname = low.vertex_groups[g.group].name
            if gname in names:
                weights[v.index, names.index(gname)] += g.weight
    missing = weights.sum(1) < 1e-6
    print('bone heat left', int(missing.sum()), 'vertices unweighted')
    # The skull is rigid on Head and the lower jaw on Jaw, split along the open mouth line.
    zz, yy = lco[:, 2] - BACK, lco[:, 1]
    in_head = (zz > 1.05) & (yy > 1.30)
    below = yy < slit_y(zz)
    jaw = in_head & below & (zz > 1.12)
    jaw_w = smoothstep(1.12, 1.28, zz)
    skull = in_head & ~below & (yy > 1.62) & (zz > 1.02)
    skull_w = smoothstep(1.02, 1.16, zz)
    head_i, jaw_i, neck_i = names.index('Head'), names.index('Jaw'), names.index('Neck')
    for i in np.where(skull)[0]:
        weights[i] *= 1 - skull_w[i]
        weights[i, head_i] += skull_w[i]
    for i in np.where(jaw)[0]:
        weights[i] *= 1 - jaw_w[i]
        weights[i, jaw_i] += jaw_w[i]
    # The feet are rigid on Foot up to the ankle, so the soles stay flat on the ground.
    sole = (np.abs(lco[:, 0]) > .12) & (yy < .34) & (zz > -.4)
    sole_w = smoothstep(.34, .17, yy)
    for i in np.where(sole)[0]:
        k = names.index('FootL' if lco[i, 0] > 0 else 'FootR')
        weights[i] *= 1 - sole_w[i]
        weights[i, k] += sole_w[i]
    # Anything bone heat missed follows the nearest bone segment.
    if missing.any():
        heads = np.array([moved(JOINTS[n]) for n in names])
        tails = np.array([moved(TAILS[n]) for n in names])
        for i in np.where(missing & ~jaw & ~skull)[0]:
            p = lco[i]
            d = []
            for a, b in zip(heads, tails):
                ab = b - a
                t = np.clip((p - a) @ ab / max(ab @ ab, 1e-9), 0, 1)
                d.append(np.linalg.norm(a + t * ab - p))
            weights[i, int(np.argmin(d))] = 1
    # Four influences, normalised.
    order = np.argsort(-weights, axis=1)[:, :4]
    top = np.take_along_axis(weights, order, 1)
    top /= top.sum(1, keepdims=True)
    print('jaw vertices', int((jaw & (jaw_w > .5)).sum()), 'skull vertices', int((skull & (skull_w > .5)).sum()))

    # --- UVs, then bake colour and normals from the reconstruction
    select_only(low)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=.006, scale_to_bounds=True)
    bpy.ops.object.mode_set(mode='OBJECT')

    paint_img = bpy.data.images.new('paint', 1024, 1024)
    normal_img = bpy.data.images.new('normals', 512, 512)
    normal_img.colorspace_settings.name = 'Non-Color'
    ao_img = bpy.data.images.new('ao', 1024, 1024)
    mat = bpy.data.materials.new('Fern and sage painted clay')
    mat.use_nodes = True
    nt = mat.node_tree
    tex = nt.nodes.new('ShaderNodeTexImage')
    low.data.materials.append(mat)
    # Show Tripo's albedo as emission so the bake reads colour without lighting or metalness.
    hmat = high.data.materials[0]
    hn = hmat.node_tree
    albedo = next(n for n in hn.nodes if n.type == 'TEX_IMAGE' and 'Color' in n.image.name)
    emit = hn.nodes.new('ShaderNodeEmission')
    hn.links.new(albedo.outputs['Color'], emit.inputs['Color'])
    hn.links.new(emit.outputs['Emission'], next(n for n in hn.nodes if n.type == 'OUTPUT_MATERIAL').inputs['Surface'])

    def bake(kind, image, selected=True, **extra):
        tex.image = image
        nt.nodes.active = tex
        if selected:
            select_only(high)
            low.select_set(True)
        else:
            select_only(low)
        bpy.context.view_layer.objects.active = low
        bpy.ops.object.bake(type=kind, use_selected_to_active=selected, cage_extrusion=.05, max_ray_distance=.12,
                            margin=8, **extra)

    rig.hide_render = True
    bake('EMIT', paint_img)
    bake('NORMAL', normal_img, normal_space='TANGENT')
    scene.world = bpy.data.worlds.new('w')
    high.hide_render = True
    scene.cycles.samples = 64
    bake('AO', ao_img, selected=False)
    paint = np.array(paint_img.pixels[:]).reshape(-1, 4)
    ao = np.array(ao_img.pixels[:]).reshape(-1, 4)[:, :1]
    paint[:, :3] *= .74 + .26 * ao  # soft foam shading, as in the monster's baked paint
    paint_img.pixels[:] = paint.ravel()
    scene.render.image_settings.quality = 92
    for image, name in ((paint_img, 'paint.jpg'), (normal_img, 'normals.jpg')):
        image.filepath_raw = str(OUT / name)
        image.file_format = 'JPEG'
        image.save()

    # --- dump the game mesh: per-corner normals and UVs, per-vertex weights
    me = low.data
    me.calc_loop_triangles()
    tri_loops = np.array([lt.loops[:] for lt in me.loop_triangles]).ravel()
    loop_vert = np.array([lp.vertex_index for lp in me.loops])
    loop_normal = np.array([n.vector[:] for n in me.corner_normals])
    uv = np.array([d.uv[:] for d in me.uv_layers.active.data])
    np.savez(OUT / 'model.npz', positions=lco, tri_loops=tri_loops, loop_vert=loop_vert,
             loop_normal=loop_normal, uv=uv, joint_index=order, joint_weight=top, names=np.array(names),
             joints=np.array([moved(JOINTS[n]) for n in names]),
             parents=np.array([PARENT.get(n, '') for n in names]), grip=np.array(moved(MOUTH_GRIP)))
    print('wrote', OUT / 'model.npz', len(me.loop_triangles), 'triangles')
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT / 'allosaurus-tripo.blend'))


main()
