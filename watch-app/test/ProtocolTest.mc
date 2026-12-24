import Toybox.Lang;
import Toybox.Test;

// Run with: monkeydo bin/test.prg vivoactive4s -t  (see README)
// Vectors are the examples in docs/watch-protocol.md.

// The Config in text; fails the test if it isn't one.
function configOf(text as String) as Protocol.Config {
    var c = Protocol.parse(text);
    Test.assert(c instanceof Protocol.Config);
    return c as Protocol.Config;
}

// The Values in text; fails the test if it isn't one.
function valuesOf(text as String) as Protocol.Values {
    var v = Protocol.parse(text);
    Test.assert(v instanceof Protocol.Values);
    return v as Protocol.Values;
}

(:test)
function splitKeepsEmptyFields(logger as Logger) as Boolean {
    var p = Protocol.split("3,AWS,kn,AWA,", ",");
    Test.assertEqual(p.size(), 5);
    Test.assertEqual(p[4], "");
    Test.assertEqual(Protocol.split("", ",").size(), 1);
    Test.assertEqual(Protocol.split("a||b", "|").size(), 3);
    return true;
}

(:test)
function parsesExampleConfig(logger as Logger) as Boolean {
    var c = configOf("C|3|7|3,AWS,kn,AWA,,TWS,kn,TWA,;2,SOG,kn,DEPTH,m;4,BATTERY,%,VOLTAGE,V,AMPS,A");
    Test.assertEqual(c.version, 3);
    Test.assertEqual(c.configId, 7);
    var pages = c.pages;
    Test.assertEqual(pages.size(), 3);

    Test.assertEqual(pages[0].layout as Number, Protocol.LAYOUT_DIAL);
    Test.assert(pages[0].readable);
    Test.assertEqual(pages[0].labels[1], "AWA");
    Test.assertEqual(pages[0].units[1], "");
    Test.assertEqual(pages[0].first, 0);
    Test.assertEqual(pages[0].count, 4);
    Test.assertEqual(pages[0].labels[3], "TWA");

    Test.assertEqual(pages[1].labels[1], "DEPTH");
    Test.assertEqual(pages[1].units[1], "m");
    Test.assertEqual(pages[1].first, 4);

    Test.assertEqual(pages[2].layout as Number, Protocol.LAYOUT_THREE);
    Test.assert(pages[2].readable);
    Test.assertEqual(pages[2].units[2], "A");
    Test.assertEqual(pages[2].first, 6);
    return true;
}

(:test)
function aDialsNumbersAreThoseWithALabel(logger as Logger) as Boolean {
    var page = configOf("C|3|7|3,AWS,kn,,,,,TWA,").pages[0];
    Test.assert(page.readable);
    Test.assertEqual(page.count, 4);
    Test.assert(page.hasNumber(0));
    Test.assert(!page.hasNumber(1));
    Test.assert(!page.hasNumber(2));
    page = configOf("C|3|7|3,AWS,kn,,,TWS,kn,TWA,").pages[0];
    Test.assert(!page.hasNumber(1));
    Test.assert(page.hasNumber(2));
    return true;
}

(:test)
function parsesConfigWithNoPages(logger as Logger) as Boolean {
    var c = configOf("C|3|8|");
    Test.assertEqual(c.configId, 8);
    Test.assertEqual(c.pages.size(), 0);
    return true;
}

(:test)
function keepsUnreadablePageSoSlotsLineUp(logger as Logger) as Boolean {
    // Page 1 says layout 2 but has one pair; page 2 must still start at slot 1.
    var c = configOf("C|3|9|2,SOG,kn;1,DEPTH,m");
    var pages = c.pages;
    Test.assert(!pages[0].readable);
    Test.assert(pages[1].readable);
    Test.assertEqual(pages[1].first, 1);
    // A dial with only the apparent wind, as version 1 sent it.
    Test.assert(!configOf("C|3|9|3,AWS,kn,AWA,").pages[0].readable);
    // Unknown layout code.
    Test.assert(!configOf("C|3|9|9,A,,B,").pages[0].readable);
    return true;
}

(:test)
function capsPagesAtEight(logger as Logger) as Boolean {
    var c = configOf("C|3|1|1,A,;1,B,;1,C,;1,D,;1,E,;1,F,;1,G,;1,H,;1,I,");
    Test.assertEqual(c.pages.size(), 8);
    return true;
}

