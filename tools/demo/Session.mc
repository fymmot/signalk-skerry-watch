import Toybox.Application;
import Toybox.Graphics;
import Toybox.Lang;
import Toybox.Math;
import Toybox.System;
import Toybox.Timer;
import Toybox.WatchUi;

// Takes the place of the app's Session in the demo build (record.py): no links, only the messages of a made-up trip,
// one every half second, from demoSteps() in the generated Script.mc. Everything on the screen is drawn by the app itself.
class Session {

    private var _model as Model or Null = null;
    private var _timer as Timer.Timer or Null = null;
    private var _steps as Array = [];
    private var _at as Number = -1;

    function initialize() {
    }

    function start() as [WatchUi.Views, WatchUi.InputDelegates] {
        var model = new Model();
        model.canAskHistory = true;
        _model = model;
        _steps = demoSteps();
        var timer = new Timer.Timer();
        timer.start(method(:onTick), 500, true);
        _timer = timer;
        return [new PageView(model), new PageDelegate(model)];
    }

    (:typecheck(false))
    function onTick() as Void {
        // Never skip a step the screen hasn't shown yet.
        if (_at >= 0 && Demo.shown != _at) {
            WatchUi.requestUpdate();
            return;
        }
        _at = (_at + 1) % _steps.size();
        Demo.step = _at;
        var step = _steps[_at];
        var model = _model;
        if (step[0].length() == 0) {
            // Still looking for the boat.
            model.pages = null;
            model.configId = null;
        } else {
            if (model.pages == null) {
                model.applyConfig(Protocol.parse(demoConfig()));
                model.applyRoute(Protocol.parse(demoRoute()));
                model.applyTrail(Protocol.parse(demoTrail()));
                model.trends.put(5, demoTrend());
            }
            if (step[7].length() > 0) {
                var config = Protocol.parse(step[7]);
                if (model.configId != config.configId) {
                    model.applyConfig(config);
                }
            }
            model.applyValues(Protocol.parse(step[0]));
        }
        model.pageIndex = step[1];
        model.night = step[2];
        // As if the watch's own compass turned it.
        model.ringMode = step[3] >= 0 ? model.RING_WATCH : model.RING_OFF;
        model.watchHeading = step[3] >= 0 ? step[3] : null;
        if (step[4] != model.mapOpen()) {
            model.toggleMap();
        }
        showGraph(model, step[5], step[6]);
        showRecording(model, step[8]);
        WatchUi.requestUpdate();
    }

    // The recorder as if it had recorded the made-up trip, by `record` in trip.py.
    (:typecheck(false))
    private function showRecording(model, what) as Void {
        if (what.length() == 0 || what.equals("menu")) {
            model.recorder = null;
            return;
        }
        var recorder = model.recorder;
        if (recorder == null) {
            recorder = new SailRecorder();
            model.recorder = recorder;
        }
        if (what.equals("track") || what.equals("numbers")) {
            recorder.state = :off;
            if (recorder.notice == null) {
                recorder.notice = new SailNotice(sail(recorder._seconds));
            }
            recorder.notice.page = what.equals("track") ? 0 : 1;
        } else if (what.equals("gps")) {
            recorder.state = :waiting;
        } else {
            recorder.state = :recording;
            recorder._seconds = what.toNumber();
        }
    }

    (:typecheck(false))
    private function sail(seconds) {
        var stats = new SailStats();
        var samples = demoRecorded();
        for (var i = 0; i < samples.size(); i++) {
            stats.add({SailFields.WIND_KN => samples[i][0], SailFields.DEPTH_M => samples[i][1]});
        }
        var track = new SailTrack();
        var points = demoSailed();
        track.xs = points[0];
        track.ys = points[1];
        stats.metres = 0.0;
        for (var i = 1; i < track.xs.size(); i++) {
            var dx = track.xs[i] - track.xs[i - 1];
            var dy = track.ys[i] - track.ys[i - 1];
            stats.metres += Math.sqrt(dx * dx + dy * dy);
        }
        return new SailSummary(seconds, stats, track);
    }

