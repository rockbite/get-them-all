"""Fossil ranger wearing a carved jade raptor hood, knotted scarf and coiled rope."""

from math import cos, sin, pi, tau, radians
from mathutils import Matrix


def hood(m):
    # Cross sections from the dinosaur's nose past the brow to the nape. The
    # rear ends dip low along the sides without covering the keeper's charcoal face.
    sections=[
        (-.375,.080,.855,.888),(-.348,.145,.854,.921),(-.311,.191,.857,.950),
        (-.257,.226,.861,.968),(-.192,.255,.867,1.000),(-.122,.271,.873,1.032),
        (-.032,.284,.866,1.057),(.068,.277,.827,1.057),(.137,.257,.777,1.040),
        (.200,.242,.695,.993),(.246,.184,.680,.938),(.266,.094,.716,.873),
        (.273,.018,.756,.796)]
    sides=8 if m.low else 16
    verts=[];faces=[]
    for layer in [0,1]:
        start=len(verts)
        for y,width,base,top in sections:
            if layer:
                width*=.95;base+=.007;top-=.012
            for i in range(sides+1):
                a=pi*i/sides
                verts.append((width*cos(a),y,base+(top-base)*sin(a)**.68))
        for j in range(len(sections)-1):
            for i in range(sides):
                n=start+j*(sides+1)+i
                face=(n,n+1,n+sides+2,n+sides+1)
                faces.append(face if layer else tuple(reversed(face)))
    inner=len(verts)//2
    for j in range(len(sections)-1):
        n=j*(sides+1)
        for i in (0,sides):
            a=n+i;b=a+sides+1;faces.append((a,b,b+inner,a+inner))
    for j in (0,len(sections)-1):
        n=j*(sides+1)
        for i in range(sides):
            a=n+i;faces.append((a,a+inner,a+inner+1,a+1))
    m.mesh("Jade carved skull",verts,faces,"537E72","cloth")
    for side in (-1,1):
        # Dark, cone-shaped sockets cradle the spherical brass inlays.
        m.ell("Sculpted eye recess",(side*.239,-.144,.951),(.060,.073,.064),
              "385D55","cloth",rot=(0,side*18,0))
        m.ell("Polished brass inlay",(side*.275,-.151,.962),(.042,.040,.040),
              "D4AC54","metal")
        m.tube("Raised dinosaur brow",[(side*.215,-.226,.924),(side*.224,-.208,.971),
                (side*.231,-.165,1.002),(side*.252,-.117,1.006),(side*.273,-.092,.971)],
               .017,"60857A","cloth")
        m.ell("Nostril shadow",(side*.104,-.315,.934),(.016,.022,.023),"324F49","cloth",rot=(18,-side*30,0))
        for y,x,root,length,radius in [(-.338,.125,.867,.068,.027),
                                       (-.248,.216,.873,.077,.029),(-.089,.268,.884,.112,.038)]:
            m.lathe("Ivory skull tooth",(side*x,y,root),[
                (-length,.003,.003),(-length*.82,radius*.45,radius*.43),
                (-length*.38,radius*.83,radius*.73),(-.006,radius,radius*.85),
                (.013,radius*.83,radius*.78)],"E7DABC","ceramic",rot=(-8,side*8,0))
    for y,z,scale in [(-.131,1.004,.65),(-.049,1.033,.89),(.046,1.046,1.0),
                      (.131,1.018,.87),(.194,.981,.72),(.237,.931,.52)]:
        # Flat-sided, swept-back scutes. Their edges are rounded along the crest.
        rings=[(0,.046,.066),(.021,.046,.065),(.054,.041,.057),
               (.080,.026,.038),(.094,.011,.022)]
        m.lathe("Curved crest scute",(0,y,z),
                [(h*scale,x*scale,d*scale) for h,x,d in rings],"476D62","cloth",
                rot=(-23,0,0),sides=7 if m.low else 12)


def character(m):
    m.body(coat="445A49",sleeves="526750",legs="354638")
    hood_start=len(m.parts)
    hood(m)
    # Present the sculpted profile and brass eye on the same side as the concept.
    turn=Matrix.Rotation(radians(-22),4,'Z')
    for part in m.parts[hood_start:]:
        part.location=turn @ part.location
        part.rotation_euler=(turn @ part.rotation_euler.to_matrix().to_4x4()).to_euler()
    def panel(name,points,tint,lift):
        m.patch(name,[(x,m.coat_point(x,z,lift),z) for x,z in points],tint)
    for s,lr in ((-1,"L"),(1,"R")):
        leg="Leg."+lr
        m.lathe("Dark trail boot",(s*.097,-.005,0),[(0,.031,.039),(.007,.045,.055),
            (.034,.065,.076),(.067,.073,.080),(.081,.064,.072)],"353437","leather",leg)
        for name,z0,z1,tint,lift in [("Bellow pocket",.267,.355,"506353",.011),
                                     ("Pocket flap",.323,.359,"546B57",.018)]:
            panel(name,[(s*.045,z0+.004),(s*.139,z0),(s*.140,z1),(s*.046,z1+.004)],tint,lift)
        m.ell("Bronze pocket snap",(s*.095,m.coat_point(s*.095,.335,.021),.335),
              (.008,.006,.009),"9C9065","metal","Torso")
    panel("Jacket seam",[(-.009,.16),(.009,.16),(.012,.460),(-.012,.460)],"405443",.007)
    # A diagonally cut long scarf end and the knot silhouette identify the outfit.
    m.lathe("Wrapped amber scarf",(0,-.012,.465),[(-.040,.108,.097),
            (-.022,.132,.122),(.008,.139,.125),(.026,.125,.109)],"DD952F","cloth","Torso")
    panel("Amber neckerchief",[(-.113,.468),(-.035,.400),(.012,.368),(.100,.460),(.080,.478)],
          "EBAC48",.032)
    m.ell("Scarf knot",(.106,.029,.473),(.043,.044,.037),"CE8627","cloth","Torso")
    m.ell("Trailing scarf ends",(.141,.050,.463),(.060,.029,.022),"DB9531","cloth","Torso",rot=(0,21,12))
    for a,b in [(-.151,-.080),(-.080,.004),(.004,.085),(.085,.155)]:
        panel("Tan crossbody harness",[(a,.345-.67*a),(b,.345-.67*b),
                (b,.378-.67*b),(a,.378-.67*a)],"C5A373",.026)
    m.box("Brass strap buckle",(-.054,-.177,.398),(.069,.020,.061),
          "D0AA54","metal","Torso",.008,rot=(0,-35,0))
    m.box("Buckle opening",(-.054,-.187,.398),(.044,.010,.036),
          "B28E62","leather","Torso",.004,rot=(0,-35,0))
    m.box("Trail satchel",(.146,-.099,.215),(.130,.069,.123),
          "AB8052","leather","Torso",.024,rot=(0,6,-19))
    for i in range(3):
        x=.135+i*.006;z=.205+i*.006
        loop=[(x+(.041-i*.003)*cos(ang),-.160-.004*i,
               z+(.065-i*.004)*sin(ang)) for ang in [tau*k/20 for k in range(21)]]
        m.tube("Coiled flax lasso",loop,.009,"D7AF72","cloth","Torso")
    m.tube("Keeper rope tie",[(.104,-.154,.257),(.133,-.179,.263),
           (.156,-.179,.252),(.167,-.160,.242)],.010,"B38A56","leather","Torso")
