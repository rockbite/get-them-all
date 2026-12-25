"""Rebuild offline font subsets from upstream Noto TTFs; --cjk-only needs only the JP/KR/SC sources."""
import argparse
import json
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from fontTools.ttLib import TTFont

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("sources", type=Path, help="Directory containing upstream Noto TTFs")
parser.add_argument("--cjk-only", action="store_true", help="Rebuild Japanese, Korean and Chinese subsets only")
options = parser.parse_args()
root = Path(__file__).resolve().parents[2]
sources = options.sources
dest = root / "public/assets/fonts"
skins = [json.loads(path.read_text()).get("translations", {})
         for path in (root / "backend/lte/skins").glob("*/*/skin.json")]

def values(item):
    if isinstance(item, str):
        yield item
    elif isinstance(item, dict):
        for value in item.values():
            yield from values(value)
    elif isinstance(item, list):
        for value in item:
            yield from values(value)

def subset(source, target, selection):
    subprocess.run([sys.executable, "-m", "fontTools.subset", str(sources / (source + ".ttf")), selection,
                    "--layout-features=*", "--flavor=woff2", "--output-file=" + str(dest / (target + ".woff2"))], check=True)

if not options.cjk_only:
    subset("notosansarabic", "picker-arabic", "--text=العربية")
# Country names use the same CLDR region labels as the in-game flag picker.
region_names = json.loads(subprocess.check_output(["node", "--import", "tsx", "--input-type=module", "-e", """
import { countries } from './src/shared/countries.ts';
import { availableLocales } from './src/localization/LocaleService.ts';
console.log(JSON.stringify(Object.fromEntries(availableLocales.map(({id}) => {
  const names = new Intl.DisplayNames(id, {type:'region'});
  return [id, countries.map(code => names.of(code)).join('')];
}))));
"""], cwd=root))
if not options.cjk_only:
    text = "".join(values(skins)) + "".join(region_names.values())
    text += "".join(values(json.loads((root / "src/game/data/city-itinerary.json").read_text())))
    for locale in ("es", "hy"):
        for path in (root / "src/localization" / locale).glob("*.ts"):
            text += path.read_text()
    for path in (root / "src/localization/locales").glob("*.json"):
        text += "".join(values(json.loads(path.read_text())))
    extended = "".join(sorted({c for c in text if 0x100 <= ord(c) <= 0x52f or 0x1e00 <= ord(c) <= 0x1eff or ord(c) == 0x2116}))
    subset("notosans", "noto-extended", "--text=" + extended)
    subset("notosansarabic", "noto-arabic", "--unicodes=U+0600-06FF,U+0750-077F,U+08A0-08FF,U+200C-200F")
    subset("notosanssc", "picker-han", "--text=日本語简体中文")
    subset("notosanskr", "picker-hangul", "--text=한국어")
with TemporaryDirectory() as directory:
    for locale, source in [("ja", "notosansjp"), ("ko", "notosanskr"), ("zh", "notosanssc")]:
        catalog = json.loads((root / "src/localization/locales" / (locale + ".json")).read_text())
        text = "".join(values(catalog)) + "".join(text for skin in skins for text in values(skin.get(locale, {}))) + region_names[locale]
        # Keep the locale glyph variant. Latin digits and punctuation use the existing HUD face.
        chars = "".join(sorted({c for c in text if ord(c) >= 0x2e00} | set("日本語한국어简体中文")))
        path = Path(directory) / locale
        path.write_text(chars)
        subset(source, "noto-" + locale, "--text-file=" + str(path))


# Test the actual cmap of the shipped fonts, including locale-specific Han variants.
coverage = {}
for path in sorted(dest.glob("*.woff2")):
    with TTFont(path) as font:
        coverage[path.stem] = "".join(chr(cp) for cp in sorted(font.getBestCmap()) if cp > 127)
out = root / "tests/game/fixtures/hud-font-coverage.json"
out.parent.mkdir(exist_ok=True, parents=True)
out.write_text(json.dumps(coverage, ensure_ascii=False, indent=2) + "\n")
