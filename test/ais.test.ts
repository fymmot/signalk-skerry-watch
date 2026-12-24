import { readFileSync } from 'fs'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { AisSource } from '../src/aisSource'
import { AIS_MAX_AGE_MS, aisEntry } from '../src/format/ais'
import { encodeValues } from '../src/format/protocol'
import { AisSettings, WatchSettings } from '../src/settings/model'
import { parseSettingsText } from '../src/settings/validate'
import { Delta, Subscription } from '../src/types'
import { Reading } from '../src/values'
import { EXAMPLE_SETTINGS_JSON } from './example'
import { fakeApp } from './fakeApp'

/* `fixtures/watch-ais-v1.json` is shared with the phone app, which must pick the same targets. */

interface AisFixture {
  description: string
  position: { latitude: number; longitude: number }
  magneticVariation: number | null
  ais: AisSettings
  targets: Array<{ latitude: number; longitude: number; heardSecondsAgo: number; alarmState: string | null }>
  expected: string
}

const fixtures: AisFixture[] = JSON.parse(readFileSync(join(__dirname, '..', 'fixtures', 'watch-ais-v1.json'), 'utf8'))

function example(): WatchSettings {
  const parsed = parseSettingsText(EXAMPLE_SETTINGS_JSON)
  if (!parsed.ok) throw new Error('example')
  return parsed.settings
}

function setUp() {
  let now = 1_800_000_000_000
  const own = new Map<string, Reading>([['navigation.position', { value: { latitude: 59, longitude: 18 }, receivedAt: now }]])
  const { app } = fakeApp()
  app.selfId = 'urn:mrn:imo:mmsi:265000001'
  const held: Delta[] = []
  let subscription: Subscription | null = null
  let send: (delta: Delta) => void = () => undefined
  app.subscriptionmanager = {
    subscribe: (s, unsubscribes, _err, onDelta) => {
      subscription = s
      send = onDelta
      held.forEach(onDelta)
      unsubscribes.push(() => {
        subscription = null
        send = () => undefined
      })
    }
  }
  const source = new AisSource(app, (path) => own.get(path), () => now)
  const delta = (context: string, path: string, value: unknown, timestamp?: string): Delta => ({ context, updates: [{ timestamp, values: [{ path, value }] }] })
  return {
    source,
    own,
    held,
    delta,
    subscription: () => subscription,
    emit: (context: string, path: string, value: unknown) => send(delta(context, path, value)),
    entry: (ais?: AisSettings) => source.entry({ ...example(), ais }),
    now: () => now,
    advance: (ms: number) => {
      now += ms
      own.set('navigation.position', { value: { latitude: 59, longitude: 18 }, receivedAt: now })
    }
  }
}

const FERRY = 'vessels.urn:mrn:imo:mmsi:230000001'
const NORTH = { latitude: 59.005, longitude: 18 }

describe('watch-ais-v1 fixtures', () => {
  it.each(fixtures.map((f) => [f.description, f] as const))('%s', (_d, f) => {
    const t = setUp()
    const at = (secondsAgo: number) => new Date(t.now() - secondsAgo * 1000).toISOString()
    f.targets.forEach(({ latitude, longitude, heardSecondsAgo, alarmState }, i) => {
      t.held.push(t.delta(`vessels.${i}`, 'navigation.position', { latitude, longitude }, at(heardSecondsAgo)))
      t.held.push(t.delta(`vessels.${i}`, 'navigation.closestApproach', { distance: 100, collisionAlarmState: alarmState }, at(heardSecondsAgo)))
    })
    t.own.set('navigation.position', { value: f.position, receivedAt: t.now() })
    if (f.magneticVariation !== null) t.own.set('navigation.magneticVariation', { value: f.magneticVariation, receivedAt: 0 })
    t.source.follow(true)
    expect(t.entry(f.ais)).toBe(f.expected)
  })
})

describe('the other vessels', () => {
  it('asks for every vessel, without a period the server would share between them', () => {
    const t = setUp()
    t.source.follow(true)
    expect(t.subscription()!.context).toBe('vessels.*')
    for (const row of t.subscription()!.subscribe) expect(Object.keys(row).sort()).toEqual(['path', 'policy'])
    t.source.follow(false)
    expect(t.subscription()).toBeNull()
    expect(t.entry()).toBe('—')
  })

  it('leaves out the own boat, under either name', () => {
    const t = setUp()
    t.source.follow(true)
    t.emit('vessels.self', 'navigation.position', NORTH)
    t.emit('vessels.urn:mrn:imo:mmsi:265000001', 'navigation.position', NORTH)
    expect(t.entry()).toBe('—')
    t.emit(FERRY, 'navigation.position', NORTH)
    expect(t.entry()).toBe('0:1')
  })

  it('follows the CPA plugin up and down again', () => {
    const t = setUp()
    t.source.follow(true)
    t.emit(FERRY, 'navigation.position', NORTH)
    t.emit(FERRY, 'navigation.closestApproach', { collisionAlarmState: 'warning' })
    expect(t.entry()).toBe('0:2')
    t.emit(FERRY, 'navigation.closestApproach', { collisionAlarmState: 'danger' })
    expect(t.entry()).toBe('0:3')
    t.emit(FERRY, 'navigation.closestApproach', { collisionAlarmState: null })
    expect(t.entry()).toBe('0:1')
    t.emit(FERRY, 'navigation.closestApproach', null)
    expect(t.entry()).toBe('0:1')
  })

  it('drops a vessel gone quiet, though the CPA plugin still sends its verdict', () => {
    const t = setUp()
    t.source.follow(true)
    t.emit(FERRY, 'navigation.position', NORTH)
    t.advance(AIS_MAX_AGE_MS + 1)
    t.emit(FERRY, 'navigation.closestApproach', { collisionAlarmState: 'danger' })
    expect(t.entry()).toBe('—')
  })

  it('forgets a warning the CPA plugin no longer repeats', () => {
    const t = setUp()
    t.source.follow(true)
    t.emit(FERRY, 'navigation.closestApproach', { collisionAlarmState: 'danger' })
    t.advance(AIS_MAX_AGE_MS + 1)
    t.emit(FERRY, 'navigation.position', NORTH)
    expect(t.entry()).toBe('0:1')
  })

  it('shows none without a current position of its own', () => {
    const t = setUp()
    t.source.follow(true)
    t.emit(FERRY, 'navigation.position', NORTH)
    t.own.set('navigation.position', { value: { latitude: 59, longitude: 18 }, receivedAt: t.now() - 11_000 })
    expect(t.entry()).toBe('—')
    t.own.delete('navigation.position')
    expect(t.entry()).toBe('—')
  })

  it('ignores a position it cannot read', () => {
    const t = setUp()
    t.source.follow(true)
    t.emit(FERRY, 'navigation.position', null)
    t.emit(FERRY, 'navigation.position', { latitude: 'x', longitude: 18 })
    expect(t.entry()).toBe('—')
  })
})

describe('in the Values message', () => {
  const settings: WatchSettings = { ...example(), pages: [] }

  it('goes after the heading, which is a dash when there is none', () => {
    expect(encodeValues(settings, 0, [], '212', undefined, '150:3/20:1')).toBe('V|7|0|212,150:3/20:1')
    expect(encodeValues(settings, 0, [], undefined, undefined, '150:3')).toBe('V|7|0|—,150:3')
    expect(encodeValues(settings, 1, [], '212', undefined, '150:3')).toBe('V|7|1|—,—')
  })

  it('has no bearings for no targets', () => {
    expect(aisEntry({ latitude: 59, longitude: 18 }, null, [])).toBe('—')
  })
})
