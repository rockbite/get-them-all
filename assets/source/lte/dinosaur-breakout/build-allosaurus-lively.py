"""Rebuild the five Allosaurus clips as livelier cartoon motion on the unchanged v21 model.

    "<Blender>/5.2/python/bin/python.exe" assets/source/lte/dinosaur-breakout/build-allosaurus-lively.py [source.glb] [output.glb]

Needs Python 3 and NumPy. The mesh, skin, textures, nodes and the MouthGrip socket are copied byte
for byte; only the animations change. Poses were blocked from Scenario reference clips (Gemini Omni
1.2 Flash, side view of this model), then polished: monotone auto-clamped curves, eased strikes,
explicit overshoot keys, 2-4 frame follow-through down the neck, arms and tail.

The hips (Root) carry the whole body: they pitch, roll, twist and sink, and the chest counters them.
Every foot keeps the path it had with level hips; the legs are re-solved each frame to stay on it.

Game-facing timing is preserved, see DinosaurEncounter.ts and DinosaurArt.ts:
  Walk 2.833 s  footfalls keep their timing; planted feet slide back at exactly walkSpeed (no gliding).
  Idle 3.0 s    stays inside the transport cage.
  Bite 1.55 s   MouthGrip is where v21 had it at the .64 s catch; jaws stay shut until the 1.18 s release.
  Kick .94 s    the kicking foot is where v21 had it at the .40 s contact.
  Escape 1.2 s  stays curled inside the cage until the gate opens at .43 s; ends in the rest pose.
"""
import argparse
import math
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from allosaurus_rig import Glb, Rig, qaxis, qeuler, qmat, qmul, sample_track, write_glb  # noqa: E402

FPS = 60
TAIL = ['Tail1', 'Tail2', 'Tail3', 'Tail4', 'Tail5']
LEGS = {'L': ['ThighL', 'KneeL', 'CalfL', 'FootL'], 'R': ['ThighR', 'KneeR', 'CalfR', 'FootR']}


# ---------------------------------------------------------------- curves

def ease_in(u, p=2.4):
    return u ** p


def ease_out(u, p=2.4):
    return 1 - (1 - u) ** p


def smooth(u):
    return u * u * (3 - 2 * u)


class Curve:
    """Keys (time, value[, shape]). The shape belongs to the segment that starts at the key.

    auto: monotone cubic (auto-clamped, never overshoots between keys; overshoot is keyed).
    in:   accelerates into the next key, for strikes that land on a contact.
    out:  bursts out of the key and eases into the next.
    hold: keeps the value, then jumps.
    """

    def __init__(self, keys, loop=None):
        self.t = np.array([k[0] for k in keys], float)
        self.v = np.array([k[1] for k in keys], float)
        self.shape = [k[2] if len(k) > 2 else 'auto' for k in keys]
        self.loop = loop
        n = len(self.t)
        m = np.zeros(n)
        for i in range(n):
            if loop and (i == 0 or i == n - 1):
                prev_t, prev_v = self.t[-2] - loop, self.v[-2]
                next_t, next_v = self.t[1] + loop, self.v[1]
            else:
                if i == 0 or i == n - 1:
                    continue
                prev_t, prev_v, next_t, next_v = self.t[i - 1], self.v[i - 1], self.t[i + 1], self.v[i + 1]
            cur_t = self.t[i] if not (loop and i == n - 1) else self.t[-1]
            d0 = (self.v[i] - prev_v) / (cur_t - prev_t)
            d1 = (next_v - self.v[i]) / (next_t - cur_t)
            m[i] = 0 if d0 * d1 <= 0 else 2 / (1 / d0 + 1 / d1)  # clamped harmonic mean
        self.m = m

    def __call__(self, t):
        if self.loop:
            t = t % self.loop
        if t <= self.t[0]:
            return self.v[0]
        if t >= self.t[-1]:
            return self.v[-1]
        i = int(np.searchsorted(self.t, t, 'right') - 1)
        t0, t1, v0, v1 = self.t[i], self.t[i + 1], self.v[i], self.v[i + 1]
        h = t1 - t0
        u = (t - t0) / h
        shape = self.shape[i]
        if shape == 'hold':
            return v0
        if shape == 'in':
            return v0 + (v1 - v0) * ease_in(u)
        if shape == 'out':
            return v0 + (v1 - v0) * ease_out(u)
        if shape == 'lin':
            return v0 + (v1 - v0) * u
        h00, h10 = 2 * u ** 3 - 3 * u ** 2 + 1, u ** 3 - 2 * u ** 2 + u
        h01, h11 = -2 * u ** 3 + 3 * u ** 2, u ** 3 - u ** 2
        return h00 * v0 + h10 * h * self.m[i] + h01 * v1 + h11 * h * self.m[i + 1]


def zero(_t):
    return 0.0


def window(t, start, end, ramp=.06):
    """1 inside [start, end] with smooth ramps, for shakes and tremors."""
    if t <= start or t >= end:
        return 0.0
    return smooth(min(1, (t - start) / ramp)) * smooth(min(1, (end - t) / ramp))


