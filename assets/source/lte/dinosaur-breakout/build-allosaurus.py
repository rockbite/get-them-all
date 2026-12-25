"""Build the event GLB from the approved study with Python 3.

    python3 assets/source/lte/dinosaur-breakout/build-allosaurus.py

Optional arguments are the study and output paths. The original binary buffer
is copied intact. New channels animate the fitted skeleton in its +Z-forward
bind pose, keeping the feet planted and the straight tail on the centerline.
"""
import argparse
import json
import math
import struct
from pathlib import Path
from typing import NamedTuple


class Pose(NamedTuple):
    seconds: float
    spine: float = 0
    neck: float = 0
    head: float = 0
    jaw: float = 0
    arm: float = 0
    elbow: float = 0


# Angles are local sagittal rotations in degrees. Positive lowers the snout.
# The short open-to-closed beat lands at .64 seconds, at passenger head height.
BITE = [
    Pose(0),
    Pose(.19, -2, -5, 2, 3, -4, 5),
    Pose(.36, 0, -7, 1, 8, -9, 10),
    Pose(.50, 5, 9, 6, 14, -14, 17),
    Pose(.59, 6, 16, 9, 12, -12, 14),
    Pose(.64, 6, 18, 10, 0, -10, 11),
    Pose(.73, 5, 16, 10, 0, -8, 10),
    Pose(.93, 2, 5, 5, 1, -4, 5),
    Pose(1.10, -1, -2, 1, 0, 1, -1),
    Pose(1.24),
]

# The frame shakes at .12 seconds and its door opens through .43. Coil below
# the roof until then, throw the shoulders up as it tips, then settle to walk.
ESCAPE = [
    Pose(0),
    Pose(.12, 2, 5, 3, 0, 5, -7),
    Pose(.28, 5, 10, 4, 2, 9, -12),
    Pose(.42, 5, 12, 5, 3, 11, -15),
    Pose(.58, -1, -5, -3, 6, -10, 12),
    Pose(.71, -5, -13, -6, 12, -17, 19),
    Pose(.82, -4, -9, -2, 8, -13, 14),
    Pose(1.01, 1, 2, 1, 1, -3, 4),
    Pose(1.20),
]


def float_accessor(document, binary, values, kind):
    while len(binary) % 4:
        binary.append(0)
    offset = len(binary)
    for value in values:
        binary.extend(struct.pack(f'<{len(value)}f', *value))
    views = document['bufferViews']
    views.append({'buffer': 0, 'byteOffset': offset, 'byteLength': len(binary) - offset})
    entry = {'bufferView': len(views) - 1, 'componentType': 5126,
             'count': len(values), 'type': kind}
    if kind == 'SCALAR':
        entry.update(min=values[0], max=values[-1])
    document['accessors'].append(entry)
    return len(document['accessors']) - 1


def sample(poses, seconds):
    for before, after in zip(poses, poses[1:]):
        if seconds <= after.seconds:
            u = (seconds - before.seconds) / (after.seconds - before.seconds)
            weight = u * u * (3 - 2 * u)
            return [a + (b - a) * weight for a, b in zip(before[1:], after[1:])]
    return list(poses[-1][1:])


def append_action(document, binary, name, poses):
    nodes = {node['name']: i for i, node in enumerate(document['nodes'])}
    times = sorted({pose.seconds for pose in poses} |
                   {i / 60 for i in range(math.ceil(poses[-1].seconds * 60))})
    times_index = float_accessor(document, binary, [[t] for t in times], 'SCALAR')
    samples = [sample(poses, t) for t in times]
    action = {'name': name, 'samplers': [], 'channels': []}
    joints = [('Spine',), ('Neck',), ('Head',), ('Jaw',), ('ArmL', 'ArmR'),
              ('ForearmL', 'ForearmR')]
    for column, pair in enumerate(joints):
        half_angles = [math.radians(p[column]) * .5 for p in samples]
        rotations = [[math.sin(a), 0, 0, math.cos(a)] for a in half_angles]
        output = float_accessor(document, binary, rotations, 'VEC4')
        sampler = len(action['samplers'])
        action['samplers'].append({'input': times_index, 'output': output, 'interpolation': 'LINEAR'})
        for joint in pair:
            action['channels'].append({'sampler': sampler, 'target': {'node': nodes[joint], 'path': 'rotation'}})
    document['animations'].append(action)


def build(study, target):
    if study.resolve() == target.resolve():
        raise ValueError('Choose a different path for the event export')
    original = study.read_bytes()
    magic, version, length, json_size, json_type = struct.unpack_from('<4sIII4s', original)
    if (magic, version, length, json_type) != (b'glTF', 2, len(original), b'JSON'):
        raise ValueError('Expected a binary glTF 2.0 study')
    end = 20 + json_size
    document = json.loads(original[20:end])
    size, kind = struct.unpack_from('<I4s', original, end)
    if kind != b'BIN\0' or end + 8 + size != len(original):
        raise ValueError('Expected one embedded binary buffer')
    if [a['name'] for a in document['animations']] != ['Walk', 'Idle']:
        raise ValueError('Expected the approved Walk and Idle study')
    binary = bytearray(original[end + 8:])
    append_action(document, binary, 'Bite', BITE)
    append_action(document, binary, 'Escape', ESCAPE)
    document['buffers'][0]['byteLength'] = len(binary)
    metadata = json.dumps(document, separators=(',', ':')).encode('utf-8')
    metadata += b' ' * (-len(metadata) % 4)
    header = struct.pack('<4sIII4s', b'glTF', 2, 28 + len(metadata) + len(binary),
                         len(metadata), b'JSON')
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(header + metadata + struct.pack('<I4s', len(binary), b'BIN\0') + binary)


if __name__ == '__main__':
    directory = Path(__file__).resolve().parent
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('study', type=Path, nargs='?', default=directory / 'allosaurus-study.glb')
    parser.add_argument('output', type=Path, nargs='?', default=directory.parents[3] /
                        'backend/lte/skins/dinosaur-breakout/8/allosaurus.glb')
    options = parser.parse_args()
    build(options.study, options.output)
