import Toybox.Application;
import Toybox.Lang;
import Toybox.System;

// What the watch currently holds: the Config, the latest Values, and which page is shown.
class Model {

    // Values older than this are no longer current: the page shows grey em dashes and "No data".
    // Long enough to ride out one stalled Connect IQ send (the phone gives up on it after 5 s, then sends
    // the next): at 5 s, every such hiccup blanked the screen. A value that is itself too old already
    // arrives as an em dash, so this only has to catch a link that has stopped.
    const STALE_MS as Number = 12000;

    // null until the first Config arrives (the "Waiting" state).
    var pages as Array<Protocol.Page> or Null = null;
    var configId as Number or Null = null;
    // Version of a Config we can't read, or null, and whether it came through the phone.
    var unsupportedVersion as Number or Null = null;
    var viaPhone as Boolean = false;
    // How many entries of Values the pages take. What is for the whole boat comes after them.
    private var _entries as Number = 0;

    var values as Array<String> = [] as Array<String>;
    // 0: the sender has the boat. 1: it has lost it.
    var status as Number = 0;

    // System.getTimer() when the Config or Values last arrived; null before the first Config.
    var lastHeardAt as Number or Null = null;
    // System.getTimer() when any message from the phone last arrived.
    var lastMessageAt as Number or Null = null;

    var pageIndex as Number = 0;
    const DOTS_MS as Number = 2000;
    private var _dotsAt as Number = 0;

    // The course page's route, from the latest Route message; null before any.
    var route as Protocol.Route or Null = null;

    // Where the boat has been at anchor, from the latest Trail message; null before any.
    var trail as Protocol.Trail or Null = null;

    // The course page's route map: shown after a tap, until another tap, a page change or MAP_MS
    // without a tap. System.getTimer() when it was opened, or null while the page itself shows.
    const MAP_MS as Number = 10000;
    private var _mapAt as Number or Null = null;

    // The course page: System.getTimer() when the boat was last closing on the next point, or nearest to it,
    // and how far it was then. Null while it is closing: then there is a time to the point.
    const AWAY_MS as Number = 120000;
    var leavingAt as Number or Null = null;
    private var _leavingFrom as Float = 0.0;
    private var _farther as Boolean = false;
    private var _leavingPoint as String = "";

    // The boat has gone outside the alarm radius, and the watch is to buzz for it: once, until the boat is back
    // inside, and at most this often for a boat that swings in and out over the edge.
    const BUZZ_EVERY_MS as Number = 60000;
    private var _buzzDue as Boolean = false;
    private var _buzzed as Boolean = false;
    private var _buzzedAt as Number or Null = null;

    // The graph after a tap on a value: open until another tap or GRAPH_MS without a touch, as wet
    // screens tap themselves. Closed when null, else the value's entry in Values.
    const GRAPH_MS as Number = 20000;
    // Without an answer for this long there is no history: the sender gives the boat's storage 8 s.
    const GRAPH_WAIT_MS as Number = 12000;
    const GRAPH_HOURS as Array<Number> = [1, 6, 24] as Array<Number>;
    var graphEntry as Number or Null = null;
    var graphHours as Number = 1;
    // Bluetooth or the phone is there to answer. Without either, a tap does nothing.
    var canAskHistory as Boolean = false;
    private var _graphTouchedAt as Number = 0;
    private var _graphSince as Number = 0;
    private var _graphAsked as Boolean = false;
    private var _graphLabel as String = "";
    private var _history as Protocol.History or Null = null;

    // The boat's magnetic heading in whole degrees, sent after the last slot; null when there is none.
    var heading as Number or Null = null;

    // The magnetic variation in whole degrees, east positive: the entry after the target angle. 0 from a sender
    // without it. The heading arrives magnetic; the watch's compass and the route map have true north.
    var variation as Number = 0;

    // AIS targets for the compass ring, the entry after the heading: [bearing, level] pairs. They arrive
    // magnetic and are kept true, as only the watch's compass, which is true, shows them.
    var targets as Array<[Number, Number]> = [] as Array<[Number, Number]>;

