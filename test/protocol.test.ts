import { describe, expect, it } from 'vitest'
import { formatSlot } from '../src/format/formatter'
import { decodeConfig, decodeValues, encodeConfig, encodeValues, parseWatchMessage } from '../src/format/protocol'
import { Layout, Slot, WatchSettings, allSlots } from '../src/settings/model'
import { validateSettings } from '../src/settings/validate'
import { exampleSettings } from './example'

const one = (configId: number, label = 'X', unit: '' | '°C' = ''): WatchSettings => ({
  schemaVersion: 2,
  configId,
  maxAgeSeconds: { default: 10, electrical: 120, tanks: 120 },
  pages: [{ id: 'a', name: 'A', layout: 'one', slots: [{ path: 'x', label, unit, decimals: 1, format: 'number' }] }]
})

describe('encoder', () => {
  // The strings from `docs/watch-protocol.md`, for its example settings.
  const EXAMPLE_VALUES = ['14.2', '38° S@38', '10.9', '52° S@52', '5.8', '12.4', '86', '13.1', '-4.2']

  it('config from the example settings', () => {
    expect(encodeConfig(exampleSettings())).toBe('C|3|7|3,AWS,kn,,,,,TWA,;2,SOG,kn,DEPTH,m;4,BATTERY,%,VOLTAGE,V,AMPS,A')
  })

  it("a dial's small numbers have a label only when they are shown", () => {
    const s = exampleSettings()
    const config = (...shown: number[]) =>
      encodeConfig({ ...s, pages: [{ ...s.pages[0], slots: s.pages[0].slots.map((slot, i) => (shown.includes(i) ? { ...slot, showNumber: true } : slot)) }] })
    expect(config(1)).toBe('C|3|7|3,AWS,kn,AWA,,,,TWA,')
    expect(config(2)).toBe('C|3|7|3,AWS,kn,,,TWS,kn,TWA,')
    expect(config(1, 2)).toBe('C|3|7|3,AWS,kn,AWA,,TWS,kn,TWA,')
  })

  it('values from the example settings', () => {
    expect(encodeValues(exampleSettings(), 0, EXAMPLE_VALUES)).toBe('V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,86,13.1,-4.2')
  })

  it('values straight from the formatter', () => {
    const s = exampleSettings()
    const raw: Array<[number, string]> = [
      [7.3, 'm/s'],
      [0.6632, 'rad'],
      [5.6, 'm/s'],
      [0.9076, 'rad'],
      [2.98, 'm/s'],
      [12.4, 'm'],
      [0.86, 'ratio'],
      [13.1, 'V'],
      [-4.2, 'A']
    ]
    const values = allSlots(s).map((slot, i) => formatSlot(slot, raw[i][0], raw[i][1], 1, s.maxAgeSeconds))
    expect(encodeValues(s, 0, values)).toBe('V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,86,13.1,-4.2')
  })

  it('the heading goes after the last slot, and is a dash without the server', () => {
    expect(encodeValues(exampleSettings(), 0, EXAMPLE_VALUES, '212')).toBe(
      'V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,86,13.1,-4.2,212'
    )
    expect(encodeValues(exampleSettings(), 1, EXAMPLE_VALUES, '212')).toBe('V|7|1|—,—,—,—,—,—,—,—,—,—')
    expect(encodeValues(exampleSettings(), 0, EXAMPLE_VALUES, '2,1')).toBe(
      'V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,86,13.1,-4.2,—'
    )
  })

  it('the target angle goes third after the last slot, after the AIS targets or a dash for them', () => {
    const slots = 'V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,86,13.1,-4.2'
    expect(encodeValues(exampleSettings(), 0, EXAMPLE_VALUES, '212', undefined, undefined, '43')).toBe(`${slots},212,—,43`)
    expect(encodeValues(exampleSettings(), 0, EXAMPLE_VALUES, '212', undefined, '150:3/20:1', '43')).toBe(`${slots},212,150:3/20:1,43`)
    expect(encodeValues(exampleSettings(), 0, EXAMPLE_VALUES, undefined, undefined, undefined, '43')).toBe(`${slots},—,—,43`)
    expect(encodeValues(exampleSettings(), 1, EXAMPLE_VALUES, '212', undefined, undefined, '43')).toBe('V|7|1|—,—,—,—,—,—,—,—,—,—,—,—')
  })

  it('the variation goes last, after a dash for each entry that is missing before it', () => {
    const slots = 'V|7|0|14.2,38° S@38,10.9,52° S@52,5.8,12.4,86,13.1,-4.2'
    expect(encodeValues(exampleSettings(), 0, EXAMPLE_VALUES, '212', undefined, '150:3', '43', '6')).toBe(`${slots},212,150:3,43,6`)
    expect(encodeValues(exampleSettings(), 0, EXAMPLE_VALUES, '212', undefined, undefined, undefined, '-12')).toBe(`${slots},212,—,—,-12`)
  })

  it('with no pages the heading is the only entry', () => {
    const empty: WatchSettings = { ...one(8), pages: [] }
    expect(encodeValues(empty, 0, [], '90')).toBe('V|8|0|90')
  })

  it('lost server sends status 1 and em dashes', () => {
    expect(encodeValues(exampleSettings(), 1, EXAMPLE_VALUES)).toBe('V|7|1|—,—,—,—,—,—,—,—,—')
  })

  it('both dial angles keep their needle', () => {
    const values = ['3.1', '12° P@-12', '2.4', '0°@0', '—', '—', '—', '—', '—']
    expect(encodeValues(exampleSettings(), 0, values)).toBe('V|7|0|3.1,12° P@-12,2.4,0°@0,—,—,—,—,—')
  })

  it('the needle is only sent on dial pages', () => {
    const aws: Slot = { path: 'environment.wind.speedApparent', label: 'AWS', unit: 'kn', decimals: 1, format: 'number' }
    const awa: Slot = { path: 'environment.wind.angleApparent', label: 'AWA', unit: '', decimals: 0, format: 'angleSide' }
    const twa: Slot = { path: 'environment.wind.angleTrueWater', label: 'TWA', unit: '', decimals: 0, format: 'angleSide' }
    const page = (layout: Layout, slots: Slot[]): WatchSettings => ({
      schemaVersion: 2,
      configId: 3,
      maxAgeSeconds: { default: 10, electrical: 120, tanks: 120 },
      pages: [{ id: 'p', name: 'Wind', layout, slots }]
    })
    const two = page('two', [aws, awa])
    expect(validateSettings(two)).toEqual([])
    expect(encodeValues(two, 0, ['14.2', '12° P@-12'])).toBe('V|3|0|14.2,12° P')
    const three = page('three', [aws, awa, twa])
    expect(validateSettings(three)).toEqual([])
    expect(encodeValues(three, 0, ['14.2', '12° P@-12', '52° S@52'])).toBe('V|3|0|14.2,12° P,52° S')
  })

  it('a value holding a separator is replaced, never sent', () => {
    expect(encodeValues(one(1), 0, ['1,5'])).toBe('V|1|0|—')
    expect(encodeValues(one(1), 0, ['1|5'])).toBe('V|1|0|—')
    expect(encodeValues(one(1), 0, ['1;5'])).toBe('V|1|0|—')
  })

  it('values must match the slots', () => {
    expect(() => encodeValues(exampleSettings(), 0, ['1'])).toThrow()
  })

  it('no pages', () => {
    const empty = { ...one(2), pages: [] }
    expect(encodeConfig(empty)).toBe('C|3|2|')
    expect(encodeValues(empty, 0, [])).toBe('V|2|0|')
  })

  it('one value page', () => {
    expect(encodeConfig(one(9, 'TEMP', '°C'))).toBe('C|3|9|1,TEMP,°C')
  })

  it('decoders read back what the encoders write', () => {
    const config = decodeConfig(encodeConfig(exampleSettings()))
    expect(config?.configId).toBe(7)
    expect(config?.protocolVersion).toBe(3)
    expect(config?.pages.map((p) => p.layout)).toEqual(['dial', 'two', 'three'])
    expect(config?.pages[0].slots[3]).toEqual({ label: 'TWA', unit: '' })
    expect(config?.pages[2].slots[2]).toEqual({ label: 'AMPS', unit: 'A' })
    expect(decodeValues('V|7|0|14.2,38° S@38')).toEqual({ configId: 7, status: 0, values: ['14.2', '38° S@38'] })
    expect(decodeConfig('C|2|7|9,A,')).toBeNull()
    // A page whose pairs don't match its layout is unreadable: a dial takes four.
    expect(decodeConfig('C|2|7|3,AWS,kn,AWA,')).toBeNull()
    expect(decodeConfig('C|2|7|4,A,,B,,C,')?.pages[0].layout).toBe('three')
    expect(decodeValues('V|7|2|1')).toBeNull()
  })
})