(:test)
function reportsOtherVersionWithoutPages(logger as Logger) as Boolean {
    // Whatever shape another version has, its number is enough to say which side to update.
    Test.assertEqual(configOf("C|4|7|whatever|new").version, 4);
    Test.assertEqual(configOf("C|4|other").version, 4);
    var c = configOf("C|4|7|1,A,");
    Test.assertEqual(c.version, 4);
    Test.assert(!c.supported());
    Test.assertEqual(c.pages.size(), 0);
    // Version 2, from a sender that hasn't been updated.
    Test.assertEqual(configOf("C|2|7|1,A,").pages.size(), 0);
    return true;
}

(:test)
function helloSaysVersionThree(logger as Logger) as Boolean {
    Test.assertEqual(Protocol.hello("vivoactive4s"), "H|3|vivoactive4s");
    Test.assertEqual(Protocol.helloWithVersion("vivoactive4s"), "H|3|vivoactive4s|" + Protocol.APP_VERSION);
    return true;
}

(:test)
function parsesExampleValues(logger as Logger) as Boolean {
    var v = valuesOf("V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,86,13.1,-4.2");
    Test.assertEqual(v.configId, 7);
    Test.assertEqual(v.status, 0);
    Test.assertEqual(v.values.size(), 9);
    Test.assertEqual(v.values[1], "38° S@38");
    Test.assertEqual(v.values[3], "52° S@52");
    Test.assertEqual(v.values[7], "13.1");
    return true;
}

(:test)
function parsesNoBoatValues(logger as Logger) as Boolean {
    var v = valuesOf("V|7|1|—,—");
    Test.assertEqual(v.status, 1);
    Test.assertEqual(v.values[0], Protocol.NO_VALUE);
    return true;
}

(:test)
function splitsWindAngle(logger as Logger) as Boolean {
    var a = Protocol.splitAngle("38° S@38");
    Test.assertEqual(a[0], "38° S");
    Test.assertEqual(a[1] as Number, 38);
    a = Protocol.splitAngle("12° P@-12");
    Test.assertEqual(a[0], "12° P");
    Test.assertEqual(a[1] as Number, -12);
    a = Protocol.splitAngle("0°@0");
    Test.assertEqual(a[1] as Number, 0);
    a = Protocol.splitAngle(Protocol.NO_VALUE);
    Test.assertEqual(a[0], Protocol.NO_VALUE);
    Test.assert(a[1] == null);
    return true;
}

(:test)
function ignoresJunk(logger as Logger) as Boolean {
    Test.assert(Protocol.parse("") == null);
    Test.assert(Protocol.parse("B") == null);
    Test.assert(Protocol.parse("H|1|x") == null);
    Test.assert(Protocol.parse("V|7|0") == null);
    Test.assert(Protocol.parse("V|x|0|1") == null);
    Test.assert(Protocol.parse("C|3|7a|") == null);
    Test.assert(Protocol.parse(42) == null);
    return true;
}

(:test)
function modelIgnoresValuesForOtherConfig(logger as Logger) as Boolean {
    var m = new Model();
    m.applyConfig(configOf("C|3|7|2,SOG,kn,DEPTH,m"));
    Test.assert(!m.applyValues(valuesOf("V|6|0|1.0,2.0")));
    Test.assertEqual(m.valueAt(0), Protocol.NO_VALUE);
    Test.assert(m.applyValues(valuesOf("V|7|0|5.8,12.4")));
    Test.assertEqual(m.valueAt(1), "12.4");
    // A new Config drops the old values.
    m.applyConfig(configOf("C|3|8|1,SOG,kn"));
    Test.assertEqual(m.valueAt(0), Protocol.NO_VALUE);
    return true;
}

(:test)
function modelWrapsPages(logger as Logger) as Boolean {
    var m = new Model();
    m.applyConfig(configOf("C|3|7|1,A,;1,B,;1,C,"));
    m.previousPage();
    Test.assertEqual(m.pageIndex, 2);
    m.nextPage();
    Test.assertEqual(m.pageIndex, 0);
    // Fewer pages than the current index: back to the first.
    m.pageIndex = 2;
    m.applyConfig(configOf("C|3|8|1,A,"));
    Test.assertEqual(m.pageIndex, 0);
    return true;
}

(:test)
function readsTheLeadingNumber(logger as Logger) as Boolean {
    Test.assertEqual(Protocol.toFloat("12.4") as Float, 12.4f);
    Test.assertEqual(Protocol.toFloat("-4.2") as Float, -4.2f);
    Test.assertEqual(Protocol.toFloat("38° S") as Float, 38.0f);
    Test.assert(Protocol.toFloat(Protocol.NO_VALUE) == null);
    Test.assert(Protocol.toFloat("ON") == null);
    return true;
}

// ---- The course page (protocol version 3) ----