    // The values in a warning or an alarm zone: their entry in Values => Protocol.LEVEL_WARNING or LEVEL_ALARM. The
    // entry after the variation; empty when the sender has none.
    private var _levels as Dictionary<Number, Number> = {} as Dictionary<Number, Number>;

    // The boat values for a recording, the entry after the levels, by SailFields' numbers. Only while the watch asks for them.
    private var _recorded as Dictionary<Number, Float> = {} as Dictionary<Number, Float>;
    // Records the sail. Null in the demo, which has nothing to record.
    var recorder as SailRecorder or Null = null;

    // The polar's best true wind angle, beating or running, in this wind: degrees off the bow, the same for
    // both tacks. The entry after the AIS targets; null when the sender has none.
    var targetAngle as Number or Null = null;
    // Within this many degrees of it the boat is on target.
    const ON_TARGET as Number = 5;
    // The target jumps between beating and running at 90°. On a beam reach the wind goes back and forth over
    // that, so a jump counts only once it has lasted this many Values in a row.
    const TARGET_JUMP as Number = 45;
    const TARGET_JUMP_VALUES as Number = 5;
    private var _targetJumps as Number = 0;

    // The values chosen for the glance, and System.getTimer() when they last arrived; null when the boat has
    // no choice, or hasn't sent it yet.
    var glance as Protocol.Glance or Null = null;
    private var _glanceAt as Number = 0;

    // Compass ring: RING_OFF, RING_NORTH_UP or RING_WATCH.
    const RING_OFF as Number = 0;
    const RING_NORTH_UP as Number = 1;
    const RING_WATCH as Number = 2;
    var ringMode as Number = 0;

    // Where the top of the watch points (whole degrees, true north), read by the app's compass timer
    // in watch-compass mode; null otherwise or without a reading.
    var watchHeading as Number or Null = null;

    // Night mode: NIGHT_OFF, NIGHT_ON or NIGHT_AUTO.
    const NIGHT_OFF as Number = 0;
    const NIGHT_ON as Number = 1;
    const NIGHT_AUTO as Number = 2;
    var nightMode as Number = 0;
    // The whole app is in dim red now.
    var night as Boolean = false;
    // System.getTimer() when Auto last looked whether it is dark.
    const NIGHT_EVERY_MS as Number = 60000;
    private var _nightAt as Number or Null = null;

    // The demo's model (DemoTrip): made-up values. Every page says so, and nothing in it is remembered.
    var demo as Boolean = false;
    // The demo isn't what the screen shows: its page isn't up yet, or a menu is over it.
    var covered as Boolean = false;

    // Which way the lower value of a two-value page is going, for the arrow by its label: that value
    // every TREND_EVERY_MS for 10 minutes, oldest first, null where there was none. Kept only while the
    // app is open, so it starts empty.
    const TREND_SAMPLES as Number = 21;
    const TREND_EVERY_MS as Number = 30000;
    var trends as Dictionary<Number, Array<Float or Null>> = {} as Dictionary<Number, Array<Float or Null>>;
    private var _trendAt as Number or Null = null;

    function initialize() {
        loadSettings();
    }

    function loadSettings() as Void {
        var mode = Application.Properties.getValue("compassRing");
        ringMode = (mode instanceof Number && mode >= RING_OFF && mode <= RING_WATCH) ? mode : RING_OFF;
        // Up to 0.1.1 it was only on or off. On is moved over once.
        var before = Application.Properties.getValue("nightMode");
        if ((before instanceof Boolean) && before) {
            Application.Properties.setValue("night", NIGHT_ON);
            Application.Properties.setValue("nightMode", false);
        }
        var chosen = Application.Properties.getValue("night");
        nightMode = (chosen instanceof Number && chosen >= NIGHT_OFF && chosen <= NIGHT_AUTO) ? chosen : NIGHT_OFF;
        updateNight();
    }

