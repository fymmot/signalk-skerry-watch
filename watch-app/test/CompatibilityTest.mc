import Toybox.Lang;
import Toybox.Test;

// The watch app and what sends to it are updated apart. See "Compatibility" in docs/watch-protocol.md.

// ---- An older sender: what the first release sends. Never change these strings. ----

// The same as in fixtures/release-0.1.0.json (test/compatibility.test.ts checks it).
const FIRST_CONFIG = "C|3|7|3,AWS,kn,,,,,TWA,;2,SOG,kn,DEPTH,m;5;6,,,,,,,,,,;4,BATTERY,%,VOLTAGE,V,AMPS,A";
const FIRST_VALUES = "V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,KALVHOLMEN,0.8,8 min,62° S@62,128°,-18,80,SANDHAMN,16:04,10.0,4:3:512:388,1,23,35 m,4:120:646,—,86,13.1,-4.2,212,150:3/245:2/20:1,43,6,5:2/22:1";
const FIRST_ROUTE = "R|4|0:900/120:700/300:650/512:400/700:420/1000:300";
const FIRST_TRAIL = "T|4|-300:500/-250:540/-200:560";
const FIRST_GLANCE = "S|7|SOG,5.8 kn;HDG,212°;AWA,38° S";
const FIRST_HISTORY = "G|7|5|1|1|14.2|8.6|60|0/50//100";

(:test)
function readsTheFirstReleasesMessages(logger as Logger) as Boolean {
    var m = new Model();
    m.applyConfig(configOf(FIRST_CONFIG));
    var pages = m.pages as Array<Protocol.Page>;
    Test.assertEqual(pages.size(), 5);
    for (var i = 0; i < pages.size(); i++) {
        Test.assert(pages[i].readable);
    }
    Test.assert(m.applyValues(valuesOf(FIRST_VALUES)));
    Test.assertEqual(m.valueAt(pages[2].first + Protocol.COURSE_NEXT), "KALVHOLMEN");
    Test.assertEqual(m.valueAt(pages[3].first + Protocol.ANCHOR_RADIUS), "35 m");
    Test.assertEqual(m.valueAt(pages[4].first), "86");
    Test.assertEqual(m.heading as Number, 212);
    Test.assertEqual(m.variation, 6);
    Test.assertEqual(m.targets.size(), 3);
    Test.assertEqual(m.targets[0][0], 156);
    Test.assertEqual(m.targetAngle as Number, 43);
    Test.assertEqual((Protocol.parse(FIRST_ROUTE) as Protocol.Route).size(), 6);
    Test.assertEqual((Protocol.parse(FIRST_TRAIL) as Protocol.Trail).size(), 3);
    Test.assertEqual((Protocol.parse(FIRST_GLANCE) as Protocol.Glance).texts[0], "5.8 kn");
    Test.assertEqual((Protocol.parse(FIRST_HISTORY) as Protocol.History).points.size(), 4);
    return true;
}

// ---- A newer sender ----

(:test)
function passesOverFieldsItDoesNotKnow(logger as Logger) as Boolean {
    Test.assertEqual(configOf("C|3|7|1,SOG,kn|new").pages.size(), 1);
    Test.assertEqual(valuesOf("V|7|0|5.8|new").values[0], "5.8");
    Test.assertEqual((Protocol.parse("R|4|0:900:1/120:700:2|new") as Protocol.Route).ys[1], 700);
    Test.assertEqual((Protocol.parse("T|4|0:900|new") as Protocol.Trail).size(), 1);
    Test.assertEqual((Protocol.parse("S|7|SOG,5.8 kn,new|new") as Protocol.Glance).texts[0], "5.8 kn");
    Test.assertEqual((Protocol.parse("G|7|5|1|1|14.2|8.6|60|0/100|new") as Protocol.History).points.size(), 2);
    Test.assertEqual((Protocol.parsePos("4:3:512:388:9") as [Number, Number, Number, Number])[3], 388);
    Test.assertEqual((Protocol.parsePlace("4:120:646:9") as [Number, Number, Number])[2], 646);
    Test.assertEqual(Protocol.parseTargets("150:3:9/245:2").size(), 2);
    Test.assertEqual(Protocol.parseLevels("5:2:9/6:1").size(), 2);
    // A message of another kind.
    Test.assert(Protocol.parse("Z|7|new") == null);
    return true;
}

