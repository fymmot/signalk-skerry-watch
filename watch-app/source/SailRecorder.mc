import Toybox.Activity;
import Toybox.ActivityRecording;
import Toybox.Attention;
import Toybox.FitContributor;
import Toybox.Lang;
import Toybox.Math;
import Toybox.Position;
import Toybox.Sensor;
import Toybox.System;

// Records the sail as a Garmin activity: the watch's own GPS track and pulse, and the boat values the plugin adds to
// Values while the watch asks for them (Model.heartbeat). The watch goes on recording when the boat is out of reach;
// the boat values then have a gap.
//
// There is no pause: it records until it is saved or discarded. One that is still going when the app closes is saved.
class SailRecorder {

    // :off, :waiting (for a GPS position), :recording, or :unsaved (stopped, but the watch couldn't save it).
    var state as Symbol = :off;
    // What to tell when a recording has ended, or couldn't start, until it is dismissed.
    var notice as SailNotice or Null = null;

    // With a position but no boat values yet, wait this long for them: the fields are then there from the start.
    const BOAT_WAIT_MS as Number = 3000;
    // Saves it before the watch turns itself off.
    const LOW_BATTERY as Number = 5; // %

    private var _session as ActivityRecording.Session or Null = null;
    private var _fields as Dictionary<Number, FitContributor.Field> = {} as Dictionary<Number, FitContributor.Field>;
    private var _stats as SailStats = new SailStats();
    private var _track as SailTrack = new SailTrack();
    private var _positioned as Boolean = false;
    // System.getTimer() when it began to wait, and then when the recording began.
    private var _since as Number = 0;
    private var _seconds as Number = 0;
    private var _wasLow as Boolean = false;

    function initialize() {
    }

    // The choice in the menu. The recording begins at the first position, from tick.
    function start() as Void {
        if (state != :off) {
            return;
        }
        notice = null;
        state = :waiting;
        _positioned = false;
        _since = System.getTimer();
        _seconds = 0;
        Position.enableLocationEvents(Position.LOCATION_CONTINUOUS, method(:onPosition));
        Sensor.setEnabledSensors([Sensor.SENSOR_HEARTRATE] as Array<Sensor.SensorType>);
    }

    function onPosition(info as Position.Info) as Void {
        var accuracy = info.accuracy;
        _positioned = accuracy != null && accuracy >= Position.QUALITY_USABLE;
        var position = info.position;
        if (_positioned && position != null && state == :recording) {
            var at = position.toDegrees();
            _track.add(at[0].toDouble(), at[1].toDouble());
        }
    }

    // Once a second, with the boat values that are current now.
    function tick(values as Dictionary<Number, Float>) as Void {
        if (state == :waiting) {
            if (_positioned && (values.size() > 0 || System.getTimer() - _since >= BOAT_WAIT_MS)) {
                begin(values);
            }
        } else if (state == :recording) {
            _seconds = (System.getTimer() - _since) / 1000;
            write(values);
            if (!_wasLow && batteryLow()) {
                save();
                var ended = notice;
                if (ended != null) {
                    ended.lowBattery = true;
                }
            }
        }
    }

    private function begin(values as Dictionary<Number, Float>) as Void {
        _fields = {} as Dictionary<Number, FitContributor.Field>;
        _stats = new SailStats();
        _track = new SailTrack();
        _wasLow = batteryLow();
        var started = false;
        try {
            _session = ActivityRecording.createSession({:name => "Sailing", :sport => Activity.SPORT_SAILING});
            write(values);
            started = (_session as ActivityRecording.Session).start();
        } catch (e) {
            started = false;
        }
        if (!started) {
            var unstarted = _session;
            if (unstarted != null) {
                unstarted.discard();
            }
            finish();
            notice = new SailNotice(null);
            return;
        }
        state = :recording;
        _since = System.getTimer();
        if (Attention has :vibrate) {
            Attention.vibrate([new Attention.VibeProfile(75, 300)] as Array<Attention.VibeProfile>);
        }
    }

