import { LAYOUTS, Layout, NO_VALUE, Slot, WatchSettings, showsNumber } from '../settings/model'
import { Graph } from '../history'
import { ANCHOR_ENTRY_COUNT } from './anchor'
import { COURSE_ENTRY_COUNT } from './course'
import { GlanceValue } from './glance'
import { ZoneLevel } from './zones'

/*
 * The watch protocol, version 3: short UTF-8 strings with fields separated by `|`. The
 * watch app reads the same strings whether they come over the phone link or over BLE.
 *
 *   To the watch    C|3|configId|pages          after a hello and after every settings change
 *                   R|routeId|points            after a Config, and when the course page's route changes
 *                   T|trailId|points            after a Config, and when the anchor page's trail changes
 *                   V|configId|status|values    once a second while a watch is listening
 *                   S|configId|glance            after a Config and every 10 s, when the settings choose the glance's values
 *                   G|configId|entry|hours|kind|high|low|minutes|points   the answer to a watch's G
 *   From the watch  H|3|deviceModel             when the watch app starts, and again until a Config arrives
 *                   B                           every 10 s while it is open, `B|1` while it records
 *                   G|configId|entry|hours      a tap on a value: its history, please. Over BLE only
 *                   X                           when it exits
 */

/**
 * Sent in every Config. A watch app shows nothing from a version it doesn't read, so raise it only when an older one would
 * show something wrong. See "Compatibility" in docs/watch-protocol.md for what can be added without.
 */
export const PROTOCOL_VERSION = 3

/** `status` in a Values message: 0 live connection to the boat, 1 lost. The plugin is the boat, so 0. */
export const STATUS_CONNECTED = 0
export const STATUS_NO_SERVER = 1

export const HEARTBEAT = 'B'
export const BYE = 'X'

/**
 * `C|3|configId|pages`: each page is its layout code, then `label,unit` per slot; pages separated by `;`. A course
 * page has no slots, so it is its code alone, which means 11 entries in Values; with another number it has to write a pair
 * for each, as an anchor page does. [unitText] is what the watch prints for a slot's unit: a watch never
 * sees `auto`. A dial's slot without a number has both empty: its marker is drawn, its value not.
 *
 * An anchor page has no slots either, but an empty pair for each of its entries in Values. A watch app from before the
 * page counts them, so that the pages after it still line up, and says that it can't show this one.
 */
export function encodeConfig(settings: WatchSettings, unitText: (slot: Slot) => string = (slot) => slot.unit): string {
  const pages = settings.pages
    .map((page) => [String(LAYOUTS[page.layout].code), ...(page.layout === 'anchor' ? Array<string>(ANCHOR_ENTRY_COUNT * 2).fill('') : []), ...page.slots.flatMap((s, i) => (showsNumber(page.layout, s, i) ? [s.label, unitText(s)] : ['', '']))].join(','))
    .join(';')
  return `C|${PROTOCOL_VERSION}|${settings.configId}|${pages}`
}

/**
 * `V|configId|status|values`, one value per slot of every page, in order, separated by `,`.
 *
 * [values] are the formatter's output, one per slot. The `@needle` part of an `angleSide` value is kept only for
 * the dial's two angles (apparent wind for the needle, true wind for the marker); everywhere else it is cut off.
 * With status 1 every value is `—`. A value holding a separator would shift every field after it on the watch, so
 * it is sent as `—` too.
 *
 * A course page puts its 11 [course] entries (see `format/course.ts`) where its slots would be; all `—` when not
 * given. An anchor page does the same with its 5 [anchor] entries (see `format/anchor.ts`).
 *
 * [heading], when given, goes after the last slot: the boat's heading for the watch's compass ring (see
 * `ValueCache.heading`). A watch app without the ring reads only as many values as it has slots, so the extra
 * entry is invisible to it.
 *
 * [ais], when given, goes after the heading: the targets for that ring (see `aisEntry` in `format/ais.ts`).
 *
 * [targetAngle], when given, goes after the targets, for the wind dial (see `ValueCache.targetAngle`).
 *
 * [variation], when given, goes after that (see `ValueCache.variation`).
 *
 * [levels], one per slot like [values], goes after that: `entry:level` for each number in a warning or an alarm zone,
 * separated by `/`. Left out when there is none.
 *
 * [recorded], when given, goes after the levels, for a watch that records (see `recordedEntry` in `format/recorded.ts`).
 */