(:test)
function readsAPageWithMoreEntriesThanItKnows(logger as Logger) as Boolean {
    var m = new Model();
    // A course page with 12 entries, and a two-value page with a third.
    m.applyConfig(configOf("C|3|7|5,,,,,,,,,,,,,,,,,,,,,,,,;2,SOG,kn,DEPTH,m,NEW,x;1,AIR,°C"));
    var pages = m.pages as Array<Protocol.Page>;
    Test.assert(pages[0].readable);
    Test.assertEqual(pages[0].count, 12);
    Test.assert(pages[1].readable);
    Test.assertEqual(pages[1].first, 12);
    Test.assertEqual(pages[1].labels.size(), 2);
    Test.assertEqual(pages[2].first, 15);
    m.applyValues(valuesOf("V|7|0|KALVHOLMEN,0.8,8 min,62° S@62,128°,-18,80,SANDHAMN,16:04,10.0,4:3:512:388,new,5.8,12.4,new,21.5,212"));
    Test.assertEqual(m.valueAt(pages[0].first), "KALVHOLMEN");
    Test.assertEqual(m.valueAt(pages[1].first), "5.8");
    Test.assertEqual(m.valueAt(pages[2].first), "21.5");
    Test.assertEqual(m.heading as Number, 212);
    // With the pairs of the 11 it knows: the same as "5" alone.
    Test.assert(configOf("C|3|7|5,,,,,,,,,,,,,,,,,,,,,,").pages[0].readable);
    return true;
}

(:test)
function aPageItDoesNotKnowSaysSo(logger as Logger) as Boolean {
    var pages = configOf("C|3|7|9,,,,;1,AIR,°C;2,SOG,kn").pages;
    Test.assert(!pages[0].readable);
    Test.assert(pages[0].isNewer());
    Test.assert(pages[1].readable);
    Test.assertEqual(pages[1].first, 2);
    // Broken rather than newer.
    Test.assert(!pages[2].readable);
    Test.assert(!pages[2].isNewer());
    Test.assert(!configOf("C|3|7|5,,").pages[0].isNewer());
    return true;
}

(:test)
function morePagesThanItHoldsLeaveTheHeadingAlone(logger as Logger) as Boolean {
    var m = new Model();
    m.applyConfig(configOf("C|3|7|1,A,;1,B,;1,C,;1,D,;1,E,;1,F,;1,G,;1,H,;2,I,,J,"));
    Test.assertEqual((m.pages as Array<Protocol.Page>).size(), 8);
    // 9 and 10 are the ninth page's, not the heading and the targets.
    m.applyValues(valuesOf("V|7|0|1,2,3,4,5,6,7,8,9,10,212"));
    Test.assertEqual(m.heading as Number, 212);
    Test.assertEqual(m.targets.size(), 0);
    // No pages at all: the heading comes first.
    m.applyConfig(configOf("C|3|8|"));
    m.applyValues(valuesOf("V|8|0|90"));
    Test.assertEqual(m.heading as Number, 90);
    return true;
}

(:test)
function anotherVersionIsKeptToSayWhichSideIsBehind(logger as Logger) as Boolean {
    var m = new Model();
    m.applyConfig(configOf("C|4|new"));
    Test.assertEqual(m.unsupportedVersion as Number, 4);
    Test.assert(!m.waiting());
    m.applyConfig(configOf("C|2|7|1,A,"));
    Test.assertEqual(m.unsupportedVersion as Number, 2);
    m.applyConfig(configOf("C|3|7|1,A,"));
    Test.assert(m.unsupportedVersion == null);
    return true;
}
