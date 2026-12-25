"""Ferry captain in a cream service cap and double-breasted reefer jacket."""
import math

import bpy
from mathutils import Vector
from mathutils.geometry import tessellate_polygon


def character(m):
    navy = "272c36"
    near_black = "26252a"
    cream = "e7dccb"
    brass = "e0ab61"
    m.body(coat=navy, sleeves="2a2e36", hands="2a2e36", legs="343334", head="363537")

    # The reference has continuous rounded sleeve ends, without separate hands.
    for part in list(m.parts):
        if part.name.startswith(("Hand ", "Sleeve ")):
            m.parts.remove(part)
            bpy.data.objects.remove(part, do_unlink=True)
    for side, sign in [("L",-1), ("R",1)]:
        m.lathe("Rounded jacket sleeve "+side,(sign*.229,-.004,.206),[
            (0,.016,.022),(.011,.039,.041),(.033,.052,.051),(.070,.059,.060),
            (.113,.058,.064),(.170,.053,.060),(.217,.044,.050),(.247,.023,.029)
        ],"2a2e36","cloth","Arm."+side,rot=(0,-sign*13,0),sides=10 if m.low else 20)

    # A full, overhanging white cover sits forward on a narrower leather band.
    # The captain wears it slightly down on his right.
    tilt = (-8, 13, 0)
    center = (0, -.012, .921)
    m.lathe("Peaked cap leather band", center, [
        (-.050,.250,.233),(-.041,.266,.247),(.005,.271,.253),(.028,.265,.249)
    ], near_black, "leather", rot=tilt)
    m.lathe("Gold cap band", center, [
        (-.029,.269,.251),(-.027,.270,.252),(-.005,.273,.255),(-.003,.272,.254)
    ], brass, "metal", rot=tilt)
    m.lathe("Ivory cap cover", (0,-.018,.928), [
        (.013,.254,.238),(.026,.296,.269),(.049,.321,.288),
        (.076,.328,.292),(.099,.314,.281),(.127,.273,.245),
        (.153,.192,.176),(.168,.087,.079),(.171,.001,.001)
    ], cream, rot=tilt)

    # Front-only visor, tapering into the temples. Its forward edge dips and rolls over.
    vertices = []
    faces = []
    segments = 12 if m.low else 26
    for i in range(segments + 1):
        angle = math.radians(-87 + 174*i/segments)
        co, si = math.cos(angle), math.sin(angle)
        extension = .078*co**1.35
        for rx, ry, height in [
            (.249,.217,-.038),(.263,.249+extension*.60,-.043-.020*co),
            (.269,.247+extension,-.047-.023*co),
            (.269,.247+extension,-.056-.023*co),(.249,.217,-.047)
        ]:
            x,y,z = rx*si, -ry*co, height
            ax, ay = map(math.radians, tilt[:2])
            y1,z1 = y*math.cos(ax)-z*math.sin(ax), y*math.sin(ax)+z*math.cos(ax)
            vertices.append((x*math.cos(ay)+z1*math.sin(ay), y1+center[1],
                             -x*math.sin(ay)+z1*math.cos(ay)+center[2]))
    for i in range(segments):
        for k in range(5):
            a,b = i*5+k,i*5+(k+1)%5
            faces.append((a,b,b+5,a+5))
    faces.extend([tuple(reversed(range(5))), tuple(range(segments*5,segments*5+5))])
    m.mesh("Downturned black visor", vertices, faces, near_black, "leather")

    # A folded pair of notched lapels joins at the offset double-breasted opening.
    for name, outline, lift in [
        ("Left ivory lapel",[(-.145,.478),(-.111,.506),(-.060,.486),
                             (.008,.390),(-.078,.419),(-.098,.432),(-.082,.446),
                             (-.120,.445)],.007),
        ("Right ivory lapel",[(.136,.480),(.092,.502),(.040,.474),
                              (-.093,.369),(.051,.402),(.060,.414),(.048,.431),
                              (.084,.427),(.095,.434)],.011),
    ]:
        # Project subdivided fabric onto the curved chest, including the inner faces.
        # A single planar polygon cuts through the center of the coat.
        points = [Vector((x,z,0)) for x,z in outline]
        triangles = tessellate_polygon([points])
        vertices, faces = [], []
        for ia,ib,ic in triangles:
            a,b,c = points[ia],points[ib],points[ic]
            rows = []
            steps = 3
            for i in range(steps+1):
                row = []
                for j in range(steps+1-i):
                    p = a + (b-a)*(i/steps) + (c-a)*(j/steps)
                    row.append(len(vertices))
                    vertices.append((p.x,m.coat_point(p.x,p.y,lift),p.y))
                rows.append(row)
            for i in range(steps):
                for j in range(steps-i):
                    faces.append((rows[i][j],rows[i+1][j],rows[i][j+1]))
                    if j+1 < steps-i:
                        faces.append((rows[i][j+1],rows[i+1][j],rows[i+1][j+1]))
        m.mesh(name,vertices,faces,cream,"cloth","Torso")
    for x in [-.066,.060]:
        for z in [.23,.315]:
            m.ell("Domed brass coat button",(x,m.coat_point(x,z,.008),z),
                  (.023,.010,.023),brass,"metal","Torso",rot=(0,0,20 if x>0 else -20))
