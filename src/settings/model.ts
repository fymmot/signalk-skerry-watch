/*
 * The watch settings document: what the Garmin watch shows, one document per Signal K server.
 *
 * The phone app stores the very same JSON, so the format is a contract between the two. Change neither without
 * the other.
 */

/**
 * The `schemaVersion` this plugin reads and writes. Version 2 came with watch protocol version 2 (the three-value
 * layout, true wind on the dial); protocol 3 added the `course` and `anchor` layouts without a new schema version. An
 * older document is converted when the plugin starts (`convert.ts`), so raising this takes a step there.
 *
 * Raise it only for a change that an older reader would get wrong. A new layout, unit or optional field doesn't need it.
 */
export const SCHEMA_VERSION = 2

/** Most pages a document may hold. */
export const MAX_PAGES = 8

/** Most course pages a document may hold. */
export const MAX_COURSE_PAGES = 1

/** Most anchor pages a document may hold. */
export const MAX_ANCHOR_PAGES = 1

/** Most values the glance holds: one large, then two small. */
export const MAX_GLANCE_VALUES = 3

/**
 * Which AIS targets go on the compass ring: `nearby` for those within `nearbyMeters` and those the server's CPA
 * plugin warns about, `warnings` for only the latter, `off` for none.
 */
export const AIS_SHOW = ['nearby', 'warnings', 'off'] as const
export type AisShow = (typeof AIS_SHOW)[number]

export interface AisSettings {
  show: AisShow
  /** How close a target without a warning must be, in whole metres. Kept, but not used, when `show` is another. */
  nearbyMeters: number
}

/** What a document without `ais` means: targets within 1 nautical mile, and every warning. */
export const DEFAULT_AIS: AisSettings = { show: 'nearby', nearbyMeters: 1852 }

/** The furthest `nearbyMeters`: 10 nautical miles. */
export const MAX_NEARBY_METERS = 18520

/** Longest label the watch has room for. */
export const LABEL_MAX_LENGTH = 8

/** Characters a label may not contain: they separate fields in the watch protocol. */
export const LABEL_FORBIDDEN_CHARS = '|;,@'

/** What the watch shows for a missing or stale value. */
export const NO_VALUE = '—'

export const MIN_DECIMALS = 0
export const MAX_DECIMALS = 2

export type Layout = 'one' | 'two' | 'three' | 'dial' | 'course' | 'anchor'

/** The number each layout has in the Config message, and how many slots it takes. */
export const LAYOUTS: Record<Layout, { code: number; slots: number }> = {
  one: { code: 1, slots: 1 },
  // Top, then bottom.
  two: { code: 2, slots: 2 },
  // Apparent wind speed, apparent wind angle, true wind speed, true wind angle; the angles as `angleSide`.
  dial: { code: 3, slots: 4 },
  // One large value on top, then the small one on the left, then the small one on the right.
  three: { code: 4, slots: 3 },
  // The active course: no slots of its own. Its entries in Values come from the course, see `format/course.ts`.
  course: { code: 5, slots: 0 },
  // The anchor watch, from an anchor alarm plugin: no slots of its own either, see `format/anchor.ts`.
  anchor: { code: 6, slots: 0 }
}

/**
 * The dial slots whose number is a choice: the apparent wind angle and the true wind speed. The apparent wind speed is
 * always there, and the true wind angle is only a marker.
 */
export const DIAL_CHOICES: readonly number[] = [1, 2]

/** The format each dial slot must have: speeds are numbers, the angles (the needle and the marker) `angleSide`. */
export const DIAL_FORMATS: readonly ValueFormat[] = ['number', 'angleSide', 'number', 'angleSide']

export type ValueFormat = 'number' | 'angleSide'

/**
 * The unit of a value, one of `UNITS` in `format/units.ts`: `auto` follows the server's unit preferences. The watch
 * converts nothing: the plugin converts from the path's SI unit before sending.
 */
export type WatchUnit = string

export interface Slot {
  path: string
  label: string
  unit: WatchUnit
  decimals: number
  format: ValueFormat
  /**
   * On a dial, for the slots in [DIAL_CHOICES]: true draws the value as a number too. Left out it isn't, and the dial
   * has the apparent wind speed alone in the middle. The markers don't depend on it.
   */
  showNumber?: boolean
}

export interface Page {
  /** Unique within the document and stable across edits. */
  id: string
  /** Shown only in the page editors, never on the watch. */
  name: string
  layout: Layout
  slots: Slot[]
}

export interface MaxAge {
  default: number
  electrical: number
  tanks: number
}

