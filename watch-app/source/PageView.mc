import Toybox.Graphics;
import Toybox.Lang;
import Toybox.Math;
import Toybox.System;
import Toybox.WatchUi;

// Draws the current page, or a state screen (waiting, no pages, update needed).
//
// Positions follow the design canvas ("All pages redrawn in the history view's type"), in the vivoactive
// 4S's 218 x 218 px and scaled by _s, so another round screen gets the same proportions. Every page is a
// large value with up to two small ones under it, in Roboto Condensed: bold values, grey units and labels.
class PageView extends WatchUi.View {

    // Palette (all in the 64-colour palette).
    const WHITE as Number = 0xFFFFFF;
    const GREY as Number = 0xAAAAAA;
    const DARK as Number = 0x555555;
    const ORANGE as Number = 0xFFAA00;
    const RED as Number = 0xFF0000;
    const GREEN as Number = 0x00AA00;
    const BLACK as Number = 0x000000;

    // The colours in use: the day palette, or Screen.NIGHT in night mode. Set at each update.
    private var _white as Number = WHITE;
    private var _grey as Number = GREY;
    private var _dark as Number = DARK;
    private var _orange as Number = ORANGE;
    private var _red as Number = RED;
    private var _green as Number = GREEN;
    private var _blue as Number = Screen.BLUE;
    // A value in an alarm zone: red, but at night as bright as the others, as red would be the darkest.
    private var _alarm as Number = RED;
    // The boat on a map.
    private var _boat as Number = WHITE;
    // What is behind the strip at the bottom: black, or the sea.
    private var _ground as Number = BLACK;
    // A page's large values: white, but on the graph the colour of its line.
    private var _value as Number = WHITE;

    // Where on the rim the bow marker stands, while the ring is drawn.
    private var _bow as Number or Null = null;

    private var _model as Model;

    private var _w as Number = 218;
    private var _h as Number = 218;
    private var _cx as Number = 109;
    private var _cy as Number = 109;
    private var _r as Number = 109;
    private var _s as Float = 1.0;

    // The wind dial's boat, starboard half: [from the middle, down]. The bow's first HULL_LABEL points end over the
    // label, all of them over the digits; the stern starts under the digits.
    private const HULL_BOW as Array<Array<Numeric>> = [
        [0.0, 32.4], [5.0, 39.0], [9.8, 46.0], [14.1, 53.0], [18.0, 60.0], [21.1, 66.0], [23.9, 72.0], [26.4, 78.0], [28.6, 84.0]
    ] as Array<Array<Numeric>>;
    private const HULL_LABEL as Number = 6;
    private const HULL_STERN as Array<Array<Numeric>> = [
        [36.9, 133.0], [36.3, 144.0], [35.0, 155.0], [32.9, 166.0], [30.3, 176.0], [28.0, 183.0], [25.7, 188.9], [12.9, 191.0], [0.0, 191.7]
    ] as Array<Array<Numeric>>;

    // Between a message's title and its hint, and how wide the hint may be.
    private const HINT_GAP as Number = 6;
    private const HINT_WIDTH as Number = 150;

    // The waiting screen: the middle of its words, the horizon, and how many pieces the swells are drawn in (a polygon
    // can have 64 points).
    private const WAIT_WORDS as Number = 94;
    private const SEA_TOP as Number = 158;
    private const SEA_STEPS as Number = 36;

    // For values, largest first, and the height of their digits in 218 px (0.71 of the size).
    private const VALUE_CAPS as Array<Float> = [47.7, 38.2, 28.6, 19.1, 14.3, 10.7] as Array<Float>;
    private const HUGE as Number = 0;
    private const LARGE as Number = 1;
    private const MEDIUM as Number = 2;
    private const CELL as Number = 3;
    // The least room after a unit, in 218 px, unless the value needs it.
    private const UNIT_EDGE as Float = 4.0;
    private var _valueFonts as Array<Graphics.FontType> = [] as Array<Graphics.FontType>;
    private var _brightFonts as Array<Graphics.FontType> = [] as Array<Graphics.FontType>;
    private var _dimFonts as Array<Graphics.FontType> = [] as Array<Graphics.FontType>;
    // The screen is dimmed (always on, AMOLED).
    private var _dimmed as Boolean = false;
    // How far the dimmed screen has moved down, and the px it moves each minute.
    private var _dy as Number = 0;
    private const DIM_STEP as Number = 4;
    // The size values start at on a page of several: a step smaller when dimmed, to light under 10% of the
    // screen, which is what Garmin allows.
    private var _first as Number = HUGE;
    // For a value that isn't a number.
    private var _textFonts as Array<Graphics.FontDefinition> = [
        Graphics.FONT_LARGE,
        Graphics.FONT_MEDIUM,
        Graphics.FONT_SMALL,
        Graphics.FONT_TINY,
        Graphics.FONT_XTINY
    ] as Array<Graphics.FontDefinition>;

    // Between a marked label and the sides of its frame.
    private const BADGE_PAD as Number = 5;

    private var _str as Dictionary<Symbol, String> = {} as Dictionary<Symbol, String>;

    // All other text (Fonts.textFonts).
    private var _gf as Dictionary<Symbol, Graphics.FontType> = {} as Dictionary<Symbol, Graphics.FontType>;

    function initialize(model as Model) {
        View.initialize();
        _model = model;
    }

    function onLayout(dc as Graphics.Dc) as Void {
        _w = dc.getWidth();
        _h = dc.getHeight();
        _cx = _w / 2;
        _cy = _h / 2;
        _r = (_w < _h ? _w : _h) / 2;
        _s = _w / 218.0;
        _str = {
            :waitingTitle => WatchUi.loadResource(Rez.Strings.WaitingTitle) as String,
            :waitingHint => WatchUi.loadResource(Rez.Strings.WaitingHint) as String,
            :emptyTitle => WatchUi.loadResource(Rez.Strings.EmptyTitle) as String,
            :emptyHint => WatchUi.loadResource(Rez.Strings.EmptyHint) as String,
            :updateTitle => WatchUi.loadResource(Rez.Strings.UpdateTitle) as String,
            :updateWatchHint => WatchUi.loadResource(Rez.Strings.UpdateWatchHint) as String,
            :updatePluginHint => WatchUi.loadResource(Rez.Strings.UpdatePluginHint) as String,
            :updatePhoneHint => WatchUi.loadResource(Rez.Strings.UpdatePhoneHint) as String,
            :unreadableTitle => WatchUi.loadResource(Rez.Strings.UnreadableTitle) as String,
            :unreadableHint => WatchUi.loadResource(Rez.Strings.UnreadableHint) as String,
            :newerPageHint => WatchUi.loadResource(Rez.Strings.NewerPageHint) as String,
            :noData => WatchUi.loadResource(Rez.Strings.NoData) as String,
            :noBoat => WatchUi.loadResource(Rez.Strings.NoBoat) as String,
            :noCourseTitle => WatchUi.loadResource(Rez.Strings.NoCourseTitle) as String,
            :noCourseHint => WatchUi.loadResource(Rez.Strings.NoCourseHint) as String,
            :noRoute => WatchUi.loadResource(Rez.Strings.NoRoute) as String,
            :nm => WatchUi.loadResource(Rez.Strings.Nm) as String,
            :anchorUpTitle => WatchUi.loadResource(Rez.Strings.AnchorUpTitle) as String,
            :anchorUpHint => WatchUi.loadResource(Rez.Strings.AnchorUpHint) as String,
            :outside => WatchUi.loadResource(Rez.Strings.Outside) as String,
            :metres => WatchUi.loadResource(Rez.Strings.Metres) as String,
            :demo => WatchUi.loadResource(Rez.Strings.DemoMark) as String,
            :loading => WatchUi.loadResource(Rez.Strings.Loading) as String,
            :noHistoryTitle => WatchUi.loadResource(Rez.Strings.NoHistoryTitle) as String,
            :noHistoryHint => WatchUi.loadResource(Rez.Strings.NoHistoryHint) as String,
            :lastHour => WatchUi.loadResource(Rez.Strings.LastHour) as String,
            :lastHours => WatchUi.loadResource(Rez.Strings.LastHours) as String,
            :lastMinutes => WatchUi.loadResource(Rez.Strings.LastMinutes) as String,
            :gps => WatchUi.loadResource(Rez.Strings.GpsMark) as String,
            :unsaved => WatchUi.loadResource(Rez.Strings.UnsavedMark) as String,
            :maxWind => WatchUi.loadResource(Rez.Strings.MaxWind) as String,
            :averageWind => WatchUi.loadResource(Rez.Strings.AverageWind) as String,
            :averageSpeed => WatchUi.loadResource(Rez.Strings.AverageSpeed) as String,
            :sailDistance => WatchUi.loadResource(Rez.Strings.SailDistance) as String,
            :lowBattery => WatchUi.loadResource(Rez.Strings.LowBattery) as String,
            :saved => WatchUi.loadResource(Rez.Strings.SavedTitle) as String,
            :notSaved => WatchUi.loadResource(Rez.Strings.NotSavedTitle) as String,
            :leastDepth => WatchUi.loadResource(Rez.Strings.LeastDepth) as String,
            :n => "N",
            :e => "E",
            :s => "S",
            :w => "W"
        } as Dictionary<Symbol, String>;
        _brightFonts = Fonts.valueFonts(_w, true);
        _dimFonts = Screen.dims() ? Fonts.valueFonts(_w, false) : _brightFonts;
        _valueFonts = _brightFonts;
        _gf = Fonts.textFonts(_w);
    }

    function onUpdate(dc as Graphics.Dc) as Void {
        var low = Screen.lowPower();
        setPalette(_model.night);
        setDimmed(low);
        dc.setColor(_white, BLACK);
        dc.clear();

        var recorder = _model.recorder;
        var notice = recorder == null ? null : recorder.notice;
        if (notice != null) {
            drawNotice(dc, notice, low);
            return;
        }
        _bow = null;
        drawContent(dc, low);
        drawStrip(dc, low);
    }

    // The page, or what there is to say instead of one.
    private function drawContent(dc as Graphics.Dc, low as Boolean) as Void {
        if (_model.unsupportedVersion != null) {
            drawMessage(dc, str(:updateTitle), str(updateHint()));
            return;
        }
        if (!_model.hasConfig()) {
            drawWaiting(dc, low);
            return;
        }
        var page = _model.currentPage();
        if (page == null) {
            drawMessage(dc, str(:emptyTitle), str(:emptyHint));
            return;
        }

        var stale = _model.isStale();
        if (page.readable && !low && _model.graphOpen()) {
            drawHistory(dc, page, stale);
            return;
        }
        // The wind dial's rim already holds its own marks, and the course and anchor pages need its space: no ring there.
        var ring = page.readable && !low && page.layout != Protocol.LAYOUT_DIAL && page.layout != Protocol.LAYOUT_COURSE
            && page.layout != Protocol.LAYOUT_ANCHOR
            && _model.ringMode != _model.RING_OFF;
        if (ring) {
            drawRing(dc, _model.demo || stale);
        }
        if (!page.readable) {
            drawMessage(dc, str(:unreadableTitle), str(page.isNewer() ? :newerPageHint : :unreadableHint));
        } else if (page.layout == Protocol.LAYOUT_COURSE) {
            if (low) {
                drawCourseDimmed(dc, page, stale);
            } else if (_model.mapOpen()) {
                drawRouteMap(dc, page, stale);
            } else {
                drawCourse(dc, page, stale);
            }
        } else if (page.layout == Protocol.LAYOUT_ANCHOR) {
            drawAnchor(dc, page, stale, low);
        } else if (page.layout == Protocol.LAYOUT_DIAL) {
            if (low) {
                drawDialDimmed(dc, page, stale);
            } else {
                drawDial(dc, page, stale);
            }
        } else if (page.layout == Protocol.LAYOUT_TWO) {
            drawTwo(dc, page, stale, ring);
        } else if (page.layout == Protocol.LAYOUT_THREE) {
            drawThree(dc, page, stale, ring);
        } else {
            drawOne(dc, page, stale, ring);
        }

        if (!low) {
            drawPageDots(dc);
        }
    }

    private function setPalette(night as Boolean) as Void {
        if (night) {
            var n = Screen.NIGHT;
            _white = n[0];
            _grey = n[1];
            _dark = n[2];
            _orange = n[0];
            _red = Screen.NIGHT_PORT;
            _green = Screen.NIGHT_STBD;
            _blue = n[1];
            _alarm = n[0];
        } else {
            _white = WHITE;
            _grey = GREY;
            _dark = DARK;
            _orange = ORANGE;
            _red = RED;
            _green = GREEN;
            _blue = Screen.BLUE;
            _alarm = RED;
        }
        _value = _white;
        _boat = _white;
        _ground = BLACK;
    }

    // The screen dimmed (always on, AMOLED): the pages in their own colours, without the ring and the dots. Garmin limits
    // how many pixels are lit, not how bright they are, so the dial and the course show only their main values, and
    // pages of several values have thin digits (thinDigits). Everything moves a few pixels each minute, so nothing burns
    // into the screen.
    private function setDimmed(low as Boolean) as Void {
        _dimmed = low;
        _cx = _w / 2;
        _cy = _h / 2;
        _dy = 0;
        _first = low ? LARGE : HUGE;
        _valueFonts = _brightFonts;
        if (!low) {
            return;
        }
        var minute = System.getClockTime().min;
        _cx += ((minute % 5) - 2) * DIM_STEP;
        _dy = ((minute / 5) % 5 - 2) * DIM_STEP;
        _cy += _dy;
    }

    // For several values: bold ones would light too much of a dimmed screen. With a value in a zone, whose label has a
    // frame, they are a size smaller too: the watch turns the screen off when too much of it is lit.
    private function thinDigits(page as Protocol.Page) as Void {
        if (!_dimmed) {
            return;
        }
        _valueFonts = _dimFonts;
        for (var i = 0; i < page.labels.size(); i++) {
            if (_model.levelAt(page.first + i) != 0) {
                _first = MEDIUM;
            }
        }
    }

