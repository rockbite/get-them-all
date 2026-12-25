"""Quilted tunnelling suit, copper hardhat and ceramic lamp based on the Sunburst portrait."""

from math import sin, cos, pi


def character(m):
    m.body(coat="A94F36", sleeves="A4533F", legs="303446", hands="DCCDAD")
    gold="E39A37"
    m.lathe("Copper impact shell",(0,0,.812),[
        (.005,.285,.262),(.030,.294,.269),(.083,.278,.255),(.147,.242,.225),
        (.194,.183,.173),(.221,.114,.113),(.234,.035,.038)],gold,"ceramic")
    m.lathe("Rolled brim",(0,-.012,.812),[(-.014,.289,.281),(-.010,.315,.306),
        (-.001,.322,.312),(.009,.320,.309),(.017,.309,.296),(.020,.292,.274)],"E59935","ceramic")
    m.lathe("Graphite lamp band",(0,0,.812),[(.028,.295,.271),(.035,.299,.273),
        (.059,.296,.271),(.064,.291,.268)],"343239","rubber")
    # Reinforcing spine arches from front lip to back lip.
    verts=[];faces=[];steps=10 if m.low else 24
    for i in range(steps+1):
        a=.09+(pi-.18)*i/steps
        for x,lift in [(-.052,0),(-.044,.014),(-.030,.024),(.030,.024),(.044,.014),(.052,0)]:
            verts.append((x,-(.264+lift)*cos(a),.816+(.232+lift)*sin(a)))
        if i:
            for j in range(5):
                v=6*(i-1)+j;faces.append((v,v+1,v+7,v+6))
    m.mesh("Broad cast crown rib",verts,faces,"E69B37","ceramic")
    for side,lr in ((-1,"L"),(1,"R")):
        m.ell("Earmuff seal",(side*.270,-.004,.738),(.047,.118,.101),"343239","rubber")
        m.ell("Rust enamel ear cup",(side*.298,-.004,.738),(.034,.104,.093),"A54D38","ceramic")
        m.ell("Ear cup cap",(side*.316,-.010,.738),(.020,.081,.070),"B25843","leather")
        m.ell("Bronze hat rivet",(side*.203,-.190,.911),(.020,.024,.020),"946733","metal")
        m.ell("Shaped copper shoulder pad",(side*.169,-.018,.425),(.059,.100,.032),
              "B76C32","leather","Arm."+lr,rot=(0,side*18,0))
        m.lathe("Navy sleeve cuff",(side*.214,-.006,.259),[(0,.053,.057),(.006,.060,.061),(.055,.065,.066)],
                "343846","cloth","Arm."+lr,rot=(0,-side*19,0))
        m.box("Belt tool pouch",(side*.125,-.141,.223),(.087,.051,.093),
              "323034","leather","Torso",.017,rot=(0,0,side*18))
        m.box("Pouch lid",(side*.127,-.164,.241),(.080,.018,.042),
              "454147","leather","Torso",.008,rot=(0,0,side*18))
    # Three front-facing concentric rings give the lamp a raised bezel, gasket and pale lens.
    axis=(90,0,0)
    center=(0,-.264,.920)
    for name,rings,tint,mat in [
        ("Lamp rubber cradle",[(0,.114,.114),(.023,.114,.114),(.036,.103,.103)],"272A2D","rubber"),
        ("Aged brass bezel",[(.023,.107,.107),(.039,.108,.108),(.053,.093,.093)],"B17F45","metal"),
        ("Ivory reflector",[(.049,.089,.089),(.060,.084,.084),(.070,.059,.059),(.075,.023,.023)],"FFE1A4","ceramic")]:
        m.lathe(name,center,rings,tint,mat,rot=axis)
    def panel(name,points,tint,lift):
        m.patch(name,[(x,m.coat_point(x,z,lift),z) for x,z in points],tint)
    for z in (.310,.362):
        path=[(x,m.coat_point(x,z,.006),z-.018*abs(x)/.155) for x in (-.155,-.100,0,.10,.155)]
        m.tube("Padded jacket stitching",path,.003,"874838","leather","Torso")
    for side in (-1,1):
        panel("Raised navy collar",[(0,.400),(side*.100,.449),(side*.115,.485),(side*.061,.482),(0,.454)],"303448",.014)
    # Break the diagonal at the jacket curvature so the ivory stripe follows its front.
    for a,b in [(-.174,-.095),(-.095,0),(0,.095),(.095,.174)]:
        panel("Diagonal ivory work stripe",[(a,.347-.4*a),(b,.347-.4*b),
              (b,.383-.4*b),(a,.383-.4*a)],"DCCEB0",.014)
    m.lathe("Heavy web belt",(0,0,0),[(.208,.202,.156),(.212,.208,.164),(.250,.208,.164),(.253,.204,.158)],
            "39383B","leather","Torso")
    m.box("Belt buckle",(0,-.166,.232),(.086,.031,.066),"ABAA9E","metal","Torso",.011)
    m.box("Buckle insert",(0,-.182,.232),(.053,.010,.041),"35353A","rubber","Torso",.004)
    panel("Jacket zipper",[(-.005,.254),(.005,.254),(.006,.441),(-.006,.441)],"373B45",.020)
