import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

// Watches without Roboto Condensed as a vector font: the app's own fonts, a set for each screen width
// (fonts/, made by tools/graph-font.py).
module Fonts {

    // For values, largest first (PageView.VALUE_CAPS). Thin ones for several on a dimmed screen.
    function valueFonts(w as Number, bold as Boolean) as Array<Graphics.FontType> {
        var ids = bold
            ? [Rez.Fonts.ValueHuge, Rez.Fonts.GraphValue, Rez.Fonts.GraphValueSmall, Rez.Fonts.ValueCell, Rez.Fonts.ValueTiny, Rez.Fonts.GraphNumber]
            : [Rez.Fonts.ThinHuge, Rez.Fonts.ThinLarge, Rez.Fonts.ThinMedium, Rez.Fonts.ThinCell, Rez.Fonts.ThinTiny, Rez.Fonts.GraphHint];
        var fonts = [] as Array<Graphics.FontType>;
        for (var i = 0; i < ids.size(); i++) {
            fonts.add(WatchUi.loadResource(ids[i]) as Graphics.FontType);
        }
        return fonts;
    }

    // All other text, at the design's sizes.
    function textFonts(w as Number) as Dictionary<Symbol, Graphics.FontType> {
        var small = WatchUi.loadResource(Rez.Fonts.GraphHint) as Graphics.FontType;
        var unit = WatchUi.loadResource(Rez.Fonts.GraphUnit) as Graphics.FontType;
        var bold = WatchUi.loadResource(Rez.Fonts.GraphNumber) as Graphics.FontType;
        return {
            :label => small,
            :unitHuge => unit,
            :unitCell => small,
            :letter => bold,
            :graphLabel => WatchUi.loadResource(Rez.Fonts.GraphLabel) as Graphics.FontType,
            :graphUnit => unit,
            :graphNumber => bold,
            :graphSpan => WatchUi.loadResource(Rez.Fonts.GraphSpan) as Graphics.FontType,
            :graphHint => small,
            :graphTitle => Graphics.FONT_TINY,
        } as Dictionary<Symbol, Graphics.FontType>;
    }

    // Whether textFonts can write this. They have Latin-1, dashes and the ellipsis (tools/graph-font.py).
    function hasGlyphs(text as String) as Boolean {
        var chars = text.toCharArray();
        for (var i = 0; i < chars.size(); i++) {
            var c = chars[i].toNumber();
            if (c < 0x20 || (c > 0x7E && c < 0xA0) || c == 0xAD || (c > 0xFF && c != 0x2013 && c != 0x2014 && c != 0x2026)) {
                return false;
            }
        }
        return true;
    }
}
