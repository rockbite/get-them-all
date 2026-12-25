"""Author the v11 kick, bite carry/release and fitted mouth socket on the v10 skin.

    python3 assets/source/lte/dinosaur-breakout/build-allosaurus-attacks.py [v10.glb] [v11.glb]
"""
import argparse
import json
import math
from pathlib import Path
import struct


# Seconds, then local degrees of thigh, knee, hock, foot, spine, neck, head and arms.
# Spine values are roll toward the planted leg; the remaining joints rotate in pitch.
KICK_JOINTS = [('ThighL',), ('KneeL',), ('CalfL',), ('FootL',), ('Spine',),
               ('Neck',), ('Head',), ('ArmL', 'ArmR')]
KICK = [
    (0,      0,  0,   0,  0,  0,   0,  0,   0),
    (.10,  -17, 20,  -8,  5,  3,  -3,  1,  -5),
    (.23,  -62, 89, -53, 37,  8, -10,  6, -19),
    (.29,  -66, 86, -56, 38,  9, -12,  7, -21),
    (.34,  -70, 63, -40, 46,  8,  -7,  4, -25),
    (.40,  -78, 22,  -8, 61,  6,   4, -2, -34),
    (.45,  -74, 26, -13, 53,  6,   6, -3, -27),
    (.57,  -56, 77, -55, 35,  7,  -3,  2, -10),
    (.73,  -34, 48, -26, 19,  4,  -3,  1,  -7),
    (.87,   -8, 12,  -6,  3,  1,  -1,  0,  -2),
    (.94,    0,  0,   0,  0,  0,   0,  0,   0),
]

# The original attack through contact is copied verbatim. The bite stays shut
# as the neck curls up, then the head scoops the rider forward out of its jaws.
BITE_JOINTS = [('Spine',), ('Neck',), ('Head',), ('Jaw',), ('ArmL', 'ArmR'), ('ForearmL', 'ForearmR')]
BITE_FINISH = [
    (.64,  6,  18,  10,  0, -10, 11),
    (.74,  6,  17,  11,  0, -12, 12),
    (.91,  1,   2,   2,  0, -16, 16),
    (1.07,-3, -10, -10,  0, -18, 19),
    (1.12,-4, -13, -11,  0, -15, 16),
    (1.18,-8, -21, -10,  0, -11, 13),
    (1.24,-8, -18,  -1, 17,  -3,  5),
    (1.34,-4,  -6,   3,  9,   2, -2),
    (1.46, 1,   2,   1,  1,   0,  0),
    (1.55, 0,   0,   0,  0,   0,  0),
]


def key_times(frames):
    start, end = frames[0][0], frames[-1][0]
    return sorted({frame[0] for frame in frames} |
                  {i / 60 for i in range(math.ceil(start * 60), math.ceil(end * 60))})


def curve(frames, column, t):
    for a, b in zip(frames, frames[1:]):
        if t <= b[0]:
            u = (t - a[0]) / (b[0] - a[0])
            return a[column] + (b[column] - a[column]) * u * u * (3 - 2 * u)
    return frames[-1][column]


