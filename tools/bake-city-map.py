"""Rebake the HUD PNGs after changing campaign geography or the route order."""
import json
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'assets/raw/hud'
SCALE = 8  # Supersample in logical units, then downsample to the 2x HUD atlas.

# Simplified coastlines in longitude/latitude pairs.
COASTS = [
  [-167,68,-148,70,-125,69,-110,72,-93,70,-86,67,-79,72,-62,68,-62,58,-52,52,-59,47,-68,46,-75,40,-80,32,-81,25,-84,30,-92,29,-97,24,-97,19,-92,18,-87,21,-87,16,-82,9,-78,8,-82,7,-90,14,-100,17,-106,24,-115,30,-120,37,-125,48,-134,56,-143,60,-151,59,-163,55,-155,61,-166,61],
  [-73,78,-43,81,-23,77,-19,69,-37,61,-45,59,-53,65,-55,72],
  [-81,12,-73,12,-61,10,-51,4,-49,0,-35,-5,-38,-13,-40,-20,-48,-28,-53,-34,-58,-37,-65,-43,-69,-55,-73,-52,-75,-44,-73,-33,-76,-20,-81,-6,-78,0],
  [-17,15,-16,23,-10,30,-6,36,2,37,10,37,13,33,21,33,30,31,33,28,36,21,43,12,51,12,49,5,43,-1,40,-10,40,-16,35,-24,29,-32,21,-35,17,-30,12,-18,12,-6,9,0,5,5,-2,5,-10,7],
  [-10,36,-9,43,-2,44,-5,48,2,50,6,54,9,55,9,58,5,59,8,64,19,70,29,71,25,65,30,62,40,68,58,69,75,74,99,76,118,72,139,72,153,69,170,69,179,66,170,61,155,58,163,61,160,53,156,50,151,58,145,56,140,52,140,47,133,43,129,42,129,36,126,35,125,40,119,39,121,32,119,25,111,21,108,22,106,19,109,12,105,9,101,13,101,6,104,2,100,5,98,16,93,22,89,22,87,20,80,9,77,8,73,16,69,22,62,25,58,25,57,23,59,21,54,17,46,13,43,13,38,21,35,29,34,31,36,36,32,36,28,37,27,41,24,40,23,36,20,40,15,44,16,39,13,41,10,44,6,43,3,43,0,39],
  [-8,50,-5,57,-2,59,0,55,1,51], [-25,64,-23,67,-15,66,-14,64],
  [129,32,133,34,138,36,141,41,142,44,145,44,142,38,139,35,135,33],
  [119,17,122,19,123,14,126,9,124,7,121,12],
  [95,5,100,1,106,-6,106,-7,101,-5], [106,-6,116,-8,114,-9,106,-8],
  [109,2,114,5,118,4,118,-1,115,-4,111,-3],
  [131,-2,139,-3,147,-6,151,-10,144,-9,138,-6],
  [113,-22,115,-18,122,-17,126,-13,132,-12,137,-15,142,-11,145,-16,149,-21,153,-28,151,-34,146,-39,141,-38,136,-35,132,-33,125,-33,118,-35,114,-30],
  [166,-46,172,-40,175,-39,177,-37,175,-42,170,-46],
  [44,-14,49,-12,50,-16,46,-25,44,-23],
]

def canvas(width, height):
    return Image.new('RGBA', (width * SCALE, height * SCALE))


def save(image, name):
    size = tuple(n * 2 // SCALE for n in image.size)
    image.resize(size, Image.Resampling.LANCZOS).save(OUT / f'{name}.png')


def point(lon, lat):
    return ((5 + (lon + 180) / 360 * 284) * SCALE,
            (4 + (82 - lat) / 144 * 112) * SCALE)


def circle(draw, center, radius, color):
    x, y = center
    r = radius * SCALE
    draw.ellipse((x - r, y - r, x + r - 1, y + r - 1), fill=color)


world = canvas(294, 120)
draw = ImageDraw.Draw(world)
draw.rounded_rectangle((0, 0, world.width - 1, world.height - 1), radius=7 * SCALE, fill='#dfede9')
for coast in COASTS:
    draw.polygon([point(lon, lat) for lon, lat in zip(coast[::2], coast[1::2])], fill='#afc9be')

cities = json.loads((ROOT / 'src/game/data/city-itinerary.json').read_text())
stops = [(city['lon'], city['lat']) for city in cities]
# The client draws the route in each player’s saved order.
for stop in stops:
    circle(draw, point(*stop), 1.45, '#526e63')
save(world, 'city-map-world')

pin = canvas(16, 16)
draw = ImageDraw.Draw(pin)
circle(draw, (8 * SCALE, 8 * SCALE), 6.8, '#fffcf3')
circle(draw, (8 * SCALE, 8 * SCALE), 4.6, '#bb510f')
save(pin, 'city-map-pin')

dot = canvas(16, 16)
circle(ImageDraw.Draw(dot), (8 * SCALE, 8 * SCALE), 8, 'white')
save(dot, 'city-map-stop')

highlight = canvas(258, 24)
ImageDraw.Draw(highlight).rounded_rectangle(
    (0, 0, highlight.width - 1, highlight.height - 1), radius=5 * SCALE, fill='#ffe4c5')
save(highlight, 'city-map-highlight')
