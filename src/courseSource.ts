import { CourseInput, CourseRoute, LatLon, RoutePoint } from './format/course'
import { AutoUnit } from './format/units'
import { App } from './types'
import { Reading } from './values'

/*
 * The course page's data, from the server: the Course API's state and the course provider's calculated values
 * arrive as deltas on the paths below, the route's points from the resources API. Nothing here is followed while no
 * page shows the course.
 */

/** The Course API's state. Sent only when it changes, so never stale. */
const STATE_PATHS = ['navigation.course.nextPoint', 'navigation.course.previousPoint', 'navigation.course.activeRoute'] as const

/** Its unit is the one the course page shows distances in. */
export const COURSE_DISTANCE_PATH = 'navigation.course.calcValues.distance'

/** Values that count as missing when older than [MAX_AGE_S]. */
const LIVE_PATHS = [
  COURSE_DISTANCE_PATH,
  'navigation.course.calcValues.timeToGo',
  'navigation.course.calcValues.bearingTrue',
  'navigation.course.calcValues.bearingMagnetic',
  'navigation.position',
  'navigation.headingMagnetic',
  'navigation.headingTrue',
  'navigation.speedOverGround'
] as const

/** The variation changes slowly and is often sent rarely: never stale. */
const VARIATION_PATH = 'navigation.magneticVariation'

export const COURSE_PATHS: string[] = [...STATE_PATHS, ...LIVE_PATHS, VARIATION_PATH]

const MAX_AGE_S = 10

interface ActiveRoute {
  href: string
  name: string
  pointIndex: number
  reverse: boolean
}

type LoadedRoute = { href: string; reverse: boolean; points: RoutePoint[] | null }

function asLatLon(value: unknown): LatLon | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const pos = (v.position && typeof v.position === 'object' ? v.position : v) as Record<string, unknown>
  const { latitude, longitude } = pos
  return typeof latitude === 'number' && typeof longitude === 'number' && Number.isFinite(latitude) && Number.isFinite(longitude)
    ? { latitude, longitude }
    : null
}

function asActiveRoute(value: unknown): ActiveRoute | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (typeof v.href !== 'string' || typeof v.pointIndex !== 'number') return null
  return { href: v.href, name: typeof v.name === 'string' ? v.name : '', pointIndex: v.pointIndex, reverse: v.reverse === true }
}

/** A route resource's points in the order the boat sails them, with their names. Null when it has none. */
export function routePoints(resource: unknown, reverse: boolean): RoutePoint[] | null {
  const r = resource as { feature?: { geometry?: { coordinates?: unknown }; properties?: { coordinatesMeta?: unknown } } } | null
  const coords = r?.feature?.geometry?.coordinates
  if (!Array.isArray(coords)) return null
  const meta = Array.isArray(r?.feature?.properties?.coordinatesMeta) ? (r!.feature!.properties!.coordinatesMeta as unknown[]) : []
  const points: RoutePoint[] = []
  coords.forEach((c, i) => {
    // GeoJSON: longitude first.
    if (!Array.isArray(c) || typeof c[0] !== 'number' || typeof c[1] !== 'number') return
    const m = meta[i] as { name?: unknown } | undefined
    points.push({ longitude: c[0], latitude: c[1], name: typeof m?.name === 'string' ? m.name : undefined })
  })
  if (points.length === 0) return null
  return reverse ? points.reverse() : points
}

/** `/resources/routes/<id>` → `<id>`. */
export function routeId(href: string): string | null {
  const m = /\/resources\/routes\/([^/?#]+)$/.exec(href)
  return m ? decodeURIComponent(m[1]) : null
}

/** The minutes east of UTC that [timeZone] (an IANA name; empty for the server's own) is at [now]. */
export function utcOffsetMinutes(now: number, timeZone: string): number {
  if (!timeZone) return -new Date(now).getTimezoneOffset()
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric'
    }).formatToParts(new Date(now))
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value)
    const local = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'))
    return Math.round((local - Math.floor(now / 60_000) * 60_000) / 60_000)
  } catch {
    return -new Date(now).getTimezoneOffset()
  }
}

