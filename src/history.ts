import { Temporal } from '@js-temporal/polyfill'
import { roundHalfUp } from './format/course'
import { App, HistoryApi } from './types'

/*
 * The graph behind a tap on a value: the last 1, 6 or 24 hours of one path, cut into [HISTORY_POINTS] equal parts.
 *
 * The numbers come from the server's History API, which a storage plugin such as `signalk-to-influxdb2` provides,
 * and from what the plugin itself has seen of the values on the watch pages since it started ([MemoryHistory]).
 * The two are merged part by part, so a server without storage still gets a graph, and the newest minutes are
 * there before the storage has written them.
 *
 * The phone app has a port of this file: both must give the same graph, and `fixtures/watch-history-v1.json` is the shared
 * proof.
 */

/** The spans a watch can ask for, in hours. */
export const HISTORY_HOURS: readonly number[] = [1, 6, 24]

export const HISTORY_POINTS = 60

const MINUTE_MS = 60_000
const KEPT_MINUTES = 24 * 60
/** How long the storage may take. The watch gives up after 12 s. */
export const PROVIDER_TIMEOUT_MS = 8000
/** A line is drawn across a silence up to this long, or two parts of the graph if that is longer. */
const BRIDGED_MS = 5 * MINUTE_MS

/** One part of the graph, in the path's own unit. */
export interface Part {
  average: number
  min: number
  max: number
}

export type Parts = Array<Part | null>

interface Minute extends Part {
  count: number
}

/** The last 24 hours of the values the watch pages show, by the minute. Gone when the plugin stops. */
export class MemoryHistory {
  /** Path → minute since the epoch → that minute. */
  private readonly paths = new Map<string, Map<number, Minute>>()

  /** Forgets every path not in [paths]. */
  keep(paths: string[]): void {
    for (const path of [...this.paths.keys()]) if (!paths.includes(path)) this.paths.delete(path)
  }

  add(path: string, value: number, at: number): void {
    if (!Number.isFinite(value)) return
    let minutes = this.paths.get(path)
    if (!minutes) this.paths.set(path, (minutes = new Map()))
    const key = Math.floor(at / MINUTE_MS)
    const minute = minutes.get(key)
    if (minute) {
      minute.count++
      minute.average += (value - minute.average) / minute.count
      minute.min = Math.min(minute.min, value)
      minute.max = Math.max(minute.max, value)
      return
    }
    for (const old of minutes.keys()) {
      if (old > key - KEPT_MINUTES) break
      minutes.delete(old)
    }
    minutes.set(key, { average: value, min: value, max: value, count: 1 })
  }

  parts(path: string, from: number, partMs: number): Parts {
    const parts: Array<Minute | null> = Array(HISTORY_POINTS).fill(null)
    for (const [key, minute] of this.paths.get(path) ?? []) {
      const i = Math.floor((key * MINUTE_MS - from) / partMs)
      if (i < 0 || i >= HISTORY_POINTS) continue
      const part = parts[i]
      if (!part) {
        parts[i] = { ...minute }
        continue
      }
      part.average = (part.average * part.count + minute.average * minute.count) / (part.count + minute.count)
      part.count += minute.count
      part.min = Math.min(part.min, minute.min)
      part.max = Math.max(part.max, minute.max)
    }
    return parts
  }
}

/** Where a graph of the last [hours] starts, on a whole part so that storage plugins cut time at the same places. */
export function historyRange(hours: number, now: number): { from: number; partMs: number } {
  const partMs = (hours * 60 * MINUTE_MS) / HISTORY_POINTS
  return { from: (Math.floor(now / partMs) + 1) * partMs - HISTORY_POINTS * partMs, partMs }
}

/** The parts the server's storage has, null when there is no storage or it doesn't answer. */
export async function storedParts(app: App, path: string, from: number, partMs: number, now: number): Promise<Parts | null> {
  if (typeof app.getHistoryApi !== 'function') return null
  let timer: NodeJS.Timeout | undefined
  try {
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('no answer in time')), PROVIDER_TIMEOUT_MS)
    })
    return await Promise.race([late, app.getHistoryApi().then((api) => ask(api, path, from, partMs, now))])
  } catch (e) {
    app.debug(`No stored history for ${path}: ${e instanceof Error ? e.message : String(e)}`)
    return null
  } finally {
    clearTimeout(timer)
  }
}

const METHODS = ['average', 'min', 'max'] as const

