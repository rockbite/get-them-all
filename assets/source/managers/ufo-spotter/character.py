"""Spotter with a tiered spun-metal saucer and binoculars in the event reference."""

from math import cos, sin, tau


def character(m):
    m.body(coat="35375F", sleeves="41436F", legs="292B46", hands="353437")
    # Wide disc tapers into a separately rolled crown. Each step reads at thumbnail size.
    m.lathe("Saucer underside", (0,-.004,.826), [
        (-.032,.259,.240),(-.016,.309,.284),(.000,.364,.332),
        (.011,.369,.338),(.018,.362,.332)], "8D8298", "metal", sides=24 if m.low else 48)
    m.lathe("Spun lavender hull", (0,-.004,.826), [
        (.011,.366,.334),(.021,.368,.335),(.035,.351,.322),(.078,.280,.258),
        (.084,.277,.251),(.087,.275,.25),(.091,.257,.235),(.114,.226,.208),
        (.133,.187,.173),(.136,.185,.171),(.139,.176,.160),(.171,.119,.112),
        (.178,.109,.100)], "B9AFCC", "metal", sides=24 if m.low else 48)
    for height,radius in [(.086,.278),(.137,.186)]:
        m.lathe("Rolled stepped rim",(0,-.004,.826),[(height-.005,radius,radius*.916),
            (height-.002,radius+.003,(radius+.003)*.916),(height+.003,radius,radius*.916)],
            "867F9D","metal",sides=20 if m.low else 44)
    m.lathe("Cabin dark seal",(0,-.004,1.004),[
        (-.004,.096,.089),(.003,.096,.089),(.008,.091,.085)],"6A7187","rubber")
    m.lathe("Turquoise observation dome",(0,-.004,1.008),[
        (0,.091,.084),(.015,.088,.080),(.037,.073,.068),(.051,.046,.042),
        (.056,.019,.018)],"68CFC8","ceramic")
    for i in range(8):
        a=tau*i/8
        m.ell("Nickel hull fastener",(.329*sin(a),-.004-.301*cos(a),.866),
              (.023,.021,.016),"DAD7D1","metal")

    def panel(name,points,tint,lift):
        m.patch(name,[(x,m.coat_point(x,z,lift),z) for x,z in points],tint)
    for sign, lr in ((-1,"L"),(1,"R")):
        arm="Arm."+lr
        m.lathe("Aqua sleeve binding",(sign*.214,-.006,.263),
                [(0,.052,.056),(.005,.058,.061),(.015,.061,.064)],
                "75CAD5","cloth",arm,rot=(0,-sign*19,0))
        path=[(sign*.137,-.089,.480),(sign*.117,-.127,.439),(sign*.060,-.151,.413),(0,-.160,.400)]
        m.tube("Raised turquoise lapel piping",path,.007,"7BCEDD","leather","Torso")
        m.tube("Binocular sling",[(sign*.130,-.091,.465),(sign*.113,-.141,.411),
                                 (sign*.088,-.165,.347),(sign*.063,-.188,.305)],.009,"272931","leather","Torso")
        m.box("Binocular strap keeper",(sign*.095,-.162,.361),(.016,.015,.035),
              "B8B7B2","metal","Torso",.003,rot=(-10,sign*15,0))
        # The barrels point nearly forward, allowing the blue lenses to catch the studio strip light.
        center=(sign*.060,-.177,.290)
        m.lathe("Binocular barrel",center,[(0,.044,.047),(.012,.050,.052),(.094,.053,.055),(.106,.048,.051)],
                "393942","rubber","Torso",rot=(102,0,0),sides=12 if m.low else 24)
        m.lathe("Pewter objective ring",center,[(.093,.053,.055),(.103,.055,.057),(.110,.048,.050)],
                "585964","metal","Torso",rot=(102,0,0))
        m.lathe("Jade optic",center,[(.106,.044,.046),(.113,.042,.044),(.121,.033,.035),(.124,.018,.020)],
                "218E8D","lens","Torso",rot=(102,0,0))
        m.box("Cargo pocket",(sign*.116,-.056,.116),(.088,.028,.042),
              "35374E","cloth","Leg."+lr,.006)
    m.box("Binocular bridge",(0,-.204,.286),(.064,.029,.022),"3C3E46","metal","Torso",.007)
    panel("Bright zipper",[(-.005,.16),(.005,.16),(.006,.405),(-.006,.405)],"78BEC4",.009)
    m.box("Square silver collar clasp",(0,-.155,.405),(.062,.020,.046),
          "CFD1CA","metal","Torso",.010)
