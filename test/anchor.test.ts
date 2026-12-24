import { readFileSync } from 'fs'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANCHOR_PATHS, ANCHOR_UNIT_PATH, AnchorSource, TRACK_EVERY_MS, stayAt } from '../src/anchorSource'
import { ANCHOR_ENTRY_COUNT, AnchorInput, MAX_TRAIL_POINTS, NOTES, anchorEntries, mapScale } from '../src/format/anchor'
import { LatLon } from '../src/format/course'
import { decodeConfig, decodeValues, encodeConfig, encodeValues } from '../src/format/protocol'
import { WatchSession } from '../src/session'
import { Page, WatchSettings, hasAnchorPage, slotAtEntry } from '../src/settings/model'
import { parseSettings, validateSettings } from '../src/settings/validate'
import { recordedTrack, trackPoints } from '../src/track'
import { ValueCache } from '../src/values'
import { countAnchorAlarms } from '../web/signalk'
import { fakeApp } from './fakeApp'

interface AnchorFixture {
  description: string
  input: AnchorInput
  expectedEntries: string[]
}

const fixtures: AnchorFixture[] = JSON.parse(readFileSync(join(__dirname, '..', 'fixtures', 'watch-anchor-v1.json'), 'utf8'))

const ANCHOR: Page = { id: 'a', name: 'Anchor', layout: 'anchor', slots: [] }
const SOG: Page = { id: 's', name: 'Speed', layout: 'one', slots: [{ path: 'navigation.speedOverGround', label: 'SOG', unit: 'kn', decimals: 1, format: 'number' }] }
const settings = (pages: Page[], configId = 9): WatchSettings => ({ schemaVersion: 2, configId, maxAgeSeconds: { default: 10, electrical: 120, tanks: 120 }, pages })

describe('watch-anchor-v1 fixtures', () => {
  it.each(fixtures.map((f) => [f.description, f] as const))('%s', (_d, f) => {
    expect(anchorEntries(f.input, mapScale(f.input.radius, f.input.distance ?? 0), 1)).toEqual(f.expectedEntries)
  })

  it('hold nothing a separator would break, and notes the watch has room for', () => {
    expect(fixtures.every((f) => f.expectedEntries.length === ANCHOR_ENTRY_COUNT)).toBe(true)
    expect(fixtures.flatMap((f) => f.expectedEntries).every((e) => !/[|,;]/.test(e))).toBe(true)
    expect(Object.values(NOTES).every((n) => n.length <= 17)).toBe(true)
  })
})

describe('anchor page messages', () => {
  const entries = ['1', '23', '35 m', '1:0:646', '—']

  it('puts an empty pair in the Config for each entry, so that an older watch app counts right', () => {
    const config = encodeConfig(settings([ANCHOR, SOG]))
    expect(config).toBe('C|3|9|6,,,,,,,,,,;1,SOG,kn')
    expect(decodeConfig(config)?.pages.map((p) => p.layout)).toEqual(['anchor', 'one'])
    expect(decodeConfig('C|3|9|6')).toBeNull()
    // What the watch app before this page did: half of what follows the code is the number of entries.
    expect((config.split('|')[3].split(';')[0].split(',').length - 1) / 2).toBe(ANCHOR_ENTRY_COUNT)
  })

  it('puts the entries where the slots would be', () => {
    const encode = (pages: Page[], anchor?: string[], status = 0) =>
      encodeValues(settings(pages), status, pages.includes(SOG) ? ['5.8'] : [], '212', undefined, undefined, undefined, undefined, anchor)
    expect(encode([SOG, ANCHOR], entries)).toBe('V|9|0|5.8,1,23,35 m,1:0:646,—,212')
    expect(encode([ANCHOR, SOG], entries)).toBe('V|9|0|1,23,35 m,1:0:646,—,5.8,212')
    expect(decodeValues(encode([ANCHOR, SOG], ['1', '74@ft', '115 ft', '—', '—']))?.values[1]).toBe('74@ft')
    expect(encode([ANCHOR])).toBe('V|9|0|—,—,—,—,—,212')
    expect(encode([ANCHOR], entries, 1)).toBe('V|9|1|—,—,—,—,—,—')
    expect(() => encode([ANCHOR], ['1'])).toThrow()
  })

  it('has no value to ask the history of', () => {
    const at = (i: number) => slotAtEntry(settings([ANCHOR, SOG]), i, { course: 11, anchor: ANCHOR_ENTRY_COUNT })?.label
    expect([0, 4, 5].map(at)).toEqual([undefined, undefined, 'SOG'])
  })
})

