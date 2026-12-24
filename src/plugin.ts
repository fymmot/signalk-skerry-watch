import { SETTINGS_PUT_CONTEXT, SETTINGS_PUT_PATH, SETTINGS_ROUTE, STATUS_ROUTE, UNITS_ROUTE, AutoUnits, WatchStatus, handleSettingsPut, serveSettings } from './api'
import { AIS_OWN_PATHS, AisSource } from './aisSource'
import { ANCHOR_PATHS, ANCHOR_UNIT_PATH, AnchorSource } from './anchorSource'
import { BleServer, BleState } from './ble/bluez'
import { COURSE_PATHS, COURSE_DISTANCE_PATH, CourseSource } from './courseSource'
import { ANCHOR_ENTRY_COUNT } from './format/anchor'
import { COURSE_ENTRY_COUNT } from './format/course'
import { roundForWatch } from './format/formatter'
import { encodeHistory } from './format/protocol'
import { RECORDED_PATHS } from './format/recorded'
import { HISTORY_HOURS, HISTORY_POINTS, MemoryHistory, buildGraph, historyRange, mergeParts, storedParts } from './history'
import { LastWatchStore } from './lastWatch'
import { MAX_WATCHES, WatchSession } from './session'
import { defaultSettings } from './settings/defaults'
import { DEFAULT_AIS, WatchSettings, allSlots, followedSlots, hasAnchorPage, hasCoursePage, hasDialPage, slotAtEntry } from './settings/model'
import { SettingsStore } from './settings/store'
import { openApi, packageVersion } from './openapi'
import { recordedTrack } from './track'
import { App, Plugin } from './types'
import { HEADING_PATH, TARGET_ANGLE_PATH, TRUE_HEADING_PATH, VARIATION_PATH, ValueCache } from './values'

/** The plugin id. Clients look for exactly this in the server's feature list. */
/** Not the npm package's name: clients look for this one in the server's feature list, and the settings are saved under it. */
export const PLUGIN_ID = 'signalk-garmin-watch'

export interface PluginOptions {
  /** Serve the watch over Bluetooth LE. */
  bluetooth: boolean
  /** The BlueZ adapter, `hci0` for the Pi's own Bluetooth, `hci1` for a USB dongle. */
  adapter: string
  /** The name the watch looks for. Empty: the vessel's name. */
  advertisedName: string
  /** Send Values twice a second instead of once: quicker to show a gust, at some cost in watch battery and airtime. */
  fastUpdates: boolean
  /** The time zone the course page's arrival time is shown in, an IANA name. Empty: the server's own. */
  timeZone: string
}

export const DEFAULT_OPTIONS: PluginOptions = { bluetooth: true, adapter: 'hci0', advertisedName: '', fastUpdates: false, timeZone: '' }

/** [zone] when the runtime knows it as a time zone, else empty. */
function validTimeZone(zone: unknown): string {
  if (typeof zone !== 'string' || zone.trim() === '') return ''
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone.trim() })
    return zone.trim()
  } catch {
    return ''
  }
}

/** How often Values go to the watch, in ms. */
export function sendIntervalMs(options: PluginOptions): number {
  return options.fastUpdates ? 500 : 1000
}

/** How often the last-seen time is saved while a watch is connected, in ms: a power cut then loses little. */
const SAVE_SEEN_EVERY_MS = 10 * 60_000

/** How often the admin UI's status line is refreshed while a watch is connected, in ms. */
const STATUS_EVERY_MS = 5000

/**
 * The name's limit in bytes of UTF-8. The watch reads it from the boat-name characteristic in one read, as
 * Connect IQ has no long reads (a read's value is at most 22 bytes); BlueZ also puts it in the scan response,
 * which has room for 29.
 */
export const MAX_NAME_BYTES = 20
const FALLBACK_NAME = 'Signal K'

export function readOptions(raw: unknown): PluginOptions {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<PluginOptions>
  return {
    bluetooth: typeof o.bluetooth === 'boolean' ? o.bluetooth : DEFAULT_OPTIONS.bluetooth,
    adapter: typeof o.adapter === 'string' && /^hci\d+$/.test(o.adapter.trim()) ? o.adapter.trim() : DEFAULT_OPTIONS.adapter,
    advertisedName: typeof o.advertisedName === 'string' ? o.advertisedName.trim() : '',
    fastUpdates: typeof o.fastUpdates === 'boolean' ? o.fastUpdates : DEFAULT_OPTIONS.fastUpdates,
    timeZone: validTimeZone(o.timeZone)
  }
}