    // The dimmed wind dial: the bow, the apparent wind's speed and one wide arrow for where it comes from. The numbers
    // the page has besides that are white, so that only the arrow has a colour, and make the speed and the arrow smaller.
    private function drawDialDimmed(dc as Graphics.Dc, page as Protocol.Page, stale as Boolean) as Void {
        smooth(dc, true);
        dc.setColor(_white, Graphics.COLOR_TRANSPARENT);
        dc.setPenWidth(pen(2.8));
        dc.drawLine(_cx, y(7), _cx, y(20));
        dc.setPenWidth(1);

        var more = page.hasNumber(1) || page.hasNumber(2);
        var angle = Protocol.splitAngle(slotValue(page, 1, stale));
        if (angle[1] != null) {
            var by = inset(angle[1] as Number, 14, 25);
            dc.setColor(_orange, Graphics.COLOR_TRANSPARENT);
            dc.fillPolygon(turned([[92, 11 + by], [126, 11 + by], [124, 22 + by], [109, (more ? 33 : 49) + by], [94, 22 + by]], angle[1] as Number));
        }

        // Higher up with more numbers, so that the arrow has room under them.
        var down = more ? -4 : 14;
        drawSlotLabel(dc, page, 0, _cx, 66 + down);
        drawValue(dc, slotValue(page, 0, stale), page.units[0], _cx, 114 + down, more ? MEDIUM : LARGE, 118 * _s, slotColour(page, 0, _white));
        drawDialNumbers(dc, page, stale, 142.5, 34.5, _white, _white);
        smooth(dc, false);
    }

    // The next point and the distance to it.
    private function drawCourseDimmed(dc as Graphics.Dc, page as Protocol.Page, stale as Boolean) as Void {
        if (!stale && _model.status == 0 && noCourse(page)) {
            drawMessage(dc, str(:noCourseTitle), str(:noCourseHint));
            return;
        }
        var next = slotValue(page, Protocol.COURSE_NEXT, stale);
        var far = distance(slotValue(page, Protocol.COURSE_DIST, stale));
        if (!next.equals(Protocol.NO_VALUE)) {
            drawLabel(dc, next, _cx, 66, _grey);
        }
        drawLarge(dc, far[0], far[1], 134, HUGE, false, _white);
    }

    // ---- Pages ----

    private function slotValue(page as Protocol.Page, i as Number, stale as Boolean) as String {
        if (stale) {
            // Don't freeze the last values: they are no longer current.
            return Protocol.NO_VALUE;
        }
        return _model.valueAt(page.first + i);
    }

    // The colour of slot i's number: `usual`, or the one of the zone its value is in.
    private function slotColour(page as Protocol.Page, i as Number, usual as Number) as Number {
        var level = _model.levelAt(page.first + i);
        if (level != 0 && _dimmed) {
            // Red is too dark there. The label's frame says it.
            return _white;
        }
        return level == 0 ? usual : (level == Protocol.LEVEL_ALARM ? _alarm : _orange);
    }

    // Slot i's label. In a warning zone it has a frame, in an alarm zone it stands on a filled one, so the two differ
    // without their colours too: at night both are red. A filled one lights too much of a dimmed screen, so there an
    // alarm has a "!" in its frame.
    private function drawSlotLabel(dc as Graphics.Dc, page as Protocol.Page, i as Number, x as Numeric, baseline as Numeric) as Void {
        var level = _model.levelAt(page.first + i);
        var label = page.labels[i];
        var filled = level == Protocol.LEVEL_ALARM && !_dimmed;
        if (level == Protocol.LEVEL_ALARM && _dimmed) {
            label = "! " + label;
        }
        if (level == 0) {
            drawLabel(dc, label, x, baseline, _grey);
            return;
        }
        var colour = slotColour(page, i, _grey);
        var w = dc.getTextWidthInPixels(label, gf(:label, label)) + 2 * BADGE_PAD * _s;
        var top = y(baseline - 13.5);
        var h = 17 * _s;
        smooth(dc, true);
        // Black under a frame, over the lines of the dial's boat.
        dc.setColor(filled ? colour : BLACK, Graphics.COLOR_TRANSPARENT);
        dc.fillRoundedRectangle(x - w / 2, top, w, h, 4 * _s);
        if (!filled) {
            dc.setColor(colour, Graphics.COLOR_TRANSPARENT);
            dc.setPenWidth(pen(_dimmed ? 0.8 : 1.5));
            dc.drawRoundedRectangle(x - w / 2, top, w, h, 4 * _s);
            dc.setPenWidth(1);
        }
        smooth(dc, false);
        drawLabel(dc, label, x, baseline, filled ? BLACK : colour);
    }

    // Layout 1: one large value.
    private function drawOne(dc as Graphics.Dc, page as Protocol.Page, stale as Boolean, ring as Boolean) as Void {
        drawSlotLabel(dc, page, 0, _cx, 66);
        drawLarge(dc, slotValue(page, 0, stale), page.units[0], 134, HUGE, ring, slotColour(page, 0, _white));
    }

    // Layout 2: two values, their labels at the rim and the values either side of a line. An arrow by the
    // lower label shows which way that value has gone over the last 10 minutes.
    private function drawTwo(dc as Graphics.Dc, page as Protocol.Page, stale as Boolean, ring as Boolean) as Void {
        thinDigits(page);
        drawDivider(dc);
        drawSlotLabel(dc, page, 0, _cx, ring ? 32 : 29);
        drawLarge(dc, slotValue(page, 0, stale), page.units[0], 90.5, _first, ring, slotColour(page, 0, _white));
        drawLarge(dc, slotValue(page, 1, stale), page.units[1], 169, _first, ring, slotColour(page, 1, _white));

        var trend = _model.trendOf(page.first + 1);
        var label = page.labels[1];
        var base = 190;
        var half = dc.getTextWidthInPixels(label, gf(:label, label)) / 2;
        var arrow = trend == 0 ? 0 : 16 * _s;
        var aside = besideBow(half, arrow);
        var middle = _cx + (trend == 0 ? 0 : 6 * _s) + aside;
        if (aside != 0) {
            // Out there it would stand on the ring's lines.
            dc.setColor(BLACK, Graphics.COLOR_TRANSPARENT);
            dc.fillRectangle(middle - half - arrow - 2 * _s, y(base - 12), 2 * half + arrow + 4 * _s, 14 * _s);
        }
        drawSlotLabel(dc, page, 1, middle, base);
        if (trend != 0) {
            smooth(dc, true);
            var x = middle - 6 * _s - half - (_model.levelAt(page.first + 1) == 0 ? 5 : 5 + BADGE_PAD) * _s;
            dc.setColor(_white, Graphics.COLOR_TRANSPARENT);
            dc.fillPolygon(shape([[-5, 3.5], [5, 3.5], [0, -4]], x.toFloat(), y(base - 5), trend > 0 ? 0 : 180));
            smooth(dc, false);
        }
    }

    // How far the lower label moves aside (px) for a bow marker that has moved in above the strip. The label
    // reaches `half` px from its middle, and `arrow` px more on the left.
    private function besideBow(half as Numeric, arrow as Numeric) as Numeric {
        var bow = _bow;
        if (bow == null || inset(bow, 18, 20) == 0.0) {
            return 0;
        }
        var off = rim(bow, 82)[0] - _cx;
        var over = half + (off < 0 ? arrow : 0) + 14 * _s - off.abs();
        // A long label stays on the screen, partly under the marker.
        var most = chord(190, 107) / 2 - half - (off >= 0 ? arrow : 0);
        if (over > most) {
            over = most;
        }
        return over <= 0 ? 0 : (off >= 0 ? -over : over);
    }

    // Layout 4: one large value on top, two small ones side by side below it.
    private function drawThree(dc as Graphics.Dc, page as Protocol.Page, stale as Boolean, ring as Boolean) as Void {
        thinDigits(page);
        drawDivider(dc);
        dc.drawLine(_cx, y(120), _cx, y(180));
        drawSlotLabel(dc, page, 0, _cx, ring ? 32 : 29);
        drawLarge(dc, slotValue(page, 0, stale), page.units[0], 90.5, _first, ring, slotColour(page, 0, _white));
        for (var i = 0; i < 2; i++) {
            drawCell(dc, slotValue(page, 1 + i, stale), page.units[1 + i], page, 1 + i, i, 154.3, 42.5, _white);
        }
    }

    private function drawDivider(dc as Graphics.Dc) as Void {
        dc.setColor(_dark, Graphics.COLOR_TRANSPARENT);
        dc.setPenWidth(1);
        dc.drawLine(22 * _s, _cy, _w - 22 * _s, _cy);
    }

    // Layout 3: wind dial, bow up. Slots: apparent wind speed, apparent wind angle, true wind speed,
    // true wind angle. The angles read "38° S@38": text before "@", angle after it, positive to starboard.
    // Both winds have the same marker, lettered: A, orange, the apparent wind and T, light blue, the true.
    // The apparent speed is the only number, in the middle of the dial, unless the page has the apparent angle
    // or the true speed as one too: those are small, under it, in their markers' colours.
    private function drawDial(dc as Graphics.Dc, page as Protocol.Page, stale as Boolean) as Void {
        smooth(dc, true);
        drawTicks(dc, 0, false, _model.demo || stale, [] as Array<[Number, Number]>);

        // Port (red) and starboard (green) sectors, 20° to 60° off the bow.
        // drawArc: 0° at 3 o'clock, counter-clockwise; bow-relative a -> 90 - a.
        dc.setPenWidth(pen(6.7));
        dc.setColor(_red, Graphics.COLOR_TRANSPARENT);
        dc.drawArc(_cx, _cy, 104 * _s, Graphics.ARC_CLOCKWISE, 150, 110);
        dc.setColor(_green, Graphics.COLOR_TRANSPARENT);
        dc.drawArc(_cx, _cy, 104 * _s, Graphics.ARC_CLOCKWISE, 70, 30);

        // Bow mark.
        dc.setColor(_white, Graphics.COLOR_TRANSPARENT);
        dc.setPenWidth(pen(2.8));
        dc.drawLine(_cx, y(2.5), _cx, y(16.5));
        dc.setPenWidth(1);

        var showAngle = page.hasNumber(1);
        var showTrue = page.hasNumber(2);
        if (!showAngle && !showTrue) {
            drawHull(dc, page.labels[0]);
        }

        // The polar's target angle on each tack, under the wind markers: T fits over it on target.
        var target = _model.currentTargetAngle();
        if (target != null) {
            drawTargetLine(dc, target);
            drawTargetLine(dc, -target);
        }

        var trueAngle = Protocol.splitAngle(slotValue(page, 3, stale))[1];
        if (trueAngle != null) {
            // Green on target. At night too the day's green: the muted one would make the marker fade when it
            // should stand out.
            drawWindMarker(dc, trueAngle, "T", _model.onTarget(trueAngle) ? GREEN : _blue);
        }
        var angle = Protocol.splitAngle(slotValue(page, 1, stale));
        if (angle[1] != null) {
            drawWindMarker(dc, angle[1] as Number, "A", _orange);
        }

        var down = showAngle || showTrue ? 0 : 14;
        drawSlotLabel(dc, page, 0, _cx, 66 + down);
        drawValue(dc, slotValue(page, 0, stale), page.units[0], _cx, 114 + down, LARGE, 118 * _s, slotColour(page, 0, _white));

        drawDialNumbers(dc, page, stale, 146.5, 32.4, _orange, _blue);
        smooth(dc, false);
    }

    // The apparent angle and the true speed under the dial's large number, if the page has them as numbers: side by side,
    // each `apart` from the middle, or one in the middle.
    private function drawDialNumbers(dc as Graphics.Dc, page as Protocol.Page, stale as Boolean, baseline as Float, apart as Float,
            angleColour as Number, trueColour as Number) as Void {
        var showAngle = page.hasNumber(1);
        var showTrue = page.hasNumber(2);
        var off = showAngle && showTrue ? apart : 0.0;
        if (showAngle) {
            // "38° S": the marker already shows the side.
            var text = Protocol.splitAngle(slotValue(page, 1, stale))[0];
            var degree = text.find("°");
            if (degree != null) {
                text = text.substring(0, degree + 1) as String;
            }
            drawCell(dc, text, page.units[1], page, 1, 0, baseline, off, angleColour);
        }
        if (showTrue) {
            // The unit is the large value's, unless it differs.
            var unit = page.units[2];
            drawCell(dc, slotValue(page, 2, stale), unit.equals(page.units[0]) ? "" : unit, page, 2, 1, baseline, off, trueColour);
        }
    }

    // The boat seen from above, bow up, behind the dial's one number: a line that stops over the digits and goes
    // on under them. Over the label too when that is wider than the hull there.
    private function drawHull(dc as Graphics.Dc, label as String) as Void {
        dc.setPenWidth(pen(1.7));
        dc.setColor(_model.night ? _dark : Screen.HULL, Graphics.COLOR_TRANSPARENT);
        var wide = dc.getTextWidthInPixels(label, gf(:label, label)) > 46 * _s;
        drawBothSides(dc, HULL_BOW, wide ? HULL_LABEL : HULL_BOW.size());
        drawBothSides(dc, HULL_STERN, HULL_STERN.size());
        dc.setPenWidth(1);
    }

    // The first `count` of `points` joined, on both sides of the middle.
    private function drawBothSides(dc as Graphics.Dc, points as Array<Array<Numeric>>, count as Number) as Void {
        for (var i = 1; i < count; i++) {
            var a = points[i - 1];
            var b = points[i];
            for (var side = -1; side <= 1; side += 2) {
                dc.drawLine(_cx + side * a[0] * _s, y(a[1]), _cx + side * b[0] * _s, y(b[1]));
            }
        }
    }