    // The watch writes the latest value of each field into the file every second, so one that is gone has to be
    // overwritten with "no value". A field is made when its value first comes: a boat without it gets no empty graph.
    private function write(values as Dictionary<Number, Float>) as Void {
        var known = _fields.keys();
        for (var i = 0; i < known.size(); i++) {
            var id = known[i] as Number;
            if (id < SailFields.SUMMARY && !values.hasKey(id)) {
                (_fields[id] as FitContributor.Field).setData(SailFields.noValue());
            }
        }
        var ids = values.keys();
        for (var i = 0; i < ids.size(); i++) {
            var id = ids[i] as Number;
            if (SailFields.unitOf(id) != null) {
                put(id, values[id] as Float);
            }
        }
        // As it goes, so that they are there however the recording ends.
        _stats.add(values);
        var summary = _stats.summary();
        ids = summary.keys();
        for (var i = 0; i < ids.size(); i++) {
            put(ids[i] as Number, summary[ids[i]] as Float);
        }
    }

    private function put(id as Number, value as Float) as Void {
        var field = _fields[id];
        if (field == null) {
            var session = _session;
            if (session == null) {
                return;
            }
            field = session.createField(SailFields.nameOf(id), id, FitContributor.DATA_TYPE_FLOAT, {
                :mesgType => id < SailFields.SUMMARY ? FitContributor.MESG_TYPE_RECORD : FitContributor.MESG_TYPE_SESSION,
                :units => SailFields.unitOf(id) as String
            });
            _fields.put(id, field);
        }
        field.setData(value);
    }

    // Stops and saves. When the watch can't, the recording is kept to try again.
    function save() as Void {
        var session = _session;
        if (session == null || !holding()) {
            return;
        }
        if (state == :recording) {
            var info = Activity.getActivityInfo();
            if (info != null) {
                _stats.metres = info.elapsedDistance;
            }
            session.stop();
        }
        var ended = new SailNotice(new SailSummary(_seconds, _stats, _track));
        notice = ended;
        if (!session.save()) {
            state = :unsaved;
            ended.saved = false;
            return;
        }
        finish();
    }

    // Throws it away, or stops waiting for a position.
    function discard() as Void {
        var session = _session;
        if (session != null) {
            if (state == :recording) {
                session.stop();
            }
            session.discard();
        }
        finish();
        notice = null;
    }

    private function finish() as Void {
        state = :off;
        _session = null;
        _fields = {} as Dictionary<Number, FitContributor.Field>;
        Position.enableLocationEvents(Position.LOCATION_DISABLE, method(:onPosition));
        Sensor.setEnabledSensors([] as Array<Sensor.SensorType>);
    }

    // The app closes. Without this the watch would be left with a recording that no app can end.
    function close() as Void {
        if (holding()) {
            save();
        } else if (state == :waiting) {
            discard();
        }
    }

    // There is something that would be lost: the app doesn't close on Back.
    function holding() as Boolean {
        return state == :recording || state == :unsaved;
    }

    // The boat values are needed, or soon will be.
    function wantsBoat() as Boolean {
        return state == :waiting || state == :recording;
    }

    // "1:24", hours and minutes.
    function clock() as String {
        return (_seconds / 3600).toString() + ":" + (_seconds / 60 % 60).format("%02d");
    }

    private function batteryLow() as Boolean {
        var stats = System.getSystemStats();
        return stats.battery <= LOW_BATTERY && !stats.charging;
    }
}

// What the watch tells when a recording has ended: how the sail was. Or that it couldn't start.
class SailNotice {

    // Null when it couldn't start.
    var sail as SailSummary or Null;
    var saved as Boolean = true;
    // It was saved because the battery was running out.
    var lowBattery as Boolean = false;
    // 0 the track, 1 the numbers.
    var page as Number = 0;

    function initialize(sail_ as SailSummary or Null) {
        sail = sail_;
    }

    function pageCount() as Number {
        var s = sail;
        return s != null && s.hasNumbers() ? 2 : 1;
    }

    // To the other page, or false without one.
    function turn() as Boolean {
        if (pageCount() < 2) {
            return false;
        }
        page = 1 - page;
        return true;
    }
}

class SailSummary {

    var seconds as Number;
    var stats as SailStats;
    var track as SailTrack;