def lagged(fn, dt, loop=None, lo=0.0):
    """Follow-through: the same motion, dt seconds later."""
    if loop:
        return lambda t: fn((t - dt) % loop)
    return lambda t: fn(max(lo, t - dt))


def tail_chain(pitch, yaw, gain=(.5, .55, .6, .65, .7), lag=.05, loop=None):
    """Each tail segment repeats the one before, later and wider, so the tip whips.

    Rotations add up down the chain: the tip turns about sum(gain) times the input angle.
    """
    return {name: (lagged(pitch, lag * k, loop), lagged(yaw, lag * k, loop), g)
            for k, (name, g) in enumerate(zip(TAIL, gain))}



# ---------------------------------------------------------------- inverse kinematics

def local_matrix(t, q):
    m = np.eye(4)
    m[:3, :3] = qmat(q)
    m[:3, 3] = t
    return m


class ChainIK:
    """Small Gauss-Newton solve on a bone chain so its end node reaches a world transform.

    variables: [('rot', bone, axis) in degrees, applied after the base rotation, or ('pos', bone, axis)].
    """

    def __init__(self, rig, chain, variables, end):
        self.rig = rig
        self.ids = [rig.names.index(n) for n in chain] + [rig.names.index(end)]
        self.vars = [(kind, rig.names.index(bone), axis) for kind, bone, axis in variables]
        self.reg = np.array([.02 if kind == 'rot' else 1.0 for kind, _, _ in variables])
        self.parent = rig.parent[self.ids[0]]

    def fk(self, parent_world, local, x):
        m = parent_world
        for i in self.ids:
            t, q = local.get(i, (self.rig.rest_t[i], self.rig.rest_r[i]))
            for k, (kind, j, axis) in enumerate(self.vars):
                if j != i:
                    continue
                if kind == 'rot':
                    q = qmul(q, qaxis(axis, x[k]))
                else:
                    t = t.copy()
                    t[axis] += x[k]
            m = m @ local_matrix(t, q)
        return m

    def apply(self, local, x):
        out = dict(local)
        for i in self.ids:
            t, q = out.get(i, (self.rig.rest_t[i], self.rig.rest_r[i]))
            for k, (kind, j, axis) in enumerate(self.vars):
                if j != i:
                    continue
                if kind == 'rot':
                    q = qmul(q, qaxis(axis, x[k]))
                else:
                    t = t.copy()
                    t[axis] += x[k]
            out[i] = (t, q)
        return out

    def solve(self, local, target, x0=None, iterations=14):
        parent = self.rig.world(local)[self.parent]
        x = np.zeros(len(self.vars)) if x0 is None else np.array(x0, float)

        def residual(v):
            m = self.fk(parent, local, v)
            r = target[:3, :3].T @ m[:3, :3]
            spin = np.array([r[2, 1] - r[1, 2], r[0, 2] - r[2, 0], r[1, 0] - r[0, 1]]) / 2
            return np.r_[(m[:3, 3] - target[:3, 3]) * 60, spin * 12, v * self.reg]

        steps = np.array([.05 if kind == 'rot' else .001 for kind, _, _ in self.vars])
        for _ in range(iterations):
            r = residual(x)
            jac = np.empty((len(r), len(x)))
            for k in range(len(x)):
                d = np.zeros(len(x))
                d[k] = steps[k]
                jac[:, k] = (residual(x + d) - r) / steps[k]
            delta = np.linalg.lstsq(jac, -r, rcond=None)[0]
            x += delta
            if np.abs(delta / steps).max() < 1e-3:
                break
        return x


def leg_ik(rig, side):
    chain = LEGS[side]
    thigh, knee, calf, foot = chain
    variables = [('rot', thigh, 0), ('rot', thigh, 1), ('rot', thigh, 2), ('rot', knee, 0),
                 ('rot', calf, 0), ('rot', foot, 0), ('rot', foot, 1), ('rot', foot, 2)]
    return ChainIK(rig, chain[:-1], variables, foot)


# ---------------------------------------------------------------- baking

def times_for(duration, extra=()):
    grid = np.round(np.arange(0, duration + 1e-9, 1 / FPS), 6)
    t = np.unique(np.r_[grid, np.round(np.array(list(extra), float), 6), duration])
    return t[t <= duration + 1e-9]


