"""Medic from the eight-character manager sheet."""

import math


def pocket(m, name, x, z, width, height, color):
    # Concentric rounded rectangles give the cloth a soft rolled edge.
    count = 12 if m.low else 24
    layers = [(.91, .003), (1, .010), (.94, .016), (.63, .018)]
    vertices, faces = [], []
    for index, (scale, lift) in enumerate(layers):
        for i in range(count):
            angle = math.tau*i/count
            a, b = math.cos(angle), math.sin(angle)
            px = x + width*.5*scale*math.copysign(abs(a)**.32, a)
            pz = z + height*.5*scale*math.copysign(abs(b)**.32, b)
            vertices.append((px, m.coat_point(px, pz, lift), pz))
        if index:
            for i in range(count):
                lo = (index-1)*count
                a, b = lo+i, lo+(i+1)%count
                faces.append((a, b, b+count, a+count))
    center = len(vertices)
    vertices.append((x, m.coat_point(x, z, .020), z))
    for i in range(count):
        faces.append((center, center-count+i, center-count+(i+1)%count))
    m.mesh(name, vertices, faces, color, bone="Torso")


def character(m):
    charcoal = "353437"
    m.ell("Blank face", (0,-.015,.729), (.279,.254,.280), charcoal, "skin")
    for sign, side in [(-1,"L"), (1,"R")]:
        leg = [(0,.038,.048), (.008,.050,.061), (.032,.064,.069),
               (.13,.076,.078), (.22,.075,.073)]
        m.lathe("Foot "+side, (sign*.103,0,0), leg, charcoal, "skin", "Leg."+side,
                sides=8 if m.low else 20)
        arm = [(0,.007,.011), (.009,.033,.034), (.031,.049,.051),
               (.068,.059,.065), (.132,.059,.066), (.201,.049,.052),
               (.247,.030,.032), (.26,.009,.013)]
        m.lathe("Bare arm "+side, (sign*.229,-.006,.223), arm, charcoal, "skin",
                "Arm."+side, rot=(3,-sign*12,0), sides=10 if m.low else 22)
    jacket = [(.154,.151,.119), (.162,.191,.145), (.182,.201,.152),
              (.276,.208,.158), (.370,.204,.157), (.431,.184,.144),
              (.484,.148,.115), (.516,.110,.089)]
    m.lathe("Mint uniform vest", (0,0,0), jacket, "a8c9c3", bone="Torso",
            sides=16 if m.low else 32)

    # Straight temple panels meet the shallow crown and the folded cuff at a seam.
    tilt = (-13,7,0)
    origin = (0,-.014,.834)
    crown = [(.020,.276,.257), (.031,.279,.260), (.081,.277,.257),
             (.102,.273,.254), (.129,.256,.239), (.158,.219,.205),
             (.181,.163,.154), (.195,.093,.089), (.198,.029,.028)]
    cap_sides = 16 if m.low else 36
    m.lathe("Tailored surgical cap", origin, crown, "559495", rot=tilt,
            sides=cap_sides)
    band = [(-.046,.274,.253), (-.044,.280,.260), (-.038,.283,.263),
            (.019,.282,.263), (.025,.281,.262), (.026,.276,.257)]
    m.lathe("Turned cap band", origin, band, "528c8d", rot=tilt,
            sides=cap_sides)
    seam = [(.025,.278,.259), (.026,.280,.261), (.030,.280,.261),
            (.031,.278,.259)]
    m.lathe("Cuff seam", origin, seam, "467d7d", rot=tilt, sides=cap_sides)

    def fitted(name, outline, color, lift, depth=.004):
        points = [(x, m.coat_point(x,z,lift), z) for x,z in outline]
        m.patch(name, points, color, depth=depth)

    vertices, faces = [], []
    for i, (z, half_width) in enumerate([(.365,.002), (.396,.026), (.430,.050),
                                         (.457,.074), (.485,.098), (.506,.083)]):
        for x in [-half_width, 0, half_width]:
            vertices.append((x,m.coat_point(x,z,.012),z))
        if i:
            lo = (i-1)*3
            faces.extend([(lo,lo+1,lo+4,lo+3),(lo+1,lo+2,lo+5,lo+4)])
    m.mesh("Undershirt neckline",vertices,faces,charcoal,bone="Torso")
    for sign, side in [(-1,"L"), (1,"R")]:
        lapel = [(sign*x,z) for x,z in
                 [(.100,.505),(.130,.481),(.138,.452),(.12,.441),
                  (.074,.443),(.089,.422),(0,.365),(.026,.396),(.050,.430),(.074,.457),(.098,.485)]]
        fitted("Folded collar "+side, lapel, "d8e8de", .015)
        pocket(m, "Patch pocket "+side, sign*.119,.232,.106,.089,"b9d5cd")
        pocket(m, "Rolled pocket lip "+side, sign*.119,.270,.109,.030,"d3e6dd")
    fitted("Vest opening", [(-.006,.163),(.001,.156),(.007,.172),(.007,.365),
                            (.001,.373),(-.005,.360)], "91aaa4", .005)
    m.tube("Covered zipper", [(0,m.coat_point(0,z,.010),z) for z in
                             [.291,.324,.363,.371]], .005,"e4ece1",bone="Torso")
    cx, cz = .108, .332
    pocket(m, "Badge backing", cx, cz, .110, .088, "e0e7d8")
    # Model the cross in the tangent plane above its backing. Its flat front
    # keeps the four short arms equally clear at icon size.
    outline = [(-1,3),(1,3),(1,1),(3,1),(3,-1),(1,-1),
               (1,-3),(-1,-3),(-1,-1),(-3,-1),(-3,1),(-1,1)]
    tangent = (m.coat_point(cx+.001,cz)-m.coat_point(cx-.001,cz))/.002
    cross = [(cx+x*.0115, m.coat_point(cx,cz,.027)+tangent*x*.0115,
              cz+z*.0117) for x,z in outline]
    m.patch("Raised red cross", cross, "bb4037", depth=.005)
