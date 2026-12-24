import { formatSlot, normalizeSignedDegrees, resolveSourceUnit, roundForWatch } from './format/formatter'
import { GlanceValue, glanceValue } from './format/glance'
import { recordedEntry } from './format/recorded'
import { AUTO, AutoUnit, conversionFor, convertAuto, resolveAutoUnit } from './format/units'
import { Zone, ZoneLevel, zoneLevel } from './format/zones'
import { NO_VALUE, Slot, WatchSettings, allSlots, hasDialPage, maxAgeFor } from './settings/model'
import { App, Delta } from './types'

/*
 * The latest value of every path the watch shows, and when the plugin received it.
 *
 * Age is measured from when the plugin received a value, not from the source's timestamp, whose
 * clock may be wrong. One exception: when a subscription starts, the server first replays the last value it holds,
 * which may be hours old. Those replayed values take their age from their own timestamp (never from the future),
 * so a sensor that went quiet before the plugin started shows `—` rather than a fresh-looking old value.
 */

/** The heading the watch's compass ring shows, whatever the pages hold. */
export const HEADING_PATH = 'navigation.headingMagnetic'

/** Stands in for [HEADING_PATH] on a boat that only has a true heading, such as from a satellite compass. */
export const TRUE_HEADING_PATH = 'navigation.headingTrue'

/** The angle between the two norths, radians, east positive. Changes slowly and is often sent rarely: never stale. */
export const VARIATION_PATH = 'navigation.magneticVariation'

/** The active polar's best true wind angle, beating or running, in this wind, for the lines on the wind dial. */
export const TARGET_ANGLE_PATH = 'performance.targetAngle'

export interface Reading {
  value: unknown
  /** Milliseconds since the epoch. */
  receivedAt: number
}

export class ValueCache {
  private readings = new Map<string, Reading>()
  private unsubscribes: Array<() => void> = []
  /** Slot path → the parent path it can also arrive under, inside an object value. */
  private parents = new Map<string, string>()
  private paths: string[] = []
  private replaying = false
  /** Called with every number that arrives, not with the ones the server replays. */
  onNumber?: (path: string, value: number, at: number) => void

  constructor(
    private readonly app: App,
    private readonly now: () => number = Date.now
  ) {}

  /** Follows exactly [paths] from now on. Readings for paths still followed are kept. */
  follow(paths: string[]): void {
    const wanted = [...new Set(paths.filter((p) => p.length > 0))].sort()
    if (wanted.length === this.paths.length && wanted.every((p, i) => p === this.paths[i])) return
    this.unsubscribe()
    this.paths = wanted
    for (const key of [...this.readings.keys()]) if (!wanted.includes(key)) this.readings.delete(key)
    this.parents = new Map(wanted.filter((p) => p.includes('.')).map((p) => [p, p.slice(0, p.lastIndexOf('.'))]))
    if (wanted.length === 0) return

    const manager = this.app.subscriptionmanager
    if (!manager) {
      this.app.error('The server has no subscription manager: the watch gets no values')
      return
    }
    const subscribePaths = [...new Set([...wanted, ...this.parents.values()])]
    this.replaying = true
    try {
      manager.subscribe(
        { context: 'vessels.self', subscribe: subscribePaths.map((path) => ({ path, policy: 'instant' as const })) },
        this.unsubscribes,
        (err) => this.app.error(`Subscription problem: ${String(err)}`),
        (delta) => this.receive(delta)
      )
    } finally {
      this.replaying = false
    }
  }

  get(path: string): Reading | undefined {
    return this.readings.get(path)
  }

  /** The path's SI unit: the server's metadata, else a guess from the path's name. */
  unitOf(path: string): string | null {
    return resolveSourceUnit(this.metaOf(path)?.units, path)
  }

  private metaOf(path: string): { units?: string; timeout?: number; zones?: Zone[] | null } | undefined {
    try {
      return this.app.getMetadata?.(`vessels.self.${path}`)
    } catch {
      return undefined
    }
  }

