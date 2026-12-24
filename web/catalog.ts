import { resolveSourceUnit } from '../src/format/formatter'
import { AUTO, AutoUnit, decimalsFor, defaultAutoUnit, unitsFor } from '../src/format/units'
import { Zone } from '../src/format/zones'
import { LABEL_FORBIDDEN_CHARS, LABEL_MAX_LENGTH, ValueFormat, WatchUnit } from '../src/settings/model'

/*
 * The values the boat publishes, as the page editor offers them. The same values and unit
 * menus as in the phone app, so a page made in either looks the same.
 */

/** One numeric self path. */
export interface ValueSource {
  path: string
  /** The server's `meta.displayName`, else the path's last two words. */
  name: string
  /** The unit to convert from; null when nothing knows it. */
  siUnit: string | null
  /** The latest value, null when there is none. */
  value: number | null
  /** When the latest value arrived, in ms since 1970; 0 when unknown. */
  at: number
  /** The server's `meta.timeout`, in seconds: how long a value counts. */
  timeout?: number
  /** The server's `meta.zones`: which values are worth a warning. */
  zones?: Zone[]
}

export type Catalog = Map<string, ValueSource>

const NOISE_FIRST_SEGMENTS = new Set(['notifications', 'design', 'sources'])

/** Server plumbing that is never offered. */
export function isNoisePath(path: string): boolean {
  if (NOISE_FIRST_SEGMENTS.has(path.split('.')[0])) return true
  const lower = path.toLowerCase()
  return (
    lower.endsWith('.timestamp') ||
    lower.endsWith('.source') ||
    lower.endsWith('.$source') ||
    lower.includes('.meta') ||
    lower.includes('.values.') ||
    lower.includes('.debug')
  )
}

/**
 * `environment.outside.relativeHumidity` → `Outside relative humidity`; a number in the path is skipped, so
 * `tanks.freshWater.0.currentLevel` → `Fresh water current level`.
 */
export function humanizePathTail(path: string): string {
  const tail = path
    .split('.')
    .filter((p) => p.trim() !== '' && !/^\d+$/.test(p))
    .slice(-2)
    .join(' ')
    .replace(/_/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
  return tail.charAt(0).toUpperCase() + tail.slice(1)
}

/**
 * Every numeric leaf of the `vessels/self` tree, the way `GET /signalk/v1/api/vessels/self` returns it. A part of a
 * composite (`navigation.attitude.roll`) takes its parent's unit.
 */
export function catalogFromTree(tree: unknown): Catalog {
  const out: Catalog = new Map()
  const walk = (node: unknown, path: string, parentUnits: string | null) => {
    if (node === null || typeof node !== 'object' || Array.isArray(node)) return
    const obj = node as Record<string, unknown>
    const meta = (obj.meta ?? null) as Record<string, unknown> | null
    const units = typeof meta?.units === 'string' ? meta.units : null
    if ('value' in obj) {
      const value = obj.value
      const at = typeof obj.timestamp === 'string' ? Date.parse(obj.timestamp) || 0 : 0
      if (typeof value === 'number') {
        add(out, path, value, at, units ?? parentUnits, meta)
      } else if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
        for (const [key, part] of Object.entries(value as Record<string, unknown>)) {
          if (typeof part === 'number') add(out, `${path}.${key}`, part, at, units, null)
        }
      }
      return
    }
    for (const [key, child] of Object.entries(obj)) {
      if (key === 'meta' || key === 'values' || key === '$source' || key === 'timestamp') continue
      walk(child, path ? `${path}.${key}` : key, units)
    }
  }
  walk(tree, '', null)
  return out
}

function add(out: Catalog, path: string, value: number, at: number, units: string | null, meta: Record<string, unknown> | null) {
  if (isNoisePath(path)) return
  const displayName = typeof meta?.displayName === 'string' && meta.displayName.trim() !== '' ? meta.displayName : null
  const source: ValueSource = { path, name: displayName ?? humanizePathTail(path), siUnit: resolveSourceUnit(units, path), value, at }
  if (typeof meta?.timeout === 'number') source.timeout = meta.timeout
  if (Array.isArray(meta?.zones)) source.zones = meta.zones as Zone[]
  out.set(path, source)
}

/** A value from the live stream. A path the tree didn't have is added, named from its path. */
export function applyValue(catalog: Catalog, path: string, value: unknown, at: number): void {
  if (isNoisePath(path)) return
  const known = catalog.get(path)
  if (typeof value === 'number') {
    if (known) {
      known.value = value
      known.at = at
    } else {
      catalog.set(path, { path, name: humanizePathTail(path), siUnit: resolveSourceUnit(null, path), value, at })
    }
    return
  }
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, part] of Object.entries(value as Record<string, unknown>)) {
      if (typeof part === 'number') applyValue(catalog, `${path}.${key}`, part, at)
    }
  }
}

const KNOWN_LABELS: Record<string, string> = {
  'navigation.speedOverGround': 'SOG',
  'navigation.speedThroughWater': 'STW',
  'navigation.courseOverGroundTrue': 'COG',
  'navigation.courseOverGroundMagnetic': 'COG',
  'navigation.headingTrue': 'HDG',
  'navigation.headingMagnetic': 'HDG',
  'navigation.rateOfTurn': 'ROT',
  'performance.velocityMadeGood': 'VMG',
  'environment.wind.speedApparent': 'AWS',
  'environment.wind.angleApparent': 'AWA',
  'environment.wind.speedTrue': 'TWS',
  'environment.wind.speedOverGround': 'TWS',
  'environment.wind.angleTrueWater': 'TWA',
  'environment.wind.angleTrueGround': 'TWA',
  'environment.wind.directionTrue': 'TWD',
  'environment.water.temperature': 'WATER',
  'environment.outside.temperature': 'AIR',
  'environment.outside.pressure': 'BARO',
  'environment.outside.relativeHumidity': 'HUMIDITY'
}

