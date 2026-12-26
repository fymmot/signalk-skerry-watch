import Toybox.Application;
import Toybox.Lang;
import Toybox.Position;
import Toybox.Test;

// Night mode's three choices, and whether it is dark.

// The heights are from the ephem library, for the sun's middle and without the bending of light in the air.
(:test)
function sunHeightAroundTheWorld(logger as Logger) as Boolean {
    var cases = [
        [1782074400, 59.33d, 18.07d, -3.042d], // Stockholm, 21 June 22:40: after sunset, and still light
        [1782082200, 59.33d, 18.07d, -7.236d], // and at 00:50
        [1797850800, 59.33d, 18.07d, 7.179d], // Stockholm, 21 December, noon
        [1797865200, 59.33d, 18.07d, -7.678d], // and at 16:00
        [1782081000, 65.6d, 22.2d, -0.964d], // Luleå, 22 June 00:30: light all night
        [1797849900, 69.65d, 18.96d, -3.091d], // Tromsø, 21 December, noon: the sun stays down, but it isn't dark
        [1799571600, -36.85d, 174.76d, -13.401d], // Auckland, a January evening
        [1900206000, 37.8d, -122.4d, -8.559d] // San Francisco, March 2030
    ] as Array<[Number, Double, Double, Double]>;
    for (var i = 0; i < cases.size(); i++) {
        var c = cases[i];
        var height = Night.sunHeight(c[0], c[1], c[2]);
        Test.assertMessage((height - c[3]).abs() < 0.02, i + ": " + height + ", not " + c[3]);
    }
    return true;
}

(:test)
function noPositionIsNone(logger as Logger) as Boolean {
    Test.assert(Night.degrees(null) == null);
    Test.assert(Night.degrees(at(180.0d, 180.0d)) == null);
    Test.assert(Night.degrees(at(0.0d, 0.0d)) == null);
    var stockholm = Night.degrees(at(59.33d, 18.07d)) as [Double, Double];
    Test.assert((stockholm[0] - 59.33).abs() < 0.001 && (stockholm[1] - 18.07).abs() < 0.001);
    return true;
}

function at(lat as Double, lon as Double) as Position.Location {
    return new Position.Location({:latitude => lat, :longitude => lon, :format => :degrees});
}

(:test)
function nightModeHasThreeChoices(logger as Logger) as Boolean {
    var before = Application.Properties.getValue("night");
    var m = new Model();
    m.setNightMode(m.NIGHT_ON);
    Test.assert(m.night);
    m.setNightMode(m.NIGHT_AUTO);
    Test.assertEqual(m.night, Night.isDark() == true);
    // Remembered.
    Test.assertEqual(new Model().nightMode, m.NIGHT_AUTO);
    m.setNightMode(m.NIGHT_OFF);
    Test.assert(!m.night);
    Application.Properties.setValue("night", before as Number);
    return true;
}

(:test)
function anOldNightModeStaysOn(logger as Logger) as Boolean {
    var before = Application.Properties.getValue("night");
    Application.Properties.setValue("night", 0);
    Application.Properties.setValue("nightMode", true);
    var m = new Model();
    Test.assertEqual(m.nightMode, m.NIGHT_ON);
    Test.assert(m.night);
    // Only once: turned off, it stays off.
    m.setNightMode(m.NIGHT_OFF);
    Test.assertEqual(new Model().nightMode, m.NIGHT_OFF);
    Application.Properties.setValue("night", before as Number);
    return true;
}
