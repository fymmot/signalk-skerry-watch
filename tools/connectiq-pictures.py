#!/usr/bin/env python3
"""Makes the pictures for the Connect IQ Store, in watch-app/store/ (macOS). The texts are in listing.md there.

    python3 tools/connectiq-pictures.py

The watch's screens are cut out of docs/demo.mp4, so make that first if the app's look has changed (tools/demo/record.py).
connectiq/README.md says where the lettering and the picture of the web app come from. Needs rsvg-convert and ffmpeg, the
project's npm packages, and the Connect IQ SDK's fonts.
"""

import base64
import math
import os
import re
import subprocess
import sys
import tempfile
from html import escape
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "demo"))
import record
import trip

ROOT = record.ROOT
HERE = Path(__file__).resolve().parent / "connectiq"
OUT = ROOT / "watch-app/store"
GOLD, NAVY, BLUE = "#F6D7A0", "#1E3557", "#2C5085"
CARD = 1000

# The sea: two low swells, blue behind navy. Each is two waves of different lengths, so that it never looks like a
# pattern: how far under the horizon it lies, how high it is, where it starts and how long it is. In a screen image's px.
SWELLS = [(BLUE, -9, 12.1, 2.6, 748.8), (NAVY, 13, 11, 0.4, 640)]
HORIZON = 520

# The screens from the demo: file name -> the caption in trip.py, and which of its steps.
SCREENS = {**record.STILLS, "sail-numbers": ("Saved as a Garmin activity", 5)}

# The screen images: the lines of the title, the line under it if there is one, and what to show: the web app, or watch
# screens (a name in SCREENS, its middle and its radius). One sea runs through all of them, so their order can change.
CARDS = [
    (["Easy to read data"], None, [("two-values", 605, 635, 355)]),
    (["History for", "any value"], None, [("graph", 605, 635, 355)]),
    (["Apparent and", "true wind"], None, [("wind-dial", 605, 635, 355)]),
    (["Customize your", "own pages"], None, "web app"),
    (["Record your sail"], "With wind, speed and depth from your boat", [("sail-track", 265, 505, 220), ("sail-numbers", 675, 695, 285)]),
]
GAP = 10  # between two screens where one is over the other


def run(*command, **more):
    return subprocess.run([str(c) for c in command], check=True, **more)


def data_uri(path):
    return "data:image/png;base64," + base64.b64encode(path.read_bytes()).decode()


def screen(name, work, cx, cy, r):
    """A watch's screen from the demo, r px from its middle to its edge. It has no line around it: the black is enough."""
    path = work / f"{name}.png"
    if not path.exists():
        caption, step = SCREENS[name]
        steps = trip.steps()
        i = [c for c, *_ in steps].index(caption) + step
        at = (sum(ms for *_, ms in steps[:i]) + steps[i][3] / 2) / 1000
        half = int(record.watch_drawing(work)[1] * record.ZOOM)
        x, y = (int(m - half) for m in record.MIDDLE)
        run("ffmpeg", "-y", "-loglevel", "error", "-ss", at, "-i", ROOT / "docs/demo.mp4", "-frames:v", 1,
            "-vf", f"crop={2 * half}:{2 * half}:{x}:{y}", path)
    clip = f"c-{name}"
    return (
        f'<clipPath id="{clip}"><circle cx="{cx}" cy="{cy}" r="{r}"/></clipPath>'
        f'<image x="{cx - r}" y="{cy - r}" width="{2 * r}" height="{2 * r}" clip-path="url(#{clip})" href="{data_uri(path)}"/>')


def in_grey(drawing):
    """The watch in dark grey instead of its own blue, with the green button like the other one. Only here: the web app
    shows its own colours."""
    def grey(r, g, b):
        light = round(0.9 * (0.3 * r + 0.59 * g + 0.11 * b))
        return f"#{light:02x}{light + 2:02x}{light + 4:02x}" if b > r else None

    for green, other in (("#4fc4a0", "#343d52"), ("#b8f2de", "#6f7a94")):
        if green not in drawing:
            sys.exit(f"The watch's green button has other colours than {green} now: see web/watchDrawing.ts.")
        drawing = drawing.replace(green, other)
    drawing = re.sub(r"#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})\b", lambda m: grey(*(int(c, 16) for c in m.groups())) or m[0], drawing)
    return re.sub(r"rgb\((\d+) (\d+) (\d+)\)", lambda m: grey(*map(int, m.groups())) or m[0], drawing)


def whole_watch(name, work, cx, cy, scale):
    """The demo's drawing of the watch, with its strap all the way to the edge of the picture."""
    drawing, radius = record.watch_drawing(work)
    fade = re.search(r'<linearGradient id="w-fade".*?</linearGradient>', drawing, re.S)[0]
    drawing = drawing.replace(fade, re.sub(r' stop-opacity="[\d.]+"', "", fade))
    drawing = in_grey(drawing)
    return f'<g transform="translate({cx} {cy}) scale({scale}) translate(-200 -200)">{drawing}</g>' + screen(name, work, cx, cy, radius * scale)


def text(x, y, words, size, fill=NAVY, weight=400, anchor="start", family="Roboto Condensed"):
    return f'<text x="{x}" y="{y}" font-family="{family}" font-weight="{weight}" font-size="{size}" fill="{fill}" text-anchor="{anchor}">{escape(words)}</text>'


def title(x, y, words, size):
    return text(x, y, words, size, family="Skerry Titles")