    // A white line across the rim, longer than the ticks and with a black edge against them and the sectors.
    private function drawTargetLine(dc as Graphics.Dc, degrees as Number) as Void {
        // Shorter near the strip, from the outside.
        var from = inset(degrees, 18, 20);
        dc.setColor(BLACK, Graphics.COLOR_TRANSPARENT);
        dc.fillPolygon(turned([[105.6, from], [112.4, from], [112.4, 29], [105.6, 29]], degrees));
        dc.setColor(_white, Graphics.COLOR_TRANSPARENT);
        dc.fillPolygon(turned([[107.4, from], [110.6, from], [110.6, 27.5], [107.4, 27.5]], degrees));
    }

    private function drawWindMarker(dc as Graphics.Dc, degrees as Number, letter as String, colour as Number) as Void {
        var by = inset(degrees, 12, 20);
        dc.setColor(BLACK, Graphics.COLOR_TRANSPARENT);
        dc.fillPolygon(turned([[94.7, 8.4 + by], [123.3, 8.4 + by], [121.6, 26 + by], [109, 49.5 + by], [96.4, 26 + by]], degrees));
        dc.setColor(colour, Graphics.COLOR_TRANSPARENT);
        dc.fillPolygon(turned([[96.9, 10.2 + by], [121.1, 10.2 + by], [119.3, 25.2 + by], [109, 45.3 + by], [98.7, 25.2 + by]], degrees));
        var at = rim(degrees, 90.6 - by);
        dc.setColor(BLACK, Graphics.COLOR_TRANSPARENT);
        drawLetter(dc, at, letter);
    }

    // A bold capital with its middle at a point.
    private function drawLetter(dc as Graphics.Dc, at as [Float, Float], letter as String) as Void {
        var font = gf(:letter, letter);
        dc.drawText(at[0], at[1] + 5.4 * _s - ascent(dc, font), font, letter, Graphics.TEXT_JUSTIFY_CENTER);
    }

    // The rim's ticks, every 10° and stronger every 30°, for the bearing `up` at the top; with `letters`
    // N, E, S and W stand in for theirs, upright. Nothing under the page dots, the strip at the bottom (`wide`
    // when it holds more than a word) or the AIS `targets`.
    private function drawTicks(dc as Graphics.Dc, up as Number, letters as Boolean, wide as Boolean,
            targets as Array<[Number, Number]>) as Void {
        var dots = dotsReach();
        var target = _model.currentTargetAngle();
        for (var bearing = 0; bearing < 360; bearing += 10) {
            var a = ((bearing - up) % 360 + 360) % 360;
            if (dots > 0 && (a - 270).abs() < dots + 3) {
                continue;
            }
            var letter = letters && bearing % 90 == 0;
            // A letter is wider than a tick.
            if ((a - 180).abs() < (wide || letter ? 26 : 16)) {
                continue;
            }
            if (underTarget(bearing, letter ? 8 : 3, targets)) {
                continue;
            }
            var major = bearing % 30 == 0;
            if (letter) {
                dc.setColor(bearing == 0 ? _white : _grey, Graphics.COLOR_TRANSPARENT);
                drawLetter(dc, rim(a, 98.4), str([:n, :e, :s, :w][bearing / 90]));
                continue;
            }
            if (!letters && (a == 0 || (a >= 20 && a <= 60) || (a >= 300 && a <= 340))) {
                // The dial's bow mark and sectors.
                continue;
            }
            if (!letters && target != null && ((a > 180 ? 360 - a : a) - target).abs() < 5) {
                // Too close to a target line to tell them apart.
                continue;
            }
            var from = rim(a, major ? 95 : 99.5);
            var to = rim(a, 106.2);
            dc.setPenWidth(pen(major ? 2.2 : 1.4));
            dc.setColor(major ? _grey : _dark, Graphics.COLOR_TRANSPARENT);
            dc.drawLine(from[0], from[1], to[0], to[1]);
        }
        dc.setPenWidth(1);
    }

    // ---- History graph ----

    // One value and its last hours, after a tap on it: the value on top, still live, and under it the
    // curve from edge to edge, filled to the bottom of the screen. The highest and lowest points have
    // a dot and their number. "Tap for history" on the design canvas; coordinates are 218 px.
    private const GRAPH_TOP as Number = 112;
    private const GRAPH_BOTTOM as Number = 162;

    private function drawHistory(dc as Graphics.Dc, page as Protocol.Page, stale as Boolean) as Void {
        var entry = _model.graphEntry;
        if (entry == null) {
            return;
        }
        var i = entry - page.first;
        var h = _model.currentHistory();
        var missing = _model.historyMissing();
        smooth(dc, true);

        var from = 0;
        if (missing) {
            drawRun(dc, [str(:noHistoryTitle)] as Array<String>, [gf(:graphTitle, str(:noHistoryTitle))] as Array<Graphics.FontType>, [_white] as Array<Number>, 140, 200 * _s);
            drawRun(dc, [str(:noHistoryHint)] as Array<String>, [gf(:graphHint, str(:noHistoryHint))] as Array<Graphics.FontType>, [_grey] as Array<Number>, 161, 200 * _s);
        } else if (h == null) {
            drawDashes(dc, 0, _w, 137);
            drawRun(dc, [str(:loading)] as Array<String>, [gf(:graphHint, str(:loading))] as Array<Graphics.FontType>, [_grey] as Array<Number>, 168, 200 * _s);
        } else {
            var colours = _model.night ? Screen.GRAPH_NIGHT : (h.water ? Screen.GRAPH_WATER : Screen.GRAPH_OTHER);
            _value = colours[0];
            from = drawCurve(dc, h, colours);
        }

        if (_model.levelAt(entry) == 0) {
            drawRun(dc, [page.labels[i]] as Array<String>, [gf(:graphLabel, page.labels[i])] as Array<Graphics.FontType>, [_grey] as Array<Number>, 32, 120 * _s);
        } else {
            drawSlotLabel(dc, page, i, _cx, 32);
        }
        // The curve's colour, white without one.
        drawLarge(dc, slotValue(page, i, stale), page.units[i], 82, LARGE, false, _value);

        // The strip keeps its place under the curve's fill.
        dc.setColor(BLACK, Graphics.COLOR_TRANSPARENT);
        dc.fillRectangle(0, y(STRIP_TOP), _w, _h - y(STRIP_TOP));
        if (!stale && _model.status == 0) {
            var span = spanText(h != null && !missing ? h.minutes : _model.graphHours * 60);
            var font = gf(:graphSpan, span);
            dc.setColor(_white, Graphics.COLOR_TRANSPARENT);
            if (from > _cx) {
                // Only the newest part has a curve: the text goes in the empty space before it, over the dashes.
                dc.drawText((from + 18 * _s) / 2, y(142) - ascent(dc, font), font, span, Graphics.TEXT_JUSTIFY_CENTER);
            } else {
                dc.drawText(_cx, y(194) - ascent(dc, font), font, span, Graphics.TEXT_JUSTIFY_CENTER);
            }
        }
        smooth(dc, false);
    }

    // "LAST HOUR", "LAST 6 H", or "LAST 12 MIN" when there is nothing older.
    private function spanText(minutes as Number) as String {
        if (minutes == 60) {
            return str(:lastHour);
        }
        return minutes < 90 ? Lang.format(str(:lastMinutes), [minutes]) : Lang.format(str(:lastHours), [(minutes + 30) / 60]);
    }

    // Returns where the curve starts, in px.
    private function drawCurve(dc as Graphics.Dc, h as Protocol.History, colours as Array<Number>) as Number {
        var points = h.points;
        var n = points.size();
        var xs = [] as Array<Number>;
        var ys = [] as Array<Number>;
        for (var i = 0; i < n; i++) {
            var p = points[i];
            xs.add((_w - 1) * i / (n - 1));
            ys.add(p == null ? -1 : y(GRAPH_BOTTOM - (GRAPH_BOTTOM - GRAPH_TOP) * p / 100.0).toNumber());
        }

        // The fill over the whole width, then black over what isn't under the curve.
        var top = y(GRAPH_TOP).toNumber();
        var bands = Screen.GRAPH_BANDS;
        for (var b = 0; b < bands; b++) {
            var y1 = top + (_h - top) * b / bands;
            var bandH = top + (_h - top) * (b + 1) / bands - y1;
            var fill = blend(colours[1], colours[2], b, bands);
            dc.setColor(fill, Graphics.COLOR_TRANSPARENT);
            dc.fillRectangle(0, y1, _w, bandH);
            // A faint line at each quarter of the time, clear of the text at the bottom.
            if (Screen.ROOMY && y1 + bandH <= y(189)) {
                dc.setColor(blend(fill, WHITE, 1, 8), Graphics.COLOR_TRANSPARENT);
                for (var q = 1; q < 4; q++) {
                    dc.fillRectangle(_w * q / 4 - 1, y1, 2, bandH);
                }
            }
        }
        var start = -1;
        var gapFrom = 0;
        var i = 0;
        while (i < n) {
            if (ys[i] < 0) {
                i++;
                continue;
            }
            var first = i;
            while (i + 1 < n && ys[i + 1] >= 0) {
                i++;
            }
            if (start < 0) {
                start = xs[first];
            }
            blank(dc, gapFrom, xs[first], top);
            dc.setColor(BLACK, Graphics.COLOR_TRANSPARENT);
            for (var j = first; j < i; j++) {
                // One pixel wider than the step, so that no line of fill shows between two pieces.
                var x2 = xs[j + 1] + 1;
                dc.fillPolygon([[xs[j], top - 4], [x2, top - 4], [x2, ys[j + 1]], [xs[j], ys[j]]] as Array<Graphics.Point2D>);
            }
            gapFrom = xs[i];
            i++;
        }
        blank(dc, gapFrom, _w, top);

        // The line. A point alone is a dot of the same width.
        dc.setPenWidth(pen(Screen.ROOMY ? 2.3 : 3));
        dc.setColor(colours[0], Graphics.COLOR_TRANSPARENT);
        for (i = 0; i < n; i++) {
            if (ys[i] < 0) {
                continue;
            }
            dc.fillCircle(xs[i], ys[i], 1.1 * _s);
            if (i > 0 && ys[i - 1] >= 0) {
                dc.drawLine(xs[i - 1], ys[i - 1], xs[i], ys[i]);
            }
        }
        dc.setPenWidth(1);

        // The highest and the lowest: the sender has only one of each, and none on a flat curve.
        var high = points.indexOf(100);
        var low = points.indexOf(0);
        if (high >= 0) {
            drawExtreme(dc, xs[high], ys[high], h.high, -8);
        }
        if (low >= 0) {
            drawExtreme(dc, xs[low], ys[low], h.low, 21);
        }
        return start;
    }

    // No data between two points: black, with a dashed line.
    private function blank(dc as Graphics.Dc, from as Number, to as Number, top as Number) as Void {
        if (to - from < 2) {
            return;
        }
        dc.setColor(BLACK, Graphics.COLOR_TRANSPARENT);
        dc.fillRectangle(from, top, to - from, _h - top);
        drawDashes(dc, from, to, 150);
    }

    private function drawDashes(dc as Graphics.Dc, from as Number, to as Number, at as Number) as Void {
        dc.setColor(_dark, Graphics.COLOR_TRANSPARENT);
        var dash = pen(3);
        for (var x = from; x < to; x += 3 * dash) {
            dc.fillRectangle(x, y(at), x + dash > to ? to - x : dash, pen(2));
        }
    }

    // A dot with its number: the number's baseline is `off` (218 px) from the dot, kept inside the round screen.
    private function drawExtreme(dc as Graphics.Dc, x as Number, dotY as Number, text as String, off as Number) as Void {
        dc.setColor(BLACK, Graphics.COLOR_TRANSPARENT);
        dc.fillCircle(x, dotY, 4.5 * _s);
        dc.setColor(_white, Graphics.COLOR_TRANSPARENT);
        dc.fillCircle(x, dotY, 3 * _s);

        var font = gf(:graphNumber, text);
        var base = dotY + off * _s;
        var top = base - ascent(dc, font);
        // chordWidth also leaves room for the page dots.
        var room = (chordWidth(top, base) - dc.getTextWidthInPixels(text, font)) / 2;
        var at = clamp(x, (_cx - room).toNumber(), (_cx + room).toNumber());
        dc.drawText(at, top, font, text, Graphics.TEXT_JUSTIFY_CENTER);
    }

    // The colour `step` of `steps` on the way from a to b.
    private function blend(a as Number, b as Number, step as Number, steps as Number) as Number {
        var out = 0;
        for (var shift = 16; shift >= 0; shift -= 8) {
            var ca = (a >> shift) & 0xFF;
            var cb = (b >> shift) & 0xFF;
            out |= (ca + (cb - ca) * step / steps) << shift;
        }
        return out;
    }

    // ---- Course page ----

    // Layout 5: the next turn. A line with the turn at its top, and the boat on it, coming up it over the last
    // nautical mile (entry 7). Beside it the minutes, large, over the distance. For the last NEAR_MIN minutes the
    // turn has its colour, green to starboard and red to port, and the new course takes the minutes' place.
    //
    // Without a time, as while the next point falls behind, the distance is large instead. Once the boat has gone
    // away from the point for a while (Model.movingAway), an arrow to it replaces the turn. When no leg follows, the
    // destination's mark is at the top of the line.
    //
    // No course set (every entry an em dash): "No course". Values no longer current or no boat: only
    // a dash, and the status line says why.
    private function drawCourse(dc as Graphics.Dc, page as Protocol.Page, stale as Boolean) as Void {
        smooth(dc, true);
        if (stale || _model.status != 0) {
            drawDash(dc, _cx, y(135), 30 * _s);
            smooth(dc, false);
            return;
        }
        if (noCourse(page)) {
            smooth(dc, false);
            drawMessage(dc, str(:noCourseTitle), str(:noCourseHint));
            return;
        }

        var far = distance(course(page, Protocol.COURSE_DIST));
        var brg = Protocol.toInt(course(page, Protocol.COURSE_BRG));
        if (brg != null && _model.movingAway()) {
            drawWayBack(dc, brg, far, course(page, Protocol.COURSE_NEXT));
            smooth(dc, false);
            return;
        }

        var turn = Protocol.splitAngle(course(page, Protocol.COURSE_TURN))[1];
        var then = course(page, Protocol.COURSE_THEN);
        var time = Protocol.split(course(page, Protocol.COURSE_TTG), " ");
        var minutes = time.size() == 2 ? Protocol.toInt(time[0]) : null;
        var near = turn != null && minutes != null && minutes <= NEAR_MIN;
        drawTurn(dc, turn, near, Protocol.toInt(course(page, Protocol.COURSE_RING)));

        if (near && !then.equals(Protocol.NO_VALUE)) {
            // Its degree sign reaches in over the boat's bow, where there is room.
            drawValue(dc, then, "", px(COURSE_X), 135.3, LARGE, 104 * _s, _white);
        } else if (time.size() == 3) {
            drawHours(dc, time[0], time[1], time[2], px(60), 135.3, 98 * _s);
        } else if (minutes != null) {
            drawValueAt(dc, minutes.toString(), time[1], px(COURSE_X), px(62.6), 135.3, LARGE, 94 * _s, _white);
        } else {
            drawValueAt(dc, far[0], far[1], px(COURSE_X), px(60), 135.3, LARGE, 98 * _s, _white);
            smooth(dc, false);
            return;
        }
        drawValueAt(dc, far[0], far[1], px(COURSE_X), px(67), 167.7, CELL, 86 * _s, _white);
        smooth(dc, false);
    }

