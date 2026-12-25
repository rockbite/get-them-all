"""Public Service inspector with acetate frames and a clipped folio."""
import math

import bpy


def glasses(m):
    frame = "323238"

    def front(x, z, offset=.007):
        contour = 1 - (x/.279)**2 - ((z-.729)/.280)**2
        return -.015 - .254 * math.sqrt(max(.025, contour)) - offset

    for side, label in [(-1, "L"), (1, "R")]:
        steps = 18 if m.low else 36
        section_count = 5 if m.low else 8
        vertices = []
        for i in range(steps):
            a = 2*math.pi*i/steps
            c, s = math.cos(a), math.sin(a)
            u = math.copysign(abs(c)**.69, c)
            v = math.copysign(abs(s)**.68, s)
            for j in range(section_count):
                b = 2*math.pi*j/section_count
                tube = .0115 * math.cos(b)
                x = side*(.101 + (.084 + tube)*u*(1+.09*v))
                z = .768 + (.057 + tube)*v + .004*u
                y = front(x, z, .009 + .0095*math.sin(b))
                vertices.append((x, y, z))
        faces = []
        for i in range(steps):
            for j in range(section_count):
                i1, j1 = (i+1)%steps, (j+1)%section_count
                face = (i*section_count+j, i1*section_count+j, i1*section_count+j1, i*section_count+j1)
                faces.append(face if side > 0 else face[::-1])
        m.mesh("Acetate eyewire "+label, vertices, faces, frame, "leather")
        hinge = (side*.189, front(.189,.795),.795)
        temple = [hinge, (side*.222,-.176,.794), (side*.258,-.120,.786),
                  (side*.279,-.041,.772), (side*.280,.022,.763), (side*.270,.065,.724)]
        m.tube("Temple "+label, temple, .010, frame, "leather")
        m.box("Nickel hinge "+label, hinge,(.012,.016,.021),"88817a","metal","Head",.004,
              (0,0,side*41))
    bridge = [(x,front(x,z,.009),z) for x,z in
              [(-.025,.785),(-.016,.793),(0,.795),(.016,.793),(.025,.785)]]
    m.tube("Saddle bridge",bridge,.010,frame,"leather")


