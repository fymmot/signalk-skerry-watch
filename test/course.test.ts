import { readFileSync } from 'fs'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { CourseSource, routeId, routePoints, utcOffsetMinutes } from '../src/courseSource'
import {
  COURSE_ENTRY_COUNT,
  CourseInput,
  CourseRoute,
  buildFrame,
  cleanName,
  formatDuration,
  formatNm,
  initialBearing
} from '../src/format/course'
import { decodeConfig, decodeValues, encodeConfig, encodeValues } from '../src/format/protocol'
import { WatchSession } from '../src/session'
import { Page, WatchSettings } from '../src/settings/model'
import { parseSettings, validateSettings } from '../src/settings/validate'
import { Reading } from '../src/values'
import { fakeApp } from './fakeApp'

/*
 * The course page. `fixtures/watch-course-v1.json` is shared with the phone app, whose port must give the same text.
 */

interface CourseFixture {
  description: string
  input: CourseInput
  expectedEntries: string[]
  expectedRoute: string
}

const fixtures: CourseFixture[] = JSON.parse(readFileSync(join(__dirname, '..', 'fixtures', 'watch-course-v1.json'), 'utf8'))

const D = Math.PI / 180
const COURSE: Page = { id: 'c', name: 'Course', layout: 'course', slots: [] }
const SOG: Page = { id: 's', name: 'Speed', layout: 'one', slots: [{ path: 'navigation.speedOverGround', label: 'SOG', unit: 'kn', decimals: 1, format: 'number' }] }
const settings = (pages: Page[], configId = 9): WatchSettings => ({
  schemaVersion: 2,
  configId,
  maxAgeSeconds: { default: 10, electrical: 120, tanks: 120 },
  pages
})

describe('watch-course-v1 fixtures', () => {
  it.each(fixtures.map((f) => [f.description, f] as const))('%s', (_d, f) => {
    const route = new CourseRoute()
    route.update(f.input)
    expect(route.entries(f.input)).toEqual(f.expectedEntries)
    expect(route.message()).toBe(f.expectedRoute)
  })

  it('cover what the page shows', () => {
    const all = fixtures.flatMap((f) => f.expectedEntries)
    expect(fixtures.every((f) => f.expectedEntries.length === COURSE_ENTRY_COUNT)).toBe(true)
    expect(all.some((e) => / S@\d+$/.test(e))).toBe(true)
    expect(all.some((e) => / P@-\d+$/.test(e))).toBe(true)
    expect(all.some((e) => /^\d{3}°T$/.test(e))).toBe(true)
    expect(all.some((e) => /^\d+ h \d\d$/.test(e))).toBe(true)
    expect(fixtures.some((f) => f.expectedRoute === 'R|0|')).toBe(true)
    const longest = Math.max(...fixtures.map((f) => f.expectedRoute.split('|')[2].split('/').length))
    expect(longest).toBeGreaterThan(40)
    expect(longest).toBeLessThanOrEqual(60)
    // Nothing a separator would break.
    expect(all.every((e) => !/[|,;]/.test(e))).toBe(true)
  })
})

