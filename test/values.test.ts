import { describe, expect, it } from 'vitest'
import { WatchSettings } from '../src/settings/model'
import { parseSettingsText } from '../src/settings/validate'
import { HEADING_PATH, TARGET_ANGLE_PATH, TRUE_HEADING_PATH, VARIATION_PATH, ValueCache } from '../src/values'
import { EXAMPLE_SETTINGS_JSON } from './example'
import { fakeApp } from './fakeApp'

function example(): WatchSettings {
  const parsed = parseSettingsText(EXAMPLE_SETTINGS_JSON)
  if (!parsed.ok) throw new Error('example')
  return parsed.settings
}

const T0 = Date.parse('2026-12-20T12:00:00Z')

describe('value cache', () => {
  it('keeps the latest value and when it arrived', () => {
    let now = T0
    const f = fakeApp()
    const cache = new ValueCache(f.app, () => now)
    cache.follow(['navigation.speedOverGround'])
    expect(f.subscriptions).toHaveLength(1)
    expect(f.subscriptions[0].subscription.subscribe.map((s) => s.path).sort()).toEqual(['navigation', 'navigation.speedOverGround'])
    f.emit('navigation.speedOverGround', 3.2)
    now += 500
    f.emit('navigation.speedOverGround', 3.3)
    expect(cache.get('navigation.speedOverGround')).toEqual({ value: 3.3, receivedAt: T0 + 500 })
    expect(cache.get('navigation.headingTrue')).toBeUndefined()
  })

  it('takes a value that arrives inside its parent object', () => {
    const f = fakeApp()
    const cache = new ValueCache(f.app, () => T0)
    cache.follow(['navigation.attitude.roll'])
    f.emit('navigation.attitude', { roll: 0.1, pitch: 0.02, yaw: 1 })
    expect(cache.get('navigation.attitude.roll')?.value).toBe(0.1)
    expect(cache.unitOf('navigation.attitude.roll')).toBe('rad')
  })

  it('dates a replayed value by its own timestamp, never in the future', () => {
    const f = fakeApp({
      'navigation.speedOverGround': { value: 3, timestamp: '2026-12-20T11:00:00Z' },
      'environment.depth.belowTransducer': { value: 4, timestamp: '2027-01-01T00:00:00Z' },
      'environment.wind.speedApparent': { value: 5 }
    })
    const cache = new ValueCache(f.app, () => T0)
    cache.follow(['navigation.speedOverGround', 'environment.depth.belowTransducer', 'environment.wind.speedApparent'])
    expect(cache.get('navigation.speedOverGround')?.receivedAt).toBe(T0 - 3_600_000)
    expect(cache.get('environment.depth.belowTransducer')?.receivedAt).toBe(T0)
    expect(cache.get('environment.wind.speedApparent')?.receivedAt).toBe(T0)
  })

  it('formats every slot, stale and missing values as —', () => {
    let now = T0
    const f = fakeApp({
      'environment.wind.speedApparent': { value: 5, units: 'm/s' },
      'environment.wind.angleApparent': { value: -0.5, units: 'rad' },
      'electrical.batteries.house.voltage': { value: 12.68, units: 'V' }
    })
    const cache = new ValueCache(f.app, () => now)
    const settings = example()
    cache.follow(settings.pages.flatMap((p) => p.slots.map((s) => s.path)))
    const texts = cache.format(settings)
    expect(texts.slice(0, 2)).toEqual(['9.7', '29° P@-29'])
    expect(texts).toContain('12.7')
    expect(texts).toContain('—')
    now += 11_000
    const later = cache.format(settings)
    // Wind is older than its 10 s; the battery has 120 s.
    expect(later.slice(0, 2)).toEqual(['—', '—'])
    expect(later).toContain('12.7')
  })

  it('gives the heading in whole degrees from 0 to 359, or a dash when missing or too old', () => {
    let now = T0
    const f = fakeApp()
    const cache = new ValueCache(f.app, () => now)
    const settings = example()
    cache.follow([HEADING_PATH])
    expect(cache.heading(settings)).toBe('—')
    f.emit(HEADING_PATH, 3.7)
    expect(cache.heading(settings)).toBe('212')
    f.emit(HEADING_PATH, 6.2826) // 359.97° rounds up to 360
    expect(cache.heading(settings)).toBe('0')
    f.emit(HEADING_PATH, -0.0175)
    expect(cache.heading(settings)).toBe('359')
    f.emit(HEADING_PATH, 0.1745)
    now += 10_000
    expect(cache.heading(settings)).toBe('10')
    now += 1
    expect(cache.heading(settings)).toBe('—')
  })

  it('makes the magnetic heading from the true one when that is all there is', () => {
    let now = T0
    const f = fakeApp()
    const cache = new ValueCache(f.app, () => now)
    const settings = example()
    const rad = (degrees: number) => (degrees * Math.PI) / 180
    cache.follow([HEADING_PATH, TRUE_HEADING_PATH, VARIATION_PATH])
    expect(cache.variation()).toBeUndefined()
    f.emit(TRUE_HEADING_PATH, rad(3))
    // No variation: true, and the watch isn't told of one.
    expect(cache.heading(settings)).toBe('3')
    f.emit(VARIATION_PATH, rad(6))
    expect(cache.heading(settings)).toBe('357')
    expect(cache.variation()).toBe('6')
    f.emit(HEADING_PATH, rad(200))
    expect(cache.heading(settings)).toBe('200')
    f.emit(VARIATION_PATH, rad(-12.4))
    expect(cache.variation()).toBe('-12')
    // The compass went quiet, the satellite compass didn't. The variation never gets too old.
    now += 11_000
    f.emit(TRUE_HEADING_PATH, rad(90))
    expect(cache.heading(settings)).toBe('102')
    expect(cache.variation()).toBe('-12')
  })

  it('keeps a slow sensor for 2 minutes, or as long as its metadata says', () => {
    let now = T0
    const paths = ['environment.water.temperature', 'environment.outside.pressure', 'environment.depth.belowKeel', 'propulsion.main.temperature']
    const f = fakeApp({
      [paths[0]]: { value: 290, units: 'K' },
      [paths[1]]: { value: 101300, units: 'Pa', timeout: 600 },
      [paths[2]]: { value: 5, units: 'm', timeout: 2 },
      [paths[3]]: { value: 350, units: 'K' }
    })
    const cache = new ValueCache(f.app, () => now)
    const units = ['°C', 'hPa', 'm', '°C']
    const settings = example()
    settings.pages = paths.map((path, i) => ({
      id: String(i),
      name: '',
      layout: 'one',
      slots: [{ path, label: 'X', unit: units[i], decimals: 0, format: 'number' }]
    }))
    cache.follow(paths)
    // A shorter timeout than our own doesn't count.
    now += 10_000
    expect(cache.format(settings)).toEqual(['17', '1013', '5', '77'])
    now += 1000
    expect(cache.format(settings)).toEqual(['17', '1013', '—', '—'])
    now += 110_000
    expect(cache.format(settings)).toEqual(['—', '1013', '—', '—'])
    now += 480_000
    expect(cache.format(settings)).toEqual(['—', '—', '—', '—'])
  })

  it('gives the polar target angle without its side, only for a dial and while it is current', () => {
    let now = T0
    const f = fakeApp()
    const cache = new ValueCache(f.app, () => now)
    const settings = example()
    cache.follow([TARGET_ANGLE_PATH])
    expect(cache.targetAngle(settings)).toBeUndefined()
    f.emit(TARGET_ANGLE_PATH, 0.7505)
    expect(cache.targetAngle(settings)).toBe('43')
    f.emit(TARGET_ANGLE_PATH, -0.7505)
    expect(cache.targetAngle(settings)).toBe('43')
    f.emit(TARGET_ANGLE_PATH, -2.67519)
    expect(cache.targetAngle(settings)).toBe('153')
    expect(cache.targetAngle({ ...settings, pages: settings.pages.filter((p) => p.layout !== 'dial') })).toBeUndefined()
    now += 10_000
    expect(cache.targetAngle(settings)).toBe('153')
    now += 1
    expect(cache.targetAngle(settings)).toBeUndefined()
    // The polar plugin clears it when the wind or the polar is gone.
    f.emit(TARGET_ANGLE_PATH, 0.7505)
    f.emit(TARGET_ANGLE_PATH, null)
    expect(cache.targetAngle(settings)).toBeUndefined()
    f.emit(TARGET_ANGLE_PATH, 0)
    expect(cache.targetAngle(settings)).toBeUndefined()
  })

  it('subscribes again only when the paths change, and lets go on stop', () => {
    const f = fakeApp()
    const cache = new ValueCache(f.app, () => T0)
    cache.follow(['a.b', 'c.d'])
    cache.follow(['c.d', 'a.b', 'a.b'])
    expect(f.subscriptions).toHaveLength(1)
    f.emit('a.b', 1)
    cache.follow(['a.b'])
    expect(f.subscriptions).toHaveLength(1)
    expect(f.subscriptions[0].subscription.subscribe.map((s) => s.path).sort()).toEqual(['a', 'a.b'])
    expect(cache.get('a.b')?.value).toBe(1)
    cache.stop()
    expect(f.subscriptions).toHaveLength(0)
    expect(cache.get('a.b')).toBeUndefined()
  })
})
