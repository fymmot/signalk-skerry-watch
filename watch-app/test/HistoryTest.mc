import Toybox.Application;
import Toybox.Communications;
import Toybox.Lang;
import Toybox.Test;

// The graph after a tap on a value.

function historyModel() as Model {
    Application.Storage.deleteValue("spans");
    var m = modelWithExampleConfig();
    m.applyValues(valuesOf("V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,86,13.1,-4.2"));
    m.canAskHistory = true;
    m.pageIndex = 1;
    return m;
}

function historyOf(text as String) as Protocol.History {
    var h = Protocol.parse(text);
    Test.assert(h instanceof Protocol.History);
    return h as Protocol.History;
}

(:test)
function historyParses(logger as Logger) as Boolean {
    var h = historyOf("G|7|5|6|1|14.2|8.6|360|0/37//100/52");
    Test.assertEqual(h.entry, 5);
    Test.assertEqual(h.hours, 6);
    Test.assert(h.water);
    Test.assertEqual(h.high, "14.2");
    Test.assertEqual(h.low, "8.6");
    Test.assertEqual(h.minutes, 360);
    Test.assertEqual(h.points.size(), 5);
    Test.assert(h.points[2] == null);
    Test.assertEqual(h.points[3] as Number, 100);
    Test.assertEqual(historyOf("G|7|5|6|0|—|—|0|").points.size(), 0);
    Test.assert(Protocol.parse("G|7|5|6|1|14.2|8.6|360") == null);
    Test.assert(Protocol.parse("G|7|x|6|1|14.2|8.6|360|0/1") == null);
    return true;
}

(:test)
function aTapAsksForTheHistoryOnce(logger as Logger) as Boolean {
    var m = historyModel();
    Test.assert(m.historyRequest() == null);
    Test.assert(m.openGraph(1));
    Test.assertEqual(m.historyRequest() as String, "G|7|5|1");
    m.historyAsked();
    Test.assert(m.historyRequest() == null);
    Test.assert(!m.historyMissing());
    // An answer for another value, or another span, isn't ours.
    m.applyHistory(historyOf("G|7|4|1|0|6.1|4.1|60|0/100"));
    m.applyHistory(historyOf("G|7|5|6|1|6.1|4.1|60|0/100"));
    Test.assert(m.currentHistory() == null);
    m.applyHistory(historyOf("G|7|5|1|1|14.2|8.6|60|0/100"));
    Test.assert(m.currentHistory() != null);
    m.applyHistory(historyOf("G|7|5|1|1|—|—|0|"));
    Test.assert(m.historyMissing());
    m.closeGraph();
    Test.assert(!m.graphOpen());
    return true;
}

(:test)
function theSpanIsRememberedForEachValue(logger as Logger) as Boolean {
    var m = historyModel();
    m.openGraph(1);
    Test.assert(!m.changeSpan(-1));
    Test.assert(m.changeSpan(1));
    Test.assertEqual(m.historyRequest() as String, "G|7|5|6");
    Test.assert(m.changeSpan(1));
    Test.assert(!m.changeSpan(1));
    Test.assertEqual(m.graphHours, 24);
    m.closeGraph();
    m.openGraph(0);
    Test.assertEqual(m.graphHours, 1);
    m.openGraph(1);
    Test.assertEqual(m.graphHours, 24);
    Application.Storage.deleteValue("spans");
    return true;
}

(:test)
function noGraphForAnglesOrWithoutALink(logger as Logger) as Boolean {
    var m = historyModel();
    m.pageIndex = 0;
    Test.assert(!m.openGraph(1));
    m.pageIndex = 1;
    m.canAskHistory = false;
    Test.assert(!m.openGraph(1));
    return true;
}

(:test)
function thePhoneCanBeAskedOnceItHasAnswered(logger as Logger) as Boolean {
    var m = historyModel();
    var link = new WatchLink(m, "test");
    Test.assert(!link.canAskHistory());
    var msg = new Communications.PhoneAppMessage();
    msg.data = "V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,86,13.1,-4.2";
    link.onPhoneMessage(msg);
    Test.assert(link.canAskHistory());
    m.openGraph(1);
    msg.data = "G|7|5|1|1|14.2|8.6|60|0/100";
    link.onPhoneMessage(msg);
    Test.assert(m.currentHistory() != null);
    // Bluetooth takes over, and answers instead.
    link.setPaused(true);
    Test.assert(!link.canAskHistory());
    link.setPaused(false);
    Test.assert(!link.canAskHistory());
    return true;
}

(:test)
function newPagesCloseTheGraph(logger as Logger) as Boolean {
    var m = historyModel();
    m.openGraph(1);
    m.applyConfig(configOf("C|3|8|1,SOG,kn"));
    Test.assert(!m.graphOpen());
    return true;
}

(:test)
function aTapFindsTheValue(logger as Logger) as Boolean {
    Test.assertEqual(Taps.valueAt(Protocol.LAYOUT_ONE, 200, 200, 218, 218) as Number, 0);
    Test.assertEqual(Taps.valueAt(Protocol.LAYOUT_TWO, 100, 100, 218, 218) as Number, 0);
    Test.assertEqual(Taps.valueAt(Protocol.LAYOUT_TWO, 100, 120, 218, 218) as Number, 1);
    Test.assertEqual(Taps.valueAt(Protocol.LAYOUT_THREE, 300, 190, 390, 390) as Number, 0);
    Test.assertEqual(Taps.valueAt(Protocol.LAYOUT_THREE, 100, 300, 390, 390) as Number, 1);
    Test.assertEqual(Taps.valueAt(Protocol.LAYOUT_THREE, 300, 300, 390, 390) as Number, 2);
    Test.assert(Taps.valueAt(Protocol.LAYOUT_DIAL, 100, 100, 218, 218) == null);
    Test.assert(Taps.valueAt(Protocol.LAYOUT_COURSE, 100, 100, 218, 218) == null);
    return true;
}

// Watches without a touch screen: the upper button goes through the values, past those without a graph.
(:test)
function theButtonGoesThroughTheGraphs(logger as Logger) as Boolean {
    var m = historyModel();
    var page = m.currentPage() as Protocol.Page;
    var opened = [] as Array<Number>;
    var more = m.openGraphFrom(0);
    while (more && opened.size() < 5) {
        opened.add((m.graphEntry as Number) - page.first);
        m.nextGraph();
        more = m.graphOpen();
    }
    var expected = [] as Array<Number>;
    for (var i = 0; i < page.labels.size(); i++) {
        if (m.valueAt(page.first + i).find("°") == null) {
            expected.add(i);
        }
    }
    Test.assert(expected.size() > 1);
    Test.assertEqual(opened.toString(), expected.toString());
    Test.assert(!m.graphOpen());
    return true;
}