    private const NEAR_MIN as Number = 2;
    // The middle of the numbers beside the line (218 px).
    private const COURSE_X as Float = 54.0;
    // The line on the course page: its middle, its lower end and half its width (218 px).
    private const LINE_X as Float = 129.7;
    private const LINE_END as Float = 186.7;
    private const LINE_HALF as Float = 8.4;

    // The line with the turn (degrees, clockwise) or, when null, the destination at its top. The boat stands at
    // `share` percent of the last nautical mile; the line behind it is dark.
    private function drawTurn(dc as Graphics.Dc, turn as Number or Null, near as Boolean, share as Number or Null) as Void {
        var night = _model.night;
        // At night the brightest red is kept for the boat, the numbers and the turn that is close.
        var ahead = night ? (near ? _red : _grey) : _white;
        // Past 120° the arrow would run into the line.
        var a = turn == null ? 0 : clamp(turn, -120, 120);
        var cos = Math.cos(Math.toRadians(a));
        // Shorter straight ahead, to stay on the screen, and past the beam, to stay clear of the numbers.
        var length = 57.6;
        if (cos > 0 && length * cos > 44.2) {
            length = 44.2 / cos;
        } else if (a.abs() > 90) {
            length -= (a.abs() - 90) * 0.25;
        }
        var top = 51.4;
        var head = [[-21.1, 24.7 - length], [21.1, 24.7 - length], [0, -3.1 - length]];
        if (turn != null) {
            while (top < 95 && nearRim(head, top, a)) {
                top += 1;
            }
        }

        var mark = top + (turn == null ? 43.6 : 29.1);
        var boat = mark + (share == null ? 1.0 : clamp(share, 0, 100) / 100.0) * (LINE_END - 14.5 - mark);
        dc.setColor(night ? _dark : Screen.COURSE_TRACK, Graphics.COLOR_TRANSPARENT);
        dc.fillPolygon(shape(lineTo(LINE_END - boat), px(LINE_X), y(boat), 0));
        dc.setColor(ahead, Graphics.COLOR_TRANSPARENT);
        dc.fillPolygon(shape(lineTo(boat - top), px(LINE_X), y(top), 0));

        if (turn == null) {
            drawDestination(dc, px(LINE_X), y(top), 2.4, _white);
        } else {
            var colour = ahead;
            if (near) {
                colour = night || turn == 0 ? _white : (turn > 0 ? _green : _red);
            }
            dc.setColor(colour, Graphics.COLOR_TRANSPARENT);
            dc.fillCircle(px(LINE_X), y(top), LINE_HALF * _s);
            dc.fillPolygon(shape(lineTo(23.1 - length), px(LINE_X), y(top), a));
            dc.fillPolygon(shape(head, px(LINE_X), y(top), a));
        }
        drawChevron(dc, [[[0, -20.8], [18.5, 18.9], [0, 10.6], [-18.5, 18.9]], [[0, -16.8], [15.1, 15.7], [0, 7.8], [-15.1, 15.7]]], px(LINE_X), y(boat), 0);
    }

    // A piece of the course page's line, from (0, 0) down to `end`. All of them are drawn as polygons: a rectangle is
    // rounded to whole px another way, which leaves a step where they meet.
    private function lineTo(end as Numeric) as Array<Array<Numeric>> {
        return [[-LINE_HALF, 0], [LINE_HALF, 0], [LINE_HALF, end], [-LINE_HALF, end]] as Array<Array<Numeric>>;
    }

    // Whether an arrowhead turned by `degrees` around the line's top comes too close to the upper rim.
    private function nearRim(head as Array<Array<Numeric>>, top as Float, degrees as Number) as Boolean {
        var sin = Math.sin(Math.toRadians(degrees));
        var cos = Math.cos(Math.toRadians(degrees));
        for (var i = 0; i < head.size(); i++) {
            var dx = LINE_X + head[i][0] * cos - head[i][1] * sin - 109;
            var dy = top + head[i][0] * sin + head[i][1] * cos - 109;
            if (dy < 0 && dx * dx + dy * dy > 89.4 * 89.4) {
                return true;
            }
        }
        return false;
    }

    // Moving away: where the next point lies from the bow, how far, and its name.
    private function drawWayBack(dc as Graphics.Dc, brg as Number, far as [String, String], name as String) as Void {
        dc.setColor(_orange, Graphics.COLOR_TRANSPARENT);
        dc.fillPolygon(shape([[0, -36.9], [23.5, -7.8], [-23.5, -7.8]], px(109), y(60.4), brg));
        dc.fillPolygon(shape([[-8.4, -8.8], [8.4, -8.8], [8.4, 33.5], [-8.4, 33.5]], px(109), y(60.4), brg));
        drawValue(dc, far[0], far[1], _cx, 157.6, HUGE, 180 * _s, _white);
        if (!name.equals(Protocol.NO_VALUE)) {
            drawLabel(dc, name, _cx, 182, _grey);
        }
    }

    // "1 h 05": both numbers large, centred on cx, in the first size from LARGE down that is at most maxW wide.
    private function drawHours(dc as Graphics.Dc, hours as String, unit as String, minutes as String, cx as Numeric, baseline as Numeric, maxW as Numeric) as Void {
        var gap = 2 * _s;
        var small = unitFont(LARGE, unit);
        var unitW = dc.getTextWidthInPixels(unit, small) + 2 * gap;
        var size = LARGE;
        while (size < CELL && dc.getTextWidthInPixels(hours + minutes, _valueFonts[size]) + unitW > maxW) {
            size++;
        }
        var font = _valueFonts[size];
        var hoursW = dc.getTextWidthInPixels(hours, font);
        var x = cx - (hoursW + unitW + dc.getTextWidthInPixels(minutes, font)) / 2.0;
        var top = y(baseline) - ascent(dc, font);
        dc.setColor(_white, Graphics.COLOR_TRANSPARENT);
        dc.drawText(x, top, font, hours, Graphics.TEXT_JUSTIFY_LEFT);
        dc.drawText(x + hoursW + unitW, top, font, minutes, Graphics.TEXT_JUSTIFY_LEFT);
        dc.setColor(_grey, Graphics.COLOR_TRANSPARENT);
        dc.drawText(x + hoursW + gap, y(baseline) - ascent(dc, small), small, unit, Graphics.TEXT_JUSTIFY_LEFT);
    }

    // The route map, after a tap on the course page: north up, on the whole screen. Only the planned route is
    // drawn, never a line to or from the boat: the map has no land, so such a line could cross some. It is dark
    // as far as the boat has come along it and white from there on; the next point is an orange ring, the
    // destination a ring with a dot, both with their names, and the boat a chevron turned to its heading. At the
    // bottom the arrival time and the distance left.
    private function drawRouteMap(dc as Graphics.Dc, page as Protocol.Page, stale as Boolean) as Void {
        smooth(dc, true);
        dc.setColor(_grey, Graphics.COLOR_TRANSPARENT);
        drawLetter(dc, [_cx.toFloat(), y(11.4)], str(:n));

        drawRoute(dc, page, stale);

        if (!stale && _model.status == 0) {
            // On one line: under it is the strip.
            var eta = course(page, Protocol.COURSE_ETA);
            var left = distance(course(page, Protocol.COURSE_LEFT));
            var far = left[0] + " " + left[1];
            if (left[0].equals(Protocol.NO_VALUE)) {
                drawValue(dc, eta, "", _cx, 190, CELL, 110 * _s, _white);
            } else if (eta.equals(Protocol.NO_VALUE)) {
                drawLabel(dc, far, _cx, 190, _grey);
            } else {
                var farW = dc.getTextWidthInPixels(far, gf(:label, far));
                var gap = 6 * _s;
                var etaW = 130 * _s - farW - gap;
                var used = valueWidth(dc, valueParts(eta, ""), CELL);
                etaW = used < etaW ? used : etaW;
                var x = _cx - (etaW + gap + farW) / 2;
                drawValue(dc, eta, "", x + etaW / 2, 190, CELL, etaW, _white);
                drawLabel(dc, far, x + etaW + gap + farW / 2, 190, _grey);
            }
        }
        smooth(dc, false);
    }

    // The route as large as the round screen allows above the arrival time, the boat included (kept near
    // the route). "No route" without one, or when entry 11 names another route.
    // Without the boat's place (no data, or no position) the whole route is drawn white.
    private function drawRoute(dc as Graphics.Dc, page as Protocol.Page, stale as Boolean) as Void {
        var route = _model.route;
        var pos = Protocol.parsePos(slotValue(page, Protocol.COURSE_POS, stale));
        if (route == null || route.size() == 0 || (pos != null && pos[0] != route.id)) {
            drawLabel(dc, str(:noRoute), _cx, 108, _grey);
            return;
        }
        var xs = route.xs;
        var ys = route.ys;
        var n = xs.size();

        // Bounds of the points.
        var minX = xs[0];
        var maxX = xs[0];
        var minY = ys[0];
        var maxY = ys[0];
        for (var i = 1; i < n; i++) {
            minX = xs[i] < minX ? xs[i] : minX;
            maxX = xs[i] > maxX ? xs[i] : maxX;
            minY = ys[i] < minY ? ys[i] : minY;
            maxY = ys[i] > maxY ? ys[i] : maxY;
        }
        // The boat, often well outside the route's frame ("-220:327" far off it), is kept within a
        // quarter of the route's size of it, and the bounds grow to hold it: the map stays on the screen,
        // clear of the text, and the route never shrinks to a dot.
        var boatX = 0;
        var boatY = 0;
        if (pos != null) {
            var span = (maxX - minX) > (maxY - minY) ? (maxX - minX) : (maxY - minY);
            var margin = span > 0 ? span / 4 : 100;
            boatX = clamp(pos[2], minX - margin, maxX + margin);
            boatY = clamp(pos[3], minY - margin, maxY + margin);
            minX = boatX < minX ? boatX : minX;
            maxX = boatX > maxX ? boatX : maxX;
            minY = boatY < minY ? boatY : minY;
            maxY = boatY > maxY ? boatY : maxY;
        }
        var midX = (minX + maxX) / 2.0;
        var midY = (minY + maxY) / 2.0;
        var k = mapScale(xs, ys, midX, midY, maxX - minX, maxY - minY, pos == null ? null : [boatX, boatY] as [Number, Number]);

        var sx = new Array<Float>[n];
        var sy = new Array<Float>[n];
        for (var i = 0; i < n; i++) {
            sx[i] = (_cx + (xs[i] - midX) * k).toFloat();
            sy[i] = (y(MAP_Y) + (ys[i] - midY) * k).toFloat();
        }

        // Without the boat's place everything is ahead.
        var next = pos == null ? 0 : (pos[1] < n ? pos[1] : n - 1);
        var bx = (_cx + (boatX - midX) * k).toFloat();
        var by = (y(MAP_Y) + (boatY - midY) * k).toFloat();
        // At night the next point and the boat are the brightest.
        var ahead = _model.night ? _grey : _white;
        drawPolyline(dc, sx, sy, next, n - 1, 5.2, ahead);
        if (pos != null && next > 0) {
            // The leg the boat is on, up to the place on it nearest the boat, and from there.
            var at = alongLeg(sx[next - 1], sy[next - 1], sx[next], sy[next], bx, by);
            drawThickPx(dc, at[0], at[1], sx[next], sy[next], 5.2, ahead);
            drawPolyline(dc, sx, sy, 0, next - 1, 5.2, _dark);
            drawThickPx(dc, sx[next - 1], sy[next - 1], at[0], at[1], 5.2, _dark);
        }

        // Points closer together than this would run into each other: the line says enough.
        var apart = 14 * _s;
        var last = pos == null ? 0 : next;
        for (var i = 1; i < n - 1; i++) {
            if (i < next) {
                dc.setColor(_dark, Graphics.COLOR_TRANSPARENT);
                dc.fillCircle(sx[i], sy[i], 4.4 * _s);
            } else if (i != next && gapBetween(sx, sy, i, last) >= apart && gapBetween(sx, sy, i, n - 1) >= apart) {
                drawWaypoint(dc, sx[i], sy[i], 5.2, 3, ahead);
                last = i;
            }
        }
        if (next < n - 1 || pos == null) {
            drawDestination(dc, sx[n - 1], sy[n - 1], 1, ahead);
        }
        if (pos != null) {
            drawWaypoint(dc, sx[next], sy[next], 6.8, 4, _orange);
            drawBoat(dc, bx, by);
        }

        // Names, each where it covers the least of the route.
        var taken = null as Array<Float> or Null;
        if (pos != null) {
            taken = drawName(dc, course(page, Protocol.COURSE_NEXT), next, _orange, sx, sy, [bx, by] as [Float, Float], null);
        }
        if (next < n - 1 || pos == null) {
            drawName(dc, slotValue(page, Protocol.COURSE_DEST, stale), n - 1, ahead, sx, sy, pos == null ? null : [bx, by] as [Float, Float], taken);
        }
    }

