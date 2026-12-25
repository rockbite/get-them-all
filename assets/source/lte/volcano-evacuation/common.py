"""Shared helpers for the Volcano Evacuation source models (run by Blender in background mode)."""
import bpy, bmesh, math
from mathutils import Vector


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def lin(h):
    def f(c):
        c /= 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (f((h >> 16) & 255), f((h >> 8) & 255), f(h & 255), 1.0)


def mix(a, b, t):
    t = max(0.0, min(1.0, t))
    return tuple(x + (y - x) * t for x, y in zip(a, b))


def material(name, roughness=0.85):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    try:
        m.use_nodes = True
    except Exception:
        pass
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    attr = nt.nodes.new('ShaderNodeVertexColor')
    attr.layer_name = 'Col'
    nt.links.new(attr.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = roughness
    return m


def mesh_object(name, verts, faces, colors, mat, smooth=True):
    """colors: one linear RGBA tuple per vertex."""
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.validate()
    attr = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    for i, c in enumerate(colors):
        attr.data[i].color = c
    me.color_attributes.active_color = attr
    for p in me.polygons:
        p.use_smooth = smooth
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def paint_object(ob, fn):
    """Assign per-vertex colors from fn(vertex_coordinate, vertex_normal)."""
    me = ob.data
    attr = me.color_attributes.get('Col') or me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    for v in me.vertices:
        attr.data[v.index].color = fn(v.co, v.normal)
    me.color_attributes.active_color = attr


def export_glb(path):
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=False, export_apply=True,
        export_vertex_color='ACTIVE', export_normals=True, export_texcoords=False,
        export_materials='EXPORT', export_animations=False, export_skins=False, export_morph=False,
        export_yup=True)


def preview(path, target, distance, elevation=38, azimuth=25, lens=50):
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.view_settings.view_transform = 'Standard'
    scene.display.shading.light = 'STUDIO'
    scene.display.shading.color_type = 'VERTEX'
    scene.display.shading.show_shadows = True
    scene.render.resolution_x = scene.render.resolution_y = 720
    scene.render.film_transparent = False
    world = bpy.data.worlds.new('Preview')
    scene.world = world
    world.color = (0.86, 0.78, 0.74)
    cam = bpy.data.cameras.new('Preview')
    cam.lens = lens
    co = bpy.data.objects.new('PreviewCamera', cam)
    scene.collection.objects.link(co)
    e, a = math.radians(elevation), math.radians(azimuth)
    t = Vector(target)
    co.location = t + Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e))) * distance
    co.rotation_euler = (t - co.location).to_track_quat('-Z', 'Y').to_euler()
    scene.camera = co
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(co)
