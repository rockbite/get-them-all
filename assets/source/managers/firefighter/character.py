"""Turnout coat and a swept-brim structural fire helmet."""

from math import cos, pi, radians, sin, sqrt

import bpy
from mathutils import Matrix


def ring_mesh(m, name, rings, color, material, bone, caps=True):
    count = len(rings[0])
    faces = []
    for row in range(len(rings) - 1):
        for i in range(count):
            a = row * count + i
            b = row * count + (i + 1) % count
            faces.append((a, b, b + count, a + count))
    if caps:
        faces += [tuple(reversed(range(count))), tuple(range((len(rings)-1)*count, len(rings)*count))]
    return m.mesh(name, [p for ring in rings for p in ring], faces, color, material, bone)


def helmet(m):
    n = 16 if m.low else 52
    angles = [2*pi*i/n for i in range(n)]
    # The turn-down is deepest at the rear. The short front brim sits high on the brow.
    def brim_point(a, fraction, lift):
        back = (1-cos(a))*.5
        x = (.268 + fraction*(.094+.044*back)) * sin(a)
        y = -.004 - (.246 + fraction*(.048 + .224*back**2)) * cos(a)
        z = .850 - .040*back + fraction*(.021 - .245*back**1.20) + lift
        return x, y, z

    profiles = [(0,-.018), (.90,-.020), (1,-.011), (1,.001), (.94,.008), (.12,.015), (0,.010)]
    if m.low:
        profiles = [profiles[i] for i in (0,2,3,6)]
    brim = [[brim_point(a, f, lift) for a in angles] for f, lift in profiles]
    ring_mesh(m, "Rolled brim and rear neck guard", brim, "a64441", "leather", "Head", False)

    rows = [(0,.274,.257),(.11,.275,.258),(.39,.259,.246),(.63,.225,.213),
            (.83,.162,.159),(.95,.084,.088),(1,.015,.017)]
    def shell_point(a, t, rx, ry):
        back = (1-cos(a))*.5
        return rx*sin(a), -.004 - ry*cos(a), .850 + .211*t - .041*back*(1-t)
    if m.low:
        rows = [rows[i] for i in (0,2,3,4,6)]
    crown = [[shell_point(a,t,rx,ry) for a in angles] for t,rx,ry in rows]
    ring_mesh(m, "Oxide red helmet shell", crown, "a84b47", "leather", "Head")

    # Longitudinal ribs of the pressed shell stand proud of its surface.
    rib_angles = () if m.low else (-124,-48,48,124)
    for index, degree in enumerate(rib_angles):
        a = radians(degree)
        ridge = [shell_point(a,t,rx,ry) for t,rx,ry in rows[1:-1]]
        m.tube("Stamped helmet rib "+str(index), ridge, .0055, "ad504b", "leather", "Head")

    keel = [(0,-.232,.932),(0,-.200,.987),(0,-.139,1.038),
            (0,-.069,1.064),(0,.006,1.073),(0,.081,1.056),
            (0,.149,1.020),(0,.199,.966),(0,.235,.891)]
    m.tube("Raised longitudinal comb", keel, .020, "9a413c", "leather", "Head")

    # Raised, blank pentagonal shield follows the crown's backwards rake.
    outline = [(-.078,-.077),(.078,-.077),(.085,-.075),(.089,-.067),
               (.094,.032),(.091,.039),(.085,.043),(.009,.086),
               (0,.089),(-.009,.086),(-.085,.043),(-.091,.039),
               (-.094,.032),(-.089,-.067),(-.085,-.075)]
    def plaque(name, scale, offset, color, material):
        sections = []
        bevel = ((1,0),(.96,.014)) if m.low else ((.98,0),(1,.007),(.97,.014),(.90,.017))
        corners = [outline[i] for i in (0,1,4,8,12)] if m.low else outline
        for shape_scale, depth in bevel:
            section = []
            for x, h in corners:
                dx, dz = x*scale*shape_scale, h*scale*shape_scale
                section.append((dx, -.247 + .73*dz + .16*abs(dx) - depth - offset, .961+dz))
            sections.append(section)
        ring_mesh(m,name,sections,color,material,"Head")
    plaque("Leather badge mounting",1.13,0,"913d39","leather")
    plaque("Golden service shield",.86,.023,"f1c467","ceramic")


