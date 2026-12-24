import { readFileSync } from 'fs'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { ANCHOR_ENTRY_COUNT } from '../src/format/anchor'
import { COURSE_ENTRY_COUNT } from '../src/format/course'
import { encodeConfig, encodeGlance, encodeHistory, encodeValues, parseWatchMessage } from '../src/format/protocol'
import { WatchSettings } from '../src/settings/model'
import { parseSettings } from '../src/settings/validate'

/*
 * The plugin and the watch app are updated apart. See "Compatibility" in docs/watch-protocol.md. When a test here fails,
 * change what is sent, not the test or the fixture: the watch apps people have can't be changed.
 */

type Kind = 'config' | 'values' | 'route' | 'trail' | 'glance' | 'history'
interface Release {
  toWatch: Record<Kind, string>
  fromWatch: { text: string; kind: string }[]
  settings: unknown
}

const root = join(__dirname, '..')
const first: Release = JSON.parse(readFileSync(join(root, 'fixtures', 'release-0.1.0.json'), 'utf8'))

/** How the first release's watch app reads a Config and Values. Written out here, so that it stays as it was. */
function firstWatch(config: string, values: string) {
  const [c, version, configId, pageText] = config.split('|')
  expect(c).toBe('C')
  expect(version).toBe('3')
  const known: Record<string, number> = { '1': 1, '2': 2, '3': 4, '4': 3, '5': 11, '6': 5 }
  let entries = 0
  const pages = pageText.split(';').map((text) => {
    const [code, ...rest] = text.split(',')
    const pairs = rest.length / 2
    const count = code === '5' && pairs === 0 ? 11 : pairs
    const page = { code, from: entries, readable: code in known && Number.isInteger(pairs) && count >= known[code] }
    entries += count
    return page
  })
  const [v, valuesId, status, valueText] = values.split('|')
  expect([v, valuesId, status]).toEqual(['V', configId, '0'])
  const all = valueText.split(',')
  return {
    pages: pages.slice(0, 8).map((page) => ({ code: page.code, readable: page.readable, first: all[page.from] })),
    heading: all[entries],
    ais: all[entries + 1],
    targetAngle: all[entries + 2],
    variation: all[entries + 3],
    levels: all[entries + 4]
  }
}

function firstSettings(): WatchSettings {
  const parsed = parseSettings(first.settings)
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues))
  return parsed.settings
}

describe('the first release', () => {
  it("its watch app reads this version's pages and values", () => {
    const settings = firstSettings()
    const values = settings.pages.flatMap((page) => page.slots.map((slot) => slot.label))
    const course = Array.from({ length: COURSE_ENTRY_COUNT }, (_, i) => `course${i}`)
    const anchor = Array.from({ length: ANCHOR_ENTRY_COUNT }, (_, i) => `anchor${i}`)
    const sent = encodeValues(settings, 0, values, '212', course, '150:3', '43', '6', anchor, values.map((_, i) => (i === 4 ? 1 : 0)))
    expect(firstWatch(encodeConfig(settings), sent)).toEqual({
      pages: [
        { code: '3', readable: true, first: 'AWS' },
        { code: '2', readable: true, first: 'SOG' },
        { code: '5', readable: true, first: 'course0' },
        { code: '6', readable: true, first: 'anchor0' },
        { code: '4', readable: true, first: 'BATTERY' }
      ],
      heading: '212',
      ais: '150:3',
      targetAngle: '43',
      variation: '6',
      levels: '4:1'
    })
  })

  it('its messages are read the same way', () => {
    const read = firstWatch(first.toWatch.config, first.toWatch.values)
    expect(read.pages.map((page) => page.first)).toEqual(['14.2', '5.8', 'KALVHOLMEN', '1', '86'])
    expect(read).toMatchObject({ heading: '212', ais: '150:3/245:2/20:1', targetAngle: '43', variation: '6', levels: '5:2/22:1' })
  })

  it('the other messages keep their fields', () => {
    expect(encodeConfig(firstSettings())).toBe(first.toWatch.config)
    const glance = [
      { label: 'SOG', text: '5.8 kn' },
      { label: 'HDG', text: '212°' },
      { label: 'AWA', text: '38° S' }
    ]
    expect(encodeGlance(7, glance).startsWith(first.toWatch.glance)).toBe(true)
    const graph = { high: '14.2', low: '8.6', minutes: 60, points: [0, 50, null, 100] }
    expect(encodeHistory(7, 5, 1, 1, graph).startsWith(first.toWatch.history)).toBe(true)
  })

  it.each(first.fromWatch.map((message) => [message.text, message.kind]))('its watch app says %s', (text, kind) => {
    expect(parseWatchMessage(text).kind).toBe(kind)
  })

  it('its settings still load', () => {
    expect(firstSettings().pages.map((page) => page.layout)).toEqual(['dial', 'two', 'course', 'anchor', 'three'])
  })

  it('the watch app tests the same messages', () => {
    const source = readFileSync(join(root, 'watch-app', 'test', 'CompatibilityTest.mc'), 'utf8')
    for (const [name, text] of Object.entries(first.toWatch)) {
      expect(source).toContain(`const FIRST_${name.toUpperCase()} = "${text}";`)
    }
  })
})
