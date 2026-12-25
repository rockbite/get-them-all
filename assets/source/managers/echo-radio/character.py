"""Echo, a late-night radio host recording the first signal."""
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from space_crew import dome, human, face, strap, headset, SIDES, GOLD, IVORY, INK, sin, cos, pi


def character(m):
    hair, coat, aqua = "FFAB3B", "8646AC", "34D2CC"
    human(m, "FFBB8C", coat, legs="383477", sleeves="C25092", boots="783150", ears=False)
    face(m, "874329", "F7825E", brow=-5, eye=.043, smile=.023, blush="F47D73")
    # A blowout and a side ponytail pinned behind the headphones.
    dome(m, "Bangs", (0, .028, .824), (.299, .258, .209), hair)
    m.ell("Side ponytail", (.251,.16,.794), (.124,.134,.226), "E77C22",
          rot=(22,-14,0))
    m.ell("Hair tie", (.199,.161,.949), (.09,.088,.076), aqua, "ceramic")
    dome(m, "Sweep", (-.092,-.166,.916), (.202,.118,.109), hair, rot=(0,-18,17))
    m.ell("Curl", (.158,-.143,.882), (.119,.097,.098), "FF962F", rot=(0,37,11))
    m.ell("Lock", (.204,-.117,.821), (.059,.068,.119), "FF962F", rot=(0,-27,25))
    for s, _ in SIDES:
        m.ell("Bob", (s*.173,.069,.656), (.116,.146,.158), "E97F23")
        if not m.low:
            m.tube("Lash", [(s*.13,-.245,.725),(s*.161,-.226,.748)], .009, INK)
    headset(m, aqua, "43254F", GOLD)
    m.tube("Headband", [(.312*sin(a), 0, .739+.311*cos(a)) for a in
           [pi*i/20 for i in range(-10,11)]], .024, "433260", "leather")
    m.lathe("Windbreaker collar", (0,0,.438), [(-.034,.172,.163),(.018,.21,.175),
            (.043,.187,.16)], aqua, "cloth", "Torso")
    strap(m, INK)
    m.box("Tape recorder", (0,-.176,.294), (.226,.082,.152), GOLD, "ceramic","Torso", .02)
    m.box("Tape window", (-.023,-.222,.295), (.145,.019,.082), INK, "rubber")
    for x in (-.058,.012):
        m.ell("Reel", (x,-.235,.294), (.025,.007,.025), IVORY, "ceramic", "Torso")
    m.box("Record", (.077,-.224,.313), (.036,.021,.036), "F13236", "ceramic")
    m.tube("Headphone cable", [(.32,-.069,.667),(.297,-.142,.531),(.248,-.178,.431),
           (.174,-.199,.375),(.085,-.185,.379)], .009, "34263E","rubber","Torso")
