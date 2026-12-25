"""Static wooden plank bridge for the Volcano Evacuation lava crossings.

Run from the repository root:
  blender --background --factory-startup --python assets/source/lte/volcano-evacuation/bridge.py -- \
    assets/source/lte/volcano-evacuation/bridge.blend backend/lte/skins/volcano-evacuation/4/bridge.glb [preview.png]

Sized for the first crossing: 4.16 wide (X) and 5.55 long (Y, the walking direction, glTF Z).
The game scales it to each crossing. Plank tops are flush with the pavement at height 0.005, so the
crowd and its shadow stamps stay on top. One mesh named Bridge, vertex colours only.
"""
import bpy, bmesh, math, os, sys
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import reset, lin, mix, material, export_glb, preview

args = sys.argv[sys.argv.index('--') + 1:]
out_blend, out_glb = args[0], args[1]
out_preview = args[2] if len(args) > 2 else None

reset()
wood = material('Bridge wood')

WIDTH, LENGTH, TOP = 4.16, 5.55, 0.005
PLANKS, GAP, THICK = 4, 0.1, 0.24
depth = (LENGTH - GAP * (PLANKS - 1)) / PLANKS
# (width change, sideways shift, yaw in degrees, tint) for a hand-laid look.
LAYOUT = [(0.06, -0.05, 1.6, 0x8e5d47), (-0.08, 0.06, -1.2, 0x85563f), (0.1, 0.02, 0.8, 0x93634c), (-0.04, -0.07, -1.8, 0x895843)]

bm = bmesh.new()


def slab(size, center, yaw, bevel):
    made = bmesh.ops.create_cube(bm, size=1.0)['verts']
    m = Matrix.Translation(center) @ Matrix.Rotation(math.radians(yaw), 4, 'Z') @ Matrix.Diagonal((*size, 1))
    bmesh.ops.transform(bm, matrix=m, verts=made)
    edges = list({e for v in made for e in v.link_edges})
    bmesh.ops.bevel(bm, geom=made + edges, offset=bevel, segments=2, affect='EDGES', profile=0.5)


for k, (dw, dx, yaw, tint) in enumerate(LAYOUT):
    y = -LENGTH / 2 + depth / 2 + k * (depth + GAP)
    slab((WIDTH + dw, depth, THICK), Vector((dx, y, TOP - THICK / 2)), yaw, 0.06)
for side in (-1, 1):
    slab((0.3, LENGTH + 0.3, 0.28), Vector((side * (WIDTH / 2 - 0.55), 0, TOP - THICK - 0.13)), 0, 0.05)

me = bpy.data.meshes.new('Bridge')
bm.to_mesh(me)
attr = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
bm.free()


def tint_at(co):
    # Stringers lie wholly below the planks; each plank owns one band along the span.
    if co.z < TOP - THICK + 0.02:
        return 0x5b382b
    k = int((co.y + LENGTH / 2) // (depth + GAP))
    return LAYOUT[max(0, min(PLANKS - 1, k))][3]


for p in me.polygons:
    p.use_smooth = True
me.update()
for p in me.polygons:
    for li in p.loop_indices:
        v = me.vertices[me.loops[li].vertex_index]
        tint, n = lin(tint_at(v.co)), v.normal
        attr.data[li].color = mix(mix(tint, lin(0x4a2c22), 0.55), tint, 0.5 + 0.5 * n.z)
me.color_attributes.active_color = attr
me.materials.append(wood)
ob = bpy.data.objects.new('Bridge', me)
bpy.context.scene.collection.objects.link(ob)

bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(out_blend))
export_glb(os.path.abspath(out_glb))
print('BRIDGE', len(me.polygons), os.path.getsize(out_glb))
if out_preview:
    preview(os.path.abspath(out_preview), (0, 0, 0), 11, elevation=45, azimuth=30)