class Body:
    """One clip's motion. The hips carry the whole body; the feet keep the paths they had.

    legs(t) gives each leg's base rotations and the root translation they were authored with
    (the original Walk, or rest). The feet follow exactly the paths those base legs make with
    level hips. Hip rotation and extra hip offsets are then added and the legs re-solved, so the
    torso can pitch, roll and twist without any foot sliding.
    """

    def __init__(self, rig, duration, bones, hips=None, hip_offset=None, legs=None, base_root=None,
                 translations=None, extra_times=(), feet=None):
        self.rig = rig
        self.duration = duration
        self.bones = bones                       # {name: (pitch, yaw, roll[, gain])}
        self.hips = hips or (zero, zero, zero)   # Root pitch, yaw, roll in degrees
        self.hip_offset = hip_offset or (lambda t: (0, 0, 0))
        self.legs = legs                         # t -> {bone name: quaternion} for all 8 leg bones
        self.base_root = base_root or (lambda t: rig.rest_t[rig.names.index('Root')])
        self.translations = translations or {}   # {bone: t -> offset from rest}
        self.feet = feet                         # optional t -> {side: foot world matrix}, replaces the neutral paths
        self.times = times_for(duration, extra_times)

    def local(self, t):
        rig = self.rig
        out = {}
        for name, spec in self.bones.items():
            gain = spec[3] if len(spec) > 3 else 1.0
            i = rig.names.index(name)
            out[i] = (rig.rest_t[i], qeuler(spec[0](t) * gain, spec[1](t) * gain, spec[2](t) * gain))
        for name, fn in self.translations.items():
            i = rig.names.index(name)
            q = out.get(i, (None, rig.rest_r[i]))[1]
            out[i] = (rig.rest_t[i] + np.array(fn(t)), q)
        return out

    def bake(self):
        rig = self.rig
        root = rig.names.index('Root')
        solvers = {side: leg_ik(rig, side) for side in LEGS}
        foot_ids = {side: rig.names.index(LEGS[side][-1]) for side in LEGS}
        warm = {side: None for side in LEGS}
        frames = []
        for t in self.times:
            local = self.local(t)
            base_legs = self.legs(t) if self.legs else {}
            for name in sum(LEGS.values(), []):
                i = rig.names.index(name)
                local[i] = (rig.rest_t[i], base_legs.get(name, rig.rest_r[i]))
            base = np.array(self.base_root(t), float)
            neutral = dict(local)
            neutral[root] = (base, np.array([0, 0, 0, 1.0]))
            world = rig.world(neutral)
            targets = self.feet(t) if self.feet else {side: world[foot_ids[side]] for side in LEGS}
            hp, hy, hr = (f(t) for f in self.hips)
            local[root] = (base + np.array(self.hip_offset(t)), qeuler(hp, hy, hr))
            for side in LEGS:
                x = solvers[side].solve(local, targets[side], warm[side])
                warm[side] = x
                local = solvers[side].apply(local, x)
            frames.append(local)
        tracks = {}
        names = set(self.bones) | set(self.translations) | set(sum(LEGS.values(), [])) | {'Root'}
        for name in names:
            i = rig.names.index(name)
            rot = np.array([f[i][1] for f in frames])
            for k in range(1, len(rot)):
                if np.dot(rot[k], rot[k - 1]) < 0:
                    rot[k] = -rot[k]
            tracks[name] = {'rotation': (self.times, rot)}
            if name == 'Root' or name in self.translations:
                tracks[name]['translation'] = (self.times, np.array([f[i][0] for f in frames]))
        return tracks


def drag(fn, dt, k, loop=None):
    """How far a trailing part lags behind a moving parent: k * (fn(t - dt) - fn(t))."""
    late = lagged(fn, dt, loop)
    return lambda t: k * (late(t) - fn(t))


def add(*fns):
    return lambda t: sum(f(t) for f in fns)


def add_tail(bones, pitch, yaw, loop=None, gain=(.5, .55, .6, .65, .7)):
    for name, (p, y, g) in tail_chain(pitch, yaw, gain=gain, loop=loop).items():
        bones[name] = (p, y, zero, g)


# ---------------------------------------------------------------- clips

