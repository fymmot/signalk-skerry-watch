import { GlanceValue } from './format/glance'
import { STATUS_CONNECTED, encodeConfig, encodeGlance, encodeValues, parseWatchMessage } from './format/protocol'
import { ZoneLevel } from './format/zones'
import { EndReason, LastWatch } from './lastWatch'
import { Slot, WatchSettings, hasAnchorPage, hasCoursePage } from './settings/model'

/*
 * The conversation with the watches, whatever carries it. Over BLE, [WatchLink] is the GATT service.
 *
 *   - Nothing goes out before a watch's hello.
 *   - Every watch shows the same pages, so every message goes to all of them at once.
 *   - A hello gets the Config; so does every settings change while a watch is listening. A watch that already has
 *     it stays on the page it shows. A change of the server's units changes the Config, so it goes out again too.
 *   - With a course page, the Route follows the Config, and again whenever the route changes.
 *     The same goes for the Trail with an anchor page.
 *   - With values chosen for the glance, those follow the Config too, and again every [GLANCE_EVERY_MS]: the watch
 *     saves the latest when its app closes, which it does without a word beforehand.
 *   - Then Values on each [tick]: once a second, or twice with the plugin's fast updates. If the previous
 *     message is still going out, that tick is skipped: the latest values are always sent, nothing is queued.
 *   - A watch may ask for the history of a value it shows. The answer goes out as soon as it is there, to every
 *     watch: those that didn't ask ignore it.
 *   - While a watch records, Values carry the boat values for the recording. The other watches pass over them.
 *   - A bye, a disconnect or [SILENCE_MS] without a word from a watch ends its session, not the others'. A watch
 *     sends a heartbeat every 10 s and says hello again after 15 s without Values, so it comes back by itself.
 *   - At most [MAX_WATCHES]: a hello from one more is ignored.
 */

/** Most watches at a time. Each takes radio time from the sensor plugins that share the adapter. */
export const MAX_WATCHES = 4

export const SILENCE_MS = 30_000

/** How often the glance's values go out, in place of a tick's Values. The glance says how old they are. */
export const GLANCE_EVERY_MS = 10_000

export interface WatchLink {
  /** Sends [text] to every watch. False when the previous message hasn't gone out yet, or the send failed. */
  send(text: string): boolean
}

/** How late the watch's word may be: it sends a heartbeat every 10 s, checked once a second. */
export const LATE_MS = 13_000
export const VERY_LATE_MS = 20_000
/** How many of the latest gaps between messages count: about a minute's worth. */
const GAPS_KEPT = 6
/** How long a lost connection counts against a watch that came back. */
export const DROPS_KEPT_MS = 10 * 60_000

/** The history of a connection covers [DROPS_KEPT_MS] in this many equal parts. */
export const HISTORY_PARTS = 40

/**
 * How well the connection works, judged by how punctual the watch's heartbeats are and by lost connections. The
 * signal strength of a connection isn't to be had from BlueZ over D-Bus. `checking`: too early to tell.
 */
export type Quality = 'checking' | 'good' | 'fair' | 'weak'

export interface SessionInfo {
  device: string
  model: string
  /** The watch app's version, null from one that doesn't say. */
  appVersion: string | null
  since: number
}

export interface WatchHealth extends SessionInfo {
  lastHeard: number
  quality: Quality
  /** Times the connection was lost in the last [DROPS_KEPT_MS]. */
  drops: number
  /** The last [DROPS_KEPT_MS] in [HISTORY_PARTS], oldest first: 3 on time, 2 late, 1 very late, 0 not connected. */
  history: number[]
}

