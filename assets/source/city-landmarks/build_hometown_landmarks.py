"""Bake five flat-painted, Y-up city miniatures as single indexed meshes for ClayBatch."""

import json
import math
import struct
from pathlib import Path

import numpy as np

OUTPUT = Path(__file__).resolve().parents[2] / 'runtime' / 'city-landmarks'


class Model:
    def __init__(self):
        self.vertices = []
        self.indices = []
        self.lookup = {}

    def face(self, points, paint):
        points = np.array(points, dtype=float)
        color = np.array([int(paint[i:i + 2], 16) / 255 for i in (0, 2, 4)])
        linear = np.where(color <= .04045, color / 12.92, ((color + .055) / 1.055) ** 2.4)
        for i in range(1, len(points) - 1):
            triangle = points[[0, i, i + 1]]
            normal = np.cross(triangle[1] - triangle[0], triangle[2] - triangle[0])
            length = np.linalg.norm(normal)
            if length < 1e-7:
                continue
            for point in triangle:
                key = tuple(np.round(np.r_[point, normal / length, linear], 7))
                if key not in self.lookup:
                    self.lookup[key] = len(self.vertices)
                    self.vertices.append(key)
                self.indices.append(self.lookup[key])

    def column(self, x, z, levels, sides, paint, alternate=None, angle=0):
        """Loft successive elliptical cross sections, optionally winding colored flutes."""
        rings = []
        for y, rx, rz, twist in levels:
            rings.append([(x + rx * math.cos(a + angle + twist), y,
                           z + rz * math.sin(a + angle + twist))
                          for a in (math.tau * i / sides for i in range(sides))])
        self.face(rings[0], paint)
        self.face(rings[-1][::-1], paint)
        for lower, upper in zip(rings, rings[1:]):
            for i in range(sides):
                j = (i + 1) % sides
                self.face([lower[i], upper[i], upper[j], lower[j]],
                          alternate if alternate and i % 2 else paint)

    def round(self, x, z, y, height, bottom, top, paint, sides=12):
        self.column(x, z, [(y, bottom, bottom, 0), (y + height, top, top, 0)], sides, paint)

    def block(self, x, z, y, w, d, h, paint):
        k = math.sqrt(.5)
        self.column(x, z, [(y, w*k, d*k, 0), (y+h, w*k, d*k, 0)], 4, paint, angle=math.pi / 4)

    def extrude(self, xy, z, depth, paint):
        front = [(x, y, z + depth/2) for x, y in xy]
        back = [(x, y, z - depth/2) for x, y in xy]
        self.face(front, paint)
        self.face(back[::-1], paint)
        for i in range(len(xy)):
            j = (i + 1) % len(xy)
            self.face([front[i], back[i], back[j], front[j]], paint)

    def save(self, slot, name):
        vertices = np.array(self.vertices, dtype='<f4')
        positions = vertices[:, :3].copy()
        lo, hi = positions.min(axis=0), positions.max(axis=0)
        positions -= [(lo[0]+hi[0])/2, lo[1], (lo[2]+hi[2])/2]
        indices = np.array(self.indices, dtype='<u2')
        data = bytearray()
        accessors, views = [], []
        for array in (positions, vertices[:, 3:6], vertices[:, 6:], indices):
            scalar = array.ndim == 1
            accessors.append(dict(bufferView=len(views), componentType=5123 if scalar else 5126,
                                  count=len(array), type='SCALAR' if scalar else 'VEC3'))
            views.append(dict(buffer=0, byteOffset=len(data), byteLength=array.nbytes,
                              target=34963 if scalar else 34962))
            data.extend(array.tobytes())
            data.extend(b'\0' * (-len(data) % 4))
        accessors[0].update(min=positions.min(axis=0).tolist(), max=positions.max(axis=0).tolist())
        primitive = dict(attributes=dict(POSITION=0, NORMAL=1, COLOR_0=2), indices=3, material=0)
        document = dict(asset=dict(version='2.0'), scene=0, scenes=[dict(nodes=[0])],
                        nodes=[dict(name=name, mesh=0)], meshes=[dict(name=name, primitives=[primitive])],
                        materials=[dict(pbrMetallicRoughness=dict(metallicFactor=0, roughnessFactor=1))],
                        accessors=accessors, bufferViews=views, buffers=[dict(byteLength=len(data))])
        header = json.dumps(document, separators=(',', ':')).encode()
        header += b' ' * (-len(header) % 4)
        path = OUTPUT / f'{slot:02d}.glb'
        path.write_bytes(struct.pack('<4sII', b'glTF', 2, 28+len(header)+len(data))
                         + struct.pack('<I4s', len(header), b'JSON') + header
                         + struct.pack('<I4s', len(data), b'BIN\0') + data)
        print(f'{name}: {len(indices)//3} triangles, {path.stat().st_size:,} bytes')


