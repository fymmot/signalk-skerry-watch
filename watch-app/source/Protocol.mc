import Toybox.Lang;

// Protocol version 3, as described in docs/watch-protocol.md.
// One UTF-8 string per message, fields separated by "|".
// This module only splits strings; it never formats or converts a value.
//
// The plugin and the phone app are updated apart from this app, so it reads what it knows and passes over the rest:
// a message it doesn't know, a field or an entry after the last one it knows, a page of another layout. See
// "Compatibility" in docs/watch-protocol.md before changing what is read here.
module Protocol {

    // The newest version this app reads, which the hello says, and the oldest.
    const VERSION = 3;
    const OLDEST_VERSION = 3;
    const MAX_PAGES = 8;
    // A Route holds at most this many points.
    const MAX_ROUTE_POINTS = 60;

    // A Config: C|version|configId|pages. Pages are empty for a version we can't read.
    // entries is how many entries of Values the pages take, those past MAX_PAGES too.
    class Config {
        var version as Number;
        var configId as Number;
        var pages as Array<Page> = [] as Array<Page>;
        var entries as Number = 0;

        function initialize(v as Number, id as Number) {
            version = v;
            configId = id;
        }

        function supported() as Boolean {
            return version >= OLDEST_VERSION && version <= VERSION;
        }
    }

    // One page of a Config. first is the index of its first slot in Values.
    class Page {
        var layout as Number or Null;
        var labels as Array<String>;
        var units as Array<String>;
        var first as Number;
        var count as Number;
        var readable as Boolean;

        function initialize(l as Number or Null, lb as Array<String>, u as Array<String>, f as Number, c as Number, r as Boolean) {
            layout = l;
            labels = lb;
            units = u;
            first = f;
            count = c;
            readable = r;
        }

        // A layout from a newer sender: this app has to be updated to show it.
        function isNewer() as Boolean {
            return slotsFor(layout) == 0;
        }

        // Whether slot i is drawn as a number. The wind dial's slots without a label aren't.
        function hasNumber(i as Number) as Boolean {
            return i < labels.size() && labels[i].length() > 0;
        }
    }

    // Values: V|configId|status|v,v,v
    class Values {
        var configId as Number;
        var status as Number;
        var values as Array<String>;

        function initialize(id as Number, st as Number, v as Array<String>) {
            configId = id;
            status = st;
            values = v;
        }
    }

    // Route: R|routeId|points, the course page's route for the map. Points are x:y pairs in a 0..1000
    // frame, north up (y grows southward), in the order the boat sails them. "R|0|" means no route.
    // A route whose points can't be read is kept with none, so the map shows "No route" rather
    // than a wrong shape.
    class Route {
        var id as Number;
        var xs as Array<Number>;
        var ys as Array<Number>;

        function initialize(i as Number, x as Array<Number>, y as Array<Number>) {
            id = i;
            xs = x;
            ys = y;
        }

        function size() as Number {
            return xs.size();
        }
    }

    // Trail: T|trailId|points, where the boat has been on the anchor page's map, oldest first. The same shape as a
    // Route, around the anchor: 1000 is the ring.
    class Trail extends Route {
        function initialize(r as Route) {
            Route.initialize(r.id, r.xs, r.ys);
        }
    }

    // Glance: S|configId|label,text;label,text;label,text, the values chosen for the glance, the large one first.
    class Glance {
        var configId as Number;
        var labels as Array<String>;
        var texts as Array<String>;

        function initialize(id as Number, l as Array<String>, t as Array<String>) {
            configId = id;
            labels = l;
            texts = t;
        }
    }

    // The graph for one entry of Values: the answer to historyRequest.
    class History {
        var configId as Number;
        var entry as Number;
        var hours as Number;
        // Drawn as water: a depth.
        var water as Boolean;
        // The highest and lowest value, as text.
        var high as String;
        var low as String;
        // How many minutes back the graph goes.
        var minutes as Number;
        // 0 (lowest) to 100 (highest), evenly spaced up to now; null where there is nothing.
        // Empty: no history.
        var points as Array<Number or Null>;

        function initialize(f as Array<Number>, isWater as Boolean, highText as String, lowText as String, all as Array<Number or Null>) {
            configId = f[0];
            entry = f[1];
            hours = f[2];
            minutes = f[3];
            water = isWater;
            high = highText;
            low = lowText;
            points = all;
        }
    }

