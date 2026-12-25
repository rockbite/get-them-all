"""Rebuild public/assets/fonts/asap.woff2 from the upstream Asap variable TTF in argv[1] (Google Fonts, OFL).

The HUD uses Asap Bold, ExtraBold and Black at the default width. Keep the weight axis from 500 to 900,
pin the width axis and ship Latin, Latin Extended and Vietnamese. Cyrillic, Greek and other scripts fall
back to the Noto faces later in the HUD font stack."""
import sys
from pathlib import Path
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

root = Path(__file__).resolve().parents[2]
font = TTFont(sys.argv[1])
options = subset.Options()
options.layout_features = ["*"]
options.name_IDs = ["*"]
subsetter = subset.Subsetter(options)
subsetter.populate(unicodes=subset.parse_unicodes(
    "U+0020-007E,U+00A0-024F,U+0259,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0300-0301,U+0303-0304,U+0308-0309,"
    "U+0323,U+1E00-1EFF,U+2000-206F,U+20AB,U+20AC,U+2116,U+2122,U+2212"))
subsetter.subset(font)
# Subset first: instancing the full font leaves gvar entries the subsetter cannot resolve.
font = instancer.instantiateVariableFont(font, {"wght": (500, 900), "wdth": 100})
font.flavor = "woff2"
target = root / "public/assets/fonts/asap.woff2"
font.save(target)
print(target, target.stat().st_size, "bytes")
