import Toybox.Lang;
import Toybox.System;
import Toybox.Test;

// The heading for the compass ring: one entry after the last slot of the last page.

function modelWithExampleConfig() as Model {
    var m = new Model();
    m.applyConfig(configOf("C|3|7|3,AWS,kn,AWA,,TWS,kn,TWA,;2,SOG,kn,DEPTH,m;4,BATTERY,%,VOLTAGE,V,AMPS,A"));
    return m;
}

(:test)
function headingFollowsTheLastSlot(logger as Logger) as Boolean {
    var m = modelWithExampleConfig();
    Test.assert(m.applyValues(valuesOf("V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,86,13.1,-4.2,212")));
    Test.assertEqual(m.currentHeading() as Number, 212);
    // The slots are unchanged by it.
    Test.assertEqual(m.valueAt(7), "13.1");
    return true;
}

(:test)
function noHeadingFromASenderWithoutIt(logger as Logger) as Boolean {
    var m = modelWithExampleConfig();
    m.applyValues(valuesOf("V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,86,13.1,-4.2,212"));
    m.applyValues(valuesOf("V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,86,13.1,-4.2"));
    Test.assert(m.currentHeading() == null);
    return true;
}

(:test)
function aDashedHeadingIsNone(logger as Logger) as Boolean {
    var m = modelWithExampleConfig();
    m.applyValues(valuesOf("V|7|1|—,—,—,—,—,—,—,—,—,—"));
    Test.assert(m.currentHeading() == null);
    return true;
}

(:test)
function headingWithNoPages(logger as Logger) as Boolean {
    var m = new Model();
    m.applyConfig(configOf("C|3|8|"));
    m.applyValues(valuesOf("V|8|0|90"));
    Test.assertEqual(m.currentHeading() as Number, 90);
    return true;
}

// AIS targets for the compass ring: the entry after the heading. Shown only while the watch's compass
// turns the ring.

function modelWithWatchCompass() as Model {
    var m = modelWithExampleConfig();
    m.ringMode = m.RING_WATCH;
    m.watchHeading = 180;
    return m;
}

(:test)
function targetsFollowTheHeading(logger as Logger) as Boolean {
    var m = modelWithWatchCompass();
    m.applyValues(valuesOf("V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,86,13.1,-4.2,212,150:3/245:2/20:1"));
    var t = m.currentTargets();
    Test.assertEqual(t.size(), 3);
    Test.assertEqual(t[0][0], 150);
    Test.assertEqual(t[0][1], 3);
    Test.assertEqual(t[2][1], 1);
    Test.assertEqual(m.currentHeading() as Number, 212);
    return true;
}

(:test)
function noTargetsWithoutTheBoat(logger as Logger) as Boolean {
    var m = modelWithWatchCompass();
    m.applyValues(valuesOf("V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,86,13.1,-4.2,212,150:3"));
    m.applyValues(valuesOf("V|7|1|—,—,—,—,—,—,—,—,—,—,150:3"));
    Test.assertEqual(m.currentTargets().size(), 0);
    m.applyValues(valuesOf("V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,86,13.1,-4.2,212"));
    Test.assertEqual(m.currentTargets().size(), 0);
    return true;
}

(:test)
function targetsOnlyWithTheWatchCompass(logger as Logger) as Boolean {
    var m = modelWithWatchCompass();
    m.applyValues(valuesOf("V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,86,13.1,-4.2,212,150:3"));
    Test.assertEqual(m.currentTargets().size(), 1);
    // No compass reading: the ring falls back to north up.
    m.watchHeading = null;
    Test.assertEqual(m.currentTargets().size(), 0);
    m.watchHeading = 180;
    m.ringMode = m.RING_NORTH_UP;
    Test.assertEqual(m.currentTargets().size(), 0);
    m.ringMode = m.RING_OFF;
    Test.assertEqual(m.currentTargets().size(), 0);
    return true;
}