# Each section is height, lateral center, fore/aft center and the two radii.
COAT_PROFILE = [
    (.142,0,0,.163,.125), (.146,0,0,.195,.150), (.154,0,0,.212,.161),
    (.169,0,0,.218,.165), (.234,0,0,.220,.171), (.307,0,0,.216,.167),
    (.379,0,.001,.204,.155), (.428,0,.003,.189,.143),
    (.467,0,.005,.168,.128), (.504,0,.005,.128,.097),
    (.516,0,.005,.087,.078),
]
SLEEVE_PROFILE = [
    (.207,.231,-.013,.015,.021), (.212,.232,-.014,.031,.035),
    (.225,.234,-.014,.045,.049), (.246,.235,-.013,.055,.061),
    (.274,.233,-.012,.061,.068), (.305,.228,-.010,.062,.067),
    (.345,.217,-.007,.061,.065), (.384,.202,-.003,.057,.061),
    (.417,.183,0,.051,.054), (.449,.163,.003,.041,.044),
    (.470,.153,.004,.018,.023),
]
STRIPES = [(.231,.251,"efbd43"),(.251,.285,"c7bda4"),(.285,.307,"efbd43")]


def profile_at(profile, z):
    for a,b in zip(profile,profile[1:]):
        if z <= b[0]:
            t = max(0, (z-a[0])/(b[0]-a[0]))
            return tuple(x + t*(y-x) for x,y in zip(a[1:],b[1:]))
    return profile[-1][1:]


def cloth_ring(profile, z, angles, sign=0, lift=0):
    x,y,rx,ry = profile_at(profile,z)
    return [(sign*x + (rx+lift)*sin(a),y - (ry+lift)*cos(a),
             z + sign*.26*rx*sin(a)) for a in angles]


def garment(m, name, profile, sign, bone, band_offset):
    n = (7 if sign else 10) if m.low else (14 if sign else 20)
    angles = [2*pi*i/n for i in range(n)]
    rows = [profile[i] for i in (0,2,5,-2,-1)] if m.low else profile[::2]
    borders = [STRIPES[0][0] + band_offset] + [stripe[1] + band_offset for stripe in STRIPES]
    boundaries = [profile[0][0], *borders, profile[-1][0]]
    colors = ["403e3c", *(stripe[2] for stripe in STRIPES), "403e3c"]
    heights = sorted(set([row[0] for row in rows] + boundaries))
    rings = [cloth_ring(profile,z,angles,sign) for z in heights]
    garment = ring_mesh(m,name,rings,colors[0],"cloth",bone)
    mesh = garment.data
    mesh.color_attributes.remove(mesh.color_attributes["Pigment"])
    ink = mesh.color_attributes.new(name="Pigment",type="BYTE_COLOR",domain="CORNER")
    palettes = [tuple(x/255 for x in bytes.fromhex(h))+(1,) for h in colors]
    # A common set of vertices holds the cloth and tape at their seam. Corner
    # pigments keep the stripe edges sharp while the skinned surface stays closed.
    for face in mesh.polygons:
        row = face.index//n
        zone = 0
        if row < len(heights)-1:
            zone = sum(heights[row] >= h for h in borders)
        for i in face.loop_indices:
            ink.data[i].color_srgb = palettes[zone]


def coat_front(x, z, lift):
    _,y,rx,ry = profile_at(COAT_PROFILE,z)
    return y - ry*sqrt(max(.02,1-(x/rx)**2))-lift


def flap(m,name,outline,color,lift):
    # A gently crowned center makes the wool turn at the collar and pocket edges.
    cx=sum(x for x,z in outline)/len(outline)
    cz=sum(z for x,z in outline)/len(outline)
    rings=[]
    for size,relief in ((1,.001),(.94,lift),(.53,lift+.0008)):
        ring=[]
        for x,z in outline:
            x,z=cx+(x-cx)*size,cz+(z-cz)*size
            ring.append((x,coat_front(x,z,relief),z))
        rings.append(ring)
    ring_mesh(m,name,rings,color,"cloth","Torso")