export interface SessionOptions {
  link: WatchLink
  /** The settings the watch should show: the stored ones, else default pages. */
  settings: () => WatchSettings
  /** The unit the watch prints for a slot. */
  unitText?: (slot: Slot) => string
  /** The text for every slot of [settings]. */
  values: (settings: WatchSettings) => string[]
  /** The boat's heading for the compass ring, sent after the last slot. Left out when not given. */
  heading?: (settings: WatchSettings) => string
  /** The AIS targets for the compass ring, sent after the heading. Left out when not given. */
  ais?: (settings: WatchSettings) => string
  /** The polar's target angle for the wind dial. Undefined when there is none. */
  targetAngle?: (settings: WatchSettings) => string | undefined
  /** The magnetic variation, for the watch's own compass and the route map. Undefined when there is none. */
  variation?: () => string | undefined
  /** How serious each slot's value is, one per slot. Nothing is marked when not given. */
  levels?: (settings: WatchSettings) => ZoneLevel[]
  /** The boat values for a recording, sent after everything else. Asked only while a watch records. */
  recorded?: (settings: WatchSettings) => string
  /** The values chosen for the watch's glance. Asked only when the settings choose some. */
  glance?: (settings: WatchSettings) => GlanceValue[]
  /** The course page's 11 entries. Asked only when the settings have a course page. */
  course?: () => string[]
  /** The Route message for the course page. Asked only when the settings have a course page. */
  route?: () => string
  /** The anchor page's 5 entries. Asked only when the settings have an anchor page. */
  anchor?: () => string[]
  /** The Trail message for the anchor page. Asked only when the settings have an anchor page. */
  trail?: () => string
  /** The History message for entry `entry` of Values over the last `hours`, null when that isn't something to ask for. */
  history?: (entry: number, hours: number) => Promise<string | null>
  now?: () => number
  log?: (msg: string) => void
  /** Called with the watches connected now when one joins or leaves. */
  onChange?: (watches: SessionInfo[]) => void
  /** Called when a watch's session starts (`ended` null) and when it ends. */
  onSeen?: (watch: LastWatch) => void
}

interface Active extends SessionInfo {
  lastHeard: number
  /** The latest times between two messages from the watch, once it has the Config. */
  gaps: number[]
  /** It has sent a heartbeat, so it had the Config. */
  settled: boolean
  /** It is recording, by its latest heartbeat. */
  recording: boolean
}

export class WatchSession {
  private readonly active = new Map<string, Active>()
  /** The Config text every watch has, or null when one still needs it. */
  private config: string | null = null
  /** The Route text every watch has, or null when one still needs it. */
  private route: string | null = null
  /** The Trail text every watch has, or null when one still needs it. */
  private trail: string | null = null
  /** When the glance's values last went out, or null when a watch still needs them. */
  private glanceAt: number | null = null
  private sentAt: number[] = []
  /** History being looked up, so that a second watch asking for the same waits for the same answer. */
  private readonly lookups = new Set<string>()
  /** History messages that could not go out yet. */
  private answers: string[] = []
  /** When each device's connection was lost, lately. Kept when its session ends: it may come back. */
  private readonly drops = new Map<string, number[]>()
  /** When each device was heard, lately. */
  private readonly heardAt = new Map<string, number[]>()
  private readonly now: () => number
  private readonly log: (msg: string) => void

  constructor(private readonly opts: SessionOptions) {
    this.now = opts.now ?? Date.now
    this.log = opts.log ?? (() => undefined)
  }

  /** The connected watches, in the order they joined. */
  get watches(): SessionInfo[] {
    return [...this.active.values()].map(({ device, model, appVersion, since }) => ({ device, model, appVersion, since }))
  }

  /** The connected watches and how well each connection works. */
  health(): WatchHealth[] {
    return [...this.active.values()].map(({ device, model, appVersion, since, lastHeard, gaps }) => {
      const drops = this.recentDrops(device).length
      const worst = Math.max(this.now() - lastHeard, ...gaps)
      let quality: Quality = 'good'
      if (worst > VERY_LATE_MS || drops > 1) quality = 'weak'
      else if (worst > LATE_MS || drops === 1) quality = 'fair'
      else if (gaps.length === 0) quality = 'checking'
      return { device, model, appVersion, since, lastHeard, quality, drops, history: this.history(device) }
    })
  }

  private history(device: string): number[] {
    const now = this.now()
    const heard = this.heardAt.get(device) ?? []
    const part = DROPS_KEPT_MS / HISTORY_PARTS
    return Array.from({ length: HISTORY_PARTS }, (_, i) => {
      const from = now - DROPS_KEPT_MS + i * part
      const to = from + part
      let level = heard.length > 0 && heard[0] <= to ? 3 : 0
      // The longest silence that reaches into this part decides.
      heard.forEach((at, j) => {
        const next = heard[j + 1] ?? now
        if (at >= to || next <= from) return
        const silence = next - at
        level = Math.min(level, silence > SILENCE_MS ? 0 : silence > VERY_LATE_MS ? 1 : silence > LATE_MS ? 2 : 3)
      })
      return level
    })
  }

