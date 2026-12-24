import Toybox.Communications;
import Toybox.Lang;
import Toybox.System;
import Toybox.WatchUi;

// The phone link over Garmin Connect (Connect IQ phone app messages).
//
// - Hello when the app starts, repeated every few seconds until a Config arrives.
// - Heartbeat every 10 s while the app is open (a hello also counts).
// - Hello again if the phone has been silent for a while: the phone's relay may have restarted
//   and forgotten this watch, and it only answers a hello.
// - Bye when the app exits.
// - Paused while the Bluetooth link to the boat is active (setPaused): a bye tells the phone to stop relaying,
//   and messages from the phone are ignored (one arriving anyway gets another bye). Resuming starts with
//   hellos, as the phone has let go of the watch.
// - While paused, a heartbeat every 5 minutes if the phone's relay was answering: it keeps the relay running
//   but idle (it sends nothing until a hello), so the watch can fall back to it at once. Without it, the phone
//   stops its relay after 10 minutes without a word, and it has to be started again by hand.
class WatchLink {

    const HELLO_EVERY_MS as Number = 3000;
    const HEARTBEAT_EVERY_MS as Number = 10000;
    const SILENT_HELLO_AFTER_MS as Number = 15000;
    // A transmit whose callback never came is given up after this long.
    const SEND_TIMEOUT_MS as Number = 15000;
    // The phone's relay stops itself after 10 minutes without a word from the watch.
    const PAUSED_HEARTBEAT_EVERY_MS as Number = 300000;
    // A bye to a phone message arriving while paused, at most this often.
    const PAUSED_BYE_EVERY_MS as Number = 10000;

    private var _model as Model;
    private var _deviceModel as String;
    private var _lastSentAt as Number or Null = null;
    // The last heartbeat, or a plain one after a hello.
    private var _lastBeat as String = Protocol.HEARTBEAT;
    private var _lastHelloAt as Number or Null = null;
    private var _busySince as Number or Null = null;
    // The phone has answered at least once.
    private var _heardFromPhone as Boolean = false;
    private var _paused as Boolean = false;
    // Say hello until the phone answers, whatever the model holds (it may come from Bluetooth).
    private var _forceHello as Boolean = false;
    // The phone's relay is known to be running (it has sent something), so it's worth keeping alive while paused.
    private var _relayUp as Boolean = false;
    private var _lastByeAt as Number or Null = null;

    // For a debug overlay or logging.
    var sentCount as Number = 0;
    var errorCount as Number = 0;
    var lastSent as String or Null = null;
    var lastReceived as String or Null = null;

    function initialize(model as Model, deviceModel as String) {
        _model = model;
        _deviceModel = deviceModel;
    }

    // The first hello goes out on the first tick, a second after start. Sending from onStart
    // makes the simulator stop on a "no data connection" dialog when no phone is tethered,
    // which also blocks the unit tests.
    function start() as Void {
        Communications.registerForPhoneAppMessages(method(:onPhoneMessage));
    }

    function stop() as Void {
        // Only if the phone has answered: a watch it never heard back from has nothing to end.
        // Best effort: the app is closing and may be gone before this completes.
        if (_heardFromPhone && !_paused) {
            send(Protocol.BYE, true);
        }
    }

    // Pause while Bluetooth carries the data; resume as soon as it doesn't.
    function setPaused(paused as Boolean) as Void {
        if (paused == _paused) {
            return;
        }
        if (paused) {
            if (_heardFromPhone) {
                // The phone stops relaying on a bye, rather than after its own timeout.
                sendBye();
            }
            _heardFromPhone = false;
        } else {
            _forceHello = true;
            _lastHelloAt = null;
        }
        _paused = paused;
    }

