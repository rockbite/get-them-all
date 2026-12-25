"""Construction supervisor with a ribbed hard hat and taped work vest."""

from math import cos, pi, sin, sqrt


def character(m):
    m.body(coat="484851", sleeves="88858e", legs="49484c", hands="343436", head="39383a")
    gold = "ffb800"
    helmet_y = -.01
    helmet_z = .815
    radius_x, radius_y, rise = .298, .279, .263
    sections = 6 if m.low else 12
    dome = [(rise*sin(i*pi/(2*sections)), radius_x*cos(i*pi/(2*sections)),
             radius_y*cos(i*pi/(2*sections))) for i in range(sections+1)]
    m.lathe("Injection molded hard hat shell", (0,helmet_y,helmet_z), dome, gold, "ceramic")
    m.lathe("Projected rolled yellow brim", (0,-.021,.813), [
        (-.013,.302,.302),(-.010,.322,.321),(.002,.328,.327),
        (.012,.325,.322),(.018,.300,.283)], gold, "ceramic")

    # Three raised ribs run continuously from the front edge over the crown.
    for center, width, lift in [(0,.048,.018),(-.124,.017,.010),(.124,.017,.010)]:
        vertices, faces = [], []
        steps = 10 if m.low else 20
        for i in range(steps+1):
            arc = .075 + (pi-.15)*i/steps
            for offset, height in [(-width,0),(-width*.83,lift),(width*.83,lift),(width,0)]:
                x = center+offset
                span = sqrt(1-(x/radius_x)**2)
                vertices.append((x,helmet_y-(radius_y*span+height)*cos(arc),
                                 helmet_z+(rise*span+height)*sin(arc)))
            if i:
                row = 4*(i-1)
                for k in range(3):
                    a=row+k
                    faces.append((a,a+1,a+5,a+4))
        m.mesh("Raised crown reinforcement",vertices,faces,"ffbd10","ceramic")

    yellow, silver = "f8c737", "c6c3b5"
    sides = 14 if m.low else 24
    for name, bottom, top, tint in [("Lower edge",.278,.292,yellow),
                                     ("Reflector",.292,.319,silver),
                                     ("Upper edge",.319,.333,yellow)]:
        verts = [(.212*sin(2*pi*i/sides),-.166*cos(2*pi*i/sides),z)
                 for z in [bottom,top] for i in range(sides)]
        faces = [(i,(i+1)%sides,(i+1)%sides+sides,i+sides) for i in range(sides)]
        m.mesh("Waist tape "+name,verts,faces,tint,"cloth","Torso")

    def panel(name, outline, color, lift=.007):
        m.patch(name,[(x,m.coat_point(x,z,lift),z) for x,z in outline],color)

    for side in [-1,1]:
        m.lathe("Rubber safety boot", (side*.1,-.003,0), [
            (.001,.037,.045),(.009,.051,.059),(.033,.062,.070),
            (.064,.068,.074)],"343436","rubber","Leg.L" if side < 0 else "Leg.R",
            sides=8 if m.low else 16)
        for width,color,lift in [(.023,yellow,.005),(.012,silver,.009)]:
            for z0,z1,x0,x1 in [(.326,.39,.128,.126),(.39,.44,.126,.122),
                                  (.44,.487,.122,.108)]:
                panel("Reflective shoulder tape",[(side*(x0-width),z0),(side*(x0+width),z0),
                      (side*(x1+width),z1),(side*(x1-width),z1)],color,lift)
        panel("Work pocket",[(side*.058,.271),(side*.155,.263),(side*.152,.202),
              (side*.139,.194),(side*.064,.199)],"53535b",.010)
        panel("Pocket flap",[(side*.055,.269),(side*.158,.265),(side*.152,.241),
              (side*.064,.244)],"5a5961",.016)
        panel("Shirt collar",[(0,.466),(side*.075,.492),(side*.112,.475),
              (side*.085,.433),(side*.055,.453),(side*.022,.425)],"93909a",.011)
    panel("Open shirt inset",[(-.076,.479),(.078,.479),(0,.383)],"817f89",.009)
    panel("Vest zip",[(-.009,.164),(.009,.164),(.009,.392),(0,.405),(-.009,.392)],
          "3a3b40",.015)