def character(m):
    m.body(coat="485571", legs="373637", hands="363537", head="383739")
    glasses(m)

    # Keep the standard head and boots. The blazer has two separate fronts and
    # a bent sleeve on the arm that carries the file.
    for obj in list(m.parts):
        if obj.name == "Coat" or obj.name.startswith(("Sleeve ", "Hand ")):
            m.parts.remove(obj)
            bpy.data.objects.remove(obj, do_unlink=True)
    m.lathe("Trouser waist", (0,0,0), [(.145,.172,.109),(.192,.175,.134),
            (.236,.163,.129)], "373637", "cloth", "Torso")
    jacket = [ # height, jacket width and depth, distance of cut edge from centre
        (.151,.191,.143,.024),(.158,.204,.153,.018),(.178,.209,.158,.014),
        (.237,.213,.161,.014),(.295,.217,.163,.022),(.36,.213,.162,.047),
        (.409,.201,.155,.069),(.454,.181,.140,.091),(.492,.145,.117,.095),
        (.512,.110,.092,.075)]
    def chest(x,z,lift=0):
        for (z0,w0,d0,_),(z1,w1,d1,_) in zip(jacket,jacket[1:]):
            if z <= z1:
                t = max(0,(z-z0)/(z1-z0))
                width,depth = w0+(w1-w0)*t,d0+(d1-d0)*t
                return -depth*math.sqrt(max(.01,1-(x/width)**2))-lift
        return chest(x,jacket[-1][0]-.0001,lift)
    for side, label in [(-1,"L"),(1,"R")]:
        verts, faces = [], []
        count = 11 if m.low else 23
        for z, width, depth, opening in jacket:
            start = math.asin(opening/width)
            for i in range(count+1):
                angle = start + (math.pi-start)*i/count
                verts.append((side*width*math.sin(angle),-depth*math.cos(angle),
                              z+.009*max(0,1-z/.22)*math.cos(2*angle)))
        for j in range(len(jacket)-1):
            for i in range(count):
                k = j*(count+1)+i
                f = (k,k+1,k+count+2,k+count+1)
                faces.append(f if side>0 else f[::-1])
        # Roll the opening inwards, so the two coat tails have a real edge.
        for j in range(len(jacket)):
            x,y,z = verts[j*(count+1)]
            verts.append((x+side*.003,y+.013,z+.002))
        for j in range(len(jacket)-1):
            k = j*(count+1)
            t = len(jacket)*(count+1)+j
            faces.append((k,k+count+1,t+1,t))
        m.mesh("Blazer front and back "+label,verts,faces,"4d5871","cloth","Torso")
        # Sleeve flares at the elbow, then rotates inwards toward the wrist.
        near = side>0
        sleeve = [ # centre x, y, z, cuff width, depth, slope
            (.227,-.064 if near else -.021,.261,.043,.046,-.52),
            (.230,-.060 if near else -.019,.267,.054,.055,-.50),
            (.237,-.045 if near else -.010,.293,.063,.067,-.39),
            (.235,-.021 if near else .002,.331,.068,.070,-.26),
            (.217,-.006,.384,.069,.066,-.16),(.198,0,.428,.061,.058,-.12),
            (.177,0,.466,.047,.050,-.07),(.162,0,.481,.026,.033,-.04),
            (.151,0,.487,.009,.017,0)]
        rings = 10 if m.low else 18
        verts,faces=[],[]
        for x,y,z,rx,ry,slope in sleeve:
            for i in range(rings):
                a=math.tau*i/rings
                dx,dy=rx*math.sin(a),-ry*math.cos(a)
                verts.append((side*(x+dx),y+dy,z+slope*dx+.16*dy))
        for j in range(len(sleeve)-1):
            for i in range(rings):
                k=j*rings+i
                l=j*rings+(i+1)%rings
                f=(k,l,l+rings,k+rings)
                faces.append(f if side>0 else f[::-1])
        faces.extend([tuple(reversed(range(rings))),tuple(range(len(verts)-rings,len(verts)))])
        m.mesh("Tailored sleeve "+label,verts,faces,"4d5871","cloth","Arm."+label)
        m.ell("Hand "+label,(side*.220,-.084 if near else -.030,.248),
              (.056,.055,.056),"363537","skin","Arm."+label,(12,side*-18,0))

    def fitted(name, outline, color, lift=.005):
        # Garment panels follow the curved chest in horizontal strips. A single
        # flat polygon between collar and hem would disappear inside the coat.
        edges = list(zip(outline,outline[1:] + outline[:1]))
        corners = sorted({z for _,z in outline})
        levels = []
        for a,b in zip(corners,corners[1:]):
            steps = max(1, math.ceil((b-a)/.027))
            levels.extend(a+(b-a)*j/steps for j in range(steps))
        levels.append(corners[-1])
        vertices = []
        for level in levels:
            z = max(corners[0]+.00002, min(corners[-1]-.00002, level))
            xs = [x0+(x1-x0)*(z-z0)/(z1-z0) for (x0,z0),(x1,z1) in edges
                  if min(z0,z1)<=z<max(z0,z1)]
            left,right = min(xs),max(xs)
            for x in (left,(left+right)/2,right):
                vertices.append((x,chest(x,z,lift),z))
        faces = [(i,i+1,i+4,i+3) for row in range(len(levels)-1)
                 for i in (3*row,3*row+1)]
        m.mesh(name, vertices, faces, color, "cloth", "Torso")

    # Split the open shirt at the centre so its front rounds around the mannequin.
    for side in [-1,1]:
        def side_panel(name, outline, pigment, lift):
            fitted(name+str(side),[(side*x,z) for x,z in outline],pigment,lift)
        side_panel("Shirt front",[(0,.487),(.108,.483),(.080,.407),(.035,.283),(.023,.204),(0,.204)],
                   "efe4cd",-.005)
        side_panel("Point collar",[(.009,.451),(.079,.483),(.097,.469),(.06,.412),(.033,.439)],
                   "f7ecd9",.016)
        side_panel("Notched lapel",[(.099,.484),(.146,.463),(.145,.425),(.112,.418),(.134,.402),
                                    (.017,.236),(.044,.341)],"525e77",.010)
        for z in ([.235] if m.low else [.235,.355]):
            if z>.3:
                if side<0:
                    continue
                x, color, radius = .004, "ddceb4", .004
            else:
                x, color, radius = .033*side, "39445a", .010
            m.ell("Button", (x,chest(x,z,.013),z),(radius,.003,radius),color,"cloth","Torso")
    # The navy clipboard is tucked into the crook of the right arm.
    m.box("Inspector clipboard",(.144,-.137,.276),(.155,.026,.214),"27354f","leather","Arm.R",
          .010,(0,-2,24))
    m.box("Steel clip",(.144,-.156,.376),(.080,.015,.027),"c6c2b9","metal","Arm.R",
          .005,(0,-2,24))
    m.box("Clip thumb",(.141,-.150,.390),(.032,.012,.019),"9c9d9b","metal","Arm.R",
          .005,(0,-2,24))
