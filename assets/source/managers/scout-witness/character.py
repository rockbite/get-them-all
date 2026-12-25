"""Scout, the paper carrier whose instant camera caught the first landing."""
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from space_crew import human, face, strap, SIDES, BOOT, IVORY, INK


def character(m):
    red, hair, coat = "E33B32", "532934", "FFB022"
    human(m, "F3A671", coat, legs="395888", boots=red)
    face(m, hair, "E37054", brow=-7, eye=.046, freckles=True, smile=.022)
    m.ell("Shag", (0,.094,.709), (.282,.18,.244), hair)
    for s, _ in SIDES:
        m.ell("Locks", (s*.236,-.108,.771), (.057,.059,.11), hair, rot=(0,s*14,0))
        m.ell("Tufts", (s*.231,.05,.627), (.071,.086,.084), hair)
    for i in range(4):
        m.ell("Choppy bangs", (i*.103-.141,-.183+.022*(i-1.5)**2,.86+(.02 if i == 1 else 0)),
              (.058,.082,.083), hair, rot=(0,-29,0))
    m.lathe("Ball cap", (0,0,.853), [(-.008,.301,.275), (.044,.303,.272),
            (.102,.28,.24), (.163,.214,.19), (.197,.131,.117), (.209,.05,.047)],
            red, rot=(-3,0,0), sides=28 if m.low else 54)
    m.ell("Cap button", (0,.012,1.065), (.036,.036,.019), "A72323")
    m.ell("Bill", (-.068,-.232,.855), (.24,.143,.024), red, rot=(4,-5,-17))
    m.ell("Patch", (-.065,-.247,.955), (.07,.014,.064), IVORY, rot=(-26,0,-16))
    m.ell("UFO patch", (-.067,-.266,.954), (.056,.015,.016), "2A4870", rot=(-24,-14,-16))
    m.ell("Dome", (-.071,-.258,.977), (.027,.019,.021), "2A4870")
    m.box("Bandage", (.183,-.193,.614), (.084,.014,.029), IVORY, "cloth", "Head",
          .007, rot=(21,-16,40))
    m.ell("Hood", (0,.072,.458), (.239,.166,.122), coat, "rubber", "Torso")
    m.lathe("Binding", (0,0,.437), [(-.028,.177,.15),(.012,.18,.158),
            (.039,.15,.126)], "F1861B", "cloth", "Torso")
    strap(m, "753B2B")
    m.box("Instant camera", (0,-.177,.298), (.243,.102,.162), IVORY,"ceramic","Torso",.023)
    m.box("Film slot", (0,-.212,.233), (.217,.062,.052), BOOT, "rubber")
    for r,y,c in [(.061,-.23,INK),(.042,-.252,"40619A"),(.027,-.263,"191E46")]:
        m.ell("Lens", (.017,y,.309), (r,.021,r), c, "lens", "Torso")
    m.ell("Shutter", (-.082,-.229,.318), (.019,.009,.019), red,"ceramic","Torso")
    m.box("Flash", (.069,-.18,.396), (.079,.064,.045), INK, "rubber")
