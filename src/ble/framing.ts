/*
 * How a protocol message travels over BLE: split into pieces of at most 20 bytes, because Connect IQ can't write
 * more than 20 bytes to a characteristic and values arriving at the watch are cut at 20 bytes.
 *
 *   byte 0       header: bit 7 first piece, bit 6 last piece, bits 0–5 the message number (0–63)
 *   bytes 1–19   the next part of the message's UTF-8
 *
 * The same framing both ways. The text is decoded only once the message is whole, so a multi-byte character
 * (`—`, `°`) split across two pieces is safe.
 */

export const PIECE_SIZE = 20
export const PAYLOAD_SIZE = PIECE_SIZE - 1
const FIRST = 0x80
const LAST = 0x40
const NUMBER_MASK = 0x3f

/** [text] as pieces, each with [messageNumber] (taken modulo 64). An empty text is one piece with no payload. */
export function splitMessage(text: string, messageNumber: number): Buffer[] {
  const bytes = Buffer.from(text, 'utf8')
  const number = messageNumber & NUMBER_MASK
  const count = Math.max(1, Math.ceil(bytes.length / PAYLOAD_SIZE))
  const pieces: Buffer[] = []
  for (let i = 0; i < count; i++) {
    const header = number | (i === 0 ? FIRST : 0) | (i === count - 1 ? LAST : 0)
    pieces.push(Buffer.concat([Buffer.from([header]), bytes.subarray(i * PAYLOAD_SIZE, (i + 1) * PAYLOAD_SIZE)]))
  }
  return pieces
}

/** Joins pieces back into messages. A piece that doesn't fit the message in progress drops that message. */
export class Reassembler {
  private parts: Buffer[] | null = null
  private number = -1
  private size = 0

  constructor(private readonly maxBytes = 1024) {}

  /** Returns the message this piece completes, or null. */
  push(piece: Uint8Array): string | null {
    if (piece.length === 0) return null
    const header = piece[0]
    const number = header & NUMBER_MASK
    const payload = Buffer.from(piece.subarray(1))
    if (header & FIRST) {
      this.parts = [payload]
      this.number = number
      this.size = payload.length
    } else if (this.parts && number === this.number) {
      this.parts.push(payload)
      this.size += payload.length
    } else {
      this.reset()
      return null
    }
    if (this.size > this.maxBytes) {
      this.reset()
      return null
    }
    if (header & LAST) {
      const text = Buffer.concat(this.parts).toString('utf8')
      this.reset()
      return text
    }
    return null
  }

  reset(): void {
    this.parts = null
    this.number = -1
    this.size = 0
  }
}