  /** Whether the server has unit preferences plugins can ask for. */
  get followsServer(): boolean {
    return typeof this.app.getDisplayUnits === 'function'
  }

  /** What `auto` means for [path] now: the server's unit preferences, else the defaults. */
  autoUnit(path: string): AutoUnit {
    let display
    try {
      display = this.app.getDisplayUnits?.(path)
    } catch {
      display = undefined
    }
    return resolveAutoUnit(this.unitOf(path), path, display, (v) => this.serverConvert(path, v))
  }

  /** The unit the watch prints for [slot]. */
  unitText(slot: Slot): string {
    return slot.unit === AUTO ? this.autoUnit(slot.path).text : slot.unit
  }

  private serverConvert(path: string, value: number): number | null {
    try {
      const converted = this.app.convertToDisplayUnits?.(path, value)?.value
      return typeof converted === 'number' ? converted : null
    } catch {
      return null
    }
  }

  private convertAuto(path: string, value: number): number | null {
    const auto = this.autoUnit(path)
    // A unit only the server knows, whether or not it is a plain scale.
    return auto.unit === null ? this.serverConvert(path, value) : convertAuto(this.unitOf(path), auto, value)
  }

  /** [value], in the path's own unit, as the number the watch would show for [slot]. */
  convert(slot: Slot, value: number): number | null {
    if (slot.unit === AUTO) return this.convertAuto(slot.path, value)
    return conversionFor(this.unitOf(slot.path), slot.unit)?.(value) ?? null
  }

  /** The number [slot] shows now, in the path's own unit, or undefined when there is none or it is too old. */
  current(slot: Slot, settings: WatchSettings): number | undefined {
    return this.fresh(slot.path, settings, this.metaOf(slot.path)?.timeout)
  }

  /** The text for every slot of [settings], in the order the Values message lists them. */
  format(settings: WatchSettings): string[] {
    const now = this.now()
    return allSlots(settings).map((slot) => this.text(slot, settings, now))
  }

  /**
   * How serious the value of every slot is by its path's zones, in the same order as [format]. Doesn't look at the
   * value's age: a slot whose text is `—` gets no mark whatever its level (see `encodeValues`).
   */
  levels(settings: WatchSettings): ZoneLevel[] {
    return allSlots(settings).map(({ path }) => zoneLevel(this.readings.get(path)?.value, this.metaOf(path)?.zones))
  }

  private text(slot: Slot, settings: WatchSettings, now: number): string {
    const reading = this.readings.get(slot.path)
    const value = typeof reading?.value === 'number' ? reading.value : null
    const age = reading ? Math.max(0, now - reading.receivedAt) / 1000 : 0
    const { units, timeout } = this.metaOf(slot.path) ?? {}
    return formatSlot(slot, value, resolveSourceUnit(units, slot.path), age, settings.maxAgeSeconds, (v) => this.convertAuto(slot.path, v), timeout)
  }

  /** The values [settings] choose for the glance, as the watch draws them. Empty when they choose none. */
  glance(settings: WatchSettings): GlanceValue[] {
    const now = this.now()
    return (settings.glance ?? []).map((slot) => glanceValue(slot, this.text(slot, settings, now), this.unitText(slot), this.unitOf(slot.path)))
  }

  /**
   * The boat's magnetic heading for the watch's compass ring: whole degrees, `0` to `359`, or `—` when there is
   * none or it is older than its maximum age. Without one it comes from the true heading and the variation; with no
   * variation either, the true heading goes out as it is, and the watch, told of no variation, takes it as true.
   * Only there while the paths are followed.
   */
  heading(settings: WatchSettings): string {
    const magnetic = this.fresh(HEADING_PATH, settings)
    const north = magnetic === undefined ? this.fresh(TRUE_HEADING_PATH, settings) : undefined
    const radians = magnetic ?? (north === undefined ? undefined : north - (this.variationRadians() ?? 0))
    if (radians === undefined) return NO_VALUE
    const degrees = Math.round((radians * 180) / Math.PI)
    return (((degrees % 360) + 360) % 360).toString()
  }