const COURSE_CONFIG = "C|3|9|2,SOG,kn,DEPTH,m;5";
const COURSE_VALUES = "V|9|0|5.8,12.4,KALVHOLMEN,0.8,8 min,62° S@62,128°,-18,80,SANDHAMN,16:04,10.0,4:3:512:388,212";
const COURSE_ROUTE = "R|4|0:900/120:700/300:650/512:400/700:420/1000:300";

(:test)
function parsesCoursePage(logger as Logger) as Boolean {
    var pages = configOf(COURSE_CONFIG).pages;
    Test.assertEqual(pages.size(), 2);
    Test.assertEqual(pages[1].layout as Number, Protocol.LAYOUT_COURSE);
    Test.assert(pages[1].readable);
    Test.assertEqual(pages[1].first, 2);
    Test.assertEqual(pages[1].count, 11);
    Test.assertEqual(pages[1].labels.size(), 0);
    return true;
}

(:test)
function coursePageTakesElevenEntries(logger as Logger) as Boolean {
    // Pages after a course page start 11 entries on.
    var pages = configOf("C|3|9|5;1,SOG,kn").pages;
    Test.assertEqual(pages[0].count, 11);
    Test.assertEqual(pages[1].first, 11);
    Test.assert(pages[1].readable);
    return true;
}

(:test)
function onlyOneCoursePage(logger as Logger) as Boolean {
    var pages = configOf("C|3|9|5;5;1,SOG,kn").pages;
    Test.assert(pages[0].readable);
    // The second still takes its entries, so the slots after it line up.
    Test.assert(!pages[1].readable);
    Test.assertEqual(pages[1].count, 11);
    Test.assertEqual(pages[2].first, 22);
    // One with too few pairs is unreadable.
    Test.assert(!configOf("C|3|9|5,DTW,nm").pages[0].readable);
    return true;
}

(:test)
function parsesCourseValues(logger as Logger) as Boolean {
    var m = new Model();
    m.applyConfig(configOf(COURSE_CONFIG));
    Test.assert(m.applyValues(valuesOf(COURSE_VALUES)));
    var first = (m.pages as Array<Protocol.Page>)[1].first;
    Test.assertEqual(m.valueAt(first + Protocol.COURSE_NEXT), "KALVHOLMEN");
    Test.assertEqual(m.valueAt(first + Protocol.COURSE_DIST), "0.8");
    Test.assertEqual(m.valueAt(first + Protocol.COURSE_TTG), "8 min");
    var turn = Protocol.splitAngle(m.valueAt(first + Protocol.COURSE_TURN));
    Test.assertEqual(turn[0], "62° S");
    Test.assertEqual(turn[1] as Number, 62);
    Test.assertEqual(m.valueAt(first + Protocol.COURSE_THEN), "128°");
    Test.assertEqual(Protocol.toInt(m.valueAt(first + Protocol.COURSE_BRG)) as Number, -18);
    Test.assertEqual(Protocol.toInt(m.valueAt(first + Protocol.COURSE_RING)) as Number, 80);
    Test.assertEqual(m.valueAt(first + Protocol.COURSE_DEST), "SANDHAMN");
    Test.assertEqual(m.valueAt(first + Protocol.COURSE_ETA), "16:04");
    Test.assertEqual(m.valueAt(first + Protocol.COURSE_LEFT), "10.0");
    var pos = Protocol.parsePos(m.valueAt(first + Protocol.COURSE_POS)) as [Number, Number, Number, Number];
    Test.assertEqual(pos[0], 4);
    Test.assertEqual(pos[1], 3);
    Test.assertEqual(pos[2], 512);
    Test.assertEqual(pos[3], 388);
    // The heading still comes after every page's entries.
    Test.assertEqual(m.currentHeading() as Number, 212);
    return true;
}

(:test)
function parsesPos(logger as Logger) as Boolean {
    // The boat may be outside the frame.
    var pos = Protocol.parsePos("7:0:-40:1020") as [Number, Number, Number, Number];
    Test.assertEqual(pos[2], -40);
    Test.assertEqual(pos[3], 1020);
    Test.assert(Protocol.parsePos(Protocol.NO_VALUE) == null);
    Test.assert(Protocol.parsePos("4:3:512") == null);
    Test.assert(Protocol.parsePos("4:-1:5:5") == null);
    Test.assert(Protocol.parsePos("4:x:5:5") == null);
    return true;
}

