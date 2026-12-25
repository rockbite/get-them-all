from math import atan2, cos, exp, pi, sin


CANVAS = "eee3ce"
SEAM = "d7c9ad"


def hood_radii(z):
    arch = ((z - .732) / .225) ** 2
    return .301 * (1 - .205 * arch), .274 * (1 - .235 * arch)


def veil_point(u, v, lift):
    # Follow the bell of the hood, and round off the rectangular viewing port.
    radius = (u ** 4 + v ** 4) ** .25
    scale = max(abs(u), abs(v)) / radius if radius else 1
    angle = 1.23 * u * scale
    z = .729 + .192 * v * scale
    width, depth = hood_radii(z)
    return ((width + lift) * sin(angle), -.014 - (depth + lift) * cos(angle), z)


def weave(screen):
    # Bake a small repeating over-under weave. Geometry this fine would collapse
    # during silhouette reduction and cause the yarns to sink through the veil.
    import bpy
    tex = bpy.data.images.new("Waxed gauze weave", width=32, height=32)
    pixels = []
    for y in range(32):
        for x in range(32):
            warp, weft = (x+y)/16, (x-y)/16
            warp_thread = exp(-((warp-round(warp))/.16)**2)
            weft_thread = exp(-((weft-round(weft))/.16)**2)
            warp_light = 19 + 12 * cos(pi*(warp+weft))
            weft_light = 13 - 10 * cos(pi*(warp+weft))
            sheen = max(warp_thread*warp_light, weft_thread*weft_light)
            pixels.extend(((47+sheen)/255,(43+sheen)/255,(37+sheen)/255,1))
    tex.pixels.foreach_set(pixels)
    tex.pack()
    fabric = screen.data.materials[0].copy()
    fabric.name = "Veil cloth"
    screen.data.materials[0] = fabric
    image = fabric.node_tree.nodes.new("ShaderNodeTexImage")
    image.image = tex
    shader = fabric.node_tree.nodes.get("Principled BSDF")
    fabric.node_tree.links.new(image.outputs["Color"], shader.inputs["Base Color"])
    uv = screen.data.uv_layers.new(name="Woven panel")
    for loop in screen.data.loops:
        x, y, z = screen.data.vertices[loop.vertex_index].co
        width, depth = hood_radii(z)
        angle = atan2(x/(width+.008), -(y+.014)/(depth+.008))
        uv.data[loop.index].uv = (angle*8.5, z*32)


def veil(m):
    count = 8 if m.low else 20
    points = [veil_point(2*x/count-1, 2*y/count-1, .008)
              for y in range(count + 1) for x in range(count + 1)]
    faces = []
    for y in range(count):
        for x in range(count):
            a = y * (count + 1) + x
            faces.append((a, a+1, a+count+2, a+count+1))
    screen = m.mesh("Recessed mesh veil", points, faces, "37322c" if m.low else "ffffff")
    if not m.low:
        weave(screen)

    points, faces = [], []
    sides = 16 if m.low else 48
    # The yellow rubber binding rises off the hood and turns into the screen.
    for scale, lift in ((1.074, .002), (1.067, .018), (1.024, .028),
                        (.978, .029), (.941, .019), (.936, .006)):
        for i in range(sides):
            a = 2*pi*i/sides
            x, y = cos(a), sin(a)
            t = scale / max(abs(x), abs(y))
            points.append(veil_point(t*x, t*y, lift))
    for loop in range(5):
        for i in range(sides):
            a = loop*sides+i
            b = loop*sides+(i+1)%sides
            faces.append((a, b, b+sides, a+sides))
    m.mesh("Honey yellow veil binding", points, faces, "efb935", "rubber")


