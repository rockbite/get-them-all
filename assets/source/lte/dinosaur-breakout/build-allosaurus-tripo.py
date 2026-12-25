"""Package the chubby Allosaurus (build-allosaurus-tripo-model.py) as the game GLB with its four clips.

    "<Blender>/5.2/python/bin/python.exe" assets/source/lte/dinosaur-breakout/build-allosaurus-tripo.py <model dir> <output.glb>

Needs Python 3 and NumPy. The node names, the MouthGrip socket and the material settings match
v21, so DinosaurArt loads it unchanged. The dinosaur only bites now, so there is no Kick clip.

The clips reuse the curves, hip-led body and leg IK of build-allosaurus-lively.py. The new body
has its own gait: feet follow procedural paths and are re-solved every frame. Game timing is kept:
  Walk 2.833 s  left foot plants at 0, right at the half; planted feet slide back at exactly walkSpeed.
  Idle 3.0 s    feet drawn in under the body so the dinosaur stays inside the transport cage.
  Bite 1.55 s   MouthGrip reaches the rider where v21 caught them (.64 s); jaws stay shut until 1.18 s.
  Escape 1.2 s  crouched inside the cage until the gate opens at .43 s; ends in the rest pose.
"""
import importlib.util
import json
import math
import struct
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from allosaurus_rig import Glb, Rig, qaxis, qeuler, write_glb  # noqa: E402

spec = importlib.util.spec_from_file_location('lively', HERE / 'build-allosaurus-lively.py')
lively = importlib.util.module_from_spec(spec)
spec.loader.exec_module(lively)
Curve, Body, ChainIK, LEGS = lively.Curve, lively.Body, lively.ChainIK, lively.LEGS
add, add_tail, drag, lagged, window, smooth, zero = (lively.add, lively.add_tail, lively.drag, lively.lagged,
                                                     lively.window, lively.smooth, lively.zero)

STEP = 34 / 24                 # DinosaurEncounter.stepInterval
SPEED = 1.07 / STEP            # DinosaurEncounter.walkSpeed
CATCH, RELEASE = .64, 1.18     # DinosaurArt.biteCatch, biteRelease
V21_CATCH_GRIP = (0.01, .942, 1.952)  # where v21's jaws met the rider at the catch
SHUT = -9.0                    # jaw angle that closes the modelled open mouth


# ---------------------------------------------------------------- the GLB

