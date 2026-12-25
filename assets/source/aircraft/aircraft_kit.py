"""Surface kit for the station aircraft. Everything is authored in the game frame:
x toward the nose, y up, z toward the boarding side. Paint is a solid colour per face."""
import json, math, struct
import numpy as np
from mathutils.bvhtree import BVHTree


def pchip(xs, ys):
    xs = np.asarray(xs, float); ys = np.asarray(ys, float)
    h = np.diff(xs); d = np.diff(ys) / h
    m = np.zeros_like(ys)
    m[1:-1] = np.where(d[:-1] * d[1:] > 0, 2 * d[:-1] * d[1:] / (d[:-1] + d[1:] + 1e-30), 0)
    m[0] = d[0]; m[-1] = d[-1]

    def f(x):
        x = np.asarray(x, float)
        i = np.clip(np.searchsorted(xs, x) - 1, 0, len(xs) - 2)
        t = (x - xs[i]) / h[i]
        return (ys[i] * (1 + 2 * t) * (1 - t) ** 2 + ys[i + 1] * t * t * (3 - 2 * t)
                + h[i] * (t * (1 - t) ** 2 * m[i] - t * t * (1 - t) * m[i + 1]))
    return f


def unit(v):
    v = np.asarray(v, float)
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


class Part:
    """Vertices with smooth normals, faces with one paint colour each."""
    def __init__(self, name):
        self.name = name; self.P = []; self.N = []; self.F = []; self.C = []; self.n = 0
        self.paint = False; self.painted = []   # painted-on faces lie on the skin and cast no occlusion
        self.light = None

    def add(self, P, N, faces, colors):
        P = np.asarray(P, float).reshape(-1, 3); N = unit(np.asarray(N, float).reshape(-1, 3))
        for f, c in zip(faces, colors):
            p = P[list(f)]
            g = sum(np.cross(p[k], p[(k + 1) % len(f)]) for k in range(len(f)))
            if np.linalg.norm(g) < 1e-11: continue
            if g.dot(N[list(f)].sum(0)) < 0: f = f[::-1]
            self.F.append(tuple(int(i) + self.n for i in f)); self.C.append(tuple(c)); self.painted.append(self.paint)
        self.P.append(P); self.N.append(N); self.n += len(P)

    def grid(self, P, N, color, mask=None):
        R, C = P.shape[:2]; idx = np.arange(R * C).reshape(R, C); faces = []; cols = []
        for i in range(R - 1):
            for j in range(C - 1):
                if mask is not None and not mask[i][j]: continue
                c = color(i, j) if callable(color) else color
                if c is None: continue
                faces.append((idx[i, j], idx[i + 1, j], idx[i + 1, j + 1], idx[i, j + 1])); cols.append(c)
        self.add(P, N, faces, cols)

    def fan(self, P, N, color):
        """P[0] is the hub, the rest is a closed boundary."""
        n = len(P) - 1
        self.add(P, N, [(0, 1 + k, 1 + (k + 1) % n) for k in range(n)], [color] * n)

    def arrays(self):
        return np.concatenate(self.P), np.concatenate(self.N)

    def compact(self):
        P, N = self.arrays(); used = np.unique([i for f in self.F for i in f])
        remap = np.zeros(len(P), int); remap[used] = np.arange(len(used))
        self.P = [P[used]]; self.N = [N[used]]; self.F = [tuple(int(remap[i]) for i in f) for f in self.F]; self.n = len(used)


def beam(part, a, b, width, height, color):
    """A flat-sided bar from a to b; `width` runs across the aircraft."""
    a = np.asarray(a, float); b = np.asarray(b, float); d = unit(b - a); side = np.array([1., 0, 0])
    if abs(d[0]) > .9: side = np.array([0., 0, 1])
    up = unit(np.cross(d, side)); side = np.cross(up, d)
    for n, u, v, hn, hu, hv in ((side, d, up, width / 2, 0, 0), (-side, d, up, width / 2, 0, 0), (up, d, side, height / 2, 0, 0),
                                (-up, d, side, height / 2, 0, 0)):
        span = height / 2 if abs(np.dot(v, up)) > .5 else width / 2
        quad = [a + n * hn - v * span, b + n * hn - v * span, b + n * hn + v * span, a + n * hn + v * span]
        part.add(quad, [n] * 4, [(0, 1, 2, 3)], [color])
    for end, n in ((a, -d), (b, d)):
        quad = [end - side * width / 2 - up * height / 2, end + side * width / 2 - up * height / 2,
                end + side * width / 2 + up * height / 2, end - side * width / 2 + up * height / 2]
        part.add(quad, [n] * 4, [(0, 1, 2, 3)], [color])


