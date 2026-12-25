"""Build the Flood rescue dinghy in Blender. The transom meets the gangplank at game Z=-.46."""
from pathlib import Path
import bpy

folder = Path(__file__).resolve().parent
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0

# Transverse and longitudinal coordinates about the well. Broad, square stern at the
# plank, a softly rounded bow to seaward. Follow the outline back down into the well.
def bezier(p0, p1, p2, p3, steps):
    for i in range(steps):
        t = i / steps
        yield tuple((1-t)**3*a + 3*(1-t)**2*t*b + 3*(1-t)*t*t*c + t**3*d
                    for a, b, c, d in zip(p0, p1, p2, p3))


# One side of a moulded dinghy, from the transom to the rounded nose.
side = [
    *bezier((0,-1.33), (.26,-1.33), (.44,-1.33), (.50,-1.32), 3),
    *bezier((.50,-1.32), (.69,-1.31), (.725,-1.18), (.75,-.99), 4),
    *bezier((.75,-.99), (.805,-.52), (.80,.47), (.71,.91), 5),
    *bezier((.71,.91), (.644,1.24), (.405,1.42), (0,1.42), 6),
]
outline = side + [(0,1.42)] + [(-x,z) for x,z in reversed(side[1:])]
# The freeboard and its cream lip are tall enough to read at the opening camera angle.
courses = [
    (.78, .89, -.035), (.925, .958, .08), (.994, .995, .57),
    (1, 1, .64), (1.012, 1.008, .706), (.985, .994, .75),
    (.824, .912, .75), (.804, .897, .69), (.746, .85, .28),
    (.68, .817, .215),
]
bands = ['Fleet', 'Fleet', 'Fleet', 'Cream', 'Cream', 'Cream', 'Lip', 'Lining', 'Well']
palette = {'Fleet': 'ffffff', 'Cream': 'fff1da', 'Lip': 'e8d8c2',
           'Lining': 'c3b6a5', 'Well': '93897c', 'Floor': 'a19687'}

def vertex(x, z, width, length, height):
    # The transom dips to the actual ramp hinge, rising into the side rails at its corners.
    lowered = max(0, min(1, (-z-1.02)/.30)) * max(0, min(1, (.65-abs(x))/.12))
    height -= max(0, height-.492) * lowered
    return (x*width, -(z*length + .86), height)

vertices = [vertex(x, z, width, length, height)
            for width, length, height in courses for x, z in outline]
n = len(outline)
faces = [tuple(reversed(range(n)))]
paints = ['Fleet']
for row, paint in enumerate(bands):
    for i in range(n):
        a, b = row*n+i, row*n+(i+1)%n
        faces.append((a, b, b+n, a+n))
        paints.append(paint)
faces.append(tuple(range(len(vertices)-n, len(vertices))))
paints.append('Floor')
mesh = bpy.data.meshes.new('Dinghy shell and recessed well')
mesh.from_pydata(vertices, [], faces)
obj = bpy.data.objects.new('RescueBoat', mesh)
bpy.context.collection.objects.link(obj)
bpy.context.view_layer.objects.active = obj
obj.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.normals_make_consistent(inside=False)
bpy.ops.object.mode_set(mode='OBJECT')
for name, h in palette.items():
    mat = bpy.data.materials.new(name)
    rgb = [int(h[i:i+2], 16)/255 for i in (0, 2, 4)]
    mat.diffuse_color = [((v+.055)/1.055)**2.4 if v>.04045 else v/12.92 for v in rgb]+[1]
    mesh.materials.append(mat)
for poly, paint in zip(mesh.polygons, paints):
    poly.material_index = list(palette).index(paint)
bpy.ops.wm.save_as_mainfile(filepath=str(folder/'rescue-boat.blend'), compress=True)
color = mesh.color_attributes.new(name='Color', type='BYTE_COLOR', domain='CORNER')
for poly in mesh.polygons:
    paint = paints[poly.index]
    shade = mesh.materials[poly.material_index].diffuse_color
    for loop in poly.loop_indices:
        if paint in ('Lining', 'Well'):
            # A continuous contact gradient inside the shell, from the cream lip to the sole.
            height = vertices[mesh.loops[loop].vertex_index][2]
            t = min(1, max(0, (height-.215)/(.69-.215)))
            floor = mesh.materials['Floor'].diffuse_color
            lip = mesh.materials['Lip'].diffuse_color
            color.data[loop].color = [a + (b-a)*t for a,b in zip(floor,lip)]
        else:
            color.data[loop].color = shade
mesh.materials.clear()
bpy.ops.export_scene.gltf(filepath=str(folder.parents[2]/'src/game/models/rescue-boat.glb'),
    export_format='GLB', export_materials='NONE', export_vertex_color='ACTIVE',
    export_active_vertex_color_when_no_material=True, export_texcoords=False)
