"""Make the roster's full contact sheet and four larger reference comparisons."""

import json
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

REPO = Path(__file__).resolve().parents[3]
DOCS = REPO / "docs/manager"
OUT = DOCS / "roster"
SHEETS = [
    (
        "uniforms",
        "Uniforms",
        "8-Character-Grid",
        4,
        2,
        [
            "bellhop",
            "rail-conductor",
            "ferry-captain",
            "pilot",
            "ground-crew",
            "medic",
            "mayor",
            "executive",
        ],
    ),
    (
        "public-service",
        "Public service",
        "Public-Service-Grid",
        3,
        3,
        [
            None,
            "army-officer",
            "hazmat",
            "inspector",
            "candidate",
            "nurse",
            "surgeon",
            "firefighter",
            "police",
        ],
    ),
    (
        "specialists",
        "Specialists",
        "More-Character-Concepts",
        3,
        3,
        [
            "smiling-president",
            "marine",
            "admiral",
            "inmate",
            "astronaut",
            "chef",
            "construction",
            "beekeeper",
            "explorer",
        ],
    ),
    (
        "transit",
        "Transit staff",
        "Transit-Staff",
        3,
        1,
        ["transit-driver", "transit-vest", "dispatcher"],
    ),
]
NAMES = {
    "smiling-president": "President · blue tie",
    "transit-vest": "Transit attendant",
    "transit-driver": "Transit driver",
}


def label(slug):
    return NAMES.get(slug, slug.replace("-", " ").capitalize())


def font(size, bold=False):
    names = (
        ("/System/Library/Fonts/Supplemental/Arial Bold.ttf", "DejaVuSans-Bold.ttf")
        if bold
        else ("/System/Library/Fonts/Supplemental/Arial.ttf", "DejaVuSans.ttf")
    )
    for name in names:
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            pass
    return ImageFont.load_default(size=size)