    // Em dash: no value. Drawn as it is.
    const NO_VALUE = "—";

    const LAYOUT_ONE = 1;
    const LAYOUT_TWO = 2;
    const LAYOUT_DIAL = 3;   // AWS, AWA, TWS, TWA
    const LAYOUT_THREE = 4;  // large, small left, small right
    const LAYOUT_COURSE = 5; // written "5" alone for COURSE_ENTRIES entries in Values, else as the anchor page
    const LAYOUT_ANCHOR = 6; // with an empty label,unit pair for each of its entries in Values

    // The course page's entries in Values, in order (see "Course page" in docs/watch-protocol.md).
    const COURSE_ENTRIES = 11;
    const COURSE_NEXT = 0;   // next point's name
    const COURSE_DIST = 1;   // distance to it: "0.8" nm, or "1.5@km"
    const COURSE_TTG = 2;    // time to it: "8 min", "1 h 05"
    const COURSE_TURN = 3;   // turn there, "62° S@62"; "—" when no leg follows
    const COURSE_THEN = 4;   // course of the leg after the turn, "128°"
    const COURSE_BRG = 5;    // where the next point lies from the bow, signed degrees
    const COURSE_RING = 6;   // entry 2 as a share of 1 nm, 0..100
    const COURSE_DEST = 7;   // destination's name
    const COURSE_ETA = 8;    // arrival there, "16:04"
    const COURSE_LEFT = 9;   // distance left along the route, as entry 2
    const COURSE_POS = 10;   // routeId:next:x:y, for the map

    // The anchor page's entries in Values, in order (see "Anchor page" in docs/watch-protocol.md). A newer
    // sender may have more after them.
    const ANCHOR_ENTRIES = 5;
    const ANCHOR_STATE = 0;   // one of the four below
    const ANCHOR_DIST = 1;    // distance from the anchor: "23" m, or "75@ft"
    const ANCHOR_RADIUS = 2;  // the alarm radius, "35 m"; "—" when there is no circle
    const ANCHOR_PLACE = 3;   // trailId:x:y, the boat on the map
    const ANCHOR_NOTE = 4;    // what is wrong, "No GPS position"

    const ANCHOR_UP = 0;
    const ANCHOR_HOLDING = 1;
    const ANCHOR_NEAR = 2;    // inside, close to the edge
    const ANCHOR_OUTSIDE = 3;

    // The version of this app, the same as in the plugin's package.json (test/version.test.ts checks it).
    const APP_VERSION = "0.1.0";

    // ---- From the watch ----

    // The hello over Bluetooth, which also says the app's version. Not for the phone link: the phone takes
    // everything after the second | for the model.
    function helloWithVersion(deviceModel as String) as String {
        return hello(deviceModel) + "|" + APP_VERSION;
    }

    function hello(deviceModel as String) as String {
        return "H|" + VERSION.toString() + "|" + deviceModel;
    }

    const HEARTBEAT = "B";
    // While it records, or is about to: a plugin that knows it adds the boat values for that to Values.
    const HEARTBEAT_RECORDING = "B|1";

    // The last `hours` of one entry of Values, please.
    function historyRequest(configId as Number, entry as Number, hours as Number) as String {
        return "G|" + configId.toString() + "|" + entry.toString() + "|" + hours.toString();
    }
    const BYE = "X";

    // ---- To the watch ----

    // Returns a Config, a Values, a Route, a Trail, a History, a Glance, or null for anything else (unknown, truncated or
    // malformed). A Trail is a Route too: ask for it first.
    function parse(message as Object or Null) as Config or Values or Route or Trail or History or Glance or Null {
        if (!(message instanceof String)) {
            return null;
        }
        var text = message as String;
        if (text.length() < 2) {
            return null;
        }
        var head = text.substring(0, 2) as String;
        if (head.equals("C|")) {
            return parseConfig(text);
        }
        if (head.equals("V|")) {
            return parseValues(text);
        }
        if (head.equals("R|")) {
            return parseRoute(text);
        }
        if (head.equals("T|")) {
            var trail = parseRoute(text);
            return trail == null ? null : new Trail(trail);
        }
        if (head.equals("G|")) {
            return parseHistory(text);
        }
        if (head.equals("S|")) {
            return parseGlance(text);
        }
        return null;
    }

