import { readFileSync } from 'fs'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { encodeValues } from '../src/format/protocol'
import { Zone, zoneLevel } from '../src/format/zones'
import { Slot, WatchSettings } from '../src/settings/model'
import { parseSettingsText } from '../src/settings/validate'
import { ValueCache } from '../src/values'
import { EXAMPLE_SETTINGS_JSON } from './example'
import { fakeApp } from './fakeApp'

/* `fixtures/watch-zones-v1.json` is shared with the phone app, which must mark the same values. */

interface ZoneFixture {
  description: string
  value: number | null
  zones: Zone[] | null
  expected: number
}

const fixtures: ZoneFixture[] = JSON.parse(readFileSync(join(__dirname, '..', 'fixtures', 'watch-zones-v1.json'), 'utf8'))

function example(): WatchSettings {
  const parsed = parseSettingsText(EXAMPLE_SETTINGS_JSON)
  if (!parsed.ok) throw new Error('example')
  return parsed.settings
}

const VALUES = ['14.2', '38° S@38', '10.9', '52° S@52', '5.8', '12.4', '86', '13.1', '-4.2']
const SLOTS = 'V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,86,13.1,-4.2'

describe('watch-zones-v1 fixtures', () => {
  it.each(fixtures.map((f) => [f.description, f] as const))('%s', (_d, f) => {
    expect(zoneLevel(f.value, f.zones)).toBe(f.expected)
  })

  it('zones that are no zones mark nothing', () => {
    for (const zones of [undefined, 'warn', {}, [null], [undefined], [{}], [3]]) expect(zoneLevel(5, zones)).toBe(0)
    expect(zoneLevel(NaN, [{ lower: 4, state: 'warn' }])).toBe(0)
    expect(zoneLevel('5', [{ lower: 4, state: 'warn' }])).toBe(0)
  })
})

describe('zones in the Values message', () => {
  const encode = (levels: number[], values = VALUES, status = 0, variation?: string) =>
    encodeValues(example(), status, values, '212', undefined, '150:3', '43', variation, undefined, levels as never)

  it('go last, only for the values that have a mark', () => {
    expect(encode([0, 0, 0, 0, 0, 2, 1, 0, 0], VALUES, 0, '6')).toBe(`${SLOTS},212,150:3,43,6,5:2/6:1`)
    expect(encode([0, 0, 0, 0, 0, 0, 0, 0, 0], VALUES, 0, '6')).toBe(`${SLOTS},212,150:3,43,6`)
  })

  it('come after a dash for each entry that is missing before them', () => {
    expect(encode([0, 0, 0, 0, 0, 2, 0, 0, 0])).toBe(`${SLOTS},212,150:3,43,—,5:2`)
    expect(encodeValues(example(), 0, VALUES, undefined, undefined, undefined, undefined, undefined, undefined, [1, 0, 0, 0, 0, 0, 0, 0, 0])).toBe(`${SLOTS},—,—,—,—,0:1`)
  })

  it('leave out a value that is a dash, and all of them without a boat', () => {
    const gone = VALUES.map((v, i) => (i === 5 ? '—' : v))
    expect(encode([0, 0, 0, 0, 0, 2, 1, 0, 0], gone, 0, '6').endsWith(',43,6,6:1')).toBe(true)
    expect(encode([0, 0, 0, 0, 0, 2, 1, 0, 0], VALUES, 1, '6').split(',')).toHaveLength(9 + 4)
  })

  it("leave out a wind dial's number that isn't shown", () => {
    expect(example().pages[0].slots[2].showNumber).not.toBe(true)
    expect(encode([1, 0, 1, 0, 0, 0, 0, 0, 0], VALUES, 0, '6').endsWith(',6,0:1')).toBe(true)
    const shown = example()
    shown.pages[0].slots[2].showNumber = true
    expect(encodeValues(shown, 0, VALUES, undefined, undefined, undefined, undefined, undefined, undefined, [0, 0, 2, 0, 0, 0, 0, 0, 0]).endsWith(',2:2')).toBe(true)
  })

  it('count the entries of a course and an anchor page before them', () => {
    const slot: Slot = { path: 'navigation.speedOverGround', label: 'SOG', unit: 'kn', decimals: 1, format: 'number' }
    const pages: WatchSettings['pages'] = [
      { id: 'a', name: 'Course', layout: 'course', slots: [] },
      { id: 'b', name: 'Anchor', layout: 'anchor', slots: [] },
      { id: 'c', name: 'Speed', layout: 'one', slots: [slot] }
    ]
    const text = encodeValues({ ...example(), pages }, 0, ['5.8'], undefined, undefined, undefined, undefined, undefined, undefined, [1])
    expect(text.endsWith(',5.8,—,—,—,—,16:1')).toBe(true)
  })
})

describe('zones from the server', () => {
  it('are compared with the value in its own unit, and follow a change on the server', () => {
    const zones: Zone[] = [{ upper: 0.25, state: 'warn' }, { upper: 0.1, state: 'alarm' }]
    const battery = { value: 0.2, units: 'ratio', zones: zones as Zone[] | null }
    const f = fakeApp({ 'electrical.batteries.house.capacity.stateOfCharge': battery, 'environment.depth.belowTransducer': { value: 1, units: 'm' } })
    const cache = new ValueCache(f.app)
    const settings = example()
    cache.follow(settings.pages.flatMap((p) => p.slots.map((s) => s.path)))
    expect(cache.levels(settings)).toEqual([0, 0, 0, 0, 0, 0, 1, 0, 0])
    f.emit('electrical.batteries.house.capacity.stateOfCharge', 0.05)
    expect(cache.levels(settings)[6]).toBe(2)
    battery.zones = null
    expect(cache.levels(settings)[6]).toBe(0)
  })
})