    function setNightMode(mode as Number) as Void {
        nightMode = mode;
        if (!demo) {
            Application.Properties.setValue("night", mode);
        }
        updateNight();
    }

    // Now, when the choice has changed. Auto has the day's colours until the watch knows where it is.
    function updateNight() as Void {
        _nightAt = System.getTimer();
        night = nightMode == NIGHT_ON || (nightMode == NIGHT_AUTO && Night.isDark() == true);
    }

    // Once a second: Auto looks again each minute.
    function tickNight() as Void {
        var at = _nightAt;
        if (nightMode == NIGHT_AUTO && (at == null || System.getTimer() - at >= NIGHT_EVERY_MS)) {
            updateNight();
        }
    }

    function setRingMode(mode as Number) as Void {
        ringMode = mode;
        if (!demo) {
            Application.Properties.setValue("compassRing", mode);
        }
    }

    function applyConfig(config as Protocol.Config) as Void {
        lastMessageAt = System.getTimer();
        if (!config.supported()) {
            unsupportedVersion = config.version;
            pages = null;
            configId = null;
            values = [] as Array<String>;
            return;
        }
        unsupportedVersion = null;
        var newPages = config.pages;
        // The same pages in other units: the boat's unit preferences changed.
        var changed = configId != config.configId || !sameUnits(pages, newPages);
        configId = config.configId;
        pages = newPages;
        _entries = config.entries;
        if (changed) {
            _dotsAt = System.getTimer();
            // Values for the old Config don't line up with the new pages.
            _mapAt = null;
            graphEntry = null;
            glance = null;
            values = [] as Array<String>;
            _levels = {} as Dictionary<Number, Number>;
            _recorded = {} as Dictionary<Number, Float>;
            status = 0;
            heading = null;
            applyTarget(null);
            leavingAt = null;
            startTrends(newPages);
        }
        lastHeardAt = System.getTimer();
        if (pageIndex >= newPages.size()) {
            pageIndex = 0;
        }
    }

    private function sameUnits(a as Array<Protocol.Page> or Null, b as Array<Protocol.Page>) as Boolean {
        if (a == null || a.size() != b.size()) {
            return false;
        }
        for (var i = 0; i < a.size(); i++) {
            var x = a[i].units;
            var y = b[i].units;
            if (x.size() != y.size()) {
                return false;
            }
            for (var j = 0; j < x.size(); j++) {
                if (!x[j].equals(y[j])) {
                    return false;
                }
            }
        }
        return true;
    }

    // Returns true when the Values were taken.
    function applyValues(v as Protocol.Values) as Boolean {
        lastMessageAt = System.getTimer();
        if (configId == null || v.configId != configId) {
            // A new Config is on its way.
            return false;
        }
        values = v.values;
        status = v.status;
        // One entry past the last slot: the heading. A sender without it sends exactly the slots.
        var slots = _entries;
        heading = (values.size() > slots) ? normalise(Protocol.toInt(values[slots])) : null;
        // The fourth: the variation, which the targets need.
        var east = (values.size() > slots + 3) ? Protocol.toInt(values[slots + 3]) : null;
        variation = (east != null && east >= -180 && east <= 180) ? east : 0;
        // And one more: the AIS targets.
        targets = (values.size() > slots + 1) ? Protocol.parseTargets(values[slots + 1]) : [] as Array<[Number, Number]>;
        for (var i = 0; i < targets.size(); i++) {
            targets[i][0] = (targets[i][0] + variation + 360) % 360;
        }
        // And the polar's target angle for the wind dial.
        applyTarget(values.size() > slots + 2 ? Protocol.toInt(values[slots + 2]) : null);
        // After the variation: the values to mark.
        _levels = Protocol.parseLevels(values.size() > slots + 4 ? values[slots + 4] : "");
        // Last: what a recording needs.
        _recorded = Protocol.parseRecorded(values.size() > slots + 5 ? values[slots + 5] : "");
        lastHeardAt = System.getTimer();
        sampleTrends();
        followCourse();
        followAnchor();
        return true;
    }