    // The middle of the map (218 px), and how far from the screen's middle it may reach.
    private const MAP_Y as Number = 92;
    private const MAP_R as Number = 92;

    // The largest scale at which every point, and the boat, is on the round screen and above the arrival time.
    private function mapScale(xs as Array<Number>, ys as Array<Number>, midX as Float, midY as Float, w as Number, h as Number,
            boat as [Number, Number] or Null) as Float {
        var k = 0.0;
        if (w > 0) {
            k = 178 * _s / w;
        }
        if (h > 0 && (k == 0.0 || 130 * _s / h < k)) {
            k = 130 * _s / h;
        }
        var r = MAP_R * _s;
        var down = (MAP_Y - 109) * _s;
        for (var i = 0; i <= xs.size(); i++) {
            var dx = 0.0;
            var dy = 0.0;
            if (i < xs.size()) {
                dx = xs[i] - midX;
                dy = ys[i] - midY;
            } else if (boat != null) {
                dx = boat[0] - midX;
                dy = boat[1] - midY;
            }
            // |k * (dx, dy) + (0, down)| = r, solved for k.
            var a = dx * dx + dy * dy;
            if (a > 0) {
                var b = dy * down;
                var most = (-b + Math.sqrt(b * b + a * (r * r - down * down))) / a;
                k = most < k ? most : k;
            }
        }
        return k.toFloat();
    }

    // The point nearest (x, yy) on the line between two points.
    private function alongLeg(x1 as Float, y1 as Float, x2 as Float, y2 as Float, x as Float, yy as Float) as [Float, Float] {
        var dx = x2 - x1;
        var dy = y2 - y1;
        var square = dx * dx + dy * dy;
        var t = square > 0 ? ((x - x1) * dx + (yy - y1) * dy) / square : 0.0;
        t = t < 0 ? 0.0 : (t > 1 ? 1.0 : t);
        return [x1 + t * dx, y1 + t * dy];
    }

    private function gapBetween(sx as Array<Float>, sy as Array<Float>, i as Number, j as Number) as Float {
        var dx = sx[i] - sx[j];
        var dy = sy[i] - sy[j];
        return Math.sqrt(dx * dx + dy * dy).toFloat();
    }

    // The boat: a chevron turned to its true heading, as the map has true north up, or a dot without one.
    private function drawBoat(dc as Graphics.Dc, x as Float, yy as Float) as Void {
        var heading = _model.trueHeading();
        if (heading == null) {
            dc.setColor(BLACK, Graphics.COLOR_TRANSPARENT);
            dc.fillCircle(x, yy, 7 * _s);
            dc.setColor(_white, Graphics.COLOR_TRANSPARENT);
            dc.fillCircle(x, yy, 5 * _s);
            return;
        }
        drawChevron(dc, [[[0, -15.5], [11.2, 13.2], [0, 7.4], [-11.2, 13.2]], [[0, -12.3], [8.4, 10], [0, 5], [-8.4, 10]]], x, yy, heading);
    }

    // A chevron turned by `degrees`: its black edge, then itself, each as bow, starboard, notch and port.
    private function drawChevron(dc as Graphics.Dc, outlines as Array<Array<Array<Numeric>>>, x as Float, yy as Float, degrees as Number) as Void {
        for (var i = 0; i < 2; i++) {
            var o = shape(outlines[i], x, yy, degrees);
            dc.setColor(i == 0 ? BLACK : _boat, Graphics.COLOR_TRANSPARENT);
            dc.fillPolygon([o[0], o[1], o[2]] as Array<Graphics.Point2D>);
            dc.fillPolygon([o[0], o[2], o[3]] as Array<Graphics.Point2D>);
            // Smoothed edges leave a hairline between the halves.
            dc.setPenWidth(2);
            dc.drawLine(o[0][0], o[0][1], o[2][0], o[2][1]);
            dc.setPenWidth(1);
        }
    }

    // The name of point `at`, beside, under or over it: the first place on the screen that is clear of the
    // route, the boat and the other name (`taken`: left, top, right, bottom), else the one that covers the
    // least. Returns its own place, or null when there is none and the name is left out.
    private function drawName(dc as Graphics.Dc, name as String, at as Number, colour as Number, sx as Array<Float>, sy as Array<Float>,
            boat as [Float, Float] or Null, taken as Array<Float> or Null) as Array<Float> or Null {
        if (name.equals(Protocol.NO_VALUE) || name.length() == 0) {
            return null;
        }
        var font = gf(:label, name);
        var w = dc.getTextWidthInPixels(name, font);
        var h = 10 * _s;
        var gap = 14 * _s;
        var x = sx[at];
        var yy = sy[at];
        var best = null as Array<Float> or Null;
        var fewest = 1000;
        for (var i = 0; i < 8 && fewest > 0; i++) {
            var left = x - w / 2.0;
            var top = yy - h / 2;
            if (i < 2) {
                left = i == 0 ? x + gap : x - gap - w;
            } else {
                top = i % 2 == 0 ? yy + gap : yy - gap - h;
                if (i >= 4) {
                    left = i < 6 ? x : x - w;
                }
            }
            var box = [left.toFloat(), top.toFloat(), (left + w).toFloat(), (top + h).toFloat()] as Array<Float>;
            if (!onMap(box)) {
                continue;
            }
            var hits = 0;
            for (var j = 0; j + 1 < sx.size(); j++) {
                if (crosses(box, 4 * _s, sx[j], sy[j], sx[j + 1], sy[j + 1])) {
                    hits++;
                }
            }
            if (boat != null && crosses(box, 9 * _s, boat[0], boat[1], boat[0], boat[1])) {
                hits += 2;
            }
            if (taken != null && box[0] < taken[2] + gap && box[2] > taken[0] - gap && box[1] < taken[3] + 4 * _s && box[3] > taken[1] - 4 * _s) {
                // Never one name on another.
                continue;
            }
            if (hits < fewest) {
                fewest = hits;
                best = box;
            }
        }
        if (best != null) {
            dc.setColor(colour, Graphics.COLOR_TRANSPARENT);
            dc.drawText(best[0], best[3] - ascent(dc, font), font, name, Graphics.TEXT_JUSTIFY_LEFT);
        }
        return best;
    }

    // Whether a box is on the round screen, under the N and over the arrival time.
    private function onMap(box as Array<Float>) as Boolean {
        if (box[1] < y(20) || box[3] > y(167)) {
            return false;
        }
        var dx = _cx - box[0] > box[2] - _cx ? _cx - box[0] : box[2] - _cx;
        var dy = _cy - box[1] > box[3] - _cy ? _cy - box[1] : box[3] - _cy;
        var r = 105 * _s;
        return dx * dx + dy * dy <= r * r;
    }

    // Whether the line between two points touches the box, `pad` larger on every side.
    private function crosses(box as Array<Float>, pad as Float, x1 as Float, y1 as Float, x2 as Float, y2 as Float) as Boolean {
        var from = 0.0;
        var to = 1.0;
        for (var i = 0; i < 2; i++) {
            var p = i == 0 ? x1 : y1;
            var d = (i == 0 ? x2 : y2) - p;
            var lo = box[i] - pad - p;
            var hi = box[i + 2] + pad - p;
            if (d == 0) {
                if (lo > 0 || hi < 0) {
                    return false;
                }
                continue;
            }
            var a = lo / d;
            var b = hi / d;
            if (a > b) {
                var swap = a;
                a = b;
                b = swap;
            }
            from = a > from ? a : from;
            to = b < to ? b : to;
        }
        return from <= to;
    }

    // A ring of radius r and `width` (218 px), black inside.
    private function drawWaypoint(dc as Graphics.Dc, x as Float, yy as Float, r as Numeric, width as Numeric, colour as Number) as Void {
        dc.setColor(colour, Graphics.COLOR_TRANSPARENT);
        dc.fillCircle(x, yy, (r + width / 2.0) * _s);
        dc.setColor(BLACK, Graphics.COLOR_TRANSPARENT);
        dc.fillCircle(x, yy, (r - width / 2.0) * _s);
    }

    // The destination: a ring with a dot, `times` its size on the map.
    private function drawDestination(dc as Graphics.Dc, x as Float, yy as Float, times as Numeric, colour as Number) as Void {
        drawWaypoint(dc, x, yy, 8.4 * times, 2.8 * times, colour);
        dc.setColor(colour, Graphics.COLOR_TRANSPARENT);
        dc.fillCircle(x, yy, 3.4 * times * _s);
    }

    // Points from..to (screen px) joined; width in 218 px, round joins.
    private function drawPolyline(dc as Graphics.Dc, xs as Array<Float>, ys as Array<Float>, from as Number, to as Number,
            width as Numeric, colour as Number) as Void {
        for (var i = from; i < to; i++) {
            drawThickPx(dc, xs[i], ys[i], xs[i + 1], ys[i + 1], width, colour);
        }
    }

    // Every course entry an em dash (or missing): no course is set.
    private function noCourse(page as Protocol.Page) as Boolean {
        for (var i = 0; i < Protocol.COURSE_ENTRIES; i++) {
            if (!course(page, i).equals(Protocol.NO_VALUE)) {
                return false;
            }
        }
        return true;
    }

    // A course distance as its number and the unit to print.
    private function distance(text as String) as [String, String] {
        var parts = Protocol.splitDistance(text);
        var unit = parts[1];
        return [parts[0], unit == null ? str(:nm) : unit];
    }

    private function course(page as Protocol.Page, entry as Number) as String {
        return _model.valueAt(page.first + entry);
    }

    // ---- Anchor page ----

    // Layout 6: the boat at anchor, seen from above with north up. The anchor is in the middle and the ring around it
    // is the alarm radius, with its length in a gap. The boat, turned to its heading, has a line to the anchor and its
    // trail behind it. The distance from the anchor stands on the other side of the anchor from the boat.
    //
    // Close to the edge the ring and the number are orange. Outside, a red field behind the number says so. What
    // else is wrong is a line of text from the boat: without a radius nothing can alarm, and without a position or a
    // running alarm there is only a dash. Values no longer current or no boat: a dash too, and the status line says why.
    //
    // Dimmed: the number, a thin ring, the anchor and the boat.
    private const ANCHOR_RING as Number = 80;
    // The boat stays on the screen however far away it is.
    private const ANCHOR_REACH as Number = 93;
    private const ANCHOR_LOW as Float = 78.0;
    // The number is under the anchor. Changes only once the boat is well on the other side, so that it doesn't jump
    // up and down with the boat straight east or west.
    private var _numberBelow as Boolean = false;

    private function drawAnchor(dc as Graphics.Dc, page as Protocol.Page, stale as Boolean, low as Boolean) as Void {
        smooth(dc, true);
        var state = Protocol.toInt(slotValue(page, Protocol.ANCHOR_STATE, stale));
        if (stale || _model.status != 0 || state == null) {
            drawDash(dc, _cx, y(109), 30 * _s);
            smooth(dc, false);
            return;
        }
        if (state == Protocol.ANCHOR_UP) {
            drawAnchorMark(dc, y(56), 1.5, _grey);
            smooth(dc, false);
            drawMessage(dc, str(:anchorUpTitle), str(:anchorUpHint));
            return;
        }

        var far = Protocol.splitDistance(slotValue(page, Protocol.ANCHOR_DIST, stale));
        var farUnit = far[1];
        var unit = farUnit == null ? str(:metres) : farUnit;
        var radius = slotValue(page, Protocol.ANCHOR_RADIUS, stale);
        var note = slotValue(page, Protocol.ANCHOR_NOTE, stale);
        var place = Protocol.parsePlace(slotValue(page, Protocol.ANCHOR_PLACE, stale));
        var outside = state == Protocol.ANCHOR_OUTSIDE;
        var near = state == Protocol.ANCHOR_NEAR;
        var night = _model.night;

        // Where the boat is from the middle, in 218 px.
        var bx = 0.0;
        var by = 0.0;
        var bearing = 180;
        if (place != null) {
            bx = place[1] * ANCHOR_RING / 1000.0;
            by = place[2] * ANCHOR_RING / 1000.0;
            var out = Math.sqrt(bx * bx + by * by);
            if (out > ANCHOR_REACH) {
                bx = bx * ANCHOR_REACH / out;
                by = by * ANCHOR_REACH / out;
            }
            // Above the strip, however far south.
            by = by > ANCHOR_LOW ? ANCHOR_LOW : by;
            if (out > 0) {
                bearing = (Math.toDegrees(Math.atan2(bx, -by)).toNumber() + 360) % 360;
            }
            if (by.abs() > 12) {
                _numberBelow = by < 0;
            }
        }
        var below = _numberBelow && place != null;

        if (!low) {
            dc.setColor(night ? _red : _grey, Graphics.COLOR_TRANSPARENT);
            drawLetter(dc, [_cx.toFloat(), y(11.4)], str(:n));
        }
        if (!radius.equals(Protocol.NO_VALUE)) {
            var colour = night ? _red : _grey;
            var width = 3.0;
            if (low) {
                width = 1.4;
            } else if (outside) {
                colour = night ? _grey : _red;
                width = 6.7;
            } else if (near) {
                colour = _orange;
                width = 5.0;
            } else if (place == null) {
                colour = _dark;
            }
            dc.setColor(colour, Graphics.COLOR_TRANSPARENT);
            dc.setPenWidth(pen(width));
            dc.drawCircle(_cx, _cy, ANCHOR_RING * _s);
            dc.setPenWidth(1);
            if (!low) {
                // In the half of the ring the number is in. In the other when the number is too wide for that, and
                // outside, where the red field covers this one.
                var parts = valueParts(far[0], unit);
                var wide = valueWidth(dc, parts, LARGE) - dc.getTextWidthInPixels(parts[0], _valueFonts[LARGE]) / 2 > 48 * _s;
                drawGapText(dc, radius, ringLabelAt(below != (outside || wide), bearing), _grey);
            }
        }

        var x = _cx + bx * _s;
        var yy = _cy + by * _s;
        if (place != null) {
            if (!low) {
                drawTrail(dc, place[0], x.toFloat(), yy.toFloat());
            }
            drawThickPx(dc, _cx.toFloat(), _cy.toFloat(), x.toFloat(), yy.toFloat(), 2.2, _dark);
        }

        var white = _white;
        var grey = _grey;
        if (outside) {
            if (!low) {
                dc.setColor(night ? _dark : 0xAA0000, Graphics.COLOR_TRANSPARENT);
                dc.fillRectangle(0, below ? y(123) : 0, _w, (below ? y(STRIP_TOP) - y(123) : y(95)).toNumber());
                // The unit too: grey is too faint on red.
                _grey = _white;
            }
            var font = gf(:graphTitle, str(:outside));
            if (low) {
                // A gap in the ring.
                var half = dc.getTextWidthInPixels(str(:outside), font) / 2 + 3 * _s;
                dc.setColor(BLACK, Graphics.COLOR_TRANSPARENT);
                dc.fillRectangle(_cx - half, y(below ? 178 : 19), 2 * half, 20 * _s);
            }
            dc.setColor(_white, Graphics.COLOR_TRANSPARENT);
            dc.drawText(_cx, y(below ? 195 : 36) - ascent(dc, font), font, str(:outside), Graphics.TEXT_JUSTIFY_CENTER);
        } else if (near && !low) {
            white = _orange;
        }
        var noted = !note.equals(Protocol.NO_VALUE) && !far[0].equals(Protocol.NO_VALUE) && !outside;
        var baseline = below ? (outside ? 172 : (noted ? 163 : 171)) : (outside ? 83 : (noted ? 90 : 86));
        // Below, the ring comes in at the height of the unit.
        // Dimmed, "OUTSIDE" or a note leaves less to light for a long number.
        drawValue(dc, far[0], unit, _cx, baseline, low && (outside || noted) && far[0].length() > 2 ? MEDIUM : LARGE, (below ? 104 : 118) * _s, white);
        if (!note.equals(Protocol.NO_VALUE)) {
            // By the number; under the anchor when there is none, or in the half without the red field.
            drawNote(dc, note, noted ? (below ? 181 : 45) : (below ? 63 : 165));
        }

        drawAnchorMark(dc, _cy.toFloat(), 1.0, _white);
        if (place != null) {
            // Without a heading, the bow towards the anchor: that is how a boat lies.
            var heading = _model.trueHeading();
            drawChevron(dc, [[[0, -17.5], [13.2, 15.2], [0, 8.8], [-13.2, 15.2]], [[0, -13.8], [10, 11.4], [0, 5.8], [-10, 11.4]]],
                x.toFloat(), yy.toFloat(), heading != null ? heading : (bearing + 180) % 360);
        }
        _grey = grey;
        smooth(dc, false);
    }