class Surface:
    ea = eb = 1e-4

    def normal(self, a, b):
        a = np.asarray(a, float); b = np.asarray(b, float)
        da = self.eval(a + self.ea, b) - self.eval(a - self.ea, b)
        db = self.eval(a, b + self.eb) - self.eval(a, b - self.eb)
        n = np.cross(da, db); out = self.eval(a, b) - self.inside(a, b)
        l = np.linalg.norm(n, axis=-1, keepdims=True)
        n = n / np.maximum(l, 1e-14)
        s = np.sign((n * out).sum(-1, keepdims=True))
        return np.where(l > 1e-11, n * np.where(s == 0, 1, s), unit(out))

    def patch(self, part, A, B, color, lift=0., mask=None):
        P = self.eval(A, B); N = self.normal(A, B)
        part.grid(P + N * lift, N, color, mask)


class Fuselage(Surface):
    """Lofted body. Table rows: x, belly, crown, half breadth, height of the widest point (0..1), squareness."""
    def __init__(self, table):
        t = np.array(table, float); self.x0, self.x1 = t[0, 0], t[-1, 0]
        self.f = [pchip(t[:, 0], t[:, k]) for k in range(1, 6)]

    def sec(self, x):
        x = np.clip(x, self.x0, self.x1)
        b, c, w, f, n = [g(x) for g in self.f]
        return x, b, c, np.maximum(w, 1e-5), b + (c - b) * f, n

    def eval(self, x, th):
        x, th = np.broadcast_arrays(np.asarray(x, float), np.asarray(th, float))
        x, b, c, w, yw, n = self.sec(x); sn = np.sin(th); cs = np.cos(th); e = 2 / n
        y = yw + np.where(sn >= 0, c - yw, yw - b) * np.sign(sn) * np.abs(sn) ** e
        return np.stack([x, y, w * np.sign(cs) * np.abs(cs) ** e], -1)

    def inside(self, x, th):
        x, th = np.broadcast_arrays(np.asarray(x, float), np.asarray(th, float))
        x, b, c, w, yw, n = self.sec(x)
        mid = (self.x0 + self.x1) / 2
        return np.stack([mid + (x - mid) * .97, yw, np.zeros_like(x)], -1)

    def theta(self, x, y, side=1):
        x, b, c, w, yw, n = self.sec(np.asarray(x, float)); y = np.asarray(y, float)
        q = np.clip(np.where(y >= yw, (y - yw) / np.maximum(c - yw, 1e-9), (y - yw) / np.maximum(yw - b, 1e-9)), -1, 1)
        th = np.arcsin(np.sign(q) * np.abs(q) ** (n / 2))
        return th if side > 0 else np.pi - th

    def decal(self, part, side, xy, color, lift=.004):
        """A flat-colour polygon laid on the hull, given in side-view coordinates."""
        xy = np.asarray(xy, float); hub = xy.mean(0)
        x = np.r_[hub[0], xy[:, 0]]; th = self.theta(x, np.r_[hub[1], xy[:, 1]], side)
        N = self.normal(x, th)
        part.paint = True; part.fan(self.eval(x, th) + N * lift, N, color); part.paint = False

    def pane(self, part, side, pts, color, radius=.02, post=.045, lift=.006, rings=(1, .62, .28)):
        """A glazed pane with rounded corners that follows the hull. Points are side-view (x, y);
        anything above the crown stops at the centre post, so a windshield can wrap over the nose."""
        pts = np.asarray(pts, float); th = np.minimum(self.theta(pts[:, 0], pts[:, 1]), np.pi / 2 - post)
        reach = self.sec(pts[:, 0].mean())[3]; q = np.stack([pts[:, 0], th * reach], 1); n = len(q); edge = []
        for i in range(n):
            v, a, b = q[i], q[i - 1], q[(i + 1) % n]
            ra = min(radius, np.linalg.norm(a - v) * .45); rb = min(radius, np.linalg.norm(b - v) * .45)
            p0 = v + unit(a - v) * ra; p1 = v + unit(b - v) * rb
            for t in np.linspace(0, 1, 5): edge.append((1 - t) ** 2 * p0 + 2 * t * (1 - t) * v + t * t * p1)
        dense = []
        for i in range(len(edge)):
            a, b = edge[i], edge[(i + 1) % len(edge)]; k = max(1, int(np.ceil(np.linalg.norm(b - a) / .035)))
            dense += [a + (b - a) * j / k for j in range(k)]
        dense = np.array(dense); hub = dense.mean(0); m = len(dense)
        loops = [hub + (dense - hub) * f for f in rings]; flat = np.concatenate(loops + [hub[None]])
        x = flat[:, 0]; ang = flat[:, 1] / reach; ang = ang if side > 0 else np.pi - ang
        N = self.normal(x, ang); P = self.eval(x, ang) + N * lift; faces = []
        for r in range(len(rings) - 1):
            faces += [(r * m + i, r * m + (i + 1) % m, (r + 1) * m + (i + 1) % m, (r + 1) * m + i) for i in range(m)]
        last = (len(rings) - 1) * m
        faces += [(last + i, last + (i + 1) % m, len(flat) - 1) for i in range(m)]
        part.paint = True; part.add(P, N, faces, [color] * len(faces)); part.paint = False

    def outline(self, part, side, x0, x1, y0, y1, color, width=.014, radius=.05, lift=.005):
        def loop(inset):
            r = max(radius - inset, .004); pts = []
            for cx, cy, a0 in [(x1 - inset - r, y1 - inset - r, 0), (x0 + inset + r, y1 - inset - r, 90),
                               (x0 + inset + r, y0 + inset + r, 180), (x1 - inset - r, y0 + inset + r, 270)]:
                for a in np.radians(a0 + np.linspace(0, 90, 5)): pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
            return np.array(pts)
        a, b = loop(0), loop(width); n = len(a)
        X = np.stack([np.r_[a[:, 0], a[0, 0]], np.r_[b[:, 0], b[0, 0]]]); Y = np.stack([np.r_[a[:, 1], a[0, 1]], np.r_[b[:, 1], b[0, 1]]])
        part.paint = True; self.patch(part, X, self.theta(X, Y, side), color, lift); part.paint = False


