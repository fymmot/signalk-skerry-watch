import Toybox.Application;
import Toybox.Lang;
import Toybox.Test;

// The demo's made-up trip.

(:test)
function demoFillsEveryPage(logger as Logger) as Boolean {
    var trip = new DemoTrip();
    var slots = 0;
    var pages = trip.model.pages as Array<Protocol.Page>;
    for (var i = 0; i < pages.size(); i++) {
        slots += pages[i].count;
    }
    // The heading, the ships, the target angle, the variation and the zones come after the last slot.
    Test.assertEqual(trip.valuesAt(0, false).size(), slots + 5);
    Test.assert(trip.model.currentHeading() != null);
    Test.assert(trip.model.route != null && trip.model.trail != null);
    return true;
}

// All of the five minutes, in steps of 5 s.
(:test)
function demoStaysReasonable(logger as Logger) as Boolean {
    var trip = new DemoTrip();
    var warned = 0;
    var near = 0;
    for (var t = 0; t < DemoTrip.LOOP; t += 5) {
        var v = trip.valuesAt(t, false);
        var wind = Protocol.toFloat(v[0]) as Float;
        var angle = Protocol.toInt(Protocol.splitAngle(v[1])[0].substring(0, 2)) as Number;
        var speed = Protocol.toFloat(v[4]) as Float;
        var depth = Protocol.toFloat(v[5]) as Float;
        Test.assertMessage(wind > 8 && wind < 20, t + ": wind " + v[0]);
        Test.assertMessage(angle > 20 && angle < 90, t + ": angle " + v[1]);
        Test.assertMessage(speed > 5 && speed < 8, t + ": speed " + v[4]);
        Test.assertMessage(depth > 2 && depth < 25, t + ": depth " + v[5]);
        // At anchor the boat gets close to the edge, never outside: that would be an alarm.
        Test.assert(!v[21].equals(Protocol.ANCHOR_OUTSIDE.toString()));
        near += v[21].equals(Protocol.ANCHOR_NEAR.toString()) ? 1 : 0;
        if (!v[v.size() - 1].equals(Protocol.NO_VALUE)) {
            warned++;
        }
    }
    logger.debug("warned " + warned + ", near " + near);
    Test.assert(warned > 1 && warned < 10);
    Test.assert(near > 1 && near < 30);
    return true;
}

(:test)
function demoGraphEndsAtTheValueShown(logger as Logger) as Boolean {
    var trip = new DemoTrip();
    var m = trip.model;
    m.nextPage();
    trip.tick();
    m.openGraph(1);
    trip.answerHistory();
    var h = m.currentHistory() as Protocol.History;
    var low = Protocol.toFloat(h.low) as Float;
    var high = Protocol.toFloat(h.high) as Float;
    var last = low + (high - low) * (h.points[h.points.size() - 1] as Number) / 100;
    var shown = Protocol.toFloat(m.valueAt(m.graphEntry as Number)) as Float;
    Test.assertMessage((last - shown).abs() < 0.2, last + " and " + shown);
    return true;
}

(:test)
function demoSavesNothing(logger as Logger) as Boolean {
    var night = Application.Properties.getValue("night");
    var ring = Application.Properties.getValue("compassRing");
    var spans = Application.Storage.getValue("spans");
    var m = new DemoTrip().model;
    m.setNightMode(m.nightMode == m.NIGHT_ON ? m.NIGHT_OFF : m.NIGHT_ON);
    m.setRingMode(m.ringMode == m.RING_OFF ? m.RING_NORTH_UP : m.RING_OFF);
    m.nextPage();
    m.openGraph(1);
    Test.assert(m.changeSpan(1));
    Test.assertEqual(Application.Properties.getValue("night"), night);
    Test.assertEqual(Application.Properties.getValue("compassRing"), ring);
    var after = Application.Storage.getValue("spans");
    Test.assert(after == null ? spans == null : after.toString().equals(spans == null ? "" : spans.toString()));
    return true;
}

(:test)
function onlyWaitingUntilTheBoatIsFound(logger as Logger) as Boolean {
    var m = new Model();
    Test.assert(m.waiting());
    m.applyConfig(configOf("C|3|7|1,SOG,kn"));
    Test.assert(!m.waiting());
    return true;
}