def walk(rig, original):
    L = original.duration('Walk')
    src = original.clip('Walk')
    tau = 2 * math.pi
    ph = lambda t: (t % L) / L  # left foot plants at 0, right at about .5

    # Hips: heavy two-beat bob, sway over the planted foot, twist with the stride.
    hip_pitch = lambda t: 2 + 3.6 * math.cos(2 * tau * (ph(t) - .06))
    hip_yaw = lambda t: -8 * math.cos(tau * (ph(t) - .02))
    hip_roll = lambda t: -6 * math.sin(tau * (ph(t) - .04))
    sink = lambda t: (0, -.06 * (1 + math.cos(2 * tau * (ph(t) - .27))) / 2, 0)
    # Chest counter-twists the hips and follows their bob a few frames late.
    spine_pitch = lambda t: 2.6 * math.cos(2 * tau * (ph(t) - .14))
    spine_yaw = lambda t: 5.5 * math.cos(tau * (ph(t) - .08))
    spine_roll = lambda t: 3.2 * math.sin(tau * (ph(t) - .12))
    # Prowl: head low, a sniff on each plant, two snappy scans per cycle with moving holds.
    scan = Curve([(0, 0), (.16 * L, 0, 'out'), (.24 * L, 13), (.40 * L, 11), (.48 * L, 0), (.62 * L, 0, 'out'),
                  (.70 * L, -12), (.86 * L, -10), (.94 * L, 0), (L, 0)], loop=L)
    body_pitch = add(hip_pitch, spine_pitch)
    body_yaw = add(hip_yaw, spine_yaw)
    neck_pitch = lambda t: 7 - .7 * body_pitch(t - .05) + 1.0 * math.cos(2 * tau * (ph(t) - .2))
    head_pitch = lagged(lambda t: -3 - .9 * math.cos(2 * tau * (ph(t) - .16)), .06, L)
    neck_yaw = lambda t: -.55 * body_yaw(t - .04) + .35 * scan(t)
    head_yaw = lagged(lambda t: -.25 * body_yaw(t) + .65 * scan(t), .05, L)
    neck_roll = lambda t: -.6 * (hip_roll(t) + spine_roll(t))
    sniff = lambda t: 2.5 + 3 * max(0, math.sin(2 * tau * (ph(t) - .02))) ** 6
    arm_l = lambda t: 17 * math.cos(tau * ph(t))
    arm_r = lambda t: -17 * math.cos(tau * ph(t))
    fore_l = lagged(lambda t: -6 - 12 * math.cos(tau * ph(t)), .07, L)
    fore_r = lagged(lambda t: -6 + 12 * math.cos(tau * ph(t)), .07, L)
    tail_pitch = add(lambda t: 2.2 * math.cos(2 * tau * (ph(t) - .2)), drag(hip_pitch, .08, .4, L))
    tail_yaw = add(lambda t: 4 * math.sin(tau * ph(t) + .4), drag(hip_yaw, .1, .55, L))

    bones = {
        'Spine': (spine_pitch, spine_yaw, spine_roll),
        'Neck': (neck_pitch, neck_yaw, neck_roll),
        'Head': (head_pitch, head_yaw, zero),
        'Jaw': (sniff, zero, zero),
        'ArmL': (arm_l, zero, zero), 'ArmR': (arm_r, zero, zero),
        'ForearmL': (fore_l, zero, zero), 'ForearmR': (fore_r, zero, zero),
    }
    add_tail(bones, tail_pitch, tail_yaw, loop=L)

    # Feet. The game carries the dinosaur forward at a constant walkSpeed while Walk plays at 1x
    # (DinosaurEncounter: stepInterval 34/24, walkSpeed 1.07/stepInterval). A planted foot must
    # therefore slide back under the hips at exactly walkSpeed, or it glides on the ground. In v21
    # it averaged 0.86 and swung between 0.05 and 1.3 units/s. Each leg is time-warped on its own:
    # the stance lasts as long as the original stride needs at walkSpeed with the foot moving
    # steadily, and the swing plays the rest of the original leg motion. Footfall times are kept.
    speed = 1.07 / (34 / 24)
    foot_ids = {side: rig.names.index(LEGS[side][-1]) for side in LEGS}
    rest_y = {side: rig.world({})[foot_ids[side]][1, 3] for side in LEGS}
    grid = np.arange(0, L, 1 / 240)
    paths = {side: np.array([rig.world(rig.pose_at(src, t))[foot_ids[side]][:3, 3] for t in grid]) for side in LEGS}
    gait = {}
    for side in LEGS:
        planted = paths[side][:, 1] < rest_y[side] + .003
        # Longest planted run, allowing it to wrap around the loop.
        best, start = (0, 0), None
        doubled = np.r_[planted, planted]
        for i, on in enumerate(doubled):
            if on and start is None:
                start = i
            if (not on or i == len(doubled) - 1) and start is not None:
                end = i if not on else i + 1
                if end - start > best[1] - best[0] and end - start < len(grid):
                    best = (start, end)
                start = None
        idx = np.arange(best[0], best[1]) % len(grid)
        times = grid[idx] + (np.arange(best[0], best[1]) >= len(grid)) * L
        z = paths[side][idx, 2]
        z = np.minimum.accumulate(z)  # strictly backwards while planted
        stance = (z[0] - z[-1]) / speed
        gait[side] = dict(contact=times[0], lift=times[-1], z=z, times=times, stance=stance)
        if not 0 < stance < L - .3:
            raise ValueError(f'Walk {side} stride does not fit walkSpeed')

    def warp(side, t):
        """Original Walk time whose leg pose this leg shows at time t."""
        g = gait[side]
        u = (t - g['contact']) % L
        if u < g['stance']:
            z = g['z'][0] - speed * u
            return np.interp(-z, -g['z'], g['times']) % L
        swing = L - (g['lift'] - g['contact'])
        return (g['lift'] + (u - g['stance']) * swing / (L - g['stance'])) % L

    def lift(side, t):
        g = gait[side]
        u = ((t - g['contact']) % L - g['stance']) / (L - g['stance'])
        return math.sin(math.pi * u) ** 2 if 0 < u < 1 else 0.0

    def feet(t):
        out = {}
        for side in LEGS:
            g = gait[side]
            m = rig.world(rig.pose_at(src, warp(side, t)))[foot_ids[side]].copy()
            m[1, 3] += .07 * lift(side, t)  # a little extra step height in the swing
            u = (t - g['contact']) % L
            if u >= g['stance']:
                # Lift off and touch down at ground speed: ease the first and last .1 s of the swing
                # out of and into the locked path, so the foot never skids as it leaves or meets the ground.
                off = 1 - smooth(min(1, (u - g['stance']) / .1))
                on = 1 - smooth(min(1, (L - u) / .1))
                locked = g['z'][0] - speed * u if off else g['z'][0] + speed * (L - u)
                w = max(off, on)
                m[2, 3] = m[2, 3] * (1 - w) + locked * w
            out[side] = m
        return out

    def legs(t):
        return {name: sample_track(*src[name]['rotation'], warp(side, t), True)
                for side, chain in LEGS.items() for name in chain}

    body = Body(rig, L, bones, hips=(hip_pitch, hip_yaw, hip_roll), hip_offset=sink, legs=legs, feet=feet,
                base_root=lambda t: sample_track(*src['Root']['translation'], t, False),
                extra_times=src['Root']['translation'][0])
    return body.bake()