def window(x, y, w, h, cut=.3, arc=1):
    """Rounded rectangle outline, counter-clockwise."""
    r = min(w, h) * cut; pts = []
    for cx, cy, a0 in ((x + w / 2 - r, y + h / 2 - r, 0), (x - w / 2 + r, y + h / 2 - r, 90),
                       (x - w / 2 + r, y - h / 2 + r, 180), (x + w / 2 - r, y - h / 2 + r, 270)):
        for a in np.radians(a0 + np.linspace(0, 90, arc + 1)): pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


class Lifting(Surface):
    """Wing, fin or blade: chord sections (leading edge, trailing edge, thickness) joined along the span."""
    ea = eb = 2e-3

    def __init__(self, secs, tdir, camber=0., taper=.35):
        self.LE = np.array([s[0] for s in secs], float); self.TE = np.array([s[1] for s in secs], float)
        self.T = np.array([s[2] for s in secs], float); self.tdir = unit(tdir); self.camber = camber; self.taper = taper

    def sec(self, v):
        v = np.clip(v, 0, len(self.T) - 1); i = np.minimum(v.astype(int), len(self.T) - 2); f = (v - i)[..., None]
        return (self.LE[i] * (1 - f) + self.LE[i + 1] * f, self.TE[i] * (1 - f) + self.TE[i + 1] * f,
                self.T[i] * (1 - f[..., 0]) + self.T[i + 1] * f[..., 0])

    def eval(self, phi, v):
        phi, v = np.broadcast_arrays(np.asarray(phi, float), np.asarray(v, float))
        LE, TE, T = self.sec(v); u = (1 - np.cos(phi)) / 2
        off = T / 2 * (np.sin(phi) * (1 - self.taper * u) + self.camber * np.sin(np.pi * u))
        return LE + (TE - LE) * u[..., None] + off[..., None] * self.tdir

    def inside(self, phi, v):
        phi, v = np.broadcast_arrays(np.asarray(phi, float), np.asarray(v, float))
        LE, TE, T = self.sec(v)
        return (LE + TE) / 2 + (T / 2 * self.camber)[..., None] * self.tdir

    def skin(self, part, color, around=22, rows=None):
        rows = np.arange(len(self.T), dtype=float) if rows is None else np.asarray(rows, float)
        phi = np.linspace(-np.pi, np.pi, around + 1)
        A, B = np.meshgrid(phi, rows)
        self.patch(part, A, B, color)


