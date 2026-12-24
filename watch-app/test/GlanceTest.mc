import Toybox.Lang;
import Toybox.Test;

// What the app leaves for the glance when it closes: the values chosen for it, else its own choice.

function glanceOf(text as String) as Protocol.Glance {
    var g = Protocol.parse(text);
    Test.assert(g instanceof Protocol.Glance);
    return g as Protocol.Glance;
}

function glanceLinesOf(m as Model) as Array<String> {
    var t = m.glanceLines();
    Test.assert(t != null);
    return (t as [Array<String>, Number])[0];
}

(:test)
function parsesTheGlance(logger as Logger) as Boolean {
    var g = glanceOf("S|7|SOG,5.8 kn;HDG,212°;AWA,38° S");
    Test.assertEqual(g.configId, 7);
    Test.assertEqual(g.labels.size(), 3);
    Test.assertEqual(g.labels[1], "HDG");
    Test.assertEqual(g.texts[2], "38° S");
    Test.assertEqual(glanceOf("S|7|A,1;B,2;C,3;D,4").labels.size(), 3);
    return true;
}

(:test)
function rejectsABrokenGlance(logger as Logger) as Boolean {
    Test.assert(Protocol.parse("S|7") == null);
    Test.assert(Protocol.parse("S|x|SOG,5.8 kn") == null);
    Test.assert(Protocol.parse("S|7|") == null);
    Test.assert(Protocol.parse("S|7|SOG") == null);
    return true;
}

(:test)
function theGlanceShowsTheChosenValues(logger as Logger) as Boolean {
    var m = modelWithExampleConfig();
    m.applyValues(valuesOf("V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,86,13.1,-4.2,212"));
    m.applyGlance(glanceOf("S|7|WATER,12.3 °C;SOG,5.8 kn;HDG,212°"));
    var t = glanceLinesOf(m);
    Test.assertEqual(t[0], "WATER 12.3 °C");
    Test.assertEqual(t[1], "SOG 5.8 kn");
    Test.assertEqual(t[2], "HDG 212°");
    m.applyGlance(glanceOf("S|7|WATER,12.3 °C"));
    Test.assertEqual(glanceLinesOf(m).size(), 1);
    return true;
}

(:test)
function theGlanceFollowsItsConfig(logger as Logger) as Boolean {
    var m = modelWithExampleConfig();
    m.applyGlance(glanceOf("S|6|OLD,1"));
    Test.assert(m.glance == null);
    m.applyGlance(glanceOf("S|7|SOG,5.8 kn"));
    Test.assert(m.glance != null);
    // The same Config again keeps the choice; a new one is waited for.
    m.applyConfig(configOf("C|3|7|3,AWS,kn,AWA,,TWS,kn,TWA,;2,SOG,kn,DEPTH,m;4,BATTERY,%,VOLTAGE,V,AMPS,A"));
    Test.assert(m.glance != null);
    m.applyConfig(configOf("C|3|8|2,SOG,kn,DEPTH,m"));
    Test.assert(m.glance == null);
    return true;
}

(:test)
function withoutAChoiceTheHeadingAndTheFirstPage(logger as Logger) as Boolean {
    var m = modelWithExampleConfig();
    m.applyValues(valuesOf("V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,86,13.1,-4.2,212"));
    var t = glanceLinesOf(m);
    Test.assertEqual(t[0], "212°");
    // The dial's angle without the part that places its marker.
    Test.assertEqual(t[1], "AWS 14.2 kn");
    Test.assertEqual(t[2], "AWA 38° S");
    m.applyValues(valuesOf("V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,86,13.1,-4.2"));
    t = glanceLinesOf(m);
    Test.assertEqual(t[0], "AWS 14.2 kn");
    Test.assertEqual(t[1], "AWA 38° S");
    return true;
}

(:test)
function theGlanceLeavesOutWhatTheDialDoesntShow(logger as Logger) as Boolean {
    var m = new Model();
    m.applyConfig(configOf("C|3|7|3,AWS,kn,,,,,TWA,"));
    m.applyValues(valuesOf("V|7|0|14.2,38° S@38,10.9,52° S@52,212"));
    var t = glanceLinesOf(m);
    Test.assertEqual(t.size(), 2);
    Test.assertEqual(t[0], "212°");
    Test.assertEqual(t[1], "AWS 14.2 kn");
    return true;
}

(:test)
function noGlanceBeforeAnyValues(logger as Logger) as Boolean {
    var m = new Model();
    Test.assert(m.glanceLines() == null);
    m.applyConfig(configOf("C|3|7|2,SOG,kn,DEPTH,m"));
    Test.assert(m.glanceLines() == null);
    return true;
}
