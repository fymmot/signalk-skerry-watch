import Toybox.Application;
import Toybox.BluetoothLowEnergy;
import Toybox.Lang;
import Toybox.System;
import Toybox.WatchUi;

// The direct link to the boat: Bluetooth LE to the signalk-skerry-watch plugin on the boat's Signal K
// server. The same messages as the phone link (Protocol), in pieces (Framing).
//
// - Looks for the boat for 10 s when the app starts, then every minute while not connected.
// - Connects to the first boat it finds, or only to the boat named in the "Boat" setting. With the setting
//   empty, the first boat's name is saved into it.
// - The name is read from the boat after connecting, before subscribing: Connect IQ doesn't always show a
//   scan result's name (the plugin's comes in the scan response). A name the scan does show only rules boats
//   out early. A boat that turns out to be another one is left and skipped until the setting changes.
// - Hello every 3 s until a Config arrives, a heartbeat every 10 s, hello again after 15 s of silence and
//   back to looking after 30 s. Bye when the app exits.
// - One write in flight at a time: a message's pieces go one after the other.
class BleLink {

    // The same constants as the plugin's src/ble/bluez.ts.
    const SERVICE_UUID = "7fd80001-957a-4db0-a5ef-7d116f7d6ad0";
    const TO_WATCH_UUID = "7fd80002-957a-4db0-a5ef-7d116f7d6ad0";
    const FROM_WATCH_UUID = "7fd80003-957a-4db0-a5ef-7d116f7d6ad0";
    const BOAT_NAME_UUID = "7fd80004-957a-4db0-a5ef-7d116f7d6ad0";

    // Application property holding the boat's advertised name.
    const BOAT_PROPERTY = "boatName";

    const SCAN_EVERY_MS = 60000;
    const SCAN_FOR_MS = 10000;
    const HELLO_EVERY_MS = 3000;
    const HEARTBEAT_EVERY_MS = 10000;
    const SILENT_HELLO_AFTER_MS = 15000;
    const GIVE_UP_AFTER_MS = 30000;
    const WRITE_TIMEOUT_MS = 5000;
    // Boats found to be someone else's, remembered at most.
    const MAX_REJECTED = 8;
    // How long to wait for the profile's registration to be confirmed before looking for the boat anyway.
    const REGISTER_TIMEOUT_MS = 5000;

    // :unavailable (no BLE, or the profile was refused), :registering (at most REGISTER_TIMEOUT_MS), :idle, :scanning,
    // :connecting (paired, waiting for the link), :identifying (reading the boat's name),
    // :subscribing (turning notifications on), :connected.
    var state as Symbol = :registering;
    // The advertised name of the boat connected to, when known.
    var boatName as String or Null = null;

    // For a debug overlay or logging.
    var sentCount as Number = 0;
    var errorCount as Number = 0;

    // The last heartbeat, or a plain one after a hello: the plugin then takes the watch as not recording.
    private var _lastBeat as String = Protocol.HEARTBEAT;
    private var _model as Model;
    private var _deviceModel as String;
    private var _delegate as BleLinkDelegate or Null = null;
    private var _serviceUuid as BluetoothLowEnergy.Uuid or Null = null;
    private var _toWatchUuid as BluetoothLowEnergy.Uuid or Null = null;
    private var _fromWatchUuid as BluetoothLowEnergy.Uuid or Null = null;
    private var _boatNameUuid as BluetoothLowEnergy.Uuid or Null = null;

    private var _device as BluetoothLowEnergy.Device or Null = null;
    private var _fromWatch as BluetoothLowEnergy.Characteristic or Null = null;
    private var _stateSince as Number = 0;
    private var _lastScanAt as Number or Null = null;
    private var _pendingName as String or Null = null;
    private var _pendingResult as BluetoothLowEnergy.ScanResult or Null = null;
    private var _rejected as Array<BluetoothLowEnergy.ScanResult> = [] as Array<BluetoothLowEnergy.ScanResult>;

    private var _reassembler as Reassembler;
    private var _queue as Array<ByteArray> = [] as Array<ByteArray>;
    private var _writing as Boolean = false;
    private var _writeStartedAt as Number = 0;
    private var _number as Number = 0;

    private var _gotConfig as Boolean = false;
    private var _lastHeardAt as Number or Null = null;
    private var _lastHelloAt as Number or Null = null;
    private var _lastSentAt as Number or Null = null;

    function initialize(model as Model, deviceModel as String) {
        _model = model;
        _deviceModel = deviceModel;
        _reassembler = new Reassembler();
    }