describe('course text', () => {
  it('cleans names for the watch', () => {
    expect(cleanName('Kalvholmen, södra | 2')).toBe('KALVHOLMEN SÖD')
    expect(cleanName('  a\tb//c:d@e ')).toBe('A B C D E')
    expect(cleanName('Sandhamn gästhamn')).toBe('SANDHAMN GÄSTH')
    expect(cleanName('Sandhamn gäst ')).toBe('SANDHAMN GÄST')
    expect(cleanName(null)).toBe('')
  })

  it('writes distances and times as the watch shows them', () => {
    expect(formatNm(1852 * 0.84)).toBe('0.8')
    expect(formatNm(1852 * 9.94)).toBe('9.9')
    expect(formatNm(1852 * 9.96)).toBe('10')
    expect(formatNm(1852 * 12.5)).toBe('13')
    expect(formatDuration(29)).toBe('0 min')
    expect(formatDuration(59 * 60 + 29)).toBe('59 min')
    expect(formatDuration(59 * 60 + 31)).toBe('1 h 00')
    expect(formatDuration(99 * 3600 + 59 * 60)).toBe('99 h 59')
    expect(formatDuration(100 * 3600)).toBe('—')
    expect(formatDuration(-1)).toBe('—')
  })

  it('takes bearings between points', () => {
    expect(initialBearing({ latitude: 0, longitude: 0 }, { latitude: 1, longitude: 0 })).toBeCloseTo(0, 6)
    expect(initialBearing({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 1 })).toBeCloseTo(90, 6)
    expect(initialBearing({ latitude: 0, longitude: 0 }, { latitude: -1, longitude: 0 })).toBeCloseTo(180, 6)
  })

  it('fits the route into the frame, north up, centred', () => {
    const frame = buildFrame([
      { latitude: 60, longitude: 18 },
      { latitude: 60, longitude: 19 }
    ])
    expect(frame.points).toEqual([
      [0, 500],
      [1000, 500]
    ])
    expect(buildFrame([{ latitude: 59, longitude: 18 }, { latitude: 59, longitude: 18 }]).points).toEqual([
      [500, 500],
      [500, 500]
    ])
  })

  it('works out the offset of a named time zone', () => {
    expect(utcOffsetMinutes(Date.UTC(2026, 5, 20, 12), 'Europe/Stockholm')).toBe(120)
    expect(utcOffsetMinutes(Date.UTC(2026, 0, 20, 12), 'Europe/Stockholm')).toBe(60)
    expect(utcOffsetMinutes(Date.UTC(2026, 0, 20, 12), 'America/New_York')).toBe(-300)
    expect(utcOffsetMinutes(Date.UTC(2026, 0, 20, 12), 'Asia/Kolkata')).toBe(330)
  })
})

describe('the route the watch has', () => {
  const base: CourseInput = fixtures[1].input

  it('gets a new id only when the points change', () => {
    const route = new CourseRoute()
    expect(route.update(base)).toBe(true)
    expect(route.routeId).toBe(1)
    expect(route.update({ ...base, distance: 10, position: { latitude: 59.31, longitude: 18.4 } })).toBe(false)
    expect(route.update({ ...base, route: { ...base.route!, pointIndex: 3 } })).toBe(false)
    expect(route.update({ ...base, nextPoint: null })).toBe(true)
    expect(route.routeId).toBe(0)
    expect(route.message()).toBe('R|0|')
    expect(route.update(base)).toBe(true)
    expect(route.routeId).toBe(2)
  })

  it('keeps a destination’s start where the boat was when it has no previous point', () => {
    const route = new CourseRoute()
    const dest: CourseInput = { ...fixtures[12].input, previousPoint: null }
    expect(route.update({ ...dest, position: null })).toBe(false)
    expect(route.routeId).toBe(0)
    expect(route.update(dest)).toBe(true)
    const first = route.message()
    expect(route.update({ ...dest, position: { latitude: 59.3, longitude: 18.6 } })).toBe(false)
    expect(route.message()).toBe(first)
    expect(route.entries({ ...dest, position: { latitude: 59.3, longitude: 18.6 } })[10]).toMatch(/^1:1:\d+:\d+$/)
  })
})

