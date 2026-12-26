import Toybox.Application;
import Toybox.Lang;
import Toybox.Math;
import Toybox.Position;
import Toybox.Time;
import Toybox.Weather;

// Whether it is dark, for night mode's "Auto". Garmin only tells its bike computers and handhelds, not its watches, when
// the system's own night colours are on, so this works it out from the time and where the watch last was.
module Night {

    // Dark is when the sun is this far below the horizon (the end of civil twilight). Sunset is too early: in a Nordic
    // summer it is light for more than an hour after it, and far enough north all night.
    const SUN_DEGREES as Double = -6.0d;

    // Null when the watch doesn't know where it is.
    function isDark() as Boolean or Null {
        var at = position();
        return at == null ? null : sunHeight(Time.now().value(), at[0], at[1]) < SUN_DEGREES;
    }

    // [latitude, longitude], without starting the GPS: the last position it had, else where the watch's weather is for,
    // else the one from the last time. An old one will do, as 100 km changes the time by a few minutes.
    function position() as [Double, Double] or Null {
        var at = degrees(Position.getInfo().position);
        if (at == null) {
            var weather = Weather.getCurrentConditions();
            at = weather == null ? null : degrees(weather.observationLocationPosition);
        }
        var before = savedPosition();
        if (at == null) {
            return before;
        }
        // Whole degrees are enough, and are seldom written.
        var lat = Math.round(at[0]).toNumber();
        var lon = Math.round(at[1]).toNumber();
        if (before == null || before[0].toNumber() != lat || before[1].toNumber() != lon) {
            Application.Storage.setValue("position", [lat, lon]);
        }
        return at;
    }

    function savedPosition() as [Double, Double] or Null {
        var saved = Application.Storage.getValue("position") as Array<Number> or Null;
        return saved == null ? null : [saved[0].toDouble(), saved[1].toDouble()];
    }

    // Null also for what some watches say before their first position: 180, 180 or 0, 0.
    function degrees(location as Position.Location or Null) as [Double, Double] or Null {
        if (location == null) {
            return null;
        }
        var at = location.toDegrees();
        var lat = at[0].toDouble();
        var lon = at[1].toDouble();
        if (lat.abs() > 90 || lon.abs() > 180.001 || (lat.abs() < 0.001 && lon.abs() < 0.001)) {
            return null;
        }
        return [lat, lon];
    }

    // How high the sun is, in degrees, at a time in seconds since 1970. The Astronomical Almanac's short formula, good
    // to a few hundredths of a degree.
    function sunHeight(seconds as Number, lat as Double, lon as Double) as Double {
        var days = seconds / 86400.0d - 10957.5d;
        var anomaly = radians(357.529d + 0.98560028d * days);
        var along = radians(280.459d + 0.98564736d * days + 1.915d * Math.sin(anomaly) + 0.020d * Math.sin(2 * anomaly));
        var tilt = radians(23.439d - 0.00000036d * days);
        var ascension = Math.atan2(Math.cos(tilt) * Math.sin(along), Math.cos(along));
        var declination = Math.asin(Math.sin(tilt) * Math.sin(along));
        var hour = radians(280.46062d + 360.98564737d * days + lon) - ascension;
        var north = radians(lat);
        var height = Math.asin(Math.sin(north) * Math.sin(declination) + Math.cos(north) * Math.cos(declination) * Math.cos(hour));
        return Math.toDegrees(height).toDouble();
    }

    // The days make angles of many turns, which are taken off first.
    function radians(degrees as Double) as Double {
        return ((degrees - 360 * Math.floor(degrees / 360)) * Math.PI / 180).toDouble();
    }
}
