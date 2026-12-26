import Toybox.Application;
import Toybox.Lang;
import Toybox.System;
import Toybox.WatchUi;

// Swipe up or down (or the page buttons) moves between pages, wrapping around. A tap on the course
// page shows its route map.
// A tap on a value shows its history as a graph: swipes then change how far back it goes, and a tap or
// Back closes it.
// Back otherwise exits the app, as the system does by default, but asks first while the watch records.
// When a recording has ended, how it went is on the screen until a tap or Back. Swipes change between its two pages.
class PageDelegate extends WatchUi.BehaviorDelegate {

    private var _model as Model;

    function initialize(model as Model) {
        BehaviorDelegate.initialize();
        _model = model;
    }

    // True when there was something about a recording to dismiss.
    private function dismissNotice() as Boolean {
        var recorder = _model.recorder;
        if (recorder == null || recorder.notice == null) {
            return false;
        }
        recorder.notice = null;
        WatchUi.requestUpdate();
        return true;
    }

    // The summary's other page. One without closes, as there is nowhere else to go.
    private function turnNotice() as Boolean {
        var recorder = _model.recorder;
        var notice = recorder == null ? null : recorder.notice;
        if (notice == null || !notice.turn()) {
            return dismissNotice();
        }
        WatchUi.requestUpdate();
        return true;
    }

    function onNextPage() as Boolean {
        if (turnNotice()) {
            return true;
        }
        if (_model.graphOpen()) {
            changeSpan(1);
        } else if (_model.nextPage()) {
            WatchUi.requestUpdate();
        }
        return true;
    }

    function onPreviousPage() as Boolean {
        if (turnNotice()) {
            return true;
        }
        if (_model.graphOpen()) {
            changeSpan(-1);
        } else if (_model.previousPage()) {
            WatchUi.requestUpdate();
        }
        return true;
    }

    private function changeSpan(step as Number) as Void {
        if (_model.changeSpan(step)) {
            (Application.getApp() as SkerryWatchApp).askHistory();
            WatchUi.requestUpdate();
        }
    }

    // Comes after onSelect, which has closed an open graph or toggled the map and then stops here.
    function onTap(event as WatchUi.ClickEvent) as Boolean {
        var page = _model.currentPage();
        if (page == null) {
            return false;
        }
        var at = event.getCoordinates();
        var size = System.getDeviceSettings();
        return openGraph(Taps.valueAt(page.layout, at[0], at[1], size.screenWidth, size.screenHeight));
    }

    // The upper button: the graph of the page's first value that has one.
    function onKey(event as WatchUi.KeyEvent) as Boolean {
        var page = _model.currentPage();
        if (event.getKey() != WatchUi.KEY_ENTER || page == null) {
            return false;
        }
        if (Screen.lowPower() || !_model.openGraphFrom(0)) {
            return false;
        }
        (Application.getApp() as SkerryWatchApp).askHistory();
        WatchUi.requestUpdate();
        return true;
    }

    private function openGraph(value as Number or Null) as Boolean {
        if (value == null || Screen.lowPower() || !_model.openGraph(value)) {
            return false;
        }
        (Application.getApp() as SkerryWatchApp).askHistory();
        WatchUi.requestUpdate();
        return true;
    }

    function onBack() as Boolean {
        if (dismissNotice()) {
            return true;
        }
        if (!_model.graphOpen()) {
            var recorder = _model.recorder;
            if (recorder != null && recorder.holding()) {
                WatchUi.pushView(RecordMenus.stop(recorder), new RecordMenuDelegate(recorder), WatchUi.SLIDE_UP);
                return true;
            }
            if (_model.demo) {
                (Application.getApp() as SkerryWatchApp).stopDemo();
                return true;
            }
            return false;
        }
        _model.closeGraph();
        WatchUi.requestUpdate();
        return true;
    }

    // A tap (or the upper button) on the course page: its route map, or back. The map also goes
    // back by itself after a while (Model.MAP_MS) and on a page change.
    function onSelect() as Boolean {
        if (dismissNotice()) {
            return true;
        }
        if (_model.graphOpen()) {
            if (System.getDeviceSettings().isTouchScreen) {
                _model.closeGraph();
            } else {
                // No way to tap the other values: the button goes through them, then closes the last.
                _model.nextGraph();
                if (_model.graphOpen()) {
                    (Application.getApp() as SkerryWatchApp).askHistory();
                }
            }
            WatchUi.requestUpdate();
            return true;
        }
        var page = _model.currentPage();
        if (page != null && page.readable && page.layout == Protocol.LAYOUT_COURSE && !Screen.lowPower()) {
            _model.toggleMap();
            WatchUi.requestUpdate();
            return true;
        }
        return false;
    }

