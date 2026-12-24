#!/usr/bin/env python3
"""Makes the pictures for the Connect IQ Store, in watch-app/store/ (macOS). The texts are in listing.md there.

    python3 tools/connectiq-pictures.py

The watch's screens are cut out of docs/demo.mp4, so make that first if the app's look has changed (tools/demo/record.py).
connectiq/README.md says where the chart and the picture of the web app come from. Needs rsvg-convert and ffmpeg, the
project's npm packages, and the Connect IQ SDK's fonts.
"""

import base64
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
SEA, PAPER, MIST, CLAY = "#1f4a58", "#f6efe4", "#d8e4e2", "#e5c4ae"
CARD = 1000

# The screen images: the lines of the title, the line under it if there is one, and what to show: a watch's screen (a name
# in record.STILLS), the web app or what the app needs. One chart runs through all of them, so their order can change.
CARDS = [
    (["Speed, depth", "and more"], None, "two-values"),
    (["Tap for history"], None, "graph"),
    (["Customize your", "own pages"], None, "web app"),
    (["Record your sail"], "A Garmin activity with wind and depth", "sail-track"),
    (["Needs", "Signal K"], None, "needs"),
]


def run(*command, **more):
    return subprocess.run([str(c) for c in command], check=True, **more)


def data_uri(path):
    return "data:image/png;base64," + base64.b64encode(path.read_bytes()).decode()


def screen(name, work, cx, cy, r, ring=5):
    """A watch's screen from the demo, r px from its middle to its edge, with a thin ring around it."""
    path = work / f"{name}.png"
    if not path.exists():
        caption, step = record.STILLS[name]
        steps = trip.steps()
        i = [c for c, *_ in steps].index(caption) + step
        at = (sum(ms for *_, ms in steps[:i]) + steps[i][3] / 2) / 1000
        half = int(record.watch_drawing(work)[1] * record.ZOOM)
        x, y = (int(m - half) for m in record.MIDDLE)
        run("ffmpeg", "-y", "-loglevel", "error", "-ss", at, "-i", ROOT / "docs/demo.mp4", "-frames:v", 1,
            "-vf", f"crop={2 * half}:{2 * half}:{x}:{y}", path)
    clip = f"c-{name}"
    return (
        f'<clipPath id="{clip}"><circle cx="{cx}" cy="{cy}" r="{r}"/></clipPath><circle cx="{cx}" cy="{cy}" r="{r + ring}" fill="{PAPER if ring else "none"}"/>'
        f'<image x="{cx - r}" y="{cy - r}" width="{2 * r}" height="{2 * r}" clip-path="url(#{clip})" href="{data_uri(path)}"/>')


def whole_watch(name, work, cx, cy, scale):
    """The demo's drawing of the watch, with its strap all the way to the edge of the picture."""
    drawing, radius = record.watch_drawing(work)
    fade = re.search(r'<linearGradient id="w-fade".*?</linearGradient>', drawing, re.S)[0]
    drawing = drawing.replace(fade, re.sub(r' stop-opacity="[\d.]+"', "", fade))
    return f'<g transform="translate({cx} {cy}) scale({scale}) translate(-200 -200)">{drawing}</g>' + screen(name, work, cx, cy, radius * scale, ring=0)


def text(x, y, words, size, fill=PAPER, weight=400, anchor="start", family="Roboto Condensed"):
    return f'<text x="{x}" y="{y}" font-family="{family}" font-weight="{weight}" font-size="{size}" fill="{fill}" text-anchor="{anchor}">{escape(words)}</text>'


def title(x, y, words, size):
    return text(x, y, words, size, weight=600, family="Fraunces")


def chart(name, x=0):
    """The sea chart behind a picture, moved x px to the left."""
    return f'<g transform="translate({-x} 0)">{(HERE / name).read_text()}</g>'