describe('course page in the protocol', () => {
  const entries = ['KALVHOLMEN', '0.8', '8 min', '62° S@62', '128°', '-18', '80', 'SANDHAMN', '16:04', '10.0', '4:3:512:388']

  it('the Config writes the course page as its code alone', () => {
    expect(encodeConfig(settings([SOG, COURSE]))).toBe('C|3|9|1,SOG,kn;5')
    expect(decodeConfig('C|3|9|1,SOG,kn;5')?.pages.map((p) => p.layout)).toEqual(['one', 'course'])
    expect(decodeConfig('C|3|9|5,A,')).toBeNull()
  })

  it('the course entries go where the page is, keeping the turn’s @ part', () => {
    expect(encodeValues(settings([SOG, COURSE]), 0, ['5.8'], '212', entries)).toBe(
      'V|9|0|5.8,KALVHOLMEN,0.8,8 min,62° S@62,128°,-18,80,SANDHAMN,16:04,10.0,4:3:512:388,212'
    )
    expect(encodeValues(settings([COURSE, SOG]), 0, ['5.8'], undefined, entries)).toBe(
      'V|9|0|KALVHOLMEN,0.8,8 min,62° S@62,128°,-18,80,SANDHAMN,16:04,10.0,4:3:512:388,5.8'
    )
    expect(decodeValues(encodeValues(settings([SOG, COURSE]), 0, ['5.8'], '212', entries))?.values).toHaveLength(13)
  })

  it('without entries, or without the server, the course is dashes', () => {
    expect(encodeValues(settings([COURSE]), 0, [])).toBe('V|9|0|—,—,—,—,—,—,—,—,—,—,—')
    expect(encodeValues(settings([COURSE]), 1, [], '90', entries)).toBe('V|9|1|—,—,—,—,—,—,—,—,—,—,—,—')
    expect(() => encodeValues(settings([COURSE]), 0, [], undefined, ['a'])).toThrow()
  })

  it('a name holding a separator is sent as a dash', () => {
    const bad = entries.slice()
    bad[0] = 'A,B'
    expect(encodeValues(settings([COURSE]), 0, [], undefined, bad).split('|')[3].split(',')[0]).toBe('—')
  })
})

describe('course page in the settings', () => {
  it('a course page has no slots, and a document may hold one', () => {
    const doc = JSON.parse(JSON.stringify(settings([SOG, COURSE])))
    const parsed = parseSettings(doc)
    expect(parsed.ok).toBe(true)
    expect(validateSettings(settings([COURSE, { ...COURSE, id: 'd' }])).map((i) => i.problem)).toEqual(['TooManyCoursePages'])
    expect(validateSettings(settings([{ ...COURSE, slots: SOG.slots }])).map((i) => i.problem)).toEqual(['WrongSlotCount'])
  })
})

describe('watch session with a course page', () => {
  function setUp(pages: Page[]) {
    const sent: string[] = []
    let route = 'R|1|0:0/1000:1000'
    const session = new WatchSession({
      link: { send: (text) => (sent.push(text), true) },
      settings: () => settings(pages),
      values: (s) => s.pages.flatMap((p) => p.slots.map(() => '1')),
      course: () => Array(COURSE_ENTRY_COUNT).fill('x'),
      route: () => route
    })
    return { session, sent, setRoute: (r: string) => (route = r) }
  }

  it('sends the Route after the Config, and again when it changes', () => {
    const t = setUp([SOG, COURSE])
    t.session.receive('dev', 'H|3|vivoactive4s')
    t.session.tick()
    t.session.tick()
    expect(t.sent.map((m) => m.slice(0, 2))).toEqual(['C|', 'R|', 'V|'])
    t.setRoute('R|2|0:0/500:500/1000:1000')
    t.session.tick()
    t.session.tick()
    expect(t.sent.slice(3)).toEqual(['R|2|0:0/500:500/1000:1000', 'V|9|0|1,x,x,x,x,x,x,x,x,x,x,x'])
    // A hello again: Config, then the Route again.
    t.session.receive('dev', 'H|3|vivoactive4s')
    t.session.tick()
    expect(t.sent.slice(5).map((m) => m.slice(0, 2))).toEqual(['C|', 'R|'])
  })

  it('sends no Route without a course page', () => {
    const t = setUp([SOG])
    t.session.receive('dev', 'H|3|vivoactive4s')
    t.session.tick()
    t.session.tick()
    expect(t.sent.map((m) => m.slice(0, 2))).toEqual(['C|', 'V|', 'V|'])
  })
})

