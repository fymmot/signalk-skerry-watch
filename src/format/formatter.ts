import { MaxAge, NO_VALUE, Slot, maxAgeFor } from '../settings/model'
import { AUTO, conversionFor } from './units'

/*
 * SI value in, the exact text the watch draws out. The phone app has its own version: both must agree
 * character for character, and `fixtures/watch-format-v1.json` is the shared proof. Change nothing here
 * without changing the phone app and the fixtures too.
 */

const radiansToDegrees = (rad: number) => (rad * 180.0) / Math.PI

/**
 * The SI unit to convert from: the path's `meta.units` when the server has one, otherwise a guess from the
 * path's name. Null when neither knows; the value then goes out unconverted, with no unit.
 *
 * The server normally has `meta.units` for every standard
 * path, so this short list only covers custom paths that follow the usual naming.
 */
export function resolveSourceUnit(metaUnits: string | null | undefined, path: string): string | null {
  const trimmed = metaUnits?.trim()
  if (trimmed) return trimmed
  const leaf = path.split('.').pop()?.toLowerCase() ?? ''
  const p = path.toLowerCase()
  if (leaf.startsWith('angle') || leaf.startsWith('heading') || leaf.startsWith('course') || leaf.startsWith('direction')) return 'rad'
  // Inside objects the server has no metadata for: navigation.attitude and environment.current.
  if (leaf === 'roll' || leaf === 'pitch' || leaf === 'yaw' || leaf === 'settrue' || leaf === 'setmagnetic') return 'rad'
  if (leaf.startsWith('speed') || leaf.endsWith('speed') || leaf === 'gust' || leaf === 'drift') return 'm/s'
  if (p.startsWith('environment.depth.')) return 'm'
  if (leaf.endsWith('distance')) return 'm'
  if (leaf === 'temperature' || leaf.endsWith('temperature')) return 'K'
  if (leaf === 'pressure' || leaf.endsWith('pressure')) return 'Pa'
  if (leaf === 'stateofcharge' || leaf === 'currentlevel' || leaf === 'relativehumidity') return 'ratio'
  if (leaf === 'voltage') return 'V'
  if (leaf === 'current') return 'A'
  if (leaf === 'power') return 'W'
  return null
}

/**
 * [value] to [decimals] places, half away from zero on the exact binary value, `.` as separator, never `-0`.
 * `Number.prototype.toFixed` rounds exactly this way (ties go to the larger magnitude); only its negative zero
 * needs fixing.
 */
export function roundForWatch(value: number, decimals: number): string {
  const text = value.toFixed(Math.min(2, Math.max(0, decimals)))
  return /^-0(\.0+)?$/.test(text) ? text.slice(1) : text
}

/** Degrees folded into (−180, 180]: dead astern is +180. */
export function normalizeSignedDegrees(deg: number): number {
  const folded = (((deg + 180.0) % 360.0) + 360.0) % 360.0 - 180.0
  return folded === -180.0 ? 180.0 : folded
}

function formatAngleSide(degrees: number, decimals: number): string {
  const signed = normalizeSignedDegrees(degrees)
  const magnitude = roundForWatch(Math.abs(signed), decimals)
  // Zero is judged after rounding, so 0.3° reads `0°@0` rather than `0° S@0`.
  if (Number(magnitude) === 0) return `${magnitude}°@0`
  const side = signed > 0 ? 'S' : 'P'
  const needle = roundForWatch(signed, 0)
  return `${magnitude}° ${side}@${needle}`
}

/**
 * The text the watch shows for one slot.
 *
 * - [value] is the raw SI number from Signal K, null when the path has none.
 * - [ageSeconds] is how long ago the value arrived. Older than [maxAgeSeconds] counts as missing; exactly
 *   [maxAgeSeconds] does not.
 * - The result is `—` when the value is missing, stale, not a number, or can't be converted to the slot's unit.
 * - [convertAuto] converts a value whose unit is `auto`; without it such a value is `—`.
 * - `angleSide` writes `38° S` / `12° P` / `0°`, then `@` and the signed whole degrees for the dial needle.
 *   [encodeValues] keeps the `@` part only for the two angles on a dial page.
 */
export function formatValue(
  slot: Pick<Slot, 'unit' | 'decimals' | 'format'>,
  value: number | null | undefined,
  siUnit: string | null | undefined,
  ageSeconds: number,
  maxAgeSeconds: number,
  convertAuto?: (value: number) => number | null
): string {
  if (value === null || value === undefined || typeof value !== 'number' || !Number.isFinite(value)) return NO_VALUE
  if (ageSeconds > maxAgeSeconds) return NO_VALUE
  if (slot.format === 'angleSide') {
    const si = siUnit?.trim() || null
    // An angle with no unit published is taken as radians, as Signal K specifies for angles.
    if (si !== null && si !== 'rad') return NO_VALUE
    return formatAngleSide(radiansToDegrees(value), slot.decimals)
  }
  const convert = slot.unit === AUTO ? convertAuto : conversionFor(siUnit, slot.unit)
  const converted = convert?.(value) ?? null
  return converted !== null && Number.isFinite(converted) ? roundForWatch(converted, slot.decimals) : NO_VALUE
}

/** [formatValue] with the slot's maximum age taken from the settings by its path, and the path's `meta.timeout`. */
export function formatSlot(
  slot: Slot,
  value: number | null | undefined,
  siUnit: string | null | undefined,
  ageSeconds: number,
  maxAge: MaxAge,
  convertAuto?: (value: number) => number | null,
  timeout?: number
): string {
  return formatValue(slot, value, siUnit, ageSeconds, maxAgeFor(maxAge, slot.path, timeout), convertAuto)
}