    function initialize(seconds_ as Number, stats_ as SailStats, track_ as SailTrack) {
        seconds = seconds_;
        stats = stats_;
        track = track_;
    }

    // Nautical miles, or null when the watch doesn't know.
    function distance() as Float or Null {
        var metres = stats.metres;
        return metres == null ? null : metres / 1852;
    }

    // Knots over the whole sail, or null.
    function averageSpeed() as Float or Null {
        var far = distance();
        return far == null || seconds <= 0 ? null : far * 3600 / seconds;
    }

    // "42 min", "3 h 12 min".
    function time() as String {
        var minutes = seconds / 60;
        return (minutes < 60 ? "" : (minutes / 60).toString() + " h ") + (minutes % 60).toString() + " min";
    }

    // The second page has something.
    function hasNumbers() as Boolean {
        return averageSpeed() != null || stats.summary().size() > 0;
    }
}

// The shape of the sail, from the watch's own positions: a point every so many metres. When they get too many every
// other one goes, and the next ones come twice as far apart, so a long sail takes no more room than a short one.
class SailTrack {

    const MOST as Number = 120;
    // Less than this across (m) is a boat that lies still, and the noise of the GPS.
    const LEAST_ACROSS as Number = 100;
    private const METRES_PER_DEGREE as Float = 111195.0;

    // Metres east and south of the first point.
    var xs as Array<Float> = [] as Array<Float>;
    var ys as Array<Float> = [] as Array<Float>;

    private var _apart as Number = 20;
    private var _lat as Double = 0.0d;
    private var _lon as Double = 0.0d;
    private var _narrow as Double = 1.0d;
    // The newest position, when it isn't far enough from the last point to be one.
    private var _last as [Float, Float] or Null = null;

    function initialize() {
    }

    function add(lat as Double, lon as Double) as Void {
        if (xs.size() == 0) {
            _lat = lat;
            _lon = lon;
            _narrow = Math.cos(Math.toRadians(lat)).toDouble();
            xs.add(0.0);
            ys.add(0.0);
            return;
        }
        var east = lon - _lon;
        // Over the 180th meridian.
        east = east > 180 ? east - 360 : (east < -180 ? east + 360 : east);
        var x = (east * _narrow * METRES_PER_DEGREE).toFloat();
        var yy = ((_lat - lat) * METRES_PER_DEGREE).toFloat();
        var n = xs.size() - 1;
        var dx = x - xs[n];
        var dy = yy - ys[n];
        if (dx * dx + dy * dy < _apart.toFloat() * _apart) {
            _last = [x, yy] as [Float, Float];
            return;
        }
        _last = null;
        xs.add(x);
        ys.add(yy);
        if (xs.size() > MOST) {
            thin();
        }
    }

    private function thin() as Void {
        var x = [] as Array<Float>;
        var yy = [] as Array<Float>;
        for (var i = 0; i < xs.size(); i += 2) {
            x.add(xs[i]);
            yy.add(ys[i]);
        }
        xs = x;
        ys = yy;
        _apart *= 2;
    }

    // Its points in a frame `w` x `h` around (0, 0), as large as they fit, to where the boat is now: [xs, ys]. Null
    // when it hardly moved.
    function fitted(w as Numeric, h as Numeric) as [Array<Float>, Array<Float>] or Null {
        var x = [] as Array<Float>;
        var yy = [] as Array<Float>;
        x.addAll(xs);
        yy.addAll(ys);
        var last = _last;
        if (last != null) {
            x.add(last[0]);
            yy.add(last[1]);
        }
        if (x.size() < 2) {
            return null;
        }
        var minX = x[0];
        var maxX = x[0];
        var minY = yy[0];
        var maxY = yy[0];
        for (var i = 1; i < x.size(); i++) {
            minX = x[i] < minX ? x[i] : minX;
            maxX = x[i] > maxX ? x[i] : maxX;
            minY = yy[i] < minY ? yy[i] : minY;
            maxY = yy[i] > maxY ? yy[i] : maxY;
        }
        var across = maxX - minX;
        var down = maxY - minY;
        if (across < LEAST_ACROSS && down < LEAST_ACROSS) {
            return null;
        }
        // One of them may be 0, not both.
        var k = across * h > down * w ? w / across : h / down;
        for (var i = 0; i < x.size(); i++) {
            x[i] = ((x[i] - (minX + maxX) / 2) * k).toFloat();
            yy[i] = ((yy[i] - (minY + maxY) / 2) * k).toFloat();
        }
        return [x, yy] as [Array<Float>, Array<Float>];
    }
}

