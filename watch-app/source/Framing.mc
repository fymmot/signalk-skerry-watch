import Toybox.Lang;
import Toybox.StringUtil;

// How a protocol message travels over Bluetooth LE to and from the signalk-skerry-watch plugin.
// The same as the plugin's src/ble/framing.ts.
//
// A watch can't write more than 20 bytes to a characteristic, and values that reach the watch are cut at
// 20 bytes, so every message goes in pieces of at most 20 bytes:
//
//   byte 0       header: bit 7 first piece, bit 6 last piece, bits 0-5 the message number (0-63)
//   bytes 1-19   the next part of the message's UTF-8
//
// The text is decoded only once the message is whole, so "—" and "°" split across pieces are safe.
module Framing {

    const PIECE_SIZE = 20;
    const PAYLOAD_SIZE = 19;
    const FIRST = 0x80;
    const LAST = 0x40;
    const NUMBER_MASK = 0x3f;
    // A message that grows past this is dropped.
    const MAX_BYTES = 1024;

    // The UTF-8 bytes of a String.
    function toBytes(text as String) as ByteArray {
        if (text.length() == 0) {
            return new [0]b;
        }
        return StringUtil.convertEncodedString(text, {
            :fromRepresentation => StringUtil.REPRESENTATION_STRING_PLAIN_TEXT,
            :toRepresentation => StringUtil.REPRESENTATION_BYTE_ARRAY,
            :encoding => StringUtil.CHAR_ENCODING_UTF8
        }) as ByteArray;
    }

    // The String for UTF-8 bytes, or null when they aren't valid UTF-8.
    function toText(bytes as ByteArray) as String or Null {
        if (bytes.size() == 0) {
            return "";
        }
        try {
            return StringUtil.convertEncodedString(bytes, {
                :fromRepresentation => StringUtil.REPRESENTATION_BYTE_ARRAY,
                :toRepresentation => StringUtil.REPRESENTATION_STRING_PLAIN_TEXT,
                :encoding => StringUtil.CHAR_ENCODING_UTF8
            }) as String;
        } catch (e) {
            return null;
        }
    }

    // [text] as an Array of ByteArray pieces, each carrying [number] (taken modulo 64).
    function split(text as String, number as Number) as Array<ByteArray> {
        var bytes = toBytes(text);
        var size = bytes.size();
        var count = (size + PAYLOAD_SIZE - 1) / PAYLOAD_SIZE;
        if (count < 1) {
            count = 1;
        }
        var pieces = [] as Array<ByteArray>;
        for (var i = 0; i < count; i++) {
            var header = number & NUMBER_MASK;
            if (i == 0) {
                header = header | FIRST;
            }
            if (i == count - 1) {
                header = header | LAST;
            }
            var piece = new [1]b;
            piece[0] = header;
            var start = i * PAYLOAD_SIZE;
            var end = start + PAYLOAD_SIZE;
            if (end > size) {
                end = size;
            }
            if (end > start) {
                piece.addAll(bytes.slice(start, end));
            }
            pieces.add(piece);
        }
        return pieces;
    }
}

// Joins pieces back into messages. A piece that doesn't fit the message in progress drops that message.
class Reassembler {

    private var _parts as ByteArray or Null = null;
    private var _number as Number = -1;

    function initialize() {
    }

    // The message this piece completes, or null.
    function push(piece as ByteArray or Null) as String or Null {
        if (piece == null || piece.size() == 0) {
            return null;
        }
        var header = piece[0];
        var number = header & Framing.NUMBER_MASK;
        var payload = piece.slice(1, null);
        if ((header & Framing.FIRST) != 0) {
            _parts = payload;
            _number = number;
        } else if (_parts != null && number == _number) {
            (_parts as ByteArray).addAll(payload);
        } else {
            reset();
            return null;
        }
        var bytes = _parts as ByteArray;
        if (bytes.size() > Framing.MAX_BYTES) {
            reset();
            return null;
        }
        if ((header & Framing.LAST) != 0) {
            reset();
            return Framing.toText(bytes);
        }
        return null;
    }

    function reset() as Void {
        _parts = null;
        _number = -1;
    }
}