def base_glb(model_dir, path):
    m = np.load(Path(model_dir) / 'model.npz')
    names = [str(n) for n in m['names']]
    parents = [str(p) for p in m['parents']]
    world = m['joints']
    # One glTF vertex per distinct (position, normal, uv) corner.
    corners = m['tri_loops']
    vert = m['loop_vert'][corners]
    normal = m['loop_normal'][corners]
    uv = m['uv'][corners]
    key = np.c_[vert, np.round(normal, 4), np.round(uv, 5)]
    _, first, index = np.unique(key, axis=0, return_index=True, return_inverse=True)
    vert, normal, uv = vert[first], normal[first], uv[first]
    normal /= np.linalg.norm(normal, axis=1, keepdims=True)
    pos = m['positions'][vert].astype(np.float32)
    uv = np.c_[uv[:, 0], 1 - uv[:, 1]].astype(np.float32)
    joints = m['joint_index'][vert].astype(np.uint8)
    weights = m['joint_weight'][vert].astype(np.float32)
    indices = index.reshape(-1).astype(np.uint16 if len(pos) < 65536 else np.uint32)

    binary = bytearray()
    views, accessors = [], []

    def view(data, target=None):
        binary.extend(b'\0' * (-len(binary) % 16))
        v = {'buffer': 0, 'byteOffset': len(binary), 'byteLength': len(data)}
        if target:
            v['target'] = target
        binary.extend(data)
        views.append(v)
        return len(views) - 1

    def accessor(arr, kind, ctype, target=None, bounds=False):
        entry = {'bufferView': view(arr.tobytes(), target), 'componentType': ctype, 'count': len(arr), 'type': kind}
        if bounds:
            entry.update(min=arr.min(0).tolist(), max=arr.max(0).tolist())
        accessors.append(entry)
        return len(accessors) - 1

    images = []
    for name in ('paint.jpg', 'normals.jpg'):
        images.append({'name': name, 'bufferView': view((Path(model_dir) / name).read_bytes()), 'mimeType': 'image/jpeg'})
    attrs = {
        'POSITION': accessor(pos, 'VEC3', 5126, 34962, True),
        'NORMAL': accessor(normal.astype(np.float32), 'VEC3', 5126, 34962),
        'TEXCOORD_0': accessor(uv, 'VEC2', 5126, 34962),
        'TEXCOORD_1': accessor(uv.copy(), 'VEC2', 5126, 34962),
        'JOINTS_0': accessor(joints, 'VEC4', 5121, 34962),
        'WEIGHTS_0': accessor(weights, 'VEC4', 5126, 34962),
    }
    tri = accessor(indices, 'SCALAR', 5123 if indices.dtype == np.uint16 else 5125, 34963)
    ibm = np.zeros((len(names), 4, 4), np.float32)
    for k in range(len(names)):
        ibm[k] = np.eye(4)
        ibm[k][:3, 3] = -world[k]
    ibm_acc = accessor(ibm.transpose(0, 2, 1).reshape(len(names), 16).copy(), 'MAT4', 5126)

    nodes = []
    for k, name in enumerate(names):
        p = names.index(parents[k]) if parents[k] else None
        t = world[k] - (world[p] if p is not None else 0)
        nodes.append({'name': name, 'translation': [float(x) for x in t]})
    for k, p in enumerate(parents):
        if p:
            nodes[names.index(p)].setdefault('children', []).append(k)
    jaw = names.index('Jaw')
    nodes.append({'name': 'MouthGrip', 'translation': [float(x) for x in m['grip'] - world[jaw]]})
    nodes[jaw].setdefault('children', []).append(len(nodes) - 1)
    nodes.append({'name': 'Allosaurus skin', 'mesh': 0, 'skin': 0})
    doc = {
        'asset': {'version': '2.0', 'generator': 'build-allosaurus-tripo.py'},
        'extensionsUsed': ['KHR_materials_specular'],
        'scene': 0, 'scenes': [{'nodes': [names.index('Root'), len(nodes) - 1]}],
        'nodes': nodes,
        'skins': [{'joints': list(range(len(names))), 'inverseBindMatrices': ibm_acc, 'skeleton': names.index('Root')}],
        'meshes': [{'name': 'Allosaurus skin', 'primitives': [{'attributes': attrs, 'indices': tri, 'material': 0}]}],
        'materials': [{
            'name': 'Fern and sage painted clay',
            'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'roughnessFactor': .91, 'metallicFactor': 0},
            'normalTexture': {'index': 1, 'scale': .7, 'texCoord': 1},
            'extensions': {'KHR_materials_specular': {'specularFactor': .48}},
        }],
        'textures': [{'source': 0}, {'source': 1}],
        'images': images,
        'animations': [],
        'bufferViews': views, 'accessors': accessors, 'buffers': [{'byteLength': 0}],
    }
    binary.extend(b'\0' * (-len(binary) % 4))
    doc['buffers'][0]['byteLength'] = len(binary)
    meta = json.dumps(doc, separators=(',', ':')).encode()
    meta += b' ' * (-len(meta) % 4)
    header = struct.pack('<4sIII4s', b'glTF', 2, 28 + len(meta) + len(binary), len(meta), b'JSON')
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Path(path).write_bytes(header + meta + struct.pack('<I4s', len(binary), b'BIN\0') + bytes(binary))
    print('base', len(pos), 'vertices,', len(indices) // 3, 'triangles')


# ---------------------------------------------------------------- helpers

def foot_rest(rig):
    w = rig.world({})
    return {side: w[rig.names.index(LEGS[side][-1])] for side in LEGS}


def planted(rig, x=.42, dz=0.0):
    """Both feet flat under the body, drawn in to +-x."""
    rest = foot_rest(rig)
    out = {}
    for side, m in rest.items():
        m = m.copy()
        m[0, 3] = math.copysign(x, m[0, 3])
        m[2, 3] += dz
        out[side] = m
    return lambda t: out


def foot(x, y, z, pitch=0.0, yaw=0.0):
    m = np.eye(4)
    from allosaurus_rig import qmat
    m[:3, :3] = qmat(qeuler(pitch, yaw, 0))
    m[:3, 3] = (x, y, z)
    return m


def hermite(p0, p1, m0, m1, u):
    h00, h10 = 2 * u ** 3 - 3 * u ** 2 + 1, u ** 3 - 2 * u ** 2 + u
    h01, h11 = -2 * u ** 3 + 3 * u ** 2, u ** 3 - u ** 2
    return h00 * p0 + h10 * m0 + h01 * p1 + h11 * m1


# ---------------------------------------------------------------- clips

def walk(rig):
    L = 2 * STEP
    tau = 2 * math.pi
    ph = lambda t: (t % L) / L  # left foot plants at 0, right at .5
    rest = foot_rest(rig)
    stance = .52 * L
    stride = SPEED * stance     # how far a planted foot slides back under the hips
    swing = L - stance
    centre = rest['L'][2, 3] - .02
    width = .42
    lift = .19

    def foot_path(side, t):
        u = (t - (0 if side == 'L' else L / 2)) % L
        x = math.copysign(width, rest[side][0, 3])
        front, back = centre + stride / 2, centre - stride / 2
        if u < stance:
            return foot(x, rest[side][1, 3], front - SPEED * u)
        s = (u - stance) / swing
        # Leave and meet the ground at ground speed, so the foot never skids.
        z = hermite(back, front, -SPEED * swing, -SPEED * swing, s)
        y = rest[side][1, 3] + lift * math.sin(math.pi * s) ** 1.4
        pitch = 26 * math.sin(math.pi * min(1, s / .7)) ** 2 - 12 * window(s, .62, 1.0, .2)
        x += math.copysign(.03, x) * math.sin(math.pi * s) ** 2  # a little waddle out on the swing
        return foot(x, y, z, pitch)

    feet = lambda t: {side: foot_path(side, t) for side in LEGS}

    # Hips: a heavy two-beat bob, low just after each plant; sway over the planted foot; twist with the stride.
    hip_pitch = lambda t: 3 + 3.2 * math.cos(2 * tau * (ph(t) - .08))
    hip_yaw = lambda t: -9 * math.cos(tau * (ph(t) - .02))
    hip_roll = lambda t: -7 * math.sin(tau * (ph(t) - .06))
    sink = lambda t: (math.copysign(.05, 1) * math.sin(tau * (ph(t) - .06)),
                      -.075 * (1 + math.cos(2 * tau * (ph(t) - .07))) / 2, 0)
    spine_pitch = lambda t: 2.4 * math.cos(2 * tau * (ph(t) - .16))
    spine_yaw = lambda t: 6 * math.cos(tau * (ph(t) - .08))
    spine_roll = lambda t: 3.5 * math.sin(tau * (ph(t) - .14))
    scan = Curve([(0, 0), (.16 * L, 0, 'out'), (.24 * L, 12), (.40 * L, 10), (.48 * L, 0), (.62 * L, 0, 'out'),
                  (.70 * L, -11), (.86 * L, -9), (.94 * L, 0), (L, 0)], loop=L)
    body_pitch = add(hip_pitch, spine_pitch)
    body_yaw = add(hip_yaw, spine_yaw)
    neck_pitch = lambda t: 4 - .7 * body_pitch(t - .05) + 1.2 * math.cos(2 * tau * (ph(t) - .22))
    head_pitch = lagged(lambda t: -1 - 1.6 * math.cos(2 * tau * (ph(t) - .18)), .06, L)
    neck_yaw = lambda t: -.55 * body_yaw(t - .04) + .35 * scan(t)
    head_yaw = lagged(lambda t: -.25 * body_yaw(t) + .65 * scan(t), .05, L)
    neck_roll = lambda t: -.6 * (hip_roll(t) + spine_roll(t))
    chomp = lambda t: SHUT + 4 + 5 * max(0, math.sin(2 * tau * (ph(t) - .02))) ** 6
    arm_l = lambda t: 22 * math.cos(tau * ph(t))
    arm_r = lambda t: -22 * math.cos(tau * ph(t))
    fore_l = lagged(lambda t: -8 - 14 * math.cos(tau * ph(t)), .07, L)
    fore_r = lagged(lambda t: -8 + 14 * math.cos(tau * ph(t)), .07, L)
    tail_pitch = add(lambda t: 2.4 * math.cos(2 * tau * (ph(t) - .2)), drag(hip_pitch, .08, .4, L))
    tail_yaw = add(lambda t: 5 * math.sin(tau * ph(t) + .4), drag(hip_yaw, .1, .6, L))
    bones = {
        'Spine': (spine_pitch, spine_yaw, spine_roll),
        'Neck': (neck_pitch, neck_yaw, neck_roll),
        'Head': (head_pitch, head_yaw, zero),
        'Jaw': (chomp, zero, zero),
        'ArmL': (arm_l, zero, zero), 'ArmR': (arm_r, zero, zero),
        'ForearmL': (fore_l, zero, zero), 'ForearmR': (fore_r, zero, zero),
    }
    add_tail(bones, tail_pitch, tail_yaw, loop=L)
    # Key each footfall and lift-off exactly, so no baked frame straddles a contact.
    return Body(rig, L, bones, hips=(hip_pitch, hip_yaw, hip_roll), hip_offset=sink, feet=feet,
                extra_times=(STEP, stance, stance - L / 2)).bake()


def idle(rig):
    L = 3.0
    breath = lambda t: math.sin(2 * math.pi * t / 1.5)
    # Sulk and breathe, a big huff (.45-.95), look left and right (1.05-1.8), snap at the gate (1.92-2.2).
    hip_pitch = Curve([(0, 0), (.45, -3.5), (.70, 4.5, 'out'), (.95, 2), (1.10, 1), (1.80, 1), (1.92, -1.5, 'in'),
                       (2.08, 3.5, 'out'), (2.22, -1.5), (2.55, .8), (3.0, 0)], loop=L)
    hip_roll = lambda t: -3.6 * math.sin(2 * math.pi * t / L)
    look = Curve([(0, 0), (.95, 0, 'out'), (1.05, 20), (1.40, 22, 'out'), (1.50, -20), (1.80, -22, 'in'),
                  (1.92, 0), (3.0, 0)], loop=L)
    hip_yaw = lambda t: 3 * math.sin(2 * math.pi * t / L + 1) + .18 * look(t - .06)
    sag = Curve([(0, 0), (.45, .0), (.70, -.06, 'out'), (.95, -.03), (1.10, -.015), (1.90, -.02, 'in'),
                 (2.08, -.05, 'out'), (2.22, -.01), (3.0, 0)], loop=L)
    spine = Curve([(0, 0), (.45, -4.5), (.70, 4, 'out'), (.95, 1.5), (1.05, 2.5), (1.80, 2), (1.92, 4, 'in'),
                   (2.08, 6, 'out'), (2.22, -2.5), (2.60, 1.0), (3.0, 0)], loop=L)
    neck = Curve([(0, 0), (.45, -4), (.70, 7, 'out'), (.95, 4), (1.05, 6, 'out'), (1.40, 5.5), (1.50, 5.5),
                  (1.80, 5), (1.92, 3, 'in'), (2.08, 5, 'out'), (2.16, -8), (2.32, -4), (2.60, 3), (3.0, 0)], loop=L)
    head = Curve([(0, 0), (.45, -2), (.70, 5, 'out'), (.95, 2), (1.05, 2), (1.80, 2), (1.92, -2, 'in'),
                  (2.08, -3, 'out'), (2.16, -7), (2.32, -3), (2.60, 2), (3.0, 0)], loop=L)
    shake = lambda t: 7 * math.sin(2 * math.pi * 7 * t) * window(t, .72, .95, .05) \
        + 5 * math.sin(2 * math.pi * 8 * t) * window(t, 2.18, 2.42, .05)
    jaw = Curve([(0, SHUT + 3), (.45, SHUT + 6), (.62, SHUT + 7, 'out'), (.70, 20), (.82, SHUT + 5), (1.0, SHUT + 3),
                 (2.06, SHUT + 3, 'out'), (2.14, 16), (2.30, SHUT + 2), (3.0, SHUT + 3)], loop=L)
    thrust = Curve([(0, 0), (1.92, 0, 'in'), (2.08, .06, 'out'), (2.16, -.03), (2.32, 0), (3.0, 0)], loop=L)
    fidget = lambda t: 9 * math.sin(2 * math.pi * 3.2 * t) * window(t, 1.0, 1.85, .12)
    arm = Curve([(0, 0), (.45, 5), (.70, -8, 'out'), (1.0, -2), (2.06, -2, 'out'), (2.16, 12), (2.40, 0), (3.0, 0)],
                loop=L)
    tail_p = add(Curve([(0, 0), (.6, 1.5), (.75, -2), (1.4, 0), (2.12, 0, 'out'), (2.20, 4), (2.34, -1.5),
                        (2.52, .8), (3.0, 0)], loop=L), drag(hip_pitch, .08, .5, L))
    tail_y = add(lambda t: 1.5 * math.sin(2 * math.pi * t / L) + 1.2 * math.sin(2 * math.pi * 3 * t / L),
                 drag(hip_yaw, .1, .6, L))
    bones = {
        'Spine': (lambda t: spine(t) + 2.6 * breath(t), lambda t: -.12 * look(t - .02), lambda t: -.5 * hip_roll(t - .08)),
        'Neck': (lambda t: neck(t) - .8 * breath(t - .1), lambda t: .32 * look(t) + .4 * shake(t), zero),
        'Head': (head, lagged(lambda t: .6 * look(t) + .6 * shake(t), .04, L), zero),
        'Jaw': (jaw, zero, zero),
        'ArmL': (lambda t: arm(t) + 2 * breath(t - .1), zero, zero),
        'ArmR': (lambda t: arm(t) + 2 * breath(t - .1), zero, zero),
        'ForearmL': (lambda t: -arm(t - .05) + fidget(t), zero, zero),
        'ForearmR': (lambda t: -arm(t - .05) - fidget(t - .08), zero, zero),
    }
    add_tail(bones, tail_p, tail_y, loop=L, gain=(.8, .9, 1.0, 1.1, 1.2))
    return Body(rig, L, bones, hips=(lambda t: hip_pitch(t) + 1.4 * breath(t), hip_yaw, hip_roll),
                hip_offset=lambda t: (0, sag(t) - .02 * (1 - breath(t)), 0),
                translations={'Neck': lambda t: (0, .2 * thrust(t), thrust(t))}, feet=planted(rig)).bake()


def bite(rig):
    L = 1.55
    C = CATCH
    # Rear back with the mouth wide, throw the whole body down and forward onto the rider, shake them,
    # rear up to toss them over the shoulder.
    hip_pitch = Curve([(0, 0), (.10, -4, 'out'), (.34, -12), (.46, -13, 'in'), (C, 16, 'out'), (.69, 18),
                       (.78, 13), (.98, 9), (1.06, 11, 'out'), (1.18, -12), (1.26, -13.5), (1.42, 3), (1.55, 0)])
    lunge = Curve([(0, 0), (.34, -.08), (.46, -.09, 'in'), (C, .26, 'out'), (.70, .30), (.84, .22),
                   (1.06, .16, 'out'), (1.18, -.04), (1.36, .01), (1.55, 0)])
    dip = Curve([(0, 0), (.34, .01), (.46, .012, 'in'), (C, -.10, 'out'), (.70, -.12), (.84, -.07),
                 (1.06, -.05, 'out'), (1.18, .01), (1.36, -.02), (1.55, 0)])
    wriggle = lambda t: math.sin(2 * math.pi * 7.5 * t) * window(t, .74, 1.04, .05)
    hip_yaw = lambda t: 5 * wriggle(t)
    hip_roll = lambda t: -3.5 * wriggle(t - .03)
    spine = Curve([(0, 0), (.10, -3, 'out'), (.34, -8), (.46, -9, 'in'), (C, 13, 'out'), (.69, 15), (.78, 11),
                   (.98, 9), (1.06, 9, 'out'), (1.18, -10), (1.25, -11), (1.40, 2), (1.55, 0)])
    neck = Curve([(0, 0), (.10, -8, 'out'), (.34, -16), (.46, -18, 'in'), (C, 5, 'out'), (.69, 8), (.76, 2),
                  (.98, -4), (1.06, -1, 'out'), (1.18, -16), (1.25, -18), (1.40, 4), (1.55, 0)])
    head = Curve([(0, 0), (.14, -3, 'out'), (.38, -8), (.46, -9, 'in'), (C, -22, 'out'), (.70, -20), (.78, -24),
                  (1.0, -24), (1.08, -18, 'out'), (1.20, -10), (1.27, -12), (1.42, 3), (1.55, 0)])
    jaw = Curve([(0, SHUT + 3), (.10, 6, 'out'), (.34, 30), (.56, 34, 'in'), (C, SHUT, 'hold'), (RELEASE, SHUT, 'out'),
                 (1.24, 26), (1.36, 6), (1.55, SHUT + 3)])
    arm = Curve([(0, 0), (.12, 6, 'out'), (.36, 15), (.46, 16, 'in'), (C, -16, 'out'), (.72, -22), (1.0, -18),
                 (1.10, -8, 'out'), (1.22, 16), (1.38, -3), (1.55, 0)])
    fore = Curve([(0, 0), (.16, -6, 'out'), (.40, -16), (.50, -17, 'in'), (C, 16, 'out'), (.74, 22), (1.0, 18),
                  (1.12, 6, 'out'), (1.26, -14), (1.42, 2), (1.55, 0)])
    toss_y = Curve([(0, 0), (1.07, 0), (1.12, .02), (1.18, .08), (1.22, .09), (1.34, .03), (1.55, 0)])
    tail_p = add(Curve([(0, 0), (.38, -3), (.48, -3.5, 'in'), (C, 6, 'out'), (.74, 9), (1.0, 3), (1.18, -5),
                        (1.30, 4), (1.44, -1), (1.55, 0)]), drag(hip_pitch, .08, .45))
    tail_y = add(lambda t: -7 * wriggle(t - .06), drag(hip_yaw, .08, .5))
    bones = {
        'Spine': (spine, lambda t: -1.5 * wriggle(t - .02), lambda t: 1.5 * wriggle(t - .05)),
        'Neck': (neck, lambda t: -2 * wriggle(t - .02), zero),
        'Head': (head, lambda t: 6 * wriggle(t - .04), zero),
        'Jaw': (jaw, zero, zero),
        'ArmL': (arm, zero, zero), 'ArmR': (lagged(arm, .02), zero, zero),
        'ForearmL': (fore, zero, zero), 'ForearmR': (lagged(fore, .03), zero, zero),
    }
    add_tail(bones, tail_p, tail_y)
    translations = {'Neck': lambda t: (0, toss_y(t), 0)}
    feet = planted(rig, x=.44, dz=.06)
    body = Body(rig, L, bones, hips=(hip_pitch, hip_yaw, hip_roll), hip_offset=lambda t: (0, dip(t), lunge(t)),
                translations=translations, feet=feet, extra_times=(C, RELEASE))

    # The rider is caught at MouthGrip. Put the grip exactly where v21 had it at the catch by
    # pitching the spine, neck and head, then blend that correction in and out around the contact.
    grip = rig.names.index('MouthGrip')
    target = np.eye(4)
    target[:3, 3] = V21_CATCH_GRIP
    ik = ChainIK(rig, ['Spine', 'Neck', 'Head', 'Jaw'], [('rot', 'Spine', 0), ('rot', 'Neck', 0), ('rot', 'Head', 0)],
                 'MouthGrip')
    local = body.local(C)
    root = rig.names.index('Root')
    local[root] = (rig.rest_t[root] + [0, dip(C), lunge(C)], qeuler(hip_pitch(C), 0, 0))
    fix = position_ik(ik, local, target[:3, 3])
    w = rig.world(ik.apply(local, fix))[grip][:3, 3]
    print('bite catch correction', np.round(fix, 1), 'grip', np.round(w, 3))
    bump = lambda t: smooth(min(1, max(0, (t - .46) / (C - .46)))) if t <= C else smooth(max(0, (.86 - t) / .22))
    for k, name in enumerate(('Spine', 'Neck', 'Head')):
        p, y, r = bones[name][:3]
        bones[name] = (add(p, (lambda kk: lambda t: fix[kk] * bump(t))(k)), y, r)
    return body.bake()


def position_ik(ik, local, target, iterations=30):
    """Solve only the grip position (the generic solver also matches orientation)."""
    parent = ik.rig.world(local)[ik.parent]
    x = np.zeros(len(ik.vars))

    def residual(v):
        return np.r_[(ik.fk(parent, local, v)[:3, 3] - target) * 60, v * .05]
    for _ in range(iterations):
        r = residual(x)
        jac = np.empty((len(r), len(x)))
        for k in range(len(x)):
            d = np.zeros(len(x))
            d[k] = .05
            jac[:, k] = (residual(x + d) - r) / .05
        delta = np.linalg.lstsq(jac, -r, rcond=None)[0]
        x += delta
        if np.abs(delta).max() < 1e-3:
            break
    return x


def escape(rig):
    L = 1.2
    # Gate opens .12-.43 and the cage rolls off sideways from .40 (TransportCage.pose).
    # Crouch and rattle inside, burst up into a roar once the gate is open, shake it off, settle.
    rattle = lambda t, f=7.6: math.sin(2 * math.pi * f * t) * window(t, .10, .40, .05)
    roar_shake = lambda t: math.sin(2 * math.pi * 9 * t) * window(t, .56, .86, .05)
    shake_off = lambda t: math.sin(2 * math.pi * 6.5 * (t - .84)) * window(t, .84, 1.06, .04) * max(0, 1.06 - t) / .22
    hip_pitch = Curve([(0, 0), (.12, 8, 'out'), (.38, 10), (.42, 10, 'out'), (.56, -18), (.84, -15), (1.02, 4),
                       (1.10, -1.5), (1.2, 0)])
    crouch = Curve([(0, 0), (.12, -.10, 'out'), (.38, -.13), (.42, -.13, 'out'), (.54, .02), (.84, 0),
                    (1.0, -.05), (1.10, .0), (1.2, 0)])
    hip_roll = lambda t: 3 * rattle(t, 9.1) + 2 * roar_shake(t - .02) + 7 * shake_off(t)
    hip_yaw = lambda t: 2 * rattle(t, 6.3) - 4 * shake_off(t - .03)
    spine = Curve([(0, 0), (.12, 8, 'out'), (.38, 11), (.42, 11, 'out'), (.56, -12), (.84, -10), (1.02, 3),
                   (1.10, 4), (1.2, 0)])
    neck = Curve([(0, 0), (.12, 14, 'out'), (.38, 18), (.42, 18, 'out'), (.56, -22), (.84, -18), (1.02, 5),
                  (1.10, 6), (1.2, 0)])
    head = Curve([(0, 0), (.14, 8, 'out'), (.40, 11), (.44, 11, 'out'), (.58, -14), (.86, -11), (1.04, 3),
                  (1.12, 3.5), (1.2, 0)])
    jaw = Curve([(0, 0), (.30, SHUT, 'out'), (.42, SHUT, 'out'), (.56, 36), (.84, 32), (.96, 4), (1.2, 0)])
    arm = Curve([(0, 0), (.12, -28, 'out'), (.42, -30, 'out'), (.56, 28), (.84, 22), (1.0, -5), (1.2, 0)])
    fore = Curve([(0, 0), (.14, 10, 'out'), (.44, 12, 'out'), (.60, -26), (.86, -18), (1.04, 5), (1.2, 0)])
    tail_p = add(Curve([(0, 0), (.12, -9, 'out'), (.40, -11), (.44, -11, 'out'), (.60, 9), (.86, 6), (1.04, -2),
                        (1.14, 1), (1.2, 0)]), drag(hip_pitch, .07, .45))
    tail_y = add(lambda t: 9 * shake_off(t - .05), drag(hip_yaw, .06, .5))
    bones = {
        'Spine': (lambda t: spine(t) + 1.5 * rattle(t), lambda t: 2 * shake_off(t - .02),
                  lambda t: -4 * shake_off(t - .04)),
        'Neck': (lambda t: neck(t) + 2 * rattle(t, 8.3), lambda t: 4 * roar_shake(t), zero),
        'Head': (head, lambda t: 5 * roar_shake(t - .02) - 8 * shake_off(t - .06), zero),
        'Jaw': (lambda t: jaw(t) + 3 * roar_shake(t), zero, zero),
        'ArmL': (arm, zero, zero), 'ArmR': (lagged(arm, .02), zero, zero),
        'ForearmL': (fore, zero, zero), 'ForearmR': (lagged(fore, .03), zero, zero),
    }
    add_tail(bones, tail_p, tail_y)
    # Feet start drawn in, as in Idle, and step back out to the walking stance once free.
    cage, free = planted(rig)(0), planted(rig, x=.42)(0)
    feet = lambda t: cage if t < .6 else {s: cage[s] + (free[s] - cage[s]) * smooth(min(1, (t - .6) / .3)) for s in LEGS}
    return Body(rig, L, bones, hips=(hip_pitch, hip_yaw, hip_roll), hip_offset=lambda t: (0, crouch(t), 0),
                feet=feet).bake()


def build(model_dir, output):
    base = Path(output).with_name('allosaurus-tripo-base.glb')
    base_glb(model_dir, base)
    glb = Glb(base)
    rig = Rig(glb)
    clips = [(n, fn(rig)) for n, fn in [('Walk', walk), ('Idle', idle), ('Bite', bite), ('Escape', escape)]]
    write_glb(glb, clips, output)
    return clips


if __name__ == '__main__':
    build(Path(sys.argv[1]), Path(sys.argv[2]))
    print('Wrote', sys.argv[2])