    // Outside the alarm radius: buzz, and show the anchor page, as nothing else says why. A dash (the boat or
    // its position lost) says nothing about where the boat is, so it changes nothing.
    private function followAnchor() as Void {
        var all = pages;
        for (var i = 0; all != null && i < all.size(); i++) {
            if (all[i].layout != Protocol.LAYOUT_ANCHOR || !all[i].readable) {
                continue;
            }
            var state = Protocol.toInt(valueAt(all[i].first + Protocol.ANCHOR_STATE));
            if (state == null) {
                return;
            }
            if (state != Protocol.ANCHOR_OUTSIDE) {
                _buzzed = false;
                _buzzDue = false;
                return;
            }
            var last = _buzzedAt;
            if (!_buzzed && (last == null || System.getTimer() - last >= BUZZ_EVERY_MS)) {
                _buzzed = true;
                _buzzDue = true;
                _buzzedAt = System.getTimer();
                closeGraph();
                _mapAt = null;
                if (pageIndex != i) {
                    pageIndex = i;
                    _dotsAt = System.getTimer();
                }
            }
            return;
        }
    }

    // True once for each time the watch is to buzz.
    function takeBuzz() as Boolean {
        var due = _buzzDue;
        _buzzDue = false;
        return due;
    }

    private function followCourse() as Void {
        var all = pages;
        for (var i = 0; all != null && i < all.size(); i++) {
            if (all[i].layout != Protocol.LAYOUT_COURSE || !all[i].readable) {
                continue;
            }
            var first = all[i].first;
            var far = Protocol.toFloat(valueAt(first + Protocol.COURSE_DIST));
            var pos = Protocol.parsePos(valueAt(first + Protocol.COURSE_POS));
            var point = valueAt(first + Protocol.COURSE_NEXT) + (pos == null ? "" : ":" + pos[1]);
            if (far == null || !valueAt(first + Protocol.COURSE_TTG).equals(Protocol.NO_VALUE)) {
                leavingAt = null;
            } else if (leavingAt == null || !point.equals(_leavingPoint) || far < _leavingFrom) {
                leavingAt = System.getTimer();
                _leavingFrom = far;
            }
            _leavingPoint = point;
            _farther = leavingAt != null && far != null && far > _leavingFrom;
            return;
        }
    }

    // The boat has gone away from the next point for AWAY_MS: farther from it than when it stopped closing. A
    // tack that points away, or a skerry passed on its other side, is over before that; a boat lying still isn't
    // going away.
    function movingAway() as Boolean {
        var since = leavingAt;
        return since != null && _farther && System.getTimer() - since >= AWAY_MS;
    }

    // The glance's values. For another Config they are left alone: its own are on their way.
    function applyGlance(g as Protocol.Glance) as Void {
        lastMessageAt = System.getTimer();
        if (g.configId == configId) {
            glance = g;
            _glanceAt = System.getTimer();
        }
    }

