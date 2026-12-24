import { readFileSync } from 'fs'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { glanceValue } from '../src/format/glance'
import { decodeConfig, decodeValues, encodeGlance } from '../src/format/protocol'
import createPlugin from '../src/plugin'
import { GLANCE_EVERY_MS, WatchSession } from '../src/session'
import { Slot, WatchSettings, followedSlots, toDocument } from '../src/settings/model'
import { parseSettings, validateSettings } from '../src/settings/validate'
import { ValueCache } from '../src/values'
import { EXAMPLE_SETTINGS_JSON, exampleSettings } from './example'
import { fakeApp } from './fakeApp'

const fixture = JSON.parse(readFileSync(join(__dirname, '..', 'fixtures', 'watch-glance-v1.json'), 'utf8'))

const slot = (path: string, label: string, more: Partial<Slot> = {}): Slot => ({ path, label, unit: 'auto', decimals: 1, format: 'number', ...more })
const SOG = slot('navigation.speedOverGround', 'SOG')
const HDG = slot('navigation.headingMagnetic', 'HDG', { unit: '', decimals: 0 })
const WATER = slot('environment.water.temperature', 'WATER')
const withGlance = (...glance: Slot[]): WatchSettings => ({ ...exampleSettings(), glance })

describe('the glance in the settings', () => {
  it('is kept, after the pages, and left out when there is none', () => {
    const parsed = parseSettings(JSON.parse(JSON.stringify(withGlance(SOG, HDG))))
    if (!parsed.ok) throw new Error('refused')
    expect(parsed.settings.glance).toEqual([SOG, HDG])
    expect(Object.keys(toDocument(parsed.settings))).toEqual(['schemaVersion', 'configId', 'maxAgeSeconds', 'pages', 'glance'])
    expect('glance' in toDocument(withGlance())).toBe(false)
    const empty = parseSettings({ ...JSON.parse(EXAMPLE_SETTINGS_JSON), glance: [] })
    expect(empty.ok && 'glance' in empty.settings).toBe(false)
  })

  it('follows the rules of a page’s values, and holds at most three', () => {
    const problems = (s: WatchSettings) => validateSettings(s).map((i) => `${i.where}:${i.problem}`)
    expect(problems(withGlance(SOG, HDG, WATER))).toEqual([])
    expect(problems(withGlance(SOG, SOG, SOG, SOG))).toEqual(['glance:TooManyGlanceValues'])
    expect(problems(withGlance({ ...SOG, label: 'sog', decimals: 9 }))).toEqual(['glance[0].label:LabelNotCapitals', 'glance[0].decimals:DecimalsOutOfRange'])
    const missing = parseSettings({ ...JSON.parse(EXAMPLE_SETTINGS_JSON), glance: [{ path: 'a.b' }] })
    expect(!missing.ok && missing.issues.map((i) => i.where)).toEqual(['glance[0].label', 'glance[0].unit', 'glance[0].decimals', 'glance[0].format'])
    expect(parseSettings({ ...JSON.parse(EXAMPLE_SETTINGS_JSON), glance: 'SOG' }).ok).toBe(false)
  })

  it('may hold values that are on no page', () => {
    expect(followedSlots(withGlance(WATER)).map((s) => s.path)).toContain('environment.water.temperature')
  })
})

describe('the glance message', () => {
  it.each(fixture.cases as Array<Record<string, string>>)('$name', ({ value, format, unit, siUnit, text }) => {
    expect(glanceValue(slot('a.b', 'X', { format: format as Slot['format'] }), value, unit, siUnit)).toEqual({ label: 'X', text })
  })

  it.each(fixture.messages as Array<{ configId: number; values: string[][]; text: string }>)('$text', ({ configId, values, text }) => {
    expect(encodeGlance(configId, values.map(([label, t]) => ({ label, text: t })))).toBe(text)
  })

  it('is not a Config or Values to anything that reads those', () => {
    expect(decodeConfig('S|7|SOG,5.8 kn')).toBeNull()
    expect(decodeValues('S|7|SOG,5.8 kn')).toBeNull()
  })
})