    (:typecheck(false))
    private function showGraph(model, hours, answer) as Void {
        if (hours == 0) {
            model.closeGraph();
            return;
        }
        if (model.graphEntry == null) {
            Application.Storage.deleteValue("spans");
            model.openGraph(1);
        }
        while (model.graphHours < hours && model.changeSpan(1)) {
        }
        if (answer.length() > 0 && model.currentHistory() == null) {
            model.applyHistory(Protocol.parse(answer));
        }
    }

    function stop() as Void {
        var timer = _timer;
        if (timer != null) {
            timer.stop();
        }
    }

    function askHistory() as Void {
    }

    function ringModeChanged() as Void {
    }

    function settingsChanged() as Void {
    }
}

module Demo {
    // The step to show, the last one drawn, and the vector fonts made: [font, name].
    var step = -1;
    var shown = -1;
    var fonts = [];

    function face(font) {
        if (font instanceof Lang.Number) {
            return (font >= Graphics.FONT_NUMBER_MILD && font <= Graphics.FONT_NUMBER_THAI_HOT ? "number" : "system") + font;
        }
        for (var i = 0; i < fonts.size(); i++) {
            if (fonts[i][0] == font) {
                return fonts[i][1];
            }
        }
        return "regular";
    }
}

// Draws on the screen and writes down every drawing call, for record.py to draw again.
class Recorder {
    private var _dc;
    private var _colour = 0;
    private var _pen = 1;

    function initialize(dc) {
        _dc = dc;
    }

    private function log(kind, args) {
        var line = kind + ";" + _colour + ";" + _pen;
        for (var i = 0; i < args.size(); i++) {
            line += ";" + args[i];
        }
        System.println(line);
    }

    // One line in the log for a text of several.
    private function flat(text) {
        var at = text.find("\n");
        while (at != null) {
            text = text.substring(0, at) + "¶" + text.substring(at + 1, text.length());
            at = text.find("\n");
        }
        return text;
    }

    function getWidth() { return _dc.getWidth(); }
    function getHeight() { return _dc.getHeight(); }
    function getFontHeight(font) { return _dc.getFontHeight(font); }
    function getTextWidthInPixels(text, font) { return _dc.getTextWidthInPixels(text, font); }
    function getTextDimensions(text, font) { return _dc.getTextDimensions(text, font); }
    function setAntiAlias(on) { _dc.setAntiAlias(on); }
    function setColor(front, back) { _dc.setColor(front, back); _colour = front; }
    function setPenWidth(width) { _dc.setPenWidth(width); _pen = width; }
    function clear() { _dc.clear(); }

    function drawText(x, y, font, text, justify) {
        _dc.drawText(x, y, font, text, justify);
        log("text", [x, y, Demo.face(font), _dc.getTextWidthInPixels(text, font), Graphics.getFontAscent(font), _dc.getFontHeight(font), justify, flat(text)]);
    }

    function drawLine(x1, y1, x2, y2) { _dc.drawLine(x1, y1, x2, y2); log("line", [x1, y1, x2, y2]); }
    function drawCircle(x, y, r) { _dc.drawCircle(x, y, r); log("ring", [x, y, r]); }
    function fillCircle(x, y, r) { _dc.fillCircle(x, y, r); log("disc", [x, y, r]); }
    function fillRectangle(x, y, w, h) { _dc.fillRectangle(x, y, w, h); log("rect", [x, y, w, h]); }
    function drawRoundedRectangle(x, y, w, h, r) { _dc.drawRoundedRectangle(x, y, w, h, r); log("frame", [x, y, w, h, r]); }
    function fillRoundedRectangle(x, y, w, h, r) { _dc.fillRoundedRectangle(x, y, w, h, r); log("plate", [x, y, w, h, r]); }

    function drawArc(x, y, r, direction, from, to) {
        _dc.drawArc(x, y, r, direction, from, to);
        log("arc", [x, y, r, direction == Graphics.ARC_CLOCKWISE ? 1 : 0, from, to]);
    }

    function fillPolygon(points) {
        _dc.fillPolygon(points);
        var flatPoints = [];
        for (var i = 0; i < points.size(); i++) {
            flatPoints.add(points[i][0]);
            flatPoints.add(points[i][1]);
        }
        log("poly", flatPoints);
    }
}
