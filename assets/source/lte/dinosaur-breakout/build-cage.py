"""Build the Y-up, +Z-facing ranger transport crate. Uses only the Python standard library."""
import argparse
import json
import math
import struct
from pathlib import Path

SKINS = Path(__file__).resolve().parents[4] / "backend/lte/skins/dinosaur-breakout"
HINGE = (-1.76, 0, 3.68)

# sRGB paint swatches, converted to linear float vertex colors in the GLB.
IRON = "293B40"
PETROL = "385B61"
EDGE = "739496"
BAR = "68878A"
AMBER = "E7A23B"
HONEY = "F6C96B"
BRASS = "9B743F"

def sub(a, b):
    return tuple(x-y for x, y in zip(a, b))

def cross(a, b):
    return (a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0])

def dot(a, b):
    return sum(x*y for x, y in zip(a, b))

def unit(a):
    length = math.sqrt(dot(a, a))
    return tuple(x/length for x in a)

def linear(hex_color):
    def channel(i):
        x = int(hex_color[i:i+2], 16)/255
        return x/12.92 if x <= .04045 else ((x+.055)/1.055)**2.4
    return tuple(channel(i) for i in (0, 2, 4))

class Mesh:
    def __init__(self, name, origin=(0, 0, 0)):
        self.name, self.origin = name, origin
        self.positions, self.normals, self.colors, self.indices = [], [], [], []

    def face(self, pts, outward, color):
        normal = unit(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])))
        if dot(normal, outward) < 0:
            pts = list(reversed(pts))
            normal = tuple(-v for v in normal)
        base = len(self.positions)
        self.positions.extend(sub(p, self.origin) for p in pts)
        self.colors.extend([linear(color)] * len(pts))
        self.normals.extend([normal] * len(pts))
        for i in range(1, len(pts)-1):
            self.indices.extend((base, base+i, base+i+1))

    def extrude(self, a, b, profile, across, color, cap=None):
        axis = unit(sub(b, a))
        u = unit(tuple(across[i]-axis[i]*dot(across, axis) for i in range(3)))
        v = cross(axis, u)
        def ring(center):
            return [tuple(center[j]+width*u[j]+height*v[j] for j in range(3))
                    for width, height in profile]
        front, back = ring(a), ring(b)
        self.face(front, tuple(-x for x in axis), cap or color)
        self.face(back, axis, cap or color)
        for i in range(len(profile)):
            k = (i+1) % len(profile)
            edge = sub(front[k], front[i])
            self.face([front[i], front[k], back[k], back[i]], cross(edge, axis), color)

    def beam(self, a, b, width, depth, color, across=(1, 0, 0), bevel=.027):
        x, y = width/2, depth/2
        r = min(bevel, x*.65, y*.65)
        profile = [(-x+r, -y), (x-r, -y), (x, -y+r), (x, y-r),
                   (x-r, y), (-x+r, y), (-x, y-r), (-x, -y+r)]
        self.extrude(a, b, profile, across, color)

    def pin(self, a, b, radius, color, across=(1, 0, 0), cap=None):
        profile = [(radius*math.cos(i*math.tau/8), radius*math.sin(i*math.tau/8)) for i in range(8)]
        self.extrude(a, b, profile, across, color, cap)

    def steel_ring(self, bottom, top):
        # A single rail wraps around the cut-off corners. Narrow top bevels catch the light.
        def points(x, z, y, cut):
            return [(u, y, v) for u, v in [(-x+cut, z), (x-cut, z), (x, z-cut), (x, -z+cut),
                    (x-cut, -z), (-x+cut, -z), (-x, -z+cut), (-x, z-cut)]]
        outer, inner, bevel = 2.10, 1.88, .034
        corners = [(outer-bevel, 3.79-bevel, bottom, .34), (outer, 3.79, bottom+bevel, .36),
                   (outer, 3.79, top-bevel, .36), (outer-bevel, 3.79-bevel, top, .34),
                   (inner+bevel, 3.57+bevel, top, .23), (inner, 3.57, top-bevel, .22),
                   (inner, 3.57, bottom+bevel, .22), (inner+bevel, 3.57+bevel, bottom, .23)]
        rows = [points(*corner) for corner in corners]
        for i in range(8):
            k = (i+1) % 8
            rad = unit((rows[1][i][2]-rows[1][k][2], 0, rows[1][k][0]-rows[1][i][0]))
            # Profiles follow the outside upward, then return down the inside.
            for j, (radial, vertical, color) in enumerate([
                (1,-1,IRON), (1,0,PETROL), (1,1,EDGE), (0,1,PETROL),
                (-1,1,EDGE), (-1,0,IRON), (-1,-1,IRON), (0,-1,IRON)
            ]):
                h = (j+1) % 8
                self.face([rows[j][i], rows[j][k], rows[h][k], rows[h][i]],
                          (rad[0]*radial, vertical, rad[2]*radial), color)