(:test)
function targetListsThatAreDashedOrBroken(logger as Logger) as Boolean {
    Test.assertEqual(Protocol.parseTargets("—").size(), 0);
    Test.assertEqual(Protocol.parseTargets("").size(), 0);
    var t = Protocol.parseTargets("10:1/x:2/20/30:9/400:2/-10:3/1:1/2:1/3:1/4:1");
    // Skips the broken ones, wraps the bearings, keeps five.
    Test.assertEqual(t.size(), 5);
    Test.assertEqual(t[1][0], 40);
    Test.assertEqual(t[2][0], 350);
    return true;
}

// The magnetic variation: the entry after the target angle. The watch's compass and the map have true north.

(:test)
function variationTurnsTheHeadingAndTheTargets(logger as Logger) as Boolean {
    var m = modelWithWatchCompass();
    m.applyValues(valuesOf("V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,86,13.1,-4.2,357,150:3/358:1,—,6"));
    Test.assertEqual(m.currentHeading() as Number, 357);
    Test.assertEqual(m.trueHeading() as Number, 3);
    Test.assertEqual(m.currentTargets()[0][0], 156);
    Test.assertEqual(m.currentTargets()[1][0], 4);
    Test.assert(m.currentTargetAngle() == null);
    // Westerly, past north.
    m.applyValues(valuesOf("V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,86,13.1,-4.2,5,3:2,43,-12"));
    Test.assertEqual(m.trueHeading() as Number, 353);
    Test.assertEqual(m.currentTargets()[0][0], 351);
    return true;
}

(:test)
function noVariationFromASenderWithoutIt(logger as Logger) as Boolean {
    var m = modelWithWatchCompass();
    m.applyValues(valuesOf("V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,86,13.1,-4.2,357,150:3,43,6"));
    m.applyValues(valuesOf("V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,86,13.1,-4.2,357,150:3,43"));
    Test.assertEqual(m.trueHeading() as Number, 357);
    Test.assertEqual(m.currentTargets()[0][0], 150);
    return true;
}

// The course page's route and map.

(:test)
function modelKeepsTheLatestRoute(logger as Logger) as Boolean {
    var m = new Model();
    m.applyConfig(configOf(COURSE_CONFIG));
    m.applyRoute(Protocol.parse(COURSE_ROUTE) as Protocol.Route);
    Test.assertEqual((m.route as Protocol.Route).id, 4);
    // A new Config keeps it: the sender sends a Route after each Config anyway.
    m.applyConfig(configOf("C|3|10|5"));
    Test.assertEqual((m.route as Protocol.Route).size(), 6);
    m.applyRoute(Protocol.parse("R|0|") as Protocol.Route);
    Test.assertEqual((m.route as Protocol.Route).size(), 0);
    return true;
}

(:test)
function mapTogglesAndClosesOnPageChange(logger as Logger) as Boolean {
    var m = new Model();
    m.applyConfig(configOf(COURSE_CONFIG));
    Test.assert(!m.mapOpen());
    m.toggleMap();
    Test.assert(m.mapOpen());
    m.toggleMap();
    Test.assert(!m.mapOpen());
    m.toggleMap();
    m.nextPage();
    Test.assert(!m.mapOpen());
    return true;
}

// The course page: moving away from the next point.

function applyCourse(m as Model, point as String, far as String, time as String) as Void {
    m.applyValues(valuesOf("V|9|0|5.8,12.4," + point + "," + far + "," + time + ",62° S@62,128°,-118,80,SANDHAMN,—,10.0,4:3:512:388,212"));
}

// As if the boat last closed on the point so long ago.
function waitedAway(m as Model) as Void {
    m.leavingAt = System.getTimer() - m.AWAY_MS;
}

