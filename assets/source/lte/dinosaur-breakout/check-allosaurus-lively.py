"""Check the lively Allosaurus clips against the v21 model and the game's timing. Needs NumPy.

    "<Blender>/5.2/python/bin/python.exe" assets/source/lte/dinosaur-breakout/check-allosaurus-lively.py [old.glb] [new.glb]
"""
import argparse
import hashlib
import math
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from allosaurus_rig import Glb, Rig  # noqa: E402

# Transport cage interior (cage.glb Body, see TransportCage.ts), with a small margin.
CAGE = {'x': .80, 'top': 2.48, 'back': -2.30, 'front': 2.38}
failures = []


def check(ok, message):
    print(('  ok   ' if ok else '  FAIL ') + message)
    if not ok:
        failures.append(message)


def static_hashes(glb):
    doc = glb.doc
    anim = {s[k] for a in doc['animations'] for s in a['samplers'] for k in ('input', 'output')}
    out = []
    for i, acc in enumerate(doc['accessors']):
        if i not in anim:
            out.append(hashlib.sha1(glb.accessor(i).tobytes()).hexdigest())
    for img in doc.get('images', []):
        out.append(hashlib.sha1(glb.view_bytes(img['bufferView'])).hexdigest())
    return out


def structure(glb):
    doc = glb.doc
    keys = ('nodes', 'meshes', 'skins', 'materials', 'textures', 'images', 'samplers', 'scenes')
    clean = {}
    for k in keys:
        items = []
        for item in doc.get(k, []):
            item = dict(item)
            for drop in ('bufferView', 'inverseBindMatrices'):
                item.pop(drop, None)
            if k == 'meshes':
                item = {'name': item.get('name'), 'n': len(item['primitives'])}
            items.append(item)
        clean[k] = items
    return clean


def rig_world(rig, clip, t):
    return rig.world(rig.pose_at(clip, t))


def pose(rig, clip, t):
    world = rig.world(rig.pose_at(clip, t))
    return world, rig.skin(world)


