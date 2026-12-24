import { NO_VALUE, Slot } from '../settings/model'

/*
 * One value of the watch's glance, as the text it draws. The phone app has its own version: both must give the same.
 */

export interface GlanceValue {
  label: string
  /** The value with its unit, `5.8 kn`, or `—`. */
  text: string
}

/**
 * [slot] on the glance. [value] is the formatter's output and [unit] what the watch prints for the slot's unit.
 *
 * The glance has no dial, so the `@` part of an angle is cut off. A plain angle, which a page shows as a bare number,
 * gets its `°` here: a line of text has no layout to tell what the number is.
 */
export function glanceValue(slot: Slot, value: string, unit: string, siUnit: string | null): GlanceValue {
  const at = value.indexOf('@')
  const shown = at >= 0 ? value.slice(0, at) : value
  if (shown === NO_VALUE) return { label: slot.label, text: NO_VALUE }
  if (slot.format === 'angleSide') return { label: slot.label, text: shown }
  if (siUnit === 'rad' && (unit === '' || unit === '°')) return { label: slot.label, text: `${shown}°` }
  return { label: slot.label, text: unit ? `${shown} ${unit}` : shown }
}