  private remember(device: string): void {
    // One from before the period too: the silence after it reaches into the period.
    const heard = [...(this.heardAt.get(device) ?? []), this.now()]
    const first = heard.findIndex((t) => t > this.now() - DROPS_KEPT_MS)
    this.heardAt.set(device, heard.slice(Math.max(0, first - 1)))
  }

  private recentDrops(device: string): number[] {
    const kept = (this.drops.get(device) ?? []).filter((t) => t > this.now() - DROPS_KEPT_MS)
    if (kept.length) this.drops.set(device, kept)
    else this.drops.delete(device)
    return kept
  }

  private dropped(device: string): void {
    this.drops.set(device, [...this.recentDrops(device), this.now()])
  }

  private heard(watch: Active): void {
    if (watch.settled) watch.gaps = [...watch.gaps, this.now() - watch.lastHeard].slice(-GAPS_KEPT)
    watch.lastHeard = this.now()
    this.remember(watch.device)
  }

  /** Messages sent per second to each watch, over the last 10 s. */
  messagesPerSecond(): number {
    const cutoff = this.now() - 10_000
    this.sentAt = this.sentAt.filter((t) => t > cutoff)
    return this.sentAt.length / 10
  }

  /** A whole message from [device]. */
  receive(device: string, text: string): void {
    const message = parseWatchMessage(text)
    const watch = this.active.get(device)
    switch (message.kind) {
      case 'hello':
        if (watch) {
          this.heard(watch)
          // It had the Config and asks again: it went without Values for a while.
          if (watch.settled) this.dropped(device)
          watch.settled = false
          watch.model = message.deviceModel
          watch.appVersion = message.appVersion
        } else if (this.active.size >= MAX_WATCHES) {
          this.log(`Ignoring ${message.deviceModel} on ${device}: ${MAX_WATCHES} watches are connected`)
          return
        } else {
          const { deviceModel: model, appVersion } = message
          this.active.set(device, { device, model, appVersion, since: this.now(), lastHeard: this.now(), gaps: [], settled: false, recording: false })
          this.remember(device)
          this.opts.onSeen?.({ model, appVersion, seenAt: this.now(), ended: null })
          this.log(`Watch connected: ${message.deviceModel} (protocol ${message.protocolVersion})`)
          this.opts.onChange?.(this.watches)
        }
        // A watch says hello until it has a Config: it doesn't have ours.
        this.config = null
        this.sendConfigIfNeeded()
        return
      case 'heartbeat':
        if (watch) {
          this.heard(watch)
          watch.settled = true
          watch.recording = message.recording === true
        }
        return
      case 'history':
        if (watch) {
          this.heard(watch)
          void this.answerHistory(message.configId, message.entry, message.hours)
        }
        return
      case 'bye':
        this.leave(device, 'the watch app closed', 'closed')
        return
      case 'unknown':
        this.log(`Ignoring a message from the watch: ${JSON.stringify(text.slice(0, 40))}`)
        return
    }
  }

  private async answerHistory(configId: number, entry: number, hours: number): Promise<void> {
    // Not the pages we have: the watch is about to get a new Config.
    if (!this.opts.history || this.opts.settings().configId !== configId) return
    const key = `${configId}|${entry}|${hours}`
    if (this.lookups.has(key)) return
    this.lookups.add(key)
    try {
      const text = await this.opts.history(entry, hours)
      if (text === null || this.active.size === 0 || this.opts.settings().configId !== configId) return
      this.answers.push(text)
      this.sendAnswer()
    } catch (e) {
      this.log(`Could not get the history: ${(e as Error).message}`)
    } finally {
      this.lookups.delete(key)
    }
  }

  /** Sends the next History message. True when one went out. */
  private sendAnswer(): boolean {
    if (this.answers.length === 0 || !this.opts.link.send(this.answers[0])) return false
    this.answers.shift()
    this.sentAt.push(this.now())
    return true
  }

