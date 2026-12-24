import { AutoUnit, convertAuto } from './units'
import { NO_VALUE } from '../settings/model'
import { normalizeSignedDegrees, roundForWatch } from './formatter'

/*
 * The course page's entries and the Route message, from Signal K's course data. The phone app has a
 * port of this file: both must give the same text for the same input, and `fixtures/watch-course-v1.json` is the
 * shared proof. The rules are written out in `docs/watch-protocol.md`, "Course page".
 */

/** Entries a course page adds to Values, in order. */
export const COURSE_ENTRIES = ['next', 'dist', 'ttg', 'turn', 'then', 'brg', 'ring', 'dest', 'eta', 'left', 'pos'] as const
export const COURSE_ENTRY_COUNT = COURSE_ENTRIES.length

/** Most points a Route message carries. */
export const MAX_ROUTE_POINTS = 60

/** Characters a name may not keep: separators in the protocol, and `/` `:` in the Route and pos entries. */
const NAME_SEPARATORS = /[|,;@/:\u0000-\u001f\u007f]/g
export const NAME_MAX_LENGTH = 14

const METRES_PER_NM = 1852
const EARTH_RADIUS_M = 6_371_000
/** Below this speed over ground (about 0.5 kn) there is no arrival time. */
const MIN_SPEED_MS = 0.25
const MAX_HOURS = 99

export interface LatLon {
  latitude: number
  longitude: number
}

export interface RoutePoint extends LatLon {
  name?: string
}

/** Everything the entries are made from. Missing or stale numbers are null. */
export interface CourseInput {
  /** Milliseconds since the epoch. */
  now: number
  /** The sender's local time zone, as minutes east of UTC at [now]: 60 for CET. */
  utcOffsetMinutes: number
  /** The Course API's next point; null when no course is set. */
  nextPoint: (LatLon & { name?: string | null }) | null
  /** The Course API's previous point: where the leg, or the course, started. */
  previousPoint: LatLon | null
  /** The route being followed, null for a single destination. */
  route: {
    name: string
    /** In the order the boat sails them: already reversed when the route is followed in reverse. */
    points: RoutePoint[]
    /** Index of the next point in [points]. */
    pointIndex: number
  } | null
  /** `navigation.course.calcValues`: metres, seconds, radians. */
  distance: number | null
  timeToGo: number | null
  bearingTrue: number | null
  bearingMagnetic: number | null
  /** `navigation.*`: degrees for the position, radians and m/s for the rest. */
  position: LatLon | null
  headingMagnetic: number | null
  headingTrue: number | null
  magneticVariation: number | null
  speedOverGround: number | null
  /** The unit distances are shown in. Nautical miles when not given. */
  distanceUnit?: AutoUnit
}

/** The route the map draws, in the 0–1000 frame, north up. */
export interface RouteFrame {
  /** `x:y` pairs, at most [MAX_ROUTE_POINTS]. */
  points: Array<[number, number]>
  /** For each point of the sailed route, the index of the first sent point at or after it. */
  sentIndexOf: number[]
  /** Projects a position into the frame (it may fall outside 0–1000). */
  project: (p: LatLon) => [number, number]
}

/** `floor(x + 0.5)`, the whole-number rounding both senders use. */
export function roundHalfUp(x: number): number {
  const r = Math.floor(x + 0.5)
  return r === 0 ? 0 : r
}

/** A name for the watch: upper case, no separators, single spaces, at most [NAME_MAX_LENGTH] characters. */
export function cleanName(name: string | null | undefined): string {
  const text = (name ?? '').toUpperCase().replace(NAME_SEPARATORS, ' ').replace(/\s+/g, ' ').trim()
  return text.slice(0, NAME_MAX_LENGTH).trimEnd()
}

/** Nautical miles: one decimal, none from 10 on. */
export function formatNm(metres: number): string {
  const nm = metres / METRES_PER_NM
  const one = roundForWatch(nm, 1)
  return Number(one) >= 10 ? roundForWatch(nm, 0) : one
}

/**
 * A distance for the watch. Nautical miles go as the number alone; any other unit follows after an `@`, `1.5@km`, so
 * a sender and a watch app that know only nautical miles still understand each other.
 */
export function formatDistance(metres: number, unit?: AutoUnit): string {
  if (!unit || unit.unit === 'nm' || unit.text === '') return formatNm(metres)
  const value = convertAuto('m', unit, metres)
  if (value === null || !Number.isFinite(value)) return formatNm(metres)
  const one = roundForWatch(value, 1)
  return `${Number(one) >= 10 ? roundForWatch(value, 0) : one}@${unit.text}`
}

/** `8 min`, `1 h 05`; `—` past 99 h or when negative. */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return NO_VALUE
  const minutes = roundHalfUp(seconds / 60)
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours > MAX_HOURS) return NO_VALUE
  return `${hours} h ${String(minutes % 60).padStart(2, '0')}`
}