(:test)
function movingAwayTakesTimeAndDistance(logger as Logger) as Boolean {
    var m = new Model();
    m.applyConfig(configOf(COURSE_CONFIG));
    applyCourse(m, "KALVHOLMEN", "0.4", "5 min");
    Test.assert(m.leavingAt == null);
    applyCourse(m, "KALVHOLMEN", "0.4", "—");
    applyCourse(m, "KALVHOLMEN", "0.5", "—");
    // Farther, but not for long: a tack, or a skerry passed on its other side.
    Test.assert(!m.movingAway());
    waitedAway(m);
    Test.assert(m.movingAway());
    // Closing again: the turn is back at once.
    applyCourse(m, "KALVHOLMEN", "0.5", "6 min");
    Test.assert(!m.movingAway());
    return true;
}

(:test)
function lyingStillIsNotMovingAway(logger as Logger) as Boolean {
    var m = new Model();
    m.applyConfig(configOf(COURSE_CONFIG));
    applyCourse(m, "KALVHOLMEN", "0.4", "—");
    waitedAway(m);
    applyCourse(m, "KALVHOLMEN", "0.4", "—");
    Test.assert(!m.movingAway());
    // Nearer without a time: the wait starts over from there.
    applyCourse(m, "KALVHOLMEN", "0.3", "—");
    applyCourse(m, "KALVHOLMEN", "0.4", "—");
    Test.assert(!m.movingAway());
    return true;
}

(:test)
function movingAwayStartsOverAtTheNextPoint(logger as Logger) as Boolean {
    var m = new Model();
    m.applyConfig(configOf(COURSE_CONFIG));
    applyCourse(m, "KALVHOLMEN", "0.4", "—");
    waitedAway(m);
    applyCourse(m, "KALVHOLMEN", "0.5", "—");
    Test.assert(m.movingAway());
    applyCourse(m, "GRINDA", "1.9", "—");
    Test.assert(!m.movingAway());
    // No boat, or no course: nothing to move away from.
    waitedAway(m);
    m.applyValues(valuesOf("V|9|1|—,—,—,—,—,—,—,—,—,—,—,—,—"));
    Test.assert(m.leavingAt == null && !m.movingAway());
    return true;
}

// The arrow by the lower value of a two-value page.

(:test)
function trendNeedsAClearChange(logger as Logger) as Boolean {
    var m = new Model();
    m.applyConfig(configOf("C|3|9|2,SOG,kn,DEPTH,m"));
    m.applyValues(valuesOf("V|9|0|5.8,12.4"));
    // Only the newest: nothing to compare with.
    Test.assertEqual(m.trendOf(1), 0);
    m.trends.put(1, [null, 12.2, 12.3] as Array<Float or Null>);
    Test.assertEqual(m.trendOf(1), 0);
    m.trends.put(1, [null, 10.0, 12.3] as Array<Float or Null>);
    Test.assertEqual(m.trendOf(1), 1);
    m.trends.put(1, [15.0, 12.3] as Array<Float or Null>);
    Test.assertEqual(m.trendOf(1), -1);
    // Below zero, up is still up.
    m.applyValues(valuesOf("V|9|0|5.8,-4.2"));
    m.trends.put(1, [-6.0] as Array<Float or Null>);
    Test.assertEqual(m.trendOf(1), 1);
    m.applyValues(valuesOf("V|9|0|5.8,—"));
    Test.assertEqual(m.trendOf(1), 0);
    // The upper value has none.
    Test.assertEqual(m.trendOf(0), 0);
    return true;
}

(:test)
function pageDotsShowOnlyWithMorePages(logger as Logger) as Boolean {
    var m = new Model();
    Test.assert(!m.dotsShown());
    m.applyConfig(configOf("C|3|9|2,SOG,kn,DEPTH,m"));
    Test.assert(!m.dotsShown());
    m.applyConfig(configOf(COURSE_CONFIG));
    Test.assert(m.dotsShown());
    m.nextPage();
    Test.assert(m.dotsShown());
    return true;
}

// The polar's target angle for the wind dial: the entry after the AIS targets.

