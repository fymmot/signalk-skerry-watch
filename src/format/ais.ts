import { AisSettings, DEFAULT_AIS, NO_VALUE } from '../settings/model'

/*
 * AIS targets for the watch's compass ring: a few dots at the rim, each at the target's magnetic bearing from the
 * boat. The sender picks them; the watch only draws them. The phone app picks them by the same rules, and
 * `fixtures/watch-ais-v1.json` holds the cases both must pass.
 *
 * Risk comes from the server's CPA plugin, with the person's own limits. There are no CPA limits here: only "nearby",
 * for targets within the distance in the settings that the CPA plugin doesn't flag.
 */

/** How many dots the ring shows at most. */
export const MAX_AIS_TARGETS = 5

/** A target not heard from for this long is left out. A class B target reports every 3 minutes at anchor. */
export const AIS_MAX_AGE_MS = 6 * 60_000

const EARTH_RADIUS_M = 6_371_000

export interface Position {
  latitude: number
  longitude: number
}

export interface AisTarget {
  position: Position
  /** The CPA plugin's `collisionAlarmState`, null when it raises nothing. */
  alarmState: string | null
}

const NEARBY = 1
const APPROACHING = 2
const DANGER = 3

function levelOf(target: AisTarget, distance: number, ais: AisSettings): number | null {
  const state = target.alarmState?.toLowerCase() ?? ''
  if (/danger|alarm|emergency/.test(state)) return DANGER
  if (state.includes('warn')) return APPROACHING
  return ais.show === 'nearby' && distance <= ais.nearbyMeters ? NEARBY : null
}

/** Metres, and degrees from true north, from [from] to [to]. */
function distanceAndBearing(from: Position, to: Position): { distance: number; bearing: number } {
  const rad = Math.PI / 180
  const p1 = from.latitude * rad
  const p2 = to.latitude * rad
  const dp = p2 - p1
  const dl = (to.longitude - from.longitude) * rad
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2
  return {
    distance: 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)),
    bearing: Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)) / rad
  }
}

/**
 * The entry after the heading in a Values message: up to [MAX_AIS_TARGETS] targets as `bearing:level`, separated by
 * `/`, or `—` for none. Level 3 is danger, 2 approaching, 1 nearby; highest first, then closest first.
 *
 * [variation] is `navigation.magneticVariation` in radians, east positive. Without it the bearings stay true, which is
 * what the watch's compass needs: the watch adds the variation back, and has none to add then.
 */
export function aisEntry(own: Position | null, variation: number | null, targets: Iterable<AisTarget>, ais: AisSettings = DEFAULT_AIS): string {
  if (!own || ais.show === 'off') return NO_VALUE
  const variationDegrees = ((variation ?? 0) * 180) / Math.PI
  const found: Array<{ bearing: number; level: number; distance: number }> = []
  for (const target of targets) {
    const { distance, bearing } = distanceAndBearing(own, target.position)
    const level = levelOf(target, distance, ais)
    if (level === null) continue
    found.push({ bearing: ((Math.round(bearing - variationDegrees) % 360) + 360) % 360, level, distance })
  }
  if (found.length === 0) return NO_VALUE
  return found
    .sort((a, b) => b.level - a.level || a.distance - b.distance)
    .slice(0, MAX_AIS_TARGETS)
    .map(({ bearing, level }) => `${bearing}:${level}`)
    .join('/')
}
