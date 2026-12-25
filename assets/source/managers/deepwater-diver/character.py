"""Deepwater Diver with a copper bell, brass rivets and recessed smoked portholes."""
from math import sin, cos, pi
import bpy
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from rescue_parts import boots, ring, torso_belt


def character(m):
    teal, brass, copper = "365761","BD9657","A96D4D"
    m.body(coat=teal,sleeves=teal,legs=teal,head_scale=(.80,.80,.80))
    hidden_face = m.parts.pop()
    bpy.data.objects.remove(hidden_face, do_unlink=True)
    boots(m,trim=brass)
    m.ell("Copper spun diving bell",(0,-.004,.759),(.305,.278,.294),copper,"metal")
    m.lathe("Crown valve",(0,-.005,1.034),[(0,.090,.080),(.010,.101,.091),(.038,.095,.085),
       (.045,.084,.074)],brass,"metal")
    m.lathe("Crown valve recess",(0,-.005,1.078),[(0,.060,.049),(.004,.056,.045)],"574934","metal")
    ring(m,"Rolled brass port flange",(0,-.224,.776),[(.214,.205,.023),(.219,.211,.006),
         (.216,.207,-.008),(.161,.157,-.052),(.155,.151,-.042)],brass)
    m.ell("Dark submarine viewing glass",(0,-.266,.775),(.156,.051,.151),"193740","lens")
    for i in range(8):
        a = 2*pi*i/8
        m.ell("Window rivet",(.186*cos(a),-.252,.776+.180*sin(a)),(.012,.010,.012),
              "DAB77B","metal")
    for x in [-.050,.050]:
        points=[]
        for i in range(9):
            t=i/8
            points.append((x*(.98-.13*sin(t*pi)),-.276-.044*sin(t*pi),.632+t*.291))
        m.tube("Arched window guard",points,.009,brass,"metal")
    for side in [-1,1]:
        m.ell("Side port socket",(side*.288,.008,.756),(.035,.103,.112),brass,"metal")
        m.ell("Side port glass",(side*.321,.008,.756),(.010,.078,.084),"243E46","lens")
        for i in [-1,0,1]:
            width=(1-abs(i)*.16)
            m.tube("Side window grille",[(side*.331,.008+i*.032,.756-.075*width),
                (side*.338,.008+i*.032,.756),(side*.331,.008+i*.032,.756+.075*width)],.006,brass,"metal")
        m.tube("Side window rail",[(side*.330,-.066,.756),(side*.339,.006,.756),
            (side*.330,.080,.756)],.006,brass,"metal")
    m.lathe("Diving shoulder flange",(0,.004,.466),[(-.031,.161,.133),(-.016,.196,.163),
         (.002,.205,.171),(.023,.194,.159),(.040,.168,.141)],brass,"metal","Torso")
    for i in range(7):
        a=pi*(i-3)/7
        m.ell("Collar rivet",(.179*sin(a),-.145*cos(a),.490),(.010,.011,.009),"E3B76E","metal","Torso")
    torso_belt(m,"Leather diving belt",.252,.209,.161,.049,"373A39")
    for x in [-.120,0,.120]:
        m.box("Weight belt buckle",(x,m.coat_point(x,.249,.014),.251),(.052,.028,.057),brass,"metal",bevel=.008,
              rot=(0,0,x*140))
    m.tube("Burnt orange air hose",[(.137,-.124,.475),(.157,-.145,.427),(.197,-.139,.365),(.260,-.098,.31),
         (.284,-.014,.325),(.269,.091,.409),(.203,.145,.493),(.169,.159,.560)],.018,"C97646","rubber","Torso")
    m.ell("Hose coupling",(.143,-.129,.468),(.027,.027,.029),brass,"metal","Torso")
    for side,tag in [(-1,"L"),(1,"R")]:
        m.lathe("Brass cuff",(side*.216,-.006,.284),[(0,.058,.063),(.016,.061,.064),(.024,.059,.064)],
            brass,"metal","Arm."+tag,rot=(0,-side*19,0))