// The wind's average and highest speed, and the least depth, each by its unit's number (SailFields).
class SailStats {

    var metres as Float or Null = null;

    private var _counts as Dictionary<Number, Number> = {} as Dictionary<Number, Number>;
    private var _summary as Dictionary<Number, Float> = {} as Dictionary<Number, Float>;

    function initialize() {
    }

    function add(values as Dictionary<Number, Float>) as Void {
        for (var id = SailFields.WIND_KN; id <= SailFields.WIND_MS; id++) {
            var wind = values[id];
            if (wind == null) {
                continue;
            }
            // Not from a sum: a long sail's is too large for a float to add a gust to.
            var average = _summary[id + SailFields.AVERAGE];
            var before = _counts[id];
            var count = before == null ? 1 : before + 1;
            _counts.put(id, count);
            _summary.put(id + SailFields.AVERAGE, average == null ? wind : average + (wind - average) / count);
            var most = _summary[id + SailFields.MOST];
            if (most == null || wind > most) {
                _summary.put(id + SailFields.MOST, wind);
            }
        }
        for (var id = SailFields.DEPTH_M; id <= SailFields.DEPTH_FT; id++) {
            var depth = values[id];
            var least = _summary[id + SailFields.LEAST];
            if (depth != null && (least == null || depth < least)) {
                _summary.put(id + SailFields.LEAST, depth);
            }
        }
    }

    // By the summary fields' numbers.
    function summary() as Dictionary<Number, Float> {
        return _summary;
    }

    // The first of the two units there is: ["21", "kn"], or null.
    function shown(kind as Number, first as Number, format as String) as [String, String] or Null {
        for (var id = first; id <= first + 1; id++) {
            var value = _summary[id + kind];
            if (value != null) {
                return [value.format(format), SailFields.unitOf(id) as String];
            }
        }
        return null;
    }
}

// The fields a recording adds to the watch's own. The numbers of the first seven are in the protocol too, and all of
// them in resources/fitcontributions.xml, which has what Garmin Connect calls them. Never give a number another meaning.
module SailFields {

    const BOAT_SPEED_KN as Number = 1;
    const WIND_KN as Number = 2;
    const WIND_MS as Number = 3;
    const APPARENT_KN as Number = 4;
    const APPARENT_MS as Number = 5;
    const DEPTH_M as Number = 6;
    const DEPTH_FT as Number = 7;

    // From here on they are for the whole sail: the value's number and one of these.
    const SUMMARY as Number = 10;
    const AVERAGE as Number = 10;
    const MOST as Number = 20;
    const LEAST as Number = 30;

    const UNITS as Array<String> = ["kn", "kn", "m/s", "kn", "m/s", "m", "ft"] as Array<String>;

    // Null for a number this version doesn't know: a newer plugin may send more.
    function unitOf(id as Number) as String or Null {
        var value = id % SUMMARY;
        return value >= 1 && value <= UNITS.size() ? UNITS[value - 1] : null;
    }

    // As the file has it. Garmin Connect shows the names in resources/fitcontributions.xml.
    function nameOf(id as Number) as String {
        var value = id % SUMMARY;
        if (id > LEAST) {
            return "Least depth";
        }
        if (id > MOST) {
            return "Max wind";
        }
        if (id > AVERAGE) {
            return "Average wind";
        }
        return value == BOAT_SPEED_KN ? "Boat speed" : (value <= WIND_MS ? "True wind" : (value <= APPARENT_MS ? "Apparent wind" : "Depth"));
    }

    // What the file format takes as no value at all: a float with every bit set.
    function noValue() as Float {
        return [0xFF, 0xFF, 0xFF, 0xFF]b.decodeNumber(Lang.NUMBER_FORMAT_FLOAT, {}) as Float;
    }
}