    function start() as Void {
        if (!(Toybox has :BluetoothLowEnergy)) {
            setState(:unavailable);
            return;
        }
        var service = BluetoothLowEnergy.stringToUuid(SERVICE_UUID);
        var toWatch = BluetoothLowEnergy.stringToUuid(TO_WATCH_UUID);
        var fromWatch = BluetoothLowEnergy.stringToUuid(FROM_WATCH_UUID);
        var boatName = BluetoothLowEnergy.stringToUuid(BOAT_NAME_UUID);
        _serviceUuid = service;
        _toWatchUuid = toWatch;
        _fromWatchUuid = fromWatch;
        _boatNameUuid = boatName;
        var delegate = new BleLinkDelegate(self);
        _delegate = delegate;
        BluetoothLowEnergy.setDelegate(delegate);
        setState(:registering);
        try {
            BluetoothLowEnergy.registerProfile({
                :uuid => service,
                :characteristics => [
                    { :uuid => toWatch, :descriptors => [BluetoothLowEnergy.cccdUuid()] },
                    { :uuid => fromWatch, :descriptors => [] as Array<BluetoothLowEnergy.Uuid> },
                    { :uuid => boatName, :descriptors => [] as Array<BluetoothLowEnergy.Uuid> }
                ]
            });
        } catch (e) {
            setState(:unavailable);
        }
    }

    function stop() as Void {
        if (state == :connected && _gotConfig) {
            // Best effort: the app is closing.
            _queue = [] as Array<ByteArray>;
            _writing = false;
            send(Protocol.BYE, true);
        }
        if (state == :scanning) {
            BluetoothLowEnergy.setScanState(BluetoothLowEnergy.SCAN_STATE_OFF);
        }
    }

    // True while the boat is connected and talking: the phone link then stays quiet.
    function isActive() as Boolean {
        var heard = _lastHeardAt;
        return state == :connected && _gotConfig && heard != null
            && System.getTimer() - heard < SILENT_HELLO_AFTER_MS;
    }

    // Called once a second by the app.
    function tick() as Void {
        var now = System.getTimer();
        if (_writing && now - _writeStartedAt > WRITE_TIMEOUT_MS) {
            // The write's callback never came: drop the rest of the message.
            _writing = false;
            _queue = [] as Array<ByteArray>;
            errorCount++;
        }
        if (state == :registering) {
            if (now - _stateSince >= REGISTER_TIMEOUT_MS) {
                // onProfileRegister never came. The vívoactive 4S (firmware 8.30) registers the profile without
                // calling it, and scanning and connecting then work, so carry on. A profile that really isn't
                // registered only means the boat's service isn't found after connecting (identify gives up).
                setState(:idle);
            }
        } else if (state == :idle) {
            var scanned = _lastScanAt;
            if (scanned == null || now - scanned >= SCAN_EVERY_MS) {
                startScan();
            }
        } else if (state == :scanning) {
            if (now - _stateSince >= SCAN_FOR_MS) {
                BluetoothLowEnergy.setScanState(BluetoothLowEnergy.SCAN_STATE_OFF);
                setState(:idle);
            }
        } else if (state == :connecting || state == :identifying || state == :subscribing) {
            if (now - _stateSince >= GIVE_UP_AFTER_MS) {
                giveUp(false);
            }
        } else if (state == :connected) {
            askHistory();
            tickConnected(now);
        }
    }

    private function tickConnected(now as Number) as Void {
        var lastHeard = _lastHeardAt;
        var heard = lastHeard != null ? lastHeard : _stateSince;
        if (now - heard >= GIVE_UP_AFTER_MS) {
            // It was talking: look for it again at once.
            giveUp(true);
            return;
        }
        var wantsHello = !_gotConfig || lastHeard == null || now - lastHeard >= SILENT_HELLO_AFTER_MS;
        if (wantsHello) {
            var helloAt = _lastHelloAt;
            if (helloAt == null || now - helloAt >= HELLO_EVERY_MS) {
                if (send(Protocol.helloWithVersion(_deviceModel), false)) {
                    _lastHelloAt = now;
                    _lastBeat = Protocol.HEARTBEAT;
                }
            }
        } else {
            var sentAt = _lastSentAt;
            var beat = _model.heartbeat();
            if (sentAt == null || now - sentAt >= HEARTBEAT_EVERY_MS || !beat.equals(_lastBeat)) {
                if (send(beat, false)) {
                    _lastBeat = beat;
                }
            }
        }
    }

