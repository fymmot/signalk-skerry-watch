import Toybox.Graphics;
import Toybox.Lang;

// Watches with Roboto Condensed as a vector font: any size, straight from the watch.
module Fonts {

    // The design's own face and size (Roboto Condensed, `size` px on the
    // 390 px screen), scaled to a screen `w` wide; `fallback` if the watch hasn't the face.
    // Garmin's size is the face's line height, 1.172 times the design's.
    function font(size as Number, bold as Boolean, fallback as Graphics.FontDefinition, w as Number) as Graphics.FontType {
        var f = Graphics.getVectorFont({
            :face => bold ? ["RobotoCondensedBold", "RobotoRegular"] : ["RobotoCondensedRegular", "RobotoRegular"],
            :size => (size * 1.172 * w / 390.0 + 0.5).toNumber()
        });
        return f != null ? f : fallback;
    }

    // For values, largest first (PageView.VALUE_CAPS). Thin ones for several on a dimmed screen.
    function valueFonts(w as Number, bold as Boolean) as Array<Graphics.FontType> {
        return [font(120, bold, Graphics.FONT_NUMBER_HOT, w), font(96, bold, Graphics.FONT_NUMBER_MEDIUM, w),
            font(72, bold, Graphics.FONT_NUMBER_MILD, w), font(48, bold, Graphics.FONT_MEDIUM, w),
            font(36, bold, Graphics.FONT_TINY, w), font(27, bold, Graphics.FONT_XTINY, w)] as Array<Graphics.FontType>;
    }

    // All other text, at the design's sizes.
    function textFonts(w as Number) as Dictionary<Symbol, Graphics.FontType> {
        return {
            :label => font(25, false, Graphics.FONT_XTINY, w),
            :unitHuge => font(32, false, Graphics.FONT_TINY, w),
            :unitCell => font(24, false, Graphics.FONT_XTINY, w),
            :letter => font(27, true, Graphics.FONT_XTINY, w),
            :graphLabel => font(21, false, Graphics.FONT_XTINY, w),
            :graphUnit => font(28, false, Graphics.FONT_XTINY, w),
            :graphNumber => font(25, true, Graphics.FONT_XTINY, w),
            :graphSpan => font(19, false, Graphics.FONT_XTINY, w),
            :graphHint => font(19, false, Graphics.FONT_XTINY, w),
            :graphTitle => font(36, true, Graphics.FONT_TINY, w),
        } as Dictionary<Symbol, Graphics.FontType>;
    }

    function hasGlyphs(text as String) as Boolean {
        return true;
    }
}