describe('anchor page in the settings', () => {
  it('has no slots, and a document may hold one', () => {
    const parsed = parseSettings(JSON.parse(JSON.stringify(settings([SOG, ANCHOR]))))
    expect(parsed.ok && hasAnchorPage(parsed.settings)).toBe(true)
    expect(validateSettings(settings([ANCHOR, { ...ANCHOR, id: 'b' }])).map((i) => i.problem)).toEqual(['TooManyAnchorPages'])
    expect(validateSettings(settings([{ ...ANCHOR, slots: SOG.slots }])).map((i) => i.problem)).toEqual(['WrongSlotCount'])
  })
})

describe('watch session with an anchor page', () => {
  it('sends the Trail after the Config, and again when it changes', () => {
    const sent: string[] = []
    let trail = 'T|1|0:0'
    let pages = [ANCHOR]
    const session = new WatchSession({
      link: { send: (text) => (sent.push(text), true) },
      settings: () => settings(pages),
      values: (s) => s.pages.flatMap((p) => p.slots.map(() => '1')),
      anchor: () => Array(ANCHOR_ENTRY_COUNT).fill('x'),
      trail: () => trail
    })
    session.receive('dev', 'H|3|vivoactive4s')
    session.tick()
    session.tick()
    trail = 'T|1|0:0/0:100'
    session.tick()
    session.tick()
    expect(sent).toEqual(['C|3|9|6,,,,,,,,,,', 'T|1|0:0', 'V|9|0|x,x,x,x,x', 'T|1|0:0/0:100', 'V|9|0|x,x,x,x,x'])
    session.receive('dev', 'H|3|vivoactive4s')
    session.tick()
    expect(sent.slice(5).map((m) => m.slice(0, 2))).toEqual(['C|', 'T|'])
    pages = [SOG]
    session.settingsChanged()
    session.tick()
    expect(sent[sent.length - 1]).toMatch(/^V/)
  })
})

/*
 * The deltas below are shaped as the two plugins send them: signalk-anchoralarm-plugin 2.0.1 and hoekens-anchor-alarm.
 */