export interface WatchSettings {
  schemaVersion: number
  /** Increases by 1 on every save, by whoever stores the document. Values carry it to the watch. */
  configId: number
  maxAgeSeconds: MaxAge
  pages: Page[]
  /**
   * What the watch's glance shows: the large value, then up to two small ones. Left out, or empty, the watch
   * chooses: the heading and the first page's first two values.
   */
  glance?: Slot[]
  /** The AIS targets on the compass ring. Left out for [DEFAULT_AIS]. */
  ais?: AisSettings
}

/** [ais] as the document holds it: undefined for the default, which is left out. */
export function aisField(ais: AisSettings | undefined): AisSettings | undefined {
  if (!ais || (ais.show === DEFAULT_AIS.show && ais.nearbyMeters === DEFAULT_AIS.nearbyMeters)) return undefined
  return { show: ais.show, nearbyMeters: ais.nearbyMeters }
}

export const DEFAULT_MAX_AGE: MaxAge = { default: 10, electrical: 120, tanks: 120 }

/** The maximum age, in seconds, of temperatures, pressure, humidity and the like: many sensors report once a minute. */
export const SLOW_MAX_AGE_SECONDS = 120

/** Under `environment.`, what changes from one second to the next: wind, depth and current. */
const FAST_ENVIRONMENT = /^environment\.(wind|depth|current)(\.|$)/

/**
 * The maximum age, in seconds, for a value on [path]. [timeout] is the path's `meta.timeout` on the server, set by an
 * admin or a plugin that knows its sensor: a longer one counts, a shorter one doesn't.
 */
export function maxAgeFor(maxAge: MaxAge, path: string, timeout?: number): number {
  let age = maxAge.default
  if (path.startsWith('electrical.')) age = maxAge.electrical
  else if (path.startsWith('tanks.')) age = maxAge.tanks
  else if (path.startsWith('environment.') && !FAST_ENVIRONMENT.test(path)) age = Math.max(age, SLOW_MAX_AGE_SECONDS)
  return typeof timeout === 'number' && Number.isFinite(timeout) ? Math.max(age, timeout) : age
}

/** Whether a page of [settings] shows the course. */
export function hasCoursePage(settings: WatchSettings): boolean {
  return settings.pages.some((page) => page.layout === 'course')
}

/** Whether a page of [settings] shows the anchor. */
export function hasAnchorPage(settings: WatchSettings): boolean {
  return settings.pages.some((page) => page.layout === 'anchor')
}

/** Whether a page of [settings] is a wind dial. */
export function hasDialPage(settings: WatchSettings): boolean {
  return settings.pages.some((page) => page.layout === 'dial')
}

/** Whether slot [index] of a page with [layout] is drawn as a number. */
export function showsNumber(layout: Layout, slot: Slot, index: number): boolean {
  return layout !== 'dial' || !DIAL_CHOICES.includes(index) || slot.showNumber === true
}

/** Every slot of every page, in the order the Values message lists them. */
export function allSlots(settings: WatchSettings): Slot[] {
  return settings.pages.flatMap((page) => page.slots)
}

/** Every slot the boat's values are needed for: the pages' and the glance's. */
export function followedSlots(settings: WatchSettings): Slot[] {
  return [...allSlots(settings), ...(settings.glance ?? [])]
}

/**
 * The slot whose value is entry [index] of the Values message, undefined for a course or anchor entry or past the last
 * slot. [entries]: how many entries the pages without slots take there.
 */
export function slotAtEntry(settings: WatchSettings, index: number, entries: Partial<Record<Layout, number>>): Slot | undefined {
  let first = 0
  for (const page of settings.pages) {
    const count = entries[page.layout] ?? page.slots.length
    if (index < first + count) return page.slots[index - first]
    first += count
  }
  return undefined
}

/** The document in the shared format, keys in the documented order. */
export function toDocument(settings: WatchSettings): WatchSettings {
  const slotDocument = (slot: Slot): Slot => ({
    path: slot.path,
    label: slot.label,
    unit: slot.unit,
    decimals: slot.decimals,
    format: slot.format
  })
  const ais = aisField(settings.ais)
  return {
    schemaVersion: settings.schemaVersion,
    configId: settings.configId,
    maxAgeSeconds: {
      default: settings.maxAgeSeconds.default,
      electrical: settings.maxAgeSeconds.electrical,
      tanks: settings.maxAgeSeconds.tanks
    },
    pages: settings.pages.map((page) => ({
      id: page.id,
      name: page.name,
      layout: page.layout,
      slots: page.slots.map((slot, i) => ({
        ...slotDocument(slot),
        ...(page.layout === 'dial' && DIAL_CHOICES.includes(i) && slot.showNumber ? { showNumber: true } : {})
      }))
    })),
    ...(settings.glance?.length ? { glance: settings.glance.map(slotDocument) } : {}),
    ...(ais ? { ais } : {})
  }
}
