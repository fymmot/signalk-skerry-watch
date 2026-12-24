import Toybox.Lang;
import Toybox.Math;
import Toybox.System;

// The demo: five minutes of made-up sailing, over and over, for someone without a boat nearby. It has a Model of its own,
// so nothing made up can end up among the boat's values, in the glance or in the settings, and the links go on looking
// for the boat underneath. Everything is worked out from the time, in the shape the plugin would send it.
//
// The boat sails close-hauled towards KALVHOLMEN, over a shallow (DEPTH in a warning zone at 2:10), turns there after three
// minutes and reaches on. The anchor page is a scene of its own, at the edge of its ring after a minute. All waves fit a
// whole number of times in the loop, so that only the distances jump when it starts over.
class DemoTrip {

    static const LOOP = 300; // s
    static const TURN_AT = 180; // s
    static const CONFIG_ID = 7;
    private const CONFIG as String = "C|3|7|3,AWS,kn,,,,,TWA,;2,SOG,kn,DEPTH,m;4,BATTERY,%,VOLTAGE,V,AMPS,A;5;1,HEADING,;6,,,,,,,,,,";
    // The entries in Values with a graph.
    private const SOG as Number = 4;
    private const DEPTH as Number = 5;
    private const BATTERY as Number = 6;
    private const VOLTAGE as Number = 7;
    private const AMPS as Number = 8;

    // The route (Protocol.Route's frame), and where on it the legs before and after the turn start.
    private const ROUTE_ID as Number = 4;
    private const ROUTE_X as Array<Number> = [0, 109, 266, 465, 727, 889, 1000, 886] as Array<Number>;
    private const ROUTE_Y as Array<Number> = [415, 603, 648, 773, 610, 598, 390, 227] as Array<Number>;
    private const LEG as Number = 2;

    private const RADIUS as Number = 35; // m
    private const TRAIL_POINTS as Number = 38;
    private const TRAIL_EVERY as Number = 5; // s

    var model as Model;

    private var _startedAt as Number;
    private var _shownAt as Number = -1;
    private var _shownPage as Number = -1;

    function initialize() {
        _startedAt = System.getTimer();
        model = new Model();
        model.demo = true;
        model.covered = true;
        model.canAskHistory = true;
        model.applyConfig(Protocol.parseConfig(CONFIG) as Protocol.Config);
        model.applyRoute(new Protocol.Route(ROUTE_ID, ROUTE_X, ROUTE_Y));
        tick();
    }

    // Brings the model up to now. Called before each drawing.
    function tick() as Void {
        var t = ((System.getTimer() - _startedAt) / 1000) % LOOP;
        if (t == _shownAt && model.pageIndex == _shownPage) {
            return;
        }
        if (_shownAt < 0 || t % TRAIL_EVERY == 0) {
            model.applyTrail(trailAt(t));
        }
        _shownAt = t;
        _shownPage = model.pageIndex;
        var page = model.currentPage();
        var anchored = page != null && page.layout == Protocol.LAYOUT_ANCHOR;
        model.applyValues(new Protocol.Values(CONFIG_ID, 0, valuesAt(t, anchored)));
    }

