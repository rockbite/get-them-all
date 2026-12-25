"""Municipal patrol officer with a peaked service cap, silver shields and shoulder radio."""
from math import cos, pi, sin


def shield(m, name, x, y, z, width, height, slope, bone):
    outline = [(0, .52), (.22, .39), (.46, .39), (.50, .30), (.45, .13),
               (.47, -.12), (.39, -.28), (.22, -.42), (0, -.52),
               (-.22, -.42), (-.39, -.28), (-.47, -.12), (-.45, .13),
               (-.50, .30), (-.46, .39), (-.22, .39)]
    points = []
    for scale, relief in [(1, 0), (.95, .002), (.79, .005)]:
        for u, v in outline:
            dx, dz = u * width * scale, v * height * scale
            points.append((x + dx, y + slope * dx - relief - .32 * dz, z + dz))
    n = len(outline)
    faces = [(i, n+i, n+(i+1)%n, (i+1)%n) for i in range(n)]
    faces += [(n+i, 2*n+i, 2*n+(i+1)%n, n+(i+1)%n) for i in range(n)]
    points.append((x, y-.006, z))
    faces.extend((2*n+(i+1)%n, 2*n+i, 3*n) for i in range(n))
    m.mesh(name, points, faces, 'e1dcd4', 'metal', bone)


def service_cap(m):
    # The crown rises at the front above the forehead and settles over the rear band.
    rows = [(.867, .267, .237, .014), (.904, .278, .248, .018),
            (.933, .302, .263, .023), (.961, .327, .282, .035),
            (.990, .328, .280, .042), (1.019, .306, .265, .047),
            (1.046, .255, .230, .048), (1.073, .158, .151, .031),
            (1.081, .054, .059, .012)]
    n = 20 if m.low else 40
    vertices = []
    for z, rx, ry, rise in rows:
        for i in range(n):
            a = i * 2*pi/n
            vertices.append((rx*sin(a), -.012-ry*cos(a), z+rise*cos(a)))
    faces = [(r*n+i, r*n+(i+1)%n, (r+1)*n+(i+1)%n, (r+1)*n+i)
             for r in range(len(rows)-1) for i in range(n)]
    faces.append(tuple(range(len(vertices)-n, len(vertices))))
    m.mesh('Broad sloping navy crown', vertices, faces, '303651')
    m.lathe('Navy cap band', (0,-.013,.871), [(-.022,.259,.230),(-.018,.269,.238),
            (.017,.279,.250),(.032,.276,.252)], '242b40', rot=(-4,0,0))
    # The projecting visor turns under at its lip and tapers back into the band at the temples.
    vertices = []
    n = 12 if m.low else 29
    for rim_fraction, lift in [(.0,.005),(.6,.002),(1,-.004),(1,-.012),(.0,-.011)]:
        for i in range(n):
            a = (2*i/(n-1)-1)*1.32
            taper = max(0, cos(a*pi/2.64))**.75
            vertices.append((.266*sin(a)+.012*rim_fraction*sin(a)*taper,
                             -.016-.247*cos(a)-.098*rim_fraction*taper,
                             .883+.004*cos(a)-.041*rim_fraction*taper+lift))
    faces = [(r*n+i, (r+1)*n+i, (r+1)*n+i+1, r*n+i+1)
             for r in range(4) for i in range(n-1)]
    m.mesh('Patent leather curved peak', vertices, faces, '171921', 'leather')
    m.lathe('Black patent chinstrap', (0,-.014,.888), [(-.015,.273,.248),
            (-.011,.277,.251),(.011,.280,.254),(.015,.278,.253)],
            '1e1e23', 'leather', rot=(-4,0,0))
    for s in (-1,1):
        m.ell('Silver cap fastening', (s*.222,-.164,.898),
              (.018,.012,.022), 'cac6bd','metal',rot=(0,0,s*48))
    shield(m,'Silver service cap shield',0,-.297, 1.006, .108,.115,0,'Head')