    // C|3|configId|pages
    // pages: page;page;...   page: layout,label,unit[,label,unit]
    function parseConfig(text as String) as Config or Null {
        var f = split(text, "|");
        var version = f.size() > 1 ? toInt(f[1]) : null;
        if (version == null) {
            return null;
        }
        var other = new Config(version, 0);
        if (!other.supported()) {
            // Not ours to read, whatever its shape. The caller shows "update" and keeps no pages.
            return other;
        }
        var configId = f.size() >= 4 ? toInt(f[2]) : null;
        if (configId == null) {
            return null;
        }
        var result = new Config(version, configId);

        var pages = [] as Array<Page>;
        if (f[3].length() > 0) {
            var pageTexts = split(f[3], ";");
            var slot = 0;
            var course = false;
            for (var i = 0; i < pageTexts.size(); i++) {
                var page = parsePage(pageTexts[i], slot, course);
                if (page.layout == LAYOUT_COURSE && page.readable) {
                    course = true;
                }
                if (pages.size() < MAX_PAGES) {
                    pages.add(page);
                }
                // A page there is no room for still takes its entries: the heading comes after all of them.
                slot += page.count;
            }
            result.entries = slot;
        }
        result.pages = pages;
        return result;
    }

    // One page, starting at slot firstSlot.
    // A page with too few pairs for its layout, or of a layout we don't know, is kept, marked unreadable,
    // so that the slots of the pages after it still line up. One with more pairs comes from a newer sender: the
    // first ones are those we know.
    // A course page is "5" alone, which means COURSE_ENTRIES entries, or has a pair for each of them. There is at
    // most one, so one after it (courseTaken) still takes its entries but is unreadable.
    function parsePage(text as String, firstSlot as Number, courseTaken as Boolean) as Page {
        var parts = split(text, ",");
        var layout = toInt(parts[0]);
        if (layout == LAYOUT_COURSE && parts.size() == 1) {
            return new Page(layout, [] as Array<String>, [] as Array<String>, firstSlot, COURSE_ENTRIES, !courseTaken);
        }
        var rest = parts.size() - 1;
        var count = rest / 2;
        var expected = slotsFor(layout);
        var labels = [] as Array<String>;
        var units = [] as Array<String>;
        // The course page has no numbers of its own to label.
        for (var i = 0; i < count && i < expected && layout != LAYOUT_COURSE; i++) {
            labels.add(parts[1 + 2 * i]);
            units.add(parts[2 + 2 * i]);
        }
        var readable = (rest % 2 == 0) && expected > 0 && count >= expected && !(layout == LAYOUT_COURSE && courseTaken);
        return new Page(layout, labels, units, firstSlot, count, readable);
    }

    function slotsFor(layout as Number or Null) as Number {
        if (layout == LAYOUT_ONE) {
            return 1;
        }
        if (layout == LAYOUT_TWO) {
            return 2;
        }
        if (layout == LAYOUT_THREE) {
            return 3;
        }
        if (layout == LAYOUT_DIAL) {
            return 4;
        }
        if (layout == LAYOUT_COURSE) {
            return COURSE_ENTRIES;
        }
        if (layout == LAYOUT_ANCHOR) {
            return ANCHOR_ENTRIES;
        }
        return 0;
    }

    // V|configId|status|v,v,v
    function parseValues(text as String) as Values or Null {
        var f = split(text, "|");
        if (f.size() < 4) {
            return null;
        }
        var configId = toInt(f[1]);
        var status = toInt(f[2]);
        if (configId == null || status == null) {
            return null;
        }
        return new Values(configId, status, split(f[3], ","));
    }

    // R|routeId|points   points: x:y/x:y/...
    function parseRoute(text as String) as Route or Null {
        var f = split(text, "|");
        if (f.size() < 3) {
            return null;
        }
        var id = toInt(f[1]);
        if (id == null) {
            return null;
        }
        var xs = [] as Array<Number>;
        var ys = [] as Array<Number>;
        if (id == 0 || f[2].length() == 0) {
            return new Route(id, xs, ys);
        }
        var parts = split(f[2], "/");
        if (parts.size() > MAX_ROUTE_POINTS) {
            return new Route(id, xs, ys);
        }
        for (var i = 0; i < parts.size(); i++) {
            var pair = split(parts[i], ":");
            var x = pair.size() >= 2 ? toInt(pair[0]) : null;
            var y = pair.size() >= 2 ? toInt(pair[1]) : null;
            if (x == null || y == null) {
                // One broken point would shift every index after it: keep none.
                return new Route(id, [] as Array<Number>, [] as Array<Number>);
            }
            xs.add(x);
            ys.add(y);
        }
        return new Route(id, xs, ys);
    }