    // Sends the request for the graph the watch has just opened. While the heartbeat or a hello is
    // going out it waits for the next tick.
    function askHistory() as Void {
        var request = isActive() ? _model.historyRequest() : null;
        if (request != null && send(request, false)) {
            _model.historyAsked();
        }
    }

    // The "Boat" setting changed: leave a boat that no longer matches it, and look at every boat again.
    function settingsChanged() as Void {
        _rejected = [] as Array<BluetoothLowEnergy.ScanResult>;
        var current = boatName;
        if (current != null && !BoatChoice.accepts(current, boatSetting())) {
            giveUp(true);
        }
    }

    // ---- Scanning and connecting ----

    private function startScan() as Void {
        _lastScanAt = System.getTimer();
        setState(:scanning);
        BluetoothLowEnergy.setScanState(BluetoothLowEnergy.SCAN_STATE_SCANNING);
    }

    function onProfileRegister(uuid as BluetoothLowEnergy.Uuid, status as BluetoothLowEnergy.Status) as Void {
        if (state != :registering) {
            return;
        }
        setState(status == BluetoothLowEnergy.STATUS_SUCCESS ? :idle : :unavailable);
    }

    function onScanResults(results as BluetoothLowEnergy.Iterator) as Void {
        if (state != :scanning) {
            return;
        }
        var wanted = boatSetting();
        for (var item = results.next(); item != null; item = results.next()) {
            var result = item as BluetoothLowEnergy.ScanResult;
            if (!advertisesService(result) || wasRejected(result)) {
                continue;
            }
            var name = result.getDeviceName();
            if (!BoatChoice.mightBe(name, wanted)) {
                continue;
            }
            BluetoothLowEnergy.setScanState(BluetoothLowEnergy.SCAN_STATE_OFF);
            var device = null;
            try {
                device = BluetoothLowEnergy.pairDevice(result);
            } catch (e) {
                device = null;
            }
            if (device == null) {
                setState(:idle);
                return;
            }
            _device = device;
            _pendingName = name;
            _pendingResult = result;
            setState(:connecting);
            return;
        }
    }

    private function wasRejected(result as BluetoothLowEnergy.ScanResult) as Boolean {
        for (var i = 0; i < _rejected.size(); i++) {
            if (_rejected[i].isSameDevice(result)) {
                return true;
            }
        }
        return false;
    }

    private function advertisesService(result as BluetoothLowEnergy.ScanResult) as Boolean {
        var wanted = _serviceUuid;
        if (wanted == null) {
            return false;
        }
        var uuids = result.getServiceUuids();
        for (var uuid = uuids.next(); uuid != null; uuid = uuids.next()) {
            if ((uuid as BluetoothLowEnergy.Uuid).equals(wanted)) {
                return true;
            }
        }
        return false;
    }

    function onConnectedStateChanged(
        device as BluetoothLowEnergy.Device,
        connectionState as BluetoothLowEnergy.ConnectionState
    ) as Void {
        if (_device == null) {
            return;
        }
        if (connectionState == BluetoothLowEnergy.CONNECTION_STATE_CONNECTED) {
            _device = device;
            identify(device);
        } else {
            // The system reconnects a paired device by itself; give up if it takes too long.
            dropSession();
            setState(:connecting);
        }
    }

    // Reads the boat's name. A boat without the characteristic keeps the name from the scan, if any.
    private function identify(device as BluetoothLowEnergy.Device) as Void {
        var serviceUuid = _serviceUuid;
        var boatNameUuid = _boatNameUuid;
        var service = serviceUuid != null ? device.getService(serviceUuid) : null;
        if (service == null) {
            // Not the plugin's service after all.
            giveUp(false);
            return;
        }
        var characteristic = boatNameUuid != null ? service.getCharacteristic(boatNameUuid) : null;
        if (characteristic == null) {
            checkBoat(device, _pendingName, false);
            return;
        }
        setState(:identifying);
        try {
            characteristic.requestRead();
        } catch (e) {
            checkBoat(device, _pendingName, false);
        }
    }

    function onCharacteristicRead(
        characteristic as BluetoothLowEnergy.Characteristic,
        status as BluetoothLowEnergy.Status,
        value as ByteArray or Null
    ) as Void {
        var device = _device;
        if (state != :identifying || device == null) {
            return;
        }
        var name = null;
        if (status == BluetoothLowEnergy.STATUS_SUCCESS && value != null && value.size() > 0) {
            name = Framing.toText(value);
        }
        if (name != null) {
            checkBoat(device, name, true);
        } else {
            checkBoat(device, _pendingName, false);
        }
    }

