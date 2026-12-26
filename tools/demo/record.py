#!/usr/bin/env python3
"""Makes the animated demo of the watch app, docs/demo.gif and docs/demo.mp4, and the pictures in docs/screens/, on a simulated vívoactive 6 (macOS).

    pip install pillow fonttools
    python3 tools/demo/record.py --key /path/to/developer_key          # the GIF and the video
    python3 tools/demo/record.py --key /path/to/developer_key --play   # only play it in the simulator, on repeat
    python3 tools/demo/record.py --stills                              # only the README's pictures, from docs/demo.mp4

It builds a copy of the watch app whose data comes from trip.py instead of a boat, runs it in the Connect IQ
simulator, and has it write down every drawing call. The frames are drawn again from those calls, in the watch's own
fonts, inside the drawing of the watch from the web app. Needs the Connect IQ SDK, Node.js, rsvg-convert and ffmpeg.
"""

import argparse
import base64
import json
import math
import re
import shutil
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from html import escape
from pathlib import Path
from threading import Lock

import trip

WATCH = "vivoactive6"
ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
GARMIN = Path.home() / "Library/Application Support/Garmin/ConnectIQ"
FACES = {"bold": "RobotoCondensed-Bold", "regular": "RobotoCondensed-Regular", "system": "Roboto-Regular", "number": "Yantramanav-Regular"}

SIZE = 1080  # the video's sides, px
GIF_SIZE = 480
FRAME_MS = 500  # between steps in the simulator. How long each shows is in trip.py
BACKGROUND = "#e9ebee"
ZOOM = 2.6  # the watch drawing's units to px
MIDDLE = (SIZE / 2, 500)  # the watch's centre
RIM = 340  # the outside of the watch's rim from there, px
STILL_SIZE = 480
# The README's pictures: file name -> the caption of its screen in trip.py, and which of its steps. By the second, any
# graph has loaded, and no finger is on the screen yet.
STILLS = {
    "one-value": ("Show any Signal K value you have", 1),
    "two-values": ("Speed and depth", 1),
    "three-values": ("Battery at a glance", 1),
    "wind-dial": ("Wind, apparent and true", 1),
    "course": ("The next turn, and your new course", 5),  # the turn has its colour
    "route-map": ("Tap for the whole route", 1),
    "sail-track": ("Saved as a Garmin activity", 1),
    "anchor": ("Your boat at anchor", 1),
    "graph": ("Swipe for 6 hours", 1),
    "compass-ring": ("A compass ring, with AIS targets", 9),  # north is well off the top
    "night-mode": ("Night mode", 1),
}


def replace(path, *pairs):
    text = path.read_text()
    for old, new, count in pairs:
        text, n = re.subn(old, new, text, flags=re.S)
        if n != count:
            sys.exit(f"{path.name} has changed: expected {count} of {old!r}, found {n}. Update tools/demo/record.py.")
    path.write_text(text)


