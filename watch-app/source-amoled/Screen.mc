import Toybox.Lang;
import Toybox.System;

// Watches with an AMOLED screen: many colours and fine detail, and a dimmed mode the app stays on in.
module Screen {

    // True wind; night mode, brightest first, and its port and starboard. All in the 64-colour palette, so
    // all watches look the same.
    const BLUE as Number = 0x55AAFF;
    const NIGHT as Array<Number> = [0xFF5555, 0xFF0000, 0x550000] as Array<Number>;
    const NIGHT_PORT as Number = 0xAA0000;
    const NIGHT_STBD as Number = 0x005500;

    // The course page's line behind the boat.
    const COURSE_TRACK as Number = 0x333333;
    // The boat on the wind dial: darker than the small ticks.
    const HULL as Number = 0x444444;
    // A finer line on the history graph, and its quarter marks.
    const ROOMY as Boolean = true;

    // The history graph: [line, fill at the top, fill at the bottom] for a depth, anything else and at
    // night. The fill fades in this many steps.
    const GRAPH_BANDS as Number = 32;
    const GRAPH_WATER as Array<Number> = [0x00AAFF, 0x0072C4, 0x002B52] as Array<Number>;
    const GRAPH_OTHER as Array<Number> = [0xFFFFFF, 0x6A6A6A, 0x262626] as Array<Number>;
    const GRAPH_NIGHT as Array<Number> = [0xFF5555, 0x5A1A16, 0x260B09] as Array<Number>;

    // The waiting screen, in the app icon's colours: a depth line as it lights up, just after, and the rest of the
    // time, and the skerries. The lines fade out over the words in this many steps.
    const DEPTH_LINES as Array<Number> = [0xA9C6CA, 0x6A8F99, 0x35545F] as Array<Number>;
    const LAND as Number = 0xF6EFE4;
    const FADE_STEPS as Number = 12;

    // The watch can dim the screen and keep the app on it.
    function dims() as Boolean {
        return true;
    }

    // True while it has (always on).
    function lowPower() as Boolean {
        return System.getDisplayMode() == System.DISPLAY_MODE_LOW_POWER;
    }

    // False while the screen is dimmed or off.
    function awake() as Boolean {
        return System.getDisplayMode() == System.DISPLAY_MODE_HIGH_POWER;
    }
}