def swell(width, height, horizon, x, colour, under, high, start, length):
    """One swell, down to the picture's bottom edge. The picture begins x px into the sea."""
    waves = ((0.7 * high, 2 * math.pi / length, start), (0.3 * high, 2 * math.pi / (length * 0.618), 1.7 * start + 1))
    step = length / 10
    points = []
    for i in range(int(width / step) + 2):
        at = i * step + x
        y = horizon + under + sum(a * math.sin(k * at + p) for a, k, p in waves)
        slope = sum(a * k * math.cos(k * at + p) for a, k, p in waves)
        points.append((i * step, y, slope * step / 3))
    curve = "".join(
        f"C{x0 + step / 3:.1f} {y0 + s0:.1f} {x1 - step / 3:.1f} {y1 - s1:.1f} {x1:.1f} {y1:.1f}"
        for (x0, y0, s0), (x1, y1, s1) in zip(points, points[1:]))
    return f'<path fill="{colour}" d="M0 {points[0][1]:.1f}{curve}V{height}H0Z"/>'


def sea(width, height, horizon, x=0):
    return "".join(swell(width, height, horizon, x, *s) for s in SWELLS)


def web_app():
    """The page editor, which goes on below the picture's edge."""
    return (
        f'<clipPath id="page"><rect x="380" y="290" width="570" height="800" rx="32"/></clipPath>'
        f'<image x="380" y="290" width="570" height="720" clip-path="url(#page)" href="{data_uri(HERE / "editor.png")}"/>')


def screens(shown, work, behind):
    """Watch screens, the later ones over the earlier, with a gap between them where [behind] shows."""
    return "".join(
        (f'<clipPath id="gap-{i}"><circle cx="{cx}" cy="{cy}" r="{r + GAP}"/></clipPath><g clip-path="url(#gap-{i})">{behind}</g>' if i else "")
        + screen(name, work, cx, cy, r)
        for i, (name, cx, cy, r) in enumerate(shown))


def svg(width, height, body):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 {width} {height}">'
            f'<rect width="{width}" height="{height}" fill="{GOLD}"/>{body}</svg>').replace(' href="data:', ' xlink:href="data:')


def fonts(work):
    """Lets rsvg-convert find the fonts, which aren't installed on the computer: the SDK's Roboto Condensed, and the titles'."""
    folder = work / "fonts"
    folder.mkdir()
    for weight in ("Bold", "Regular"):
        (folder / f"{weight}.ttf").symlink_to(record.GARMIN / f"Fonts/RobotoCondensed-{weight}.ttf")
    (folder / "titles.ttf").symlink_to(HERE / "title-font.ttf")
    (work / "fonts.conf").write_text(f"<fontconfig><dir>{folder}</dir><cachedir>{work}/cache</cachedir></fontconfig>")
    return {**os.environ, "PANGOCAIRO_BACKEND": "fc", "FONTCONFIG_FILE": str(work / "fonts.conf")}


def add_jfif(path):
    """Puts the usual JFIF header first in the file. ffmpeg leaves it out, and Garmin's form then says it isn't a JPG."""
    data = path.read_bytes()
    if data[2:4] != b"\xff\xe0":
        header = b"\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00"
        path.write_bytes(data[:2] + header + data[2:])


def draw(source, path, width, height, limit_kb, work, env):
    """As PNG, or as the best JPEG within the store's limit."""
    png = path if path.suffix == ".png" else work / "picture.png"
    run("rsvg-convert", "--unlimited", "-w", width, "-h", height, "-o", png, input=source.encode(), env=env)
    if path.suffix == ".jpg":
        for quality in range(2, 12):
            run("ffmpeg", "-y", "-loglevel", "error", "-i", png, "-pix_fmt", "yuvj444p", "-q:v", quality, path)
            add_jfif(path)
            if path.stat().st_size <= limit_kb * 1000:
                break
    size = path.stat().st_size / 1000
    if size > limit_kb:
        sys.exit(f"{path.name} is {size:.0f} kB, more than the store's {limit_kb}.")
    print(f"{path.name}: {width} x {height}, {size:.0f} kB")


def main():
    OUT.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory() as folder:
        work = Path(folder)
        env = fonts(work)
        # Without round corners, as the store crops the picture to a circle itself.
        icon = (HERE / "icon-square.svg").read_text()
        draw(icon, OUT / "cover.png", 500, 500, 300, work, env)
        draw(icon, OUT / "icon-128.png", 128, 128, 300, work, env)
        for i, (lines, under, show) in enumerate(CARDS):
            water = sea(CARD, CARD, HORIZON, i * CARD)
            body = water + (web_app() if show == "web app" else screens(show, work, f'<rect width="{CARD}" height="{CARD}" fill="{GOLD}"/>{water}'))
            body += "".join(title(56, 122 + 98 * n, line, 88) for n, line in enumerate(lines))
            if under:
                body += text(60, 96 + 98 * len(lines), under, 50)
            draw(svg(CARD, CARD, body), OUT / f"screen-{i + 1}.jpg", CARD, CARD, 150, work, env)
        name = re.sub(r"<svg [^>]*>|</svg>", "", (HERE / "name.svg").read_text())
        hero = (
            sea(1440, 720, 468) + whole_watch("wind-dial", work, 1130, 360, 1.86)
            + f'<g transform="translate(90 80)">{name}</g>' + text(92, 374, "Your boat’s data on your wrist", 54)
            + text(92, 612, "Needs a Signal K server with Bluetooth", 40, fill=GOLD, weight=700))
        draw(svg(1440, 720, hero), OUT / "hero.jpg", 1440, 720, 2000, work, env)


if __name__ == "__main__":
    main()