describe('anchor data from the server', () => {
  const HOME = { latitude: 59.3, longitude: 18.7 }
  /** [north] and [east] metres from the anchor. */
  const at = (north: number, east: number) => ({
    latitude: HOME.latitude + north / 111_195,
    longitude: HOME.longitude + east / (111_195 * Math.cos((HOME.latitude * Math.PI) / 180))
  })

  beforeEach(() => vi.useFakeTimers({ now: Date.UTC(2026, 6, 1, 22) }))
  afterEach(() => vi.useRealTimers())

  function setUp(displayFeet = false, track?: () => Promise<LatLon[]>) {
    const t = fakeApp({ [ANCHOR_UNIT_PATH]: { value: 5, units: 'm' } })
    if (displayFeet) t.setDisplayUnits({ [ANCHOR_UNIT_PATH]: { targetUnit: 'ft', symbol: 'ft', convert: (v) => v * 3.28 } })
    const cache = new ValueCache(t.app)
    cache.follow(ANCHOR_PATHS)
    const source = new AnchorSource((p) => cache.get(p), () => cache.autoUnit(ANCHOR_UNIT_PATH), track)
    source.refresh()
    const seconds = (n: number) => vi.advanceTimersByTime(n * 1000)
    const entries = () => (source.refresh(), source.entries())
    const say = (state: string, message: string) => t.emit('notifications.navigation.anchor', { state, method: ['visual', 'sound'], message })
    /** A position, and the distance either plugin publishes for it. */
    const boat = (north: number, east: number) => {
      t.emit('navigation.position', at(north, east))
      t.emit('navigation.anchor.currentRadius', Math.hypot(north, east))
    }
    return { ...t, source, seconds, entries, say, boat }
  }

  it('signalk-anchoralarm-plugin: dropped without a radius, then set, dragging and raised', () => {
    const t = setUp()
    expect(t.entries()).toEqual(['0', '—', '—', '—', '—'])
    t.emit('navigation.anchor.position', { ...HOME, altitude: -6 })
    t.boat(-4, 0)
    expect(t.entries()).toEqual(['1', '4', '—', expect.stringMatching(/^\d+:0:200$/), NOTES.noRadius])
    t.emit('navigation.anchor.maxRadius', 35)
    t.boat(-23, 0)
    expect(t.entries()).toEqual(['1', '23', '35 m', expect.stringMatching(/^\d+:0:657$/), '—'])
    t.boat(-41, 0)
    t.say('emergency', 'Anchor Alarm - Emergency')
    expect(t.entries()[0]).toBe('3')
    for (const path of ['position', 'currentRadius', 'maxRadius', 'distanceFromBow', 'rodeLength']) t.emit(`navigation.anchor.${path}`, null)
    expect(t.entries()).toEqual(['0', '—', '—', '—', '—'])
    expect(t.source.trailMessage()).toBe('T|0|')
  })

  it('hoekens-anchor-alarm: a circle, then a sector, whose edge only its alarm knows', () => {
    const t = setUp()
    t.emit('navigation.anchor.state', 'on')
    t.emit('navigation.anchor.position', HOME)
    t.emit('navigation.anchor.watchZone', { type: 'circle', radius: 40 })
    t.emit('navigation.anchor.maxRadius', 40)
    t.say('normal', 'Watching')
    t.boat(0, 20)
    expect(t.entries()).toEqual(['1', '20', '40 m', expect.stringMatching(/^\d+:500:0$/), '—'])
    t.emit('navigation.anchor.watchZone', { type: 'sector', radius: 40, startAngle: 90, endAngle: 270 })
    t.emit('navigation.anchor.maxRadius', null)
    expect(t.entries().slice(0, 3)).toEqual(['1', '20', '—'])
    expect(t.entries()[4]).toBe('—')
    t.say('emergency', 'Anchor Dragging (20m)')
    expect(t.entries()[0]).toBe('3')
  })

  it('hoekens-anchor-alarm: a jump it ignores leaves the boat out', () => {
    const t = setUp()
    t.emit('navigation.anchor.position', HOME)
    t.emit('navigation.anchor.maxRadius', 40)
    t.boat(0, 20)
    t.entries()
    t.emit('navigation.position', at(900, 0))
    t.say('warn', 'Position glitch ignored (61.2 m/s)')
    expect(t.entries()).toEqual(['1', '20', '40 m', '—', NOTES.jump])
    t.seconds(9)
    t.emit('navigation.position', at(900, 0))
    t.entries()
    // It goes on: the last distance is too old by now.
    t.seconds(2)
    expect(t.entries().slice(1)).toEqual(['—', '40 m', '—', NOTES.jump])
  })

  it('never shows an old distance: no position, or a plugin that stopped', () => {
    const t = setUp()
    t.emit('navigation.anchor.position', HOME)
    t.emit('navigation.anchor.maxRadius', 35)
    t.boat(-23, 0)
    // The position and the radius of the anchor stay however old they are.
    t.seconds(11)
    expect(t.entries()).toEqual(['1', '—', '35 m', '—', NOTES.noPosition])
    t.emit('navigation.position', at(-23, 0))
    expect(t.entries()).toEqual(['1', '—', '35 m', '—', NOTES.notRunning])
  })

  it('shows feet where the server shows depths in feet, metres otherwise', () => {
    const t = setUp(true)
    t.emit('navigation.anchor.position', HOME)
    t.emit('navigation.anchor.maxRadius', 35)
    t.boat(-23, 0)
    expect(t.entries().slice(1, 3)).toEqual(['75@ft', '115 ft'])
  })

  describe('trail', () => {
    /** At the berth before, the way here, then the stay. */
    const recorded = [at(0, 5), at(4000, 0), at(300, 0), at(-10, 0), at(-10, 1), at(-20, 0)]
    const settled = () => vi.advanceTimersByTimeAsync(0)
    const trail = (t: ReturnType<typeof setUp>) => (t.entries(), t.source.trailMessage().replace(/^T\|\d+\|/, ''))
    const down = (t: ReturnType<typeof setUp>, radius = 50) => {
      t.emit('navigation.anchor.position', HOME)
      t.emit('navigation.anchor.maxRadius', radius)
      t.boat(-30, 0)
    }

    it("is the stay at the anchor in the server's track, read again now and then", async () => {
      let track = recorded
      const ask = vi.fn(async () => track)
      const t = setUp(false, ask)
      expect(ask).not.toHaveBeenCalled()
      down(t)
      t.entries()
      await settled()
      // A point for each step, and no way here. The boat's own move adds nothing.
      expect(trail(t)).toBe('0:200/0:400')
      t.boat(-40, 0)
      expect(trail(t)).toBe('0:200/0:400')
      track = [...recorded, at(-40, 0)]
      t.seconds(TRACK_EVERY_MS / 1000 - 1)
      trail(t)
      expect(ask).toHaveBeenCalledTimes(1)
      t.seconds(1)
      trail(t)
      await settled()
      expect(trail(t)).toBe('0:200/0:400/0:800')
      expect(ask).toHaveBeenCalledTimes(2)
    })

    it('is in the frame of the ring, with an id that the place of the boat has too', async () => {
      const t = setUp(false, async () => recorded)
      down(t)
      t.entries()
      await settled()
      t.boat(-25, 0)
      const id = Number(t.entries()[3].split(':')[0])
      expect(t.source.trailMessage()).toBe(`T|${id}|0:200/0:400`)
      t.emit('navigation.anchor.maxRadius', 100)
      expect(t.entries()[3]).toBe(`${id + 1}:0:250`)
      expect(t.source.trailMessage()).toBe(`T|${id + 1}|0:100/0:200`)
      // Without a radius, the map holds the trail too.
      t.emit('navigation.anchor.maxRadius', null)
      expect(t.entries()[3]).toBe(`${id + 2}:0:500`)
    })

    it("keeps its frame when the boat comes closer, as a new one takes the place of that second's Values", () => {
      const t = setUp()
      t.emit('navigation.anchor.position', HOME)
      t.boat(-25, 0)
      expect(t.entries()[3]).toBe('1:0:500')
      t.boat(-10, 0)
      expect(t.entries()[3]).toBe('1:0:200')
      // Another anchor has its own.
      t.emit('navigation.anchor.position', at(-1, 0))
      t.boat(-10, 0)
      expect(t.entries()[3]).toMatch(/^2:/)
    })

    it('is bounded, however long the boat swings', async () => {
      const t = setUp(false, async () => Array.from({ length: 200 }, (_, i) => at(-25, i % 2 ? 20 : -20)))
      down(t)
      t.entries()
      await settled()
      expect(trail(t).split('/')).toHaveLength(MAX_TRAIL_POINTS)
    })

    it('is empty without a track, and goes with the anchor', async () => {
      const none = setUp()
      down(none)
      none.entries()
      await settled()
      expect(none.entries()[1]).toBe('30')
      expect(none.source.trailMessage()).toBe('T|0|')

      const t = setUp(false, async () => recorded)
      down(t)
      t.entries()
      await settled()
      expect(trail(t)).not.toBe('')
      t.emit('navigation.anchor.position', null)
      t.entries()
      expect(t.source.trailMessage()).toBe('T|0|')
    })

    it('starts the last time the boat came from farther away', () => {
      expect(stayAt(HOME, recorded, 75)).toEqual(recorded.slice(3))
      expect(stayAt(HOME, recorded, 5000)).toEqual(recorded)
      expect(stayAt(HOME, [...recorded, at(300, 0)], 75)).toEqual([])
    })
  })
})

