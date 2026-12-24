import Toybox.Lang;
import Toybox.Test;

// The same cases as the plugin's test/framing.test.ts.

(:test)
function framingSendsShortMessageAsOnePiece(logger as Logger) as Boolean {
    var pieces = Framing.split("B", 5);
    Test.assertEqual(pieces.size(), 1);
    Test.assertEqual(pieces[0].size(), 2);
    Test.assertEqual(pieces[0][0], 0x80 | 0x40 | 5);
    var text = new Reassembler().push(pieces[0]);
    Test.assert(text != null);
    Test.assertEqual(text as String, "B");
    return true;
}

(:test)
function framingRoundTripsMultiByteText(logger as Logger) as Boolean {
    // "—" is 3 bytes and "°" 2 in UTF-8; the shifts move them across piece boundaries.
    var text = "V|8|0|6.4,—,38° S@38,—,12.68,—,—,—";
    var prefix = "";
    for (var shift = 0; shift < 20; shift++) {
        var message = prefix + text;
        var pieces = Framing.split(message, 63);
        var r = new Reassembler();
        var out = null;
        for (var i = 0; i < pieces.size(); i++) {
            Test.assert(pieces[i].size() <= Framing.PIECE_SIZE);
            Test.assertEqual((pieces[i][0] & Framing.FIRST) != 0, i == 0);
            Test.assertEqual((pieces[i][0] & Framing.LAST) != 0, i == pieces.size() - 1);
            out = r.push(pieces[i]);
            if (i < pieces.size() - 1) {
                Test.assert(out == null);
            }
        }
        Test.assert(out != null);
        Test.assertEqual(out as String, message);
        prefix = prefix + "x";
    }
    return true;
}

(:test)
function framingMatchesThePluginBytes(logger as Logger) as Boolean {
    // The plugin's splitMessage("V|8|0|6.4,—,38° S@38,—,12.68", 70), byte for byte.
    var pieces = Framing.split("V|8|0|6.4,—,38° S@38,—,12.68", 70);
    Test.assertEqual(pieces.size(), 2);
    var expected = [
        [0x86, 0x56, 0x7c, 0x38, 0x7c, 0x30, 0x7c, 0x36, 0x2e, 0x34, 0x2c, 0xe2, 0x80, 0x94, 0x2c, 0x33, 0x38, 0xc2, 0xb0, 0x20]b,
        [0x46, 0x53, 0x40, 0x33, 0x38, 0x2c, 0xe2, 0x80, 0x94, 0x2c, 0x31, 0x32, 0x2e, 0x36, 0x38]b
    ];
    for (var p = 0; p < expected.size(); p++) {
        Test.assertEqual(pieces[p].size(), expected[p].size());
        for (var i = 0; i < expected[p].size(); i++) {
            Test.assertEqual(pieces[p][i], expected[p][i]);
        }
    }
    return true;
}

(:test)
function framingDropsPiecesThatDoNotFit(logger as Logger) as Boolean {
    var r = new Reassembler();
    var a = Framing.split("H|1|vivoactive4s-and-more", 1);
    var b = Framing.split("H|1|fenix7", 2);
    Test.assert(a.size() > 1);
    Test.assert(r.push(a[0]) == null);
    // A middle piece of another message: the message in progress is dropped.
    Test.assert(r.push([0x02, 0x41]b) == null);
    Test.assert(r.push(a[1]) == null);
    // A new first piece starts over.
    var joined = r.push(b[0]);
    Test.assert(joined != null);
    Test.assertEqual(joined as String, "H|1|fenix7");
    Test.assert(r.push(new [0]b) == null);
    return true;
}

(:test)
function boatChoiceFollowsTheSetting(logger as Logger) as Boolean {
    Test.assert(BoatChoice.accepts("Albatross", ""));
    Test.assert(BoatChoice.accepts(null, ""));
    Test.assert(BoatChoice.accepts(null, null));
    Test.assert(BoatChoice.accepts("Albatross", "Albatross"));
    Test.assert(!BoatChoice.accepts("Kestrel", "Albatross"));
    Test.assert(!BoatChoice.accepts(null, "Albatross"));
    // Typed in Garmin Connect: case doesn't matter.
    Test.assert(BoatChoice.accepts("Albatross", "albatross"));
    Test.assert(BoatChoice.accepts("Tärnö", "TÄRNÖ"));
    // A phone keyboard may add a space.
    Test.assert(BoatChoice.accepts("Albatross", "Albatross "));
    Test.assert(BoatChoice.accepts("Albatross", "  albatross"));
    Test.assert(BoatChoice.accepts("Kestrel", "   "));
    Test.assert(!BoatChoice.accepts("Albatross II", "Albatross"));
    Test.assertEqual(BoatChoice.clean(" Lilla Åsa  "), "lilla åsa");
    Test.assertEqual(BoatChoice.clean(null), "");
    return true;
}

(:test)
function boatWithoutAScanNameIsWorthAConnection(logger as Logger) as Boolean {
    // No name in the scan result: connect and read it.
    Test.assert(BoatChoice.mightBe(null, "Albatross"));
    Test.assert(BoatChoice.mightBe(null, ""));
    // A name the scan shows rules a boat out early.
    Test.assert(BoatChoice.mightBe("Albatross", "Albatross"));
    Test.assert(!BoatChoice.mightBe("Kestrel", "Albatross"));
    Test.assert(BoatChoice.mightBe("Kestrel", ""));
    // The scan may show a shortened name.
    Test.assert(BoatChoice.mightBe("Albatross of", "Albatross of the North"));
    Test.assert(!BoatChoice.mightBe("Albatross II", "Albatross"));
    return true;
}


(:test)
function framingCarriesAFullRoute(logger as Logger) as Boolean {
    // The largest Route a sender makes: 60 points of "xxxx:yyyy", about 600 bytes in 33 pieces.
    var message = "R|65535|";
    for (var i = 0; i < 60; i++) {
        message += (i > 0 ? "/" : "") + "1000:1000";
    }
    Test.assert(Framing.toBytes(message).size() > 600);
    var pieces = Framing.split(message, 12);
    var r = new Reassembler();
    var out = null;
    for (var i = 0; i < pieces.size(); i++) {
        out = r.push(pieces[i]);
    }
    Test.assert(out != null);
    Test.assertEqual(out as String, message);
    var route = Protocol.parse(out) as Protocol.Route;
    Test.assertEqual(route.size(), 60);
    return true;
}
