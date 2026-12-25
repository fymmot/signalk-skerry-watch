"""The demo's made-up trip: what the plugin would send for each step. A screen has four steps, or more and shorter ones where something moves."""

import math
import random

STEPS_A_SCREEN = 4
STEP_MS = 625  # how long a step shows in the GIF and the video, unless its screen says otherwise
CONFIG = "C|3|7|3,AWS,kn,,,,,TWA,;2,SOG,kn,DEPTH,m;4,BATTERY,%,VOLTAGE,V,AMPS,A;5;1,HEADING,;6,,,,,,,,,,"
WIND, SPEED, BATTERY, COURSE, HEADING, ANCHOR = range(6)

SAILED = 5220  # s: LEGS at 5.8 kn

# (caption, page, extras). `tap` marks where a finger lands at the end of the screen, on the design's 218 px grid, for
# `held` steps when not one.
# `steps` and `ms` give a screen other steps than STEPS_A_SCREEN of STEP_MS. `record` is what the recording does, a part
# of the screen each: "" for nothing yet, "menu" for the watch's menu (record.py draws it), "gps" while it waits for a
# position, the seconds recorded, or "track" and "numbers" for the summary.
SCREENS = [
    ("Finds the boat by itself", None, {"steps": 10, "ms": 500}),  # the waiting dots at their own speed, more than one round
    ("Wind, apparent and true", WIND, {}),
    ("Speed and depth", SPEED, {"tap": (109, 152)}),
    ("Tap a value for its last hour", SPEED, {"graph": 1}),
    ("Swipe for 6 hours", SPEED, {"graph": 6}),
    ("Or the last 24", SPEED, {"graph": 24}),
    ("Battery at a glance", BATTERY, {}),
    ("Orange for a warning, red for an alarm", BATTERY, {"steps": 6, "low": True}),
    ("The next turn, and your new course", COURSE, {"steps": 8, "ms": 500, "tap": (46, 100)}),
    ("Tap for the whole route", COURSE, {"map": True}),
    ("Touch and hold for the menu", SPEED, {"steps": 3, "record": ("",), "tap": (109, 109), "held": 2}),
    ("Record your sail", SPEED, {"steps": 3, "record": ("menu",), "tap": (100, 93)}),
    ("Record your sail", SPEED, {"record": ("gps", 0)}),
    ("With wind and depth from your boat", WIND, {"steps": 2, "record": (1440, 2760)}),
    ("With wind and depth from your boat", SPEED, {"steps": 2, "record": (3960, SAILED)}),
    ("Saved as a Garmin activity", SPEED, {"steps": 8, "record": ("track", "numbers")}),
    ("Your boat at anchor", ANCHOR, {"steps": 12, "ms": 320}),
    ("A compass ring, with AIS targets", HEADING, {"steps": 24, "ms": 160, "ring": (18, 82)}),
    ("Night mode", WIND, {"night": True}),
    ("Show any Signal K value you have", 0, {"own": True}),
]

# The last screen: one page, changed as if in the web app: its layout and values as in CONFIG, then the values.
OWN = [
    ("1,WATER,°C", "17.4"),
    ("2,VMG,kn,GUST,kn", "5.1,14.6"),
    ("4,FUEL,%,RPM,,COOLANT,°C", "72,1850,78"),
]

# The battery on the screen with a warning and an alarm: %, V and the mark (1 a warning, 2 an alarm), half the screen each.
LOW = ((22, 12.3, 1), (9, 11.9, 2))
BATTERY_ENTRY = 6  # its place among the values

# The route: course and length (nm) of each leg. The boat is on the third.
LEGS = [(150, 1.2), (106, 0.9), (122, 1.3), (58, 1.7), (86, 0.9), (28, 1.3), (325, 1.1)]
LEG = 2
TRUE_WIND_FROM = 176
TARGET_ANGLE = 43  # the polar's, beating
CLOCK = 14 * 60 + 20
# Bearing and level of each ship: 1 is nearby, 2 a warning and 3 an alarm.
AIS = "88:3/20:2/212:1/318:1"
# At anchor: the alarm radius (m), and how far out and in which direction the boat lies, first and last on the screen.
RADIUS = 35
SWING = ((23, 163), (33, 196))


def fold(degrees):
    return (degrees + 180) % 360 - 180


def side(degrees):
    a = round(degrees)
    return "0°@0" if a == 0 else f"{abs(a)}° {'S' if a > 0 else 'P'}@{a}"


def points():
    x = y = 0.0
    out = [(x, y)]
    for course, length in LEGS:
        x += length * math.sin(math.radians(course))
        y -= length * math.cos(math.radians(course))
        out.append((x, y))
    return out