def idle(rig, original):
    L = original.duration('Idle')
    breath = lambda t: math.sin(2 * math.pi * t / 1.5)  # two slow, heavy breaths per loop
    # Beats: sulk and breathe, a big huff (.45-.95), look left and right (1.05-1.8), snap at the gate (1.92-2.2).
    hip_pitch = Curve([(0, 0), (.45, -3.5), (.70, 4.5, 'out'), (.95, 2), (1.10, 1), (1.80, 1), (1.92, -1.5, 'in'),
                       (2.08, 3.5, 'out'), (2.22, -1.5), (2.55, .8), (3.0, 0)], loop=L)
    hip_roll = lambda t: -3.6 * math.sin(2 * math.pi * t / L)
    look = Curve([(0, 0), (.95, 0, 'out'), (1.05, 18), (1.40, 20, 'out'), (1.50, -18), (1.80, -20, 'in'),
                  (1.92, 0), (3.0, 0)], loop=L)
    hip_yaw = lambda t: 3 * math.sin(2 * math.pi * t / L + 1) + .18 * look(t - .06)
    sag = Curve([(0, 0), (.45, .0), (.70, -.06, 'out'), (.95, -.03), (1.10, -.015), (1.90, -.02, 'in'),
                 (2.08, -.05, 'out'), (2.22, -.01), (3.0, 0)], loop=L)
    spine = Curve([(0, 0), (.45, -4.5), (.70, 4, 'out'), (.95, 1.5), (1.05, 2.5), (1.80, 2), (1.92, 4, 'in'),
                   (2.08, 6, 'out'), (2.22, -2.5), (2.60, 1.0), (3.0, 0)], loop=L)
    neck = Curve([(0, 0), (.45, -4), (.70, 7, 'out'), (.95, 4), (1.05, 8, 'out'), (1.40, 7.5), (1.50, 7.5),
                  (1.80, 7), (1.92, 3, 'in'), (2.08, 5, 'out'), (2.16, -8), (2.32, -4), (2.60, 3), (3.0, 0)], loop=L)
    head = Curve([(0, 0), (.45, -2), (.70, 5, 'out'), (.95, 2), (1.05, 2), (1.80, 2), (1.92, -2, 'in'),
                  (2.08, -3, 'out'), (2.16, -7), (2.32, -3), (2.60, 2), (3.0, 0)], loop=L)
    shake = lambda t: 7 * math.sin(2 * math.pi * 7 * t) * window(t, .72, .95, .05) \
        + 5 * math.sin(2 * math.pi * 8 * t) * window(t, 2.18, 2.42, .05)
    jaw = Curve([(0, 0), (.45, 3), (.62, 4, 'out'), (.70, 16), (.82, 3), (1.0, 1), (2.06, 1, 'out'), (2.14, 13),
                 (2.30, 2), (3.0, 0)], loop=L)
    thrust = Curve([(0, 0), (1.92, 0, 'in'), (2.08, .07, 'out'), (2.16, -.04), (2.32, 0), (3.0, 0)], loop=L)
    fidget = lambda t: 8 * math.sin(2 * math.pi * 3.2 * t) * window(t, 1.0, 1.85, .12)
    arm = Curve([(0, 0), (.45, 5), (.70, -7, 'out'), (1.0, -2), (2.06, -2, 'out'), (2.16, 10), (2.40, 0), (3.0, 0)],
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
    add_tail(bones, tail_p, tail_y, loop=L, gain=(.9, 1.0, 1.1, 1.2, 1.3))
    body = Body(rig, L, bones, hips=(lambda t: hip_pitch(t) + 1.4 * breath(t), hip_yaw, hip_roll),
                hip_offset=lambda t: (0, sag(t) - .02 * (1 - breath(t)), 0),
                translations={'Neck': lambda t: (0, .25 * thrust(t), thrust(t))})
    return body.bake()


def bite(rig, original):
    L = original.duration('Bite')
    C = .64  # jaws close here (DinosaurEncounter.attacks.bite.contact, DinosaurArt.biteCatch)
    # Whole body: rear back and up, throw everything forward into the lunge, shake the rider, rear to toss.
    hip_pitch = Curve([(0, 0), (.10, -4, 'out'), (.34, -13), (.46, -14, 'in'), (C, 11, 'out'), (.69, 13.5),
                       (.78, 8), (.98, 5), (1.06, 7, 'out'), (1.18, -12), (1.26, -13.5), (1.42, 3), (1.55, 0)])
    dip = Curve([(0, 0), (.34, -.01), (.46, -.012, 'in'), (C, -.05, 'out'), (.70, -.075), (.84, -.03),
                 (1.06, -.02, 'out'), (1.18, 0), (1.36, -.02), (1.55, 0)])
    wriggle = lambda t: math.sin(2 * math.pi * 7.5 * t) * window(t, .74, 1.04, .05)
    hip_yaw = lambda t: 4 * wriggle(t)
    hip_roll = lambda t: -3 * wriggle(t - .03)
    spine = Curve([(0, 0), (.10, -3, 'out'), (.34, -8), (.46, -9, 'in'), (C, 4, 'out'), (.69, 6.5), (.78, 3),
                   (.98, 1), (1.06, 3, 'out'), (1.18, -8), (1.25, -9), (1.40, 2), (1.55, 0)])
    neck = Curve([(0, 0), (.10, -8, 'out'), (.34, -18), (.46, -20, 'in'), (C, 4, 'out'), (.69, 8), (.76, 2),
                  (.98, -6), (1.06, 0, 'out'), (1.18, -16), (1.25, -18), (1.40, 4), (1.55, 0)])
    head = Curve([(0, 0), (.14, -3, 'out'), (.38, -8), (.46, -9, 'in'), (C, 4, 'out'), (.70, 7.5), (.78, 3),
                  (1.0, -2), (1.08, 2, 'out'), (1.20, -10), (1.27, -12), (1.42, 3), (1.55, 0)])
    jaw = Curve([(0, 0), (.10, 4, 'out'), (.34, 27), (.56, 31, 'in'), (C, 0, 'hold'), (1.18, 0, 'out'), (1.24, 24),
                 (1.36, 8), (1.55, 0)])
    arm = Curve([(0, 0), (.12, 6, 'out'), (.36, 15), (.46, 16, 'in'), (C, -14, 'out'), (.72, -20), (1.0, -16),
                 (1.10, -8, 'out'), (1.22, 14), (1.38, -3), (1.55, 0)])
    fore = Curve([(0, 0), (.16, -6, 'out'), (.40, -16), (.50, -17, 'in'), (C, 14, 'out'), (.74, 21), (1.0, 18),
                  (1.12, 6, 'out'), (1.26, -13), (1.42, 2), (1.55, 0)])
    thrust_y = Curve([(0, 0), (.34, .03), (.46, .035, 'in'), (C, 0), (1.07, 0), (1.12, .02), (1.18, .095),
                      (1.22, .11), (1.34, .035), (1.55, 0)])
    thrust_z = Curve([(0, 0), (.34, -.07), (.46, -.08, 'in'), (C, 0), (1.07, -.05), (1.12, -.085), (1.18, .21),
                      (1.22, .26), (1.34, .08), (1.55, 0)])
    tail_p = add(Curve([(0, 0), (.38, -3), (.48, -3.5, 'in'), (C, 5, 'out'), (.74, 8), (1.0, 2), (1.18, -4),
                        (1.30, 4), (1.44, -1), (1.55, 0)]), drag(hip_pitch, .08, .45))
    tail_y = add(lambda t: -6 * wriggle(t - .06), drag(hip_yaw, .08, .5))
    bones = {
        'Spine': (spine, lambda t: -1.5 * wriggle(t - .02), lambda t: 1.5 * wriggle(t - .05)),
        'Neck': (neck, lambda t: -2 * wriggle(t - .02), zero),
        'Head': (head, lambda t: 5 * wriggle(t - .04), zero),
        'Jaw': (jaw, zero, zero),
        'ArmL': (arm, zero, zero), 'ArmR': (lagged(arm, .02), zero, zero),
        'ForearmL': (fore, zero, zero), 'ForearmR': (lagged(fore, .03), zero, zero),
    }
    add_tail(bones, tail_p, tail_y)
    translations = {'Neck': lambda t: (0, thrust_y(t), thrust_z(t))}
    body = Body(rig, L, bones, hips=(hip_pitch, hip_yaw, hip_roll), hip_offset=lambda t: (0, dip(t), 0),
                translations=translations, extra_times=(C, 1.18))

    # The rider is caught at MouthGrip: put the grip exactly where v21 had it at the catch by
    # solving the neck and head, then blend that correction in and out around the contact.
    grip = rig.names.index('MouthGrip')
    target = rig.world(rig.pose_at(original.clip('Bite'), C))[grip]
    ik = ChainIK(rig, ['Neck', 'Head', 'Jaw'], [('rot', 'Neck', 0), ('rot', 'Head', 0), ('pos', 'Neck', 1),
                                               ('pos', 'Neck', 2)], 'MouthGrip')
    local = body.local(C)
    hp = hip_pitch(C)
    local[rig.names.index('Root')] = (rig.rest_t[rig.names.index('Root')] + [0, dip(C), 0], qeuler(hp, 0, 0))
    fix = ik.solve(local, target)
    bump = lambda t: smooth(min(1, max(0, (t - .46) / (C - .46)))) if t <= C else smooth(max(0, (.84 - t) / .20))
    bones['Neck'] = (add(neck, lambda t: fix[0] * bump(t)), bones['Neck'][1], zero)
    bones['Head'] = (add(head, lambda t: fix[1] * bump(t)), bones['Head'][1], zero)
    translations['Neck'] = lambda t: (0, thrust_y(t) + fix[2] * bump(t), thrust_z(t) + fix[3] * bump(t))
    return body.bake()


def kick(rig, original):
    L = original.duration('Kick')
    C = .40  # the left foot lands the kick here (DinosaurEncounter.attacks.kick.contact)
    # Left leg path, as in v21 at the contact: thigh, knee, calf, foot pitch.
    thigh = Curve([(0, 0), (.08, -9, 'out'), (.20, -64), (.29, -68, 'in'), (C, -78, 'out'), (.46, -86), (.58, -50),
                   (.62, -30, 'in'), (.69, 0, 'out'), (.76, 0), (.94, 0)])
    knee = Curve([(0, 0), (.08, 13, 'out'), (.20, 95), (.29, 99, 'in'), (C, 22, 'out'), (.46, 10), (.58, 68),
                  (.62, 48, 'in'), (.69, 0, 'out'), (.76, 0), (.94, 0)])
    calf = Curve([(0, 0), (.08, -6, 'out'), (.20, -57), (.29, -60, 'in'), (C, -8, 'out'), (.46, -2), (.58, -48),
                  (.62, -34, 'in'), (.69, 0, 'out'), (.76, 0), (.94, 0)])
    foot = Curve([(0, 0), (.08, 5, 'out'), (.20, 40), (.29, 43, 'in'), (C, 61, 'out'), (.46, 67), (.58, 32),
                  (.62, 22, 'in'), (.69, 0, 'out'), (.76, 0), (.94, 0)])
    # Whole body: lean back and over the standing leg to chamber, further back to counter the kick,
    # then slam forward on the stomp with a bounce.
    hip_pitch = Curve([(0, 0), (.08, 2, 'out'), (.20, -8), (.29, -11, 'in'), (C, -16, 'out'), (.46, -17.5),
                       (.58, -5), (.62, -2, 'in'), (.69, 9, 'out'), (.78, -3), (.87, 1), (.94, 0)])
    hip_roll = Curve([(0, 0), (.08, 1, 'out'), (.20, 7), (.29, 8, 'in'), (C, 5, 'out'), (.48, 4), (.62, 3),
                      (.70, -2), (.80, .8), (.94, 0)])
    hip_yaw = Curve([(0, 0), (.20, -5), (.29, -6, 'in'), (C, 4, 'out'), (.48, 6), (.66, 0), (.80, -1), (.94, 0)])
    drop = Curve([(0, 0), (.20, -.015), (.29, -.02, 'in'), (C, 0, 'out'), (.48, .0), (.62, 0, 'in'),
                  (.71, -.07, 'out'), (.80, -.005), (.88, -.012), (.94, 0)])
    roll = Curve([(0, 0), (.08, 2, 'out'), (.20, 5), (.29, 6, 'in'), (C, 6, 'out'), (.46, 4), (.62, 3),
                  (.70, 1), (.80, -1), (.94, 0)])
    lean = Curve([(0, 0), (.20, 4), (.29, 5, 'in'), (C, 8, 'out'), (.48, 9), (.62, 2), (.70, -4, 'out'),
                  (.80, 1.5), (.94, 0)])
    neck = Curve([(0, 0), (.10, 2, 'out'), (.20, 2), (.29, 1, 'in'), (C, 6, 'out'), (.48, 10), (.62, 3),
                  (.71, -2, 'out'), (.82, 4), (.94, 0)])
    head = Curve([(0, 0), (.20, 3), (.29, 4, 'in'), (C, -2, 'out'), (.50, 5), (.64, 0), (.73, 5, 'out'), (.84, 6),
                  (.90, -1), (.94, 0)])
    jaw = Curve([(0, 0), (.29, 2, 'in'), (C, 10, 'out'), (.50, 16), (.62, 3), (.94, 0)])
    arms = Curve([(0, 0), (.10, -8, 'out'), (.20, 10), (.29, 12, 'in'), (C, -38, 'out'), (.48, -44), (.62, -10),
                  (.72, 8, 'out'), (.84, -2), (.94, 0)])
    fore = Curve([(0, 0), (.20, -9), (.29, -11, 'in'), (C, 16, 'out'), (.50, 22), (.66, 4), (.76, -6), (.94, 0)])
    tail_p = add(Curve([(0, 0), (.20, -2), (.29, -2.5, 'in'), (C, 3, 'out'), (.50, 7), (.64, 1), (.74, -3, 'out'),
                        (.86, 1), (.94, 0)]), drag(hip_pitch, .07, .45))
    tail_y = add(Curve([(0, 0), (.20, -3), (.29, -4, 'in'), (C, 4, 'out'), (.52, 7), (.70, -2), (.94, 0)]),
                 drag(hip_yaw, .07, .5))
    bones = {
        'Spine': (lean, lambda t: -.4 * hip_yaw(t - .03), roll),
        'Neck': (neck, lambda t: -.3 * hip_yaw(t - .05), lambda t: -.4 * roll(t)),
        'Head': (head, zero, zero), 'Jaw': (jaw, zero, zero),
        'ArmL': (arms, zero, zero), 'ArmR': (lagged(arms, .02), zero, zero),
        'ForearmL': (fore, zero, zero), 'ForearmR': (lagged(fore, .03), zero, zero),
    }
    add_tail(bones, tail_p, tail_y)
    legs = lambda t: {'ThighL': qaxis(0, thigh(t)), 'KneeL': qaxis(0, knee(t)),
                      'CalfL': qaxis(0, calf(t)), 'FootL': qaxis(0, foot(t))}
    return Body(rig, L, bones, hips=(hip_pitch, hip_yaw, hip_roll), hip_offset=lambda t: (0, drop(t), 0),
                legs=legs, extra_times=(C,)).bake()


def escape(rig, original):
    L = original.duration('Escape')
    # Gate opens .12-.43 and the cage rolls off sideways from .40 (TransportCage.pose).
    # Curl up tight and rattle inside, burst up into a roar once the gate is open, shake it off, settle.
    rattle = lambda t, f=7.6: math.sin(2 * math.pi * f * t) * window(t, .10, .40, .05)
    roar_shake = lambda t: math.sin(2 * math.pi * 9 * t) * window(t, .56, .86, .05)
    shake_off = lambda t: math.sin(2 * math.pi * 6.5 * (t - .84)) * window(t, .84, 1.06, .04) * max(0, 1.06 - t) / .22
    hip_pitch = Curve([(0, 0), (.12, 8, 'out'), (.38, 10), (.42, 10, 'out'), (.56, -23), (.84, -20), (1.02, 5),
                       (1.10, -1.5), (1.2, 0)])
    crouch = Curve([(0, 0), (.12, -.08, 'out'), (.38, -.11), (.42, -.11, 'out'), (.54, 0), (.84, -.01),
                    (1.0, -.05), (1.10, .0), (1.2, 0)])
    hip_roll = lambda t: 3 * rattle(t, 9.1) + 2 * roar_shake(t - .02) + 7 * shake_off(t)
    hip_yaw = lambda t: 2 * rattle(t, 6.3) - 4 * shake_off(t - .03)
    spine = Curve([(0, 0), (.12, 10, 'out'), (.38, 14), (.42, 14, 'out'), (.56, -15), (.84, -12), (1.02, 3),
                   (1.10, 4), (1.2, 0)])
    neck = Curve([(0, 0), (.12, 16, 'out'), (.38, 22), (.42, 22, 'out'), (.56, -24), (.84, -20), (1.02, 5),
                  (1.10, 6), (1.2, 0)])
    head = Curve([(0, 0), (.14, 9, 'out'), (.40, 13), (.44, 13, 'out'), (.58, -14), (.86, -11), (1.04, 3),
                  (1.12, 3.5), (1.2, 0)])
    jaw = Curve([(0, 0), (.42, 0, 'out'), (.56, 36), (.84, 32), (.96, 4), (1.2, 0)])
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
    return Body(rig, L, bones, hips=(hip_pitch, hip_yaw, hip_roll), hip_offset=lambda t: (0, crouch(t), 0)).bake()


def build(source, output):
    if Path(source).resolve() == Path(output).resolve():
        raise ValueError('Choose a separate destination')
    glb = Glb(source)
    names = [a['name'] for a in glb.doc['animations']]
    if sorted(names) != ['Bite', 'Escape', 'Idle', 'Kick', 'Walk'] or 'MouthGrip' not in glb.nodes:
        raise ValueError('Expected the v21 Allosaurus with its five clips and the MouthGrip socket')
    rig = Rig(glb)
    clips = [(n, fn(rig, glb)) for n, fn in
             [('Walk', walk), ('Idle', idle), ('Bite', bite), ('Escape', escape), ('Kick', kick)]]
    write_glb(glb, clips, output)
    return clips


if __name__ == '__main__':
    root = Path(__file__).resolve().parents[4]
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('source', type=Path, nargs='?', default=root / 'backend/lte/skins/dinosaur-breakout/21/allosaurus.glb')
    parser.add_argument('output', type=Path, nargs='?', default=root / '.local-lte/dino-anim/allosaurus-lively.glb')
    args = parser.parse_args()
    build(args.source, args.output)
    print('Wrote', args.output)
