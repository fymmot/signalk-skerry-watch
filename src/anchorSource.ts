import { AnchorInput, AnchorNotification, MAX_TRAIL_POINTS, anchorEntries, mapScale, trailMessage } from './format/anchor'
import { LatLon, distanceMetres } from './format/course'
import { AutoUnit } from './format/units'
import { Reading } from './values'

/*
 * The anchor page's data. An anchor alarm plugin on the server watches the boat and publishes the paths below; this only
 * reads them. `signalk-anchoralarm-plugin` and `hoekens-anchor-alarm` use the same ones, apart from:
 *
 *   - `watchZone`, only from the latter: it can also watch a sector or a polygon, which have no `maxRadius`.
 *   - `warningRadius`, only from the former.
 *
 * Neither publishes anything until an anchor is dropped, so a server without them looks like an anchor that is up.
 * Nothing here is followed while no page shows the anchor.
 */

/** Sent when they change, or now and then: never stale. The server's plugin sets them to null when the anchor comes up. */
const STATE_PATHS = [
  'navigation.anchor.position',
  'navigation.anchor.maxRadius',
  'navigation.anchor.warningRadius',
  'navigation.anchor.watchZone',
  'notifications.navigation.anchor'
] as const

/** Missing when older than [MAX_AGE_S]. The first comes with every position the plugin checks. */
const LIVE_PATHS = ['navigation.anchor.currentRadius', 'navigation.position'] as const

export const ANCHOR_PATHS: string[] = [...STATE_PATHS, ...LIVE_PATHS]

/** Feet here means feet on the anchor page. Its own paths have no unit, or one for passages, such as nautical miles. */
export const ANCHOR_UNIT_PATH = 'environment.depth.belowTransducer'

const MAX_AGE_S = 10

/** The trail has a point for each move of this share of the map's radius, and at least [MIN_STEP_M]. */
const STEP_SHARE = 0.06
const MIN_STEP_M = 2

/** How far the latest position may be from the distance the plugin last measured, which can be a moment older. */
const JUMP_M = 10

/** How often the server's track is read while a watch shows the anchor. */
export const TRACK_EVERY_MS = 30_000

function asLatLon(value: unknown): LatLon | null {
  if (!value || typeof value !== 'object') return null
  const { latitude, longitude } = value as Record<string, unknown>
  return Number.isFinite(latitude) && Number.isFinite(longitude) ? { latitude: latitude as number, longitude: longitude as number } : null
}

function asNotification(value: unknown): AnchorNotification | null {
  if (!value || typeof value !== 'object') return null
  const { state, message } = value as Record<string, unknown>
  return typeof state === 'string' ? { state, message: typeof message === 'string' ? message : '' } : null
}

/** The boat has been at its anchor for as long as it has been within this many radii of it. */
const STAY_SHARE = 1.5

/**
 * The latest part of [track] near the anchor: neither alarm plugin says when the anchor was dropped, and both send its
 * position again and again. The boat came from farther away than [limit] metres, so the stay starts after that.
 */
export function stayAt(anchor: LatLon, track: LatLon[], limit: number): LatLon[] {
  let from = track.length
  while (from > 0 && distanceMetres(anchor, track[from - 1]) <= limit) from--
  return track.slice(from)
}

const same = (a: LatLon | null, b: LatLon | null) => a?.latitude === b?.latitude && a?.longitude === b?.longitude

/** The last [MAX_TRAIL_POINTS] of [points] that are at least [step] metres from the one before. */
function thin(points: LatLon[], step: number): LatLon[] {
  const kept: LatLon[] = []
  for (const p of points) if (kept.length === 0 || distanceMetres(kept[kept.length - 1], p) >= step) kept.push(p)
  return kept.slice(-MAX_TRAIL_POINTS)
}

export class AnchorSource {
  private input: AnchorInput | null = null
  /** Where the boat has been lately, from the server; empty when it has no track. */
  private recorded: LatLon[] = []
  private askedAt = 0
  private scale = 0
  /** How far away the boat has been from this anchor. Without a radius the map holds that, and never shrinks back. */
  private farthest = 0
  /** Goes up when the points' frame changes: another anchor position or scale. */
  private trailId = 0
  private message = 'T|0|'

  constructor(
    private readonly read: (path: string) => Reading | undefined,
    private readonly depthUnit: () => AutoUnit | undefined = () => undefined,
    /** Where the boat has been lately, oldest first; empty when the server doesn't know. */
    private readonly track: () => Promise<LatLon[]> = async () => [],
    private readonly now: () => number = Date.now
  ) {}

  /** Reads the latest values, and now and then the track. Call every second while a watch shows the anchor. */
  refresh(): void {
    const now = this.now()
    const state = (path: (typeof STATE_PATHS)[number]): unknown => this.read(path)?.value ?? null
    const live = (path: (typeof LIVE_PATHS)[number]): unknown => {
      const r = this.read(path)
      return r && (now - r.receivedAt) / 1000 <= MAX_AGE_S ? r.value : null
    }
    const metres = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)

    const anchor = asLatLon(state('navigation.anchor.position'))
    const zone = state('navigation.anchor.watchZone') as { type?: unknown } | null
    const distance = metres(live('navigation.anchor.currentRadius'))
    let position = asLatLon(live('navigation.position'))
    // A position the plugin leaves out as a jump comes without a new distance: the boat isn't there.
    if (anchor && position && distance !== null && Math.abs(distanceMetres(anchor, position) - distance) > JUMP_M) position = null
    const input: AnchorInput = {
      anchor,
      distance,
      radius: metres(state('navigation.anchor.maxRadius')),
      warningRadius: metres(state('navigation.anchor.warningRadius')),
      otherShape: typeof zone?.type === 'string' && zone.type !== 'circle',
      notification: asNotification(state('notifications.navigation.anchor')),
      position,
      feet: this.depthUnit()?.unit === 'ft'
    }
    const moved = !same(anchor, this.input?.anchor ?? null)
    this.input = input
    if (!anchor) {
      this.recorded = []
      this.askedAt = 0
      this.message = 'T|0|'
      return
    }
    this.askForTrack(now)

    const near = mapScale(input.radius, distance ?? 0)
    const stay = stayAt(anchor, this.recorded, Math.max(near * STAY_SHARE, (distance ?? 0) * 1.25))
    this.farthest = Math.max(moved ? 0 : this.farthest, distance ?? 0, ...stay.map((p) => distanceMetres(anchor, p)))
    const scale = mapScale(input.radius, this.farthest)
    if (moved || scale !== this.scale) {
      this.scale = scale
      this.trailId++
    }
    this.message = trailMessage(anchor, thin(stay, Math.max(MIN_STEP_M, scale * STEP_SHARE)), scale, this.trailId)
  }

  private askForTrack(now: number): void {
    if (now - this.askedAt < TRACK_EVERY_MS) return
    this.askedAt = now
    void this.track().then((track) => {
      this.recorded = track
    })
  }

  /** The 5 anchor entries for the Values message, from the last [refresh]. */
  entries(): string[] {
    if (!this.input) this.refresh()
    return anchorEntries(this.input!, this.scale, this.trailId)
  }

  /** The Trail message, from the last [refresh]. */
  trailMessage(): string {
    return this.message
  }
}