def character(m):
    m.ell("Face",(0,-.015,.729),(.279,.254,.280),"393838","skin")
    garment(m,"Turnout coat",COAT_PROFILE,0,"Torso",0)
    for side,suffix in ((-1,"L"),(1,"R")):
        garment(m,"Turnout sleeve "+suffix,SLEEVE_PROFILE,side,"Arm."+suffix,.055)
        boot=[(0,.031,.036),(.004,.048,.052),(.013,.060,.066),(.033,.074,.078),
              (.075,.080,.083),(.132,.090,.090),(.187,.098,.095),(.250,.10,.094)]
        if m.low:
            boot=[boot[i] for i in (0,2,3,5,7)]
        m.lathe("Turnout boot "+suffix,(side*.118,-.004,0),boot,"393837","rubber",
                "Leg."+suffix,rot=(0,-side*4,0),sides=10 if m.low else 22)
        collar=[(.003,.396),(.031,.410),(.068,.428),(.084,.410),
                (.093,.406),(.100,.408),(.139,.437),(.151,.455),
                (.146,.469),(.108,.490),(.062,.480),(.026,.442)]
        outline=[(x*side,z) for x,z in collar]
        flap(m,"Rolled collar "+suffix,outline if side>0 else outline[::-1],"45423f",.006)
    closure=[(-.009,.146),(.011,.145),(.017,.154),(.017,.370),
             (.008,.401),(-.004,.399),(-.012,.370),(-.012,.156)]
    flap(m,"Turnout coat closure",closure,"474440",.006)
    for i,(lo,hi,color) in enumerate(STRIPES):
        outline=[(-.012,lo),(.017,lo),(.017,hi),(-.012,hi)]
        m.patch("Tape folded over closure "+str(i),
                [(x,coat_front(x,z,.013),z) for x,z in outline],color,"cloth","Torso")
    pocket=[(.045,.344),(.049,.337),(.058,.334),(.123,.336),(.138,.342),
            (.140,.353),(.136,.365),(.048,.364),(.044,.360)]
    flap(m,"Chest pocket welt",pocket,"44413f",.002)
    start = len(m.parts)
    helmet(m)
    # Seat the brow high and sweep the rear guard down behind the head.
    fit = (Matrix.Translation((0, 0, .843)) @ Matrix.Rotation(radians(5), 4, 'Y')
           @ Matrix.Rotation(radians(-12), 4, 'X') @ Matrix.Diagonal((1, 1, .89, 1))
           @ Matrix.Translation((0, 0, -.838)))
    for part in m.parts[start:]:
        part.data.transform(fit)
    for part in m.parts:
        if not part.vertex_groups[0].name.startswith("Leg."):
            part.location.z += .047
    # Joining the field or UI mesh must preserve the cloth's corner pigments.
    for part in m.parts:
        mesh = part.data
        old = mesh.color_attributes["Pigment"]
        if old.domain == "POINT":
            colors = [tuple(old.data[loop.vertex_index].color_srgb) for loop in mesh.loops]
            mesh.color_attributes.remove(old)
            ink = mesh.color_attributes.new(name="Pigment",type="BYTE_COLOR",domain="CORNER")
            for datum,color in zip(ink.data,colors):
                datum.color_srgb = color
    # The generic silhouette reduction merges coplanar tape boundaries. Budget
    # the other parts first so the three garments can retain their cutting lines.
    garments = {"Turnout coat", "Turnout sleeve L", "Turnout sleeve R"}
    counts = {}
    for part in m.parts:
        part.data.calc_loop_triangles()
        counts[part] = len(part.data.loop_triangles)
    allowance = (1050 if m.low else 3570) - sum(
        count for part,count in counts.items() if part.name in garments)
    others = [(part,count) for part,count in counts.items() if part.name not in garments]
    floor = sum(min(12,count) for part,count in others)
    ratio = min(1, (allowance-floor)/sum(max(0,count-12) for part,count in others))
    for part,count in others:
        if count > 12 and ratio < 1:
            modifier = part.modifiers.new("Silhouette detail", "DECIMATE")
            modifier.ratio = (12 + (count - 12)*ratio)/count
            bpy.context.view_layer.objects.active = part
            bpy.ops.object.modifier_apply(modifier=modifier.name)
