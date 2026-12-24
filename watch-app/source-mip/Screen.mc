import Toybox.Lang;

// Watches with a reflective screen that is always on (MIP): 64 colours, and no dimmed mode for apps.
module Screen {

    // True wind; night mode, brightest first, and its port and starboard. All in the 64-colour palette, so
    // all watches look the same.
    const BLUE as Number = 0x55AAFF;
    const NIGHT as Array<Number> = [0xFF5555, 0xFF0000, 0x550000] as Array<Number>;
    const NIGHT_PORT as Number = 0xAA0000;
    const NIGHT_STBD as Number = 0x005500;

    // The course page's line behind the boat.
    const COURSE_TRACK as Number = 0x555555;
    // The boat on the wind dial: the darkest grey there is.
    const HULL as Number = 0x555555;
    // A finer line on the history graph, and its quarter marks.
    const ROOMY as Boolean = false;

    // The history graph: [line, fill at the top, fill at the bottom] for a depth, anything else and at
    // night. The palette has no steps between these, so the fill is one colour.
    const GRAPH_BANDS as Number = 1;
    const GRAPH_WATER as Array<Number> = [0x00AAFF, 0x0055AA, 0x0055AA] as Array<Number>;
    const GRAPH_OTHER as Array<Number> = [0xFFFFFF, 0x555555, 0x555555] as Array<Number>;
    const GRAPH_NIGHT as Array<Number> = [0xFF5555, 0x550000, 0x550000] as Array<Number>;

    // The waiting screen, near the app icon's colours: a depth line as it lights up, just after, and the rest of the
    // time, and the skerries. The lines end over the words without fading.
    const DEPTH_LINES as Array<Number> = [0xAAFFFF, 0x55AAAA, 0x005555] as Array<Number>;
    const LAND as Number = 0xFFFFFF;
    const FADE_STEPS as Number = 1;

    // These have no dimmed display mode for apps.
    function dims() as Boolean {
        return false;
    }

    function lowPower() as Boolean {
        return false;
    }

    function awake() as Boolean {
        return true;
    }
}