export function encodeValues(
  settings: WatchSettings,
  status: number,
  values: string[],
  heading?: string,
  course?: string[],
  ais?: string,
  targetAngle?: string,
  variation?: string,
  anchor?: string[],
  levels: ZoneLevel[] = [],
  recorded?: string
): string {
  const slotCount = settings.pages.reduce((n, page) => n + page.slots.length, 0)
  if (values.length !== slotCount) {
    throw new Error(`Expected ${slotCount} values, one per slot, got ${values.length}`)
  }
  if (course !== undefined && course.length !== COURSE_ENTRY_COUNT) {
    throw new Error(`Expected ${COURSE_ENTRY_COUNT} course entries, got ${course.length}`)
  }
  if (anchor !== undefined && anchor.length !== ANCHOR_ENTRY_COUNT) {
    throw new Error(`Expected ${ANCHOR_ENTRY_COUNT} anchor entries, got ${anchor.length}`)
  }
  const clean = (value: string, keepNeedle: boolean) => {
    if (status === STATUS_NO_SERVER) return NO_VALUE
    if (/[|,;]/.test(value)) return NO_VALUE
    if (keepNeedle) return value
    const at = value.indexOf('@')
    return at >= 0 ? value.slice(0, at) : value
  }
  const fields: string[] = []
  const marks: string[] = []
  let next = 0
  for (const page of settings.pages) {
    if (page.layout === 'course') {
      // The turn entry keeps its `@` part for the arrow; the others have none to cut.
      for (let i = 0; i < COURSE_ENTRY_COUNT; i++) fields.push(clean(course?.[i] ?? NO_VALUE, true))
      continue
    }
    if (page.layout === 'anchor') {
      // The distance keeps its `@ft`.
      for (let i = 0; i < ANCHOR_ENTRY_COUNT; i++) fields.push(clean(anchor?.[i] ?? NO_VALUE, true))
      continue
    }
    page.slots.forEach((slot, i) => {
      const text = clean(values[next], page.layout === 'dial' && slot.format === 'angleSide')
      // A dial's number that isn't shown has nothing to mark.
      if (levels[next] && text !== NO_VALUE && showsNumber(page.layout, slot, i)) marks.push(`${fields.length}:${levels[next]}`)
      fields.push(text)
      next++
    })
  }
  // Each has its own place after the slots, so the ones before it need an entry too.
  const extras = [heading, ais, targetAngle, variation, marks.length > 0 ? marks.join('/') : undefined, recorded]
  while (extras.length > 0 && extras[extras.length - 1] === undefined) extras.pop()
  fields.push(...extras.map((text) => clean(text ?? NO_VALUE, true)))
  return `V|${settings.configId}|${status}|${fields.join(',')}`
}

/**
 * `S|configId|glance`: what the watch's glance shows from now on, `label,text` for each value, separated by `;`, the
 * large one first. The watch keeps the latest and saves it when its app closes. A text holding a separator would
 * shift what follows it, so it is sent as `—`.
 */
export function encodeGlance(configId: number, values: GlanceValue[]): string {
  return `S|${configId}|${values.map(({ label, text }) => `${label},${/[|,;]/.test(text) ? NO_VALUE : text}`).join(';')}`
}

export function encodeHello(deviceModel: string, protocolVersion = PROTOCOL_VERSION): string {
  return `H|${protocolVersion}|${deviceModel}`
}

/** What a History message is drawn as: 1 for a depth (as water), 0 for anything else. */
export type HistoryKind = 0 | 1

/**
 * `G|configId|entry|hours|kind|high|low|minutes|points`: the graph for entry [entry] of the Values message. [points]
 * are 0 to 100, separated by `/`, empty where there is nothing. With [graph] null there is no history: no points.
 */
export function encodeHistory(configId: number, entry: number, hours: number, kind: HistoryKind, graph: Graph | null): string {
  const { high, low, minutes, points } = graph ?? { high: NO_VALUE, low: NO_VALUE, minutes: 0, points: [] }
  return ['G', configId, entry, hours, kind, high, low, minutes, points.map((p) => p ?? '').join('/')].join('|')
}

