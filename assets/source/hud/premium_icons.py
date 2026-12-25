"""Render the two transparent starter-pack sprites with Blender's bundled Cycles studio."""

from math import cos, pi, radians, sin
from pathlib import Path

import bpy
from mathutils import Vector

REPO = Path(__file__).resolve().parents[3]
OUTPUT = REPO / "assets/raw/hud"


def color(hex_color):
    def linear(x):
        return ((x + .055) / 1.055) ** 2.4 if x > .04045 else x / 12.92
    return tuple(linear(n / 255) for n in bytes.fromhex(hex_color)) + (1,)


def material(name, pigment, roughness, metallic=0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value = color(pigment)
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Roughness"].default_value = roughness
    return mat


def soften(obj, radius):
    bevel = obj.modifiers.new("Rolled edge", "BEVEL")
    bevel.width, bevel.segments = radius, 5
    bevel.harden_normals = True
    normal = obj.modifiers.new("Face normals", "WEIGHTED_NORMAL")
    normal.keep_sharp = True


def cube(name, center, dimensions, bevel, mat):
    bpy.ops.mesh.primitive_cube_add(size=1, location=center)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = dimensions
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    soften(obj, bevel)
    return obj


def drum(name, radius, height, z, bevel, mat):
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=radius, depth=height, location=(0, 0, z))
    obj = bpy.context.object
    obj.name = name
    obj.data.materials.append(mat)
    for face in obj.data.polygons:
        face.use_smooth = len(face.vertices) == 4
    soften(obj, bevel)


def shell(center_angle, mat):
    vertices, faces = [], []
    for i in range(53):
        a = center_angle + radians(116) * (i / 52 - .5)
        for r, z in [(1.10, .0), (1.20, .0), (1.20, .49), (1.10, .49)]:
            vertices.append((r*cos(a), r*sin(a), z))
        if i:
            base = 4*(i-1)
            for j in range(4):
                k = (j+1) % 4
                faces.append((base+j,base+k,base+4+k,base+4+j))
    faces += [(3,2,1,0), (208,209,210,211)]
    mesh = bpy.data.meshes.new("Section of wall")
    mesh.from_pydata(vertices, [], [tuple(reversed(face)) for face in faces])
    mesh.update()
    obj = bpy.data.objects.new("Ivory gate surround", mesh)
    bpy.context.collection.objects.link(obj)
    mesh.materials.append(mat)
    for index, face in enumerate(mesh.polygons):
        face.use_smooth = index < 208 and index % 4 in (1, 3)
    soften(obj, .015)


def gate():
    ivory = material("Ivory surround", "FFF0DC", .53)
    disk = material("Warm stone", "E8D2AE", .58)
    gold = material("Polished champagne gold", "FFC447", .19, .96)
    # Brushed gold catches a slim highlight on its broad planes. Tint the lower
    # band honey so the metal remains legible in the smallest offer tile.
    nodes = gold.node_tree.nodes
    links = gold.node_tree.links
    uvw = nodes.new("ShaderNodeTexCoord")
    xyz = nodes.new("ShaderNodeSeparateXYZ")
    links.new(uvw.outputs["Generated"], xyz.inputs[0])
    ramp = nodes.new("ShaderNodeValToRGB")
    stops = ramp.color_ramp.elements
    stops[0].color, stops[1].color = color("CA9C1C"), color("FFDC65")
    for height, hue in [(0.23,"B99A1B"), (.47,"D7B11B"), (.73,"EEC337"), (.9,"FFDF60")]:
        stops.new(height).color = color(hue)
    links.new(xyz.outputs["Z"], ramp.inputs["Fac"])
    links.new(ramp.outputs["Color"], nodes["Principled BSDF"].inputs["Base Color"])
    drum("Stone plinth", 1.105, .12, .062, .024, disk)
    shell(radians(5), ivory)
    shell(radians(185), ivory)
    for blade in range(4):
        a = radians(18) + blade*pi/2
        obj = cube("Gold paddle", (.52*cos(a), .52*sin(a), .421),
                   (1.08, .145, .566), .044, gold)
        obj.rotation_euler.z = a
    drum("Axle", .164, .628, .438, .029, gold)