def build(source, output):
    if source.resolve() == output.resolve():
        raise ValueError('Choose a separate v11 destination')
    data = source.read_bytes()
    end = 20 + struct.unpack_from('<I', data, 12)[0]
    doc = json.loads(data[20:end])
    original = data[end + 8:]
    views, accessors = doc['bufferViews'], doc['accessors']
    chunks = [original[v['byteOffset']:v['byteOffset'] + v['byteLength']] for v in views]
    nodes = {n['name']: i for i, n in enumerate(doc['nodes'])}
    if 'MouthGrip' in nodes or any(clip['name'] == 'Kick' for clip in doc['animations']):
        raise ValueError('Expected the original v10 Allosaurus')

    # Midpoint between the two fitted lower-snout surfaces (vertices 5971 and
    # 6005), converted into the jaw's local space at the original .64 s clamp.
    doc['nodes'][nodes['Jaw']].setdefault('children', []).append(len(doc['nodes']))
    doc['nodes'].append({'name': 'MouthGrip', 'translation': [-.006119, -.088615, .657747]})

    def write(values, kind, idx=None):
        if idx is None:
            idx = len(accessors)
            accessors.append({'bufferView': len(views), 'componentType': 5126, 'type': kind})
            views.append({'buffer': 0})
            chunks.append(b'')
        acc = accessors[idx]
        acc['count'] = len(values)
        if kind == 'SCALAR':
            acc.update(min=values[0], max=values[-1])
        chunks[acc['bufferView']] = b''.join(struct.pack('<' + 'f' * len(v), *v) for v in values)
        return idx

    def read(index, kind):
        return list(struct.iter_unpack(kind, chunks[accessors[index]['bufferView']]))

    for name, frames, groups in [('Bite', BITE_FINISH, BITE_JOINTS), ('Kick', KICK, KICK_JOINTS)]:
        times = key_times(frames)
        if name == 'Bite':
            clip = next(a for a in doc['animations'] if a['name'] == name)
            old = {c['target']['node']:clip['samplers'][c['sampler']] for c in clip['channels']}
            time_index = clip['samplers'][0]['input']
            prefix = [value for value in read(time_index, '<f') if value[0] <= .640001]
            times = times[1:]  # .64 is the final sample of the preserved contact.
        else:
            clip = {'name': name, 'samplers': [], 'channels': []}
            doc['animations'].append(clip)
            old, prefix, time_index = {}, [], None
        time_index = write(prefix + [(t,) for t in times], 'SCALAR', time_index)
        for column, joints in enumerate(groups, start=1):
            existing = old.get(nodes[joints[0]])
            values = read(existing['output'], '<4f')[:len(prefix)] if existing else []
            for t in times:
                angle = math.radians(curve(frames, column, t)) / 2
                axis = math.sin(angle)
                values.append((0, 0, axis, math.cos(angle)) if name == 'Kick' and joints[0] == 'Spine'
                              else (axis, 0, 0, math.cos(angle)))
            output_index = write(values, 'VEC4', existing['output'] if existing else None)
            if not existing:
                sampler = len(clip['samplers'])
                clip['samplers'].append({'input':time_index, 'output':output_index, 'interpolation':'LINEAR'})
                for joint in joints:
                    clip['channels'].append({'sampler':sampler, 'target':{'node':nodes[joint], 'path':'rotation'}})
        if name == 'Bite':
            # From a coiled neck, thrust up and forward through the release.
            # The jaw stays shut until the rider is free. The hips and soles stay planted.
            thrust = [(0,0,0), (.94,0,0), (1.07,0,-.04), (1.12,.015,-.075), (1.18,.085,.20),
                      (1.22,.10,.25), (1.34,.035,.08), (1.55,0,0)]
            x,y,z = doc['nodes'][nodes['Neck']]['translation']
            t_values = key_times(thrust)
            translations = [(x, y + curve(thrust,1,t), z + curve(thrust,2,t)) for t in t_values]
            sampler = len(clip['samplers'])
            clip['samplers'].append({'input':write([(t,) for t in t_values], 'SCALAR'),
                                     'output':write(translations, 'VEC3'), 'interpolation':'LINEAR'})
            clip['channels'].append({'sampler':sampler, 'target':{'node':nodes['Neck'], 'path':'translation'}})

    binary = bytearray()
    for view, chunk in zip(views, chunks):
        binary.extend(b'\0' * (-len(binary) % 4))
        view.update(byteOffset=len(binary), byteLength=len(chunk))
        binary.extend(chunk)
    binary.extend(b'\0' * (-len(binary) % 4))
    doc['buffers'][0]['byteLength'] = len(binary)
    meta = json.dumps(doc, separators=(',', ':')).encode()
    meta += b' ' * (-len(meta) % 4)
    header = struct.pack('<4sIII4s', b'glTF', 2, 28 + len(meta) + len(binary), len(meta), b'JSON')
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_bytes(header + meta + struct.pack('<I4s', len(binary), b'BIN\0') + binary)


if __name__ == '__main__':
    skins = Path(__file__).resolve().parents[4] / 'backend/lte/skins/dinosaur-breakout'
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path, nargs='?', default=skins / '10/allosaurus.glb')
    parser.add_argument('output', type=Path, nargs='?', default=skins / '11/allosaurus.glb')
    args = parser.parse_args()
    build(args.source, args.output)