describe('course from the server', () => {
  const ROUTE_RESOURCE = {
    name: 'Sandhamnsrundan',
    feature: {
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [[18.25, 59.32], [18.34, 59.305], [18.45, 59.33]] },
      properties: { coordinatesMeta: [{ name: 'Saltsjöbaden' }, { name: 'Älgö' }, { name: 'Kalvholmen' }] }
    }
  }

  it('reads a route resource in the order it is sailed', () => {
    expect(routePoints(ROUTE_RESOURCE, false)?.map((p) => p.name)).toEqual(['Saltsjöbaden', 'Älgö', 'Kalvholmen'])
    expect(routePoints(ROUTE_RESOURCE, true)?.map((p) => p.name)).toEqual(['Kalvholmen', 'Älgö', 'Saltsjöbaden'])
    expect(routePoints(ROUTE_RESOURCE, false)?.[0]).toMatchObject({ latitude: 59.32, longitude: 18.25 })
    expect(routePoints({}, false)).toBeNull()
    expect(routeId('/resources/routes/abc-1')).toBe('abc-1')
    expect(routeId('/resources/waypoints/abc')).toBeNull()
  })

  it('follows the course and loads the route it follows', async () => {
    const { app } = fakeApp()
    const asked: string[] = []
    app.resourcesApi = {
      getResource: async (type, id) => {
        asked.push(`${type}/${id}`)
        return ROUTE_RESOURCE
      }
    }
    const now = Date.UTC(2026, 5, 20, 10)
    const readings = new Map<string, Reading>()
    const set = (path: string, value: unknown, age = 0) => readings.set(path, { value, receivedAt: now - age * 1000 })
    set('navigation.course.nextPoint', { type: 'RoutePoint', position: { latitude: 59.305, longitude: 18.34 }, name: '' }, 3600)
    set('navigation.course.previousPoint', { type: 'RoutePoint', position: { latitude: 59.32, longitude: 18.25 } }, 3600)
    set('navigation.course.activeRoute', { href: '/resources/routes/r1', name: 'Sandhamnsrundan', pointIndex: 1, pointTotal: 3, reverse: false }, 3600)
    set('navigation.course.calcValues.distance', 1480)
    set('navigation.course.calcValues.timeToGo', 477)
    set('navigation.course.calcValues.bearingMagnetic', 100 * D)
    set('navigation.headingMagnetic', 90 * D)
    // Stale: older than 10 s.
    set('navigation.speedOverGround', 3, 30)
    set('navigation.position', { latitude: 59.31, longitude: 18.3 })

    const source = new CourseSource(app, (p) => readings.get(p), 'Europe/Stockholm', () => now)
    source.refresh()
    // Until the route has loaded: a two-point route from the previous point.
    expect(source.routeMessage()).toMatch(/^R\|1\|0:\d+\/1000:\d+$/)
    await new Promise((r) => setTimeout(r, 0))
    source.refresh()
    expect(asked).toEqual(['routes/r1'])
    expect(source.routeMessage().split('|')[2].split('/')).toHaveLength(3)
    const entries = source.entries()
    expect(entries.slice(0, 4)).toEqual(['ÄLGÖ', '0.8', '8 min', expect.stringMatching(/° P@-\d+$/)])
    expect(entries[5]).toBe('10')
    expect(entries[7]).toBe('KALVHOLMEN')
    // No fresh speed: no arrival time.
    expect(entries[8]).toBe('—')
    expect(entries[10]).toMatch(/^2:1:\d+:\d+$/)

    readings.delete('navigation.course.nextPoint')
    source.refresh()
    expect(source.routeMessage()).toBe('R|0|')
    expect(source.entries().every((e) => e === '—')).toBe(true)
  })
})
