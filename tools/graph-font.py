#!/usr/bin/env python3
"""Makes the fonts for watches without vector fonts: watch-app/fonts/, a set for each screen width.

    pip install pillow
    python3 tools/graph-font.py /path/to/folder

The folder holds RobotoCondensed-Bold.ttf and RobotoCondensed-Regular.ttf (Apache License 2.0); the Connect IQ SDK's
Fonts folder does. Connect IQ takes bitmap fonts in the BMFont format: a picture with every character, and a text
file saying where each one is.
"""

import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

FONTS = Path(__file__).resolve().parent.parent / "watch-app" / "fonts"
# Screen width in px: whether the watches that wide dim the screen, which takes thin digits. The sizes below are for
# the first and grow with the width.
WIDTHS = {218: False, 260: False, 360: True, 390: True, 416: True, 454: True}
VALUES = [("ValueHuge", "ThinHuge", 67), ("GraphValue", "ThinLarge", 54), ("GraphValueSmall", "ThinMedium", 40), ("ValueCell", "ThinCell", 27), ("ValueTiny", "ThinTiny", 20)]
TEXTS = [("GraphSpan", 12), ("GraphLabel", 13), ("GraphHint", 14), ("GraphUnit", 17)]
DIGITS = "0123456789.-:°"
# Latin-1, dashes and the ellipsis. Keep in step with hasGlyphs in watch-app/source-bitmap/Fonts.mc.
TEXT = "".join(map(chr, [*range(0x20, 0x7F), *range(0xA0, 0x100)])).replace("\u00ad", "") + "–—…"
SHEET = 256


def make(out, name, weight, size, chars):
    font = ImageFont.truetype(str(Path(sys.argv[1]) / f"RobotoCondensed-{weight}.ttf"), size)
    boxes = {c: font.getbbox(c, anchor="ls") for c in chars}
    base = -min(b[1] for b in boxes.values())
    height = base + max(b[3] for b in boxes.values())
    sheet = max(SHEET, (sum(b[2] - b[0] + 2 for b in boxes.values()) + 4) // 4 * 4 if len(chars) < 20 else 0)
    places = {}
    x, y = 1, 1
    for c, (left, _, right, _) in boxes.items():
        if x + right - left + 1 > sheet:
            x, y = 1, y + height + 1
        places[c] = (x, y)
        x += right - left + 2
    picture = Image.new("L", (sheet, y + height + 1), 0)
    draw = ImageDraw.Draw(picture)
    lines = []
    for c, (left, top, right, bottom) in boxes.items():
        x, y = places[c]
        draw.text((x - left, y + base), c, font=font, fill=255, anchor="ls")
        lines.append(
            f"char id={ord(c)} x={x} y={y + base + top} width={right - left} height={bottom - top} "
            f"xoffset={left} yoffset={base + top} xadvance={round(font.getlength(c))} page=0 chnl=15"
        )
    picture.save(out / f"{name}-{size}.png")
    (out / f"{name}-{size}.fnt").write_text("\n".join([
        f'info face="Roboto Condensed" size={size} bold={int(weight == "Bold")} italic=0 charset="" unicode=1 stretchH=100 smooth=1 aa=1 padding=0,0,0,0 spacing=1,1 outline=0',
        f"common lineHeight={height} base={base} scaleW={sheet} scaleH={picture.height} pages=1 packed=0 alphaChnl=0 redChnl=0 greenChnl=0 blueChnl=0",
        f'page id=0 file="{name}-{size}.png"',
        f"chars count={len(lines)}",
        *lines,
    ]) + "\n")


for width, dims in WIDTHS.items():
    out = FONTS / str(width)
    out.mkdir(parents=True, exist_ok=True)
    px = lambda size: round(size * width / 218)
    fonts = []
    for bold, thin, size in VALUES:
        make(out, "graph-value", "Bold", px(size), DIGITS)
        fonts.append((bold, f"graph-value-{px(size)}"))
        if dims:
            make(out, "graph-thin", "Regular", px(size), DIGITS)
        # The code names both, so a watch that never dims has the bold ones twice.
        fonts.append((thin, f"graph-{'thin' if dims else 'value'}-{px(size)}"))
    make(out, "graph-number", "Bold", px(15), TEXT)
    fonts.append(("GraphNumber", f"graph-number-{px(15)}"))
    for name, size in TEXTS:
        make(out, "graph-text", "Regular", px(size), TEXT)
        fonts.append((name, f"graph-text-{px(size)}"))
    (out / "fonts.xml").write_text("\n".join([
        "<fonts>",
        "    <!-- Roboto Condensed (Apache License 2.0), made by tools/graph-font.py. Don't edit. -->",
        *(f'    <font id="{name}" filename="{file}.fnt" antialias="true"/>' for name, file in fonts),
        "</fonts>",
    ]) + "\n")