def mystery():
    ivory = material("Ivory case", "F6DFC0", .50)
    lid = material("Pearl lid", "FFF0DC", .42)
    seam = material("Lid seam", "766049", .65)
    gold = material("Satin gold clasp", "DFAB4E", .33, .72)
    ink = material("Inlaid question mark", "3B302B", .58)
    cube("Case", (0,0,.56), (1.85,1.29,1.12), .14, ivory)
    cube("Lid seam", (0,0,1.063), (1.85,1.30,.087), .040, seam)
    cube("Lid", (0,0,1.205), (1.90,1.34,.31), .11, lid)
    cube("Gold ribbon", (0,0,1.349), (.265,1.18,.025), .01, gold)
    cube("Clasp", (0,-.663,1.1), (.285,.11,.285), .06, gold)
    # Trace the question mark as a raised, round-ended stroke and a separate round dot.
    # Its silhouette must still read on the 32px offer button.
    curve = bpy.data.curves.new("Question mark hook", "CURVE")
    curve.dimensions, curve.resolution_u = "3D", 14
    curve.bevel_depth, curve.bevel_resolution = .078, 4
    path = curve.splines.new("BEZIER")
    points = [(-.224,.716),(-.156,.806),(.004,.851),(.157,.812),(.225,.701),
              (.187,.603),(.075,.527),(-.021,.450),(-.027,.401)]
    path.bezier_points.add(len(points)-1)
    for p, (x,z) in zip(path.bezier_points, points):
        p.co = (x,-.653,z)
        p.handle_left_type = p.handle_right_type = "AUTO"
    curve.materials.append(ink)
    bpy.context.collection.objects.link(bpy.data.objects.new("Question mark", curve))
    for x,z,r in [(points[0][0],points[0][1],.078),(points[-1][0],points[-1][1],.078),(-.027,.204,.086)]:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, radius=r, location=(x,-.653,z))
        obj=bpy.context.object
        obj.data.materials.append(ink)
        for poly in obj.data.polygons:
            poly.use_smooth=True


def render(name, model, camera, target, scale):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 56
    scene.cycles.use_denoising = True
    scene.render.film_transparent = True
    scene.render.resolution_x = scene.render.resolution_y = 288
    scene.render.resolution_percentage = 100
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "AgX"
    world = bpy.data.worlds.new("Softbox reflections")
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (.57,.52,.46,1)
    if name == "premium-door":
        # A photographic studio supplies alternating dark and bright bands across
        # the beveled metal, including in the transparent-background render.
        studio = Path(bpy.utils.resource_path("LOCAL")) / "datafiles/studiolights/world/studio.exr"
        env = world.node_tree.nodes.new("ShaderNodeTexEnvironment")
        env.image = bpy.data.images.load(str(studio))
        world.node_tree.links.new(env.outputs["Color"], world.node_tree.nodes["Background"].inputs["Color"])
        world.node_tree.nodes["Background"].inputs["Strength"].default_value = .8
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Medium High Contrast"
    def light(loc, size, power, rgb):
        bpy.ops.object.light_add(type="AREA",location=loc)
        lamp = bpy.context.object
        lamp.rotation_euler = (-Vector(loc)).to_track_quat("-Z","Y").to_euler()
        lamp.data.shape = "RECTANGLE"
        lamp.data.size, lamp.data.size_y = size
        lamp.data.energy, lamp.data.color = power, rgb
    light((-2.8,-3.1,5), (4.0,2.8), 440, (1,.95,.85))
    light((2.9,1.8,4), (1.0,4.0), 580, (1,.97,.92))
    light((-2,3.2,2.0), (.6,3.0), 380, (1,.90,.75))
    light((-.6,-3.5,.9), (.25,3), 45, (1,.95,.90))
    if name == "premium-door":
        light((.1,3.9,4.3), (1.4,2.1), 240, (1,.96,.84))
    model()
    bpy.ops.object.camera_add(location=camera)
    cam = scene.camera = bpy.context.object
    cam.rotation_euler = (Vector(target)-cam.location).to_track_quat("-Z","Y").to_euler()
    cam.data.type, cam.data.ortho_scale = "ORTHO", scale
    scene.render.filepath = str(OUTPUT / (name + ".png"))
    bpy.ops.render.render(write_still=True)


render("premium-door", gate, (0,-4.2,4.35), (0,0,.27), 2.47)
render("premium-mystery", mystery, (1.75,-4.4,2.85), (0,0,.67), 2.35)