export type WatchMessage =
  | { kind: 'hello'; protocolVersion: number; deviceModel: string; appVersion: string | null }
  | { kind: 'heartbeat'; recording?: true }
  | { kind: 'bye' }
  | { kind: 'history'; configId: number; entry: number; hours: number }
  | { kind: 'unknown'; raw: string }

/**
 * Reads a message from the watch. Never throws; anything unreadable is `unknown`. The watch app may be newer than the
 * plugin: a field after those known here is passed over.
 */
export function parseWatchMessage(raw: string): WatchMessage {
  const text = raw.trim()
  const fields = splitLimit(text, '|', 3)
  switch (fields[0]) {
    case HEARTBEAT:
      return fields[1] === '1' ? { kind: 'heartbeat', recording: true } : { kind: 'heartbeat' }
    case BYE:
      return { kind: 'bye' }
    case 'G': {
      const match = /^G\|(\d{1,9})\|(\d{1,3})\|(\d{1,3})(?:\||$)/.exec(text)
      return match
        ? { kind: 'history', configId: Number(match[1]), entry: Number(match[2]), hours: Number(match[3]) }
        : { kind: 'unknown', raw }
    }
    case 'H': {
      const version = fields.length > 1 && /^-?\d+$/.test(fields[1]) ? Number(fields[1]) : null
      return fields.length === 3 && version !== null
        ? { kind: 'hello', protocolVersion: version, ...readDevice(fields[2]) }
        : { kind: 'unknown', raw }
    }
    default:
      return { kind: 'unknown', raw }
  }
}

/** `model` or `model|appVersion`: a watch app says its own version from 0.1.0 on, over Bluetooth only. */
function readDevice(text: string): { deviceModel: string; appVersion: string | null } {
  const [deviceModel, appVersion] = text.split('|')
  return { deviceModel, appVersion: appVersion || null }
}

/** Splits into at most [limit] parts, the last holding the rest. */
function splitLimit(text: string, sep: string, limit: number): string[] {
  const parts: string[] = []
  let rest = text
  while (parts.length < limit - 1) {
    const at = rest.indexOf(sep)
    if (at < 0) break
    parts.push(rest.slice(0, at))
    rest = rest.slice(at + 1)
  }
  parts.push(rest)
  return parts
}

/** Decoders for tests and the fake watch: the watch's side of [encodeConfig] and [encodeValues]. */
export interface ConfigMessage {
  protocolVersion: number
  configId: number
  pages: { layout: Layout; slots: { label: string; unit: string }[] }[]
}

export function decodeConfig(raw: string): ConfigMessage | null {
  const f = splitLimit(raw, '|', 4)
  if (f.length !== 4 || f[0] !== 'C') return null
  const protocolVersion = Number(f[1])
  const configId = Number(f[2])
  if (!Number.isInteger(protocolVersion) || !Number.isInteger(configId)) return null
  const pages: ConfigMessage['pages'] = []
  if (f[3] !== '') {
    for (const pageText of f[3].split(';')) {
      const parts = pageText.split(',')
      const layout = (Object.keys(LAYOUTS) as Layout[]).find((l) => String(LAYOUTS[l].code) === parts[0])
      const pairs = layout === 'anchor' ? ANCHOR_ENTRY_COUNT : layout ? LAYOUTS[layout].slots : 0
      if (!layout || parts.length !== 1 + pairs * 2) return null
      if (layout === 'anchor') {
        pages.push({ layout, slots: [] })
        continue
      }
      const slots = []
      for (let i = 1; i < parts.length; i += 2) slots.push({ label: parts[i], unit: parts[i + 1] })
      pages.push({ layout, slots })
    }
  }
  return { protocolVersion, configId, pages }
}

export interface ValuesMessage {
  configId: number
  status: number
  values: string[]
}

export function decodeValues(raw: string): ValuesMessage | null {
  const f = splitLimit(raw, '|', 4)
  if (f.length !== 4 || f[0] !== 'V') return null
  const configId = Number(f[1])
  const status = Number(f[2])
  if (!Number.isInteger(configId) || (status !== 0 && status !== 1)) return null
  return { configId, status, values: f[3] === '' ? [] : f[3].split(',') }
}