describe("the server's Track API", () => {
  const feature = (coordinates: number[][][], properties: object = {}) => ({
    type: 'Feature',
    geometry: { type: 'MultiLineString', coordinates },
    properties: { isSelf: true, pointCount: 1, ...properties }
  })
  const answer = (...features: object[]) => ({ type: 'FeatureCollection', features })

  it('gives the own recorded track across its gaps, longitude first', () => {
    expect(trackPoints(answer(feature([[[18.7, 59.3], [18.8, 59.4]], [[18.9, 59.5]]])))).toEqual([
      { latitude: 59.3, longitude: 18.7 },
      { latitude: 59.4, longitude: 18.8 },
      { latitude: 59.5, longitude: 18.9 }
    ])
    const old = feature([[[1, 1]]], { to: '2026-07-01T10:00:00Z' })
    const latest = feature([[[2, 2]]], { to: '2026-07-01T12:00:00Z' })
    const imported = feature([[[3, 3]]], { to: '2026-07-01T13:00:00Z', imported: '2026-07-01T13:00:00Z' })
    const other = feature([[[4, 4]]], { to: '2026-07-01T13:00:00Z', isSelf: false })
    expect(trackPoints(answer(old, latest, imported, other))).toEqual([{ latitude: 2, longitude: 2 }])
  })

  it('gives nothing for anything else', () => {
    for (const a of [null, {}, answer(), { features: 'x' }, answer({ ...feature([]), geometry: null }), { error: 'No track api provider configured' }]) {
      expect(trackPoints(a)).toEqual([])
    }
  })

  it('is asked for the last day of the own boat, and may be missing', async () => {
    const t = fakeApp()
    const now = Date.UTC(2026, 6, 1, 22)
    expect(await recordedTrack(t.app, now)).toEqual([])
    const getTracks = vi.fn(async (_query: object) => answer(feature([[[18.7, 59.3]]])))
    t.app.getTrackApi = async () => ({ getTracks })
    expect(await recordedTrack(t.app, now)).toHaveLength(1)
    expect(JSON.parse(JSON.stringify(getTracks.mock.calls[0][0]))).toEqual({
      contexts: ['vessels.self'],
      from: '2026-06-30T22:00:00Z',
      to: '2026-07-01T22:00:00Z',
      resolution: 'PT60S',
      simplify: true,
      epsilon: 2
    })
    t.app.getTrackApi = async () => Promise.reject(new Error('No track api provider configured'))
    expect(await recordedTrack(t.app, now)).toEqual([])
  })
})

