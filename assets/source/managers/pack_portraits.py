"""Rebuild the manager cards from the concept sheets and their full-size silhouette masks."""

import argparse
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image

from review_sheets import REPO, reference_cells

OUTPUT = REPO / "src/ui/managers"
MASKS = Path(__file__).with_name("portrait-masks")
SIZE = 256
COLUMNS = 6
PADDING = 6


def cut_figure(cell, mask):
    # Remove the original cream backdrop from the soft edge before resampling.
    rgb = np.asarray(cell.convert("RGB"), dtype=np.float32)
    samples = np.concatenate((rgb[:, :5], rgb[:, -5:]), axis=1)
    backdrop = np.median(samples, axis=1, keepdims=True)
    alpha = np.asarray(mask, dtype=np.float32)[:, :, None] / 255
    colors = (rgb - backdrop * (1 - alpha)) / np.maximum(alpha, 1 / 255)
    figure = Image.fromarray(np.uint8(colors.clip(0, 255).round()))
    figure.putalpha(mask)
    return figure.crop(mask.getbbox())


def pack_event():
    # Keep optional outfits out of the public avatar index and campaign roster.
    skin = json.loads((REPO / "backend/lte/skins/alien-pickup/9/skin.json").read_text())
    cast = skin["behaviorConfig"]["castArt"]
    columns = 4
    sheet = Image.new("RGBA", (columns * SIZE, math.ceil(len(cast) / columns) * SIZE))
    for index, slug in enumerate(cast.values()):
        path = REPO / "docs/manager/roster" / slug
        with Image.open(path / ("cutout.png" if slug == "pip-alien" else "portrait.png")) as portrait:
            paste_figure(sheet, portrait.crop(portrait.getchannel("A").getbbox()), index, columns)
    sheet.save(OUTPUT / "area-51.webp", quality=94, method=6)
    manifest = {"size": SIZE, "columns": columns, "cast": cast}
    (OUTPUT / "area-51.json").write_text(json.dumps(manifest, indent=2) + "\n")


def paste_figure(sheet, figure, index, columns):
    figure.thumbnail((SIZE - 2 * PADDING, SIZE - 2 * PADDING), Image.Resampling.LANCZOS)
    x = index % columns * SIZE + (SIZE - figure.width) // 2
    y = index // columns * SIZE + SIZE - PADDING - figure.height
    sheet.paste(figure, (x, y))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--alien-pickup", action="store_true")
    if parser.parse_args().alien_pickup:
        return pack_event()

    roster = json.loads((REPO / "src/game/data/managers.json").read_text())["roster"]
    ids = sorted(manager["id"] for manager in roster)
    cells = dict(reference_cells())
    masks = dict(reference_cells(MASKS))
    sheet = Image.new("RGBA", (COLUMNS * SIZE, math.ceil(len(ids) / COLUMNS) * SIZE))
    for index, slug in enumerate(ids):
        if slug in cells:
            mask = masks[slug]
            if not mask.getbbox():
                raise ValueError(f"Missing silhouette for {slug}")
            figure = cut_figure(cells[slug], mask)
        else:
            path = REPO / "docs/manager/roster" / slug / "cutout.png"
            with Image.open(path) as cutout:
                if cutout.mode != "RGBA" or cutout.getchannel("A").getextrema() != (0, 255):
                    raise ValueError(f"Expected transparent portrait in {path}")
                figure = cutout.crop(cutout.getchannel("A").getbbox())
        paste_figure(sheet, figure, index, COLUMNS)
    sheet.save(OUTPUT / "portraits.webp", quality=94, method=6)
    manifest = {"size": SIZE, "columns": COLUMNS, "ids": ids}
    (OUTPUT / "portraits.json").write_text(json.dumps(manifest, indent=2) + "\n")


if __name__ == "__main__":
    main()
