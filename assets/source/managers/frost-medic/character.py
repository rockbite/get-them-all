"""Frost Medic, fitted to the Sunburst rescue lineup."""
from math import pi, cos, sin, copysign
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from rescue_parts import boots, ring, surface


def character(m):
    blue, fur, burnt = "94BBDD", "F4EADC", "C35336"
    m.body(coat=blue,sleeves=blue,legs="718FA9",head_scale=(.95,.95,.92))
    boots(m)
    # The blue hood rolls forward into a thick cream horseshoe. Its two ends nearly
    # meet at the zipper, keeping an open neck and distinct cheek silhouette.
    ring(m,"Insulated hood shell",(0,-.020,.744),[(.010,.010,.257),(.190,.191,.191),
        (.288,.280,.063),(.311,.298,-.046),(.302,.293,-.105),(.275,.266,-.161)],
        "91B5D7")
    n = 36 if m.low else 76
    rows = []
    for i in range(n+1):
        a = -pi*.477 + i*(pi*1.954)/n
        taper = min(1,.24+min(i,n-i)*.32)
        # Flat lower lip and softly irregular fur edge.
        r = (.049+.003*cos(a*5)+.0015*cos(a*17)) * taper
        rows.append([((.261+r*cos(t))*cos(a),
            -.151-.030*max(0,-sin(a))+r*sin(t),
            .742+(.262+r*cos(t))*sin(a)) for t in [2*pi*j/(8 if m.low else 14) for j in range(8 if m.low else 14)]])
    surface(m,"Rolled shearling hood lining",rows,fur)
    # The inner fleece brim under the mask is visible on the temples and forehead.
    forehead = []
    for i in range(19):
        a = (i/18-.5)*pi*.84
        forehead.append((.239*sin(a),-.040-.178*cos(a),.739+.118*cos(a)))
    m.tube("Inner fleece brow",forehead,.024,fur)
    # Ski goggles have one indented nasal bridge and mirror-finished amber lens.
    def goggle_rows(profile):
        n = 24 if m.low else 44
        rows = []
        for scale,dy in profile:
            row=[]
            for j in range(n):
                a = 2*pi*j/n
                c,s=cos(a),sin(a)
                xx = copysign(abs(c)**.64,c)
                zz = copysign(abs(s)**.64,s)
                x=.194*scale*xx
                brow = scale*(.061*zz + (.028*max(0,1-abs(xx)*3.8)*(-zz) if zz<0 else 0))
                row.append((x,-.252+.085*(x/.194)**2+dy+brow*.54,.901+brow))
            rows.append(row)
        return rows
    surface(m,"Snow goggle black frame",goggle_rows([(.97,.018),(1.075,.004),(1.065,-.020),
        (.860,-.025),(.802,-.018)]),"242527","rubber")
    surface(m,"Convex amber ski lens",goggle_rows([(.890,-.020),(.74,-.025),(.39,-.032),
        (.003,-.035)]),"A87628","lens")
    for side,suffix in [(-1,"L"),(1,"R")]:
        m.lathe("Parka sleeve cuff",(side*.214,-.006,.256),[(0,.052,.055),(.027,.059,.061),
            (.044,.062,.065)],blue,"cloth","Arm."+suffix,rot=(0,-side*19,0))
    m.lathe("High visibility armband",(.198,-.006,.349),[(0,.061,.067),(.041,.059,.065)],
        "EE7A3C","cloth","Arm.R",rot=(0,-19,0))
    for z, width in [(.207,.148),(.321,.159),(.420,.140)]:
        points = [(x, m.coat_point(x,z,.005), z+.009*(x/width)**2) for x in [width*(i-4)/4 for i in range(9)]]
        m.tube("Quilted jacket seam",points,.004,"83A9C8","cloth","Torso")
    m.box("Placket",(0,-.155,.287),(.041,.018,.228),"A4C7E3",bevel=.006)
    m.tube("Medical satchel strap",[(-.13,-.07,.482),(-.110,-.122,.434),(-.051,-.164,.368),
        (.028,-.170,.302),(.093,-.164,.258)],.019,"404850","leather","Torso")
    m.box("Medical satchel",(.114,-.165,.265),(.161,.060,.133),burnt,"leather","Torso",.02,rot=(0,-3,0))
    m.box("Medical insignia vertical",(.115,-.201,.266),(.023,.012,.072),"F7EEE1","ceramic",bevel=.003)
    m.box("Medical insignia horizontal",(.115,-.202,.266),(.068,.012,.025),"F7EEE1","ceramic",bevel=.003)
    m.box("Parka utility pocket",(-.108,-.138,.259),(.094,.035,.113),"9CBCD6",bevel=.012,rot=(0,-2,-13))
    m.box("Pocket flap",(-.110,-.161,.302),(.095,.019,.032),"AED1EC",bevel=.006,rot=(0,-2,-13))