/** The advertised name: the plugin's setting, else the vessel's name, cut to [MAX_NAME_BYTES] on a character. */
export function advertisedName(app: App, options: PluginOptions): string {
  let name = options.advertisedName
  if (!name) {
    let vessel: unknown
    try {
      vessel = app.getSelfPath('name')
    } catch {
      vessel = undefined
    }
    if (vessel && typeof vessel === 'object' && 'value' in vessel) vessel = (vessel as { value: unknown }).value
    name = typeof vessel === 'string' ? vessel.trim() : ''
  }
  let cut = ''
  for (const char of name || FALLBACK_NAME) {
    if (Buffer.byteLength(cut + char, 'utf8') > MAX_NAME_BYTES) break
    cut += char
  }
  return cut.trimEnd()
}

/** Everything that runs between start and stop. */
class Running {
  readonly store: SettingsStore
  private readonly lastWatch: LastWatchStore
  private readonly version = packageVersion()
  private readonly values: ValueCache
  private readonly memory = new MemoryHistory()
  private readonly course: CourseSource
  private readonly anchor: AnchorSource
  private readonly ais: AisSource
  private readonly session: WatchSession | null = null
  private readonly ble: BleServer | null = null
  private defaults: WatchSettings | null = null
  private timer: NodeJS.Timeout | null = null
  private bleState: BleState = { kind: 'stopped' }
  private lastStatus = ''
  private tickCount = 0
  private watchCount = 0

  private stopped = false
  /** The paths a watch can ask the history of. */
  private graphPaths = new Set<string>()

  /** [previousStop]: Bluetooth starts once the previous run has let go of BlueZ. */
  constructor(
    private readonly app: App,
    private readonly options: PluginOptions,
    previousStop: Promise<void> = Promise.resolve()
  ) {
    this.store = new SettingsStore(app.getDataDirPath(), (msg) => app.error(msg))
    this.store.load()
    this.lastWatch = new LastWatchStore(app.getDataDirPath(), (msg) => app.debug(msg))
    this.lastWatch.load()
    this.values = new ValueCache(app)
    this.values.onNumber = (path, value, at) => {
      if (this.graphPaths.has(path)) this.memory.add(path, value, at)
    }
    this.course = new CourseSource(app, (path) => this.values.get(path), options.timeZone, undefined, () => this.values.autoUnit(COURSE_DISTANCE_PATH))
    this.anchor = new AnchorSource(
      (path) => this.values.get(path),
      () => this.values.autoUnit(ANCHOR_UNIT_PATH),
      () => recordedTrack(app, Date.now())
    )
    this.ais = new AisSource(app, (path) => this.values.get(path))
    this.values.follow(this.followedPaths())
    this.store.onChange(() => {
      this.values.follow(this.followedPaths())
      this.followAis()
      this.session?.settingsChanged()
    })

    if (options.bluetooth) {
      const name = advertisedName(app, options)
      this.ble = new BleServer({
        adapter: options.adapter,
        name,
        log: (msg) => app.debug(msg),
        onMessage: (device, text) => this.session?.receive(device, text),
        onDisconnect: (device) => {
          if (device === null) this.session?.end('no watch listens any more', 'lost')
          else this.session?.disconnected(device)
        },
        onState: (state) => {
          this.bleState = state
          this.showStatus()
        }
      })
      const ble = this.ble
      this.session = new WatchSession({
        link: ble,
        settings: () => this.settings(),
        unitText: (slot) => this.values.unitText(slot),
        values: (settings) => this.values.format(settings),
        heading: (settings) => this.values.heading(settings),
        ais: (settings) => this.ais.entry(settings),
        targetAngle: (settings) => this.values.targetAngle(settings),
        variation: () => this.values.variation(),
        levels: (settings) => this.values.levels(settings),
        recorded: (settings) => this.values.recorded(settings),
        glance: (settings) => this.values.glance(settings),
        course: () => this.course.entries(),
        route: () => this.course.routeMessage(),
        anchor: () => this.anchor.entries(),
        trail: () => this.anchor.trailMessage(),
        history: (entry, hours) => this.history(entry, hours),
        log: (msg) => app.debug(msg),
        onSeen: (watch) => this.lastWatch.save(watch),
        onChange: (watches) => {
          const first = this.watchCount === 0 && watches.length > 0
          this.watchCount = watches.length
          if (first && !this.store.get()) {
            // Default pages follow what the server has now, and stay the same while watches show them.
            this.defaults = null
            this.values.follow(this.followedPaths())
          }
          this.followAis()
          void ble.setAdvertising(watches.length < MAX_WATCHES, true)
          this.showStatus()
        }
      })
      void previousStop.then(() => (this.stopped ? undefined : ble.start()))
      this.timer = setInterval(() => this.tick(), sendIntervalMs(options))
      this.timer.unref?.()
    }
    this.showStatus()
  }

