/*
 * How serious a value is by the path's zones, the value ranges someone has set in the path's `meta.zones` on the
 * server. The phone app has its own version: `fixtures/watch-zones-v1.json` is the shared proof.
 */

/** One of a path's `meta.zones`: the SI values from [lower] up to, but not with, [upper]. */
export interface Zone {
  lower?: number | null
  upper?: number | null
  state?: string
}

/** What the watch marks a value with: 0 nothing, 1 a warning, 2 an alarm. */
export type ZoneLevel = 0 | 1 | 2

const LEVELS: Record<string, ZoneLevel> = { alert: 1, warn: 1, alarm: 2, emergency: 2 }

/**
 * The level of [value], in the path's own unit. Where zones overlap the worst one counts, whatever their order. A zone
 * without either limit would hold every value, so it is taken as a mistake.
 */
export function zoneLevel(value: unknown, zones: unknown): ZoneLevel {
  if (typeof value !== 'number' || !Number.isFinite(value) || !Array.isArray(zones)) return 0
  let worst: ZoneLevel = 0
  for (const zone of zones as Array<Zone | null>) {
    const lower = zone?.lower ?? null
    const upper = zone?.upper ?? null
    if (lower === null && upper === null) continue
    if ((lower !== null && value < lower) || (upper !== null && value >= upper)) continue
    const level = LEVELS[String(zone?.state).trim().toLowerCase()] ?? 0
    if (level > worst) worst = level
  }
  return worst
}