def build(work, key):
    app = work / "app"
    shutil.copytree(ROOT / "watch-app", app)
    shutil.copy(HERE / "Session.mc", app / "source/Session.mc")
    quote = lambda s: '"' + s.replace('"', '\\"') + '"'
    rows = ",\n        ".join(
        f"[{quote(v)}, {page}, {str(night).lower()}, {ring}, {str(chart).lower()}, {hours}, {quote(answer)}, {quote(config)}, {quote(recording)}]"
        for _, _, (v, page, night, ring, chart, hours, answer, config, recording), _ in trip.steps()
    )
    (app / "source/Script.mc").write_text(
        f"function demoSteps() {{\n    return [\n        {rows}\n    ];\n}}\n"
        f"function demoConfig() {{ return {quote(trip.CONFIG)}; }}\nfunction demoRoute() {{ return {quote(trip.route())}; }}\n"
        f"function demoTrail() {{ return {quote(trip.trail())}; }}\nfunction demoTrend() {{ return {trip.trend()}; }}\n"
        f"function demoSailed() {{ return {trip.sailed()}; }}\nfunction demoRecorded() {{ return {trip.recorded()}; }}\n"
    )
    # The recorder stands in for the screen, so the drawing functions can't insist on the real type.
    replace(app / "source/PageView.mc",
            (r"function onUpdate\(dc as Graphics\.Dc\) as Void \{",
             "function onUpdate(dc as Graphics.Dc) as Void {\n        var step = Demo.step;\n        System.println(\"BEGIN \" + step);\n"
             "        render(new Recorder(dc));\n        System.println(\"END\");\n        Demo.shown = step;\n    }\n\n    function render(dc) {", 1))
    page = app / "source/PageView.mc"
    head, body = page.read_text().split("function render(dc)")
    page.write_text(head + "function render(dc)" + body.replace("dc as Graphics.Dc", "dc"))
    replace(app / "source-vector/Fonts.mc",
            (r"return f != null \? f : fallback;", 'if (f != null) { Demo.fonts.add([f, (bold ? "bold" : "regular") + size]); }\n        return f != null ? f : fallback;', 1))
    # The simulator has no sail to record, so the demo's Session says how far it has come.
    replace(app / "source/SailRecorder.mc", (r"private var _seconds as", "var _seconds as", 1))
    # The simulator opens the glance first, and that has no pages.
    replace(app / "source/SkerryWatchApp.mc", (r"    function getGlanceView\(\).*?\n    }\n", "", 1), (r"\(:glance\)\nclass", "class", 1))
    prg = work / "demo.prg"
    done = subprocess.run(["monkeyc", "-d", WATCH, "-f", app / "monkey.jungle", "-o", prg, "-y", key, "-l", "0"], capture_output=True, text=True)
    if done.returncode or not prg.exists():
        sys.exit(done.stdout + done.stderr)
    return prg


def play(prg, log):
    """Starts the demo in a simulator that has just started: a second run in the same one often shows nothing."""
    sdks = sorted((GARMIN / "Sdks").glob("connectiq-sdk-*"), key=lambda p: p.stat().st_mtime)
    subprocess.run(["osascript", "-e", 'quit app "ConnectIQ"'], capture_output=True)
    time.sleep(3)
    subprocess.run(["open", "-g", sdks[-1] / "bin/ConnectIQ.app"], check=True)
    time.sleep(6)
    return subprocess.Popen(["monkeydo", prg, WATCH], stdout=log, stderr=subprocess.STDOUT, start_new_session=True)


def record(prg, log, count):
    with log.open("w") as out:
        run = play(prg, out)
        # A busy computer takes longer, so only give up once nothing more has come for a while.
        size, end = 0, time.time() + 25
        while time.time() < end and f"BEGIN {count - 1}\n" not in log.read_text(errors="ignore"):
            time.sleep(1)
            if log.stat().st_size > size:
                size, end = log.stat().st_size, time.time() + 25
        time.sleep(1)
        subprocess.run(["pkill", "-g", str(run.pid)])


def read(log, count):
    frames, now, step = {}, None, None
    for line in log.read_text().splitlines():
        if line.startswith("BEGIN "):
            now, step = [], int(line[6:])
        elif line == "END" and now is not None:
            frames.setdefault(step, now)
            now = None
        elif now is not None:
            now.append(line)
    missing = [i for i in range(count) if i not in frames]
    if missing:
        sys.exit(f"The simulator didn't show steps {missing}. The log:\n" + log.read_text()[:800])
    return [frames[i] for i in range(count)]