  /** The stored settings, else default pages from the server's paths. */
  settings(): WatchSettings {
    const stored = this.store.get()
    if (stored) return stored
    if (!this.defaults) {
      this.defaults = defaultSettings(new Set(this.availablePaths()))
    }
    return this.defaults
  }

  /** The History message for a tap on a value, null when the watch asks for something it can't show. */
  private async history(entry: number, hours: number): Promise<string | null> {
    const settings = this.settings()
    const slot = slotAtEntry(settings, entry, { course: COURSE_ENTRY_COUNT, anchor: ANCHOR_ENTRY_COUNT })
    if (!slot || !HISTORY_HOURS.includes(hours)) return null
    const kind = slot.path.startsWith('environment.depth.') ? 1 : 0
    // An angle jumps between 359° and 0°, which a graph would draw as a fall.
    if (slot.format !== 'number' || this.values.unitOf(slot.path) === 'rad') return encodeHistory(settings.configId, entry, hours, kind, null)
    const now = Date.now()
    const { from, partMs } = historyRange(hours, now)
    const stored = await storedParts(this.app, slot.path, from, partMs, now)
    const parts = mergeParts(stored, this.memory.parts(slot.path, from, partMs))
    const current = this.values.current(slot, settings)
    // A value that seldom changes may have nothing in the newest part yet.
    if (current !== undefined) parts[HISTORY_POINTS - 1] ??= { average: current, min: current, max: current }
    const graph = buildGraph(parts, from, partMs, now, (v) => this.values.convert(slot, v), (v) => roundForWatch(v, slot.decimals))
    return encodeHistory(settings.configId, entry, hours, kind, graph)
  }

  /** What `auto` means for every value the boat has, the pages or the glance show, or the course page needs. */
  autoUnits(): AutoUnits {
    const paths = new Set([...this.availablePaths(), ...followedSlots(this.settings()).map((slot) => slot.path), COURSE_DISTANCE_PATH])
    const units: AutoUnits['units'] = {}
    for (const path of paths) if (path) units[path] = this.values.autoUnit(path)
    return { followsServer: this.values.followsServer, units }
  }

  private availablePaths(): string[] {
    try {
      return this.app.streambundle?.getAvailablePaths?.() ?? []
    } catch {
      return []
    }
  }

  stop(): Promise<void> {
    this.stopped = true
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    this.session?.end('the plugin stopped', 'stopped')
    this.values.stop()
    this.ais.follow(false)
    return this.ble ? this.ble.stop() : Promise.resolve()
  }

  private followedPaths(): string[] {
    const settings = this.settings()
    this.graphPaths = new Set(allSlots(settings).filter((slot) => slot.format === 'number').map((slot) => slot.path))
    this.memory.keep([...this.graphPaths])
    return [
      ...followedSlots(settings).map((slot) => slot.path),
      HEADING_PATH,
      TRUE_HEADING_PATH,
      VARIATION_PATH,
      ...RECORDED_PATHS,
      ...(this.showsAis() ? AIS_OWN_PATHS : []),
      ...(hasDialPage(settings) ? [TARGET_ANGLE_PATH] : []),
      ...(hasCoursePage(settings) ? COURSE_PATHS : []),
      ...(hasAnchorPage(settings) ? ANCHOR_PATHS : [])
    ]
  }

  private showsAis(): boolean {
    return (this.settings().ais ?? DEFAULT_AIS).show !== 'off'
  }

  /** Other vessels can be many, so they are followed only while a watch shows them. */
  private followAis(): void {
    this.ais.follow(this.watchCount > 0 && this.showsAis())
  }

  private tick(): void {
    if (this.session?.watches.length && hasCoursePage(this.settings())) this.course.refresh()
    if (this.session?.watches.length && hasAnchorPage(this.settings())) this.anchor.refresh()
    this.session?.tick()
    const last = this.lastWatch.get()
    if (last && this.watchCount > 0 && Date.now() - last.seenAt > SAVE_SEEN_EVERY_MS) {
      const [{ model, appVersion, lastHeard }] = this.session!.health()
      this.lastWatch.save({ model, appVersion, seenAt: lastHeard, ended: null })
    }
    // Messages per second change slowly; every 5 s is enough for the admin UI.
    if (++this.tickCount % (STATUS_EVERY_MS / sendIntervalMs(this.options)) === 0) this.showStatus()
  }