    // Called once a second by the app.
    function tick() as Void {
        var now = System.getTimer();
        var helloAt = _lastHelloAt;
        var sentAt = _lastSentAt;
        if (_paused) {
            if (_relayUp && (sentAt == null || now - sentAt >= PAUSED_HEARTBEAT_EVERY_MS)) {
                // A heartbeat after a bye keeps the phone's relay running, idle.
                send(Protocol.HEARTBEAT, false);
            }
            return;
        }
        askHistory();
        if (wantsHello(now)) {
            if (helloAt == null || now - helloAt >= HELLO_EVERY_MS) {
                sendHello();
            }
        } else {
            var beat = _model.heartbeat();
            if (sentAt == null || now - sentAt >= HEARTBEAT_EVERY_MS || !beat.equals(_lastBeat)) {
                if (send(beat, false)) {
                    _lastBeat = beat;
                }
            }
        }
    }

    // The phone carries the data and has answered, so it can be asked for a graph.
    function canAskHistory() as Boolean {
        return !_paused && !_forceHello && _heardFromPhone;
    }

    // Sends the request for the graph the watch has just opened. While another message is going out it
    // waits for the next tick.
    function askHistory() as Void {
        var request = canAskHistory() ? _model.historyRequest() : null;
        if (request != null && send(request, false)) {
            _model.historyAsked();
        }
    }

    private function wantsHello(now as Number) as Boolean {
        if (_forceHello || !_model.hasConfig()) {
            return true;
        }
        var heard = _model.lastMessageAt;
        return heard == null || now - heard >= SILENT_HELLO_AFTER_MS;
    }

    private function sendBye() as Void {
        if (send(Protocol.BYE, true)) {
            _lastByeAt = System.getTimer();
        }
    }

    private function sendHello() as Void {
        if (send(Protocol.hello(_deviceModel), false)) {
            _lastHelloAt = System.getTimer();
            _lastBeat = Protocol.HEARTBEAT;
        }
    }

    // Returns true if the message was handed to the system.
    private function send(text as String, force as Boolean) as Boolean {
        if (!System.getDeviceSettings().phoneConnected) {
            // Nothing to send to. The tick tries again once the phone is back,
            // and the hello goes out first because no Config has come.
            return false;
        }
        var now = System.getTimer();
        var busySince = _busySince;
        if (!force && busySince != null && now - busySince < SEND_TIMEOUT_MS) {
            // The previous message is still on its way; don't pile up.
            return false;
        }
        _busySince = now;
        _lastSentAt = now;
        lastSent = text;
        Communications.transmit(text, null, new LinkListener(self));
        return true;
    }

    function onSendDone(ok as Boolean) as Void {
        _busySince = null;
        if (ok) {
            sentCount++;
        } else {
            errorCount++;
        }
    }

    function onPhoneMessage(msg as Communications.PhoneAppMessage) as Void {
        var data = msg.data;
        if (!(data instanceof String)) {
            return;
        }
        _relayUp = true;
        if (_paused) {
            // The phone is relaying (it answered a hello sent just before the pause): tell it to stop.
            var byeAt = _lastByeAt;
            if (byeAt == null || System.getTimer() - byeAt >= PAUSED_BYE_EVERY_MS) {
                sendBye();
            }
            return;
        }
        _heardFromPhone = true;
        _forceHello = false;
        lastReceived = data as String;
        var parsed = Protocol.parse(data);
        if (parsed == null) {
            return;
        }
        if (parsed instanceof Protocol.Config) {
            _model.viaPhone = true;
            _model.applyConfig(parsed);
        } else if (parsed instanceof Protocol.Trail) {
            _model.applyTrail(parsed);
        } else if (parsed instanceof Protocol.Route) {
            _model.applyRoute(parsed);
        } else if (parsed instanceof Protocol.History) {
            _model.applyHistory(parsed);
        } else if (parsed instanceof Protocol.Glance) {
            _model.applyGlance(parsed);
        } else if (!_model.applyValues(parsed as Protocol.Values)) {
            // Values for a Config the model doesn't hold (Bluetooth's came in last): ask the phone for its own.
            _forceHello = true;
        }
        WatchUi.requestUpdate();
    }
}

class LinkListener extends Communications.ConnectionListener {

    private var _link as WatchLink;

    function initialize(link as WatchLink) {
        ConnectionListener.initialize();
        _link = link;
    }

    function onComplete() as Void {
        _link.onSendDone(true);
    }

    function onError() as Void {
        _link.onSendDone(false);
    }
}