def main():
    root = Path(__file__).resolve().parents[4]
    parser = argparse.ArgumentParser()
    parser.add_argument('old', type=Path, nargs='?', default=root / 'backend/lte/skins/dinosaur-breakout/21/allosaurus.glb')
    parser.add_argument('new', type=Path, nargs='?', default=root / '.local-lte/dino-anim/allosaurus-lively.glb')
    args = parser.parse_args()
    old, new = Glb(args.old), Glb(args.new)
    ro, rn = Rig(old), Rig(new)
    names = rn.names

    print('Model')
    check(static_hashes(old) == static_hashes(new), 'mesh, skin and texture data identical')
    check(structure(old) == structure(new), 'nodes, materials and scene identical (incl. MouthGrip)')
    for name in ('Walk', 'Idle', 'Bite', 'Kick', 'Escape'):
        check(abs(old.duration(name) - new.duration(name)) < 1e-5,
              f'{name} length {new.duration(name):.3f} s unchanged')

    grip = names.index('MouthGrip')
    foot = {s: names.index('Foot' + s) for s in 'LR'}
    jaw = names.index('Jaw')

    def max_diff(name, t, bones=None):
        """Largest vertex move between v21 and the new clip, over vertices mostly driven by `bones`."""
        _, a = pose(ro, old.clip(name), t)
        _, b = pose(rn, new.clip(name), t)
        if bones is None:
            mask = np.ones(len(a), bool)
        else:  # vertices at least 98% weighted to these bones
            ids = [ro.joints.index(names.index(n)) for n in bones]
            mask = (ro.weights * np.isin(ro.joint_ids, ids)).sum(1) > .98
        return np.abs(a - b)[mask].max()

    head = ['Root', 'Spine', 'Neck', 'Head', 'Jaw']
    legs = ['Root'] + [n + s for n in ('Thigh', 'Knee', 'Calf', 'Foot') for s in 'LR']

    print('Contacts (DinosaurEncounter.attacks)')
    def same_pose(clip, t, node, label):
        a = rig_world(ro, old.clip(clip), t)[node]
        b = rig_world(rn, new.clip(clip), t)[node]
        dp = np.linalg.norm(a[:3, 3] - b[:3, 3])
        da = math.degrees(math.acos(min(1, (np.trace(a[:3, :3].T @ b[:3, :3]) - 1) / 2)))
        check(dp < .003 and da < .5, f'{label} matches v21 (position {dp:.4f}, angle {da:.2f} deg)')

    same_pose('Bite', .64, grip, 'MouthGrip at the .64 s catch')
    same_pose('Kick', .40, foot['L'], 'kicking foot at the .40 s contact')
    bite = new.clip('Bite')
    jaw_open = max(2 * math.degrees(math.asin(min(1, abs(rn.pose_at(bite, t)[jaw][1][0]))))
                   for t in np.arange(.64, 1.18 + 1e-9, 1 / 120))
    check(jaw_open < .5, f'jaws shut from .64 to 1.18 s (max {jaw_open:.2f} deg)')
    print('Walk (DinosaurEncounter moves the actor at walkSpeed while Walk plays at 1x)')
    speed = 1.07 / (34 / 24)
    L = new.duration('Walk')
    rest = rn.world({})
    for label, glb, rig in (('v21', old, ro), ('new', new, rn)):
        clip = glb.clip('Walk')
        dt, step = 1 / 240, 1 / 60  # speed over one baked frame, sampled four times per frame
        worst_z, worst_x, planted_time = 0.0, 0.0, 0.0
        for t in np.arange(0, L, dt):
            a = rig.world(rig.pose_at(clip, t))
            b = rig.world(rig.pose_at(clip, (t + step) % L))  # Walk loops
            for s in 'LR':
                if max(a[foot[s]][1, 3], b[foot[s]][1, 3]) < rest[foot[s]][1, 3] + .003:  # on the ground
                    v = (b[foot[s]][:3, 3] - a[foot[s]][:3, 3]) / step
                    worst_z = max(worst_z, abs(-v[2] - speed))
                    worst_x = max(worst_x, abs(v[0]))
                    planted_time += dt
        line = (f'{label}: planted feet move back at walkSpeed {speed:.3f} '
                f'(worst error {worst_z:.3f} forward, {worst_x:.3f} sideways units/s; feet down {planted_time / L / 2:.0%} of the loop each)')
        if label == 'v21':
            print('  info ' + line)
        else:
            check(worst_z < .03 and worst_x < .03 and planted_time / L / 2 > .4, line)
    for name in ('Walk', 'Idle'):
        clip = new.clip(name)
        d = np.abs(pose(rn, clip, 0)[1] - pose(rn, clip, new.duration(name))[1]).max()
        check(d < 1e-3, f'{name} loops seamlessly (end vs start {d:.5f})')

    print('Cage and floor')
    for name, end in (('Idle', None), ('Escape', .43)):
        clip = new.clip(name)
        stop = end if end else new.duration(name)
        lo, hi = np.full(3, 9.0), np.full(3, -9.0)
        for t in np.arange(0, stop + 1e-9, 1 / 60):
            v = pose(rn, clip, t)[1]
            lo, hi = np.minimum(lo, v.min(0)), np.maximum(hi, v.max(0))
        inside = hi[0] < CAGE['x'] and lo[0] > -CAGE['x'] and hi[1] < CAGE['top'] \
            and lo[2] > CAGE['back'] and hi[2] < CAGE['front']
        check(inside, f'{name} {"until gate opens " if end else ""}inside cage: '
                      f'x {lo[0]:.2f}..{hi[0]:.2f}  top {hi[1]:.2f}  z {lo[2]:.2f}..{hi[2]:.2f}')
    for name in ('Walk', 'Idle', 'Bite', 'Kick', 'Escape'):
        clip = new.clip(name)
        floor = min(pose(rn, clip, t)[1][:, 1].min() for t in np.arange(0, new.duration(name) + 1e-9, 1 / 60))
        check(floor > -.005, f'{name} stays above the floor (lowest {floor:.3f})')

    print('Grounded feet during attacks')
    for name, sides, until in (('Bite', 'LR', None), ('Escape', 'LR', None), ('Kick', 'R', None), ('Kick', 'L', (.70, .94))):
        clip = new.clip(name)
        rest = rn.world({})
        span = until or (0, new.duration(name))
        drift = 0.0
        for t in np.arange(span[0], span[1] + 1e-9, 1 / 60):
            w = rn.world(rn.pose_at(clip, t))
            for s in sides:
                drift = max(drift, np.linalg.norm(w[foot[s]][:3, 3] - rest[foot[s]][:3, 3]))
        check(drift < .01, f'{name} foot {sides} stays planted {span[0]:.2f}-{span[1]:.2f} s (drift {drift:.4f})')

    print()
    print('All checks passed' if not failures else f'{len(failures)} check(s) failed')
    return 1 if failures else 0


if __name__ == '__main__':
    sys.exit(main())
