/*
 * What the page editor asks the Signal K server. The page is served by the server itself, so every call goes to the
 * same origin and carries the server's login cookie.
 */

import { WatchStatus } from '../src/api'
import { AutoUnit } from '../src/format/units'

export const SETTINGS_URL = '/signalk/v1/api/garmin-watch/settings'
export const STATUS_URL = '/signalk/v1/api/garmin-watch/status'
export const UNITS_URL = '/signalk/v1/api/garmin-watch/units'
export const SETTINGS_PUT_URL = '/signalk/v1/api/vessels/self/garminWatch/settings'

export type SettingsRead =
  | { kind: 'saved'; document: unknown }
  | { kind: 'none' }
  | { kind: 'noPlugin' }
  | { kind: 'notAllowed' }
  | { kind: 'failed'; message: string }

export async function readSettings(): Promise<SettingsRead> {
  try {
    const res = await fetch(SETTINGS_URL, { credentials: 'same-origin', cache: 'no-store' })
    if (res.status === 204) return { kind: 'none' }
    if (res.status === 404) return { kind: 'noPlugin' }
    if (res.status === 401 || res.status === 403) return { kind: 'notAllowed' }
    if (!res.ok) return { kind: 'failed', message: `The server answered ${res.status}` }
    return { kind: 'saved', document: await res.json() }
  } catch (e) {
    return { kind: 'failed', message: (e as Error).message }
  }
}

export type SaveResult =
  | { kind: 'saved' }
  | { kind: 'conflict' }
  | { kind: 'notAllowed' }
  | { kind: 'refused'; message: string }
  | { kind: 'failed'; message: string }

/** Saves [document], whose `configId` is the one the edit started from. */
export async function saveSettings(document: unknown): Promise<SaveResult> {
  try {
    const res = await fetch(SETTINGS_PUT_URL, {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: document })
    })
    let reply: { statusCode?: number; message?: string } = {}
    try {
      reply = await res.json()
    } catch {
      reply = {}
    }
    const code = typeof reply.statusCode === 'number' ? reply.statusCode : res.status
    if (code === 200) return { kind: 'saved' }
    if (code === 409) return { kind: 'conflict' }
    if (code === 401 || code === 403) return { kind: 'notAllowed' }
    if (code === 400) return { kind: 'refused', message: reply.message ?? '' }
    if (code === 405) return { kind: 'failed', message: 'The watch plugin is not running on this server.' }
    return { kind: 'failed', message: reply.message || `The server answered ${code}` }
  } catch (e) {
    return { kind: 'failed', message: (e as Error).message }
  }
}

/** What the automatic unit means for each value. Empty when the plugin can't say. */
export async function readAutoUnits(): Promise<{ followsServer: boolean; units: Record<string, AutoUnit> }> {
  const none = { followsServer: false, units: {} }
  try {
    const res = await fetch(UNITS_URL, { credentials: 'same-origin', cache: 'no-store' })
    if (!res.ok) return none
    const body = (await res.json()) as { followsServer?: unknown; units?: unknown }
    if (body.units === null || typeof body.units !== 'object') return none
    return { followsServer: body.followsServer === true, units: body.units as Record<string, AutoUnit> }
  } catch {
    return none
  }
}

export async function readSelf(): Promise<unknown> {
  const res = await fetch('/signalk/v1/api/vessels/self', { credentials: 'same-origin', cache: 'no-store' })
  if (!res.ok) throw new Error(`The server answered ${res.status}`)
  return res.json()
}

/** The watches connected over Bluetooth, and the last one seen. Null when the server can't say. */
export async function readWatchStatus(): Promise<WatchStatus | null> {
  try {
    const res = await fetch(STATUS_URL, { credentials: 'same-origin', cache: 'no-store' })
    if (!res.ok) return null
    const body = (await res.json()) as WatchStatus
    // A plugin older than this page: a page left open while the plugin was replaced.
    return Array.isArray(body.watches) ? body : null
  } catch {
    return null
  }
}

export interface LoginStatus {
  loggedIn: boolean
  username: string | null
  /** False on a server with security off: anyone may save. */
  authenticationRequired: boolean
}

export async function readLoginStatus(): Promise<LoginStatus> {
  try {
    const res = await fetch('/skServer/loginStatus', { credentials: 'same-origin', cache: 'no-store' })
    const body = (await res.json()) as { status?: string; username?: string; authenticationRequired?: boolean }
    return {
      loggedIn: body.status === 'loggedIn',
      username: body.username ?? null,
      authenticationRequired: body.authenticationRequired !== false
    }
  } catch {
    return { loggedIn: false, username: null, authenticationRequired: true }
  }
}

