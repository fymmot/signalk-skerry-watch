import { AutoUnit } from './format/units'
import { LastWatch } from './lastWatch'
import { Quality } from './session'
import { SettingsStore } from './settings/store'
import { describeIssues } from './settings/validate'
import { PutReply, RouterResponse } from './types'

/*
 * The contract for the watch settings, under the Signal K API so read/write accounts can use it (plugin
 * routes under `/plugins/…` are admin-only on a secured server).
 *
 *   GET /signalk/v1/api/garmin-watch/settings                 read access
 *       200 the document · 204 no settings yet · 404 (from the server) no plugin
 *
 *   GET /signalk/v1/api/garmin-watch/status                   read access
 *       200 a [WatchStatus], for the web app's Connection page · 404 no plugin
 *
 *   GET /signalk/v1/api/garmin-watch/units                    read access
 *       200 { followsServer, units: { path: AutoUnit } }: what the unit `auto` means · 404 no plugin
 *
 *   PUT /signalk/v1/api/vessels/self/garminWatch/settings     write access
 *       body { "value": <document with the configId the change was based on> }
 *       reply { state, statusCode, message, put: <saved document> }
 *       200 saved · 400 refused by the checks · 409 the sent configId is older than the stored one
 *       405 (from the server) no plugin
 */

/** Read route, relative to `/signalk/v1/api`. */
export const SETTINGS_ROUTE = '/garmin-watch/settings'

/** Whether a watch is connected over Bluetooth, relative to `/signalk/v1/api`. */
export const STATUS_ROUTE = '/garmin-watch/status'

/** What `auto` means for each value, relative to `/signalk/v1/api`. */
export const UNITS_ROUTE = '/garmin-watch/units'

export interface AutoUnits {
  /** False on a server without unit preferences: the units are the built-in defaults. */
  followsServer: boolean
  units: Record<string, AutoUnit>
}

export interface WatchStatus {
  /** The plugin's Bluetooth setting. */
  bluetooth: boolean
  /** At least one watch is connected over Bluetooth now. A watch fed by the phone doesn't count: the plugin can't see it. */
  connected: boolean
  /** The model of the watch that has been connected longest, as it said in its hello. Null when none is. */
  model: string | null
  /** The model of every connected watch, in the order they joined. */
  models: string[]
  /**
   * `off`: Bluetooth is off in the plugin's settings. `failed`: [message] says why. `starting`: watches can't find
   * the boat yet. `waiting`: they can, and none is connected.
   */
  state: 'off' | 'starting' | 'failed' | 'waiting' | 'connected'
  message: string | null
  /** The name watches look for. */
  boatName: string
  pluginVersion: string
  /** The server's clock, which the times here go by, in ms since 1970. */
  now: number
  /** Messages a second to each watch. */
  messagesPerSecond: number
  watches: ConnectedWatch[]
  /** The watch seen most recently. Null when none ever was. */
  lastWatch: LastWatch | null
}

export interface ConnectedWatch {
  model: string
  /** Null from a watch app that doesn't say. */
  appVersion: string | null
  since: number
  quality: Quality
  /** Times the connection was lost in the last 10 minutes. */
  drops: number
  /** The last 10 minutes in 40 parts, oldest first: 3 on time, 2 late, 1 very late, 0 not connected. */
  history: number[]
}

/** Write path, under `vessels.self`, for the server's PUT handler. */
export const SETTINGS_PUT_CONTEXT = 'vessels.self'
export const SETTINGS_PUT_PATH = 'garminWatch.settings'

export function serveSettings(store: SettingsStore, res: RouterResponse): void {
  const settings = store.get()
  if (!settings) {
    res.status(204).end()
    return
  }
  res.status(200).json(settings)
}

export function handleSettingsPut(store: SettingsStore, value: unknown): PutReply {
  // Accept the document as JSON text too, for clients that send a string value.
  let document = value
  if (typeof value === 'string') {
    try {
      document = JSON.parse(value)
    } catch {
      return { state: 'COMPLETED', statusCode: 400, message: 'Invalid watch settings: not JSON' }
    }
  }
  const result = store.save(document)
  switch (result.kind) {
    case 'saved':
      return { state: 'COMPLETED', statusCode: 200, message: `Saved as configId ${result.settings.configId}`, data: result.settings }
    case 'invalid':
      return { state: 'COMPLETED', statusCode: 400, message: describeIssues(result.issues) }
    case 'conflict':
      return {
        state: 'COMPLETED',
        statusCode: 409,
        message: `The watch settings were changed somewhere else (stored configId ${result.storedConfigId})`
      }
  }
}
