"""Check the chubby Allosaurus GLB against the game's contacts, cage and timing. Needs NumPy.

    "<Blender>/5.2/python/bin/python.exe" assets/source/lte/dinosaur-breakout/check-allosaurus-tripo.py <allosaurus.glb>
"""
import math
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from allosaurus_rig import Glb, Rig  # noqa: E402

# Transport cage interior (cage.glb Body, see TransportCage.ts), with a small margin.
CAGE = {'x': .80, 'top': 2.48, 'back': -2.30, 'front': 2.38}
LENGTHS = {'Walk': 2 * 34 / 24, 'Idle': 3.0, 'Bite': 1.55, 'Escape': 1.2}
JOINTS = ['Root', 'Spine', 'Neck', 'Head', 'Jaw', 'ArmL', 'ForearmL', 'HandL', 'ArmR', 'ForearmR', 'HandR',
          'Tail1', 'Tail2', 'Tail3', 'Tail4', 'Tail5', 'ThighL', 'KneeL', 'CalfL', 'FootL',
          'ThighR', 'KneeR', 'CalfR', 'FootR']
failures = []


def check(ok, message):
    print(('  ok   ' if ok else '  FAIL ') + message)
    if not ok:
        failures.append(message)


def main(path):
    glb = Glb(path)
    rig = Rig(glb)
    names = rig.names
    doc = glb.doc

    def pose(clip, t):
        world = rig.world(rig.pose_at(clip, t))
        return world, rig.skin(world)

    print('Model')
    tris = doc['accessors'][doc['meshes'][0]['primitives'][0]['indices']]['count'] // 3
    check(2600 <= tris <= 3000, f'{tris} triangles, the monster budget (2,880)')
    check(sorted(names[j] for j in doc['skins'][0]['joints']) == sorted(JOINTS), '24 v21 joints by name')
    check('MouthGrip' in names and names[rig.parent[names.index('MouthGrip')]] == 'Jaw', 'MouthGrip socket on Jaw')
    rest_ok = all(np.allclose(rig.rest_r[i], [0, 0, 0, 1]) for i in range(len(names)))
    check(rest_ok, 'every rest rotation is identity (X pitches, Y yaws, Z rolls)')
    mat = doc['materials'][0]
    check(mat['name'] == 'Fern and sage painted clay' and 'normalTexture' in mat, 'v21 material with paint and normals')
    attrs = doc['meshes'][0]['primitives'][0]['attributes']
    check({'TEXCOORD_0', 'TEXCOORD_1', 'JOINTS_0', 'WEIGHTS_0'} <= set(attrs), 'both UV sets and skin attributes')
    check(abs(rig.weights.sum(1) - 1).max() < 1e-4, 'skin weights sum to one')
    clips = sorted(a['name'] for a in doc['animations'])
    check(clips == sorted(LENGTHS), f'clips {clips} (no Kick: the dinosaur only bites)')
    for name, length in LENGTHS.items():
        check(abs(glb.duration(name) - length) < 1e-4, f'{name} length {glb.duration(name):.3f} s')

    grip, jaw = names.index('MouthGrip'), names.index('Jaw')
    foot = {s: names.index('Foot' + s) for s in 'LR'}

    print('Bite (DinosaurArt samples the catch at .64 s and the release at 1.18 s)')
    bite = glb.clip('Bite')
    g = rig.world(rig.pose_at(bite, .64))[grip][:3, 3]
    d = np.linalg.norm(g - [0.01, .942, 1.952])
    check(d < .02, f'MouthGrip at the catch {np.round(g, 3)} is where v21 met the rider ({d:.3f} away)')
    angles = [rig.pose_at(bite, t)[jaw][1] for t in np.arange(.64, 1.18 + 1e-9, 1 / 120)]
    spread = max(math.degrees(2 * math.acos(min(1, abs(float(np.dot(a, angles[0])))))) for a in angles)
    check(spread < .5, f'jaws stay shut from .64 to 1.18 s (moves {spread:.2f} deg)')
    r = rig.world(rig.pose_at(bite, 1.18))[grip][:3, 3]
    check(r[1] > 1.9, f'rider released high at 1.18 s {np.round(r, 3)}')

    print('Walk (the walk clock advances by distance at walkSpeed)')
    speed = 1.07 / (34 / 24)
    L = glb.duration('Walk')
    clip = glb.clip('Walk')
    ground = rig.world({})[foot['L']][1, 3]
    dt, step = 1 / 240, 1 / 60
    worst_z = worst_x = planted = 0.0
    for t in np.arange(0, L, dt):
        a = rig.world(rig.pose_at(clip, t))
        b = rig.world(rig.pose_at(clip, (t + step) % L))
        for s in 'LR':
            if max(a[foot[s]][1, 3], b[foot[s]][1, 3]) < ground + .001:  # touching the ground
                v = (b[foot[s]][:3, 3] - a[foot[s]][:3, 3]) / step
                worst_z = max(worst_z, abs(-v[2] - speed))
                worst_x = max(worst_x, abs(v[0]))
                planted += dt
    check(worst_z < .03 and worst_x < .03 and planted / L / 2 > .4,
          f'planted feet slide back at walkSpeed {speed:.3f} (worst {worst_z:.3f} forward, {worst_x:.3f} sideways; '
          f'each foot down {planted / L / 2:.0%} of the loop)')
    for t, s in ((0, 'L'), (L / 2, 'R')):
        y = rig.world(rig.pose_at(clip, t))[foot[s]][1, 3]
        check(abs(y - ground) < .003, f'foot {s} plants at {t:.3f} s')
    for name in ('Walk', 'Idle'):
        c = glb.clip(name)
        d = np.abs(pose(c, 0)[1] - pose(c, glb.duration(name))[1]).max()
        check(d < 1e-3, f'{name} loops seamlessly (end vs start {d:.5f})')

    print('Cage and floor')
    for name, end in (('Idle', None), ('Escape', .43)):
        c = glb.clip(name)
        stop = end if end else glb.duration(name)
        lo, hi = np.full(3, 9.0), np.full(3, -9.0)
        for t in np.arange(0, stop + 1e-9, 1 / 60):
            v = pose(c, t)[1]
            lo, hi = np.minimum(lo, v.min(0)), np.maximum(hi, v.max(0))
        inside = hi[0] < CAGE['x'] and lo[0] > -CAGE['x'] and hi[1] < CAGE['top'] \
            and lo[2] > CAGE['back'] and hi[2] < CAGE['front']
        check(inside, f'{name} {"until the gate opens " if end else ""}inside the cage: '
                      f'x {lo[0]:.2f}..{hi[0]:.2f}  top {hi[1]:.2f}  z {lo[2]:.2f}..{hi[2]:.2f}')
    for name in LENGTHS:
        c = glb.clip(name)
        floor = min(pose(c, t)[1][:, 1].min() for t in np.arange(0, glb.duration(name) + 1e-9, 1 / 60))
        check(floor > -.02, f'{name} stays above the floor (lowest {floor:.3f})')

    print('Grounded feet')
    for name in ('Idle', 'Bite'):
        c = glb.clip(name)
        start = rig.world(rig.pose_at(c, 0))
        drift = 0.0
        for t in np.arange(0, glb.duration(name) + 1e-9, 1 / 60):
            w = rig.world(rig.pose_at(c, t))
            for s in 'LR':
                drift = max(drift, np.linalg.norm(w[foot[s]][:3, 3] - start[foot[s]][:3, 3]))
        check(drift < .01, f'{name} feet stay planted (drift {drift:.4f})')

    print()
    print('All checks passed' if not failures else f'{len(failures)} check(s) failed')
    return 1 if failures else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1]))
