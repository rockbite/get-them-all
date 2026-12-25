"""Bolt, the night mechanic keeping the Moon Express running."""
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from space_crew import human, face, GOLD, SIDES


def character(m):
    hair, denim, sky, red = "B6441D", "254267", "5D9DBC", "DE3929"
    human(m, "FFC083", denim, sleeves=sky, hands="894E2D", boots="743721")
    face(m, hair, "F68356", smile=None, brow=-9, eye=.037, freckles=True)
    m.ell("Ginger hair", (0,.098,.745), (.292,.186,.253), hair)
    for s, _ in SIDES:
        m.ell("Sideburns", (s*.242,-.101,.741), (.044,.072,.087), hair)
        m.ell("Walrus moustache", (s*.068,-.246,.599), (.084,.033,.047), hair,
              rot=(12,s*15,s*17))
        m.ell("Straps", (s*.103,-.133,.415), (.031,.022,.097), denim,
              rot=(8,-s*10,s*18), bone="Torso")
        m.ell("Rivet", (s*.097,-.157,.353), (.014,.006,.015), GOLD, "ceramic", "Torso")
    m.ell("Nose tip", (0,-.276,.652), (.042,.035,.035), "EF7955", "skin")
    m.lathe("Striped engineer cap", (0,-.006,.839),
            [(-.016,.26,.24), (.021,.304,.274),(.078,.316,.277), (.12,.305,.265),
             (.156,.28,.235),(.174,.218,.176),(.18,.126,.103)], sky, rot=(1,-6,0), sides=24 if m.low else 56)
    m.lathe("Hatband", (0,-.011,.851), [(-.03,.278,.25),
             (-.027,.288,.256),(.011,.312,.279),(.02,.306,.275)], denim, rot=(1,-6,0))
    m.ell("Visor", (0,-.225,.829), (.236,.132,.025), denim, "cloth", rot=(3,-6,0))
    if not m.low:
        for s in (-1,1):
            m.tube("Hickory stripe", [(s*.156,-.247,.87+s*.016), (s*.156,-.245,.951+s*.016),
                   (s*.149,-.208,.989+s*.016), (s*.086,-.166,1.013+s*.009)], .008, "AACFDD")
    m.ell("Enamel pin", (0,-.274,.937), (.058,.016,.061), GOLD, "ceramic")
    m.patch("Lightning bolt", [(x,-.296,z+.937) for x,z in [(.023,.05),(-.038,-.003),
            (-.006,-.003),(-.019,-.048),(.039,.011),(.012,.011)]], red, "ceramic", "Head")
    m.lathe("Neckerchief", (0,0,.461), [(-.036,.172,.16),(-.01,.18,.161),
            (.03,.165,.134)], red, "cloth", "Torso")
    m.box("Bib pocket", (0,-.159,.278), (.168,.025,.11), "38678B")
    m.box("Pocket seam", (0,-.176,.33), (.176,.016,.021), sky)
    m.tube("Wrench", [(.013,-.176,.33),(.062,-.174,.401)], .014, "B1C4DA", "metal","Torso")
    m.tube("Open jaw", [(.05,-.173,.439), (.037,-.173,.401), (.073,-.173,.38),
            (.108,-.173,.4)], .015, "B1C4DA", "metal","Torso")
