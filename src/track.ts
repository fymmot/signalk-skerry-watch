import { Temporal } from '@js-temporal/polyfill'
import { LatLon } from './format/course'
import { App } from './types'

/*
 * The boat's own track from the server's Track API (`/signalk/v2/api/tracks`, server 2.33 or later), which a plugin such
 * as `@signalk/tracks-plugin` records. It is the anchor page's trail: nothing is recorded here.
 *
 * The phone app has a port of [trackPoints].
 */

/** How far back the track is read. The trail holds few points, so an older part would seldom show. */
const TRACK_HOURS = 24
/** One point a minute is as close as the trail can use. */
const TRACK_SPACING_S = 60
/** Points that change the line by less than this are left out: a boat lying still then takes few of them. */
const TRACK_TOLERANCE_M = 2

/** The recorded points of the own boat's track in a Track API answer, oldest first. */
export function trackPoints(answer: unknown): LatLon[] {
  const features = (answer as { features?: unknown } | null)?.features
  if (!Array.isArray(features)) return []
  // An imported track is someone's file, not where the boat has just been. Two plugins may both record: the latest counts.
  const recorded = features
    .filter((f) => f?.geometry && f.properties?.isSelf !== false && !f.properties?.imported)
    .sort((a, b) => String(b.properties?.to ?? '').localeCompare(String(a.properties?.to ?? '')))[0]
  const segments: unknown = recorded?.geometry.coordinates
  if (!Array.isArray(segments)) return []
  return segments
    .flatMap((s) => (Array.isArray(s) ? s : []))
    .filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
    .map(([longitude, latitude]) => ({ latitude, longitude }))
}

/** The last [TRACK_HOURS] of the boat's track; empty when the server has no track to give. */
export async function recordedTrack(app: App, now: number): Promise<LatLon[]> {
  if (typeof app.getTrackApi !== 'function') return []
  try {
    const api = await app.getTrackApi()
    return trackPoints(
      await api.getTracks({
        contexts: ['vessels.self'],
        from: Temporal.Instant.fromEpochMilliseconds(now - TRACK_HOURS * 3_600_000),
        to: Temporal.Instant.fromEpochMilliseconds(now),
        resolution: Temporal.Duration.from({ seconds: TRACK_SPACING_S }),
        simplify: true,
        epsilon: TRACK_TOLERANCE_M
      })
    )
  } catch (e) {
    app.debug(`No track for the anchor page: ${e instanceof Error ? e.message : String(e)}`)
    return []
  }
}