/** Signs in to the server; the server sets the session cookie. */
export async function login(username: string, password: string): Promise<'ok' | 'wrong' | 'failed'> {
  try {
    const res = await fetch('/signalk/v1/auth/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    })
    if (res.ok) return 'ok'
    return res.status === 401 ? 'wrong' : 'failed'
  } catch {
    return 'failed'
  }
}

export interface DeltaValue {
  path: string
  value: unknown
  at: number
}

/**
 * Follows the boat's own values over the WebSocket stream and reconnects when it drops. Returns a function that
 * stops it.
 */
export function followSelf(onValues: (values: DeltaValue[]) => void, onState: (open: boolean) => void): () => void {
  let socket: WebSocket | null = null
  let stopped = false
  let retry: ReturnType<typeof setTimeout> | null = null
  const open = () => {
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws'
    socket = new WebSocket(`${scheme}://${location.host}/signalk/v1/stream?subscribe=self`)
    socket.onopen = () => onState(true)
    socket.onmessage = (event) => {
      let delta: { updates?: Array<{ timestamp?: string; values?: Array<{ path?: string; value?: unknown }> }> }
      try {
        delta = JSON.parse(String(event.data))
      } catch {
        return
      }
      const out: DeltaValue[] = []
      for (const update of delta.updates ?? []) {
        const at = (update.timestamp && Date.parse(update.timestamp)) || Date.now()
        for (const v of update.values ?? []) {
          if (typeof v.path === 'string' && v.path !== '') out.push({ path: v.path, value: v.value, at })
        }
      }
      if (out.length) onValues(out)
    }
    socket.onclose = () => {
      onState(false)
      if (!stopped) retry = setTimeout(open, 5000)
    }
  }
  open()
  return () => {
    stopped = true
    if (retry) clearTimeout(retry)
    socket?.close()
  }
}

/** The id of the course provider bundled with the Signal K server. */
export const COURSE_PROVIDER_PLUGIN = 'course-provider'

/**
 * Whether the server has a course provider, so a course page has something to show once a course is set. Whether a
 * course is set now doesn't matter.
 *
 * - The server's feature list names the course API and an enabled `course-provider` plugin; or
 * - some other plugin publishes the calculated course values: at least one has a `$source`.
 */
export async function readCourseProvider(): Promise<boolean> {
  // An older server has no feature list: ask for the values instead.
  const features = await readFeatures()
  if (features?.apis.includes('course') && features.plugins.includes(COURSE_PROVIDER_PLUGIN)) return true
  try {
    const res = await fetch('/signalk/v1/api/vessels/self/navigation/course/calcValues', { credentials: 'same-origin', cache: 'no-store' })
    if (!res.ok) return false
    const body = (await res.json()) as Record<string, unknown>
    return Object.values(body).some((v) => v !== null && typeof v === 'object' && typeof (v as { $source?: unknown }).$source === 'string')
  } catch {
    return false
  }
}

/** The APIs and the ids of the enabled plugins in the server's feature list, or null from an older server without one. */
async function readFeatures(): Promise<{ apis: unknown[]; plugins: unknown[] } | null> {
  try {
    const res = await fetch('/signalk/v2/features?enabled=true', { credentials: 'same-origin', cache: 'no-store' })
    if (!res.ok) return null
    const body = (await res.json()) as { apis?: unknown; plugins?: unknown }
    const plugins = Array.isArray(body.plugins) ? (body.plugins as Array<{ id?: unknown; enabled?: unknown }>) : []
    return { apis: Array.isArray(body.apis) ? body.apis : [], plugins: plugins.filter((p) => p.enabled !== false).map((p) => p.id) }
  } catch {
    return null
  }
}

/** The ids of the plugins whose anchor alarm the anchor page can show: signalk-anchoralarm-plugin and hoekens-anchor-alarm. */
export const ANCHOR_ALARM_PLUGINS = ['anchoralarm', 'hoekens-anchor-alarm']

/**
 * How many anchor alarms the server has: two write over each other's values, and the page can't tell them apart. From
 * the enabled plugins in the feature list. On an older server without that list, one if something publishes an anchor.
 * Null when the server doesn't answer.
 */
export async function countAnchorAlarms(): Promise<number | null> {
  const features = await readFeatures()
  // A plugin that was turned off leaves its values behind, so they don't count here.
  if (features) return ANCHOR_ALARM_PLUGINS.filter((id) => features.plugins.includes(id)).length
  try {
    const res = await fetch('/signalk/v1/api/vessels/self/navigation/anchor', { credentials: 'same-origin', cache: 'no-store' })
    if (!res.ok) return res.status === 404 ? 0 : null
    const body = (await res.json()) as Record<string, unknown>
    return Object.values(body).some((v) => v !== null && typeof v === 'object' && typeof (v as { $source?: unknown }).$source === 'string') ? 1 : 0
  } catch {
    return null
  }
}