def side_warning_plate(body, side):
    # Spans the two forward bars at latch height. The amber field has a dark stamped three-claw insignia.
    z, y = 1.805, .94
    body.beam((side*2.015,y,z),(side*2.080,y,z),1.50,.76,IRON,(0,0,1),.10)
    body.beam((side*2.080,y,z),(side*2.104,y,z),1.42,.68,AMBER,(0,0,1),.083)
    for offset, span in ((-.32,.84),(0,1.0),(.32,.90)):
        # Each cut has a broad torn lip and a hooked, tapering point.
        def point(dz, dy):
            return (side*2.108,y+dy*span,z+side*(offset+dz*span))
        high = [point(.085,.23),point(.26,.25)]
        mid = [point(-.075,.07),point(.095,.07)]
        low = [point(-.15,-.075),point(-.055,-.075)]
        body.face([*high,*reversed(mid)],(side,0,0),IRON)
        body.face([*mid,*reversed(low)],(side,0,0),IRON)
        body.face([*low,point(-.19,-.25)],(side,0,0),IRON)

def build_crate():
    body, gate = Mesh("Body"), Mesh("Gate", HINGE)
    body.steel_ring(.24, .51)
    body.steel_ring(3.30, 3.53)
    for side in (-1, 1):
        # Upturned runners, with amber bumpers and pairs of inset warning flashes.
        x = side*1.94
        runner = [(-3.92,.15),(-3.65,.02),(3.65,.02),(3.92,.15),
                  (3.92,.29),(3.78,.34),(-3.78,.34),(-3.92,.29)]
        # Extrude along X; local profile U = Z, V = -Y.
        body.extrude((x-.17,0,0),(x+.17,0,0),list(reversed([(z,-y) for z,y in runner])),(0,0,1),IRON)
        for end in (-1, 1):
            body.beam((x,.24,end*3.65),(x,.24,end*3.84),.36,.22,AMBER,bevel=.045)
            for mark in (2.51, 2.76):
                face_x = side*2.101
                z = end*mark
                body.face([(face_x,.29,z-.065),(face_x,.29,z+.065),
                           (face_x,.46,z+.165),(face_x,.46,z+.035)],(side,0,0),HONEY)
            # The clipped corners carry armor shoes and shoulders around the dark posts.
            cx, cz = side*1.87, end*3.56
            tangent = (side*.7071,0,-end*.7071)
            body.beam((cx,.42,cz),(cx,3.38,cz),.33,.21,PETROL,tangent,.045)
            for low, high, width in ((.40,.71,.44),(3.00,3.42,.53)):
                body.beam((cx,low,cz),(cx,high,cz),width,.27,AMBER,tangent,.055)
                nx, nz = side*.7071, end*.7071
                y = (low+high)/2
                body.pin((cx+nx*.13,y,cz+nz*.13),(cx+nx*.147,y,cz+nz*.147),.055,BRASS,(0,1,0),HONEY)
        # The sides stay open at eye level. Closely spaced narrow bars read as steel at phone scale.
        for z in (-2.42,-1.19,0,1.19,2.42):
            body.beam((side*1.985,.48,z),(side*1.985,3.32,z),.105,.145,BAR)
        side_warning_plate(body, side)
        body.beam((side*1.72,.48,-3.68),(side*1.72,3.32,-3.68),.16,.16,PETROL)
        body.beam((side*1.76,.48,3.68),(side*1.76,3.32,3.68),.16,.16,PETROL)

    # The open roof has only three crossmembers and no opaque roof panel.
    for z in (-1.85, 0, 1.85):
        body.beam((-1.99,3.40,z),(1.99,3.40,z),.145,.14,BAR,(0,1,0))
    for x in (-.92,0,.92):
        body.beam((x,.48,-3.68),(x,3.32,-3.68),.11,.14,BAR)
    body.beam((-1.76,.93,-3.68),(1.76,.93,-3.68),.12,.13,PETROL,(0,1,0))

    # The door swings out about the Y axis on the front left. All Gate vertices are hinge-local.
    front = HINGE[2]
    for x in (-1.63,1.63):
        gate.beam((x,.55,front),(x,3.22,front),.15,.18,PETROL)
    for y in (.63,3.14):
        gate.beam((-1.69,y,front),(1.69,y,front),.16,.18,PETROL,(0,1,0))
    for x in (-.83,0,.83):
        gate.beam((x,.63,front),(x,3.16,front),.115,.135,BAR)
    # A kick rail, hinge straps, and an amber two-stage latch distinguish the door from the rear.
    gate.beam((-1.68,1.02,front),(1.68,1.02,front),.16,.155,PETROL,(0,1,0))
    for y in (.95,2.72):
        body.pin((-1.76,y-.235,front),(-1.76,y+.235,front),.058,BRASS,cap=HONEY)
        for offset in (-.17,.17):
            body.pin((-1.76,y+offset-.054,front),(-1.76,y+offset+.054,front),.112,IRON)
        gate.pin((-1.76,y-.107,front),(-1.76,y+.107,front),.11,AMBER)
        gate.beam((-1.76,y,front+.05),(-1.22,y,front+.05),.17,.12,AMBER,(0,1,0))
        gate.pin((-1.31,y,front+.108),(-1.31,y,front+.13),.046,BRASS,cap=HONEY)
    gate.beam((1.37,1.53,front+.095),(1.37,1.96,front+.095),.55,.14,AMBER,bevel=.045)
    gate.beam((1.25,1.77,front+.22),(1.72,1.77,front+.22),.108,.092,IRON,(0,1,0))
    gate.pin((1.26,1.77,front+.26),(1.26,1.77,front+.285),.067,BRASS,cap=HONEY)
    body.beam((1.735,1.61,front+.08),(1.735,1.90,front+.08),.15,.22,BRASS)
    return [body, gate]

