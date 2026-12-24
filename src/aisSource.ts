import { AIS_MAX_AGE_MS, AisTarget, Position, aisEntry } from './format/ais'
import { WatchSettings, maxAgeFor } from './settings/model'
import { App, Delta } from './types'
import { Reading, VARIATION_PATH, replayedAt } from './values'

/*
 * The other vessels, for the dots on the watch's compass ring: their positions from the server, and what its CPA plugin
 * says about each. Followed only while a watch is connected and the settings show targets.
 */

const POSITION_PATH = 'navigation.position'

/** The boat's own paths the bearings need. */
export const AIS_OWN_PATHS: string[] = [POSITION_PATH, VARIATION_PATH]

/**
 * Where signalk-ais-target-prioritizer puts an object with `collisionAlarmState` (`danger`, `warning` or null) for each
 * target. The second is the name the phone app reads, in case another CPA plugin uses it.
 */
const CPA_PATHS = ['navigation.closestApproach', 'navigation.closestApproachObject']

interface Vessel {
  position?: { value: Position; at: number }
  alarm?: { state: string | null; at: number }
}

export function asPosition(value: unknown): Position | null {
  const { latitude, longitude } = (value && typeof value === 'object' ? value : {}) as Partial<Position>
  return typeof latitude === 'number' && typeof longitude === 'number' && Number.isFinite(latitude) && Number.isFinite(longitude)
    ? { latitude, longitude }
    : null
}

export class AisSource {
  private readonly vessels = new Map<string, Vessel>()
  private unsubscribes: Array<() => void> = []
  private following = false
  private replaying = false

  /** [reading]: the latest value of one of the boat's own [AIS_OWN_PATHS]. */
  constructor(
    private readonly app: App,
    private readonly reading: (path: string) => Reading | undefined,
    private readonly now: () => number = Date.now
  ) {}

  /** Starts or stops following the other vessels. The server first sends what it holds about each. */
  follow(on: boolean): void {
    if (on === this.following) return
    if (!on) {
      this.stop()
      return
    }
    const manager = this.app.subscriptionmanager
    if (!manager) return
    this.following = true
    this.replaying = true
    try {
      // No `minPeriod`: the server counts it per path, not per vessel, so most vessels' positions would be dropped.
      manager.subscribe(
        { context: 'vessels.*', subscribe: [POSITION_PATH, ...CPA_PATHS].map((path) => ({ path, policy: 'instant' as const })) },
        this.unsubscribes,
        (err) => this.app.error(`Subscription problem: ${String(err)}`),
        (delta) => this.receive(delta)
      )
    } finally {
      this.replaying = false
    }
  }

  /** The Values entry after the heading: see [aisEntry]. `—` while the boat's own position is missing or too old. */
  entry(settings: WatchSettings): string {
    const now = this.now()
    const own = this.reading(POSITION_PATH)
    const fresh = own !== undefined && now - own.receivedAt <= maxAgeFor(settings.maxAgeSeconds, POSITION_PATH) * 1000
    const variation = this.reading(VARIATION_PATH)?.value
    return aisEntry(
      fresh ? asPosition(own.value) : null,
      typeof variation === 'number' && Number.isFinite(variation) ? variation : null,
      this.targets(now),
      settings.ais
    )
  }

  /** The vessels heard from lately. Forgets the others. */
  private targets(now: number): AisTarget[] {
    const targets: AisTarget[] = []
    const recent = (at: number | undefined) => at !== undefined && now - at <= AIS_MAX_AGE_MS
    for (const [context, { position, alarm }] of this.vessels) {
      // Age goes by the position: the CPA plugin keeps sending its verdict for half an hour after a vessel went quiet.
      if (position && recent(position.at)) {
        targets.push({ position: position.value, alarmState: alarm && recent(alarm.at) ? alarm.state : null })
      } else if (!recent(alarm?.at)) {
        this.vessels.delete(context)
      }
    }
    return targets
  }

  private stop(): void {
    this.following = false
    for (const u of this.unsubscribes.splice(0)) {
      try {
        u()
      } catch {
        // The server's unsubscribe can throw once it is shutting down; nothing to do then.
      }
    }
    this.vessels.clear()
  }

  private receive(delta: Delta): void {
    const context = delta.context
    if (!context || context === 'vessels.self' || context === `vessels.${this.app.selfId}`) return
    const now = this.now()
    for (const update of delta.updates ?? []) {
      const at = this.replaying ? replayedAt(update.timestamp, now) : now
      for (const { path, value } of update.values ?? []) {
        const vessel = this.vessels.get(context) ?? {}
        if (path === POSITION_PATH) {
          const position = asPosition(value)
          if (!position) continue
          vessel.position = { value: position, at }
        } else if (CPA_PATHS.includes(path)) {
          const state = (value as { collisionAlarmState?: unknown } | null)?.collisionAlarmState
          vessel.alarm = { state: typeof state === 'string' ? state : null, at }
        } else {
          continue
        }
        this.vessels.set(context, vessel)
      }
    }
  }
}