def fit_uniform(m, navy):
    # The tunic overlaps the shoulders and sits low on the wide trouser tops.
    m.lathe('Patrol tunic', (0,0,0),
            [(.137,.193,.145),(.150,.211,.154),(.176,.217,.158),(.27,.224,.158),
             (.368,.219,.157),(.423,.204,.144),(.483,.155,.115),(.518,.108,.089)],
            navy, 'cloth', 'Torso')
    m.lathe('Tunic waistband', (0,0,0),
            [(.125,.193,.146),(.132,.210,.154),(.143,.217,.159),
             (.175,.221,.163),(.180,.219,.162)], '2c3248', 'cloth', 'Torso')

    # Sleeve centerline sweeps from the neck down to the relaxed hand. Its last
    # two rings stay broad enough for the dark mitten tip to sit inside the cuff.
    profiles = [(.238,.240,.042,.051),(.247,.245,.055,.059),
                (.265,.247,.064,.067),(.302,.242,.066,.073),
                (.347,.230,.065,.071),(.390,.214,.063,.067),
                (.430,.192,.060,.060),(.466,.161,.052,.052),
                (.490,.139,.039,.041),(.496,.131,.026,.029)]
    n = 10 if m.low else 20
    for side,label in [(-1,'L'),(1,'R')]:
        vertices = [(side*(center-.006) + rx*sin(2*pi*i/n),-.013-ry*cos(2*pi*i/n),z)
                    for z,center,rx,ry in profiles for i in range(n)]
        faces = [(j*n+i,j*n+(i+1)%n,(j+1)*n+(i+1)%n,(j+1)*n+i)
                 for j in range(len(profiles)-1) for i in range(n)]
        faces += [tuple(reversed(range(n))),tuple(range(len(vertices)-n,len(vertices)))]
        arm,leg = 'Arm.'+label,'Leg.'+label
        m.mesh('Tailored sleeve '+label,vertices,faces,navy,'cloth',arm)
        m.lathe('Mitten tip '+label,(side*.233,-.013,0),
                [(.201,.019,.022),(.208,.034,.039),(.221,.044,.049),
                 (.240,.052,.056),(.254,.050,.054)],'323134','skin',arm,
                sides=n)
        m.lathe('Trouser leg '+label,(side*.107,0,0),
                [(.052,.077,.082),(.055,.079,.084),(.084,.080,.084),
                 (.145,.088,.093),(.186,.094,.093),(.209,.082,.081)],
                '292e42','cloth',leg,sides=12 if m.low else 22)
        m.lathe('Polished shoe '+label,(side*.107,-.007,0),
                [(0,.045,.051),(.006,.057,.062),(.022,.067,.074),
                 (.047,.073,.079),(.057,.073,.078),(.065,.070,.076)],'29292d','leather',leg,
                sides=12 if m.low else 22)
    m.ell('Face',(0,-.015,.729),(.279,.254,.280),'373638','skin')


def character(m):
    navy = '343b55'
    fit_uniform(m,navy)
    service_cap(m)
    def applique(name, outline, color, lift=.007):
        m.patch(name, [(x,m.coat_point(x/1.08,z,lift),z) for x,z in outline],color)
    for s in (-1,1):
        applique('Tunic collar leaf',[(s*x,z) for x,z in
                 [(.010,.448),(.048,.401),(.117,.463),(.089,.484),(.025,.47)]],
                 '454b66',.012)
        applique('Breast pocket flap',[(s*x,z) for x,z in
                 [(.055,.349),(.145,.345),(.139,.318),(.101,.309),(.054,.323)]],
                 '414860',.012)
    applique('Black tie blade',[(-.012,.417),(.012,.417),(.031,.239),
            (.003,.204),(-.029,.236)],'22232a',.014)
    applique('Four in hand knot',[(-.030,.438),(-.020,.454),(.019,.454),
            (.030,.439),(.015,.410),(-.013,.410)],'272830',.019)
    shield(m,'Silver uniform shield',.098,m.coat_point(.098/1.08,.372,.018),
           .371,.055,.061,.45,'Torso')
    # Rounded mic clipped at the near shoulder carries its own slotted grille and aerial.
    m.box('Shoulder radio',(.178,-.090,.432),(.072,.045,.088),
          '24252b','rubber','Torso',.014,rot=(-12,13,24))
    m.tube('Radio aerial',[(.178,-.082,.461),(.188,-.077,.499)],
           .007,'24242b','rubber','Torso')
    for i in range(3):
        z = .424+i*.010
        m.tube('Raised speaker rib',[(.164,-.123,z+.004),(.194,-.109,z-.003)],
               .0028,'424249','rubber','Torso')
