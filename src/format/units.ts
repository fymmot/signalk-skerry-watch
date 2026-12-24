/*
 * The units a value can be shown in. The names and choices follow the Signal K server's unit preferences; the short
 * texts are ours, as the watch has little room.
 *
 * A slot's `unit` is one of these keys, '' for no unit (an angle: degrees), or [AUTO]: whatever the server's unit
 * preferences say for the path. The plugin asks the server; the web app and the phone app ask the plugin (`/units`), so a
 * page reads the same everywhere.
 */

/** Follow the server's unit preferences. */
export const AUTO = 'auto'

interface UnitDef {
  /** What the document stores and the watch prints. */
  key: string
  /** The Signal K unit it converts from. */
  si: string
  /** The server's names for it (`targetUnit`). */
  server: string[]
  convert: (v: number) => number
  /** Decimals a newly picked value starts with. */
  decimals: number
}

const identity = (v: number) => v
const times = (factor: number) => (v: number) => v * factor

/**
 * Per Signal K unit, the default first. The first four speeds, °C, m, ft and hPa have the same factors as the
 * phone app, so the watch shows the same number over the phone link and over BLE.
 */
const DEFS: UnitDef[] = [
  { key: 'kn', si: 'm/s', server: ['kn'], convert: times(1.943844), decimals: 1 },
  { key: 'km/h', si: 'm/s', server: ['km/h'], convert: times(3.6), decimals: 1 },
  { key: 'm/s', si: 'm/s', server: ['m/s'], convert: identity, decimals: 1 },
  { key: 'mph', si: 'm/s', server: ['mph'], convert: times(2.2369362920544), decimals: 1 },
  { key: 'Bf', si: 'm/s', server: ['Bf'], convert: (v) => Math.pow(Math.abs(v) / 0.836, 2 / 3), decimals: 0 },
  { key: '°C', si: 'K', server: ['C'], convert: (v) => v - 273.15, decimals: 1 },
  { key: '°F', si: 'K', server: ['F'], convert: (v) => ((v - 273.15) * 9) / 5 + 32, decimals: 0 },
  { key: 'm', si: 'm', server: ['m', 'meter'], convert: identity, decimals: 1 },
  { key: 'ft', si: 'm', server: ['foot', 'ft'], convert: times(3.2808399), decimals: 1 },
  { key: 'fm', si: 'm', server: ['fathom'], convert: times(0.546806649), decimals: 1 },
  { key: 'nm', si: 'm', server: ['naut-mile'], convert: times(1 / 1852), decimals: 1 },
  { key: 'km', si: 'm', server: ['kilometer'], convert: times(0.001), decimals: 1 },
  { key: 'mi', si: 'm', server: ['mile'], convert: times(1 / 1609.344), decimals: 1 },
  { key: 'hPa', si: 'Pa', server: ['hPa'], convert: times(0.01), decimals: 0 },
  { key: 'mbar', si: 'Pa', server: ['mbar'], convert: times(0.01), decimals: 0 },
  { key: 'inHg', si: 'Pa', server: ['inHg'], convert: times(0.00029529987601298), decimals: 2 },
  { key: 'mmHg', si: 'Pa', server: ['mmHg'], convert: times(0.0075006168507298), decimals: 0 },
  { key: 'bar', si: 'Pa', server: ['bar'], convert: times(0.00001), decimals: 2 },
  { key: 'psi', si: 'Pa', server: ['psi'], convert: times(0.0001450376807894691), decimals: 1 },
  { key: '%', si: 'ratio', server: ['percent'], convert: times(100), decimals: 0 },
  { key: 'V', si: 'V', server: ['V'], convert: identity, decimals: 1 },
  { key: 'A', si: 'A', server: ['A'], convert: identity, decimals: 1 },
  { key: 'W', si: 'W', server: ['watt', 'W'], convert: identity, decimals: 0 },
  { key: 'kW', si: 'W', server: ['kW'], convert: times(0.001), decimals: 1 },
  { key: 'hp', si: 'W', server: ['horsepower'], convert: times(0.0013410220888438), decimals: 1 },
  { key: 'Ah', si: 'C', server: ['Ah'], convert: times(1 / 3600), decimals: 0 },
  { key: 'Wh', si: 'J', server: ['Wh'], convert: times(1 / 3600), decimals: 0 },
  { key: 'kWh', si: 'J', server: ['kWh'], convert: times(1 / 3600000), decimals: 1 },
  { key: 'L', si: 'm3', server: ['liter'], convert: times(1000), decimals: 0 },
  { key: 'gal', si: 'm3', server: ['gallon'], convert: times(264.1720512415585), decimals: 0 },
  { key: 'gal UK', si: 'm3', server: ['gallon-imp'], convert: times(219.9692482990878), decimals: 0 },
  { key: 'm3', si: 'm3', server: ['m3'], convert: identity, decimals: 2 },
  { key: 'L/h', si: 'm3/s', server: ['L/h'], convert: times(3600000), decimals: 1 },
  { key: 'L/min', si: 'm3/s', server: ['L/min'], convert: times(60000), decimals: 1 },
  // The server's own factor for `gal/h` leaves out the 3600 seconds, so ours is used.
  { key: 'gal/h', si: 'm3/s', server: ['gal/h'], convert: times(264.1720512415585 * 3600), decimals: 1 },
  { key: 'galUK/h', si: 'm3/s', server: ['gal-imp/h'], convert: times(219.9692482990878 * 3600), decimals: 1 },
  { key: 'rpm', si: 'Hz', server: ['rpm'], convert: times(60), decimals: 0 },
  { key: 'Hz', si: 'Hz', server: ['hertz', 'Hz'], convert: identity, decimals: 1 },
  { key: '°/s', si: 'rad/s', server: ['deg/s'], convert: times(180 / Math.PI), decimals: 1 },
  { key: '°/min', si: 'rad/s', server: ['deg/min'], convert: times((180 / Math.PI) * 60), decimals: 0 },
  { key: 'h', si: 's', server: ['hour', 'HH.xx'], convert: times(1 / 3600), decimals: 1 },
  { key: 'min', si: 's', server: ['minute', 'MM.xx'], convert: times(1 / 60), decimals: 0 },
  { key: 's', si: 's', server: ['second', 's'], convert: identity, decimals: 0 },
  { key: 'days', si: 's', server: ['day', 'DD.xx'], convert: times(1 / 86400), decimals: 1 },
  { key: 'kg', si: 'kg', server: ['kilogram', 'kg'], convert: identity, decimals: 0 },
  { key: 'lb', si: 'kg', server: ['pound'], convert: times(2.2046226218487757), decimals: 0 }
]