    // Subscribes if [name] is the boat the setting asks for. Else leaves it; a boat whose name was read
    // ([wasRead]) and is another is skipped from now on, and the next one looked for at once. A failed read
    // only leaves: the boat may well be the right one, so it's tried again at the next scan.
    private function checkBoat(device as BluetoothLowEnergy.Device, name as String or Null, wasRead as Boolean) as Void {
        if (!BoatChoice.accepts(name, boatSetting())) {
            var result = _pendingResult;
            if (wasRead && result != null) {
                if (_rejected.size() >= MAX_REJECTED) {
                    _rejected = _rejected.slice(1, null);
                }
                _rejected.add(result);
            }
            giveUp(wasRead);
            return;
        }
        _pendingName = name;
        subscribe(device);
    }

    // Turns on notifications of toWatch by writing its CCCD.
    private function subscribe(device as BluetoothLowEnergy.Device) as Void {
        var serviceUuid = _serviceUuid;
        var toWatchUuid = _toWatchUuid;
        var fromWatchUuid = _fromWatchUuid;
        if (serviceUuid == null || toWatchUuid == null || fromWatchUuid == null) {
            giveUp(false);
            return;
        }
        var service = device.getService(serviceUuid);
        if (service == null) {
            // Not the plugin's service after all.
            giveUp(false);
            return;
        }
        var toWatch = service.getCharacteristic(toWatchUuid);
        _fromWatch = service.getCharacteristic(fromWatchUuid);
        var cccd = toWatch != null ? toWatch.getDescriptor(BluetoothLowEnergy.cccdUuid()) : null;
        if (cccd == null || _fromWatch == null) {
            giveUp(false);
            return;
        }
        setState(:subscribing);
        try {
            cccd.requestWrite([0x01, 0x00]b);
        } catch (e) {
            giveUp(false);
        }
    }

    function onDescriptorWrite(descriptor as BluetoothLowEnergy.Descriptor, status as BluetoothLowEnergy.Status) as Void {
        if (state != :subscribing) {
            return;
        }
        if (status != BluetoothLowEnergy.STATUS_SUCCESS) {
            giveUp(false);
            return;
        }
        dropSession();
        setState(:connected);
        var name = _pendingName;
        boatName = name;
        if (name != null && boatSetting().length() == 0) {
            // Remember this boat: from now on only this one.
            Application.Properties.setValue(BOAT_PROPERTY, name);
        }
        // The first hello goes out now rather than on the next tick.
        tickConnected(System.getTimer());
    }

    // Unpairs and goes back to looking for the boat: at once if [rescanNow], else at the next scan a minute
    // after the last one began, so a boat that can't be reached doesn't keep the radio busy.
    private function giveUp(rescanNow as Boolean) as Void {
        var device = _device;
        if (device != null) {
            try {
                BluetoothLowEnergy.unpairDevice(device);
            } catch (e) {
                // Already gone.
            }
        }
        _device = null;
        _fromWatch = null;
        _pendingResult = null;
        boatName = null;
        dropSession();
        if (rescanNow) {
            _lastScanAt = null;
        }
        setState(:idle);
    }

    // Forgets the conversation, not the device.
    private function dropSession() as Void {
        _queue = [] as Array<ByteArray>;
        _writing = false;
        _reassembler.reset();
        _gotConfig = false;
        _lastHeardAt = null;
        _lastHelloAt = null;
        _lastSentAt = null;
        _lastBeat = Protocol.HEARTBEAT;
    }

    private function setState(newState as Symbol) as Void {
        state = newState;
        _stateSince = System.getTimer();
    }

    private function boatSetting() as String {
        var value = null;
        try {
            value = Application.Properties.getValue(BOAT_PROPERTY);
        } catch (e) {
            value = null;
        }
        return value instanceof String ? value : "";
    }

    // ---- Messages ----

    // Returns true if the message was queued.
    private function send(text as String, force as Boolean) as Boolean {
        if (state != :connected || _fromWatch == null) {
            return false;
        }
        if (!force && (_writing || _queue.size() > 0)) {
            // The previous message is still going out; don't pile up.
            return false;
        }
        _queue.addAll(Framing.split(text, _number));
        _number = (_number + 1) % 64;
        _lastSentAt = System.getTimer();
        writeNext();
        return true;
    }

    private function writeNext() as Void {
        var characteristic = _fromWatch;
        if (_writing || _queue.size() == 0 || characteristic == null) {
            return;
        }
        var piece = _queue[0];
        _queue = _queue.slice(1, null);
        try {
            characteristic.requestWrite(piece, { :writeType => BluetoothLowEnergy.WRITE_TYPE_WITH_RESPONSE });
            _writing = true;
            _writeStartedAt = System.getTimer();
        } catch (e) {
            _queue = [] as Array<ByteArray>;
            _writing = false;
            errorCount++;
        }
    }

