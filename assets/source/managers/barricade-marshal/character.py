"""Patient Zero, the capped glass isolation-jar patient in the Sunburst Zombie study.

The existing directory is the award ID. Glass is drawn with curved inner and
outer edge reflections so the original opaque single-pass manager material
can show the charcoal head, suspended droplets and scene through the window.
"""
from math import pi, sin, cos, radians
from pathlib import Path
import sys
import bpy
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from rescue_parts import surface


def character(m):
    bone = "Head"
    cream, mint, ink = "E5DCCD","A5BFA7","353635"
    m.body(coat=cream,sleeves=cream,legs="494943",head=ink,head_scale=(.71,.74,.74))
    # Shape the gown as a single A-line shell, held clear of the feet.
    for piece in list(m.parts):
        if piece.name in {"Coat", "Face", "Leg L", "Leg R"}:
            m.parts.remove(piece)
            bpy.data.objects.remove(piece,do_unlink=True)
    m.ell("Face",(-.010,-.043,.690),(.195,.170,.195),ink,"skin",bone,rot=(1,-11,-3))
    gown = [(.125,.189,.145),(.133,.203,.152),(.160,.205,.152),(.225,.188,.142),
            (.320,.160,.126),(.408,.145,.112),(.473,.118,.097)]
    m.lathe("Ivory isolation gown",(0,0,0),gown,cream,"cloth","Torso")
    m.lathe("Mint hem tape",(0,0,0),[(.150,.204,.154),(.154,.206,.155),
        (.166,.205,.154),(.168,.204,.152)],mint,"cloth","Torso")
    for side,lab in [(-1,"L"),(1,"R")]:
        leg="Leg."+lab
        m.lathe("Cream legging",(side*.091,-.004,0),[(.051,.049,.055),(.089,.061,.060),
            (.140,.062,.065),(.192,.064,.067)],"DED5C2","cloth",leg,sides=12 if m.low else 24)
        m.lathe("Cream recovery boot",(side*.091,-.012,0),[(.001,.051,.072),(.008,.073,.085),
            (.036,.076,.091),(.060,.073,.083),(.081,.057,.061),(.100,.050,.052)],
            cream,"leather","Leg."+lab,sides=12 if m.low else 24)
        m.lathe("Graphite outsole",(side*.091,-.013,0),[(.001,.052,.074),(.003,.073,.089),
            (.011,.075,.088)],"494843","rubber","Leg."+lab,sides=12 if m.low else 24)


    n = 18 if m.low else 40
    m.lathe("Isolation collar",(0,-.003,0),[(.446,.193,.170),(.455,.219,.185),
        (.471,.247,.212),(.500,.257,.220),(.517,.252,.216),(.523,.231,.195)],
        "E6DECD","ceramic",bone,sides=n)
    m.lathe("Convex clear base lip",(0,-.003,0),[(.519,.229,.194),(.524,.245,.203),
        (.532,.251,.215),(.539,.247,.213)],"C4C9BE","lens",bone,sides=n)
    # Do not cap the top of these annular lips: the head sits inside them.
    profile=[(.535,.241,.207),(.545,.253,.215),(.563,.263,.225),(.617,.269,.229),
        (.858,.270,.229),(.902,.264,.225),(.935,.247,.210),(.959,.222,.190),
        (.974,.187,.163),(.982,.164,.147),(.990,.160,.145)]
    def point(z,rx,ry,angle,lift=0):
        # Subtly flattened front and sides match the glass medication bottle.
        x,y=sin(angle),-cos(angle)
        return ((rx+lift)*(abs(x)**.76)*(1 if x>=0 else -1),
                -.003+(ry+lift)*(abs(y)**.76)*(1 if y>=0 else -1),z)
    def glass_band(name,theta,arc,color,start=0,last=11,offset=.001):
        n=4 if m.low else 7
        rows=[[point(z,rx,ry,radians(theta+arc*(i/(n-1)-.5)),offset)
               for i in range(n)] for z,rx,ry in profile[start:last]]
        surface(m,name,rows,color,"lens",bone,loop=False)
    # Contiguous specular bands wrap towards the back as the jar rounds off.
    for theta in [-69,106]:
        glass_band("Thick clear jar wall",theta,17,"BEC0B4")
        glass_band("Bottle edge reflection",theta-4,8,"E1DFD0",offset=.003)
        glass_band("Narrow glass glint",theta-6,2.2,"F9F5E7",1,10,.005)
    glass_band("Left inner optical reflection",-44,4.5,"E1E4D9",1,9,.003)
    glass_band("Right inner optical reflection",83,2.6,"DBDDCC",1,10,.003)
    # Soft reflected softbox patches imply a sealed front window over the dark face.
    for label,cx,cy,cz,rx,rz in [
        ("Front window key reflection",-.122,-.197,.892,.031,.020),
        ("Front window rim light",.132,-.179,.912,.018,.009),
    ]:
        m.ell(label,(cx,cy,cz),(rx,.003,rz),"F5F2E5","lens",bone,rot=(14,-19,-18))
    # Carefully placed thin glass shoulders preserve an entirely open face.
    for z,rx,ry in [profile[1],profile[2],profile[-2]]:
        points=[point(z,rx,ry,2*pi*i/n) for i in range(n+1)]
        m.tube("Blown-glass round shoulder",points,.0042,"D6D5C3","lens",bone)
    m.lathe("Stopper dark seal",(0,0,0),[(.981,.161,.146),(.985,.174,.153),(.993,.174,.154),
             (.996,.158,.144)],"797567","rubber",bone,sides=n)
    m.lathe("Base of ceramic stopper",(0,0,0),[(.994,.172,.153),(.998,.184,.164),
             (1.003,.188,.166),(1.029,.187,.167),(1.034,.180,.162)],"E7DFD2","ceramic",bone,sides=n)
    m.lathe("Round ivory lid",(0,-.001,0),[(1.031,.148,.136),(1.037,.149,.136),
             (1.064,.148,.134),(1.073,.138,.128)],"F2EADD","ceramic",bone,sides=n)
    m.box("Chartreuse snap latch",(.096,-.128,1.022),(.043,.033,.091),"ADBD4C","ceramic",bone,.008,rot=(0,-4,18))
    m.box("Latch projection",(.095,-.140,.997),(.046,.029,.027),"AAB94A","ceramic",bone,.006,rot=(0,-4,18))
    m.box("Latch top tab",(.082,-.113,1.059),(.040,.055,.024),"BDD052","ceramic",bone,.006,rot=(0,-4,20))

    lime="C0EB58"
    for idx,(x,y,z,r) in enumerate([(-.094,-.139,.846,.032),(-.123,-.168,.763,.017),
                                    (-.083,-.199,.685,.010),(.165,-.106,.557,.020),(.184,-.083,.571,.009)]):
        m.ell("Suspended specimen droplet "+str(idx),(x,y,z),(r,r,r),lime,"lens",bone)
        if r>=.016:
            m.ell("Droplet soft white glint",(x-.21*r,y-.75*r,z+.39*r),(.37*r,.15*r,.26*r),
                  "F4FFC4","ceramic",bone)

    # The oversized hanging barcode tag is the second silhouette landmark.
    x,y,z=.162,-.178,.325
    m.tube("Specimen lanyard",[(.115,-.167,.497),(.137,-.209,.485),(.157,-.218,.459),
            (.163,-.209,.435),(.159,-.196,.422)],.012,"34342F","rubber","Torso")
    m.box("Lime specimen tag",(x,y,z),(.113,.031,.212),"C4CA53","ceramic","Torso",.012,rot=(0,-13,6))
    from mathutils import Euler, Vector
    rot=Euler((0,radians(-13),radians(6))).to_matrix()
    def on_tag(local):
        return Vector((x,y,z))+rot@Vector(local)
    m.ell("Eyelet",on_tag((0,-.020,.080)),(.013,.006,.013),"585B42","metal","Torso",rot=(0,-13,6))
    bars=[(-.076,.004),(-.063,.010),(-.047,.005),(-.031,.010),(-.016,.004),(-.001,.010),
          (.016,.005),(.030,.009)]
    for h,height in bars:
        m.box("Barcode ink",on_tag((0,-.018,h)),(.067,.005,height),"333633","rubber","Torso",.0007,rot=(0,-13,6))