def write_glb(meshes, dest, *, generator="Ranger transport crate", material="Painted steel",
              roughness=.65, metallic=.12, packed=False):
    data = bytearray()
    doc = {"asset":{"version":"2.0","generator":generator},"scene":0,
           "scenes":[{"nodes":list(range(len(meshes)))}],"nodes":[],"meshes":[],
           "materials":[{"name":material,"pbrMetallicRoughness":{"roughnessFactor":roughness,"metallicFactor":metallic}}],
           "bufferViews":[],"accessors":[]}
    if packed:
        doc["extensionsUsed"] = doc["extensionsRequired"] = ["KHR_mesh_quantization"]
    def accessor(rows, float_values=True, bounds=False, normalized=None):
        while len(data)%4: data.append(0)
        start = len(data)
        width = len(rows[0])
        code = normalized or ("f" if float_values else "H")
        pack = struct.Struct("<"+code*width).pack
        for row in rows:
            data.extend(pack(*row))
            if normalized:
                data.append(0)  # Four-byte-aligned vertex attribute stride.
        view_id, acc_id = len(doc["bufferViews"]),len(doc["accessors"])
        doc["bufferViews"].append({"buffer":0,"byteOffset":start,"byteLength":len(data)-start,
                                  "target":34962 if float_values else 34963})
        acc = {"bufferView":view_id,"componentType":{"f":5126, "H":5123, "b":5120, "B":5121}[code],
               "count":len(rows),"type":"VEC3" if width==3 else "SCALAR"}
        if normalized:
            acc["normalized"] = True
            doc["bufferViews"][view_id]["byteStride"] = 4
        if bounds:
            acc["min"] = [min(axis) for axis in zip(*rows)]
            acc["max"] = [max(axis) for axis in zip(*rows)]
        doc["accessors"].append(acc)
        return acc_id
    for m in meshes:
        doc["nodes"].append({"name":m.name,"mesh":len(doc["meshes"]),"translation":m.origin})
        points, normals, colors, order = m.positions, m.normals, m.colors, m.indices
        if packed:
            # Share repeated clay vertices and store unit vectors/pigments as normalized bytes.
            lookup, unique, remap = {}, [], []
            for p,n,c in zip(points,normals,colors):
                key = (tuple(round(v, 6) for v in p), tuple(round(127*v) for v in n),
                       tuple(round(255*v) for v in c))
                if key not in lookup:
                    lookup[key] = len(unique)
                    unique.append(key)
                remap.append(lookup[key])
            points, normals, colors = zip(*unique)
            order = [remap[i] for i in order]
        attributes = {"POSITION":accessor(points,bounds=True),"NORMAL":accessor(normals,normalized="b" if packed else None),
                      "COLOR_0":accessor(colors,normalized="B" if packed else None)}
        indices = accessor([(idx,) for idx in order],False)
        doc["meshes"].append({"name":m.name,"primitives":[{"attributes":attributes,"indices":indices,"material":0}]})
    while len(data)%4: data.append(0)
    doc["buffers"] = [{"byteLength":len(data)}]
    meta = json.dumps(doc,separators=(",",":")).encode("ascii")
    meta += b" "*(-len(meta)%4)
    dest.parent.mkdir(parents=True,exist_ok=True)
    dest.write_bytes(struct.pack("<4sII",b"glTF",2,28+len(meta)+len(data)) +
                     struct.pack("<I4s",len(meta),b"JSON")+meta+struct.pack("<I4s",len(data),b"BIN\0")+data)

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    species = parser.add_mutually_exclusive_group()
    species.add_argument("--raptor", action="store_true", help="build the fitted v7 Velociraptor cage")
    species.add_argument("--allosaurus", action="store_true", help="build the fitted v8 Allosaurus cage")
    species.add_argument("--green-allosaurus", action="store_true", help="build the shorter v9 Allosaurus cage")
    args = parser.parse_args()
    meshes = build_crate()
    version = "5"
    if args.raptor or args.allosaurus or args.green_allosaurus:
        # Fit the closed breathing pose at game scale. Bake the door and its hinge separately
        # so the gate stays rigid throughout its swing.
        version, scale, center_z = ("7", (.50, .69, .72), 0)
        if args.allosaurus:
            # The tail and snout reach -2.812 and +2.587 across the idle loop.
            version, scale, center_z = ("8", (.39, .71, .80), -.1125)
        elif args.green_allosaurus:
            # The v9 tail and nose reach -1.983 and +2.217 at full breath.
            version, scale, center_z = ("9", (.39, .71, .62), .117)
        def fit(point):
            return tuple(value * factor for value, factor in zip(point, scale))
        for mesh in meshes:
            mesh.positions = [fit(p) for p in mesh.positions]
            mesh.normals = [unit(tuple(v / s for v, s in zip(n, scale))) for n in mesh.normals]
            x, y, z = fit(mesh.origin)
            mesh.origin = (x, y, z + center_z)
    write_glb(meshes, SKINS / version / "cage.glb")
