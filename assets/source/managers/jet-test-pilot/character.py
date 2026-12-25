"""Jet, a salt-flat test pilot who saw the ship go down."""
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from space_crew import human, face, headset, star, SIDES, IVORY, BOOT, GOLD


def character(m):
    red, hair, cream = "DE3928", "4A2826", "FFE6AF"
    human(m, "E89661", "894929", legs="314554", hands="5D3024", ears=False)
    face(m, hair, "DB714B", brow=13, eye=.039)
    # Candy-red flight helmet and a single cream racing stripe.
    m.lathe("Shell", (0, -.008, .793), [(-.012,.259,.237), (.016,.296,.27),
            (.047,.302,.276), (.085,.293,.267), (.131,.269,.248), (.16,.248,.23),
            (.193,.208,.194), (.217,.168,.154),
            (.24,.103,.091), (.25,.03,.028)], red, "ceramic", sides=24 if m.low else 56)
    m.ell("Liner", (0, .092, .727), (.286, .187, .232), hair, "leather")
    m.lathe("Rolled binding", (0, -.008, .805),
            [(-.025, .291, .27), (-.017,.309,.285), (.012,.311,.287),
             (.017,.292,.267)], BOOT, "leather", sides=22 if m.low else 44)
    m.tube("Racing stripe", [(0,y,z) for y,z in [(-.274,.83),(-.27,.878),(-.235,.951),
           (-.157,1.008),(-.094,1.03),(-.01,1.04),(.1,1.026),(.2,.97),(.254,.894)]],
           .03, IVORY, "ceramic")
    for s, _ in SIDES:
        m.ell("Sideburn", (s*.235, -.131, .756), (.042, .052, .086), hair)
        angle = (-29, 0, s*25)
        for name, x, y, z, width, depth, height, col, finish in [
            ("Rim", .129, -.235, .919, .13, .044, .091, cream, "leather"),
            ("Lens", .138, -.257, .935, .111, .034, .074, "204459", "lens")]:
            m.ell(name, (s*x,y,z), (width,depth,height), col, finish, rot=angle)
        if not m.low:
            m.ell("Sky", (s*.148-.024, -.279-s*.008, .968),
                  (.039, .009, .011), "85DDE7", "lens", rot=(-35, -15, s*22))
    m.box("Bridge", (0,-.273,.906), (.085,.038,.037), BOOT, "leather", "Head")
    headset(m, red, BOOT, cream, mic=True)
    m.lathe("Fleece", (0, 0, .439), [(-.036,.17,.15),(-.017,.2,.172),
            (.019,.195,.173),(.036,.15,.137)], cream, "cloth", "Torso")
    m.box("Zipper", (0,-.157,.286), (.015,.012,.244), GOLD, "metal")
    m.box("Name tape", (.09,-.149,.331), (.102,.019,.056), "392936",
          "leather", "Torso", .008, rot=(0, 0, 21))
    star(m, .086, -.169, .332, .027)