/** Free text as a label the watch takes: capitals, no separators, at most 8 characters. */
export function toWatchLabel(raw: string): string {
  return [...raw.toUpperCase()]
    .filter((c) => !LABEL_FORBIDDEN_CHARS.includes(c))
    .join('')
    .trim()
    .slice(0, LABEL_MAX_LENGTH)
    .trimEnd()
}

/** What a person typed into a label field, cut to what the watch accepts. */
export function sanitizeLabelInput(raw: string): string {
  return [...raw.toUpperCase()]
    .filter((c) => !LABEL_FORBIDDEN_CHARS.includes(c) && c !== '\n')
    .join('')
    .slice(0, LABEL_MAX_LENGTH)
}

/** The label a slot gets when [path] is put in it: a sailing abbreviation where one is usual, else from its name. */
export function defaultLabel(path: string, name: string): string {
  const known = KNOWN_LABELS[path]
  if (known) return known
  let label: string
  if (path.startsWith('environment.depth.')) label = 'DEPTH'
  else if (path.endsWith('.stateOfCharge')) label = 'BATTERY'
  else if (path.endsWith('.voltage')) label = 'VOLTAGE'
  else if (path.endsWith('.current')) label = 'CURRENT'
  else if (path.endsWith('.power') || path.endsWith('.panelPower')) label = 'POWER'
  else if (path.startsWith('tanks.')) label = toWatchLabel(path.slice('tanks.'.length).split('.')[0])
  else label = toWatchLabel(name)
  return label || toWatchLabel(path.split('.').pop() ?? '') || 'VALUE'
}

/** One entry of the "Show as" menu. */
export interface DisplayChoice {
  unit: WatchUnit
  format: ValueFormat
}

/**
 * The ways a value can be shown. An angle offers degrees with side and plain degrees, a dial angle only the first.
 * Anything else offers the automatic unit, then every unit it converts to.
 */
export function displayChoices(siUnit: string | null, angleOnly: boolean): DisplayChoice[] {
  if (angleOnly) return [{ unit: '', format: 'angleSide' }]
  if (siUnit === 'rad') return [{ unit: '', format: 'angleSide' }, { unit: '', format: 'number' }]
  const units = unitsFor(siUnit)
  return [AUTO, ...(units.length > 0 ? units : [''])].map((unit) => ({ unit, format: 'number' }))
}

/** Where a newly picked value starts: the automatic unit, a wind angle with its side. */
export function defaultChoice(path: string, siUnit: string | null, angleOnly: boolean): DisplayChoice {
  const choices = displayChoices(siUnit, angleOnly)
  if (siUnit === 'rad' && !angleOnly && !path.toLowerCase().includes('wind')) return { unit: '', format: 'number' }
  return choices[0]
}

/** What the automatic unit means for [path]: the plugin's answer, else the defaults it would use. */
export function autoUnitFor(units: Record<string, AutoUnit>, path: string, siUnit: string | null): AutoUnit {
  return Object.prototype.hasOwnProperty.call(units, path) ? units[path] : defaultAutoUnit(siUnit, path)
}

/** Decimals that suit a value shown as [choice]. */
export function defaultDecimals(choice: DisplayChoice, siUnit: string | null, auto: AutoUnit): number {
  if (siUnit === 'rad') return 0
  return choice.unit === AUTO ? auto.decimals : decimalsFor(siUnit, choice.unit)
}

/** How a choice reads in a menu and under a value: `Automatic (kn)`, `kn`, `Degrees with side`, `No unit`. */
export function choiceName(choice: DisplayChoice, siUnit: string | null, auto: AutoUnit): string {
  if (choice.format === 'angleSide') return 'Degrees with side'
  if (choice.unit === AUTO) return `Automatic (${auto.text || (siUnit === 'rad' ? 'degrees' : 'no unit')})`
  if (choice.unit === '') return siUnit === 'rad' ? 'Degrees' : 'No unit'
  return choice.unit
}

export interface ValueGroup {
  key: string
  title: string
  sources: ValueSource[]
}

/** The values that fit, matching [query] in name or path, grouped by first path segment and sorted by name. */
export function valueGroups(sources: Iterable<ValueSource>, accepts: (siUnit: string | null) => boolean, query: string): ValueGroup[] {
  const q = query.trim().toLowerCase()
  const groups = new Map<string, ValueSource[]>()
  for (const source of sources) {
    if (!accepts(source.siUnit)) continue
    if (q && !source.name.toLowerCase().includes(q) && !source.path.toLowerCase().includes(q)) continue
    const key = source.path.split('.')[0]
    const list = groups.get(key) ?? []
    list.push(source)
    groups.set(key, list)
  }
  const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' })
  return [...groups.entries()]
    .map(([key, list]) => ({
      key,
      title: key.charAt(0).toUpperCase() + key.slice(1),
      sources: list.sort((a, b) => byName(a.name, b.name))
    }))
    .sort((a, b) => byName(a.title, b.title))
}