    // Where on the ring its length stands: in the upper or the lower half, away from the boat.
    private function ringLabelAt(lower as Boolean, boat as Number) as Number {
        var first = lower ? 248 : 68;
        var apart = (boat - first).abs();
        return (apart > 180 ? 360 - apart : apart) < 30 ? (lower ? 112 : 292) : first;
    }

    // Text on the ring, with a gap for it.
    private function drawGapText(dc as Graphics.Dc, text as String, degrees as Number, colour as Number) as Void {
        var at = rim(degrees, ANCHOR_RING);
        var font = gf(:graphUnit, text);
        var half = dc.getTextWidthInPixels(text, font) / 2 + 3 * _s;
        dc.setColor(BLACK, Graphics.COLOR_TRANSPARENT);
        dc.fillRectangle(at[0] - half, at[1] - 10 * _s, 2 * half, 20 * _s);
        dc.setColor(colour, Graphics.COLOR_TRANSPARENT);
        dc.drawText(at[0], at[1] + 5.5 * _s - ascent(dc, font), font, text, Graphics.TEXT_JUSTIFY_CENTER);
    }

    // What is wrong, orange, with a gap in the ring if it reaches that far.
    private function drawNote(dc as Graphics.Dc, text as String, baseline as Numeric) as Void {
        var font = gf(:graphNumber, text);
        var half = dc.getTextWidthInPixels(text, font) / 2 + 3 * _s;
        dc.setColor(BLACK, Graphics.COLOR_TRANSPARENT);
        dc.fillRectangle(_cx - half, y(baseline - 13), 2 * half, 17 * _s);
        dc.setColor(_orange, Graphics.COLOR_TRANSPARENT);
        dc.drawText(_cx, y(baseline) - ascent(dc, font), font, text, Graphics.TEXT_JUSTIFY_CENTER);
    }

    // Where the boat has been, up to where it is. The newest third is lighter.
    private function drawTrail(dc as Graphics.Dc, id as Number, x as Float, yy as Float) as Void {
        var trail = _model.trail;
        // Another id: made for another ring, and the next is on its way.
        if (trail == null || trail.id != id) {
            return;
        }
        var n = trail.size();
        var k = ANCHOR_RING * _s / 1000.0;
        var xs = [] as Array<Float>;
        var ys = [] as Array<Float>;
        for (var i = 0; i < n; i++) {
            xs.add((_cx + trail.xs[i] * k).toFloat());
            ys.add((_cy + trail.ys[i] * k).toFloat());
        }
        xs.add(x);
        ys.add(yy);
        var fresh = n * 2 / 3;
        drawPolyline(dc, xs, ys, 0, fresh, 2.2, _dark);
        drawPolyline(dc, xs, ys, fresh, n, 2.2, _model.night ? _red : _grey);
    }

    // An anchor with its middle at yy (px): a ring, a shank, a stock and the arms, with a black edge.
    private const ANCHOR_ARMS as Array<Array<Float>> = [
        [-8.4, 2.4], [-7.4, 5.8], [-4.4, 8.5], [0.0, 9.4], [4.4, 8.5], [7.4, 5.8], [8.4, 2.4]
    ] as Array<Array<Float>>;

    private function drawAnchorMark(dc as Graphics.Dc, yy as Float, times as Numeric, colour as Number) as Void {
        var k = times * _s;
        for (var pass = 0; pass < 2; pass++) {
            var c = pass == 0 ? BLACK : colour;
            var width = (pass == 0 ? 6.4 : 2.6) * times;
            drawThickPx(dc, _cx.toFloat(), (yy - 5.4 * k).toFloat(), _cx.toFloat(), (yy + 9 * k).toFloat(), width, c);
            drawThickPx(dc, (_cx - 4.6 * k).toFloat(), (yy - 2 * k).toFloat(), (_cx + 4.6 * k).toFloat(), (yy - 2 * k).toFloat(), width, c);
            for (var i = 1; i < ANCHOR_ARMS.size(); i++) {
                var a = ANCHOR_ARMS[i - 1];
                var b = ANCHOR_ARMS[i];
                drawThickPx(dc, (_cx + a[0] * k).toFloat(), (yy + a[1] * k).toFloat(), (_cx + b[0] * k).toFloat(), (yy + b[1] * k).toFloat(), width, c);
            }
            dc.setColor(c, Graphics.COLOR_TRANSPARENT);
            dc.fillCircle(_cx, yy - 8 * k, 2.6 * k + pen(width) / 2.0);
        }
        dc.setColor(BLACK, Graphics.COLOR_TRANSPARENT);
        dc.fillCircle(_cx, yy - 8 * k, 1.3 * k);
    }

    // A line between two points on the screen, `width` (218 px) wide with round ends.
    private function drawThickPx(dc as Graphics.Dc, x1 as Float, y1 as Float, x2 as Float, y2 as Float, width as Numeric, colour as Number) as Void {
        var w = pen(width);
        dc.setColor(colour, Graphics.COLOR_TRANSPARENT);
        dc.setPenWidth(w);
        dc.drawLine(x1, y1, x2, y2);
        dc.setPenWidth(1);
        if (w > 2) {
            dc.fillCircle(x1, y1, w / 2.0);
            dc.fillCircle(x2, y2, w / 2.0);
        }
    }

    // A shape given around (0, 0) in 218 px, scaled, turned clockwise by `degrees` and put at (ox, oy).
    private function shape(pts as Array<Array<Numeric>>, ox as Float, oy as Float, degrees as Numeric) as Array<Graphics.Point2D> {
        var a = Math.toRadians(degrees);
        var cos = Math.cos(a);
        var sin = Math.sin(a);
        var out = [] as Array<Graphics.Point2D>;
        for (var i = 0; i < pts.size(); i++) {
            var dx = pts[i][0] * _s;
            var dy = pts[i][1] * _s;
            out.add([(ox + dx * cos - dy * sin).toNumber(), (oy + dx * sin + dy * cos).toNumber()]);
        }
        return out;
    }

    // Pieces of text side by side, centred, on one baseline (218 px). With a negative maxW, a run
    // wider than -maxW is left out and false returned (the caller tries a shorter one); a positive
    // maxW is only a hint, and the run is always drawn.
    private function drawRun(dc as Graphics.Dc, texts as Array<String>, fonts as Array<Graphics.FontType>, colours as Array<Number>,
            baseline as Numeric, maxW as Numeric) as Boolean {
        var total = 0;
        for (var i = 0; i < texts.size(); i++) {
            total += dc.getTextWidthInPixels(texts[i], fonts[i]);
        }
        if (maxW < 0 && total > -maxW) {
            return false;
        }
        var x = _cx - total / 2.0;
        var base = y(baseline);
        for (var i = 0; i < texts.size(); i++) {
            var font = fonts[i];
            dc.setColor(colours[i], Graphics.COLOR_TRANSPARENT);
            dc.drawText(x, base - ascent(dc, font), font, texts[i], Graphics.TEXT_JUSTIFY_LEFT);
            x += dc.getTextWidthInPixels(texts[i], font);
        }
        return true;
    }

    private function clamp(v as Number, lo as Number, hi as Number) as Number {
        return v < lo ? lo : (v > hi ? hi : v);
    }

    // A font for text, or the watch's own when that font lacks a character of `text`.
    private function gf(key as Symbol, text as String) as Graphics.FontType {
        return Fonts.hasGlyphs(text) ? _gf[key] as Graphics.FontType : Graphics.FONT_XTINY;
    }

    // Pen width for `width` in 218 px, at least 1.
    private function pen(width as Numeric) as Number {
        var w = (width * _s + 0.5).toNumber();
        return w < 1 ? 1 : w;
    }

    private function px(v as Numeric) as Float {
        return (_cx + (v - 109) * _s).toFloat();
    }

    // Anti-aliasing where the watch has it.
    private function smooth(dc as Graphics.Dc, on as Boolean) as Void {
        if (dc has :setAntiAlias) {
            dc.setAntiAlias(on);
        }
    }

    // ---- Compass ring ----

    // Ticks every 10° and N E S W at the rim, with a white bow marker at the boat's heading.
    //
    // North up: the ring stands still and the marker moves. Watch compass: the watch's own compass
    // turns the ring so N points to real north, and the marker shows where the bow points. Without a
    // compass reading it falls back to north up.
    //
    // The watch's compass has true north, so with it the marker is at the true heading. North up it is at the
    // magnetic one, as on the boat's own compass. The app's compass timer keeps _model.watchHeading current.
    private function drawRing(dc as Graphics.Dc, wide as Boolean) as Void {
        var up = 0;
        var heading = _model.currentHeading();
        if (_model.ringMode == _model.RING_WATCH) {
            var watch = _model.watchHeading;
            if (watch != null) {
                up = watch;
                heading = _model.trueHeading();
            }
        }
        var targets = _model.currentTargets();
        smooth(dc, true);
        drawTicks(dc, up, true, wide, targets);
        // Before the bow marker, which stays on top.
        drawTargets(dc, up, targets);

        if (heading != null) {
            _bow = heading - up;
            // Points out at the bearing, in two halves as it has a notch.
            var down = inset(heading - up, 18, 20);
            for (var i = 0; i < 2; i++) {
                dc.setColor(i == 0 ? BLACK : _white, Graphics.COLOR_TRANSPARENT);
                var by = i == 0 ? 2.5 : 0;
                dc.fillPolygon(turned([[109, down + 1.5 - by], [118 + by, down + 18 + by], [109, down + 14 + by]], heading - up));
                dc.fillPolygon(turned([[109, down + 1.5 - by], [100 - by, down + 18 + by], [109, down + 14 + by]], heading - up));
            }
        }
        smooth(dc, false);
    }

    // AIS targets (only with the watch compass): a dot at each one's bearing, in place of the ticks there.
    // Nearby is hollow, approaching filled, danger largest, so the level shows without colour. At night
    // the brightest red is the danger, not the darkest. "B2" on the design canvas.
    private function drawTargets(dc as Graphics.Dc, up as Number, targets as Array<[Number, Number]>) as Void {
        var dots = dotsReach();
        // The sender puts the highest risk first: drawn last, on top of the others.
        for (var i = targets.size() - 1; i >= 0; i--) {
            var a = ((targets[i][0] - up) % 360 + 360) % 360;
            if (dots > 0 && (a - 270).abs() < dots + 3) {
                continue;
            }
            var level = targets[i][1];
            var size = targetSize(level);
            var c = rim(a, 100.5 - inset(a, 14, 20));
            // A black edge, against a dot beside it.
            dc.setColor(BLACK, Graphics.COLOR_TRANSPARENT);
            dc.fillCircle(c[0], c[1], (size + 2) * _s);
            if (level >= 3) {
                dc.setColor(_model.night ? _white : _red, Graphics.COLOR_TRANSPARENT);
            } else if (level == 2) {
                dc.setColor(_model.night ? _grey : _orange, Graphics.COLOR_TRANSPARENT);
            } else {
                dc.setColor(_model.night ? _red : _grey, Graphics.COLOR_TRANSPARENT);
                // 2 px on the smallest screens: 1 px is too faint.
                dc.setPenWidth(pen(1.6));
                dc.drawCircle(c[0], c[1], (size - 0.8) * _s);
                dc.setPenWidth(1);
                continue;
            }
            dc.fillCircle(c[0], c[1], size * _s);
        }
    }

