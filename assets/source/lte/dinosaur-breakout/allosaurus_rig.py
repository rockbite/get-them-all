"""Read and write the Allosaurus GLB, evaluate its clips and skin its mesh. Needs NumPy.

Shared by build-allosaurus-lively.py and its checks. Nothing here edits the mesh, skin or textures.
"""
import json
import math
import struct
from pathlib import Path

import numpy as np

COMPONENTS = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
DTYPES = {5126: np.float32, 5125: np.uint32, 5123: np.uint16, 5121: np.uint8}


class Glb:
    def __init__(self, path):
        data = Path(path).read_bytes()
        magic, version, length = struct.unpack_from('<4sII', data)
        if (magic, version, length) != (b'glTF', 2, len(data)):
            raise ValueError('Expected a binary glTF 2.0 file')
        json_size = struct.unpack_from('<I', data, 12)[0]
        self.doc = json.loads(data[20:20 + json_size])
        bin_size = struct.unpack_from('<I', data, 20 + json_size)[0]
        self.bin = data[28 + json_size:28 + json_size + bin_size]
        self.nodes = {n['name']: i for i, n in enumerate(self.doc['nodes'])}

    def view_bytes(self, index):
        view = self.doc['bufferViews'][index]
        start = view.get('byteOffset', 0)
        return self.bin[start:start + view['byteLength']]

    def accessor(self, index):
        acc = self.doc['accessors'][index]
        width = COMPONENTS[acc['type']]
        dtype = DTYPES[acc['componentType']]
        view = self.doc['bufferViews'][acc['bufferView']]
        raw = self.view_bytes(acc['bufferView'])
        stride = view.get('byteStride')
        item = np.dtype(dtype).itemsize * width
        offset = acc.get('byteOffset', 0)
        if stride and stride != item:
            rows = [np.frombuffer(raw, dtype, width, offset + i * stride) for i in range(acc['count'])]
            out = np.array(rows)
        else:
            out = np.frombuffer(raw, dtype, acc['count'] * width, offset).reshape(acc['count'], width)
        if acc.get('normalized'):
            out = out.astype(np.float64) / np.iinfo(dtype).max
        return out.astype(np.float64) if dtype == np.float32 or acc.get('normalized') else out

    def clip(self, name):
        """{node name: {path: (times, values)}} with LINEAR samplers as stored."""
        anim = next(a for a in self.doc['animations'] if a['name'] == name)
        tracks = {}
        for ch in anim['channels']:
            sampler = anim['samplers'][ch['sampler']]
            if sampler.get('interpolation', 'LINEAR') != 'LINEAR':
                raise ValueError('Only LINEAR samplers are expected')
            node = self.doc['nodes'][ch['target']['node']]['name']
            tracks.setdefault(node, {})[ch['target']['path']] = (
                self.accessor(sampler['input'])[:, 0], self.accessor(sampler['output']))
        return tracks

    def duration(self, name):
        return max(times[-1] for paths in self.clip(name).values() for times, _ in paths.values())


# ---------- quaternions, [x, y, z, w] like glTF ----------

