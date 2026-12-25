"""Pip, the radar operator at Area 51. Match the event card's ivory radio and radar scope."""

from math import sin, cos, tau


def character(m):
    lime, ink, purple, pearl = "B4EB53", "272134", "6444A6", "FFF1D1"
    brass = "E89956"
    m.body(coat=purple, hands=ink, legs="51388D", head=lime, head_scale=(1.04, 1, .94))
    m.lathe("Pressure collar", (0, 0, .449),
            [(-.02,.165,.147), (-.008,.188,.17), (.021,.194,.171), (.042,.18,.161), (.048,.166,.148)],
            pearl, "ceramic", "Torso")
    m.lathe("Belt", (0, 0, .194), [(-.02,.203,.158),(-.013,.21,.163),(.023,.211,.163),(.03,.207,.159)],
            ink,"leather","Torso")
    m.box("Buckle", (0,-.164,.198), (.081,.016,.056), brass, "metal", bevel=.007)
    for sign, label in [(-1, "L"), (1, "R")]:
        m.ell("Eye", (sign*.122,-.234,.711), (.077,.046,.096), "201932",
              "lens", rot=(0,-sign*13,sign*24))
        m.ell("Catchlight", (sign*.122-.022,-.275+sign*.009,.743), (.015,.01,.019), pearl, "ceramic")
        m.ell("Headset pad", (sign*.269,-.008,.714), (.056,.118,.137), ink, "rubber")
        m.ell("Ivory shell", (sign*.306,-.008,.714), (.051,.108,.122), pearl, "ceramic")
        m.ell("Tuning ring", (sign*.341,-.008,.714), (.032,.083,.093), brass, "metal")
        m.ell("Dial", (sign*.361,-.008,.714), (.023,.061,.071), ink, "rubber")
        m.tube("Feeler", [(sign*.102,0,.926), (sign*.124,0,1.014), (sign*.145,0,1.042),
                          (sign*.181,0,1.064)], .016, lime)
        m.ell("Feeler tip", (sign*.181,0,1.064), (.044,.044,.044), lime)
        m.lathe("Cuff", (sign*.214,-.006,.27),
                [(0,.061,.065), (.031,.065,.067), (.037,.061,.064)],
                pearl, "rubber", "Arm."+label, rot=(0,-sign*19,0))
        m.ell("Boot", (sign*.097,-.018,.063), (.088,.101,.065), ink, "leather", "Leg."+label)
    m.tube("Microphone boom", [(.294,-.057,.662), (.24,-.178,.602), (.125,-.247,.592)], .011, ink)
    m.ell("Microphone", (.109,-.247,.592), (.046,.025,.027), ink, "rubber")
    m.box("Scope", (0,-.156,.328), (.171,.048,.162), ink, "rubber", bevel=.022)
    m.ell("Glass", (0,-.179,.328), (.071,.016,.071), "12614B", "lens", "Torso")
    if not m.low:
        for radius in (.034,.058):
            m.tube("Range", [(radius*cos(tau*i/16),-.195,.328+radius*sin(tau*i/16))
                    for i in range(17)], .0025, "6AE9A8", "ceramic", "Torso")
        m.tube("Sweep", [(0,-.196,.328),(.045,-.196,.364)], .005, "A4FFBF", "ceramic", "Torso")
    for x,z in [(-.031,.34),(.02,.302),(0,.328)]:
        m.ell("Echo", (x,-.197,z), (.007,.005,.007), "ABFFBA", "ceramic", "Torso")
