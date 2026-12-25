"""Orion, a federal agent who would like the negatives back."""
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from space_crew import dome, human, face, lapels, hairline, SIDES, IVORY, GOLD


def character(m):
    black, hair, skin = "222139", "2B232E", "AE6039"
    human(m, skin, black, legs=black, hands="393546", boots="19192B")
    face(m, hair, "9D472E", eye=0, smile=.001)
    hairline(m, hair, height=1.046)
    dome(m, "Quiff", (-.059,-.143,.947), (.231,.15,.106), hair, rot=(0,14,4))
    m.ell("Part", (.166,-.089,.887), (.113,.136,.094), "382C34", rot=(0,24,5))
    for s, _ in SIDES:
        m.ell("Grey streak", (s*.242,-.105,.782), (.04,.057,.077), "71616A",
              rot=(-30,0,s*13))
        # Broad brow line tapering into rounded, smoke-blue lenses.
        for name, k, dy, color in [("Frame", 1, 0, "13111B"), ("Glass", .84, .015, "252C49")]:
            shape = [(-.12,.067),(.117,.067),(.116,.011),(.101,-.047),(.081,-.075),
                     (.047,-.087),(-.042,-.087),(-.082,-.073),(-.102,-.035)]
            shade = m.patch(name, [(x*k, 0, z*k) for x,z in shape], color,
                            "lens", "Head", depth=.012 if dy else .035)
            shade.location = (s*(.13+.4*dy), -.28-dy, .71)
            shade.rotation_euler = (0, -s*.09, s*.384)
        if not m.low:
            m.box("Reflected strip", (s*.144-.048, -.302-s*.02, .722),
                  (.022,.009,.069),"617898","lens","Head",.004,rot=(0,27,s*22))
        m.tube("Arm", [(s*.226,-.22,.733),(s*.278,-.141,.731),(s*.292,-.018,.715)],
               .017,"191823","leather")
    m.box("Bridge", (0,-.303,.717), (.074,.03,.035),"16141E","rubber","Head")
    m.ell("Earpiece", (.296,-.041,.68), (.025,.036,.047),"272238","ceramic")
    m.tube("Coiled ear wire", [(.304,-.041,.65),(.291,-.034,.595),(.26,-.024,.551),
           (.215,.012,.505),(.117,.05,.422)], .009, "C9CCD7","rubber")
    lapels(m,"FFFAEF","37364B")
    m.patch("Tie", [(x,-.182,z) for x,z in [(-.027,.448),(.027,.448),(.012,.402),(.023,.315),
            (0,.282),(-.023,.315),(-.012,.402)]], "C22F3D","cloth")
    m.box("Credentials", (.11,-.148,.302), (.089,.019,.109), IVORY, "ceramic",
          "Torso", .009, rot=(0,0,18))
    m.box("Redacted", (.11,-.161,.326), (.084,.009,.025), "D84B41", "cloth", rot=(0,0,18))
    m.ell("Seal", (.104,-.165,.284), (.022,.008,.022), GOLD, "ceramic", "Torso")