describe('anchor alarms on the server', () => {
  const plugin = (id: string, enabled = true) => ({ id, enabled })
  /** A server with this feature list (null: too old to have one) and these values under `navigation.anchor`. */
  const server = (plugins: object[] | null, anchor: object | null = null) =>
    vi.stubGlobal('fetch', async (url: string) => {
      const body = url.includes('/features') ? plugins && { apis: [], plugins } : anchor
      return { ok: body !== null, status: body === null ? 404 : 200, json: async () => body }
    })
  afterEach(() => vi.unstubAllGlobals())

  it('counts the enabled plugins the page can show', async () => {
    server([plugin('anchoralarm')])
    expect(await countAnchorAlarms()).toBe(1)
    server([plugin('hoekens-anchor-alarm'), plugin('course-provider')])
    expect(await countAnchorAlarms()).toBe(1)
    server([plugin('anchoralarm'), plugin('hoekens-anchor-alarm')])
    expect(await countAnchorAlarms()).toBe(2)
    // Turned off, with the values it left behind.
    server([plugin('anchoralarm', false), plugin('course-provider')], { maxRadius: { value: 35, $source: 'anchoralarm' } })
    expect(await countAnchorAlarms()).toBe(0)
  })

  it('asks for the values on a server without a feature list', async () => {
    server(null, { maxRadius: { value: 35, $source: 'anchoralarm' } })
    expect(await countAnchorAlarms()).toBe(1)
    server(null)
    expect(await countAnchorAlarms()).toBe(0)
  })

  it('tells no answer from no anchor alarm', async () => {
    vi.stubGlobal('fetch', async () => ({ ok: false, status: 502 }))
    expect(await countAnchorAlarms()).toBeNull()
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch')
    })
    expect(await countAnchorAlarms()).toBeNull()
  })
})