describe('the values for the glance', () => {
  it('come from any path, in the server’s units, and grow old like the pages’ do', () => {
    let now = Date.parse('2026-12-22T12:00:00Z')
    const f = fakeApp({ 'navigation.speedOverGround': { value: undefined, units: 'm/s' }, 'environment.water.temperature': { value: undefined, units: 'K' } })
    const cache = new ValueCache(f.app, () => now)
    const settings = withGlance(SOG, HDG, WATER)
    cache.follow(followedSlots(settings).map((s) => s.path))
    f.emit('navigation.speedOverGround', 3)
    f.emit('navigation.headingMagnetic', Math.PI / 2)
    f.emit('environment.water.temperature', 285.4)
    expect(cache.glance(settings).map((v) => v.text)).toEqual(['5.8 kn', '90°', '12.3 °C'])
    now += 11_000
    expect(cache.glance(settings).map((v) => v.text)).toEqual(['—', '—', '12.3 °C'])
    now += 110_000
    expect(cache.glance(settings).map((v) => v.text)).toEqual(['—', '—', '—'])
    expect(cache.glance(exampleSettings())).toEqual([])
  })

  it('are followed on the server once saved', () => {
    const f = fakeApp()
    const plugin = createPlugin(f.app)
    plugin.start({ bluetooth: false })
    f.put('vessels.self.garminWatch.settings', { ...JSON.parse(EXAMPLE_SETTINGS_JSON), glance: [WATER] })
    expect(f.subscriptions.at(-1)!.subscription.subscribe.map((s) => s.path)).toContain('environment.water.temperature')
    plugin.stop()
  })
})

describe('sending the glance', () => {
  function setUp(first: WatchSettings) {
    let now = 1_000_000
    let settings = first
    let busy = false
    const sent: string[] = []
    const session = new WatchSession({
      link: { send: (text) => !busy && sent.push(text) > 0 },
      settings: () => settings,
      values: (s) => s.pages.flatMap((p) => p.slots.map(() => '1')),
      glance: (s) => (s.glance ?? []).map((g) => ({ label: g.label, text: '1' })),
      now: () => now
    })
    const tick = (times = 1) => {
      for (let i = 0; i < times; i++) {
        session.tick()
        now += 1000
      }
    }
    return { session, sent, tick, kinds: () => sent.map((m) => m[0]).join(''), set: (s: WatchSettings) => (settings = s), setBusy: (b: boolean) => (busy = b) }
  }

  it('goes out after the Config, before any Values, then every ten seconds', () => {
    const t = setUp(withGlance(SOG))
    t.session.receive('dev1', 'H|3|a')
    t.tick(12)
    expect(t.kinds()).toBe('C' + 'S' + 'V'.repeat(9) + 'S' + 'V')
    expect(t.sent[1]).toBe('S|7|SOG,1')
    expect(GLANCE_EVERY_MS).toBe(10_000)
  })

  it('waits for the next tick when the link is busy', () => {
    const t = setUp(withGlance(SOG))
    t.session.receive('dev1', 'H|3|a')
    t.setBusy(true)
    t.tick()
    t.setBusy(false)
    t.tick(2)
    expect(t.kinds()).toBe('CSV')
  })

  it('goes out at once when the choice changes, and stops when there is none', () => {
    const t = setUp(withGlance(SOG))
    t.session.receive('dev1', 'H|3|a')
    t.tick(3)
    t.set({ ...withGlance(HDG), configId: 8 })
    t.tick()
    expect(t.sent.at(-2)).toMatch(/^C\|3\|8/)
    expect(t.sent.at(-1)).toBe('S|8|HDG,1')
    t.set({ ...exampleSettings(), configId: 9 })
    t.sent.length = 0
    t.tick(13)
    expect(t.kinds()).toBe('C' + 'V'.repeat(13))
  })
})
