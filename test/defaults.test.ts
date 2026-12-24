import { describe, expect, it } from 'vitest'
import { defaultSettings } from '../src/settings/defaults'
import { Page } from '../src/settings/model'
import { validateSettings } from '../src/settings/validate'
import { exampleSettings } from './example'

/** The example's page with its units left to the server. */
const automatic = (page: Page): Page => ({ ...page, slots: page.slots.map((s) => (s.format === 'number' ? { ...s, unit: 'auto' } : s)) })

const FULL = [
  'environment.wind.speedApparent',
  'environment.wind.angleApparent',
  'environment.wind.speedTrue',
  'environment.wind.angleTrueWater',
  'navigation.speedOverGround',
  'environment.depth.belowTransducer',
  'electrical.batteries.house.capacity.stateOfCharge',
  'electrical.batteries.house.voltage',
  'electrical.batteries.house.current'
]

describe('default pages', () => {
  it("a fully equipped boat gets the example's pages", () => {
    const s = defaultSettings(new Set(FULL))
    expect(s.pages).toEqual(exampleSettings().pages.map(automatic))
    expect(s.schemaVersion).toBe(2)
    expect(s.configId).toBe(0)
    expect(validateSettings(s)).toEqual([])
  })

  it('the wind dial holds true wind too, even where the server has none', () => {
    const s = defaultSettings(new Set(['environment.wind.speedApparent', 'environment.wind.angleApparent']))
    expect(s.pages).toEqual([automatic(exampleSettings().pages[0])])
  })

  it("pages whose paths don't exist are left out", () => {
    expect(defaultSettings(new Set()).pages).toEqual([])
    expect(defaultSettings(new Set(['environment.wind.speedApparent'])).pages).toEqual([])
  })

  it('a battery without current gets two values', () => {
    const s = defaultSettings(new Set(FULL.filter((p) => !p.endsWith('.current'))))
    expect(s.pages[2]).toMatchObject({ id: 'battery', layout: 'two' })
    expect(s.pages[2].slots.map((x) => x.label)).toEqual(['BATTERY', 'VOLTAGE'])
  })

  it('a page with one of its two values shows that one', () => {
    const s = defaultSettings(new Set(['navigation.speedOverGround']))
    expect(s.pages).toHaveLength(1)
    expect(s.pages[0]).toMatchObject({ id: 'speed-depth', name: 'Speed', layout: 'one' })
  })

  it('depth falls back to below keel, then below surface', () => {
    expect(defaultSettings(new Set(['environment.depth.belowKeel', 'environment.depth.belowSurface'])).pages[0].slots[0].path).toBe(
      'environment.depth.belowKeel'
    )
  })

  it('the first battery has both values, then is called house, then comes first by id', () => {
    const paths = (ids: Array<[string, boolean, boolean]>) =>
      new Set(
        ids.flatMap(([id, soc, v]) => [
          ...(soc ? [`electrical.batteries.${id}.capacity.stateOfCharge`] : []),
          ...(v ? [`electrical.batteries.${id}.voltage`] : [])
        ])
      )
    const battery = (ids: Array<[string, boolean, boolean]>) => defaultSettings(paths(ids)).pages[0].slots[0].path.split('.')[2]
    expect(battery([['start', true, true], ['house', true, true]])).toBe('house')
    expect(battery([['house', false, true], ['b', true, true]])).toBe('b')
    expect(battery([['b', true, true], ['a', true, true]])).toBe('a')
  })
})