    function onCharacteristicWrite(
        characteristic as BluetoothLowEnergy.Characteristic,
        status as BluetoothLowEnergy.Status
    ) as Void {
        if (state != :connected || !_writing) {
            // Late: the write timed out, or the session was dropped since.
            return;
        }
        _writing = false;
        if (status == BluetoothLowEnergy.STATUS_SUCCESS) {
            if (_queue.size() == 0) {
                sentCount++;
            }
            writeNext();
        } else {
            _queue = [] as Array<ByteArray>;
            errorCount++;
        }
    }

    function onCharacteristicChanged(characteristic as BluetoothLowEnergy.Characteristic, value as ByteArray) as Void {
        var toWatchUuid = _toWatchUuid;
        if (state != :connected || toWatchUuid == null || !characteristic.getUuid().equals(toWatchUuid)) {
            return;
        }
        var text = _reassembler.push(value);
        if (text == null) {
            return;
        }
        var parsed = Protocol.parse(text);
        if (parsed == null) {
            return;
        }
        _lastHeardAt = System.getTimer();
        if (parsed instanceof Protocol.Config) {
            _gotConfig = true;
            _model.viaPhone = false;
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
            // Values for a Config the model doesn't hold (the phone link's came in last): ask for ours again.
            _gotConfig = false;
        }
        WatchUi.requestUpdate();
    }
}

module BoatChoice {

    // Whether [name], read from the boat, is the boat to use given the "Boat" setting [wanted]: any boat when
    // the setting is empty, else only that name, in any case. A boat whose name is unknown only matches an
    // empty setting.
    function accepts(name as String or Null, wanted as String or Null) as Boolean {
        var w = clean(wanted);
        if (w.length() == 0) {
            return true;
        }
        return name != null && clean(name).equals(w);
    }

    // Whether a scan result showing [name] (null: none shown) is worth connecting to, to read its name.
    // The scan may show a shortened name, so a start of the wanted name will do.
    function mightBe(name as String or Null, wanted as String or Null) as Boolean {
        var w = clean(wanted);
        if (name == null || w.length() == 0) {
            return true;
        }
        var n = clean(name);
        return n.length() > 0 && w.find(n) == 0;
    }

    // Lower case, without spaces at either end (a phone keyboard may add one to the setting).
    function clean(text as String or Null) as String {
        if (text == null) {
            return "";
        }
        var chars = text.toCharArray();
        var start = 0;
        var end = chars.size();
        while (start < end && chars[start] == ' ') {
            start++;
        }
        while (end > start && chars[end - 1] == ' ') {
            end--;
        }
        return (text.substring(start, end) as String).toLower();
    }
}

// Passes the system's Bluetooth callbacks to the BleLink. An app has one BLE delegate.
class BleLinkDelegate extends BluetoothLowEnergy.BleDelegate {

    private var _link as BleLink;

    function initialize(link as BleLink) {
        BleDelegate.initialize();
        _link = link;
    }

    function onProfileRegister(uuid as BluetoothLowEnergy.Uuid, status as BluetoothLowEnergy.Status) as Void {
        _link.onProfileRegister(uuid, status);
    }

    function onScanResults(scanResults as BluetoothLowEnergy.Iterator) as Void {
        _link.onScanResults(scanResults);
    }

    function onConnectedStateChanged(
        device as BluetoothLowEnergy.Device,
        state as BluetoothLowEnergy.ConnectionState
    ) as Void {
        _link.onConnectedStateChanged(device, state);
    }

    function onDescriptorWrite(descriptor as BluetoothLowEnergy.Descriptor, status as BluetoothLowEnergy.Status) as Void {
        _link.onDescriptorWrite(descriptor, status);
    }

    function onCharacteristicRead(
        characteristic as BluetoothLowEnergy.Characteristic,
        status as BluetoothLowEnergy.Status,
        value as ByteArray or Null
    ) as Void {
        _link.onCharacteristicRead(characteristic, status, value);
    }

    function onCharacteristicWrite(
        characteristic as BluetoothLowEnergy.Characteristic,
        status as BluetoothLowEnergy.Status
    ) as Void {
        _link.onCharacteristicWrite(characteristic, status);
    }

    function onCharacteristicChanged(characteristic as BluetoothLowEnergy.Characteristic, value as ByteArray) as Void {
        _link.onCharacteristicChanged(characteristic, value);
    }
}