    // What the plugin would send, t seconds into the loop. `anchored`: the heading is the one at anchor.
    function valuesAt(t as Number, anchored as Boolean) as Array<String> {
        var after = t >= TURN_AT;
        var turned = turnedAt(t);
        var heading = 122 - 64 * turned + 4 * wave(t, 20, 0.0) + 1.5 * wave(t, 6, 0.0);
        var speed = 5.9 + 0.9 * turned + 0.25 * wave(t, 25, 0.0) + 0.1 * wave(t, 6, 0.3);

        var wind = 11 + 1.2 * wave(t, 60, 0.0) + 0.5 * wave(t, 15, 0.0);
        var windAngle = fold(168 + 3 * wave(t, 50, 0.0) - heading);
        var rad = Math.toRadians(windAngle);
        var along = (wind * Math.cos(rad) + speed).toFloat();
        var across = (wind * Math.sin(rad)).toFloat();

        var fromShallow = (t - 130) / 24.0;
        var depth = 13 + 3 * wave(t, 100, 0.45) + 0.6 * wave(t, 30, 0.0) - 6.2 * Math.pow(Math.E, -fromShallow * fromShallow);
        var amps = -4.2 + 0.6 * wave(t, 12, 0.0);

        // The legs' lengths are 1.3 and 1.7 nm, with 3.3 nm after them.
        var far = after ? 1.7 - (t - TURN_AT) * 6.8 / 3600 : (TURN_AT - t) * 5.9 / 3600;
        var left = far + (after ? 3.3 : 5.0);
        var minutes = Math.round(far / speed * 60).toNumber();
        var clock = System.getClockTime();
        var eta = (clock.hour * 60 + clock.min + Math.round(left / speed * 60).toNumber()) % 1440;
        var leg = after ? LEG + 1 : LEG;
        var done = 1 - far / (after ? 1.7 : 1.3);
        var place = [ROUTE_ID, leg + 1, between(ROUTE_X, leg, done), between(ROUTE_Y, leg, done)];

        var bearing = anchorBearing(t);
        var metres = anchorMetres(t);
        var spot = onRing(metres, bearing);
        if (anchored) {
            heading = bearing + 180 + 8 * wave(t, 30, 0.0);
        }
        var north = (Math.round(heading).toNumber() + 720) % 360;

        return [
            Math.sqrt(along * along + across * across).format("%.1f"),
            side(Math.toDegrees(Math.atan2(across, along)).toFloat()),
            wind.format("%.1f"),
            side(windAngle),
            speed.format("%.1f"),
            depth.format("%.1f"),
            "86",
            "13.1",
            amps.format("%.1f"),
            // The course page.
            after ? "EKHOLMEN" : "KALVHOLMEN",
            far.format("%.1f"),
            (minutes < 1 ? 1 : minutes).toString() + " min",
            side(after ? 28.0 : -64.0),
            after ? "086°" : "058°",
            Math.round(fold((after ? 58 : 122) - heading)).toNumber().toString(),
            (far >= 1 ? 100 : (far * 100).toNumber()).toString(),
            "SANDHAMN",
            (eta / 60).toString() + ":" + (eta % 60).format("%02d"),
            left.format("%.1f"),
            join(place),
            north.toString() + "°",
            // The anchor page.
            (metres > 0.9 * RADIUS ? Protocol.ANCHOR_NEAR : Protocol.ANCHOR_HOLDING).toString(),
            metres.format("%.0f"),
            RADIUS.toString() + " m",
            join([ROUTE_ID, spot[0], spot[1]]),
            Protocol.NO_VALUE,
            // The heading, the ships, the polar's angle when beating, the variation and what is in a zone.
            north.toString(),
            (88 - t / 15).toString() + ":3/" + (20 + t / 20).toString() + ":2/212:1/318:1",
            windAngle.abs() < 70 ? "43" : Protocol.NO_VALUE,
            "0",
            depth < 5 ? DEPTH.toString() + ":" + Protocol.LEVEL_WARNING.toString() : Protocol.NO_VALUE
        ] as Array<String>;
    }

    // Answers the open graph at once, as there is nothing to wait for: a curve that ends at the value on the screen.
    function answerHistory() as Void {
        var entry = model.graphEntry;
        if (entry == null || model.historyRequest() == null) {
            return;
        }
        model.historyAsked();
        model.applyHistory(historyOf(entry, model.graphHours));
    }

    function historyOf(entry as Number, hours as Number) as Protocol.History {
        var last = Protocol.toFloat(model.valueAt(entry));
        var now = last == null ? 0.0 : last;
        // How much it varies, and the least and most it can be.
        var spec = [1.0, -99.0, 99.0];
        if (entry == SOG) {
            spec = [2.4, 0.4, 8.2];
        } else if (entry == DEPTH) {
            spec = [6.5, 2.6, 40.0];
        } else if (entry == BATTERY) {
            spec = [9.0, 40.0, 100.0];
        } else if (entry == VOLTAGE) {
            spec = [0.4, 12.2, 14.2];
        } else if (entry == AMPS) {
            spec = [3.5, -12.0, 18.0];
        }
        var count = Protocol.MAX_HISTORY_POINTS;
        var curve = [] as Array<Float>;
        var low = now;
        var high = now;
        for (var i = 0; i < count; i++) {
            var ago = (count - 1 - i) * hours / (count - 1.0);
            var v = now + spec[0] * (ripple(ago, entry) - ripple(0.0, entry));
            v = v < spec[1] ? spec[1] : (v > spec[2] ? spec[2] : v);
            curve.add(v);
            low = v < low ? v : low;
            high = v > high ? v : high;
        }
        var points = [] as Array<Number or Null>;
        for (var i = 0; i < count; i++) {
            points.add(high > low ? Math.round((curve[i] - low) / (high - low) * 100).toNumber() : 50);
        }
        var digits = entry == BATTERY ? "%.0f" : "%.1f";
        return new Protocol.History([CONFIG_ID, entry, hours, hours * 60] as Array<Number>, entry == DEPTH,
            high.format(digits), low.format(digits), points);
    }

