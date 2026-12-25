"""Cosine-weighted ambient visibility in model space. No scene, CUDA or render passes needed."""
import json
import math
from pathlib import Path
import sys
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def triples(values):
    return [values[i:i+3] for i in range(0, len(values), 3)]


def hemisphere(count):
    for i in range(count):
        r = math.sqrt((i + 0.5) / count)
        a = i * (3 - math.sqrt(5)) * math.pi
        yield Vector((math.cos(a)*r, math.sin(a)*r, math.sqrt(1 - r*r)))


rays = list(hemisphere(64))
up = Vector((0, 0, 1))


def bake(mesh):
    points = triples(mesh['positions'])
    faces = triples(mesh['indices'])
    bvh = BVHTree.FromPolygons(points, faces, all_triangles=True)
    values = []
    for pos, n in zip(points, triples(mesh['normals'])):
        normal = Vector(n).normalized()
        origin = Vector(pos) + normal * 0.012
        rotation = up.rotation_difference(normal) if normal.length else None
        blocked = 0
        if rotation:
            for ray in rays:
                distance = bvh.ray_cast(origin, rotation @ ray, 1.3)[3]
                if distance is not None:
                    blocked += (1 - distance / 1.3)**2
        # Six bits of visibility per vertex, retaining ambient fill in deep crevices.
        values.append(chr(48 + round(63 * (1 - min(0.72, blocked / len(rays))))))
    return ''.join(values)


source, dest = map(Path, sys.argv[-2:])
result = {k: bake(v) for k, v in json.loads(source.read_text()).items()}
dest.write_text(json.dumps(result, indent=2) + '\n')