    // G|configId|entry|hours|kind|high|low|minutes|points   points: 0/37/100//52/...
    const MAX_HISTORY_POINTS = 60;

    function parseHistory(text as String) as History or Null {
        var f = split(text, "|");
        if (f.size() < 9) {
            return null;
        }
        var numbers = [] as Array<Number>;
        var at = [1, 2, 3, 7];
        for (var i = 0; i < at.size(); i++) {
            var n = toInt(f[at[i]]);
            if (n == null) {
                return null;
            }
            numbers.add(n);
        }
        var points = [] as Array<Number or Null>;
        var parts = f[8].length() == 0 ? [] as Array<String> : split(f[8], "/");
        if (parts.size() == 1 || parts.size() > MAX_HISTORY_POINTS) {
            return null;
        }
        for (var i = 0; i < parts.size(); i++) {
            var p = toInt(parts[i]);
            points.add(p == null || p < 0 || p > 100 ? null : p);
        }
        return new History(numbers, f[4].equals("1"), f[5], f[6], points);
    }

    // The glance has room for this many values.
    const MAX_GLANCE_VALUES = 3;

    function parseGlance(text as String) as Glance or Null {
        var f = split(text, "|");
        var id = f.size() >= 3 ? toInt(f[1]) : null;
        if (id == null) {
            return null;
        }
        var labels = [] as Array<String>;
        var texts = [] as Array<String>;
        var parts = split(f[2], ";");
        for (var i = 0; i < parts.size() && i < MAX_GLANCE_VALUES; i++) {
            var pair = split(parts[i], ",");
            if (pair.size() < 2) {
                return null;
            }
            labels.add(pair[0]);
            texts.add(pair[1]);
        }
        return new Glance(id, labels, texts);
    }

    // The course page's map entry: "4:3:512:388" -> [routeId, next, x, y]; null for "—" or malformed.
    function parsePos(text as String) as [Number, Number, Number, Number] or Null {
        var p = split(text, ":");
        if (p.size() < 4) {
            return null;
        }
        var id = toInt(p[0]);
        var next = toInt(p[1]);
        var x = toInt(p[2]);
        var y = toInt(p[3]);
        if (id == null || next == null || x == null || y == null || next < 0) {
            return null;
        }
        return [id, next, x, y];
    }

    // The boat on the anchor page's map: "4:120:646" -> [trailId, x, y]; null for "—" or malformed.
    function parsePlace(text as String) as [Number, Number, Number] or Null {
        var p = split(text, ":");
        if (p.size() < 3) {
            return null;
        }
        var id = toInt(p[0]);
        var x = toInt(p[1]);
        var y = toInt(p[2]);
        return id == null || x == null || y == null ? null : [id, x, y];
    }

    // "38° S@38" -> ["38° S", 38]; "12° P@-12" -> ["12° P", -12]; "—" -> ["—", null]
    function splitAngle(text as String) as [String, Number or Null] {
        var at = text.find("@");
        if (at == null) {
            return [text, null];
        }
        return [text.substring(0, at) as String, toInt(text.substring(at + 1, text.length()))];
    }

    // A course distance: "0.8" is nautical miles, "1.5@km" another unit. Returns the number and the unit,
    // null for nautical miles. The same for the anchor page, where a number alone is metres.
    function splitDistance(text as String) as [String, String or Null] {
        var at = text.find("@");
        if (at == null) {
            return [text, null];
        }
        return [text.substring(0, at) as String, text.substring(at + 1, text.length()) as String];
    }

    // AIS targets for the compass ring: "150:3/245:2/20:1" -> [[150, 3], [245, 2], [20, 1]].
    // Bearing in whole degrees (magnetic, from the boat), level 1 nearby, 2 approaching, 3 danger.
    // "—", empty or malformed entries give nothing; at most MAX_TARGETS are kept.
    const MAX_TARGETS = 5;

