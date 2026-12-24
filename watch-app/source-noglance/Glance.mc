import Toybox.Lang;
import Toybox.WatchUi;

// Watches without glances.
module GlanceList {

    (:glance)
    function view() as [WatchUi.GlanceView] or Null {
        return null;
    }
}