def framer():
    """nm to the Route message's frame: 0 to 1000, the longer side filling it."""
    xs, ys = zip(*points())
    span = max(max(xs) - min(xs), max(ys) - min(ys))
    mx, my = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2
    return lambda x, y: f"{round(500 + (x - mx) / span * 1000)}:{round(500 + (y - my) / span * 1000)}"


def route():
    return "R|4|" + "/".join(framer()(x, y) for x, y in points())


def sailed():
    """The recording's track along the route, in metres east and south of the start: [xs, ys]."""
    # Each corner rounded off, and the boat a little to one side or the other, as when someone steers.
    corners, out = points(), []
    for i, (a, b) in enumerate(zip(corners, corners[1:])):
        length = math.dist(a, b)
        for j in range(int(length / 0.08)):
            along = j * 0.08 / length
            aside = 0.03 * math.sin(along * math.pi) * math.sin(along * 9 + i)
            out.append((a[0] + (b[0] - a[0]) * along - (b[1] - a[1]) / length * aside, a[1] + (b[1] - a[1]) * along + (b[0] - a[0]) / length * aside))
    out.append(corners[-1])
    smooth = [out[0], *(tuple(sum(p[k] for p in out[i - 1:i + 2]) / 3 for k in (0, 1)) for i in range(1, len(out) - 1)), out[-1]]
    return [[round(p[k] * 1852, 1) for p in smooth] for k in (0, 1)]