  /** What the web app shows about the watches connected over Bluetooth. */
  watchStatus(): WatchStatus {
    const watches = this.session?.health() ?? []
    const models = watches.map((w) => w.model)
    const ble = this.bleState
    let state: WatchStatus['state']
    if (!this.options.bluetooth) state = 'off'
    else if (watches.length > 0) state = 'connected'
    else if (ble.kind === 'failed') state = 'failed'
    else state = ble.kind === 'ready' && ble.advertising ? 'waiting' : 'starting'
    return {
      bluetooth: this.options.bluetooth,
      connected: models.length > 0,
      model: models[0] ?? null,
      models,
      state,
      message: state === 'failed' && ble.kind === 'failed' ? ble.message : null,
      boatName: advertisedName(this.app, this.options),
      pluginVersion: this.version,
      now: Date.now(),
      messagesPerSecond: this.session?.messagesPerSecond() ?? 0,
      // Without the Bluetooth address: read access is enough to get here.
      watches: watches.map(({ model, appVersion, since, quality, drops, history }) => ({ model, appVersion, since, quality, drops, history })),
      lastWatch: this.lastWatch.get()
    }
  }

  private showStatus(): void {
    let status: string
    let error = false
    if (!this.options.bluetooth) {
      status = 'Watch settings ready. Bluetooth is off'
    } else {
      const state = this.bleState
      const models = (this.session?.watches ?? []).map((w) => w.model)
      if (state.kind === 'failed') {
        status = state.message
        error = true
      } else if (models.length > 0) {
        const who = models.length === 1 ? 'Watch connected' : `${models.length} watches connected`
        status = `${who}: ${models.join(', ')}, ${this.session!.messagesPerSecond().toFixed(1)} messages/s`
      } else if (state.kind === 'ready') {
        status = state.advertising
          ? `Waiting for the watch: advertising as “${advertisedName(this.app, this.options)}” on ${this.options.adapter}`
          : `Watch service ready on ${this.options.adapter}, not advertising`
      } else {
        status = 'Starting Bluetooth'
      }
    }
    if (status === this.lastStatus) return
    this.lastStatus = status
    if (error) this.app.setPluginError?.(status)
    else this.app.setPluginStatus?.(status)
  }
}

export default function createPlugin(app: App): Plugin {
  let running: Running | null = null
  let stopping: Promise<void> = Promise.resolve()
  const plugin: Plugin = {
    id: PLUGIN_ID,
    name: 'Skerry Watch',
    description: 'Your boat’s data on a Garmin watch, over Bluetooth.',

    schema: () => ({
      type: 'object',
      properties: {
        bluetooth: {
          type: 'boolean',
          title: 'Send data to the watch over Bluetooth',
          default: DEFAULT_OPTIONS.bluetooth
        },
        adapter: {
          type: 'string',
          title: 'Bluetooth adapter',
          description: 'hci0 is the Raspberry Pi’s own Bluetooth. Use hci1 for a USB Bluetooth adapter.',
          default: DEFAULT_OPTIONS.adapter
        },
        advertisedName: {
          type: 'string',
          title: 'Name the watch looks for',
          description: 'Leave empty to use the vessel’s name.',
          default: DEFAULT_OPTIONS.advertisedName
        },
        fastUpdates: {
          type: 'boolean',
          title: 'Send values twice a second',
          description:
            'Shows a gust or a turn sooner. Uses more of the watch’s battery and of the Bluetooth radio the sensor plugins share. Off: once a second.',
          default: DEFAULT_OPTIONS.fastUpdates
        },
        timeZone: {
          type: 'string',
          title: 'Time zone for arrival times',
          description:
            'The course page shows when you arrive in this time zone, such as Europe/Stockholm. Leave empty to use the server’s own, which on a Raspberry Pi is often UTC.',
          default: DEFAULT_OPTIONS.timeZone
        }
      }
    }),

    start: (settings) => {
      const options = readOptions(settings)
      running = new Running(app, options, stopping)
      app.registerPutHandler(SETTINGS_PUT_CONTEXT, SETTINGS_PUT_PATH, (_context, _path, value) =>
        running ? handleSettingsPut(running.store, value) : { state: 'COMPLETED', statusCode: 503, message: 'The watch plugin is stopped' }
      )
    },

    stop: () => {
      const r = running
      running = null
      stopping = r ? r.stop().catch((e) => app.error(`Stopping Bluetooth: ${String(e)}`)) : Promise.resolve()
      return stopping
    },

    signalKApiRoutes: (router) => {
      router.get(SETTINGS_ROUTE, (_req, res) => {
        if (!running) {
          // Mounted even while the plugin is off: answer as if it weren't installed.
          res.status(404).json({ error: 'The watch plugin is not running' })
          return
        }
        serveSettings(running.store, res)
      })
      router.get(STATUS_ROUTE, (_req, res) => {
        if (!running) {
          res.status(404).json({ error: 'The watch plugin is not running' })
          return
        }
        res.status(200).json(running.watchStatus())
      })
      router.get(UNITS_ROUTE, (_req, res) => {
        if (!running) {
          res.status(404).json({ error: 'The watch plugin is not running' })
          return
        }
        res.status(200).json(running.autoUnits())
      })
      return router
    },

    getOpenApi: () => openApi()
  }

  return plugin
}
