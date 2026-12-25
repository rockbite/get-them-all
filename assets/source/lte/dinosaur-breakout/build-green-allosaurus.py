"""Refit the v8 Allosaurus and paint its existing clay atlas for v9.

Run with Python 3, NumPy, SciPy and Pillow. Both paths can be overridden:
    python3 assets/source/lte/dinosaur-breakout/build-green-allosaurus.py [source.glb] [out.glb]
"""
import argparse
from io import BytesIO
import json
from pathlib import Path
import struct

import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt


def smooth(start, end, x):
    u = np.clip((x - start) / (end - start), 0, 1)
    return u * u * (3 - 2 * u)


def smooth_integral(start, end, x):
    """Smoothly change the compression ratio, without kinks at a joint."""
    u = np.clip((x - start) / (end - start), 0, 1)
    return (end - start) * (u ** 3 - .5 * u ** 4) + np.maximum(x - end, 0)


def shorten(z):
    # Most of the reduction is in the tail and trunk. Retain the proportion
    # of the muzzle and the narrow skull behind the eye.
    return (z + .34 * smooth_integral(.10, .65, -z)
            - .19 * smooth_integral(.05, .55, z)
            + .09 * smooth_integral(1.52, 2.20, z))


def pigment_scale(points):
    x, y, z = points.T
    # The old bake supplies pores, occlusion, the painted eye and the lip.
    # Apply the fern and sage pigments in object space, across all UV seams.
    belly_line = np.interp(z, [-2.82, -1.3, -.35, .32, .85, 1.7, 2.6],
                           [1.22, 1.35, 1.43, 1.38, 1.26, 1.74, 1.77])
    back = smooth(-.20, .27, y - belly_line)
    fern = np.array([.61, 1.15, .66])
    sage = np.array([.88, 1.11, .76])
    tone = sage + (fern - sage) * back[:, None]
    # Broad, irregular markings stay subtle in the clay. The face and belly
    # retain a calmer value range than the back and shoulders.
    pattern = np.sin(6.9 * z + 3.1 * y) * np.cos(3.2 * x - 2.4 * z)
    tone *= 1 - (.05 * back * pattern * (1 - smooth(1.30, 1.85, z)))[:, None]
    eye = np.hypot((z - 1.869) / .068, (y - 1.986) / .044)
    nostril = np.hypot((z - 2.440) / .068, (y - 1.863) / .037)
    claws = (1 - smooth(.060, .108, y)) * smooth(.16, .26, np.abs(x))
    protected = np.maximum.reduce([1 - smooth(.85, 1.50, eye),
                                   1 - smooth(.72, 1.22, nostril), claws])
    return 1 + (tone - 1) * (1 - protected[:, None])


def paint_atlas(pixels, positions, uv, triangles):
    height, width = pixels.shape[:2]
    gains = np.ones((height, width, 3), dtype=np.float32)
    used = np.zeros((height, width), dtype=bool)
    for face in triangles:
        corners = uv[face] * [width, height]
        (x0, y0) = np.maximum(0, np.floor(corners.min(axis=0)).astype(int))
        (x1, y1) = np.minimum([width - 1, height - 1], np.ceil(corners.max(axis=0)).astype(int))
        y, x = np.mgrid[y0:y1 + 1, x0:x1 + 1]
        delta_x = x + .5 - corners[0, 0]
        delta_y = y + .5 - corners[0, 1]
        u, v = corners[1:] - corners[0]
        det = u[0] * v[1] - u[1] * v[0]
        if abs(det) < 1e-9:
            continue
        a = (delta_x * v[1] - delta_y * v[0]) / det
        b = (u[0] * delta_y - u[1] * delta_x) / det
        inside = (a >= 0) & (b >= 0) & (a + b <= 1)
        points = (positions[face[0]] + a[inside, None] * (positions[face[1]] - positions[face[0]])
                  + b[inside, None] * (positions[face[2]] - positions[face[0]]))
        gains[y[inside], x[inside]] = pigment_scale(points)
        used[y[inside], x[inside]] = True
    # Pad the new pigment alongside the original islands for mipmap filtering.
    nearest = distance_transform_edt(~used, return_distances=False, return_indices=True)
    return np.uint8(np.clip(np.rint(pixels * gains[tuple(nearest)]), 0, 255))


