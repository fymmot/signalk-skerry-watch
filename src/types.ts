/*
 * The parts of the Signal K server's plugin API this plugin uses, typed here rather than pulled in from
 * `@signalk/server-api`, as `signalk-fcm-notify` does.
 */

import { Zone } from './format/zones'

export interface PutReply {
  state: 'COMPLETED' | 'PENDING' | 'SUCCESS' | 'FAILURE'
  statusCode: number
  message?: string
  /** Returned to the client as the reply's `put` field. */
  data?: unknown
}

export type PutCallback = (context: string, path: string, value: unknown, callback: (reply: PutReply) => void) => PutReply

export interface PathValue {
  path: string
  value: unknown
}

export interface Delta {
  context?: string
  updates?: Array<{
    timestamp?: string
    values?: PathValue[]
    $source?: string
  }>
}

export interface Subscription {
  context: string
  subscribe: Array<{ path: string; period?: number; policy?: 'instant' | 'ideal' | 'fixed' }>
}

/** The part of the server's History API used here. `from` and `to` are `Temporal.Instant`. */
export interface HistoryApi {
  getValues: (query: {
    context: string
    from: object
    to: object
    /** Seconds. */
    resolution: number
    pathSpecs: Array<{ path: string; aggregate: string; parameter: string[] }>
  }) => Promise<{
    values?: Array<{ path: string; method: string }>
    /** A timestamp, then one value per path spec. */
    data: unknown[][]
  }>
}

/** The part of the server's Track API used here. `from` and `to` are `Temporal.Instant`, `resolution` a `Temporal.Duration`. */
export interface TrackApi {
  /** A GeoJSON FeatureCollection. */
  getTracks: (query: { contexts: string[]; from: object; to: object; resolution: object; simplify: boolean; epsilon: number }) => Promise<unknown>
}

export interface App {
  debug: (msg: string) => void
  error: (msg: string) => void
  setPluginStatus?: (msg: string) => void
  setPluginError?: (msg: string) => void
  getDataDirPath: () => string
  registerPutHandler: (context: string, path: string, callback: PutCallback, source?: string) => void
  getSelfPath: (path: string) => unknown
  /** `timeout`: how many seconds a value counts, and `zones`: which values are worth a warning, when someone has set them. */
  getMetadata?: (path: string) => { units?: string; timeout?: number; zones?: Zone[] | null } | undefined
  /** The admin's unit preferences for a self path. Missing on a server without them. */
  getDisplayUnits?: (path: string) => { targetUnit?: string; symbol?: string; displayFormat?: string } | undefined
  /** A value converted to [getDisplayUnits]' unit. */
  convertToDisplayUnits?: (path: string, value: number) => { value: number } | undefined
  selfId?: string
  streambundle?: { getAvailablePaths?: () => string[] }
  /** The server's resources API (routes, waypoints…), from server 2.0. */
  resourcesApi?: { getResource: (type: string, id: string) => Promise<unknown> }
  /** The server's stored history, from a storage plugin. Rejects without one; missing on an older server. */
  getHistoryApi?: () => Promise<HistoryApi>
  /** Recorded tracks, from a tracks plugin. Rejects without one; missing on an older server. */
  getTrackApi?: () => Promise<TrackApi>
  subscriptionmanager?: {
    subscribe: (
      subscription: Subscription,
      unsubscribes: Array<() => void>,
      errorCallback: (err: unknown) => void,
      deltaCallback: (delta: Delta) => void
    ) => void
  }
}

export interface RouterRequest {
  body?: unknown
}

export interface RouterResponse {
  status: (code: number) => RouterResponse
  json: (body: unknown) => void
  send?: (body?: unknown) => void
  end: () => void
}

export interface PluginRouter {
  get: (path: string, handler: (req: RouterRequest, res: RouterResponse) => void) => void
}

export interface Plugin {
  id: string
  name: string
  description?: string
  schema: object | (() => object)
  start: (settings: unknown) => void
  stop: () => void
  statusMessage?: () => string
  registerWithRouter?: (router: PluginRouter) => void
  /**
   * Express routes mounted at `/signalk/v1/api`, which needs read access only. A custom top-level segment such as
   * `/garmin-watch/...` doesn't collide with the data model: the core REST handler passes it on. Only GET works
   * here: the server's own PUT handler answers every PUT under `/signalk/v1/api` before plugin routes.
   */
  signalKApiRoutes?: (router: PluginRouter) => PluginRouter
  /** The OpenAPI document the server lists under Documentation › OpenAPI. */
  getOpenApi?: () => object
}