def web_app():
    """The page editor, which goes on below the picture's edge."""
    return (
        f'<rect x="375" y="285" width="580" height="800" rx="37" fill="{PAPER}"/><clipPath id="page"><rect x="380" y="290" width="570" height="800" rx="32"/></clipPath>'
        f'<image x="380" y="290" width="570" height="720" clip-path="url(#page)" href="{data_uri(HERE / "editor.png")}"/>')


def needs(work):
    """The boat's server on the left, and the watch on the right."""
    server = f'<rect x="60" y="545" width="340" height="336" rx="32" fill="{PAPER}"/>' + "".join(
        text(230, y, words, size, SEA, weight, "middle")
        for y, words, size, weight in ((632, "Signal K", 50, 700), (685, "server", 50, 700), (741, "with Bluetooth", 38, 400), (785, "and the Skerry", 38, 400), (828, "Watch plugin", 38, 400)))
    dots = "".join(f'<circle cx="{x}" cy="707" r="7" fill="{CLAY}"/>' for x in (417, 445, 473))
    return server + dots + screen("two-values", work, 730, 707, 240)


def svg(width, height, body):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 {width} {height}">'
            f'<rect width="{width}" height="{height}" fill="{SEA}"/>{body}</svg>').replace(' href="data:', ' xlink:href="data:')


def fonts(work):
    """Lets rsvg-convert find the fonts, which aren't installed on the computer: the SDK's Roboto Condensed, and Fraunces."""
    folder = work / "fonts"
    folder.mkdir()
    for weight in ("Bold", "Regular"):
        (folder / f"{weight}.ttf").symlink_to(record.GARMIN / f"Fonts/RobotoCondensed-{weight}.ttf")
    (folder / "Fraunces.ttf").symlink_to(record.ROOT / "public/fonts/fraunces-semibold.ttf")
    (work / "fonts.conf").write_text(f"<fontconfig><dir>{folder}</dir><cachedir>{work}/cache</cachedir></fontconfig>")
    return {**os.environ, "PANGOCAIRO_BACKEND": "fc", "FONTCONFIG_FILE": str(work / "fonts.conf")}


def draw(source, path, width, height, limit_kb, work, env):
    """As PNG, or as the best JPEG within the store's limit."""
    png = path if path.suffix == ".png" else work / "picture.png"
    run("rsvg-convert", "--unlimited", "-w", width, "-h", height, "-o", png, input=source.encode(), env=env)
    if path.suffix == ".jpg":
        for quality in range(2, 12):
            run("ffmpeg", "-y", "-loglevel", "error", "-i", png, "-pix_fmt", "yuvj444p", "-q:v", quality, path)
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
        # The icon without its round edge, as the store crops the picture to a circle itself.
        icon = (ROOT / "assets/icon.svg").read_text().replace(' clip-path="url(#face)"', "")
        draw(re.sub(r'width="128" height="128">', ">", icon, count=1), OUT / "cover.png", 500, 500, 300, work, env)
        draw(re.sub(r'width="128" height="128">', ">", icon, count=1), OUT / "icon-128.png", 128, 128, 300, work, env)
        for i, (lines, under, show) in enumerate(CARDS):
            body = chart("chart.svg", i * CARD)
            body += web_app() if show == "web app" else needs(work) if show == "needs" else screen(show, work, 605, 635, 355)
            body += "".join(title(60, 126 + 104 * n, line, 104) for n, line in enumerate(lines))
            if under:
                body += text(64, 106 + 104 * len(lines), under, 50, MIST)
            draw(svg(CARD, CARD, body), OUT / f"screen-{i + 1}.jpg", CARD, CARD, 150, work, env)
        hero = (
            chart("chart-hero.svg") + whole_watch("wind-dial", work, 1130, 360, 1.86)
            + title(90, 263, "Skerry Watch", 98) + text(92, 350, "Your boat’s data", 54, MIST) + text(92, 414, "on your wrist", 54, MIST)
            + text(92, 515, "Needs a Signal K server with Bluetooth", 40, CLAY, 700))
        draw(svg(1440, 720, hero), OUT / "hero.jpg", 1440, 720, 2000, work, env)


if __name__ == "__main__":
    main()
