import { LatLon, distanceMetres, initialBearing, roundHalfUp } from './course'
import { NO_VALUE } from '../settings/model'

/*
 * The anchor page's entries and the Trail message, from what an anchor alarm plugin publishes. The plugin decides; the
 * page only shows. The rules are written out in `docs/watch-protocol.md`, "Anchor page", and
 * `fixtures/watch-anchor-v1.json` holds input and expected entries.
 */

/** Entries an anchor page adds to Values, in order. */
export const ANCHOR_ENTRIES = ['state', 'dist', 'radius', 'pos', 'note'] as const
export const ANCHOR_ENTRY_COUNT = ANCHOR_ENTRIES.length

/** Entry 1. `NEAR` is still inside. */
export const ANCHOR_UP = '0'
export const ANCHOR_HOLDING = '1'
export const ANCHOR_NEAR = '2'
export const ANCHOR_OUTSIDE = '3'

/** Entry 5: what is wrong, in few enough letters for the watch. */
export const NOTES = {
  noRadius: 'No alarm set',
  noPosition: 'No GPS position',
  notRunning: 'Alarm not running',
  jump: 'GPS jump ignored',
  other: 'Check anchor app'
} as const

/** From this share of the radius on, the boat is close to the edge, unless the plugin has its own warning radius. */
export const NEAR_SHARE = 0.9

/** Most points a Trail message carries. */
export const MAX_TRAIL_POINTS = 40

export interface AnchorNotification {
  state: string
  message: string
}

/** What the anchor alarm plugins publish. Missing or stale values are null. */
export interface AnchorInput {
  /** `navigation.anchor.position`: null when the anchor is up. */
  anchor: LatLon | null
  /** `navigation.anchor.currentRadius`, metres, from the anchor to the GPS antenna. It comes with every position the plugin checks. */
  distance: number | null
  /** `navigation.anchor.maxRadius`, metres. Null when no circle is watched. */
  radius: number | null
  /** `navigation.anchor.warningRadius`, metres: only one of the plugins has it, and only when it is set there. */
  warningRadius: number | null
  /** The area watched is something other than a circle (`navigation.anchor.watchZone`): it has no radius to draw. */
  otherShape: boolean
  /** `notifications.navigation.anchor`. */
  notification: AnchorNotification | null
  position: LatLon | null
  /** Distances in feet instead of metres. */
  feet: boolean
}

const FEET_PER_METRE = 3.2808399

const whole = (metres: number, feet: boolean): string => String(roundHalfUp(metres * (feet ? FEET_PER_METRE : 1)))

const raised = (n: AnchorNotification | null): n is AnchorNotification => n !== null && !['normal', 'nominal'].includes(n.state)

/**
 * The plugin says the boat has left the area. `warn` alone doesn't: it can be the level someone chose for this, but also
 * a warning about something else, so the message has to say it.
 */
function saysOutside(n: AnchorNotification | null): boolean {
  if (!raised(n)) return false
  return /dragging/i.test(n.message) || (n.state !== 'warn' && /^anchor alarm - /i.test(n.message))
}

/** One of the ANCHOR_ states. A radius decides by itself; without one, or without a distance, the plugin's alarm does. */
export function anchorState(input: AnchorInput): string {
  if (!input.anchor) return ANCHOR_UP
  const { distance, radius, notification } = input
  if (distance === null || radius === null) return saysOutside(notification) ? ANCHOR_OUTSIDE : ANCHOR_HOLDING
  if (distance > radius) return ANCHOR_OUTSIDE
  // One left from an earlier, larger radius says nothing.
  const warning = input.warningRadius !== null && input.warningRadius < radius ? input.warningRadius : radius * NEAR_SHARE
  return distance > warning ? ANCHOR_NEAR : ANCHOR_HOLDING
}

/** What is wrong, the worst first; `—` when nothing is. */
export function anchorNote(input: AnchorInput): string {
  if (!input.anchor) return NO_VALUE
  const jump = raised(input.notification) && /glitch/i.test(input.notification.message)
  if (input.distance === null) {
    if (jump) return NOTES.jump
    // The boat has a position, but the plugin no longer checks it.
    return input.position ? NOTES.notRunning : NOTES.noPosition
  }
  if (input.radius === null && !input.otherShape) return NOTES.noRadius
  if (jump) return NOTES.jump
  // A warning about the distance needs no words: the page shows it.
  const known = saysOutside(input.notification) || /^anchor alarm - /i.test(input.notification?.message ?? '')
  // The position is back; the plugin takes its alarm down with the next check.
  const old = /no position/i.test(input.notification?.message ?? '')
  return raised(input.notification) && !known && !old ? NOTES.other : NO_VALUE
}

const SCALES = [20, 30, 50, 75, 100, 150, 200, 300, 500, 750, 1000]

/** How many metres the map's ring stands for: the alarm radius, else a round number that holds everything. */
export function mapScale(radius: number | null, farthest: number): number {
  if (radius !== null && radius > 0) return radius
  return SCALES.find((s) => s >= farthest * 1.25) ?? farthest * 1.25
}

/** [metres] from the anchor at [bearing] degrees as `x:y`: 1000 is the ring, north up, y grows southward. */
function point(metres: number, bearing: number, scale: number): string {
  const a = (bearing * Math.PI) / 180
  const r = (metres / scale) * 1000
  return `${roundHalfUp(r * Math.sin(a))}:${roundHalfUp(-r * Math.cos(a))}`
}

/** Where [p] is from the anchor on the map. */
export function mapPoint(anchor: LatLon, p: LatLon, scale: number): string {
  return point(distanceMetres(anchor, p), initialBearing(anchor, p), scale)
}

/** The 5 entries. [trailId] names the Trail message with the same scale. */
export function anchorEntries(input: AnchorInput, scale: number, trailId: number): string[] {
  const { anchor, distance, radius, position, feet } = input
  if (!anchor) return [ANCHOR_UP, NO_VALUE, NO_VALUE, NO_VALUE, NO_VALUE]
  const unit = feet ? 'ft' : 'm'
  return [
    anchorState(input),
    distance === null ? NO_VALUE : `${whole(distance, feet)}${feet ? '@ft' : ''}`,
    radius === null ? NO_VALUE : `${whole(radius, feet)} ${unit}`,
    // The plugin's distance, so that the boat and the number never disagree about the edge.
    distance === null || !position ? NO_VALUE : `${trailId}:${point(distance, initialBearing(anchor, position), scale)}`,
    anchorNote(input)
  ]
}

/** `T|trailId|points`, oldest first. `T|0|` for none. */
export function trailMessage(anchor: LatLon | null, trail: LatLon[], scale: number, trailId: number): string {
  if (!anchor || trail.length === 0) return 'T|0|'
  return `T|${trailId}|${trail.map((p) => mapPoint(anchor, p, scale)).join('/')}`
}