def qmul(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return np.array([aw * bx + ax * bw + ay * bz - az * by,
                     aw * by - ax * bz + ay * bw + az * bx,
                     aw * bz + ax * by - ay * bx + az * bw,
                     aw * bw - ax * bx - ay * by - az * bz])


def qaxis(axis, degrees):
    half = math.radians(degrees) / 2
    v = np.zeros(4)
    v[axis] = math.sin(half)
    v[3] = math.cos(half)
    return v


def qeuler(pitch=0.0, yaw=0.0, roll=0.0):
    """Yaw about Y, then pitch about X, then roll about Z, all in the bone's local frame."""
    return qmul(qmul(qaxis(1, yaw), qaxis(0, pitch)), qaxis(2, roll))


def qslerp(a, b, u):
    d = float(np.dot(a, b))
    if d < 0:
        b, d = -b, -d
    if d > .9995:
        q = a + (b - a) * u
        return q / np.linalg.norm(q)
    th = math.acos(d)
    return (math.sin((1 - u) * th) * a + math.sin(u * th) * b) / math.sin(th)


def qmat(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def sample_track(times, values, t, rotation):
    if t <= times[0]:
        return values[0].copy()
    if t >= times[-1]:
        return values[-1].copy()
    i = int(np.searchsorted(times, t) - 1)
    u = (t - times[i]) / (times[i + 1] - times[i])
    if rotation:
        return qslerp(values[i], values[i + 1], u)
    return values[i] + (values[i + 1] - values[i]) * u


class Rig:
    """Forward kinematics and linear-blend skinning for the Allosaurus GLB."""

    def __init__(self, glb):
        self.glb = glb
        doc = glb.doc
        self.names = [n['name'] for n in doc['nodes']]
        self.parent = {}
        for i, n in enumerate(doc['nodes']):
            for c in n.get('children', []):
                self.parent[c] = i
        self.rest_t = {i: np.array(n.get('translation', [0, 0, 0]), float) for i, n in enumerate(doc['nodes'])}
        self.rest_r = {i: np.array(n.get('rotation', [0, 0, 0, 1]), float) for i, n in enumerate(doc['nodes'])}
        skin = doc['skins'][0]
        self.joints = skin['joints']
        self.ibm = glb.accessor(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
        mesh_node = next(n for n in doc['nodes'] if 'skin' in n)
        prim = doc['meshes'][mesh_node['mesh']]['primitives'][0]
        self.positions = glb.accessor(prim['attributes']['POSITION'])
        self.joint_ids = glb.accessor(prim['attributes']['JOINTS_0']).astype(int)
        self.weights = glb.accessor(prim['attributes']['WEIGHTS_0'])
        order, seen = [], set()

        def visit(i):
            if i in seen:
                return
            if i in self.parent:
                visit(self.parent[i])
            seen.add(i)
            order.append(i)
        for i in range(len(doc['nodes'])):
            visit(i)
        self.order = order

    def world(self, local):
        """local: {node index: (translation, rotation)} overrides. Returns 4x4 world matrices."""
        out = {}
        for i in self.order:
            t, r = local.get(i, (self.rest_t[i], self.rest_r[i]))
            m = np.eye(4)
            m[:3, :3] = qmat(r)
            m[:3, 3] = t
            out[i] = out[self.parent[i]] @ m if i in self.parent else m
        return out

    def pose_at(self, tracks, t):
        local = {}
        for name, paths in tracks.items():
            i = self.names.index(name)
            tr, rot = self.rest_t[i], self.rest_r[i]
            if 'translation' in paths:
                tr = sample_track(*paths['translation'], t, False)
            if 'rotation' in paths:
                rot = sample_track(*paths['rotation'], t, True)
            local[i] = (tr, rot)
        return local

    def skin(self, world):
        mats = np.stack([world[j] @ self.ibm[k] for k, j in enumerate(self.joints)])
        p = np.c_[self.positions, np.ones(len(self.positions))]
        out = np.zeros((len(p), 3))
        for k in range(4):
            out += self.weights[:, k:k + 1] * np.einsum('nij,nj->ni', mats[self.joint_ids[:, k]], p)[:, :3]
        return out


def write_glb(glb, animations, path):
    """Replace every animation with `animations` and keep all other bytes as they were.

    animations: [(name, {node name: {path: (times, values)}})]. Mesh, skin, image and
    node data are copied byte for byte; only accessors and views read by animations change.
    """
    doc = json.loads(json.dumps(glb.doc))
    anim_acc = {s[k] for a in doc['animations'] for s in a['samplers'] for k in ('input', 'output')}
    keep_acc = [i for i in range(len(doc['accessors'])) if i not in anim_acc]
    used_views = {doc['accessors'][i]['bufferView'] for i in keep_acc}
    used_views |= {img['bufferView'] for img in doc.get('images', []) if 'bufferView' in img}
    keep_views = sorted(used_views)
    view_map = {old: new for new, old in enumerate(keep_views)}
    acc_map = {old: new for new, old in enumerate(keep_acc)}

    binary = bytearray()
    views = []
    for old in keep_views:
        view = dict(doc['bufferViews'][old])
        chunk = glb.view_bytes(old)
        binary.extend(b'\0' * (-len(binary) % 16))
        view['byteOffset'] = len(binary)
        binary.extend(chunk)
        views.append(view)
    accessors = []
    for old in keep_acc:
        acc = dict(doc['accessors'][old])
        acc['bufferView'] = view_map[acc['bufferView']]
        accessors.append(acc)
    for img in doc.get('images', []):
        if 'bufferView' in img:
            img['bufferView'] = view_map[img['bufferView']]
    for mesh in doc['meshes']:
        for prim in mesh['primitives']:
            prim['attributes'] = {k: acc_map[v] for k, v in prim['attributes'].items()}
            if 'indices' in prim:
                prim['indices'] = acc_map[prim['indices']]
            for target in prim.get('targets', []):
                for k in target:
                    target[k] = acc_map[target[k]]
    for skin in doc.get('skins', []):
        if 'inverseBindMatrices' in skin:
            skin['inverseBindMatrices'] = acc_map[skin['inverseBindMatrices']]

    def add(values, kind):
        arr = np.asarray(values, np.float32).reshape(len(values), -1)
        binary.extend(b'\0' * (-len(binary) % 4))
        views.append({'buffer': 0, 'byteOffset': len(binary), 'byteLength': arr.nbytes})
        binary.extend(arr.tobytes())
        entry = {'bufferView': len(views) - 1, 'componentType': 5126, 'count': len(arr), 'type': kind}
        if kind == 'SCALAR':
            entry.update(min=[float(arr.min())], max=[float(arr.max())])
        accessors.append(entry)
        return len(accessors) - 1

    nodes = {n['name']: i for i, n in enumerate(doc['nodes'])}
    doc['animations'] = []
    for name, tracks in animations:
        clip = {'name': name, 'samplers': [], 'channels': []}
        time_cache = {}
        for node, paths in tracks.items():
            for path_name, (times, values) in paths.items():
                key = tuple(np.round(times, 6))
                if key not in time_cache:
                    time_cache[key] = add([[t] for t in times], 'SCALAR')
                out = add(values, 'VEC4' if path_name == 'rotation' else 'VEC3')
                clip['samplers'].append({'input': time_cache[key], 'output': out, 'interpolation': 'LINEAR'})
                clip['channels'].append({'sampler': len(clip['samplers']) - 1,
                                         'target': {'node': nodes[node], 'path': path_name}})
        doc['animations'].append(clip)

    binary.extend(b'\0' * (-len(binary) % 4))
    doc['bufferViews'] = views
    doc['accessors'] = accessors
    doc['buffers'][0]['byteLength'] = len(binary)
    meta = json.dumps(doc, separators=(',', ':')).encode()
    meta += b' ' * (-len(meta) % 4)
    header = struct.pack('<4sIII4s', b'glTF', 2, 28 + len(meta) + len(binary), len(meta), b'JSON')
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Path(path).write_bytes(header + meta + struct.pack('<I4s', len(binary), b'BIN\0') + bytes(binary))