    // What the glance shows from now on: its lines, the large one first, and their age in ms. The chosen
    // values, else the heading (when there is one) and the first page's first two values. Null before any
    // values have arrived, so that an older snapshot stays.
    function glanceLines() as [Array<String>, Number] or Null {
        var lines = [] as Array<String>;
        var chosen = glance;
        if (chosen != null) {
            for (var i = 0; i < chosen.labels.size(); i++) {
                lines.add(chosen.labels[i] + " " + chosen.texts[i]);
            }
            return [lines, System.getTimer() - _glanceAt];
        }
        var age = ageMs();
        var all = pages;
        if (age == null || all == null || all.size() == 0 || values.size() == 0) {
            return null;
        }
        var north = heading;
        if (north != null) {
            lines.add(north.toString() + "°");
        }
        var page = all[0];
        if (page.layout == Protocol.LAYOUT_COURSE) {
            // The next point and the distance to it.
            var far = Protocol.splitDistance(valueAt(page.first + Protocol.COURSE_DIST));
            var farUnit = far[1];
            lines.add(valueAt(page.first + Protocol.COURSE_NEXT) + " " + far[0] + " " + (farUnit == null ? "nm" : farUnit));
        }
        if (page.layout == Protocol.LAYOUT_ANCHOR) {
            // How far from the anchor, while it is down.
            var from = Protocol.splitDistance(valueAt(page.first + Protocol.ANCHOR_DIST));
            var fromUnit = from[1];
            if (!from[0].equals(Protocol.NO_VALUE)) {
                lines.add("ANCHOR " + from[0] + " " + (fromUnit == null ? "m" : fromUnit));
            }
        }
        for (var i = 0; i < page.labels.size() && i < 2; i++) {
            if (!page.hasNumber(i)) {
                continue;
            }
            var unit = page.units[i];
            // Without the dial angle's "@38".
            var text = Protocol.splitAngle(valueAt(page.first + i))[0];
            lines.add(page.labels[i] + " " + text + (unit.length() > 0 ? " " + unit : ""));
        }
        return [lines, age];
    }

    // The route for the course page's map. Kept across Configs: the sender sends one after each.
    function applyRoute(r as Protocol.Route) as Void {
        lastMessageAt = System.getTimer();
        route = r;
    }

    // The same for the anchor page's trail.
    function applyTrail(t as Protocol.Trail) as Void {
        lastMessageAt = System.getTimer();
        trail = t;
    }

    // A tap on the course page: the route map, or back to the page.
    function toggleMap() as Void {
        _mapAt = (_mapAt == null) ? System.getTimer() : null;
    }

    // True while the route map is up; it closes itself MAP_MS after the tap that opened it.
    function mapOpen() as Boolean {
        var at = _mapAt;
        if (at == null) {
            return false;
        }
        if (System.getTimer() - at >= MAP_MS) {
            _mapAt = null;
            return false;
        }
        return true;
    }

    // A tap on value `i` of the current page. Returns false when there is nothing to open: an angle
    // jumps between 359° and 0°, so it has no graph.
    function openGraph(i as Number) as Boolean {
        var page = currentPage();
        if (page == null || !page.readable || !canAskHistory || i >= page.labels.size() || valueAt(page.first + i).find("°") != null) {
            return false;
        }
        graphEntry = page.first + i;
        _graphLabel = page.labels[i];
        var hours = graphSpans()[_graphLabel];
        graphHours = (hours instanceof Number && GRAPH_HOURS.indexOf(hours) >= 0) ? hours : GRAPH_HOURS[0];
        askAgain();
        return true;
    }

    // The first value from `i` on that has a graph. False when there is none.
    function openGraphFrom(i as Number) as Boolean {
        var page = currentPage();
        if (page == null || page.layout == Protocol.LAYOUT_DIAL || page.layout == Protocol.LAYOUT_COURSE || page.layout == Protocol.LAYOUT_ANCHOR) {
            return false;
        }
        for (; i < page.labels.size(); i++) {
            if (openGraph(i)) {
                return true;
            }
        }
        return false;
    }

    // From the open graph to that of the page's next value. Closes it after the last.
    function nextGraph() as Void {
        var page = currentPage();
        var entry = graphEntry;
        if (page == null || entry == null || !openGraphFrom(entry - page.first + 1)) {
            closeGraph();
        }
    }

    function closeGraph() as Void {
        graphEntry = null;
        _history = null;
    }

    // Also closes it once it has been left alone for GRAPH_MS.
    function graphOpen() as Boolean {
        if (graphEntry != null && System.getTimer() - _graphTouchedAt >= GRAPH_MS) {
            closeGraph();
        }
        return graphEntry != null;
    }