    // A target's radius on the rim, in 218 px.
    private function targetSize(level as Number) as Float {
        return (level >= 3) ? 6.0 : (level == 2 ? 4.4 : 3.4);
    }

    // Whether a target's dot, with `room` px (of 218) beside it, covers the rim at `bearing`.
    private function underTarget(bearing as Number, room as Number, targets as Array<[Number, Number]>) as Boolean {
        for (var i = 0; i < targets.size(); i++) {
            var apart = (targets[i][0] - bearing).abs() % 360;
            if (apart > 180) {
                apart = 360 - apart;
            }
            if (Math.toRadians(apart) * 100.5 < targetSize(targets[i][1]) + room) {
                return true;
            }
        }
        return false;
    }

    // The point at `degrees` clockwise from the top, `radius` from the centre (218 px coordinates).
    private function rim(degrees as Numeric, radius as Float or Number) as [Float, Float] {
        var a = Math.toRadians(degrees);
        return [(_cx + radius * _s * Math.sin(a)).toFloat(), (_cy - radius * _s * Math.cos(a)).toFloat()];
    }

    // A shape drawn at the top (218 px coordinates), turned clockwise by `degrees` around the centre.
    private function turned(pts as Array<Array<Numeric>>, degrees as Number) as Array<Graphics.Point2D> {
        var a = Math.toRadians(degrees);
        var cos = Math.cos(a);
        var sin = Math.sin(a);
        var out = [] as Array<Graphics.Point2D>;
        for (var i = 0; i < pts.size(); i++) {
            var dx = (pts[i][0] - 109) * _s;
            var dy = (pts[i][1] - 109) * _s;
            out.add([
                (_cx + dx * cos - dy * sin).toNumber(),
                (_cy + dx * sin + dy * cos).toNumber()
            ]);
        }
        return out;
    }

    // ---- Pieces ----

    // A label on its baseline (218 px), centred on x (px).
    private function drawLabel(dc as Graphics.Dc, label as String, x as Numeric, baseline as Numeric, colour as Number) as Void {
        var font = gf(:label, label);
        dc.setColor(colour, Graphics.COLOR_TRANSPARENT);
        dc.drawText(x, y(baseline) - ascent(dc, font), font, label, Graphics.TEXT_JUSTIFY_CENTER);
    }

    // One of two small values side by side (0 left, 1 right), `off` from the middle, over the label of its slot. One
    // alone in the middle has `off` 0.
    private function drawCell(dc as Graphics.Dc, text as String, unit as String, page as Protocol.Page, slot as Number, side as Number, baseline as Float, off as Float, colour as Number) as Void {
        var x = _cx + (side == 0 ? -off : off) * _s;
        drawValue(dc, text, unit, x, baseline, CELL, (off > 0 ? 2 * off - 3 : 80) * _s, slotColour(page, slot, colour));
        drawSlotLabel(dc, page, slot, x, baseline + 18);
    }

    // A large value in the middle, from size `first` down to one that fits the round screen, or the space
    // inside the compass ring, at the height of its digits.
    private function drawLarge(dc as Graphics.Dc, text as String, unit as String, baseline as Numeric, first as Number, ring as Boolean, colour as Number) as Void {
        // The ring's marker reaches in to 91.
        var r = ring ? 90 : 107;
        // A long number at the largest sizes lights too much of a dimmed screen.
        var at = _dimmed && first < MEDIUM && numericPrefixLength(text) > 4 ? first + 1 : first;
        var room = 0;
        for (; at < VALUE_CAPS.size(); at++) {
            var top = chord(baseline - VALUE_CAPS[at], r);
            var bottom = chord(baseline, r);
            room = top < bottom ? top : bottom;
            if (valueWidth(dc, valueParts(text, unit), at) <= room) {
                break;
            }
        }
        drawValue(dc, text, unit, _cx, baseline, at < VALUE_CAPS.size() ? at : first, room, colour);
    }

    // The width of the screen, in px, `v` (218 px) down and within `r` of the middle.
    private function chord(v as Numeric, r as Number) as Numeric {
        var d = v - 109;
        return d.abs() >= r ? 0 : 2 * Math.sqrt(r * r - d * d) * _s;
    }

    // What is drawn large and what small after it: the leading number ("14.2", "-12.6", "16:04", "38°"),
    // then the rest ("S", "min") and the unit. A text that isn't a number is all large.
    private function valueParts(text as String, unit as String) as [String, String] {
        var n = numericPrefixLength(text);
        if (n == 0) {
            return [text, unit];
        }
        var tail = text.substring(n, text.length()) as String;
        if (tail.length() > 0 && tail.toCharArray()[0] == ' ') {
            tail = tail.substring(1, tail.length()) as String;
        }
        return [text.substring(0, n) as String, tail.length() > 0 && unit.length() > 0 ? tail + " " + unit : tail + unit];
    }

    private function unitFont(size as Number, unit as String) as Graphics.FontType {
        return gf(size == HUGE ? :unitHuge : (size < CELL ? :graphUnit : :unitCell), unit);
    }

    private function valueWidth(dc as Graphics.Dc, parts as [String, String], size as Number) as Numeric {
        var w = dc.getTextWidthInPixels(parts[0], _valueFonts[size]);
        return parts[1].length() == 0 ? w : w + 2.5 * _s + dc.getTextWidthInPixels(parts[1], unitFont(size, parts[1]));
    }

    // A value and its unit on one baseline (218 px), at most maxW wide around cx (px): size `first`, or the first
    // smaller one that fits. The number is centred on cx, and the unit hangs after it.
    private function drawValue(dc as Graphics.Dc, text as String, unit as String, cx as Numeric, baseline as Numeric, first as Number, maxW as Numeric, colour as Number) as Void {
        drawValueAt(dc, text, unit, cx, cx, baseline, first, maxW, colour);
    }

    // The same with the number centred on `mid`, not on the middle of its space.
    private function drawValueAt(dc as Graphics.Dc, text as String, unit as String, mid as Numeric, cx as Numeric, baseline as Numeric, first as Number, maxW as Numeric, colour as Number) as Void {
        if (text.equals(Protocol.NO_VALUE)) {
            drawDash(dc, cx, y(baseline - VALUE_CAPS[first] / 2), VALUE_CAPS[first] * 0.8 * _s);
            return;
        }
        var parts = valueParts(text, unit);
        var big = parts[0];
        var small = parts[1];
        var size = first;
        while (size < VALUE_CAPS.size() - 1 && valueWidth(dc, parts, size) > maxW) {
            size++;
        }
        var font = _valueFonts[size];
        var smallFont = unitFont(size, small);
        var smallW = small.length() == 0 ? 0 : dc.getTextWidthInPixels(small, smallFont) + 2.5 * _s;
        if (numericPrefixLength(text) == 0) {
            // The app's own value fonts have only digits.
            font = fitFont(dc, _textFonts, big, 0, maxW - smallW);
        }
        var bigW = dc.getTextWidthInPixels(big, font);
        // The digits, not the degree sign, sit in the middle.
        var right = mid - cx + smallW / 2 + (big.find("°") != null ? VALUE_CAPS[size] * 0.13 * _s : 0);
        if (small.length() > 0) {
            // Less far right when the unit would come too close to the end of the space. In a full one the number and
            // the unit are centred together.
            var free = (maxW - bigW - smallW) / 2 - UNIT_EDGE * _s;
            if (right > free) {
                right = free > 0 ? free : 0;
            }
        }
        var x = cx - (bigW + smallW) / 2 + right;
        dc.setColor(colour, Graphics.COLOR_TRANSPARENT);
        dc.drawText(x, y(baseline) - ascent(dc, font), font, big, Graphics.TEXT_JUSTIFY_LEFT);
        if (small.length() > 0) {
            dc.setColor(_grey, Graphics.COLOR_TRANSPARENT);
            dc.drawText(x + bigW + 2.5 * _s, y(baseline) - ascent(dc, smallFont), smallFont, small, Graphics.TEXT_JUSTIFY_LEFT);
        }
    }

    // Em dash: no value. Drawn as a bar, so it doesn't depend on the font having the glyph.
    private function drawDash(dc as Graphics.Dc, x as Numeric, midY as Numeric, width as Numeric) as Void {
        var h = (5 * _s).toNumber();
        if (h < 2) {
            h = 2;
        }
        dc.setColor(_grey, Graphics.COLOR_TRANSPARENT);
        dc.fillRectangle((x - width / 2).toNumber(), (midY - h / 2).toNumber(), width.toNumber(), h);
    }

    // Dots along the rim on the left, one per page, the current one white. Only for a moment (Model.dotsShown).
    private function drawPageDots(dc as Graphics.Dc) as Void {
        var pages = _model.pages;
        if (pages == null || !_model.dotsShown()) {
            return;
        }
        drawDots(dc, pages.size(), _model.pageIndex);
    }

    private function drawDots(dc as Graphics.Dc, count as Number, shown as Number) as Void {
        smooth(dc, true);
        for (var i = 0; i < count; i++) {
            var at = rim(270 + ((count - 1) / 2.0 - i) * DOT_STEP, 100.6);
            var current = i == shown;
            dc.setColor(BLACK, Graphics.COLOR_TRANSPARENT);
            dc.fillCircle(at[0], at[1], 5 * _s);
            dc.setColor(current ? _white : _dark, Graphics.COLOR_TRANSPARENT);
            dc.fillCircle(at[0], at[1], (current ? 3.4 : 2.6) * _s);
        }
        smooth(dc, false);
    }

    // Degrees between two page dots.
    private const DOT_STEP = 6;

    // How far the page dots reach along the rim on each side of 270°, in degrees; 0 while they are hidden.
    private function dotsReach() as Float {
        var pages = _model.pages;
        if (pages == null || !_model.dotsShown()) {
            return 0.0;
        }
        return (pages.size() - 1) / 2.0 * DOT_STEP + 3;
    }

