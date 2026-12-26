import Toybox.Application;
import Toybox.Attention;
import Toybox.Lang;
import Toybox.Math;
import Toybox.Sensor;
import Toybox.Time;
import Toybox.Timer;
import Toybox.WatchUi;

// The full app at work: the model, the phone and Bluetooth links, their timers and the watch
// compass. Made only when the app opens full screen, never for the glance.
class Session {

    private var _model as Model or Null = null;
    private var _link as WatchLink or Null = null;
    private var _ble as BleLink or Null = null;
    private var _timer as Timer.Timer or Null = null;
    // While the demo runs, from the menu on the waiting screen.
    private var _demo as DemoTrip or Null = null;

    // Watch-compass mode only: reads the compass every COMPASS_MS and redraws when it has turned a
    // degree. The vívoactive 4S refreshes its heading about 8 times a second (measured: 5 new readings
    // a second at 200 ms, 8 at 100 ms), far faster than its 1 Hz compass events.
    const COMPASS_MS as Number = 100;
    private var _compassTimer as Timer.Timer or Null = null;

    // The raw reading swings tens of degrees with the watch at rest, so the ring shows a running average
    // of the direction (as a unit vector, so 359° and 1° average to 0°, not 180°). At 10 readings a
    // second, a weight of 0.15 settles about 1 s after a turn.
    const COMPASS_SMOOTHING as Float = 0.15;
    private var _north as Float or Null = null;
    private var _east as Float = 0.0;
    // Ticks in a row without a compass reading; after 3 s of them the last reading is dropped.
    const COMPASS_MISSES_MAX as Number = 30;
    private var _compassMisses as Number = 0;

    function initialize() {
    }

    // The full app's views; starts the links and timers.
    function start() as [WatchUi.Views, WatchUi.InputDelegates] {
        var model = new Model();
        _model = model;
        model.recorder = new SailRecorder();
        startLinks(model);
        return [new PageView(model), new PageDelegate(model)];
    }

    private function startLinks(model as Model) as Void {
        var deviceModel = WatchUi.loadResource(Rez.Strings.DeviceModel) as String;
        var link = new WatchLink(model, deviceModel);
        link.start();
        _link = link;
        var ble = new BleLink(model, deviceModel);
        ble.start();
        _ble = ble;
        // One timer for everything: hello repeats, heartbeats and the "No data" age.
        var timer = new Timer.Timer();
        timer.start(method(:onTick), 1000, true);
        _timer = timer;
        ringModeChanged();
    }

    // The demo, in place of the menu it was chosen in. Not once the boat has been found: then there are real values to show.
    function startDemo() as Void {
        var model = _model;
        if (_demo != null || model == null || !model.waiting()) {
            WatchUi.popView(WatchUi.SLIDE_DOWN);
            return;
        }
        var demo = new DemoTrip();
        _demo = demo;
        WatchUi.switchToView(new DemoView(demo), new PageDelegate(demo.model), WatchUi.SLIDE_UP);
        updateCompass();
    }

    // Back to the waiting screen, or to the boat's own pages. Only with the demo on the screen.
    function stopDemo() as Void {
        if (_demo == null) {
            return;
        }
        _demo = null;
        WatchUi.popView(WatchUi.SLIDE_DOWN);
        ringModeChanged();
    }

    // The model on the screen: the compass turns its ring.
    private function shownModel() as Model or Null {
        var demo = _demo;
        return demo == null ? _model : demo.model;
    }

    // The ring mode changed, or the screen dimmed or woke.
    function ringModeChanged() as Void {
        updateCompass();
        WatchUi.requestUpdate();
    }

    // Starts or stops the compass timer, and the magnetometer with it, to match the ring mode. Stopped while the
    // screen is dimmed or off, as the ring isn't drawn then.
    private function updateCompass() as Void {
        var model = shownModel();
        if (model == null) {
            return;
        }
        var want = model.ringMode == model.RING_WATCH && Screen.awake();
        var timer = _compassTimer;
        if (want && timer == null) {
            // Some watches only run the magnetometer while something asks for its data.
            try {
                Sensor.registerSensorDataListener(method(:onSensorData), {
                    :period => 1,
                    :magnetometer => {:enabled => true, :sampleRate => 10}
                });
            } catch (e) {
            }
            var t = new Timer.Timer();
            t.start(method(:onCompassTick), COMPASS_MS, true);
            _compassTimer = t;
            onCompassTick();
        } else if (!want && timer != null) {
            timer.stop();
            _compassTimer = null;
            Sensor.unregisterSensorDataListener();
            model.watchHeading = null;
            _north = null;
            _compassMisses = 0;
        }
    }

