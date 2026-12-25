"""Curved shells, window trim and body hardware for the three rescue outfits."""
from math import pi, sin, cos, copysign


def surface(m, name, rows, color, material="cloth", bone="Head", loop=True):
    """Join successive shaped rings without flattening their compound curvature."""
    vertices = [p for row in rows for p in row]
    n = len(rows[0])
    faces = []
    for j in range(len(rows) - 1):
        for i in range(n if loop else n - 1):
            a, b = j*n+i, j*n+(i+1)%n
            faces.append((a, b, b+n, a+n))
    return m.mesh(name, vertices, faces, color, material, bone)


def ring(m, name, center, profile, color, material="metal", bone="Head", square=1, slope=0):
    """A rim looking forward. Radius and depth are independently authorable per ring."""
    n = 24 if m.low else 52
    x, y, z = center
    def contour(rx, rz, dy):
        points = []
        for i in range(n):
            a = 2*pi*i/n
            xx = rx * copysign(abs(cos(a))**square,cos(a))
            zz = rz * copysign(abs(sin(a))**square,sin(a))
            points.append((x+xx,y+dy+zz*slope,z+zz))
        return points
    return surface(m,name,[contour(*row) for row in profile],color,material,bone)


def torso_belt(m, name, z, width, depth, height, color, material="leather"):
    return m.lathe(name,(0,0,z),[(-height/2,width*.98,depth*.98),(-height*.35,width,depth),
        (height*.35,width,depth),(height/2,width*.98,depth*.98)],color,material,"Torso")


def boots(m, color="35373A", trim=None):
    for side, suffix in [(-1,"L"),(1,"R")]:
        bone = "Leg."+suffix
        m.lathe("Soft weighted boot",(side*.097,-.015,0),[(.001,.048,.061),(.012,.067,.078),
            (.037,.076,.083),(.076,.075,.079),(.102,.073,.075),(.113,.066,.069)],
            color,"rubber",bone,sides=12 if m.low else 22)
        if trim:
            m.lathe("Boot welt",(side*.097,-.014,.094),[(0,.073,.075),(.014,.074,.076),
                (.020,.069,.071)],trim,"metal",bone,sides=12 if m.low else 24)
