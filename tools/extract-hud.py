"""Re-cut approved artwork. Runtime packing only needs Node and the raw PNGs."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter
import numpy as np

root = Path(__file__).resolve().parents[1]
donors = root / 'docs/UI reference for style'
out = root / 'assets/raw/hud'
out.mkdir(parents=True, exist_ok=True)
def donor(number):
    return Image.open(next(donors.glob(f'{number:02}-*'))).convert('RGB')

toolbar, promotion, sheet = donor(4), donor(5), donor(3)
def glyph(source, box, name):
    rgb = np.asarray(source.crop(box), dtype=float)
    # Remove the warm panel matte. Retain the original edge coverage in alpha.
    lum = rgb.mean(axis=2)
    alpha = np.uint8(255 * np.clip((222 - lum) / (222 - 58), 0, 1))
    result = Image.new('RGBA', alpha.shape[::-1], 'white')
    result.putalpha(Image.fromarray(alpha))
    result.crop(result.getbbox()).save(out / f'{name}.png')

for name, box in {
    'promo': (66,1467,173,1559), 'flywheel': (359,1464,451,1556),
    'motor': (517,1468,583,1556), 'size': (649,1468,734,1554),
    'guests': (789,1468,873,1554), 'people': (637,49,714,119),
}.items():
    glyph(toolbar, box, name)
glyph(promotion, (216,1465,311,1560), 'gear')
glyph(promotion, (844,1077,883,1114), 'close')
glyph(donor(2), (784,1298,859,1367), 'upgrades')
glyph(promotion, (61,1272,117,1318), 'group')

speed_card = donor(1)
with Image.open(out / 'arrow-up.png') as arrow:
    arrow.transpose(Image.Transpose.ROTATE_270).save(out / 'arrow-right.png')
glyph(speed_card, (473,636,491,654), 'plus')

coin = toolbar.crop((50,52,118,119))
rgb = np.asarray(coin, dtype=float)
alpha = np.uint8(np.clip((rgb[:,:,0] - rgb[:,:,2] - 48) / 95, 0, 1) * 255)
coin.putalpha(Image.fromarray(alpha))
coin.crop(coin.getbbox()).save(out / 'ring.png')

def patch(name, face, radius, shadow, top, bottom):
    # Sample the face from a clean vertical strip. Preserve the top lip, round
    # corners and outer shadow in the fixed caps on both axes.
    cap = radius + shadow + 2
    side = cap * 2 + 4
    scale = 3
    dims = (side*scale, side*scale)
    mask = Image.new('L', dims)
    inset = shadow*scale
    rect = (inset,inset,(side-shadow)*scale-1,(side-shadow)*scale-1)
    ImageDraw.Draw(mask).rounded_rectangle(rect, radius=radius*scale, fill=255)
    image = Image.new('RGBA', dims)
    if shadow:
        under = Image.new('L',dims)
        under.paste(mask,(0,round(shadow*scale*.42)))
        tint = Image.new('RGBA',dims,(90,62,40))
        tint.putalpha(under.filter(ImageFilter.GaussianBlur(shadow*scale*.38)).point(lambda a: a*.23))
        image.alpha_composite(tint)
    body = Image.new('RGBA',dims)
    paint = ImageDraw.Draw(body)
    for y in range(dims[1]):
        t = np.clip((y-inset)/(dims[1]-2*inset),0,1)
        c = face.getpixel((0,min(face.height-1,int(t*face.height))))
        paint.line((0,y,dims[0],y),fill=c)
    body.putalpha(mask)
    image.alpha_composite(body)
    paint = ImageDraw.Draw(image)
    paint.arc(rect, 205, 332, fill=top, width=scale)
    paint.arc(rect, 33, 149, fill=bottom, width=scale)
    image = image.resize((side,side),Image.Resampling.LANCZOS)
    raw = Image.new('RGBA',(side+2,side+2))
    raw.paste(image,(1,1))
    paint = ImageDraw.Draw(raw)
    paint.line((cap+1,0,side-cap,0),fill='black')
    paint.line((0,cap+1,0,side-cap),fill='black')
    raw.save(out / (name+'.9.png'))

patch('panel', toolbar.crop((187,1444,188,1634)), 31, 10, '#fff8ee','#e8d4bf')
patch('action', sheet.crop((862,1120,863,1178)), 23, 3, '#51473c','#312c25')
patch('quiet', sheet.crop((865,1355,866,1416)), 23, 0, '#ebd8c4','#d6c0ab')
# Start the tail inside the panel face and continue its lower lip around the point.
w, h, scale = 44, 24, 4
mask = Image.new('L', (w*scale, h*scale))
profile = [(0,4), (4,4.5), (7,6), (19,17), (21,18.2), (23,18.2),
           (25,17), (37,6), (40,4.5), (44,4)]
edge = [(round(x*scale), round(y*scale)) for x, y in profile]
ImageDraw.Draw(mask).polygon([(0, 0), (w*scale-1, 0), *reversed(edge)], fill=255)
shadow = Image.new('L', mask.size)
shadow.paste(mask, (0, 2*scale))
tip = Image.new('RGBA', mask.size, (90,62,40))
# Fade into the panel's existing shadow where the shoulders meet its lower edge.
shadow_alpha = np.asarray(shadow.filter(ImageFilter.GaussianBlur(scale)))
x = np.arange(mask.width)
shoulder_blend = np.clip(np.minimum(x, mask.width - 1 - x) / (6 * scale), 0, 1)
tip.putalpha(Image.fromarray(np.uint8(shadow_alpha * .18 * shoulder_blend)))
face = Image.new('RGBA', mask.size, '#fbeee1')
ImageDraw.Draw(face).line(edge, fill='#e8d4bf', width=scale)
face.putalpha(mask)
tip.alpha_composite(face)
tip.resize((w,h), Image.Resampling.LANCZOS).save(out/'tip.png')
# A single atlas texel quad is shared by the projected dial marks and timer.
Image.new('RGBA',(4,4),'white').save(out/'line.png')

master = Image.open(root/'assets/source/hud/missing-icons.png').convert('RGBA')
for i, name in enumerate(['blade','ticket']):
    glyph_mask = master.crop((i*master.width//2,0,(i+1)*master.width//2,master.height)).getchannel('A')
    glyph_mask = glyph_mask.crop(glyph_mask.getbbox())
    glyph_mask.thumbnail((90,90),Image.Resampling.LANCZOS)
    sprite = Image.new('RGBA',glyph_mask.size,'white')
    sprite.putalpha(glyph_mask)
    sprite.save(out/(name+'.png'))