async function ask(api: HistoryApi, path: string, from: number, partMs: number, now: number): Promise<Parts> {
  // The highest and lowest are asked for by themselves: an average hides a gust or a shoal.
  const answer = await api.getValues({
    context: 'vessels.self',
    from: Temporal.Instant.fromEpochMilliseconds(from),
    to: Temporal.Instant.fromEpochMilliseconds(now),
    resolution: partMs / 1000,
    pathSpecs: METHODS.map((aggregate) => ({ path, aggregate, parameter: [] }))
  })
  const column = (method: string, i: number) => {
    const at = answer.values?.findIndex((v) => v.method === method) ?? -1
    return (at >= 0 ? at : i) + 1
  }
  const [average, min, max] = METHODS.map(column)
  const parts: Parts = Array(HISTORY_POINTS).fill(null)
  for (const row of answer.data) {
    const i = Math.floor((Date.parse(String(row[0])) - from) / partMs)
    if (!(i >= 0 && i < HISTORY_POINTS)) continue
    const numbers = [row[average], row[min], row[max]].filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
    if (numbers.length === 0) continue
    const middle = row[average]
    parts[i] = merge(parts[i], {
      average: typeof middle === 'number' && Number.isFinite(middle) ? middle : numbers[0],
      min: Math.min(...numbers),
      max: Math.max(...numbers)
    })
  }
  return parts
}

function merge(a: Part | null, b: Part | null): Part | null {
  if (!a || !b) return a ?? b
  return { average: a.average, min: Math.min(a.min, b.min), max: Math.max(a.max, b.max) }
}

export function mergeParts(a: Parts | null, b: Parts): Parts {
  return a ? a.map((part, i) => merge(part, b[i])) : b
}

export interface Graph {
  /** The highest and lowest value, as text. */
  high: string
  low: string
  /** How many minutes back the graph goes: the whole span, or less when there is nothing older. */
  minutes: number
  /**
   * 0 to 100 from the lowest to the highest, null where there is nothing. Only the highest point is 100 and only
   * the lowest 0; all are 50 when the two read the same.
   */
  points: Array<number | null>
}

/**
 * The graph of [parts], which start at [from]. [convert] gives the shown number and [text] what the watch prints
 * for it; null when there is nothing to draw.
 */
export function buildGraph(
  parts: Parts,
  from: number,
  partMs: number,
  now: number,
  convert: (value: number) => number | null,
  text: (value: number) => string
): Graph | null {
  const shown = parts.map((part): Part | null => {
    if (!part) return null
    const [average, a, b] = [convert(part.average), convert(part.min), convert(part.max)]
    if (average === null || a === null || b === null || ![average, a, b].every(Number.isFinite)) return null
    return { average, min: Math.min(a, b), max: Math.max(a, b) }
  })
  const there = shown.flatMap((part, i) => (part ? [i] : []))
  if (there.length === 0) return null

  // The latest of equals, as it says most about now.
  const highAt = there.reduce((best, i) => (shown[i]!.max >= shown[best]!.max ? i : best))
  let lowAt = there.reduce((best, i) => (shown[i]!.min <= shown[best]!.min ? i : best))
  const highest = shown[highAt]!.max
  const lowest = shown[lowAt]!.min
  const high = text(highest)
  const low = text(lowest)
  // Both in the same part: the low moves to a neighbour, so that the graph still shows it.
  if (lowAt === highAt) lowAt = [highAt - 1, highAt + 1].find((i) => shown[i]) ?? highAt

  const flat = high === low || lowAt === highAt
  const points = shown.map((part, i): number | null => {
    if (!part) return null
    if (flat) return 50
    if (i === highAt) return 100
    if (i === lowAt) return 0
    return between((part.average - lowest) / (highest - lowest))
  })
  const bridged = Math.max(2, BRIDGED_MS / partMs)
  for (let n = 1; n < there.length; n++) {
    const [a, b] = [there[n - 1], there[n]]
    if (b - a - 1 > bridged) continue
    for (let i = a + 1; i < b; i++) points[i] = between((points[a]! + ((points[b]! - points[a]!) * (i - a)) / (b - a)) / 100)
  }

  const span = (partMs * HISTORY_POINTS) / MINUTE_MS
  const minutes = there[0] <= 1 ? span : Math.max(1, Math.ceil((now - (from + there[0] * partMs)) / MINUTE_MS))
  return { high, low, minutes, points }
}

function between(share: number): number {
  return Math.min(99, Math.max(1, roundHalfUp(share * 100)))
}