  /**
   * The magnetic variation for the watch: whole degrees, east positive. Its compass and its map have true north, the
   * heading and the AIS bearings it gets are magnetic. Undefined when the server has none.
   */
  variation(): string | undefined {
    const radians = this.variationRadians()
    return radians === undefined ? undefined : roundForWatch((radians * 180) / Math.PI, 0)
  }

  private variationRadians(): number | undefined {
    const value = this.readings.get(VARIATION_PATH)?.value
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined
  }

  /** The number on [path], undefined when there is none or it is older than its maximum age. */
  private fresh(path: string, settings: WatchSettings, timeout?: number): number | undefined {
    const reading = this.readings.get(path)
    if (typeof reading?.value !== 'number' || !Number.isFinite(reading.value)) return undefined
    return (this.now() - reading.receivedAt) / 1000 <= maxAgeFor(settings.maxAgeSeconds, path, timeout) ? reading.value : undefined
  }

  /** The boat values for a recording on the watch (see `recordedEntry`). Only there while the paths are followed. */
  recorded(settings: WatchSettings): string {
    return recordedEntry({
      has: (path) => typeof this.readings.get(path)?.value === 'number',
      current: (path) => this.fresh(path, settings, this.metaOf(path)?.timeout),
      unit: (path) => this.autoUnit(path).unit
    })
  }

  /**
   * The polar's target angle for the wind dial: whole degrees off the bow, `1` to `179`, the same for both tacks.
   * Undefined without a dial page, or when there is no target or it is older than its maximum age. Only there while
   * [TARGET_ANGLE_PATH] is followed.
   */
  targetAngle(settings: WatchSettings): string | undefined {
    const reading = this.readings.get(TARGET_ANGLE_PATH)
    if (!hasDialPage(settings) || typeof reading?.value !== 'number' || !Number.isFinite(reading.value)) return undefined
    if ((this.now() - reading.receivedAt) / 1000 > maxAgeFor(settings.maxAgeSeconds, TARGET_ANGLE_PATH)) return undefined
    // Signed by tack from some sources, not from others.
    const degrees = Math.round(Math.abs(normalizeSignedDegrees((reading.value * 180) / Math.PI)))
    return degrees >= 1 && degrees <= 179 ? degrees.toString() : undefined
  }

  stop(): void {
    this.unsubscribe()
    this.paths = []
    this.readings.clear()
  }

  private unsubscribe(): void {
    for (const u of this.unsubscribes.splice(0)) {
      try {
        u()
      } catch {
        // The server's unsubscribe can throw once it is shutting down; nothing to do then.
      }
    }
  }

  private store(path: string, value: unknown, receivedAt: number): void {
    this.readings.set(path, { value, receivedAt })
    if (typeof value === 'number' && !this.replaying) this.onNumber?.(path, value, receivedAt)
  }

  private receive(delta: Delta): void {
    const now = this.now()
    for (const update of delta.updates ?? []) {
      const receivedAt = this.replaying ? replayedAt(update.timestamp, now) : now
      for (const { path, value } of update.values ?? []) {
        if (this.paths.includes(path)) {
          this.store(path, value, receivedAt)
        }
        // A value that arrives inside its parent's object, such as `navigation.attitude` = {roll, pitch, yaw}.
        if (value && typeof value === 'object') {
          for (const [slotPath, parent] of this.parents) {
            if (parent !== path) continue
            const leaf = slotPath.slice(parent.length + 1)
            if (leaf in (value as Record<string, unknown>)) {
              this.store(slotPath, (value as Record<string, unknown>)[leaf], receivedAt)
            }
          }
        }
      }
    }
  }
}

/** When a value the server replayed was measured: its own timestamp, never from the future. */
export function replayedAt(timestamp: string | undefined, now: number): number {
  const t = timestamp ? Date.parse(timestamp) : NaN
  return Number.isFinite(t) ? Math.min(t, now) : now
}