  /** The link to [device] is gone. */
  disconnected(device: string): void {
    this.leave(device, 'the watch disconnected', 'lost')
  }

  /** The settings changed: the watches get the new Config now rather than on the next tick. */
  settingsChanged(): void {
    this.sendConfigIfNeeded()
  }

  /** Once a second. */
  tick(): void {
    for (const watch of [...this.active.values()]) {
      if (this.now() - watch.lastHeard > SILENCE_MS) {
        this.leave(watch.device, `nothing heard from the watch for ${SILENCE_MS / 1000} s`, 'lost', watch.lastHeard)
      }
    }
    const settings = this.sendConfigIfNeeded()
    if (!settings || this.config === null) return
    if (this.sendAnswer()) return
    if (settings.glance?.length && this.opts.glance && (this.glanceAt === null || this.now() - this.glanceAt >= GLANCE_EVERY_MS)) {
      if (this.opts.link.send(encodeGlance(settings.configId, this.opts.glance(settings)))) {
        this.glanceAt = this.now()
        this.sentAt.push(this.now())
      }
      return
    }
    const course = hasCoursePage(settings) && this.opts.course && this.opts.route ? this.opts.course() : undefined
    if (course !== undefined) {
      // One message a tick: a new Route goes out in place of this tick's Values.
      const route = this.opts.route!()
      if (this.route !== route) {
        if (this.opts.link.send(route)) {
          this.route = route
          this.sentAt.push(this.now())
        }
        return
      }
    }
    const anchor = hasAnchorPage(settings) && this.opts.anchor && this.opts.trail ? this.opts.anchor() : undefined
    if (anchor !== undefined) {
      const trail = this.opts.trail!()
      if (this.trail !== trail) {
        if (this.opts.link.send(trail)) {
          this.trail = trail
          this.sentAt.push(this.now())
        }
        return
      }
    }
    let text: string
    try {
      text = encodeValues(
        settings,
        STATUS_CONNECTED,
        this.opts.values(settings),
        this.opts.heading?.(settings),
        course,
        this.opts.ais?.(settings),
        this.opts.targetAngle?.(settings),
        this.opts.variation?.(),
        anchor,
        this.opts.levels?.(settings),
        [...this.active.values()].some((watch) => watch.recording) ? this.opts.recorded?.(settings) : undefined
      )
    } catch (e) {
      this.log(`Could not build the values: ${(e as Error).message}`)
      return
    }
    if (this.opts.link.send(text)) this.sentAt.push(this.now())
  }

  /** Ends every watch's session, if any. */
  end(reason: string, ended: EndReason): void {
    if (this.active.size === 0) return
    this.log(`Watch sessions ended: ${reason}`)
    for (const { device, model, appVersion } of this.active.values()) {
      if (ended === 'lost') this.dropped(device)
      this.opts.onSeen?.({ model, appVersion, seenAt: this.now(), ended })
    }
    this.active.clear()
    this.opts.onChange?.([])
  }

  /** Ends the session with [device], if there is one. The other watches go on. */
  private leave(device: string, reason: string, ended: EndReason, seenAt = this.now()): void {
    const watch = this.active.get(device)
    if (!watch) return
    this.log(`Watch session ended (${watch.model}): ${reason}`)
    this.active.delete(device)
    if (ended === 'lost') this.dropped(device)
    this.opts.onSeen?.({ model: watch.model, appVersion: watch.appVersion, seenAt, ended })
    this.opts.onChange?.(this.watches)
  }

  /** Sends the Config if a watch doesn't have the current one. Returns the current settings, null without a watch. */
  private sendConfigIfNeeded(): WatchSettings | null {
    if (this.active.size === 0) return null
    const settings = this.opts.settings()
    const config = encodeConfig(settings, this.opts.unitText)
    if (this.config !== config) {
      if (this.opts.link.send(config)) {
        this.config = config
        // Answers were for the pages before.
        this.answers = []
        // The glance's values, the Route and the Trail follow every Config.
        this.glanceAt = null
        this.route = null
        this.trail = null
        this.sentAt.push(this.now())
      } else {
        // Try again on the next tick; meanwhile no Values for a Config a watch doesn't have.
        this.config = null
      }
    }
    return settings
  }
}
