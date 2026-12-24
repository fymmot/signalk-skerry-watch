import { readFileSync } from 'fs'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { formatSlot } from '../src/format/formatter'
import { DEFAULT_MAX_AGE, NO_VALUE, Slot } from '../src/settings/model'

/*
 * Every entry of `fixtures/watch-format-v1.json` through the formatter. The phone app runs its own formatter over a
 * byte-for-byte copy of the same file, so the watch reads the same text whichever way the data arrives.
 * Maximum ages are the brief's example document's, which are also the defaults.
 */

interface Fixture {
  description: string
  path: string
  siValue: number | null
  siUnit: string | null
  slot: { unit: Slot['unit']; decimals: number; format: Slot['format'] }
  ageSeconds: number
  expected: string
}

const fixtures: Fixture[] = JSON.parse(readFileSync(join(__dirname, '..', 'fixtures', 'watch-format-v1.json'), 'utf8'))

describe('watch-format-v1 fixtures', () => {
  it.each(fixtures.map((f) => [f.description, f] as const))('%s', (_d, f) => {
    const slot: Slot = { path: f.path, label: 'X', ...f.slot }
    expect(formatSlot(slot, f.siValue, f.siUnit, f.ageSeconds, DEFAULT_MAX_AGE)).toBe(f.expected)
  })

  it('cover what the brief asks for', () => {
    const units = new Set(fixtures.map((f) => `${f.siUnit}>${f.slot.unit}`))
    for (const c of ['m/s>kn', 'm/s>km/h', 'm/s>m/s', 'K>°C', 'rad>', 'ratio>%', 'm>m', 'm>ft', 'Pa>hPa', 'V>V', 'A>A', 'W>W']) {
      expect(units, c).toContain(c)
    }
    expect(fixtures.some((f) => f.siValue === null)).toBe(true)
    expect(fixtures.some((f) => f.siValue !== null && f.expected === NO_VALUE)).toBe(true)
    expect(fixtures.some((f) => (f.siValue ?? 0) < 0)).toBe(true)
    expect(fixtures.some((f) => f.siValue === 0)).toBe(true)
    expect(fixtures.some((f) => f.description.includes('tie'))).toBe(true)
  })
})
