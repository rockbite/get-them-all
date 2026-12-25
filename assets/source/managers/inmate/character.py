"""Orange work uniform from the More Character Concepts sheet."""


def character(m):
    uniform = "e9782d"
    m.body(coat=uniform, legs="353332", hands="3b3938", head="464445")

    for sign, side in [(-1, "L"), (1, "R")]:
        m.lathe(
            "Coverall trouser " + side, (sign * .100, 0, 0),
            [(.041, .063, .067), (.046, .072, .074), (.075, .078, .081),
             (.152, .086, .088), (.225, .081, .083)],
            uniform, "cloth", "Leg." + side, sides=12 if m.low else 22,
        )

    def panel(name, outline, color, lift=.006):
        m.patch(name, [(x, m.coat_point(x, z, lift), z) for x, z in outline], color)

    panel("Visible cotton undershirt",
          [(-.072,.493), (.070,.493), (.040,.454), (0,.411), (-.041,.450)], "eee4d3")
    panel("Undershirt neckline",
          [(-.070,.494), (.070,.494), (.039,.466), (0,.458), (-.042,.466)],
          "403c38", .009)
    for sign, side in [(-1, "L"), (1, "R")]:
        panel("Folded collar " + side,
              [(sign*.006,.421), (sign*.044,.466), (sign*.070,.494),
               (sign*.134,.461), (sign*.112,.408), (sign*.067,.439)],
              "ee7c31", .012)
        if not m.low:
            panel("Lower pocket " + side,
                  [(sign*.073,.282), (sign*.145,.286), (sign*.143,.279),
                   (sign*.074,.275)], "df7027", .003)
    for bottom, top in [(.163,.275), (.275,.372), (.372,.422)]:
        panel("Front button placket",
              [(-.012,bottom), (.012,bottom), (.012,top), (-.008,top)],
              "e37329", .004)
    if not m.low:
        for z in [.189, .307, .395]:
            m.ell("Matching snap", (0, m.coat_point(0,z,.007), z), (.006,.003,.006),
                  "d76a21", "cloth", "Torso")

    m.box("Ivory ID patch", (.100, m.coat_point(.100,.344,.008), .344),
          (.099,.012,.060), "f7efdf", "cloth", "Torso", bevel=.0045, rot=(0,0,25))