    function parseTargets(text as String) as Array<[Number, Number]> {
        var out = [] as Array<[Number, Number]>;
        if (text.length() == 0 || text.equals(NO_VALUE)) {
            return out;
        }
        var parts = split(text, "/");
        for (var i = 0; i < parts.size() && out.size() < MAX_TARGETS; i++) {
            var pair = split(parts[i], ":");
            if (pair.size() < 2) {
                continue;
            }
            var bearing = toInt(pair[0]);
            var level = toInt(pair[1]);
            if (bearing == null || level == null || level < 1 || level > 3) {
                continue;
            }
            out.add([((bearing % 360) + 360) % 360, level]);
        }
        return out;
    }

    // The values in a zone someone has set on the server: "5:2/6:1" -> {5 => 2, 6 => 1}. The entry in Values, then
    // 1 for a warning or 2 for an alarm. "—", empty or malformed entries give nothing.
    const LEVEL_WARNING = 1;
    const LEVEL_ALARM = 2;

    function parseLevels(text as String) as Dictionary<Number, Number> {
        var out = {} as Dictionary<Number, Number>;
        if (text.length() == 0 || text.equals(NO_VALUE)) {
            return out;
        }
        var parts = split(text, "/");
        for (var i = 0; i < parts.size(); i++) {
            var pair = split(parts[i], ":");
            var entry = pair.size() >= 2 ? toInt(pair[0]) : null;
            var level = pair.size() >= 2 ? toInt(pair[1]) : null;
            if (entry != null && (level == LEVEL_WARNING || level == LEVEL_ALARM)) {
                out.put(entry, level as Number);
            }
        }
        return out;
    }

    // The boat values for a recording: "1:5.8/2:10.9/6:12.4" -> {1 => 5.8, 2 => 10.9, 6 => 12.4}, by SailFields' numbers.
    // "—", empty or malformed entries give nothing.
    function parseRecorded(text as String) as Dictionary<Number, Float> {
        var out = {} as Dictionary<Number, Float>;
        if (text.length() == 0 || text.equals(NO_VALUE)) {
            return out;
        }
        var parts = split(text, "/");
        for (var i = 0; i < parts.size(); i++) {
            var pair = split(parts[i], ":");
            var id = pair.size() >= 2 ? toInt(pair[0]) : null;
            var value = pair.size() >= 2 ? toFloat(pair[1]) : null;
            if (id != null && value != null) {
                out.put(id, value);
            }
        }
        return out;
    }

    // Splits on a one-character separator. Keeps empty fields, the trailing one too:
    // split("AWA,", ",") -> ["AWA", ""].
    function split(text as String, sep as String) as Array<String> {
        var parts = [] as Array<String>;
        var rest = text;
        var at = rest.find(sep);
        while (at != null) {
            parts.add(rest.substring(0, at) as String);
            rest = rest.substring(at + 1, rest.length()) as String;
            at = rest.find(sep);
        }
        parts.add(rest);
        return parts;
    }

    // The number a value starts with ("12.4", "-4.2", "38° S" -> 38.0), or null for "—" and text.
    function toFloat(text as String) as Float or Null {
        var chars = text.toCharArray();
        var n = 0;
        var digits = 0;
        for (var i = 0; i < chars.size(); i++) {
            var c = chars[i].toNumber();
            if (c >= 48 && c <= 57) {
                digits++;
            } else if (!(c == 46 || (c == 45 && i == 0))) {
                break;
            }
            n = i + 1;
        }
        if (digits == 0) {
            return null;
        }
        return (text.substring(0, n) as String).toFloat();
    }

    // Whole number or null. Accepts a leading "-". Rejects "", "7a", "1.5".
    function toInt(text as String or Null) as Number or Null {
        if (text == null || text.length() == 0 || text.length() > 9) {
            return null;
        }
        var chars = text.toCharArray();
        var start = (chars[0] == '-') ? 1 : 0;
        if (start == chars.size()) {
            return null;
        }
        for (var i = start; i < chars.size(); i++) {
            var c = chars[i].toNumber();
            if (c < 48 || c > 57) {
                return null;
            }
        }
        return text.toNumber();
    }
}