export class CourseSource {
  readonly route = new CourseRoute()
  private loaded: LoadedRoute | null = null
  private input: CourseInput | null = null

  constructor(
    private readonly app: App,
    private readonly read: (path: string) => Reading | undefined,
    private readonly timeZone: string = '',
    private readonly now: () => number = Date.now,
    private readonly distanceUnit: () => AutoUnit | undefined = () => undefined
  ) {}

  /** Reads the latest values; loads the route when the course follows a new one. Call before [entries]. */
  refresh(): void {
    const now = this.now()
    const value = (path: string, live = true): unknown => {
      const r = this.read(path)
      if (!r) return null
      if (live && Math.max(0, now - r.receivedAt) / 1000 > MAX_AGE_S) return null
      return r.value
    }
    const num = (path: string, live = true): number | null => {
      const v = value(path, live)
      return typeof v === 'number' && Number.isFinite(v) ? v : null
    }

    const nextRaw = value('navigation.course.nextPoint', false)
    const next = asLatLon(nextRaw)
    const active = next ? asActiveRoute(value('navigation.course.activeRoute', false)) : null
    let route: CourseInput['route'] = null
    if (active) {
      this.loadRoute(active)
      const points = this.loaded && this.loaded.href === active.href && this.loaded.reverse === active.reverse ? this.loaded.points : null
      if (points) route = { name: active.name, points, pointIndex: active.pointIndex }
    } else {
      this.loaded = null
    }
    const nextName = nextRaw && typeof (nextRaw as { name?: unknown }).name === 'string' ? (nextRaw as { name: string }).name : null

    this.input = {
      now,
      utcOffsetMinutes: utcOffsetMinutes(now, this.timeZone),
      nextPoint: next ? { ...next, name: nextName } : null,
      previousPoint: asLatLon(value('navigation.course.previousPoint', false)),
      route,
      distance: num(COURSE_DISTANCE_PATH),
      timeToGo: num('navigation.course.calcValues.timeToGo'),
      bearingTrue: num('navigation.course.calcValues.bearingTrue'),
      bearingMagnetic: num('navigation.course.calcValues.bearingMagnetic'),
      position: asLatLon(value('navigation.position')),
      headingMagnetic: num('navigation.headingMagnetic'),
      headingTrue: num('navigation.headingTrue'),
      magneticVariation: num(VARIATION_PATH, false),
      speedOverGround: num('navigation.speedOverGround'),
      distanceUnit: this.distanceUnit()
    }
    this.route.update(this.input)
  }

  /** The 11 course entries for the Values message, from the last [refresh]. */
  entries(): string[] {
    if (!this.input) this.refresh()
    return this.route.entries(this.input!)
  }

  /** The Route message for the watch, from the last [refresh]. */
  routeMessage(): string {
    return this.route.message()
  }

  private loadRoute(active: ActiveRoute): void {
    if (this.loaded && this.loaded.href === active.href && this.loaded.reverse === active.reverse) return
    const entry: LoadedRoute = { href: active.href, reverse: active.reverse, points: null }
    this.loaded = entry
    const id = routeId(active.href)
    const api = this.app.resourcesApi
    if (!id || !api) return
    Promise.resolve()
      .then(() => api.getResource('routes', id))
      .then((resource) => {
        // Only if the course still follows this route.
        if (this.loaded === entry) entry.points = routePoints(resource, entry.reverse)
      })
      .catch((e) => {
        this.app.debug(`Could not read the route ${id}: ${String(e)}`)
        // Ask again on a later refresh.
        if (this.loaded === entry) setTimeout(() => this.loaded === entry && (this.loaded = null), 30_000).unref?.()
      })
  }
}