class Type:
    """Text as shapes, in the simulator's own font files."""

    def __init__(self, frames):
        from fontTools.pens.svgPathPen import SVGPathPen
        from fontTools.ttLib import TTFont

        self.pen = SVGPathPen
        # The frames are drawn at the same time, and fontTools reads a shape from the font the first time it is used.
        self.reading = Lock()
        self.fonts = {k: TTFont(GARMIN / f"Fonts/{v}.ttf") for k, v in FACES.items()}
        self.maps = {k: (f.getBestCmap(), f.getGlyphSet(), f["head"].unitsPerEm) for k, f in self.fonts.items()}
        # Garmin's sizes aren't em sizes: each font's comes from the widths the watch measured.
        measured = {}
        for line in (l for f in frames for l in f):
            kind, _, _, *a = line.split(";")
            if kind == "text":
                *_, text = line.split(";", 10)
                pieces, name, width = text.split("¶"), a[2], float(a[3])
                units = max(self.units(name, t) for t in pieces)
            else:
                continue
            total = measured.setdefault(name, [0, 0])
            total[0] += width
            total[1] += units
        self.sizes = {name: w / u for name, (w, u) in measured.items() if u}

    def face(self, name):
        return self.maps[re.match("[a-z]+", name)[0]]

    def units(self, name, text):
        cmap, glyphs, em = self.face(name)
        return sum(glyphs[cmap[ord(c)]].width for c in text) / em

    def draw(self, name, text, x, y, align, colour, size=None):
        """`text` on the baseline y, starting at, centred on (1) or ending at (0) x. As Garmin's justification."""
        cmap, glyphs, em = self.face(name)
        size = size or self.sizes[name]
        x -= self.units(name, text) * size * {2: 0, 1: 0.5, 0: 1}[align]
        out = []
        for c in text:
            glyph = glyphs[cmap[ord(c)]]
            pen = self.pen(glyphs)
            with self.reading:
                glyph.draw(pen)
            if pen.getCommands():
                out.append(f'<path transform="translate({x:.2f} {y:.2f}) scale({size / em:.5f} {-size / em:.5f})" d="{pen.getCommands()}"/>')
            x += glyph.width / em * size
        return f'<g fill="{colour}" aria-label="{escape(text)}">{"".join(out)}</g>'


def hexed(colour):
    return f"#{int(colour) & 0xFFFFFF:06x}"


def shapes(calls, type_):
    out = []
    for call in calls:
        kind, colour, pen, *a = call.split(";", 10) if call.startswith("text") else call.split(";")
        c = hexed(colour)
        if kind == "text":
            x, y, name, _, ascent, height, justify, text = a
            x, y, ascent, height, justify = float(x), float(y), float(ascent), float(height), int(justify)
            lines = text.split("¶")
            if justify & 4:
                y -= height * len(lines) / 2
            for i, line in enumerate(lines):
                out.append(type_.draw(name, line, x, y + ascent + i * height, justify & 3, c))
        elif kind == "poly":
            out.append(f'<polygon points="{" ".join(a)}" fill="{c}"/>')
        else:
            n = list(map(float, a))
            stroke = f'fill="none" stroke="{c}" stroke-width="{pen}"'
            if kind == "line":
                out.append(f'<line x1="{n[0]}" y1="{n[1]}" x2="{n[2]}" y2="{n[3]}" {stroke}/>')
            elif kind == "ring":
                out.append(f'<circle cx="{n[0]}" cy="{n[1]}" r="{n[2]}" {stroke}/>')
            elif kind == "disc":
                out.append(f'<circle cx="{n[0]}" cy="{n[1]}" r="{n[2]}" fill="{c}"/>')
            elif kind == "rect":
                out.append(f'<rect x="{n[0]}" y="{n[1]}" width="{n[2]}" height="{n[3]}" fill="{c}" shape-rendering="crispEdges"/>')
            elif kind in ("frame", "plate"):
                out.append(f'<rect x="{n[0]}" y="{n[1]}" width="{n[2]}" height="{n[3]}" rx="{n[4]}" {stroke if kind == "frame" else f'fill="{c}"'}/>')
            elif kind == "arc":
                x, y, r, clockwise, start, end = n
                sweep = (start - end if clockwise else end - start) % 360
                p, q = ((x + r * math.cos(math.radians(d)), y - r * math.sin(math.radians(d))) for d in (start, end))
                out.append(f'<path d="M{p[0]} {p[1]}A{r} {r} 0 {int(sweep > 180)} {int(clockwise)} {q[0]} {q[1]}" {stroke}/>')
    return "".join(out)


