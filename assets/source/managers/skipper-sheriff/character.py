"""Skipper, the county sheriff ferrying evacuees across the lake."""
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from space_crew import human, face, star, lapels, SIDES, GOLD


def character(m):
    umber, felt, hair = "804322", "CA8241", "E4DBCA"
    human(m, "C97D52", "E4AE71", legs="684034", boots="663325")
    face(m, hair, "D56F46", brow=16, eye=.035, smile=None)
    m.ell("Silver beard", (0,-.042,.598), (.243,.201,.158), "BDBCC6")
    m.ell("Grey hair", (0,.113,.718), (.281,.155,.225), hair)
    for s, _ in SIDES:
        m.ell("Whiskers", (s*.219,-.122,.652), (.047,.068,.124), "BDBCC6",
              rot=(14, s*14, s*12))
        m.ell("Handlebar", (s*.086,-.234,.589), (.106,.048,.04), hair, rot=(10,-s*8,s*17))
        m.ell("Lip end", (s*.167,-.202,.612), (.05,.028,.023), hair, rot=(5,-s*31,s*26))
    m.ell("Nose tip", (0,-.265,.648), (.044,.037,.033), "DF7C58", "skin")
    # Wide battered Stetson with an upward curl on either side.
    brim = m.lathe("Rolled brim", (0,-.019,.837), [(-.021,.285,.291),(-.018,.406,.34),
            (-.008,.432,.351),(.011,.435,.353),(.018,.403,.333),(.02,.291,.275)],
            felt, sides=32 if m.low else 64)
    for v in brim.data.vertices:
        v.co.z += .083*(v.co.x/.43)**4
    brim.data.update()
    m.lathe("Crown", (0,-.008,.847), [(0,.279,.26),(.053,.275,.247),(.163,.237,.214),
            (.204,.215,.194),(.219,.19,.173),(.222,.155,.136),(.195,.093,.071)],
            felt, rot=(3,0,0), sides=24 if m.low else 48)
    m.lathe("Hat band", (0,-.014,.87), [(0,.281,.259),(.08,.276,.251)], umber, "leather")
    star(m, 0,-.292,.93,.066,GOLD,"Head",6)
    lapels(m, umber, "C88348")
    m.box("Bolo", (0,-.169,.305), (.031,.014,.175), umber, "leather")
    m.ell("Turquoise", (0,-.187,.372), (.033,.018,.041), "34BDB3", "ceramic", "Torso")
    star(m,.114,-.161,.338,.051,GOLD,"Torso",6)
    m.lathe("Leather belt", (0,0,.209), [(-.026,.211,.163),(.026,.214,.166)],
            "533528","leather","Torso")
    m.box("Belt buckle", (0,-.169,.208), (.092,.029,.054), GOLD, "ceramic")