    // Touch and hold the screen: the options. The vívoactive 6 has no button for them, as it keeps
    // a hold of the lower one for its own shortcuts.
    function onHold(event as WatchUi.ClickEvent) as Boolean {
        return onMenu();
    }

    // The options: recording, the compass ring and night mode, and the demo while there is no boat. The 4S also opens
    // them with a hold of the lower button.
    function onMenu() as Boolean {
        var menu = new WatchUi.Menu2({:title => WatchUi.loadResource(Rez.Strings.MenuTitle) as String});
        var recorder = _model.recorder;
        if (recorder != null) {
            menu.addItem(RecordMenus.item(recorder));
        }
        if (_model.demo) {
            menu.addItem(new WatchUi.MenuItem(WatchUi.loadResource(Rez.Strings.DemoStop) as String, null, :stopDemo, null));
        } else if (_model.waiting() && (recorder == null || recorder.state == :off)) {
            menu.addItem(new WatchUi.MenuItem(WatchUi.loadResource(Rez.Strings.DemoStart) as String,
                WatchUi.loadResource(Rez.Strings.DemoHint) as String, :demo, null));
        }
        menu.addItem(new WatchUi.MenuItem(WatchUi.loadResource(Rez.Strings.RingSettingTitle) as String, ringName(_model.ringMode), :ring, null));
        menu.addItem(new WatchUi.MenuItem(WatchUi.loadResource(Rez.Strings.NightMode) as String, nightName(_model.nightMode), :night, null));
        // At once: the view under it is told later, and the demo may end in between.
        _model.covered = true;
        WatchUi.pushView(menu, new MainMenuDelegate(_model), WatchUi.SLIDE_UP);
        return true;
    }
}

module Taps {

    // Which value of a page lies at (x, y) on a w x h screen, split where PageView draws the lines.
    // null on the wind dial, the course page and the anchor page.
    function valueAt(layout as Number or Null, x as Number, y as Number, w as Number, h as Number) as Number or Null {
        if (layout == Protocol.LAYOUT_ONE) {
            return 0;
        }
        if (layout == Protocol.LAYOUT_TWO) {
            return y * 2 < h ? 0 : 1;
        }
        if (layout == Protocol.LAYOUT_THREE) {
            return y * 2 < h ? 0 : (x * 2 < w ? 1 : 2);
        }
        return null;
    }
}

function ringName(mode as Number) as String {
    var names = [Rez.Strings.RingOff, Rez.Strings.RingNorthUp, Rez.Strings.RingWatchCompass];
    return WatchUi.loadResource(names[mode]) as String;
}

function nightName(mode as Number) as String {
    var names = [Rez.Strings.NightOff, Rez.Strings.NightOn, Rez.Strings.NightAuto];
    return WatchUi.loadResource(names[mode]) as String;
}

class MainMenuDelegate extends WatchUi.Menu2InputDelegate {

    private var _model as Model;

    function initialize(model as Model) {
        Menu2InputDelegate.initialize();
        _model = model;
    }

    function onSelect(item as WatchUi.MenuItem) as Void {
        var recorder = _model.recorder;
        if (item.getId() == :record && recorder != null) {
            if (recorder.holding()) {
                WatchUi.switchToView(RecordMenus.stop(recorder), new RecordMenuDelegate(recorder), WatchUi.SLIDE_LEFT);
                return;
            }
            if (recorder.state == :waiting) {
                recorder.discard();
            } else {
                recorder.start();
            }
            WatchUi.popView(WatchUi.SLIDE_DOWN);
            return;
        }
        if (item.getId() == :demo) {
            (Application.getApp() as SkerryWatchApp).startDemo();
            return;
        }
        if (item.getId() == :stopDemo) {
            WatchUi.popView(WatchUi.SLIDE_IMMEDIATE);
            (Application.getApp() as SkerryWatchApp).stopDemo();
            return;
        }
        if (item.getId() == :night) {
            var nights = new WatchUi.Menu2({
                :title => WatchUi.loadResource(Rez.Strings.NightMode) as String,
                :focus => _model.nightMode
            });
            nights.addItem(new WatchUi.MenuItem(nightName(_model.NIGHT_OFF), null, _model.NIGHT_OFF, null));
            nights.addItem(new WatchUi.MenuItem(nightName(_model.NIGHT_ON), null, _model.NIGHT_ON, null));
            var hint = Night.position() == null ? Rez.Strings.NightNoPosition : Rez.Strings.NightAutoHint;
            nights.addItem(new WatchUi.MenuItem(nightName(_model.NIGHT_AUTO), WatchUi.loadResource(hint) as String, _model.NIGHT_AUTO, null));
            WatchUi.pushView(nights, new NightMenuDelegate(_model, item), WatchUi.SLIDE_LEFT);
            return;
        }
        var menu = new WatchUi.Menu2({
            :title => WatchUi.loadResource(Rez.Strings.RingSettingTitle) as String,
            :focus => _model.ringMode
        });
        menu.addItem(new WatchUi.MenuItem(ringName(_model.RING_OFF), null, _model.RING_OFF, null));
        menu.addItem(new WatchUi.MenuItem(ringName(_model.RING_NORTH_UP), null, _model.RING_NORTH_UP, null));
        menu.addItem(new WatchUi.MenuItem(ringName(_model.RING_WATCH), null, _model.RING_WATCH, null));
        WatchUi.pushView(menu, new RingMenuDelegate(_model, item), WatchUi.SLIDE_LEFT);
    }
}