function applyTargets(m as Model, target as String, times as Number) as Void {
    for (var i = 0; i < times; i++) {
        m.applyValues(valuesOf("V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,86,13.1,-4.2,212,—," + target));
    }
}

(:test)
function targetAngleFollowsTheAisTargets(logger as Logger) as Boolean {
    var m = modelWithExampleConfig();
    applyTargets(m, "43", 1);
    Test.assertEqual(m.currentTargetAngle() as Number, 43);
    Test.assertEqual(m.currentHeading() as Number, 212);
    Test.assertEqual(m.targets.size(), 0);
    // On either tack, within 5°.
    Test.assert(m.onTarget(48) && m.onTarget(-38));
    Test.assert(!m.onTarget(49) && !m.onTarget(-37));
    return true;
}

(:test)
function noTargetAngleWithoutAPolar(logger as Logger) as Boolean {
    var m = modelWithExampleConfig();
    applyTargets(m, "43", 1);
    m.applyValues(valuesOf("V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,86,13.1,-4.2,212"));
    Test.assert(m.currentTargetAngle() == null);
    Test.assert(!m.onTarget(43));
    var bad = ["—", "", "0", "180", "-43", "4x"];
    for (var i = 0; i < bad.size(); i++) {
        applyTargets(m, bad[i], 1);
        Test.assert(m.currentTargetAngle() == null);
    }
    applyTargets(m, "43", 1);
    m.applyValues(valuesOf("V|7|1|—,—,—,—,—,—,—,—,—,—,—,—"));
    Test.assert(m.currentTargetAngle() == null);
    return true;
}

(:test)
function targetAngleJumpsOnlyWhenItLasts(logger as Logger) as Boolean {
    var m = modelWithExampleConfig();
    applyTargets(m, "43", 1);
    // A change with the wind speed counts at once.
    applyTargets(m, "40", 1);
    Test.assertEqual(m.currentTargetAngle() as Number, 40);
    // On a beam reach, back and forth over 90°.
    applyTargets(m, "153", 4);
    Test.assertEqual(m.currentTargetAngle() as Number, 40);
    applyTargets(m, "41", 1);
    applyTargets(m, "153", 4);
    Test.assertEqual(m.currentTargetAngle() as Number, 41);
    applyTargets(m, "153", 1);
    Test.assertEqual(m.currentTargetAngle() as Number, 153);
    return true;
}

// The anchor page.

(:test)
function anchorPageHasNoGraphAndItsDistanceInTheGlance(logger as Logger) as Boolean {
    var m = new Model();
    m.applyConfig(configOf(ANCHOR_CONFIG));
    m.canAskHistory = true;
    m.applyValues(valuesOf("V|9|0|1,23,35 m,1:0:657,—,5.8,212"));
    Test.assert(!m.openGraphFrom(0));
    Test.assertEqual(m.currentHeading() as Number, 212);
    var lines = (m.glanceLines() as [Array<String>, Number])[0];
    Test.assertEqual(lines.size(), 2);
    Test.assertEqual(lines[1], "ANCHOR 23 m");
    m.applyValues(valuesOf("V|9|0|0,—,—,—,—,5.8,212"));
    Test.assertEqual((m.glanceLines() as [Array<String>, Number])[0].size(), 1);
    m.applyTrail(Protocol.parse("T|1|0:500") as Protocol.Trail);
    Test.assertEqual((m.trail as Protocol.Trail).size(), 1);
    return true;
}

// The buzz for a boat outside the alarm radius: the anchor page's state is the first entry after SOG.

function anchorValues(state as String) as Protocol.Values {
    return valuesOf("V|7|0|5.8," + state + ",41,35 m,1:0:1171,—,212");
}

function modelAtAnchor() as Model {
    var m = new Model();
    m.applyConfig(configOf("C|3|7|1,SOG,kn;6,,,,,,,,,,"));
    m.applyValues(anchorValues("1"));
    return m;
}

