import Toybox.Lang;
import Toybox.System;
import Toybox.Test;

// Recording a sail: the boat values for it, and when the watch asks for them.

(:test)
function readsTheRecordedValues(logger as Logger) as Boolean {
    var r = Protocol.parseRecorded("1:5.8/2:10.9/6:12.4");
    Test.assertEqual(r.size(), 3);
    Test.assert(((r[1] as Float) - 5.8).abs() < 0.001);
    Test.assert(((r[6] as Float) - 12.4).abs() < 0.001);
    Test.assertEqual(Protocol.parseRecorded("—").size(), 0);
    Test.assertEqual(Protocol.parseRecorded("").size(), 0);
    // A newer sender's extra part, and what can't be read.
    Test.assertEqual(Protocol.parseRecorded("1:5.8:9/x:1/2:—/7").size(), 1);
    return true;
}

(:test)
function recordedValuesFollowTheLevels(logger as Logger) as Boolean {
    var m = modelWithExampleConfig();
    m.applyValues(valuesOf("V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,86,13.1,-4.2,212,—,43,6,5:2,1:5.8/6:12.4"));
    Test.assertEqual(m.currentRecorded().size(), 2);
    Test.assertEqual(m.levelAt(5), Protocol.LEVEL_ALARM);
    // The boat is lost: a gap, not the last values.
    m.applyValues(valuesOf("V|7|1|—,—,—,—,—,—,—,—,—,—,—,—,—,—,1:5.8"));
    Test.assertEqual(m.currentRecorded().size(), 0);
    m.applyValues(valuesOf("V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,86,13.1,-4.2,212,—,43,6,—,6:12.4"));
    Test.assertEqual(m.currentRecorded().size(), 1);
    m.applyValues(valuesOf("V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,86,13.1,-4.2,212"));
    Test.assertEqual(m.currentRecorded().size(), 0);
    return true;
}

(:test)
function heartbeatSaysWhetherItRecords(logger as Logger) as Boolean {
    var m = new Model();
    Test.assertEqual(m.heartbeat(), "B");
    var recorder = new SailRecorder();
    m.recorder = recorder;
    Test.assertEqual(m.heartbeat(), "B");
    // From the choice in the menu, so that the values are there when it begins.
    recorder.start();
    Test.assertEqual(m.heartbeat(), "B|1");
    recorder.discard();
    Test.assertEqual(m.heartbeat(), "B");
    return true;
}

(:test)
function demoCannotRecord(logger as Logger) as Boolean {
    Test.assert(new DemoTrip().model.recorder == null);
    return true;
}

(:test)
function recorderWaitsForAPosition(logger as Logger) as Boolean {
    var recorder = new SailRecorder();
    recorder.start();
    recorder.tick({1 => 5.8} as Dictionary<Number, Float>);
    Test.assertEqual(recorder.state, :waiting);
    // Nothing to lose yet: Back closes the app as usual.
    Test.assert(!recorder.holding());
    recorder.close();
    Test.assertEqual(recorder.state, :off);
    Test.assert(recorder.notice == null);
    return true;
}

(:test)
function statsOfTheSail(logger as Logger) as Boolean {
    var s = new SailStats();
    s.add({2 => 10.0, 6 => 12.0} as Dictionary<Number, Float>);
    s.add({} as Dictionary<Number, Float>);
    s.add({2 => 20.0, 6 => 3.4} as Dictionary<Number, Float>);
    s.add({2 => 12.0, 6 => 8.0, 1 => 5.0, 4 => 30.0} as Dictionary<Number, Float>);
    var all = s.summary();
    Test.assertEqual(all.size(), 3);
    Test.assert(((all[12] as Float) - 14.0).abs() < 0.001);
    Test.assertEqual(all[22] as Float, 20.0);
    Test.assert(((all[36] as Float) - 3.4).abs() < 0.001);
    Test.assertEqual((s.shown(SailFields.MOST, SailFields.WIND_KN, "%.0f") as [String, String])[0], "20");
    Test.assertEqual((s.shown(SailFields.LEAST, SailFields.DEPTH_M, "%.1f") as [String, String])[1], "m");
    return true;
}

// An hour of it.
(:test)
function averageHoldsOverAnHour(logger as Logger) as Boolean {
    var s = new SailStats();
    for (var i = 0; i < 3600; i++) {
        s.add({3 => i % 2 == 0 ? 7.9 : 8.1} as Dictionary<Number, Float>);
    }
    Test.assert(((s.summary()[13] as Float) - 8.0).abs() < 0.01);
    return true;
}

