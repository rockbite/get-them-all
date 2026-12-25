"""Classify field surfaces for the front-face-culling station material."""
from base64 import b64encode
from collections import defaultdict


def field_face_sides(positions, joints, indices):
    # Blender splits vertices at hard normals and paint seams. Match the positions
    # within each rigid joint to recover connected surfaces.
    keys = [(joint[0], *point) for joint, point in zip(joints, positions)]
    edges = defaultdict(list)
    parents = list(range(len(indices) // 3))

    def root(face):
        while parents[face] != face:
            parents[face] = parents[parents[face]]
            face = parents[face]
        return face

    volumes = []
    for offset in range(0, len(indices), 3):
        face = offset // 3
        ids = [entry[0] for entry in indices[offset:offset + 3]]
        if len({joints[i][0] for i in ids}) != 1:
            raise ValueError("Field silhouette edges need one rigid joint per triangle")
        a, b, c = [positions[i] for i in ids]
        # Six times this oriented triangle's tetrahedral volume about the origin.
        cross = (b[1]*c[2] - b[2]*c[1], b[2]*c[0] - b[0]*c[2], b[0]*c[1] - b[1]*c[0])
        volumes.append(sum(x*y for x, y in zip(a, cross)))
        for u, v in zip(ids, ids[1:] + ids[:1]):
            u, v = keys[u], keys[v]
            if u == v:
                continue
            edge = edges[min(u, v), max(u, v)]
            if edge:
                parents[root(face)] = root(edge[0][0])
            edge.append((face, u < v))

    open_shells = {root(edge[0][0]) for edge in edges.values()
                   if len(edge) != 2 or edge[0][1] == edge[1][1]}
    volume = defaultdict(float)
    for i, signed in enumerate(volumes):
        volume[root(i)] += signed
    # Two bits per triangle. Front = 1, back = 2, both = 3.
    sides = bytearray((len(parents) + 3) // 4)
    for i in range(len(parents)):
        shell = root(i)
        side = 3 if shell in open_shells else 1 if volume[shell] > 0 else 2
        sides[i // 4] |= side << (2 * (i % 4))
    return b64encode(sides).decode("ascii")