def moscow(m):
    brick, ivory, dark, green, gold = 'ad4b36', 'eedbb4', '644744', '477561', 'c8a54f'
    m.block(0, 0, 0, 2.75, 2.07, .15, '9c826a')
    m.block(0, 0, .15, 2.57, 1.91, .42, brick)
    m.block(0, 0, .53, 2.67, 2.01, .12, ivory)
    # The central tent has horizontal belts and a gold cupola; eight chapels surround it.
    m.round(0, 0, .62, .99, .60, .56, brick, 8)
    for y, r in [(1.45,.63), (1.65,.57), (1.92,.46), (2.18,.36)]:
        m.round(0, 0, y, .09, r, r*.93, ivory, 8)
    m.column(0, 0, [(1.57,.54,.54,0),(2.58,.19,.19,0)], 8, brick, 'c56547')
    m.round(0, 0, 2.56, .16, .18, .17, ivory, 8)

    def onion(x, z, y, r, h, paint, stripe):
        curve = [(0,.57,0),(.13,.92,.05),(.35,1,.19),(.60,.78,.37),(.82,.40,.60),(1,.075,.82)]
        m.column(x,z,[(y+h*dy,r*dx,r*dx,twist) for dy,dx,twist in curve], 12, paint, stripe)
        m.round(x,z,y+h,.14,r*.06,.006,gold,6)

    onion(0,0,2.72,.21,.37,gold,'e9c55c')
    colors = [('458574','e8d59b'),('b9463f','f1dcba'),('599a96','adc18a'),('6c9157','e0ba60'),
              ('8b614b','f2ce75'),('40827a','e9d6b1'),('b8543d','e8ba72'),('528160','a2bd74')]
    for i,(paint,stripe) in enumerate(colors):
        a = math.tau*i/8
        x,z = 1.00*math.cos(a), .80*math.sin(a)
        y = 1.38 if i%2 == 0 else 1.02
        r = .31 if i%2 == 0 else .245
        m.round(x,z,.58,y-.58,r*1.13,r,brick,8)
        m.round(x,z,y-.08,.10,r*1.18,r*1.10,ivory,8)
        m.round(x,z,y,.20,r*.84,r*.82,ivory,10)
        m.round(x,z,y+.19,.08,r*.98,r*.96,green,10)
        onion(x,z,y+.26,r*1.18,r*1.53,paint,stripe)
        m.block(x,z+r*.98,y-.45,.09,.018,.22,dark)
    for x in (-.86,-.43,0,.43,.86):
        m.extrude([(x-.10,.16),(x+.10,.16),(x+.10,.35),(x,.44),(x-.10,.35)], .964,.02,dark)


def riyadh(m):
    glass, trim = '6b95a7', 'cbd8db'
    m.block(0,0,0,1.93,.88,.12,'c5b39a')
    m.block(0,0,.12,1.71,.75,.12,'d4c9b5')
    # The upper facades form a catenary opening below the bridge, visible from either side.
    m.block(0,0,.24,1.31,.59,2.13,glass)
    for y in np.arange(.52,2.36,.24):
        m.block(0,0,float(y),1.32,.605,.028,'aac1c9')
    for sign in (-1,1):
        for a,b in zip([0,.18,.37,.56,.73,.86],[.18,.37,.56,.73,.86,1]):
            inner = lambda v: .545*math.sqrt(v)
            outer = lambda v: .655+.065*v
            points = [(inner(a),2.37+1.30*a),(outer(a),2.37+1.30*a),
                      (outer(b),2.37+1.30*b),(inner(b),2.37+1.30*b)]
            points = [(sign*x,y) for x,y in points]
            if sign < 0: points.reverse()
            m.extrude(points,0,.38,glass)
        m.block(sign*.628,0,.24,.036,.61,2.14,'a6bfc7')
    m.block(0,0,3.67,1.45,.28,.095,trim)
    m.block(0,0,3.75,1.46,.29,.040,'a8bdc5')