    // The next longer span (1) or shorter (-1), remembered for this value. False at the last one.
    function changeSpan(step as Number) as Boolean {
        _graphTouchedAt = System.getTimer();
        var i = GRAPH_HOURS.indexOf(graphHours) + step;
        if (i < 0 || i >= GRAPH_HOURS.size()) {
            return false;
        }
        graphHours = GRAPH_HOURS[i];
        if (demo) {
            askAgain();
            return true;
        }
        var spans = graphSpans();
        if (spans.size() >= 40 && !spans.hasKey(_graphLabel)) {
            // Labels long gone from the pages.
            spans = {} as Dictionary<String, Number>;
        }
        spans.put(_graphLabel, graphHours);
        Application.Storage.setValue("spans", spans as Dictionary<Application.Storage.KeyType, Application.Storage.ValueType>);
        askAgain();
        return true;
    }

    private function graphSpans() as Dictionary<String, Number> {
        var spans = demo ? null : Application.Storage.getValue("spans");
        return (spans instanceof Dictionary) ? spans as Dictionary<String, Number> : {} as Dictionary<String, Number>;
    }

    private function askAgain() as Void {
        _graphTouchedAt = System.getTimer();
        _graphSince = _graphTouchedAt;
        _graphAsked = false;
        _history = null;
    }

    // The request to send, or null when there is none or it has gone out.
    function historyRequest() as String or Null {
        var entry = graphEntry;
        var id = configId;
        return (entry == null || id == null || _graphAsked) ? null : Protocol.historyRequest(id, entry, graphHours);
    }

    function historyAsked() as Void {
        _graphAsked = true;
    }

    // An answer for another watch, or to an earlier swipe, is left alone.
    function applyHistory(h as Protocol.History) as Void {
        lastMessageAt = System.getTimer();
        if (h.configId == configId && h.entry == graphEntry && h.hours == graphHours) {
            _history = h;
            _graphTouchedAt = System.getTimer();
        }
    }

    // The open graph, or null while it is on its way (historyMissing says when to stop waiting).
    function currentHistory() as Protocol.History or Null {
        return _history;
    }

    function historyMissing() as Boolean {
        var h = _history;
        return h != null ? h.points.size() == 0 : System.getTimer() - _graphSince >= GRAPH_WAIT_MS;
    }

    // An empty trend for the lower value of each two-value page.
    private function startTrends(all as Array<Protocol.Page>) as Void {
        trends = {} as Dictionary<Number, Array<Float or Null>>;
        _trendAt = null;
        for (var i = 0; i < all.size(); i++) {
            if (all[i].readable && all[i].layout == Protocol.LAYOUT_TWO) {
                trends.put(all[i].first + 1, [] as Array<Float or Null>);
            }
        }
    }

    private function sampleTrends() as Void {
        var now = System.getTimer();
        var last = _trendAt;
        if (last != null && now - last < TREND_EVERY_MS) {
            return;
        }
        _trendAt = now;
        var slots = trends.keys();
        for (var i = 0; i < slots.size(); i++) {
            var slot = slots[i] as Number;
            var samples = trends[slot] as Array<Float or Null>;
            samples.add(status == 0 ? Protocol.toFloat(valueAt(slot)) : null);
            if (samples.size() > TREND_SAMPLES) {
                trends.put(slot, samples.slice(1, null));
            }
        }
    }

    // 1: risen over the last 10 minutes, -1: fallen, 0: steady (within 3 %) or not known.
    function trendOf(slot as Number) as Number {
        var samples = trends[slot];
        if (samples == null) {
            return 0;
        }
        var old = null as Float or Null;
        for (var i = 0; i < samples.size() && old == null; i++) {
            old = samples[i];
        }
        var now = isStale() || status != 0 ? null : Protocol.toFloat(valueAt(slot));
        if (old == null || now == null) {
            return 0;
        }
        var least = old.abs() * 0.03;
        return now - old > least ? 1 : (old - now > least ? -1 : 0);
    }

    // The page dots show for a moment after the page changed or the pages arrived, then make room.
    function dotsShown() as Boolean {
        var all = pages;
        return all != null && all.size() > 1 && System.getTimer() - _dotsAt < DOTS_MS;
    }