    function onSensorData(data as Sensor.SensorData) as Void {
    }

    function onCompassTick() as Void {
        var model = shownModel();
        var raw = Sensor.getInfo().heading;
        if (model == null) {
            return;
        }
        if (raw == null) {
            // Without a reading for a while the last one is no longer true: north up, without AIS targets.
            _compassMisses++;
            if (_compassMisses == COMPASS_MISSES_MAX) {
                model.watchHeading = null;
                _north = null;
                WatchUi.requestUpdate();
            }
            return;
        }
        _compassMisses = 0;
        var n = Math.cos(raw).toFloat();
        var e = Math.sin(raw).toFloat();
        var north = _north;
        if (north == null) {
            _north = n;
            _east = e;
        } else {
            _north = north + COMPASS_SMOOTHING * (n - north);
            _east = _east + COMPASS_SMOOTHING * (e - _east);
        }
        var degrees = Math.toDegrees(Math.atan2(_east, _north as Float)).toNumber();
        degrees = (degrees % 360 + 360) % 360;
        var shown = model.watchHeading;
        if (shown == null || shown != degrees) {
            model.watchHeading = degrees;
            WatchUi.requestUpdate();
        }
    }

    function stop() as Void {
        var model = _model;
        if (model != null) {
            // First of all: the system may not wait for the rest.
            var recorder = model.recorder;
            if (recorder != null) {
                recorder.close();
            }
            saveGlance(model);
        }
        var compass = _compassTimer;
        if (compass != null) {
            compass.stop();
            Sensor.unregisterSensorDataListener();
        }
        var timer = _timer;
        if (timer != null) {
            timer.stop();
        }
        var ble = _ble;
        if (ble != null) {
            ble.stop();
        }
        var link = _link;
        if (link != null) {
            link.stop();
        }
    }

    function settingsChanged() as Void {
        var model = _model;
        if (model == null) {
            WatchUi.requestUpdate();
            return;
        }
        model.loadSettings();
        ringModeChanged();
        var ble = _ble;
        if (ble != null) {
            ble.settingsChanged();
        }
        WatchUi.requestUpdate();
    }

    // A graph was opened, or its span changed: ask at once rather than on the next tick.
    function askHistory() as Void {
        var demo = _demo;
        if (demo != null) {
            demo.answerHistory();
            return;
        }
        var ble = _ble;
        if (ble != null) {
            ble.askHistory();
        }
        var link = _link;
        if (link != null) {
            link.askHistory();
        }
    }

    function onTick() as Void {
        // Bluetooth to the boat first; the phone link only talks when Bluetooth doesn't carry the data.
        var model = _model;
        var ble = _ble;
        var link = _link;
        if (ble != null) {
            ble.tick();
            if (link != null) {
                link.setPaused(ble.isActive());
            }
        }
        if (link != null) {
            link.tick();
        }
        if (model != null) {
            model.tickNight();
            model.canAskHistory = (ble != null && ble.isActive()) || (link != null && link.canAskHistory());
            var recorder = model.recorder;
            if (recorder != null) {
                recorder.tick(model.currentRecorded());
            }
            if (model.takeBuzz()) {
                buzz();
            }
        }
        // The boat was found: its own values take over, once no menu is in the way.
        var demo = _demo;
        if (demo != null) {
            demo.model.tickNight();
        }
        if (demo != null && !demo.model.covered && model != null && !model.waiting()) {
            stopDemo();
        }
        // For a watch that doesn't say when it dims the screen.
        updateCompass();
        WatchUi.requestUpdate();
    }

    // Three long buzzes, for a boat outside its anchor circle. The alarm itself is the plugin's.
    private function buzz() as Void {
        if (Attention has :vibrate) {
            Attention.vibrate([
                new Attention.VibeProfile(100, 700), new Attention.VibeProfile(0, 300),
                new Attention.VibeProfile(100, 700), new Attention.VibeProfile(0, 300),
                new Attention.VibeProfile(100, 700)
            ] as Array<Attention.VibeProfile>);
        }
    }

    // Leaves what the glance shows until the app is next closed (see Glance.mc).
    private function saveGlance(model as Model) as Void {
        var lines = model.glanceLines();
        if (lines != null) {
            Application.Storage.setValue("glance", [lines[0], Time.now().value() - lines[1] / 1000]);
        }
    }
}
