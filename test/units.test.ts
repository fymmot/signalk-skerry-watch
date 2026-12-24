import { describe, expect, it } from 'vitest'
import { AutoUnits } from '../src/api'
import { formatDistance } from '../src/format/course'
import { encodeConfig } from '../src/format/protocol'
import { UNITS, conversionFor, convertAuto, defaultAutoUnit, resolveAutoUnit, unitText, unitsFor } from '../src/format/units'
import createPlugin from '../src/plugin'
import { WatchSession } from '../src/session'
import { WatchSettings } from '../src/settings/model'
import { ValueCache } from '../src/values'
import { fakeApp } from './fakeApp'

const AIR = 'environment.outside.temperature'
const BARO = 'environment.outside.pressure'
const settings = (...paths: string[]): WatchSettings => ({
  schemaVersion: 2,
  configId: 4,
  maxAgeSeconds: { default: 10, electrical: 120, tanks: 120 },
  pages: paths.map((path, i) => ({
    id: `p${i}`,
    name: 'P',
    layout: 'one',
    slots: [{ path, label: `V${i}`, unit: 'auto', decimals: 1, format: 'number' }]
  }))
})
const fahrenheit = { targetUnit: 'F', symbol: '°F', convert: (k: number) => ((k - 273.15) * 9) / 5 + 32 }

describe('units', () => {
  it.each([
    ['K', '°F', 293.15, 68],
    ['K', '°C', 293.15, 20],
    ['Pa', 'inHg', 101325, 29.92],
    ['Pa', 'psi', 101325, 14.7],
    ['Pa', 'bar', 101325, 1.01],
    ['m/s', 'mph', 10, 22.37],
    ['m/s', 'Bf', 10, 5.23],
    ['m', 'fm', 10, 5.47],
    ['m', 'nm', 1852, 1],
    ['m3', 'gal', 0.1, 26.42],
    ['m3/s', 'gal/h', 1e-6, 0.95],
    ['m3/s', 'L/h', 1e-6, 3.6],
    ['Hz', 'rpm', 30, 1800],
    ['s', 'h', 5400, 1.5],
    ['C', 'Ah', 360000, 100],
    ['rad/s', '°/min', 0.01, 34.38]
  ])('%s to %s', (si, unit, value, expected) => {
    expect(conversionFor(si, unit)!(value)).toBeCloseTo(expected, 2)
  })

  it('every unit fits the protocol and the watch', () => {
    for (const unit of UNITS) expect(unitText(unit)).toBe(unit)
    expect(unitText('a|b,c;d@efghijk')).toBe('a b c d')
  })

  it('refuses a unit of another kind', () => {
    expect(conversionFor('V', 'kn')).toBeNull()
    expect(unitsFor('furlong')).toEqual([])
  })
})

describe('the automatic unit', () => {
  it('without server preferences: knots, metres, °C, and nautical miles for distances', () => {
    expect(defaultAutoUnit('m/s', 'a.speed').text).toBe('kn')
    expect(defaultAutoUnit('K', AIR).text).toBe('°C')
    expect(defaultAutoUnit('m', 'environment.depth.belowKeel').text).toBe('m')
    expect(defaultAutoUnit('m', 'navigation.course.calcValues.distance').text).toBe('nm')
    expect(defaultAutoUnit('m', 'navigation.trip.log').text).toBe('nm')
    expect(defaultAutoUnit(null, 'x.y').text).toBe('')
  })

  it("follows the server, under the watch's short names", () => {
    const auto = resolveAutoUnit('m', 'environment.depth.belowKeel', { targetUnit: 'foot', symbol: 'foot' }, () => null)
    expect(auto).toMatchObject({ unit: 'ft', text: 'ft' })
  })

  it('takes a unit only the server knows, when it is a plain scale', () => {
    const auto = resolveAutoUnit('m', 'x', { targetUnit: 'cable', symbol: 'cable', displayFormat: '0.0' }, (v) => v / 185.2)
    expect(auto).toMatchObject({ unit: null, text: 'cable', decimals: 1 })
    expect(convertAuto('m', auto, 370.4)).toBeCloseTo(2, 6)
    expect(resolveAutoUnit('m', 'x', { targetUnit: 'odd', symbol: 'odd' }, (v) => v * v)).toMatchObject({ unit: null, scale: null })
  })

  it('falls back when the server cannot convert, such as to a formatted time', () => {
    expect(resolveAutoUnit('s', 'x', { targetUnit: 'HH:MM:SS', symbol: '' }, () => null).text).toBe('h')
  })

  it('an angle stays in degrees', () => {
    expect(resolveAutoUnit('rad', 'x', { targetUnit: 'gradian', symbol: 'gradian' }, (v) => v).unit).toBe('')
  })
})

describe('values in the automatic unit', () => {
  it('follow the server, and change when its preferences do', () => {
    const f = fakeApp({ [AIR]: { value: 293.15, units: 'K' }, [BARO]: { value: 101325, units: 'Pa' } })
    const cache = new ValueCache(f.app)
    const s = settings(AIR, BARO)
    cache.follow([AIR, BARO])
    const config = () => encodeConfig(s, (slot) => cache.unitText(slot))
    expect(cache.followsServer).toBe(false)
    expect([config(), cache.format(s)]).toEqual(['C|3|4|1,V0,°C;1,V1,hPa', ['20.0', '1013.3']])
    f.setDisplayUnits({ [AIR]: fahrenheit, [BARO]: { targetUnit: 'x', symbol: 'odd', convert: (v) => Math.sqrt(v) } })
    expect(cache.followsServer).toBe(true)
    expect([config(), cache.format(s)]).toEqual(['C|3|4|1,V0,°F;1,V1,odd', ['68.0', '318.3']])
  })

  it('a watch gets a new Config when the units change', () => {
    let text = '°C'
    const sent: string[] = []
    const session = new WatchSession({
      link: { send: (t) => sent.push(t) > 0 },
      settings: () => settings(AIR),
      unitText: () => text,
      values: () => ['1']
    })
    session.receive('w', 'H|3|vivoactive6')
    session.tick()
    text = '°F'
    session.tick()
    expect(sent).toEqual(['C|3|4|1,V0,°C', 'V|4|0|1', 'C|3|4|1,V0,°F', 'V|4|0|1'])
  })

  it('GET units tells the web app and the phone app what automatic means', async () => {
    const f = fakeApp({ [AIR]: { value: 293.15, units: 'K' } })
    f.setDisplayUnits({ [AIR]: fahrenheit })
    const plugin = createPlugin(f.app)
    plugin.signalKApiRoutes!(f.router)
    expect(f.get('/garmin-watch/units').code).toBe(404)
    plugin.start({ bluetooth: false })
    const { code, body } = f.get('/garmin-watch/units')
    expect(code).toBe(200)
    expect((body as AutoUnits).followsServer).toBe(true)
    expect((body as AutoUnits).units[AIR]).toEqual({ unit: '°F', text: '°F', scale: null, offset: null, decimals: 0 })
    expect((body as AutoUnits).units['navigation.course.calcValues.distance'].text).toBe('nm')
    await plugin.stop()
  })
})

describe('course distances', () => {
  const auto = (targetUnit: string) => resolveAutoUnit('m', 'x', { targetUnit, symbol: targetUnit }, () => null)
  it('nautical miles go alone, other units with their name', () => {
    expect(formatDistance(1480)).toBe('0.8')
    expect(formatDistance(1480, auto('naut-mile'))).toBe('0.8')
    expect(formatDistance(1480, auto('kilometer'))).toBe('1.5@km')
    expect(formatDistance(18520, auto('mile'))).toBe('12@mi')
  })
})