    // The heading while it is current, or null.
    function currentHeading() as Number or Null {
        return isStale() ? null : heading;
    }

    // The same from true north.
    function trueHeading() as Number or Null {
        var magnetic = currentHeading();
        return magnetic == null ? null : (magnetic + variation + 360) % 360;
    }

    // The AIS targets while they are current and the sender has the boat; none otherwise, so old
    // targets never stay on the rim. Only while the watch's own compass turns the ring: a dot is there
    // to point at the ship, and on a ring that stands still it would point somewhere else.
    function currentTargets() as Array<[Number, Number]> {
        var points = ringMode == RING_WATCH && watchHeading != null;
        return (!points || isStale() || status != 0) ? [] as Array<[Number, Number]> : targets;
    }

    private function applyTarget(angle as Number or Null) as Void {
        if (angle != null && (angle < 1 || angle > 179)) {
            angle = null;
        }
        var old = targetAngle;
        if (angle != null && old != null && (angle - old).abs() > TARGET_JUMP && _targetJumps < TARGET_JUMP_VALUES - 1) {
            _targetJumps++;
            return;
        }
        _targetJumps = 0;
        targetAngle = angle;
    }

    // The polar's target angle while it is current, or null: the dial then has no target lines.
    function currentTargetAngle() as Number or Null {
        return (isStale() || status != 0) ? null : targetAngle;
    }

    // Whether the true wind angle, on either tack, is where the polar wants it.
    function onTarget(trueAngle as Number) as Boolean {
        var target = currentTargetAngle();
        return target != null && (trueAngle.abs() - target).abs() <= ON_TARGET;
    }

    private function normalise(degrees as Number or Null) as Number or Null {
        return (degrees == null) ? null : ((degrees % 360) + 360) % 360;
    }

    function hasConfig() as Boolean {
        return pages != null;
    }

    // Nothing from a boat or the phone since the app opened: the waiting screen.
    function waiting() as Boolean {
        return pages == null && unsupportedVersion == null;
    }

    function valueAt(slot as Number) as String {
        if (slot < values.size()) {
            return values[slot];
        }
        return Protocol.NO_VALUE;
    }

    // Protocol.LEVEL_WARNING or LEVEL_ALARM for a value in such a zone, else 0. Only while the value is current.
    function levelAt(slot as Number) as Number {
        var level = isStale() || status != 0 ? null : _levels.get(slot);
        return level == null ? 0 : level;
    }

    // The boat values for a recording while they are current; none otherwise, which makes a gap in it.
    function currentRecorded() as Dictionary<Number, Float> {
        return isStale() || status != 0 ? {} as Dictionary<Number, Float> : _recorded;
    }

    // What to tell the sender every now and then, and at once when it changes: the watch is here, and whether it records.
    function heartbeat() as String {
        var r = recorder;
        return r != null && r.wantsBoat() ? Protocol.HEARTBEAT_RECORDING : Protocol.HEARTBEAT;
    }

    // Milliseconds since Config or Values last arrived, or null before any Config.
    function ageMs() as Number or Null {
        var heard = lastHeardAt;
        if (heard == null) {
            return null;
        }
        return System.getTimer() - heard;
    }

    function isStale() as Boolean {
        var age = ageMs();
        return age != null && age > STALE_MS;
    }

    function currentPage() as Protocol.Page or Null {
        var all = pages;
        if (all == null || all.size() == 0) {
            return null;
        }
        return all[pageIndex];
    }

    function nextPage() as Boolean {
        var all = pages;
        if (all != null && all.size() > 1) {
            pageIndex = (pageIndex + 1) % all.size();
            _mapAt = null;
            _dotsAt = System.getTimer();
            return true;
        }
        return false;
    }

    function previousPage() as Boolean {
        var all = pages;
        if (all != null && all.size() > 1) {
            pageIndex = (pageIndex + all.size() - 1) % all.size();
            _mapAt = null;
            _dotsAt = System.getTimer();
            return true;
        }
        return false;
    }
}