(:test)
function parsesRoute(logger as Logger) as Boolean {
    var r = Protocol.parse(COURSE_ROUTE);
    Test.assert(r instanceof Protocol.Route);
    var route = r as Protocol.Route;
    Test.assertEqual(route.id, 4);
    Test.assertEqual(route.size(), 6);
    Test.assertEqual(route.xs[0], 0);
    Test.assertEqual(route.ys[0], 900);
    Test.assertEqual(route.xs[3], 512);
    Test.assertEqual(route.ys[3], 400);
    Test.assertEqual(route.xs[5], 1000);
    Test.assertEqual(route.ys[5], 300);
    return true;
}

(:test)
function parsesNoRoute(logger as Logger) as Boolean {
    var route = Protocol.parse("R|0|") as Protocol.Route;
    Test.assertEqual(route.id, 0);
    Test.assertEqual(route.size(), 0);
    return true;
}

(:test)
function brokenRoutesHaveNoPoints(logger as Logger) as Boolean {
    // A broken point would shift every index after it.
    Test.assertEqual((Protocol.parse("R|4|0:900/120/300:650") as Protocol.Route).size(), 0);
    Test.assertEqual((Protocol.parse("R|4|0:900/a:1") as Protocol.Route).size(), 0);
    Test.assert(Protocol.parse("R|x|0:900") == null);
    Test.assert(Protocol.parse("R|4") == null);
    // More than 60 points.
    var many = "R|5|";
    for (var i = 0; i < 61; i++) {
        many += (i > 0 ? "/" : "") + i.toString() + ":0";
    }
    Test.assertEqual((Protocol.parse(many) as Protocol.Route).size(), 0);
    return true;
}

(:test)
function courseDistanceCarriesItsUnit(logger as Test.Logger) as Boolean {
    var d = Protocol.splitDistance("0.8");
    Test.assertEqual(d[0], "0.8");
    Test.assert(d[1] == null);
    d = Protocol.splitDistance("1.5@km");
    Test.assertEqual(d[0], "1.5");
    Test.assertEqual(d[1] as String, "km");
    return true;
}

(:test)
function newUnitsDropTheOldValues(logger as Test.Logger) as Boolean {
    var m = new Model();
    m.applyConfig(Protocol.parse("C|3|7|1,AIR,°C") as Protocol.Config);
    m.applyValues(Protocol.parse("V|7|0|20.0") as Protocol.Values);
    m.applyConfig(Protocol.parse("C|3|7|1,AIR,°C") as Protocol.Config);
    Test.assertEqual(m.values.size(), 1);
    m.applyConfig(Protocol.parse("C|3|7|1,AIR,°F") as Protocol.Config);
    Test.assertEqual(m.values.size(), 0);
    return true;
}

// ---- The anchor page ----

const ANCHOR_CONFIG = "C|3|9|6,,,,,,,,,,;1,SOG,kn";

(:test)
function parsesAnchorPage(logger as Logger) as Boolean {
    var pages = configOf(ANCHOR_CONFIG).pages;
    Test.assertEqual(pages[0].layout as Number, Protocol.LAYOUT_ANCHOR);
    Test.assert(pages[0].readable);
    Test.assertEqual(pages[0].count, 5);
    Test.assertEqual(pages[1].first, 5);
    // A newer sender may have more to say; what comes after the page still lines up.
    pages = configOf("C|3|9|6,,,,,,,,,,,,;1,SOG,kn").pages;
    Test.assert(pages[0].readable);
    Test.assertEqual(pages[1].first, 6);
    // Too few entries, or none.
    Test.assert(!configOf("C|3|9|6,,,,").pages[0].readable);
    Test.assert(!configOf("C|3|9|6").pages[0].readable);
    return true;
}

(:test)
function parsesAnchorPlace(logger as Logger) as Boolean {
    var place = Protocol.parsePlace("4:-120:646") as [Number, Number, Number];
    Test.assertEqual(place[0], 4);
    Test.assertEqual(place[1], -120);
    Test.assertEqual(place[2], 646);
    Test.assert(Protocol.parsePlace(Protocol.NO_VALUE) == null);
    Test.assert(Protocol.parsePlace("4:x:646") == null);
    Test.assert(Protocol.parsePlace("4:120") == null);
    return true;
}

(:test)
function parsesTrail(logger as Logger) as Boolean {
    var trail = Protocol.parse("T|4|-300:500/-250:540/-200:560");
    Test.assert(trail instanceof Protocol.Trail);
    Test.assertEqual((trail as Protocol.Trail).id, 4);
    Test.assertEqual((trail as Protocol.Trail).size(), 3);
    Test.assertEqual((trail as Protocol.Trail).xs[0], -300);
    Test.assertEqual((Protocol.parse("T|0|") as Protocol.Trail).size(), 0);
    Test.assert(!(Protocol.parse(COURSE_ROUTE) instanceof Protocol.Trail));
    return true;
}