def menu(type_):
    """The app's menu, from its texts and the simulator's own layout, fonts and pictures for the watch. The system draws
    menus, so the app has no drawing calls to write down. The same items as PageDelegate.mc's onMenu()."""
    device = GARMIN / "Devices" / WATCH
    simulated = json.loads((device / "simulator.json").read_text())
    layout = simulated["layouts"][0]["menu2"]
    sizes = {f["name"]: f["size"] * simulated["ppi"] / 72 for f in simulated["fonts"][0]["fonts"] if "size" in f}
    strings = dict(re.findall(r'<string id="(\w+)">(.*?)</string>', (ROOT / "watch-app/resources/strings/strings.xml").read_text()))
    item, title, toggle = layout["items"]["item"], layout["titleString"], layout["items"]["toggles"][1]
    colour = f"#{item['textColor']}"

    def image(name, x, y):
        data = (device / name).read_bytes()
        w, h = (int.from_bytes(data[i:i + 4], "big") for i in (16, 20))
        return f'<image x="{x}" y="{y}" width="{w}" height="{h}" href="data:image/png;base64,{base64.b64encode(data).decode()}"/>'

    def text(words, font, x, middle, align):
        # Roboto's ascent and height, as parts of its size.
        return type_.draw("system", words, x, middle + (0.928 - 1.172 / 2) * sizes[font], align, colour, sizes[font])

    out = ['<rect width="390" height="390" fill="#000"/>', text(strings["MenuTitle"], title["font"], title["x"], title["y"], 1)]
    for i, (label, sub) in enumerate((("Record", None), ("RingSettingTitle", "RingOff"), ("NightMode", None))):
        top = layout["title"]["height"] + i * item["height"]
        out.append(image(layout["themes"]["themes"][0]["filename"], 0, top))
        middle, apart = top + item["height"] / 2, 0
        if sub:
            apart = 1.172 / 2 * sizes[item["subLabelFont"]]
            out.append(text(strings[sub], item["subLabelFont"], item["xOffsetItem"], middle + 1.172 / 2 * sizes[item["labelFont"]], 2))
        out.append(text(strings[label], item["labelFont"], item["xOffsetItem"], middle - apart, 2))
        if label == "NightMode":
            out.append(image(toggle["disabledIconFile"], toggle["x"], top + toggle["y"]))
    return "".join(out)


def png(svg, path, size):
    subprocess.run(["rsvg-convert", "-w", str(size), "-h", str(size), "-o", path], input=svg.encode(), check=True)
    return path


def in_grey(drawing):
    """The watch in dark grey instead of its own blue, with the green button like the other one. The web app shows its
    own colours."""
    def grey(r, g, b):
        light = round(0.9 * (0.3 * r + 0.59 * g + 0.11 * b))
        return f"#{light:02x}{light + 2:02x}{light + 4:02x}" if b > r else None

    for green, other in (("#4fc4a0", "#343d52"), ("#b8f2de", "#6f7a94")):
        if green not in drawing:
            sys.exit(f"The watch's green button has other colours than {green} now: see web/watchDrawing.ts.")
        drawing = drawing.replace(green, other)
    drawing = re.sub(r"#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})\b", lambda m: grey(*(int(c, 16) for c in m.groups())) or m[0], drawing)
    return re.sub(r"rgb\((\d+) (\d+) (\d+)\)", lambda m: grey(*map(int, m.groups())) or m[0], drawing)


def watch_drawing(work):
    """The web app's drawing of the watch in dark grey, its screen left empty, and the screen's radius in its units."""
    script = work / "watch.mjs"
    esbuild = ROOT / "node_modules/.bin/esbuild"
    subprocess.run([esbuild, ROOT / "web/watchDrawing.ts", "--format=esm", f"--outfile={script}", "--log-level=error"], check=True)
    svg = subprocess.run(["node", "--input-type=module", "-e", f"import {{ watchDrawing }} from '{script}'; process.stdout.write(watchDrawing('{WATCH}', 'w', true))"],
                         capture_output=True, text=True, check=True).stdout
    radius = 109 * float(re.search(r'scale\(([\d.]+)\)" clip-path', svg)[1])
    return in_grey(re.sub(r"^<svg.*?>", "", svg).removesuffix("</svg>")), radius


