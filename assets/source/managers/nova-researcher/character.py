"""Dr. Nova, the desert clinic physician who took Pip in."""
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from space_crew import dome, SIDES, IVORY, WHITE, GOLD, human, face, hairline, lapels, sin, cos, tau


def character(m):
    mint, hair, skin, frame = "28ADA5", "352039", "B76746", "522034"
    human(m, skin, "FFF8E9", legs="217983", hands="5BD8CA", boots="374667")
    face(m, hair, "C35340", brow=-7, eye=.038, blush="D7644F")
    hairline(m, hair)
    m.ell("Scrunchie", (.112,.086,.99), (.161,.178,.057), mint)
    dome(m, "High bun", (.119,.114,1.065), (.157,.151,.132), hair)
    for i in range(7):
        a = (i-3)*.44
        m.ell("Curls", (.219*sin(a), -.171*cos(a), .851+.075*cos(a+.57)),
              (.1,.095,.095 if i != 3 else .081), hair)
    for s, _ in SIDES:
        # The open rims leave the eyes visible through both glasses at card size.
        n = 14 if m.low else 32
        m.tube("Bakelite glasses", [(s*(.122+.104*cos(a)), -.261+.036*cos(a),
                .696+.099*sin(a)) for a in [i*tau/n for i in range(n+1)]],
               .0145, frame, "ceramic")
        m.tube("Temple", [(s*.227,-.224,.708), (s*.274,-.133,.724),
               (s*.289,-.02,.71)], .011, frame, "ceramic")
        m.ell("Gold earring", (s*.281,-.047,.623), (.025,.025,.027), GOLD, "ceramic")
    m.box("Bridge", (0,-.298,.709), (.05,.022,.019), frame, "ceramic", "Head")
    lapels(m, mint, "E0E9F7")
    m.box("Medical patch", (.103,-.148,.314), (.091,.025,.097),
          WHITE, "rubber", "Torso", .012, rot=(0,0,20))
    for w,h in [(.026,.071),(.067,.026)]:
        m.box("Cross", (.098,-.166,.317), (w,.011,h), "F6384E", "ceramic",
              "Torso", .003, rot=(0,0,20))
    m.tube("Stethoscope", [(-.124,-.091,.464),(-.156,-.129,.412),(-.154,-.132,.339),
           (-.119,-.16,.269),(-.084,-.177,.257),(-.045,-.178,.294),(-.044,-.181,.362)],
           .012, "156376", "rubber", "Torso")
    m.ell("Chest piece", (-.045,-.189,.369), (.033,.018,.034), "86B8C4", "metal", "Torso")