/** `HH:mm`, 24 h, in the zone [utcOffsetMinutes] east of UTC. */
export function formatClock(epochMs: number, utcOffsetMinutes: number): string {
  const local = new Date(epochMs + utcOffsetMinutes * 60_000)
  return `${String(local.getUTCHours()).padStart(2, '0')}:${String(local.getUTCMinutes()).padStart(2, '0')}`
}

const rad = (deg: number) => (deg * Math.PI) / 180
const deg = (r: number) => (r * 180) / Math.PI

/** Initial great-circle bearing from [a] to [b], degrees 0–360. */
export function initialBearing(a: LatLon, b: LatLon): number {
  const φ1 = rad(a.latitude)
  const φ2 = rad(b.latitude)
  const Δλ = rad(b.longitude - a.longitude)
  const θ = Math.atan2(Math.sin(Δλ) * Math.cos(φ2), Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ))
  return (deg(θ) + 360) % 360
}

/** Haversine distance in metres. */
export function distanceMetres(a: LatLon, b: LatLon): number {
  const φ1 = rad(a.latitude)
  const φ2 = rad(b.latitude)
  const Δφ = φ2 - φ1
  const Δλ = rad(b.longitude - a.longitude)
  const h = Math.sin(Δφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Degrees folded into 0–359 after rounding. */
function wholeCompass(degrees: number): number {
  return ((roundHalfUp(degrees) % 360) + 360) % 360
}

/**
 * The points the course page draws: the route, or for a single destination where it started and the destination.
 * The start is the course's previous point, else [boatAtStart]: where the boat was when the destination was set,
 * which the caller keeps so the route doesn't move with the boat.
 */
export function sailedPoints(input: CourseInput, boatAtStart: LatLon | null = input.position): RoutePoint[] | null {
  if (!input.nextPoint) return null
  if (input.route && input.route.points.length > 0) return input.route.points
  const start = input.previousPoint ?? boatAtStart
  return start ? [start, input.nextPoint] : null
}

/** The index of the next point in [sailedPoints]. */
function nextIndex(input: CourseInput, points: RoutePoint[]): number {
  if (input.route && input.route.points.length > 0) {
    return Math.max(0, Math.min(points.length - 1, input.route.pointIndex))
  }
  return points.length - 1
}

/** Fits [points] into the 0–1000 frame, north up, keeping at most [MAX_ROUTE_POINTS]. */
export function buildFrame(points: LatLon[]): RouteFrame {
  const lats = points.map((p) => p.latitude)
  const lat0 = rad((Math.min(...lats) + Math.max(...lats)) / 2)
  const xy = (p: LatLon): [number, number] => [p.longitude * Math.cos(lat0), -p.latitude]
  const all = points.map(xy)
  const xs = all.map((p) => p[0])
  const ys = all.map((p) => p[1])
  const minX = Math.min(...xs)
  const minY = Math.min(...ys)
  const w = Math.max(...xs) - minX
  const h = Math.max(...ys) - minY
  const size = Math.max(w, h)
  const scale = size > 0 ? 1000 / size : 0
  const offX = (1000 - w * scale) / 2
  const offY = (1000 - h * scale) / 2
  const project = (p: LatLon): [number, number] => {
    if (scale === 0) return [500, 500]
    const [x, y] = xy(p)
    return [roundHalfUp((x - minX) * scale + offX), roundHalfUp((y - minY) * scale + offY)]
  }

  const n = points.length
  const keep: number[] = []
  if (n <= MAX_ROUTE_POINTS) {
    for (let i = 0; i < n; i++) keep.push(i)
  } else {
    const k = Math.ceil(n / MAX_ROUTE_POINTS)
    for (let i = 0; i < n - 1; i += k) keep.push(i)
    keep.push(n - 1)
  }
  const sentIndexOf = points.map((_, i) => keep.findIndex((kept) => kept >= i))
  return { points: keep.map((i) => project(points[i])), sentIndexOf, project }
}

/** The points of a Route message: `x:y` pairs separated by `/`. */
export function encodeRoutePoints(frame: RouteFrame | null): string {
  return frame ? frame.points.map(([x, y]) => `${x}:${y}`).join('/') : ''
}

export function encodeRoute(routeId: number, frame: RouteFrame | null): string {
  return `R|${routeId}|${routeId === 0 ? '' : encodeRoutePoints(frame)}`
}

/**
 * The 11 course entries. [routeId] and [frame] are the Route the watch has been sent for this course
 * (see [CourseRoute]); entry 11 refers to them.
 */
export function courseEntries(input: CourseInput, routeId: number, frame: RouteFrame | null): string[] {
  const none = COURSE_ENTRIES.map(() => NO_VALUE)
  const next = input.nextPoint
  const points = sailedPoints(input)
  if (!next || !points) return none
  const idx = nextIndex(input, points)
  const isRoute = Boolean(input.route && input.route.points.length > 0)

  // 1. next
  const routeName = isRoute ? points[idx].name : undefined
  const nextName =
    cleanName(next.name) || cleanName(routeName) || (isRoute ? `WP ${input.route!.pointIndex + 1}` : 'WAYPOINT')

  // 2. dist, 7. ring
  const dist = input.distance !== null && Number.isFinite(input.distance) && input.distance >= 0 ? input.distance : null

  // 3. ttg
  const ttg = input.timeToGo !== null ? formatDuration(input.timeToGo) : NO_VALUE

  // 4. turn, 5. then
  let turn = NO_VALUE
  let then = NO_VALUE
  if (isRoute && idx + 1 < points.length) {
    const from = idx > 0 ? points[idx - 1] : input.previousPoint ?? input.position
    if (from) {
      const inbound = initialBearing(from, points[idx])
      const outbound = initialBearing(points[idx], points[idx + 1])
      const signed = roundHalfUp(normalizeSignedDegrees(outbound - inbound))
      turn = signed === 0 ? '0°@0' : `${Math.abs(signed)}° ${signed > 0 ? 'S' : 'P'}@${signed}`
      then =
        input.magneticVariation !== null && Number.isFinite(input.magneticVariation)
          ? `${String(wholeCompass(outbound - deg(input.magneticVariation))).padStart(3, '0')}°`
          : `${String(wholeCompass(outbound)).padStart(3, '0')}°T`
    }
  }

  // 6. brg
  let brg = NO_VALUE
  if (input.bearingMagnetic !== null && input.headingMagnetic !== null) {
    brg = String(roundHalfUp(normalizeSignedDegrees(deg(input.bearingMagnetic - input.headingMagnetic))))
  } else if (input.bearingTrue !== null && input.headingTrue !== null) {
    brg = String(roundHalfUp(normalizeSignedDegrees(deg(input.bearingTrue - input.headingTrue))))
  }
  if (brg === '-180') brg = '180'

  // 8. dest
  const dest = isRoute
    ? cleanName(points[points.length - 1].name) || cleanName(input.route!.name) || 'END'
    : nextName

  // 9. eta, 10. left
  let eta = NO_VALUE
  let left = NO_VALUE
  if (dist !== null) {
    let remaining = dist
    if (isRoute) for (let i = idx; i + 1 < points.length; i++) remaining += distanceMetres(points[i], points[i + 1])
    left = formatDistance(remaining, input.distanceUnit)
    const sog = input.speedOverGround
    if (sog !== null && Number.isFinite(sog) && sog >= MIN_SPEED_MS) {
      const seconds = remaining / sog
      if (seconds <= MAX_HOURS * 3600) eta = formatClock(input.now + seconds * 1000, input.utcOffsetMinutes)
    }
  }

  // 11. pos
  let pos = NO_VALUE
  if (routeId > 0 && frame && input.position) {
    const [x, y] = frame.project(input.position)
    pos = `${routeId}:${frame.sentIndexOf[idx] ?? frame.points.length - 1}:${x}:${y}`
  }

  return [
    nextName,
    dist !== null ? formatDistance(dist, input.distanceUnit) : NO_VALUE,
    ttg,
    turn,
    then,
    brg,
    dist !== null ? String(Math.min(100, roundHalfUp((dist / METRES_PER_NM) * 100))) : NO_VALUE,
    dest,
    eta,
    left,
    pos
  ]
}

/**
 * Keeps the Route the watch has: a new `routeId` whenever the points change, `0` with no course. Starts at 1, as
 * the watch protocol asks.
 */
export class CourseRoute {
  private id = 0
  private counter = 0
  private key = ''
  private frame: RouteFrame | null = null

  /** Brings the route up to date with [input]. True when the watch needs a new Route message. */
  update(input: CourseInput): boolean {
    // A destination with no previous point starts where the boat is when it is first seen, and stays there.
    const fromBoat = input.nextPoint !== null && !(input.route && input.route.points.length > 0) && input.previousPoint === null
    const next = input.nextPoint
    const boatKey = fromBoat && next ? `boat;${next.latitude},${next.longitude}` : null
    if (boatKey !== null && boatKey !== this.key && !input.position) {
      // No start yet: no route until the boat's position is known.
      const changed = this.key !== ''
      this.key = ''
      this.id = 0
      this.frame = null
      return changed
    }
    const points = sailedPoints(input)
    const key = boatKey ?? (points ? points.map((p) => `${p.latitude},${p.longitude}`).join(';') : '')
    if (key === this.key) return false
    this.key = key
    if (!points) {
      this.id = 0
      this.frame = null
    } else {
      this.id = ++this.counter
      this.frame = buildFrame(points)
    }
    return true
  }

  get routeId(): number {
    return this.id
  }

  get current(): RouteFrame | null {
    return this.frame
  }

  message(): string {
    return encodeRoute(this.id, this.frame)
  }

  entries(input: CourseInput): string[] {
    return courseEntries(input, this.id, this.frame)
  }
}