def round_tip(secs, spandir, steps=(30, 58, 80, 89.5)):
    """Close the last section with a half-round edge."""
    LE, TE, T = [np.asarray(v, float) for v in secs[-1]]; r = T / 2; d = unit(TE - LE); out = list(secs)
    for a in np.radians(steps):
        k = r * (1 - math.cos(a))
        out.append((LE + d * k + np.asarray(spandir) * r * math.sin(a), TE - d * k + np.asarray(spandir) * r * math.sin(a), T * math.cos(a)))
    return out


def revolve(part, origin, axis, profile, colors, sharp=(), seg=24, ref=(0, 1, 0)):
    """Sweep a (along, radius) polyline around an axis. Outward is to the left of the direction of travel."""
    A = unit(axis); B = unit(np.cross(np.cross(A, ref), A)) if abs(np.dot(A, unit(ref))) < .99 else unit(np.cross(A, (1, 0, 0)))
    C = np.cross(A, B); pr = np.asarray(profile, float); d = np.diff(pr, axis=0)
    sn = unit(np.stack([-d[:, 1], d[:, 0]], -1)); t = np.linspace(0, 2 * np.pi, seg + 1)
    ring = np.cos(t)[:, None] * B + np.sin(t)[:, None] * C
    for k in range(len(d)):
        if colors[k] is None: continue
        ns = []
        for end, i in ((0, k), (1, k + 1)):
            other = k - 1 if end == 0 else k + 1
            ns.append(sn[k] if i in sharp or other < 0 or other >= len(d) else unit(sn[k] + sn[other]))
        P = np.stack([np.asarray(origin) + pr[k + e, 0] * A + pr[k + e, 1] * ring for e in (0, 1)])
        N = np.stack([ns[e][0] * A + ns[e][1] * ring for e in (0, 1)])
        part.grid(P, N, colors[k])


def hull_rows(fus, xs, levels, divs):
    """Angles for one flank, belly to crown. `levels` are height functions whose rows stay exact."""
    xs = np.asarray(xs, float); keys = [np.full_like(xs, -np.pi / 2)] + [fus.theta(xs, f(xs)) for f in levels] + [np.full_like(xs, np.pi / 2)]
    for k in range(1, len(keys)): keys[k] = np.maximum(keys[k], keys[k - 1] + 1e-4)
    rows = [keys[0]]; band = []
    for k, n in enumerate(divs):
        for i in range(1, n + 1): rows.append(keys[k] + (keys[k + 1] - keys[k]) * i / n); band.append(k)
    return np.stack(rows, 1), band


def hull(fus, xs, levels, divs, paint, door=None):
    """Both flanks of the body. `paint(band, x, side)` colours a cell; `door(band, x)` on the boarding side claims it."""
    TH, band = hull_rows(fus, xs, levels, divs); xs = np.asarray(xs, float); X = np.repeat(xs[:, None], TH.shape[1], 1)
    body, panel = [], []
    for side in (1, -1):
        A = TH if side > 0 else np.pi - TH
        P = fus.eval(X, A); N = fus.normal(X, A); xm = (xs[:-1] + xs[1:]) / 2
        mine = [[bool(door and side > 0 and door(band[j], xm[i])) for j in range(len(band))] for i in range(len(xm))]
        col = lambda i, j, side=side: paint(band[j], xm[i], side)
        body.append((P, N, col, [[not m for m in row] for row in mine])); panel.append((P, N, col, mine))
    return body, panel


def bake_light(parts, ground=True, rays=56, reach=1.5, depth=.5):
    """Sky on the crown, warm occlusion under the belly, at wing roots and behind the engines."""
    verts = []; polys = []; off = 0
    for p in parts:
        P, _ = p.arrays(); verts += [tuple(v) for v in P]; off += len(P)
        polys += [tuple(i + off - len(P) for i in f) for f, painted in zip(p.F, p.painted) if not painted]
    if ground:
        verts += [(-60, 0, -60), (60, 0, -60), (60, 0, 60), (-60, 0, 60)]; polys.append((off, off + 1, off + 2, off + 3))
    tree = BVHTree.FromPolygons(verts, polys, epsilon=0)
    rng = np.random.default_rng(7); u1 = rng.random(rays); u2 = rng.random(rays)
    local = np.stack([np.sqrt(u1) * np.cos(2 * np.pi * u2), np.sqrt(u1) * np.sin(2 * np.pi * u2), np.sqrt(1 - u1)], 1)
    for p in parts:
        P, N = p.arrays(); light = np.empty(len(P))
        for i, (q, n) in enumerate(zip(P, N)):
            t = unit(np.cross(n, (0, 1, 0) if abs(n[1]) < .9 else (1, 0, 0))); b = np.cross(n, t)
            dirs = local[:, :1] * t + local[:, 1:2] * b + local[:, 2:] * n; start = q + n * .012; shade = 0
            for d in dirs:
                hit = tree.ray_cast(start, d, reach)
                if hit[0] is not None: shade += 1 - hit[3] / reach
            up = n[1]
            light[i] = (.82 + .18 * max(0, up) - .10 * max(0, -up)) * (1 - depth * shade / rays)
        p.light = light


