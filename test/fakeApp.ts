import { mkdtempSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { Zone } from '../src/format/zones'
import { App, Delta, PutCallback, PutReply, RouterRequest, RouterResponse, Subscription } from '../src/types'

/** Just enough of the Signal K server for the plugin's tests. */
/**
 * [paths]: what the server holds. Like the real server, a new subscription first gets the held value of each path
 * it asks for, with its [timestamp].
 */
export function fakeApp(paths: Record<string, { value: unknown; units?: string; timeout?: number; zones?: Zone[] | null; timestamp?: string }> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'garmin-watch-app-'))
  const putHandlers = new Map<string, PutCallback>()
  const routes = new Map<string, (req: RouterRequest, res: RouterResponse) => void>()
  const subscriptions: Array<{ subscription: Subscription; onDelta: (d: Delta) => void }> = []
  const statuses: string[] = []
  const errors: string[] = []

  const app: App = {
    debug: () => undefined,
    error: (m) => errors.push(m),
    setPluginStatus: (m) => statuses.push(m),
    setPluginError: (m) => errors.push(m),
    getDataDirPath: () => dir,
    registerPutHandler: (context, path, cb) => putHandlers.set(`${context}.${path}`, cb),
    getSelfPath: (path) => (path in paths ? { value: paths[path].value } : undefined),
    getMetadata: (path) => {
      const p = path.replace(/^vessels\.self\./, '')
      return p in paths ? { units: paths[p].units, timeout: paths[p].timeout, zones: paths[p].zones } : undefined
    },
    streambundle: { getAvailablePaths: () => Object.keys(paths) },
    subscriptionmanager: {
      subscribe: (subscription, unsubscribes, _err, onDelta) => {
        const entry = { subscription, onDelta }
        subscriptions.push(entry)
        unsubscribes.push(() => subscriptions.splice(subscriptions.indexOf(entry), 1))
        for (const { path } of subscription.subscribe) {
          const held = paths[path]
          if (held) onDelta({ context: 'vessels.self', updates: [{ timestamp: held.timestamp, values: [{ path, value: held.value }] }] })
        }
      }
    }
  }

  /** Gives the server unit preferences: path → its target unit, symbol and conversion. */
  function setDisplayUnits(units: Record<string, { targetUnit: string; symbol: string; displayFormat?: string; convert: (v: number) => number }>) {
    app.getDisplayUnits = (path) => units[path]
    app.convertToDisplayUnits = (path, value) => (units[path] ? { value: units[path].convert(value) } : undefined)
  }

  const router = {
    get: (path: string, handler: (req: RouterRequest, res: RouterResponse) => void) => routes.set(path, handler)
  }

  function get(path: string) {
    const r = { code: 0, body: undefined as unknown }
    const res: RouterResponse = {
      status(code) {
        r.code = code
        return res
      },
      json(body) {
        r.body = body
      },
      end() {}
    }
    routes.get(path)!({}, res)
    return r
  }

  function put(path: string, value: unknown): PutReply {
    return putHandlers.get(path)!('vessels.self', path, value, () => undefined)
  }

  /** Sends a delta to every subscription that asked for [path], from another vessel when [context] is given. */
  function emit(path: string, value: unknown, context = 'vessels.self') {
    for (const s of subscriptions) {
      if (![context, 'vessels.*'].includes(s.subscription.context)) continue
      if (s.subscription.subscribe.some((x) => x.path === path)) {
        s.onDelta({ context, updates: [{ values: [{ path, value }] }] })
      }
    }
  }

  return { app, setDisplayUnits, router, get, put, emit, statuses, errors, subscriptions, dir }
}
