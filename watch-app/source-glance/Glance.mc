import Toybox.Application;
import Toybox.Graphics;
import Toybox.Lang;
import Toybox.Time;
import Toybox.WatchUi;

// Skerry Watch in the watch's glance list: up to three values as they were when the app was last closed, the
// first one large, and how long ago that was. A tap opens the app. The glance doesn't ask the phone or the
// boat for anything, so it never shows the values as current.
//
// Session saves the snapshot under "glance": [lines, epoch s]. Model.glanceLines says which values.
(:glance)
class SkerryWatchGlance extends WatchUi.GlanceView {

    function initialize() {
        GlanceView.initialize();
    }

    function onUpdate(dc as Graphics.Dc) as Void {
        var title = WatchUi.loadResource(Rez.Strings.AppName) as String;
        var lines = [WatchUi.loadResource(Rez.Strings.GlanceOpen)] as Array<String>;
        var snap = Application.Storage.getValue("glance");
        // Anything else is from an older version of the app.
        if (snap instanceof Array && snap.size() == 2 && snap[0] instanceof Array) {
            lines = snap[0] as Array<String>;
            var age = ago(Time.now().value() - (snap[1] as Number));
            title += " · " + age;
            if (dc.getTextWidthInPixels(title, Graphics.FONT_XTINY) > dc.getWidth()) {
                // The app's icon is next to it.
                title = age;
            }
        }
        var texts = [title] as Array<String>;
        texts.addAll(lines);
        var small = dc.getFontHeight(Graphics.FONT_XTINY);
        var large = lines.size() > 0 ? largeFont(dc, lines[0]) : Graphics.FONT_GLANCE;
        var y = (dc.getHeight() - small * (texts.size() - 1) - dc.getFontHeight(large)) / 2;
        for (var i = 0; i < texts.size(); i++) {
            var font = i == 1 ? large : Graphics.FONT_XTINY;
            dc.setColor(i == 1 ? 0xFFFFFF : 0xAAAAAA, Graphics.COLOR_TRANSPARENT);
            dc.drawText(0, y, font, texts[i], Graphics.TEXT_JUSTIFY_LEFT);
            y += i == 1 ? dc.getFontHeight(large) : small;
        }
    }

    // The largest font the text fits the glance in.
    private function largeFont(dc as Graphics.Dc, text as String) as Graphics.FontDefinition {
        if (dc.getTextWidthInPixels(text, Graphics.FONT_GLANCE_NUMBER) <= dc.getWidth()) {
            return Graphics.FONT_GLANCE_NUMBER;
        }
        return dc.getTextWidthInPixels(text, Graphics.FONT_GLANCE) <= dc.getWidth() ? Graphics.FONT_GLANCE : Graphics.FONT_XTINY;
    }

    private function ago(seconds as Number) as String {
        if (seconds < 60) {
            return WatchUi.loadResource(Rez.Strings.GlanceNow) as String;
        }
        if (seconds < 3600) {
            return Lang.format(WatchUi.loadResource(Rez.Strings.GlanceMinutes) as String, [seconds / 60]);
        }
        if (seconds < 172800) {
            return Lang.format(WatchUi.loadResource(Rez.Strings.GlanceHours) as String, [seconds / 3600]);
        }
        return Lang.format(WatchUi.loadResource(Rez.Strings.GlanceDays) as String, [seconds / 86400]);
    }
}

// What the app shows in the glance list. source-noglance/ has the same for watches without one.
module GlanceList {

    (:glance)
    function view() as [WatchUi.GlanceView] or Null {
        return [new SkerryWatchGlance()];
    }
}
