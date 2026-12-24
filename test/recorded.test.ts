import { readFileSync } from 'fs'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { RECORDED_PATHS, recordedEntry } from '../src/format/recorded'
import { decodeValues, encodeValues, parseWatchMessage } from '../src/format/protocol'
import { ValueCache } from '../src/values'
import { parseSettingsText } from '../src/settings/validate'
import { EXAMPLE_SETTINGS_JSON } from './example'
import { fakeApp } from './fakeApp'

const root = join(__dirname, '..')

function example() {
  const parsed = parseSettingsText(EXAMPLE_SETTINGS_JSON)
  if (!parsed.ok) throw new Error('example')
  return parsed.settings
}

function entry(values: Record<string, number | undefined>, units: Record<string, string | null> = {}): string {
  return recordedEntry({ has: (path) => path in values, current: (path) => values[path], unit: (path) => units[path] ?? null })
}

const SPEED = 'navigation.speedThroughWater'
const TRUE_WIND = 'environment.wind.speedTrue'
const APPARENT = 'environment.wind.speedApparent'
const KEEL = 'environment.depth.belowKeel'
const TRANSDUCER = 'environment.depth.belowTransducer'

describe('the boat values for a recording', () => {
  it('has a number for each value and unit', () => {
    expect(entry({ [SPEED]: 3, [TRUE_WIND]: 5.6, [APPARENT]: 7.3, [TRANSDUCER]: 12.42 })).toBe('1:5.8/2:10.9/4:14.2/6:12.4')
    expect(entry({ [TRUE_WIND]: 5.6, [APPARENT]: 7.3, [TRANSDUCER]: 12.42 }, { [TRUE_WIND]: 'm/s', [APPARENT]: 'm/s', [TRANSDUCER]: 'ft' })).toBe('3:5.6/5:7.3/7:40.7')
  })

  it('takes knots and metres for a unit it has no number for', () => {
    expect(entry({ [SPEED]: 3, [TRUE_WIND]: 5.6, [TRANSDUCER]: 12.42 }, { [SPEED]: 'km/h', [TRUE_WIND]: 'Bf', [TRANSDUCER]: 'fm' })).toBe('1:5.8/2:10.9/6:12.4')
  })

  it('leaves out what the boat lacks or is too old', () => {
    expect(entry({ [SPEED]: undefined, [APPARENT]: 7.3 })).toBe('4:14.2')
    expect(entry({})).toBe('—')
  })

  it('keeps to one depth: another one would be a jump in the graph', () => {
    expect(entry({ [KEEL]: 10 })).toBe('6:10.0')
    expect(entry({ [TRANSDUCER]: undefined, [KEEL]: 10 })).toBe('—')
  })

  it('comes from the boat, in its units, while the values are current', () => {
    let now = Date.parse('2026-12-20T12:00:00Z')
    const f = fakeApp({ [TRUE_WIND]: { value: 5.6, units: 'm/s' }, [TRANSDUCER]: { value: 12.42, units: 'm' } })
    const cache = new ValueCache(f.app, () => now)
    cache.follow([...RECORDED_PATHS])
    f.emit(TRUE_WIND, 5.6)
    f.emit(TRANSDUCER, 12.42)
    expect(cache.recorded(example())).toBe('2:10.9/6:12.4')
    now += 8_000
    f.emit(TRANSDUCER, 11)
    now += 5_000
    expect(cache.recorded(example())).toBe('6:11.0')
  })

  it('goes last in Values, after the levels', () => {
    const settings = example()
    const values = settings.pages.flatMap((page) => page.slots.map(() => '1'))
    const sent = encodeValues(settings, 0, values, '212', undefined, undefined, undefined, undefined, undefined, [], '1:5.8/6:12.4')
    expect(decodeValues(sent)!.values.slice(values.length)).toEqual(['212', '—', '—', '—', '—', '1:5.8/6:12.4'])
  })

  it('is asked for in the heartbeat', () => {
    expect(parseWatchMessage('B|1')).toEqual({ kind: 'heartbeat', recording: true })
    expect(parseWatchMessage('B|1|new')).toEqual({ kind: 'heartbeat', recording: true })
    expect(parseWatchMessage('B|0')).toEqual({ kind: 'heartbeat' })
  })

  it('has the same numbers and units in the watch app and in Garmin Connect', () => {
    const watch = readFileSync(join(root, 'watch-app/source/SailRecorder.mc'), 'utf8')
    const units = [.../const UNITS as Array<String> = \[(.*?)\]/.exec(watch)![1].matchAll(/"(.*?)"/g)].map((m) => m[1])
    const strings = Object.fromEntries(
      [...readFileSync(join(root, 'watch-app/resources/strings/strings.xml'), 'utf8').matchAll(/<string id="(\w+)"[^>]*>(.*?)</g)].map((m) => [m[1], m[2]])
    )
    const fields = [...readFileSync(join(root, 'watch-app/resources/fitcontributions.xml'), 'utf8').matchAll(/<fitField id="(\d+)".*?unitLabel="@Strings\.(\w+)"/g)]
    expect(fields.map((m) => Number(m[1]))).toEqual([1, 2, 3, 4, 5, 6, 7, 12, 13, 22, 23, 36, 37])
    for (const [, id, label] of fields) expect(strings[label]).toBe(units[(Number(id) % 10) - 1])
    // What the plugin sends for each unit.
    const one = (path: string, unit: string) => Number(entry({ [path]: 1 }, { [path]: unit }).split(':')[0])
    const sent = [one(SPEED, 'kn'), one(TRUE_WIND, 'kn'), one(TRUE_WIND, 'm/s'), one(APPARENT, 'kn'), one(APPARENT, 'm/s'), one(KEEL, 'm'), one(KEEL, 'ft')]
    expect(sent).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(units).toEqual(['kn', 'kn', 'm/s', 'kn', 'm/s', 'm', 'ft'])
  })
})
