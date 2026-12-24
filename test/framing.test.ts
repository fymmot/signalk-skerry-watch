import { describe, expect, it } from 'vitest'
import { PIECE_SIZE, Reassembler, splitMessage } from '../src/ble/framing'

describe('framing', () => {
  it('sends a short message as one piece, first and last', () => {
    const [piece, ...rest] = splitMessage('B', 5)
    expect(rest).toEqual([])
    expect(piece[0]).toBe(0x80 | 0x40 | 5)
    expect(piece.subarray(1).toString()).toBe('B')
  })

  it('splits on bytes, at most 20 per piece, and joins back, multi-byte characters included', () => {
    const text = 'V|8|0|6.4,—,38° S@38,—,12.68,—,—,—'
    for (let shift = 0; shift < 20; shift++) {
      const message = 'x'.repeat(shift) + text
      const pieces = splitMessage(message, 63)
      expect(pieces.every((p) => p.length <= PIECE_SIZE)).toBe(true)
      expect(pieces.map((p) => p[0] & 0xc0)).toEqual(
        pieces.map((_, i) => (i === 0 ? 0x80 : 0) | (i === pieces.length - 1 ? 0x40 : 0))
      )
      const r = new Reassembler()
      const out = pieces.map((p) => r.push(p))
      expect(out.slice(0, -1).every((o) => o === null)).toBe(true)
      expect(out.at(-1)).toBe(message)
    }
  })

  it('numbers messages modulo 64', () => {
    expect(splitMessage('B', 64)[0][0] & 0x3f).toBe(0)
    expect(splitMessage('B', 65)[0][0] & 0x3f).toBe(1)
  })

  it('drops a message whose pieces do not fit together', () => {
    const r = new Reassembler()
    const a = splitMessage('H|2|vivoactive4s-and-more', 1)
    const b = splitMessage('H|2|fenix7', 2)
    expect(a.length).toBeGreaterThan(1)
    expect(r.push(a[0])).toBeNull()
    // A piece of another message that isn't a first piece: both are dropped.
    expect(r.push(Buffer.from([2, 0x41]))).toBeNull()
    expect(r.push(a[1])).toBeNull()
    // A new first piece starts over.
    expect(r.push(b[0])).toBe('H|2|fenix7')
    // A middle piece with no first piece is ignored.
    expect(r.push(a[1])).toBeNull()
    expect(r.push(Buffer.alloc(0))).toBeNull()
  })

  it('drops a message that grows past the limit', () => {
    const r = new Reassembler(30)
    const pieces = splitMessage('y'.repeat(60), 3)
    expect(pieces.map((p) => r.push(p)).every((o) => o === null)).toBe(true)
  })

  it('sends an empty message as one empty piece', () => {
    const pieces = splitMessage('', 0)
    expect(pieces).toHaveLength(1)
    expect(new Reassembler().push(pieces[0])).toBe('')
  })
})