def character(m):
    m.body(coat=CANVAS, sleeves=CANVAS, legs="39352f", hands="34322e",
           head=CANVAS, head_scale=(.75,.75,.77))
    for side, label in ((-1, "L"), (1, "R")):
        m.lathe("Trouser cuff " + label, (.101*side, -.004, 0),
                [(.048,.052,.058), (.055,.068,.070), (.115,.075,.075),
                 (.185,.080,.077), (.216,.065,.065)], CANVAS, "cloth", "Leg."+label)

        cx = side*.103
        pocket = [(-.047,.219),(-.033,.210),(.035,.210),(.048,.219),
                  (.048,.325),(.038,.331),(-.039,.331),(-.048,.323)]
        flap = [(-.049,.333),(.049,.333),(.047,.306),(.014,.298),
                (-.014,.298),(-.046,.306)]
        for name, outline, color, lift in (("Patch pocket", pocket, "e7dbc6", .013),
                                           ("Pocket flap", flap[::-1], "efe3ce", .020)):
            # Four gently raised sides follow the jacket; the front is crowned.
            center_z = sum(z for x,z in outline)/len(outline)
            verts, faces = [], []
            count = len(outline)
            for radius, height in ((1, .002), (.98, lift-.004), (.9, lift)):
                for x, z in outline:
                    px = cx + x*radius
                    pz = center_z + (z-center_z)*radius
                    verts.append((px, m.coat_point(px,pz,height), pz))
            for layer in range(2):
                for i in range(count):
                    a = layer*count+i
                    b = layer*count+(i+1)%count
                    faces.append((a,b,b+count,a+count))
            center = len(verts)
            verts.append((cx,m.coat_point(cx,center_z,lift+.002),center_z))
            faces.extend((2*count+i,2*count+(i+1)%count,center) for i in range(count))
            m.mesh(name+" "+label, verts, faces, color, bone="Torso")
    # A narrow folded placket runs from the double pockets up into the chin.
    for x0, x1, color, lift in ((-.016,.011,SEAM,.004),(-.011,.013,CANVAS,.008)):
        zs = [.165, .182, .276, .37, .431, .484, .49]
        outline = [(x0,z) for z in zs] + [(x1,z) for z in reversed(zs)]
        m.patch("Folded centre placket", [(x,m.coat_point(x,z,lift),z)
                                         for x,z in outline], color)

    shell = [(.455,.110,.103),(.467,.165,.152),(.490,.204,.188)]
    for z in (.51,.54,.58,.63,.68,.735,.79,.84,.885,.93,.95):
        shell.append((z, *hood_radii(z)))
    shell.extend([(.984,.163,.154),(.997,.087,.085)])
    m.lathe("Gathered canvas hood", (0,-.014,0), shell, CANVAS)

    # An overhanging softly rolled brim shades the veil and droops at the back.
    brim = [(.249,.224,.922),(.294,.262,.890),(.320,.285,.862),
            (.326,.290,.855),(.330,.293,.864),(.327,.289,.878),
            (.310,.274,.898),(.274,.246,.928),(.245,.220,.944)]
    n = 20 if m.low else 40
    points = [(rx*sin(a), -.014-ry*cos(a), z+.026*cos(a)+.078*max(0,cos(a))**1.25*max(0,(rx-.25)/.08))
              for rx,ry,z in brim for a in [2*pi*i/n for i in range(n)]]
    faces = [(j*n+i,j*n+(i+1)%n,(j+1)*n+(i+1)%n,(j+1)*n+i)
             for j in range(len(brim)-1) for i in range(n)]
    m.mesh("Downturned sun brim", points, faces, "f1e5d0")
    m.lathe("Rounded crown", (0,-.014,0),
            [(.913,.265,.239),(.944,.255,.230),(.971,.236,.216),
             (1.002,.205,.189),(1.032,.159,.148),(1.053,.101,.096),
             (1.064,.043,.043),(1.066,.006,.006)], CANVAS)
    m.lathe("Fold at crown base", (0,-.014,0),
            [(.907,.267,.243),(.914,.271,.246),(.940,.260,.234),
             (.949,.253,.228)], "e8dbc4")
    veil(m)
