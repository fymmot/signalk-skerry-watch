import Toybox.Application;
import Toybox.Lang;
import Toybox.WatchUi;

// The watch app: shows pages of boat values sent by the phone (phone link) or by the
// signalk-skerry-watch plugin on the boat (Bluetooth LE). Draws only the text it receives.
//
// On watches with glances the app also starts to draw its glance; only (:glance) code is loaded
// then, so the model, links and timers are made in getInitialView, for the full app alone.
(:glance)
class SkerryWatchApp extends Application.AppBase {

    // Untyped for the glance: its code may not name the full app's classes. Only the full app
    // makes a Session, in getInitialView.
    private var _session as Object or Null = null;

    function initialize() {
        AppBase.initialize();
    }

    function getGlanceView() as [WatchUi.GlanceView] or [WatchUi.GlanceView, WatchUi.GlanceViewDelegate] or Null {
        return GlanceList.view();
    }

    (:typecheck(false))
    function getInitialView() as [WatchUi.Views] or [WatchUi.Views, WatchUi.InputDelegates] {
        var session = new Session();
        _session = session;
        return session.start();
    }

    (:typecheck(false))
    function onStop(state as Dictionary or Null) as Void {
        if (_session != null) {
            _session.stop();
        }
    }

    (:typecheck(false))
    function onSettingsChanged() as Void {
        if (_session != null) {
            _session.settingsChanged();
        }
        WatchUi.requestUpdate();
    }

    // The watch dimmed or woke the screen (AMOLED): the page view draws differently when dimmed, and the compass rests.
    (:typecheck(false))
    function onDisplayModeChanged() as Void {
        if (_session != null) {
            _session.ringModeChanged();
        }
        WatchUi.requestUpdate();
    }

    // From the menu on the waiting screen.
    (:typecheck(false))
    function startDemo() as Void {
        if (_session != null) {
            _session.startDemo();
        }
    }

    (:typecheck(false))
    function stopDemo() as Void {
        if (_session != null) {
            _session.stopDemo();
        }
    }

    // From a tap on a value.
    (:typecheck(false))
    function askHistory() as Void {
        if (_session != null) {
            _session.askHistory();
        }
    }

    // From the watch's compass ring menu.
    (:typecheck(false))
    function ringModeChanged() as Void {
        if (_session != null) {
            _session.ringModeChanged();
        }
    }
}