(:test)
function outsideBuzzesOnceAndShowsTheAnchor(logger as Logger) as Boolean {
    var m = modelAtAnchor();
    Test.assert(!m.takeBuzz());
    m.applyValues(anchorValues("2"));
    Test.assert(!m.takeBuzz());
    Test.assertEqual(m.pageIndex, 0);
    m.applyValues(anchorValues("3"));
    Test.assert(m.takeBuzz());
    Test.assertEqual(m.pageIndex, 1);
    Test.assert(!m.takeBuzz());
    // It stays outside: no more, and another page may be shown.
    m.nextPage();
    m.applyValues(anchorValues("3"));
    Test.assert(!m.takeBuzz());
    Test.assertEqual(m.pageIndex, 0);
    return true;
}

(:test)
function noNewBuzzForTheSameAlarmOrRightAfter(logger as Logger) as Boolean {
    var m = modelAtAnchor();
    m.applyValues(anchorValues("3"));
    Test.assert(m.takeBuzz());
    // The boat's values lost and back.
    m.applyValues(valuesOf("V|7|1|—,—,—,—,—,—,—"));
    m.applyValues(anchorValues("3"));
    Test.assert(!m.takeBuzz());
    // In and out over the edge within the minute.
    m.applyValues(anchorValues("2"));
    m.applyValues(anchorValues("3"));
    Test.assert(!m.takeBuzz());
    return true;
}

(:test)
function noBuzzWithTheAnchorUpOrWithoutItsPage(logger as Logger) as Boolean {
    var m = modelAtAnchor();
    m.applyValues(valuesOf("V|7|0|5.8,0,—,—,—,—,212"));
    Test.assert(!m.takeBuzz());
    var other = modelWithExampleConfig();
    other.applyValues(valuesOf("V|7|0|3,3,3,3,3,3,3,3,3,3"));
    Test.assert(!other.takeBuzz());
    return true;
}

// The values in a zone set on the server: the entry after the variation.

(:test)
function levelsFollowTheVariation(logger as Logger) as Boolean {
    var m = modelWithExampleConfig();
    m.applyValues(valuesOf("V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,1.9,22,13.1,-4.2,212,—,—,6,5:2/6:1"));
    Test.assertEqual(m.levelAt(5), Protocol.LEVEL_ALARM);
    Test.assertEqual(m.levelAt(6), Protocol.LEVEL_WARNING);
    Test.assertEqual(m.levelAt(4), 0);
    Test.assertEqual(m.variation, 6);
    // Back in the normal range, the sender leaves the entry out.
    m.applyValues(valuesOf("V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,86,13.1,-4.2,212,—,—,6"));
    Test.assertEqual(m.levelAt(5), 0);
    return true;
}

(:test)
function noLevelsWithoutABoatOrForOtherPages(logger as Logger) as Boolean {
    var m = modelWithExampleConfig();
    m.applyValues(valuesOf("V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,1.9,22,13.1,-4.2,—,—,—,—,5:2"));
    Test.assertEqual(m.levelAt(5), Protocol.LEVEL_ALARM);
    m.status = 1;
    Test.assertEqual(m.levelAt(5), 0);
    m.status = 0;
    m.applyConfig(configOf("C|3|8|2,SOG,kn,DEPTH,m;2,SOG,kn,DEPTH,m;2,SOG,kn,DEPTH,m"));
    Test.assertEqual(m.levelAt(5), 0);
    return true;
}

(:test)
function levelsThatCantBeReadMarkNothing(logger as Logger) as Boolean {
    var levels = Protocol.parseLevels("5/6:/:1/7:3/8:0/x:1/9/10:1");
    Test.assertEqual(levels.size(), 1);
    Test.assertEqual(levels.get(10) as Number, Protocol.LEVEL_WARNING);
    Test.assertEqual(Protocol.parseLevels("—").size(), 0);
    Test.assertEqual(Protocol.parseLevels("").size(), 0);
    return true;
}