    // On every page of the demo, dimmed too, so that its values are never taken for real ones.
    private function drawDemoMark(dc as Graphics.Dc, middle as Numeric) as Void {
        var text = str(:demo);
        var font = gf(:label, text);
        var midY = y(middle);
        if (!Screen.lowPower()) {
            var w = dc.getTextWidthInPixels(text, font) + 2 * BADGE_PAD * _s;
            dc.setColor(_orange, Graphics.COLOR_TRANSPARENT);
            dc.fillRoundedRectangle(_cx - w / 2, midY - 7 * _s, w, 14 * _s, 4 * _s);
            dc.setColor(BLACK, Graphics.COLOR_TRANSPARENT);
        } else {
            dc.setColor(_orange, Graphics.COLOR_TRANSPARENT);
        }
        dc.drawText(_cx, midY, font, text, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }

    // ---- The strip at the bottom ----

    // The same place on every page, for what the app itself has to say. No page draws in it, also when it is empty, so
    // nothing moves when a recording starts or the data stops. 218 px.
    private const STRIP_TOP as Number = 199;
    private const STRIP_MID as Float = 205.5;

    // How far what stands on the rim at `degrees` moves in to clear the strip: `most` within `near` degrees of the
    // bottom, less to the sides, so that a marker glides past it.
    private function inset(degrees as Number, most as Number, near as Number) as Float {
        var off = ((degrees % 360 + 360) % 360 - 180).abs();
        return off <= near ? most.toFloat() : (off >= near + 12 ? 0.0 : most * (near + 12 - off) / 12.0);
    }

    // A mark that says whether it records, and beside it the one word that matters most now: that a sail isn't saved,
    // that the data stopped ("No data 12 s"), that the sender lost the boat, that the
    // watch looks for its position, or how long it has recorded. In the demo, which records nothing, "DEMO".
    private function drawStrip(dc as Graphics.Dc, low as Boolean) as Void {
        if (_model.demo) {
            drawDemoMark(dc, _model.graphOpen() && !low ? STRIP_MID : 204);
            return;
        }
        var recorder = _model.recorder;
        var state = recorder == null ? :off : recorder.state;
        // Without pages the screen itself says what is wrong.
        var page = _model.unsupportedVersion == null && _model.hasConfig() ? _model.currentPage() : null;
        var text = "";
        var colour = _orange;
        if (state == :unsaved) {
            text = str(:unsaved);
        } else if (page != null && _model.isStale()) {
            text = str(:noData);
            // For how long, when there is room: not beside a mark, and not for "12 min" on most screens.
            var longer = text + " " + ageText(_model.ageMs());
            if (state == :off && dc.getTextWidthInPixels(longer, gf(:label, longer)) <= chord(STRIP_MID + 4.5, 108)) {
                text = longer;
            }
        } else if (page != null && _model.status != 0) {
            text = str(:noBoat);
        } else if (recorder == null || state == :off) {
            return;
        } else {
            text = state == :waiting ? str(:gps) : recorder.clock();
            colour = _grey;
        }
        drawStripWord(dc, text, colour, state, low);
    }

    private function drawStripWord(dc as Graphics.Dc, text as String, colour as Number, state as Symbol, low as Boolean) as Void {
        var font = gf(:label, text);
        var textW = dc.getTextWidthInPixels(text, font);
        // Dimmed, the page moves up and down: there is no room for that below.
        var midY = y(STRIP_MID) - (low ? 2 * DIM_STEP : 0);
        var r = 5 * _s;
        var markW = state == :off ? 0 : 2 * r + 4.5 * _s;
        var x = _cx - (markW + textW) / 2;
        smooth(dc, true);
        // Over the anchor page's boat.
        dc.setColor(_ground, Graphics.COLOR_TRANSPARENT);
        dc.fillRectangle(x - 2 * _s, midY - 5 * _s, markW + textW + 4 * _s, 11 * _s);
        if (state != :off) {
            drawRecordingMark(dc, x + r, midY, r, state, low);
        }
        dc.setColor(colour, Graphics.COLOR_TRANSPARENT);
        dc.drawText(x + markW, midY, font, text, Graphics.TEXT_JUSTIFY_LEFT | Graphics.TEXT_JUSTIFY_VCENTER);
        smooth(dc, false);
    }

    // A ring: with a dot in it while it records, empty while the watch looks for its position, and orange with an
    // exclamation mark when it couldn't save. With a tick when it is saved. So the shape says it too, and it isn't taken for a ship or an alarm.
    private function drawRecordingMark(dc as Graphics.Dc, x as Numeric, midY as Numeric, r as Numeric, state as Symbol, low as Boolean) as Void {
        dc.setColor(state == :unsaved ? _orange : (low ? _grey : (state == :saved ? _white : _alarm)), Graphics.COLOR_TRANSPARENT);
        var width = pen(1.4);
        dc.setPenWidth(width);
        dc.drawCircle(x, midY, r - width / 2.0);
        dc.setPenWidth(1);
        if (state == :recording) {
            dc.fillCircle(x, midY, 2.5 * _s);
        } else if (state == :unsaved) {
            var w = pen(1.6);
            dc.fillRectangle(x - w / 2.0, midY - 3 * _s, w, 3.4 * _s);
            dc.fillRectangle(x - w / 2.0, midY + 1.5 * _s, w, w);
        } else if (state == :saved) {
            dc.setPenWidth(width);
            dc.drawLine(x - 2.5 * _s, midY + 0.2 * _s, x - 0.7 * _s, midY + 2.2 * _s);
            dc.drawLine(x - 0.7 * _s, midY + 2.2 * _s, x + 2.5 * _s, midY - 1.8 * _s);
            dc.setPenWidth(1);
        }
    }

    // ---- The summary of a sail ----

    // A recording has ended: its track with how far and how long, and on a second page the numbers. Or it couldn't start.
    private function drawNotice(dc as Graphics.Dc, notice as SailNotice, low as Boolean) as Void {
        var sail = notice.sail;
        if (sail == null) {
            drawMessage(dc, WatchUi.loadResource(Rez.Strings.CantRecordTitle) as String, WatchUi.loadResource(Rez.Strings.CantRecordHint) as String);
            return;
        }
        smooth(dc, true);
        if (notice.page == 0) {
            drawSail(dc, sail, notice.lowBattery, low);
        } else {
            drawSailNumbers(dc, sail);
        }
        if (notice.pageCount() > 1 && !low) {
            drawDots(dc, notice.pageCount(), notice.page);
        }
        drawStripWord(dc, str(notice.saved ? :saved : :notSaved), notice.saved ? _white : _orange, notice.saved ? :saved : :unsaved, low);
        smooth(dc, false);
    }

    // The space for the track, and its middle (218 px).
    private const TRACK_W as Number = 122;
    private const TRACK_H as Number = 76;
    private const TRACK_Y as Number = 77;

    private function drawSail(dc as Graphics.Dc, sail as SailSummary, lowBattery as Boolean, low as Boolean) as Void {
        var far = sail.distance();
        var text = far == null ? Protocol.NO_VALUE : far.format("%.1f");
        if (lowBattery) {
            drawLabel(dc, str(:lowBattery), _cx, 27, _orange);
        }
        var points = sail.track.fitted(TRACK_W * _s, TRACK_H * _s);
        if (points == null) {
            drawLabel(dc, str(:sailDistance), _cx, 54, _grey);
            drawValue(dc, text, str(:nm), _cx, 112, LARGE, 170 * _s, _white);
            drawSailTime(dc, sail.time(), 146);
            return;
        }
        var xs = points[0];
        var ys = points[1];
        var n = xs.size();
        for (var i = 0; i < n; i++) {
            xs[i] += _cx;
            ys[i] += y(TRACK_Y);
        }
        drawPolyline(dc, xs, ys, 0, n - 1, low ? 1.5 : 3.4, _white);
        // From a ring to a dot. Back in the same harbour the dot is in the ring.
        var dx = xs[n - 1] - xs[0];
        var dy = ys[n - 1] - ys[0];
        var home = dx * dx + dy * dy < 100 * _s * _s;
        drawWaypoint(dc, xs[0], ys[0], home ? 7 : 4.5, 2.2, _white);
        if (!home) {
            dc.setColor(BLACK, Graphics.COLOR_TRANSPARENT);
            dc.fillCircle(xs[n - 1], ys[n - 1], 7 * _s);
        }
        dc.setColor(_orange, Graphics.COLOR_TRANSPARENT);
        dc.fillCircle(home ? xs[0] : xs[n - 1], home ? ys[0] : ys[n - 1], (home ? 3.8 : 5.4) * _s);

        drawValue(dc, text, str(:nm), _cx, 161, MEDIUM, 150 * _s, _white);
        drawSailTime(dc, sail.time(), 185);
    }

    private function drawSailTime(dc as Graphics.Dc, time as String, baseline as Number) as Void {
        var font = gf(:graphUnit, time);
        dc.setColor(_white, Graphics.COLOR_TRANSPARENT);
        dc.drawText(_cx, y(baseline) - ascent(dc, font), font, time, Graphics.TEXT_JUSTIFY_CENTER);
    }

    // The wind above, the watch's own speed and the depth below. What there is no value for is left out, and the rest
    // takes its room.
    private function drawSailNumbers(dc as Graphics.Dc, sail as SailSummary) as Void {
        var stats = sail.stats;
        var wind = [] as Array<[Symbol, String, String]>;
        var mean = stats.shown(SailFields.AVERAGE, SailFields.WIND_KN, "%.0f");
        var most = stats.shown(SailFields.MOST, SailFields.WIND_KN, "%.0f");
        if (mean != null && most != null) {
            wind.add([:averageWind, mean[0], mean[1]] as [Symbol, String, String]);
            wind.add([:maxWind, most[0], most[1]] as [Symbol, String, String]);
        }
        var rest = [] as Array<[Symbol, String, String]>;
        var speed = sail.averageSpeed();
        if (speed != null) {
            rest.add([:averageSpeed, speed.format("%.1f"), "kn"] as [Symbol, String, String]);
        }
        var depth = stats.shown(SailFields.LEAST, SailFields.DEPTH_M, "%.1f");
        if (depth != null) {
            rest.add([:leastDepth, depth[0], depth[1]] as [Symbol, String, String]);
        }
        if (wind.size() > 0 && rest.size() > 0) {
            drawDivider(dc);
            drawSailRow(dc, wind, 49, 88, 40, 109);
            drawSailRow(dc, rest, 174, 152, 109, 178);
        } else if (rest.size() == 1) {
            drawLabel(dc, str(rest[0][0]), _cx, 54, _grey);
            drawValue(dc, rest[0][1], rest[0][2], _cx, 118, LARGE, 170 * _s, _white);
        } else {
            drawSailRow(dc, wind.size() > 0 ? wind : rest, 78, 120, 66, 130);
        }
    }

    // One or two values with their labels, at these baselines, and a line between two of them.
    private function drawSailRow(dc as Graphics.Dc, cells as Array<[Symbol, String, String]>, label as Number, value as Number, from as Number, to as Number) as Void {
        var two = cells.size() > 1;
        if (two) {
            dc.setColor(_dark, Graphics.COLOR_TRANSPARENT);
            dc.setPenWidth(1);
            dc.drawLine(_cx, y(from), _cx, y(to));
        }
        for (var i = 0; i < cells.size(); i++) {
            var x = two ? _cx + (i == 0 ? -46 : 46) * _s : _cx;
            drawLabel(dc, str(cells[i][0]), x, label, _grey);
            drawValue(dc, cells[i][1], cells[i][2], x, value, _dimmed ? CELL : MEDIUM, (two ? 80 : 150) * _s, _white);
        }
    }

    // Which side is behind: this app, or the one that sent the Config.
    private function updateHint() as Symbol {
        var version = _model.unsupportedVersion;
        if (version != null && version > Protocol.VERSION) {
            return :updateWatchHint;
        }
        return _model.viaPhone ? :updatePhoneHint : :updatePluginHint;
    }

    // No pages, Update needed, Can't show this page.
    private function drawMessage(dc as Graphics.Dc, title as String, hint as String) as Void {
        drawWords(dc, messageTitle(title), messageHint(hint), y(78));
    }

    private function messageTitle(title as String) as String {
        return orEmpty(Graphics.fitTextToArea(title, Graphics.FONT_MEDIUM, 190 * _s, 70 * _s, true));
    }

    private function messageHint(hint as String) as String {
        return orEmpty(Graphics.fitTextToArea(hint, Graphics.FONT_XTINY, HINT_WIDTH * _s, 70 * _s, true));
    }

    // `top` is the title's, on the screen.
    private function drawWords(dc as Graphics.Dc, title as String, hint as String, top as Float) as Void {
        dc.setColor(_white, Graphics.COLOR_TRANSPARENT);
        dc.drawText(_cx, top, Graphics.FONT_MEDIUM, title, Graphics.TEXT_JUSTIFY_CENTER);
        var titleH = dc.getTextDimensions(title, Graphics.FONT_MEDIUM)[1];
        dc.setColor(_grey, Graphics.COLOR_TRANSPARENT);
        dc.drawText(_cx, top + titleH + HINT_GAP * _s, Graphics.FONT_XTINY, hint, Graphics.TEXT_JUSTIFY_CENTER);
    }

    // Waiting for data: the words, over a sea that drifts a little each second, so that it shows that the app is at work.
    // On a dimmed screen only the words, in the same place.
    private function drawWaiting(dc as Graphics.Dc, low as Boolean) as Void {
        var title = messageTitle(str(:waitingTitle));
        var hint = messageHint(str(:waitingHint));
        var words = dc.getTextDimensions(title, Graphics.FONT_MEDIUM)[1] + HINT_GAP * _s
            + dc.getTextDimensions(hint, Graphics.FONT_XTINY)[1];
        if (!low) {
            drawSea(dc);
        }
        drawWords(dc, title, hint, y(WAIT_WORDS) - words / 2);
    }

    // Two low swells, the one behind a bit slower.
    private function drawSea(dc as Graphics.Dc) as Void {
        var colours = _model.night ? Screen.SEA_NIGHT : Screen.SEA;
        var seconds = System.getTimer() / 1000;
        smooth(dc, true);
        dc.setColor(colours[0], Graphics.COLOR_TRANSPARENT);
        dc.fillPolygon(swell(SEA_TOP - 3, 4.1, 222, 2.6, 7 * seconds));
        dc.setColor(colours[1], Graphics.COLOR_TRANSPARENT);
        dc.fillPolygon(swell(SEA_TOP + 4, 3.7, 190, 0.4, 10 * seconds));
        smooth(dc, false);
        _ground = colours[1];
    }

    // Water up to a swell around `middle`, `moved` to the left. It is two waves of different lengths, so that it doesn't
    // look like a pattern: `length` and 5/8 of it. After five of the first both start over, so `moved` can stay small.
    private function swell(middle as Numeric, high as Float, length as Number, start as Float, moved as Number) as Array<Graphics.Point2D> {
        var points = [[_w, _h], [0, _h]] as Array<Graphics.Point2D>;
        var turn = 2 * Math.PI / length;
        moved %= 5 * length;
        for (var i = 0; i <= SEA_STEPS; i++) {
            var x = 218.0 * i / SEA_STEPS;
            var a = turn * (x + moved);
            points.add([x * _s, y(middle + high * (0.7 * Math.sin(a + start) + 0.3 * Math.sin(1.6 * a + 1.7 * start + 1)))]);
        }
        return points;
    }

    // ---- Helpers ----

    private function y(v as Numeric) as Float {
        return (v * _s + _dy).toFloat();
    }

    private function str(key as Symbol) as String {
        return orEmpty(_str[key]);
    }

    private function orEmpty(text as String or Null) as String {
        return text != null ? text : "";
    }

    // Width available for a row spanning top..bottom inside the round screen,
    // less room for the page dots on both sides.
    private function chordWidth(top as Float, bottom as Float) as Numeric {
        var dTop = (top - _cy).abs();
        var dBottom = (bottom - _cy).abs();
        var d = dTop > dBottom ? dTop : dBottom;
        if (d >= _r) {
            return 0;
        }
        return 2 * Math.sqrt(_r * _r - d * d) - 2 * 18 * _s;
    }

    // The first font from index `first` on whose text fits `width`; the smallest if none does.
    private function fitFont(dc as Graphics.Dc, fonts as Array<Graphics.FontDefinition>, text as String, first as Number, width as Numeric) as Graphics.FontDefinition {
        for (var i = first; i < fonts.size(); i++) {
            if (dc.getTextWidthInPixels(text, fonts[i]) <= width) {
                return fonts[i];
            }
        }
        return fonts[fonts.size() - 1];
    }

    private function ascent(dc as Graphics.Dc, font as Graphics.FontType) as Number {
        if (Graphics has :getFontAscent) {
            return Graphics.getFontAscent(font);
        }
        return dc.getFontHeight(font) * 3 / 4;
    }

    // Length of the leading number: an optional "-", then digits, "." and ":", and a "°" after them.
    private function numericPrefixLength(text as String) as Number {
        var chars = text.toCharArray();
        var n = 0;
        var digits = 0;
        for (var i = 0; i < chars.size(); i++) {
            var c = chars[i].toNumber();
            if (c >= 48 && c <= 57) {
                digits++;
            } else if (c == 0xB0 && digits > 0) {
                return i + 1;
            } else if (!(c == 46 || c == 58 || (c == 45 && i == 0))) {
                break;
            }
            n = i + 1;
        }
        return digits > 0 ? n : 0;
    }

    private function ageText(ms as Number or Null) as String {
        if (ms == null) {
            return "";
        }
        var s = ms / 1000;
        if (s < 60) {
            return s.toString() + " s";
        }
        if (s < 3600) {
            return (s / 60).toString() + " min";
        }
        return (s / 3600).toString() + " h";
    }
}