def crop_reference(cell):
    a = np.asarray(cell, dtype=float)
    baseline = np.median(np.concatenate([a[:, :7], a[:, -7:]], axis=1), axis=1)
    mask = np.max(np.abs(a - baseline[:, None, :]), axis=2) > 15
    image = Image.fromarray((mask * 255).astype("uint8")).filter(ImageFilter.MedianFilter(3))
    center = (cell.width // 2, cell.height // 2)
    if image.getpixel(center):
        ImageDraw.floodfill(image, center, 126)
        image = image.point(lambda value: 255 if value == 126 else 0)
    bounds = image.getbbox()
    if not bounds:
        return cell
    x, y, r, b = bounds
    return cell.crop((max(0, x - 9), max(0, y - 7), min(cell.width, r + 9), min(cell.height, b + 9)))


def reference_cells(directory=DOCS):
    for _, _, file, cols, rows, slugs in SHEETS:
        im = Image.open(directory / f"Everybody-Through-{file}.png")
        xs = (
            [0, 423, 770, 1105, 1536]
            if cols == 4
            else [round(i * im.width / cols) for i in range(cols + 1)]
        )
        ys = [0, 720] if rows == 1 else [0, 424, 814, 1254] if rows == 3 else [0, 516, 1024]
        for k, slug in enumerate(slugs):
            if slug is None:
                continue
            x, y = k % cols, k // cols
            box = (xs[x], ys[y], xs[x + 1], ys[y + 1])
            yield slug, im.crop(box)


def references():
    return {slug: crop_reference(cell.convert("RGB")) for slug, cell in reference_cells()}


def place(canvas, image, x, y, w, h):
    im = image.copy()
    im.thumbnail((w, h), Image.Resampling.LANCZOS)
    canvas.paste(
        im,
        (x + (w - im.width) // 2, y + (h - im.height) // 2),
        im.getchannel("A") if im.mode == "RGBA" else None,
    )


def draw(refs, slugs, out, title, cols, width=450, height=225, field=False, names=None):
    rows = (len(slugs) + cols - 1) // cols
    stride = height + 65
    board = Image.new("RGB", (cols * width, 66 + rows * stride), "#f8f0e8")
    brush = ImageDraw.Draw(board)
    brush.text((16, 13), title, font=font(29, True), fill="#312c27")
    for k, slug in enumerate(slugs):
        x = k % cols * width
        y = 61 + (k // cols) * stride
        brush.line((x + 12, y, x + width - 12, y), fill="#d4c7b9")
        brush.text((x + 15, y + 6), names[slug] if names else label(slug),
                   font=font(19, True), fill="#332c27")
        ui = Image.open(OUT / slug / "portrait.png").convert("RGBA")
        ui = ui.crop(ui.getchannel("A").getbbox())
        pair_width = (width - (90 if field else 0)) // 2
        for i, (im, name) in enumerate(((refs[slug], "Reference"), (ui, "UI model"))):
            place(board, im, x + i * pair_width + 5, y + 35, pair_width - 10, height)
            brush.text(
                (x + pair_width * (0.5 + i), y + height + 40),
                name,
                anchor="mt",
                font=font(14),
                fill="#716155",
            )
        if field:
            low = Image.open(OUT / slug / "field.png").convert("RGBA")
            low = low.crop(low.getchannel("A").getbbox())
            field_x = x + 2 * pair_width
            place(board, low, field_x + 3, y + height - 31, 84, 66)
            brush.text(
                (field_x + 45, y + height + 40), "Field", anchor="mt", font=font(14), fill="#716155"
            )
    board.save(out, quality=94, subsampling=0)


def event_collection():
    roster = json.loads((REPO / "src/game/data/managers.json").read_text())["roster"]
    return [manager for manager in roster if manager.get("eventExclusive")]


def draw_event_cards(managers):
    """Review the same Sunburst figures used by the inventory, at concept resolution."""
    width, height = 354, 405
    board = Image.new("RGB", (3 * width + 48, ((len(managers) + 2) // 3) * height + 48), "#f0e9df")
    brush = ImageDraw.Draw(board)
    for index, manager in enumerate(managers):
        x, y = 24 + index % 3 * width, 24 + (index // 3) * height
        brush.rounded_rectangle((x + 5, y + 5, x + width - 5, y + height - 5),
                                radius=14, fill="#fbf7f1", outline="#d6cbb9", width=2)
        with Image.open(OUT / manager["id"] / "cutout.png") as image:
            place(board, image.crop(image.getchannel("A").getbbox()), x + 16, y + 18, width - 32, height - 101)
        brush.text((x + width / 2, y + height - 74), manager["name"], anchor="mt",
                   font=font(25, True), fill="#242a32")
        brush.text((x + width / 2, y + height - 40), manager["event"], anchor="mt",
                   font=font(16), fill="#575e63")
    board.save(OUT / "event-concepts/rotation.jpg", quality=94, subsampling=0)


def draw_event_reviews():
    managers = event_collection()
    if not managers:
        return
    draw_event_cards(managers)
    refs = {}
    for manager in managers:
        slug = manager["id"]
        with Image.open(OUT / slug / "cutout.png") as figure:
            refs[slug] = figure.crop(figure.getchannel("A").getbbox())
    names = {manager["id"]: manager["name"] for manager in managers}
    draw(refs, list(refs), OUT / "event-concepts/model-comparison.jpg",
         "Event managers · concepts and Blender models", 3, 475, 235, field=True, names=names)
    draw(refs, list(refs)[:3], OUT / "event-concepts/rescue-team-fit.jpg",
         "Rescue team · concepts and Blender models", 3, 475, 385, field=True, names=names)


if __name__ == "__main__":
    refs = references()
    all_slugs = []
    for group, title, _, _, _, members in SHEETS:
        slugs = [s for s in members if s and s != "pilot"]
        all_slugs += slugs
        draw(refs, slugs, OUT / f"{group}.jpg", title, 3, 470, 255)
    draw(
        refs,
        all_slugs,
        OUT / "all-managers.jpg",
        "Get Them Out · 27 manager references and models",
        4,
        545,
        235,
        field=True,
    )

    icons = Image.new("RGB", (7 * 162, 4 * 186), "#f3e8dd")
    brush = ImageDraw.Draw(icons)
    for index, slug in enumerate(all_slugs):
        x = index % 7 * 162
        y = index // 7 * 186
        im = Image.open(OUT / slug / "icon.png").convert("RGBA")
        place(icons, im, x + 4, y, 154, 154)
        brush.text((x + 81, y + 160), label(slug), anchor="mt", font=font(13), fill="#43382e")
    icons.save(OUT / "icons.jpg", quality=93)
    draw_event_reviews()