def compose(frames, work):
    from PIL import Image

    type_ = Type(frames)
    drawing, radius = watch_drawing(work)
    mx, my = MIDDLE
    base = Image.open(png(
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {SIZE} {SIZE}"><rect width="{SIZE}" height="{SIZE}" fill="{BACKGROUND}"/>'
        f'<g transform="translate({mx} {my}) scale({ZOOM}) translate(-200 -200)">{drawing}</g></svg>', work / "base.png", SIZE)).convert("RGB")
    steps = trip.steps()

    def frame(i):
        caption, tap, (*_, recording), _ = steps[i]
        finger = "" if tap is None else (
            f'<circle cx="{tap[0] / 218 * 390}" cy="{tap[1] / 218 * 390}" r="34" fill="#fff" fill-opacity="0.18" stroke="#fff" stroke-opacity="0.9" stroke-width="3"/>')
        k = radius * ZOOM / 195
        svg = (
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {SIZE} {SIZE}"><clipPath id="s"><circle cx="195" cy="195" r="195"/></clipPath>'
            f'<g transform="translate({mx} {my}) scale({k}) translate(-195 -195)" clip-path="url(#s)">{menu(type_) if recording == "menu" else shapes(frames[i], type_)}{finger}</g>'
            f'{type_.draw("bold", caption, SIZE / 2, SIZE - 38, 1, "#1b2230", 56)}</svg>')
        top = Image.open(png(svg, work / f"top{i:03}.png", SIZE))
        out = base.copy()
        out.paste(top, (0, 0), top)
        out.save(work / f"frame{i:03}.png")

    with ThreadPoolExecutor(4) as pool:
        list(pool.map(frame, range(len(frames))))


def encode(work, out):
    out.mkdir(exist_ok=True)
    frames = [f"file 'frame{i:03}.png'\n" for i in range(len(trip.steps()))]
    # The last frame again, as ffmpeg ignores the duration of the one at the end of the list.
    (work / "frames.txt").write_text("".join(f"{f}duration {ms / 1000}\n" for f, (*_, ms) in zip(frames, trip.steps())) + frames[-1])
    source = ["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-i", work / "frames.txt"]
    subprocess.run([*source, "-vf", "fps=30,format=yuv420p", "-c:v", "libx264", "-crf", "18", "-preset", "slow", "-movflags", "+faststart", out / "demo.mp4"], check=True)
    # The palette is chosen by what changes (diff): by the whole picture, the watch and the background take nearly all of it.
    subprocess.run([*source, "-filter_complex", f"scale={GIF_SIZE}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=256:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle",
                    "-fps_mode", "vfr", "-loop", "0", out / "demo.gif"], check=True)


def stills(docs):
    """One picture of each kind of screen, cut out along the watch's rim, from the video."""
    out = docs / "screens"
    out.mkdir(exist_ok=True)
    steps = trip.steps()
    captions = [caption for caption, *_ in steps]
    corner = [int(m - RIM) for m in MIDDLE]
    r = STILL_SIZE / 2
    for name, (caption, step) in STILLS.items():
        i = captions.index(caption) + step
        at = (sum(ms for *_, ms in steps[:i]) + steps[i][3] / 2) / 1000
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-ss", str(at), "-i", docs / "demo.mp4", "-frames:v", "1", "-vf",
                        f"crop={2 * RIM}:{2 * RIM}:{corner[0]}:{corner[1]},scale={STILL_SIZE}:-1:flags=lanczos,format=rgba,"
                        f"geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='255*clip({r - 1}-hypot(X-{r - 0.5},Y-{r - 0.5}),0,1)'",
                        out / f"{name}.png"], check=True)


def main():
    args = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    args.add_argument("--key", type=Path, help="the Connect IQ signing key")
    args.add_argument("--play", action="store_true", help="only play the demo in the simulator")
    args.add_argument("--work", type=Path, help="keep the working files in this folder")
    args.add_argument("--redraw", action="store_true", help="only draw again from the recording in --work")
    args.add_argument("--stills", action="store_true", help="only make docs/screens/ again, from docs/demo.mp4")
    a = args.parse_args()
    if a.stills:
        stills(ROOT / "docs")
        return
    work = a.work or Path(tempfile.mkdtemp(prefix="watch-demo-"))
    log, count = work / "log.txt", len(trip.steps())
    if a.redraw:
        compose(read(log, count), work)
        encode(work, ROOT / "docs")
        stills(ROOT / "docs")
        return
    if not a.key:
        args.error("--key is needed")
    prg = build(work, a.key.resolve())
    if a.play:
        play(prg, subprocess.DEVNULL)
        print("The demo is playing in the simulator. Close the simulator to stop it.")
        return
    record(prg, log, count)
    compose(read(log, count), work)
    encode(work, ROOT / "docs")
    stills(ROOT / "docs")
    print("Made docs/demo.gif, docs/demo.mp4 and docs/screens/")


if __name__ == "__main__":
    main()