def recorded():
    """What the boat sent for the recording, a sample a minute: true wind (kn) and depth (m)."""
    return [[round(11.2 + 2.1 * math.sin(i / 9) + 1.3 * math.sin(i / 2.3), 1), round(d, 1)] for i, d in enumerate(depths()[-SAILED // 60:])]


def depths():
    """A depth for every minute of the last 24 hours, the newest last: a sail, a night at anchor and this sail."""
    rng = random.Random(6)
    out = []
    for i in range(1440):
        ago = 1439 - i
        if ago > 1130:  # yesterday's sail
            t = (1439 - ago) / 309
            d = 6 + 20 * math.sin(math.pi * t) ** 0.7 + 5 * math.sin(t * 17) * math.sin(math.pi * t)
        elif ago > 165:  # at anchor, swinging
            d = 4.6 + 0.25 * math.sin(ago / 47)
        else:
            t = (165 - ago) / 165
            d = 12.4 + 5.6 * math.sin(t * 9.4) * (1 - t) - 7.8 * (1 - t) ** 6 + 2.9 * math.sin((1 - t) * 21) * (1 - t) ** 0.25
        out.append(max(4.2, d + rng.gauss(0, 0.05 if 165 < ago <= 1130 else 0.12)))
    return out


def history(hours):
    """The plugin's answer: 60 averages between the true lowest and highest (src/history.ts)."""
    last = depths()[-hours * 60:]
    n = len(last) // 60
    parts = [last[i * n:(i + 1) * n] for i in range(60)]
    low, high = min(last), max(last)
    curve = [round((sum(p) / n - low) / (high - low) * 100) for p in parts]
    curve[next(i for i, p in enumerate(parts) if min(p) == low)] = 0
    curve[next(i for i, p in enumerate(parts) if max(p) == high)] = 100
    return f"G|7|5|{hours}|1|{high:.1f}|{low:.1f}|{hours * 60}|" + "/".join(map(str, curve))


def trend():
    """The last 10 minutes of depth, a sample every 30 s; the first Values message adds the newest."""
    d = depths()[-11:]
    return [round(d[i // 2] if i % 2 == 0 else (d[i // 2] + d[i // 2 + 1]) / 2, 1) for i in range(20)]


def at_anchor(metres, bearing):
    """A point in the Trail message's frame: the anchor in the middle, 1000 the alarm radius."""
    r, a = metres / RADIUS * 1000, math.radians(bearing)
    return f"{round(r * math.sin(a))}:{round(-r * math.cos(a))}"


def trail():
    """Two swings on the chain, ending where the boat lies when the screen opens."""
    out = []
    for i in range(38):
        t = i / 37
        out.append(at_anchor(23 + 2.2 * math.sin(t * 9) * (1 - t), 163 + 38 * math.sin(t * 4 * math.pi) * (1 - 0.35 * t)))
    return "T|4|" + "/".join(out)


def values(t, dist=0.86, swing=None, low=None):
    """Values at t seconds, `dist` nm from the next point. `low` is one of LOW. `swing` is how far the boat has swung at anchor, 0 to 1; None under way."""
    heading = 130 + 5 * math.sin(t / 2.6) + 1.6 * math.sin(t * 1.7)
    # On the wind dial, the first screen with values, the boat starts low and comes up to the target angle.
    heading -= 10 / (1 + math.exp((t - 2.75) * 8))
    speed = 5.8 + 0.25 * math.sin(t / 1.9) + 0.08 * math.sin(t * 2.3)
    true_speed = 10.9 + 0.9 * math.sin(t / 2.2 + 1) + 0.25 * math.sin(t * 1.9)
    true_angle = fold(TRUE_WIND_FROM + 3 * math.sin(t / 3.1) - heading)
    along = true_speed * math.cos(math.radians(true_angle)) + speed
    across = true_speed * math.sin(math.radians(true_angle))
    depth = depths()[-1] + 0.3 * math.sin(t / 1.5) + 0.1 * math.sin(t * 2.1)
    amps = -4.2 + 0.5 * math.sin(t * 1.3)
    charge, volts, marks = 86, 13.1 + (0.1 if amps > -4.0 else 0), []
    if low is not None:
        charge, volts, level = low
        marks = ["—", f"{BATTERY_ENTRY}:{level}"]  # after the variation, which the demo doesn't have

    course, _ = LEGS[LEG]
    then, _ = LEGS[LEG + 1]
    left = dist + sum(length for _, length in LEGS[LEG + 1:])
    eta = CLOCK + round(left / 5.8 * 60)
    mark = points()[LEG + 1]
    boat = framer()(mark[0] - dist * math.sin(math.radians(course)), mark[1] + dist * math.cos(math.radians(course)))
    anchor = ["0", "—", "—", "—", "—"]
    if swing is not None:
        metres, bearing = (a + (b - a) * swing for a, b in zip(*SWING))
        heading = bearing + 180 + 14 * math.sin(swing * 5)
        anchor = ["2" if metres > 0.9 * RADIUS else "1", f"{metres:.0f}", f"{RADIUS} m", f"4:{at_anchor(metres, bearing)}", "—"]
    entries = [
        f"{math.hypot(along, across):.1f}", side(math.degrees(math.atan2(across, along))), f"{true_speed:.1f}", side(true_angle),
        f"{speed:.1f}", f"{depth:.1f}",
        f"{charge}", f"{volts:.1f}", f"{amps:.1f}",
        "KALVHOLMEN", f"{dist:.1f}", f"{math.floor(dist / speed * 60 + 0.5)} min", side(fold(then - course)), f"{then:03d}°",
        f"{round(fold(course - heading))}", f"{round(dist * 100)}", "SANDHAMN", f"{eta // 60}:{eta % 60:02d}", f"{left:.1f}" if left < 9.95 else f"{left:.0f}",
        f"4:{LEG + 1}:{boat}",
        f"{round(heading) % 360}°", *anchor, f"{round(heading) % 360}", AIS, f"{TARGET_ANGLE}", *marks,
    ]
    return "V|7|0|" + ",".join(entries)


def steps():
    """[(caption, tap or None, [values, page, night, where the ring's top points or -1, map, graph hours, graph answer, new config, recording], ms)]"""
    out = []
    t = 2.0
    dist = 0.86
    for caption, page, extra in SCREENS:
        if "own" in extra:
            for i, (slots, numbers) in enumerate(OWN):
                step = [f"V|{8 + i}|0|{numbers},136", 0, False, -1, False, 0, "", f"C|3|{8 + i}|{slots}", ""]
                out += [(caption, None, step, STEP_MS)] * STEPS_A_SCREEN
            continue
        hours = extra.get("graph", 0)
        # The answer takes a moment on the watch, so the graph opens on "Loading…".
        loading = 1 if hours == 1 else 0
        count, ms = extra.get("steps", STEPS_A_SCREEN) + loading, extra.get("ms", STEP_MS)
        began = t
        for i in range(count):
            share = i / (count - 1)
            if page == COURSE:
                # Faster than in real life: from 3 minutes to the turn to 1, and then the map a little later.
                dist = 0.28 - 0.14 * share if "map" not in extra else 0.13 - 0.01 * share
            swing = 0.5 - 0.5 * math.cos(math.pi * share) if page == ANCHOR else None
            low = LOW[i * len(LOW) // count] if "low" in extra else None
            message = "" if page is None else values(t, dist, swing, low)
            ring = -1
            if "ring" in extra:
                start, end = extra["ring"]
                ring = round(start + (end - start) * (0.5 - 0.5 * math.cos(2 * math.pi * share)))
            answer = history(hours) if hours and i >= loading else ""
            recording = extra["record"][i * len(extra["record"]) // count] if "record" in extra else ""
            tap = extra.get("tap") if i >= count - extra.get("held", 1) else None
            out.append((caption, tap, [message, page or 0, "night" in extra, ring, "map" in extra, hours, answer, "", str(recording)], ms))
            # The clock stands still while waiting and for a low battery, so that the screens after them don't change with them.
            if low is None and page is not None:
                t += 0.5 * ms / STEP_MS
        # The recording leaves the clock as it was too.
        if "record" in extra:
            t = began
    return out


if __name__ == "__main__":
    print(route(), trend())
    for h in (1, 6, 24):
        print(history(h))
    for caption, tap, step, _ in steps()[4::4]:
        print(caption, step[0])