    private function ripple(hours as Float, entry as Number) as Float {
        return (0.6 * Math.sin(2.1 * hours + entry) + 0.35 * Math.sin(9.7 * hours + 2 * entry) + 0.1 * Math.sin(31 * hours)).toFloat();
    }

    // 0 on the first leg, 1 on the second, and in between while the boat turns, there and at the end of the loop.
    private function turnedAt(t as Number) as Float {
        var share = 0.0;
        if (t >= LOOP - 8) {
            share = (LOOP - t) / 8.0;
        } else if (t >= TURN_AT - 4) {
            share = (t - TURN_AT + 4) / 8.0;
        }
        share = share > 1 ? 1.0 : share;
        return (0.5 - 0.5 * Math.cos(Math.PI * share)).toFloat();
    }

    private function wave(t as Number, period as Number, shift as Float) as Float {
        return Math.sin(2 * Math.PI * (t.toFloat() / period + shift)).toFloat();
    }

    private function fold(degrees as Numeric) as Float {
        var d = degrees.toFloat();
        while (d > 180) {
            d -= 360;
        }
        while (d < -180) {
            d += 360;
        }
        return d;
    }

    // "38° S@38", "12° P@-12".
    private function side(degrees as Float) as String {
        var a = Math.round(degrees).toNumber();
        return a.abs().toString() + "°" + (a == 0 ? "" : (a > 0 ? " S" : " P")) + "@" + a.toString();
    }

    private function between(all as Array<Number>, i as Number, share as Float) as Number {
        return (all[i] + (all[i + 1] - all[i]) * share).toNumber();
    }

    private function join(numbers as Array<Number>) as String {
        var text = numbers[0].toString();
        for (var i = 1; i < numbers.size(); i++) {
            text += ":" + numbers[i].toString();
        }
        return text;
    }

    // ---- At anchor ----

    private function anchorBearing(t as Number) as Float {
        return 170 + 32 * wave(t, 100, 0.0);
    }

    private function anchorMetres(t as Number) as Float {
        return 25 + 4.5 * wave(t, 75, 0.45) + 3.5 * wave(t, LOOP, 0.05);
    }

    // On the map: the anchor in the middle, 1000 the alarm radius.
    private function onRing(metres as Float, bearing as Float) as [Number, Number] {
        var r = metres / RADIUS * 1000;
        var a = Math.toRadians(bearing);
        return [(r * Math.sin(a)).toNumber(), (-r * Math.cos(a)).toNumber()];
    }

    // Where the boat has been the last few minutes.
    private function trailAt(t as Number) as Protocol.Trail {
        var xs = [] as Array<Number>;
        var ys = [] as Array<Number>;
        for (var i = TRAIL_POINTS - 1; i >= 0; i--) {
            var then = t - i * TRAIL_EVERY;
            var spot = onRing(anchorMetres(then), anchorBearing(then));
            xs.add(spot[0]);
            ys.add(spot[1]);
        }
        return new Protocol.Trail(new Protocol.Route(ROUTE_ID, xs, ys));
    }
}

// The pages with the demo's values, on top of the real ones.
class DemoView extends PageView {

    private var _trip as DemoTrip;

    function initialize(trip as DemoTrip) {
        PageView.initialize(trip.model);
        _trip = trip;
    }

    function onShow() as Void {
        _trip.model.covered = false;
    }

    function onHide() as Void {
        _trip.model.covered = true;
    }

    function onUpdate(dc as Toybox.Graphics.Dc) as Void {
        _trip.tick();
        PageView.onUpdate(dc);
    }
}