class RingMenuDelegate extends WatchUi.Menu2InputDelegate {

    private var _model as Model;
    private var _parentItem as WatchUi.MenuItem;

    function initialize(model as Model, parentItem as WatchUi.MenuItem) {
        Menu2InputDelegate.initialize();
        _model = model;
        _parentItem = parentItem;
    }

    function onSelect(item as WatchUi.MenuItem) as Void {
        var mode = item.getId() as Number;
        _model.setRingMode(mode);
        _parentItem.setSubLabel(ringName(mode));
        (Application.getApp() as SkerryWatchApp).ringModeChanged();
        WatchUi.popView(WatchUi.SLIDE_RIGHT);
    }
}

class NightMenuDelegate extends WatchUi.Menu2InputDelegate {

    private var _model as Model;
    private var _parentItem as WatchUi.MenuItem;

    function initialize(model as Model, parentItem as WatchUi.MenuItem) {
        Menu2InputDelegate.initialize();
        _model = model;
        _parentItem = parentItem;
    }

    function onSelect(item as WatchUi.MenuItem) as Void {
        var mode = item.getId() as Number;
        _model.setNightMode(mode);
        _parentItem.setSubLabel(nightName(mode));
        WatchUi.popView(WatchUi.SLIDE_RIGHT);
    }
}

// The menus for recording a sail.
module RecordMenus {

    // In the options: what the recorder can do now.
    function item(recorder as SailRecorder) as WatchUi.MenuItem {
        var label = Rez.Strings.Record;
        var sub = null as String or Null;
        if (recorder.state == :waiting) {
            label = Rez.Strings.RecordCancel;
            sub = WatchUi.loadResource(Rez.Strings.RecordWaiting) as String;
        } else if (recorder.state == :recording) {
            label = Rez.Strings.RecordStop;
            sub = recorder.clock();
        } else if (recorder.state == :unsaved) {
            label = Rez.Strings.RecordSave;
            sub = WatchUi.loadResource(Rez.Strings.RecordUnsaved) as String;
        }
        return new WatchUi.MenuItem(WatchUi.loadResource(label) as String, sub, :record, null);
    }

    // To end it. It goes on recording while this is up, and the choice that loses nothing is first.
    function stop(recorder as SailRecorder) as WatchUi.Menu2 {
        if (recorder.state == :unsaved) {
            return menu(WatchUi.loadResource(Rez.Strings.NotSavedTitle) as String,
                [[Rez.Strings.TryAgain, :save], [Rez.Strings.Discard, :discard]]);
        }
        var title = WatchUi.loadResource(Rez.Strings.RecordingTitle) as String;
        return menu(Lang.format(title, [recorder.clock()]),
            [[Rez.Strings.KeepRecording, :keep], [Rez.Strings.Save, :save], [Rez.Strings.Discard, :discard]]);
    }

    function sure() as WatchUi.Menu2 {
        return menu(WatchUi.loadResource(Rez.Strings.DiscardTitle) as String,
            [[Rez.Strings.DiscardNo, :keep], [Rez.Strings.Discard, :discardNow]]);
    }

    function menu(title as String, items as Array<[ResourceId, Symbol]>) as WatchUi.Menu2 {
        var out = new WatchUi.Menu2({:title => title});
        for (var i = 0; i < items.size(); i++) {
            out.addItem(new WatchUi.MenuItem(WatchUi.loadResource(items[i][0]) as String, null, items[i][1], null));
        }
        return out;
    }
}

class RecordMenuDelegate extends WatchUi.Menu2InputDelegate {

    private var _recorder as SailRecorder;

    function initialize(recorder as SailRecorder) {
        Menu2InputDelegate.initialize();
        _recorder = recorder;
    }

    function onSelect(item as WatchUi.MenuItem) as Void {
        var id = item.getId();
        if (id == :discard) {
            WatchUi.switchToView(RecordMenus.sure(), new RecordMenuDelegate(_recorder), WatchUi.SLIDE_LEFT);
            return;
        }
        if (id == :save) {
            _recorder.save();
        } else if (id == :discardNow) {
            _recorder.discard();
        }
        WatchUi.popView(WatchUi.SLIDE_DOWN);
    }
}