(:test)
function everyFieldHasANameAndAUnit(logger as Logger) as Boolean {
    Test.assertEqual(SailFields.nameOf(SailFields.BOAT_SPEED_KN), "Boat speed");
    Test.assertEqual(SailFields.nameOf(SailFields.WIND_MS), "True wind");
    Test.assertEqual(SailFields.nameOf(SailFields.APPARENT_KN), "Apparent wind");
    Test.assertEqual(SailFields.nameOf(SailFields.DEPTH_FT), "Depth");
    Test.assertEqual(SailFields.nameOf(12), "Average wind");
    Test.assertEqual(SailFields.nameOf(23), "Max wind");
    Test.assertEqual(SailFields.nameOf(37), "Least depth");
    Test.assertEqual(SailFields.unitOf(23) as String, "m/s");
    Test.assertEqual(SailFields.unitOf(37) as String, "ft");
    // From a newer plugin.
    Test.assert(SailFields.unitOf(8) == null);
    // "No value" is the one float that isn't equal to itself.
    var none = SailFields.noValue();
    Test.assert(none != none);
    return true;
}

(:test)
function trackKeepsItsShapeAndSize(logger as Logger) as Boolean {
    var t = new SailTrack();
    Test.assert(t.fitted(100, 50) == null);
    // 0.2 degrees north, then as far east as is half of that, 10 m at a time.
    for (var i = 0; i <= 2000; i++) {
        t.add(59.0d + i * 0.0001d, 18.0d);
    }
    for (var i = 1; i <= 2000; i++) {
        t.add(59.2d, 18.0d + i * 0.0001d);
    }
    Test.assert(t.xs.size() <= t.MOST);
    Test.assert(t.xs.size() > t.MOST / 3);
    var p = t.fitted(100, 50) as [Array<Float>, Array<Float>];
    var n = p[0].size() - 1;
    // As high as the frame, from the bottom left to the top right, and about half as wide as it is high.
    Test.assert((p[1][0] - 25).abs() < 0.1);
    Test.assert((p[1][n] + 25).abs() < 0.5);
    Test.assert((p[0][n] - p[0][0] - 25.7).abs() < 0.5);
    return true;
}

(:test)
function trackOfABoatThatLiesStill(logger as Logger) as Boolean {
    var t = new SailTrack();
    for (var i = 0; i < 500; i++) {
        t.add(59.0d + (i % 5) * 0.0001d, 18.0d + (i % 3) * 0.0001d);
    }
    Test.assert(t.fitted(100, 50) == null);
    return true;
}

(:test)
function trackStraightAndOverTheMeridian(logger as Logger) as Boolean {
    var t = new SailTrack();
    t.add(0.0d, 179.99d);
    t.add(0.0d, -179.99d);
    Test.assert((t.xs[1] - 2224).abs() < 2);
    var p = t.fitted(100, 50) as [Array<Float>, Array<Float>];
    Test.assert((p[0][0] + 50).abs() < 0.1);
    Test.assert((p[0][1] - 50).abs() < 0.1);
    Test.assert(p[1][0].abs() < 0.1);
    return true;
}

(:test)
function summaryOfASail(logger as Logger) as Boolean {
    var stats = new SailStats();
    var none = new SailNotice(new SailSummary(120, stats, new SailTrack()));
    // Neither the distance nor a boat value: only the first page.
    Test.assertEqual(none.pageCount(), 1);
    Test.assert(!none.turn());
    stats.metres = 1852.0 * 14.2;
    var sail = new SailSummary(11520, stats, new SailTrack());
    Test.assertEqual(sail.time(), "3 h 12 min");
    Test.assertEqual(new SailSummary(2520, stats, new SailTrack()).time(), "42 min");
    Test.assert(((sail.averageSpeed() as Float) - 4.4375).abs() < 0.01);
    var notice = new SailNotice(sail);
    Test.assert(notice.turn());
    Test.assertEqual(notice.page, 1);
    Test.assert(notice.turn());
    Test.assertEqual(notice.page, 0);
    // The battery ran out before a second had passed.
    Test.assert(new SailSummary(0, stats, new SailTrack()).averageSpeed() == null);
    return true;
}