/** Every value `unit` may have in the settings document. */
export const UNITS: readonly string[] = ['', AUTO, ...new Set(DEFS.map((d) => d.key))]

/** Longest unit text the watch has room for. */
export const UNIT_TEXT_MAX = 8

const find = (si: string | null, key: string) => DEFS.find((d) => d.si === si && d.key === key)

/** The units a value in [si] can be shown in, the default first; none when we know no unit for it. */
export function unitsFor(si: string | null | undefined): string[] {
  return DEFS.filter((d) => d.si === (si?.trim() || null)).map((d) => d.key)
}

/** The conversion from [si] to [unit], or null when the two don't go together (`V` to `kn`). Not for [AUTO]. */
export function conversionFor(si: string | null | undefined, unit: string): ((v: number) => number) | null {
  const from = si?.trim() || null
  if (unit === '') return from === 'rad' ? (v) => (v * 180.0) / Math.PI : identity
  return find(from, unit)?.convert ?? null
}

/** Decimals a value in [si] shown in [unit] starts with. */
export function decimalsFor(si: string | null, unit: string): number {
  return find(si, unit)?.decimals ?? 1
}

/** What [AUTO] means for one path. This is also what `GET /garmin-watch/units` answers per path. */
export interface AutoUnit {
  /** One of [UNITS], or null for a unit only the server knows, such as a custom one. */
  unit: string | null
  /** What the watch prints. */
  text: string
  /** With `unit` null: shown value = value × scale + offset. Null when the unit isn't that simple. */
  scale: number | null
  offset: number | null
  decimals: number
}

/** The parts of the server's `getDisplayUnits` answer used here. */
export interface DisplayUnits {
  targetUnit?: string
  symbol?: string
  displayFormat?: string
}

const known = (d: UnitDef): AutoUnit => ({ unit: d.key, text: d.key, scale: null, offset: null, decimals: d.decimals })
const NO_UNIT: AutoUnit = { unit: '', text: '', scale: null, offset: null, decimals: 1 }

/** Without the server's preferences: nautical units with metric depths and temperatures. */
export function defaultAutoUnit(si: string | null, path: string): AutoUnit {
  if (si === 'rad') return { ...NO_UNIT, decimals: 0 }
  const key = si === 'm' && /distance|^log$/i.test(path.split('.').pop() ?? '') ? 'nm' : unitsFor(si)[0]
  const def = key === undefined ? undefined : find(si, key)
  return def ? known(def) : NO_UNIT
}

/**
 * What the server's [display] units mean for a path in [si]. [convert] is the server's own conversion, used for a
 * unit we don't know. An angle is always in degrees. Falls back to [defaultAutoUnit].
 */
export function resolveAutoUnit(
  si: string | null,
  path: string,
  display: DisplayUnits | null | undefined,
  convert: (v: number) => number | null
): AutoUnit {
  const target = display?.targetUnit
  if (si === 'rad' || !target) return defaultAutoUnit(si, path)
  const def = DEFS.find((d) => d.si === si && d.server.includes(target))
  if (def) return known(def)
  const at = [0, 1, 2, 1000].map(convert)
  if (at[1] === null) return defaultAutoUnit(si, path)
  const [zero, one, two, thousand] = at
  let scale: number | null = null
  if (zero !== null && two !== null && thousand !== null) {
    const step = one! - zero
    const near = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b))
    if (near(two, zero + 2 * step) && near(thousand, zero + 1000 * step)) scale = (thousand - zero) / 1000
  }
  const decimals = /\.(0+)/.exec(display?.displayFormat ?? '')?.[1].length ?? 0
  return { unit: null, text: unitText(display?.symbol || target), scale, offset: scale === null ? null : zero, decimals: Math.min(2, decimals) }
}

/** [raw] as a unit the watch protocol takes: no separators, at most [UNIT_TEXT_MAX] characters. */
export function unitText(raw: string): string {
  return [...raw.replace(/[|,;@\u0000-\u001f\u007f]/g, ' ').trim()].slice(0, UNIT_TEXT_MAX).join('').trim()
}

/** [value] in [auto], or null when it can't be converted. */
export function convertAuto(si: string | null, auto: AutoUnit, value: number): number | null {
  if (auto.unit !== null) return conversionFor(si, auto.unit)?.(value) ?? null
  return auto.scale === null || auto.offset === null ? null : value * auto.scale + auto.offset
}