describe('messages from the watch', () => {
  it('reads hello, heartbeat and bye', () => {
    expect(parseWatchMessage('H|2|vivoactive4s')).toEqual({ kind: 'hello', protocolVersion: 2, deviceModel: 'vivoactive4s', appVersion: null })
    // Another version still reads as a hello; what to do with it is the session's call.
    expect(parseWatchMessage('H|1|fenix7')).toEqual({ kind: 'hello', protocolVersion: 1, deviceModel: 'fenix7', appVersion: null })
    // The app version, from a watch app that says it.
    expect(parseWatchMessage('H|3|vivoactive6|0.1.0')).toEqual({ kind: 'hello', protocolVersion: 3, deviceModel: 'vivoactive6', appVersion: '0.1.0' })
    expect(parseWatchMessage('B')).toEqual({ kind: 'heartbeat' })
    expect(parseWatchMessage('X')).toEqual({ kind: 'bye' })
    expect(parseWatchMessage(' B\n')).toEqual({ kind: 'heartbeat' })
    // Fields a newer watch app may add.
    expect(parseWatchMessage('B|80')).toEqual({ kind: 'heartbeat' })
    expect(parseWatchMessage('X|new')).toEqual({ kind: 'bye' })
    expect(parseWatchMessage('H|4|vivoactive6|0.9.0|new')).toEqual({ kind: 'hello', protocolVersion: 4, deviceModel: 'vivoactive6', appVersion: '0.9.0' })
  })

  it.each(['', 'H', 'H|x|model', 'H|1', 'Bx', 'Q|1', 'hello'])('%j is unknown', (raw) => {
    expect(parseWatchMessage(raw)).toEqual({ kind: 'unknown', raw })
  })
})
