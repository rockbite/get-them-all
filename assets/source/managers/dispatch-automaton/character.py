"""Enamel ticketing automaton with a curved glass display and ribbed rubber sleeves."""
from math import cos, sin, copysign, pi


def console(m, name, profiles, color, surface):
    # Cross-sections face the user. The shell is a rounded rectangle in front and
    # transitions into a shallow dome at the back; the bevel catches the studio light.
    sides = 16 if m.low else 36
    vertices, faces = [], []
    for y, rx, rz, z, exponent in profiles:
        for i in range(sides):
            a = 2*pi*i/sides
            x = rx*copysign(abs(cos(a))**exponent,cos(a))
            height = rz*copysign(abs(sin(a))**exponent,sin(a))
            vertices.append((x, y + max(0,-y)*.15*(x/.26)**2, z+height))
    for ring in range(len(profiles)-1):
        for i in range(sides):
            a=ring*sides+i; b=ring*sides+(i+1)%sides
            faces.append((a,a+sides,b+sides,b))
    faces += [tuple(range(sides)),tuple(reversed(range(len(vertices)-sides,len(vertices))))]
    m.mesh(name,vertices,faces,color,surface)


def character(m):
    blue, brass, rubber = '325773','C9984F','292B2F'
    m.body(coat=blue, sleeves=rubber, legs=rubber, hands='292B2E',head_scale=(.58,.65,.69))
    console(m,'Pressed metal shell',[
        (-.246,.210,.146,.740,.68),(-.237,.247,.181,.745,.61),
        (-.202,.282,.202,.752,.62),(-.136,.300,.215,.755,.70),
        (-.004,.312,.216,.756,.77),(.125,.282,.199,.753,.82),
        (.188,.222,.164,.750,.90),(.214,.106,.087,.746,1)],
        blue,'ceramic')
    console(m,'Inset blue bezel',[(-.263,.218,.111,.744,.53),(-.262,.245,.131,.744,.55),
        (-.247,.255,.143,.744,.61),(-.223,.256,.145,.744,.66)],'254760','ceramic')
    console(m,'Black glass display',[(-.283,.108,.073,.746,.62),(-.279,.192,.105,.746,.56),
        (-.271,.221,.110,.745,.54),(-.262,.233,.115,.745,.54)],'29282D','lens')
    console(m,'Amber dispatch readout',[(-.287,.098,.013,.748,.51),(-.285,.112,.021,.748,.60),
        (-.283,.114,.020,.748,.60)],'FFCA57','ceramic')
    m.tube('Rubber antenna',[(.143,.045,.930),(.167,.047,1.017),(.180,.047,1.087)],
           .018,rubber,'rubber')
    m.ell('Brass aerial ball',(.180,.047,1.078),(.034,.034,.034),'E3B564','metal')
    for side,label in ((-1,'L'),(1,'R')):
        for off,rx,ry,rz,color in [(0,.041,.111,.134,brass),(.026,.033,.087,.102,'DEAF66')]:
            m.ell('Acoustic coupling '+label,(side*(.298+off),.001,.747),(rx,ry,rz),color,'metal')
        bone='Arm.'+label
        m.lathe('Rounded brass epaulette '+label,(side*.178,0,.444),
                [(-.028,.080,.072),(-.018,.084,.080),(.006,.078,.078),(.043,.054,.060),(.061,.026,.037)],
                brass,'metal',bone,(0,-side*27,0))
        for i in range(3):
            x=side*(.221-.007*i);z=.315+.034*i
            m.lathe('Accordion bellow '+label+str(i),(x,-.008,z),
                    [(-.010,.058,.059),(0,.065,.066),(.010,.061,.062)],'38393B','rubber',bone,(0,-side*17,0))
        m.lathe('Cobalt gauntlet '+label,(side*.219,-.01,.274),
                [(-.019,.058,.059),(-.012,.066,.069),(.021,.066,.069),(.030,.059,.061)],
                blue,'ceramic',bone,(0,-side*15,0))
        m.ell('Rubber boot '+label,(side*.099,-.017,.057),(.082,.092,.059),'292A2B','rubber','Leg.'+label)
    for i in range(3):
        z=.290+i*.043
        m.box('Brass indicator bezel '+str(i),(0,m.coat_point(0,z,.005),z),
              (.113,.014,.026),brass,'metal','Torso',.007)
        m.box('Ivory indicator '+str(i),(0,m.coat_point(0,z,.014),z),
              (.103,.012,.018),'FCE4A0','ceramic','Torso',.006)