def build(source, output):
    if source.resolve() == output.resolve():
        raise ValueError('Choose a separate v9 destination')
    original = source.read_bytes()
    end = 20 + struct.unpack_from('<I', original, 12)[0]
    doc = json.loads(original[20:end])
    binary = bytearray(original[end + 8:])
    views = doc['bufferViews']

    def array(index):
        acc = doc['accessors'][index]
        view = views[acc['bufferView']]
        kind = {5126: '<f4', 5123: '<u2', 5121: 'u1'}[acc['componentType']]
        width = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[acc['type']]
        return np.frombuffer(binary, kind, acc['count'] * width,
                             view.get('byteOffset', 0) + acc.get('byteOffset', 0)).reshape(-1, width)

    primitive = doc['meshes'][0]['primitives'][0]
    attr = primitive['attributes']
    positions = array(attr['POSITION'])
    normals = array(attr['NORMAL'])
    rest_positions = positions.copy()
    joints = doc['skins'][0]['joints']
    names = [doc['nodes'][j]['name'] for j in joints]
    is_hind_leg = np.array([name.startswith(('Thigh', 'Knee', 'Calf', 'Foot')) for name in names])
    leg_weight = (array(attr['WEIGHTS_0']) * is_hind_leg[array(attr['JOINTS_0'])]).sum(axis=1)
    trunk_weight = 1 - leg_weight
    z = rest_positions[:, 2]
    positions[:, 2] += trunk_weight * (shorten(z) - z)
    slope = 1 - .34 * smooth(.10, .65, -z) - .19 * smooth(.05, .55, z) + .09 * smooth(1.52, 2.20, z)
    normals[:, 2] /= 1 + trunk_weight * (slope - 1)
    normals /= np.linalg.norm(normals, axis=1)[:, None]
    doc['accessors'][attr['POSITION']].update(min=positions.min(axis=0).tolist(),
                                               max=positions.max(axis=0).tolist())

    # Refit each longitudinal joint and its inverse bind to the same surface.
    # The fitted hip, knee, ankle and planted sole remain in their authored positions.
    inverse = array(doc['skins'][0]['inverseBindMatrices'])
    world = -inverse[:, 12:15].copy()
    world[~is_hind_leg, 2] = shorten(world[~is_hind_leg, 2])
    inverse[:, 12:15] = -world
    parents = {child: parent for parent, node in enumerate(doc['nodes']) for child in node.get('children', [])}
    offsets = dict(zip(joints, world))
    for joint in joints:
        parent = parents.get(joint)
        doc['nodes'][joint]['translation'] = (offsets[joint] - offsets.get(parent, 0)).tolist()

    material = doc['materials'][primitive['material']]
    material['name'] = 'Fern and sage painted clay'
    texture = material['pbrMetallicRoughness']['baseColorTexture']
    image = doc['images'][doc['textures'][texture['index']]['source']]
    atlas_view = views[image['bufferView']]
    start = atlas_view['byteOffset']
    jpeg = bytes(binary[start:start + atlas_view['byteLength']])
    source_pixels = np.asarray(Image.open(BytesIO(jpeg)).convert('RGB'))
    uv = array(attr['TEXCOORD_' + str(texture.get('texCoord', 0))])
    triangles = array(primitive['indices']).reshape(-1, 3)
    painted = paint_atlas(source_pixels, rest_positions, uv, triangles)
    encoded = BytesIO()
    Image.fromarray(painted).save(encoded, 'JPEG', quality=94, optimize=True)
    replacement = encoded.getvalue()
    # Repack the actual buffer views so the old JPEG takes no space in the download.
    packed = bytearray()
    for view in views:
        packed.extend(b'\0' * (-len(packed) % 4))
        offset = view.get('byteOffset', 0)
        chunk = replacement if view is atlas_view else binary[offset:offset + view['byteLength']]
        view.update(byteOffset=len(packed), byteLength=len(chunk))
        packed.extend(chunk)
    packed.extend(b'\0' * (-len(packed) % 4))
    doc['buffers'][0]['byteLength'] = len(packed)
    meta = json.dumps(doc, separators=(',', ':')).encode()
    meta += b' ' * (-len(meta) % 4)
    header = struct.pack('<4sIII4s', b'glTF', 2, 28 + len(meta) + len(packed), len(meta), b'JSON')
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_bytes(header + meta + struct.pack('<I4s', len(packed), b'BIN\0') + packed)


if __name__ == '__main__':
    skins = Path(__file__).resolve().parents[4] / 'backend/lte/skins/dinosaur-breakout'
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path, nargs='?', default=skins / '8/allosaurus.glb')
    parser.add_argument('output', type=Path, nargs='?', default=skins / '9/allosaurus.glb')
    args = parser.parse_args()
    build(args.source, args.output)