def corners(part, shift=(0, 0, 0)):
    """Triangle corners as position, normal and lit linear colour."""
    P, N = part.arrays(); light = part.light if part.light is not None else np.ones(len(P)); out = []
    for f, c in zip(part.F, part.C):
        srgb = np.array(c, float) / 255
        lin = np.where(srgb <= .04045, srgb / 12.92, ((srgb + .055) / 1.055) ** 2.4)
        for a, b, d in ([f] if len(f) == 3 else [(f[0], f[1], f[2]), (f[0], f[2], f[3])]):
            if np.linalg.norm(np.cross(P[b] - P[a], P[d] - P[a])) < 1e-9: continue
            for i in (a, b, d):
                warm = np.array([1, 1 - .03 * (1 - light[i]), 1 - .07 * (1 - light[i])])
                out.append(np.r_[P[i] - shift, N[i], np.clip(lin * light[i] * warm, 0, 1)])
    return np.array(out)


def write_glb(path, objects):
    """objects: name -> corner array. Quantised positions, normals and colours, as the stand expects."""
    scale = math.ceil(max(np.abs(v[:, :3]).max() for v in objects.values()) * 10) / 10
    blob = bytearray(); views = []; acc = []; meshes = []; nodes = []

    def push(data, target, stride=None):
        views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': data.nbytes, 'target': target})
        if stride: views[-1]['byteStride'] = stride
        blob.extend(data.tobytes()); blob.extend(b'\0' * (-len(blob) % 4))
        return len(views) - 1

    for name, v in objects.items():
        pos = np.rint(v[:, :3] / scale * 32767).astype('<i2'); nor = np.rint(unit(v[:, 3:6]) * 127).astype('i1')
        col = np.rint(v[:, 6:9] * 255).astype('u1')
        packed = np.column_stack([pos, nor, col]); _, first, inverse = np.unique(packed, axis=0, return_index=True, return_inverse=True)
        attrs = {}
        for key, data, ctype in (('POSITION', pos, 5122), ('NORMAL', nor, 5120), ('COLOR_0', col, 5121)):
            data = data[first]; padded = np.ascontiguousarray(np.column_stack([data, np.zeros(len(data), data.dtype)]))
            view = push(padded, 34962, padded.dtype.itemsize * 4)
            acc.append({'bufferView': view, 'componentType': ctype, 'count': len(data), 'type': 'VEC3', 'normalized': True})
            if key == 'POSITION': acc[-1].update(min=data.min(0).tolist(), max=data.max(0).tolist())
            attrs[key] = len(acc) - 1
        index = np.ascontiguousarray(inverse.ravel().astype('<u2' if len(first) < 65536 else '<u4'))
        acc.append({'bufferView': push(index, 34963), 'componentType': 5123 if index.dtype.itemsize == 2 else 5125,
                    'count': len(index), 'type': 'SCALAR'})
        meshes.append({'name': name, 'primitives': [{'attributes': attrs, 'indices': len(acc) - 1, 'mode': 4}]})
        nodes.append({'mesh': len(meshes) - 1, 'name': name, 'scale': [scale] * 3})
        print(f'  {name}: {len(first)} vertices, {len(index) // 3} triangles')
    doc = {'asset': {'version': '2.0', 'generator': 'Get Them Out aircraft kit'},
           'extensionsUsed': ['KHR_mesh_quantization'], 'extensionsRequired': ['KHR_mesh_quantization'],
           'scene': 0, 'scenes': [{'nodes': list(range(len(nodes)))}], 'nodes': nodes, 'meshes': meshes,
           'buffers': [{'byteLength': len(blob)}], 'bufferViews': views, 'accessors': acc}
    text = json.dumps(doc, separators=(',', ':')).encode(); text += b' ' * (-len(text) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(text) + len(blob)))
        f.write(struct.pack('<I4s', len(text), b'JSON') + text + struct.pack('<I4s', len(blob), b'BIN\0') + blob)
    print(f'  {path}: {28 + len(text) + len(blob)} bytes')