def warsaw(m):
    wall, trim, roof, recess = 'cbb89a','e2d2b3','759486','887d70'
    def tier(y,w,d,h,color):
        m.block(0,0,y,w,d,h,color)
        m.block(0,0,y+h-.075,w+.08,d+.08,.075,trim)
    tier(0,2.50,1.52,.30,wall)
    for x in (-.84,.84):
        m.block(x,0,.30,.76,1.15,.39,wall)
        m.block(x,0,.66,.78,1.18,.08,trim)
    tier(.30,1.08,1.08,.73,wall)
    tier(1.03,.82,.82,1.06,wall)
    for side in (-1,1):
        for x in (-.27,-.09,.09,.27):
            m.block(x,side*.413,1.09,.055,.012,.85,recess)
            m.block(side*.413,x,1.09,.012,.055,.85,recess)
        for x in (-1.02,-.82,-.62,.62,.82,1.02):
            m.block(x,side*.58,.35,.07,.013,.22,recess)
    tier(2.09,.69,.67,.22,wall)
    m.block(0,0,2.31,.48,.48,.42,wall)
    # Clock faces and monumental wedding-cake cap, also visible at game scale.
    for angle in range(4):
        a = angle*math.pi/2
        normal = np.array([math.sin(a),0,math.cos(a)])
        right = np.array([math.cos(a),0,-math.sin(a)])
        center = .243*normal+np.array([0,2.535,0])
        vs = [center+.118*(math.cos(t)*right+np.array([0,math.sin(t),0])) for t in np.arange(12)*math.tau/12]
        m.face(vs,'635e53')
        m.face([center+.002*normal+(v-center)*.79 for v in vs],'eee1b7')
        for dx,dy in [(-.035,.041),(.052,.044)]:
            tip = center + right*dx + np.array([0,dy,0])
            offset = right*.011
            m.face([center+.004*normal-offset,center+.004*normal+offset,tip+.004*normal],'62584b')
    m.block(0,0,2.73,.58,.57,.085,trim)
    m.column(0,0,[(2.815,.37,.37,0),(3,.18,.18,0)],4,roof,angle=math.pi/4)
    m.round(0,0,3,.27,.13,.073,trim,8)
    m.round(0,0,3.26,.52,.065,.009,'62736a',8)


def zurich(m):
    wall, stone, window, slate = 'c6ad87','e3cda7','5f605b','777980'
    m.block(0,0,0,1.85,2.45,.14,'aa977d')
    m.block(0,-.20,.14,1.27,2.04,.86,wall)
    roof = [(-.72,1.0),(.72,1.0),(0,1.49)]
    m.extrude(roof,-.20,2.10,'aa7050')
    for x in (-.54,.54):
        m.block(x,.73,.14,.52,.60,1.56,wall)
        for y in (1.03,1.62,2.08):
            m.block(x,.73,y,.58,.64,.065,stone)
        m.block(x,.73,1.68,.49,.55,.43,wall)
        for dx in (-.113,.113):
            c=x+dx
            m.extrude([(c-.052,1.74),(c+.052,1.74),(c+.052,1.98),(c,2.045),(c-.052,1.98)],1.011,.015,window)
        for side in (-1,1):
            m.block(x+side*.248,.73,1.76,.022,.14,.23,window)
        profile = [(2.145,.345),(2.22,.29),(2.32,.27),(2.47,.18),(2.53,.072),(2.59,.042)]
        m.column(x,.73,[(y,r,r,0) for y,r in profile],8,slate,angle=math.pi/8)
        m.round(x,.73,2.59,.19,.038,.006,'ac9258',6)
    for z in (-.95,-.54,-.13,.26):
        for side in (-1,1):
            m.block(side*.64,z,.45,.018,.10,.37,window)
    m.extrude([(-.14,.14),(.14,.14),(.14,.53),(0,.70),(-.14,.53)],.824,.055,window)


def tel_aviv(m):
    m.block(0,0,0,2.52,1.70,.19,'b1b6ad')
    m.block(0,0,.19,2.44,1.62,.23,'d1c9b5')
    m.block(0,0,.40,2.52,1.70,.09,'eee2c9')
    # Round, triangle and square floor plans deliberately remain prominent in the roof view.
    for x,z,r,h,n,angle,paint in [(-.60,-.17,.48,2.82,16,0,'7da2af'),
                                   (.58,-.24,.58,2.52,3,.38,'8caeb8'),
                                   (.23,.46,.49,1.87,4,math.pi/4,'7197a7')]:
        def floor(y,h,radius,color):
            m.column(x,z,[(y,radius,radius,0),(y+h,radius,radius,0)],n,color,angle=angle)
        floor(.49,h,r,paint)
        for y in np.arange(.64,.49+h-.07,.185):
            floor(float(y),.030,r*1.012,'c3d4d5')
        floor(.49+h-.035,.065,r*1.018,'d9ded7')
        floor(.49+h+.03,.035,r*.87,'a0afad')


if __name__ == '__main__':
    for slot,name,build in [(20,'Azrieli Center',tel_aviv),(24,'Palace of Culture and Science',warsaw),
                            (32,'Saint Basil’s Cathedral',moscow),(46,'Grossmünster',zurich),
                            (56,'Kingdom Centre',riyadh)]:
        model = Model()
        build(model)
        model.save(slot,name)
