import { describe, expect, it, vi } from 'vitest'
import { encodeHistory, parseWatchMessage } from '../src/format/protocol'
import { MemoryHistory, Parts, buildGraph, historyRange, mergeParts, storedParts } from '../src/history'
import { splitMessage } from '../src/ble/framing'
import { WatchSession } from '../src/session'
import { slotAtEntry } from '../src/settings/model'
import { exampleSettings } from './example'
import { fakeApp } from './fakeApp'

const NOW = Date.parse('2026-06-20T12:34:20Z')
const MIN = 60_000
const same = (v: number) => v
const one = (v: number) => v.toFixed(1)
const empty = (): Parts => Array(60).fill(null)
const part = (average: number, min = average, max = average) => ({ average, min, max })
const graph = (parts: Parts, hours = 1, convert: (v: number) => number | null = same) => {
  const { from, partMs } = historyRange(hours, NOW)
  return buildGraph(parts, from, partMs, NOW, convert, one)
}

describe('the range', () => {
  it('ends with the part that holds now, on whole parts', () => {
    const { from, partMs } = historyRange(1, NOW)
    expect(new Date(from).toISOString()).toBe('2026-06-20T11:35:00.000Z')
    expect(partMs).toBe(MIN)
    const day = historyRange(24, NOW)
    expect(day.from % day.partMs).toBe(0)
    expect(day.from + 60 * day.partMs).toBeGreaterThan(NOW)
    expect(day.from + 59 * day.partMs).toBeLessThanOrEqual(NOW)
  })
})

describe('what the plugin remembers', () => {
  it('keeps the true highest and lowest of each part', () => {
    const memory = new MemoryHistory()
    for (const v of [5, 9, 1, 5]) memory.add('a', v, NOW)
    memory.add('a', 7, NOW - 3 * 60 * MIN)
    const hour = historyRange(1, NOW)
    expect(memory.parts('a', hour.from, hour.partMs)[59]).toMatchObject({ average: 5, min: 1, max: 9 })
    const six = historyRange(6, NOW)
    expect(memory.parts('a', six.from, six.partMs).filter(Boolean)).toHaveLength(2)
  })

  it('forgets after a day, and paths no longer shown', () => {
    const memory = new MemoryHistory()
    memory.add('a', 1, NOW - 25 * 60 * MIN)
    memory.add('a', 2, NOW)
    expect(memory.parts('a', NOW - 26 * 60 * MIN, 30 * MIN).filter(Boolean)).toHaveLength(1)
    memory.keep(['b'])
    expect(memory.parts('a', NOW - 26 * 60 * MIN, 30 * MIN).filter(Boolean)).toHaveLength(0)
  })
})

describe('the server’s storage', () => {
  it('asks for the highest and lowest separately, and reads the answer', async () => {
    const { app } = fakeApp()
    const { from, partMs } = historyRange(1, NOW)
    const getValues = vi.fn(async (_query: { from: object; to: object; resolution: number; pathSpecs: Array<{ aggregate: string }> }) => ({
      values: ['average', 'min', 'max'].map((method) => ({ path: 'p', method })),
      data: [
        ['2026-06-20T11:35:00.000Z', 5, 4, 6],
        ['2026-06-20T12:34:00Z', 8, null, null],
        ['2026-06-20T10:00:00Z', 99, 99, 99],
        ['2026-06-20T12:00:00Z', null, null, null]
      ]
    }))
    app.getHistoryApi = async () => ({ getValues })
    const parts = await storedParts(app, 'p', from, partMs, NOW)
    expect(parts?.filter(Boolean)).toEqual([part(5, 4, 6), part(8)])
    expect(parts?.[59]).toEqual(part(8))
    const query = getValues.mock.calls[0][0]
    expect(String(query.from)).toBe('2026-06-20T11:35:00Z')
    expect(String(query.to)).toBe('2026-06-20T12:34:20Z')
    expect(query.resolution).toBe(60)
    expect(query.pathSpecs.map((s) => s.aggregate)).toEqual(['average', 'min', 'max'])
  })

  it('is left out when there is none, it fails or it is slow', async () => {
    const { app } = fakeApp()
    expect(await storedParts(app, 'p', 0, MIN, NOW)).toBeNull()
    app.getHistoryApi = () => Promise.reject(new Error('No history api provider configured'))
    expect(await storedParts(app, 'p', 0, MIN, NOW)).toBeNull()
    vi.useFakeTimers()
    app.getHistoryApi = async () => ({ getValues: () => new Promise(() => undefined) })
    const slow = storedParts(app, 'p', 0, MIN, NOW)
    await vi.advanceTimersByTimeAsync(8000)
    expect(await slow).toBeNull()
    vi.useRealTimers()
  })

  it('is filled in with what the plugin remembers', () => {
    const stored = empty()
    stored[57] = part(5, 4, 6)
    const memory = empty()
    memory[57] = part(5.2, 3, 5.5)
    memory[59] = part(7)
    const merged = mergeParts(stored, memory)
    expect(merged[57]).toEqual(part(5, 3, 6))
    expect(merged[59]).toEqual(part(7))
    expect(mergeParts(null, memory)).toBe(memory)
  })
})

describe('the graph', () => {
  it('goes through the true highest and lowest, one point each', () => {
    const parts = Array.from({ length: 60 }, (_, i) => part(5 + (i % 2) / 10))
    parts[10] = part(5, 5, 9)
    parts[20] = part(5, 1, 5)
    const g = graph(parts)!
    expect([g.high, g.low, g.minutes]).toEqual(['9.0', '1.0', 60])
    expect(g.points.indexOf(100)).toBe(10)
    expect(g.points.indexOf(0)).toBe(20)
    expect(g.points.filter((p) => p === 100 || p === 0)).toHaveLength(2)
  })

  it('shows both when they fall in the same part', () => {
    const parts = empty()
    parts[58] = part(5)
    parts[59] = part(5, 1, 9)
    expect(graph(parts)!.points.slice(58)).toEqual([0, 100])
  })

  it('is a flat line when the value reads the same all the time', () => {
    const parts = Array.from({ length: 60 }, (_, i) => part(13.1 + i / 10_000))
    expect(new Set(graph(parts)!.points)).toEqual(new Set([50]))
  })

  it('says how far back it goes, and leaves long silences empty', () => {
    const parts = empty()
    for (const i of [48, 49, 53, 59]) parts[i] = part(i)
    const g = graph(parts)!
    expect(g.minutes).toBe(12)
    // 3 missing are bridged; 5 too, at a minute each.
    expect(g.points.slice(48).every((p) => p !== null)).toBe(true)
    parts[53] = null
    expect(graph(parts)!.points.slice(50, 59).every((p) => p === null)).toBe(true)
  })

  it('has nothing without values or without a conversion', () => {
    expect(graph(empty())).toBeNull()
    expect(graph(Array(60).fill(part(1)), 1, () => null)).toBeNull()
  })

  it('fits in one Bluetooth message', () => {
    const points = Array(60).fill(99)
    const text = encodeHistory(999_999, 25, 24, 1, { high: '-1234.56', low: '-1234.56', minutes: 1440, points })
    expect(Buffer.byteLength(text)).toBeLessThan(1024)
    expect(splitMessage(text, 0).length).toBeLessThanOrEqual(15)
  })
})

describe('the messages', () => {
  it('reads a request', () => {
    expect(parseWatchMessage('G|7|5|24')).toEqual({ kind: 'history', configId: 7, entry: 5, hours: 24 })
    expect(parseWatchMessage('G|7|5|1|new')).toEqual({ kind: 'history', configId: 7, entry: 5, hours: 1 })
    for (const bad of ['G', 'G|7|5', 'G|7|5|x', 'G|7|5|1x']) expect(parseWatchMessage(bad).kind).toBe('unknown')
  })

  it('writes an answer', () => {
    expect(encodeHistory(7, 5, 1, 1, { high: '14.2', low: '8.6', minutes: 12, points: [null, 0, 100] })).toBe('G|7|5|1|1|14.2|8.6|12|/0/100')
    expect(encodeHistory(7, 5, 1, 0, null)).toBe('G|7|5|1|0|—|—|0|')
  })

  it('finds the value behind an entry, past a course page', () => {
    const settings = exampleSettings()
    const course = { ...settings, pages: [{ id: 'c', name: 'c', layout: 'course' as const, slots: [] }, ...settings.pages] }
    expect(slotAtEntry(settings, 5, { course: 11 })?.path).toBe('environment.depth.belowTransducer')
    expect(slotAtEntry(course, 3, { course: 11 })).toBeUndefined()
    expect(slotAtEntry(course, 16, { course: 11 })?.path).toBe('environment.depth.belowTransducer')
    expect(slotAtEntry(settings, 99, { course: 11 })).toBeUndefined()
  })
})

describe('the session', () => {
  function session(history: (entry: number, hours: number) => Promise<string | null>) {
    const sent: string[] = []
    const link = { free: true, send: (text: string) => link.free && sent.push(text) > 0 }
    const settings = exampleSettings()
    const s = new WatchSession({ link, settings: () => settings, values: () => Array(9).fill('1'), history })
    return { s, sent, link, settings }
  }
  const settle = () => new Promise((r) => setTimeout(r, 0))

  it('answers a watch it knows, once for two that ask the same', async () => {
    const history = vi.fn(async () => 'G|answer')
    const { s, sent } = session(history)
    s.receive('a', 'G|7|5|1')
    expect(history).not.toHaveBeenCalled()
    s.receive('a', 'H|3|x')
    s.receive('b', 'H|3|x')
    s.receive('a', 'G|7|5|1')
    s.receive('b', 'G|7|5|1')
    s.receive('a', 'G|6|5|1')
    await settle()
    expect(history).toHaveBeenCalledOnce()
    expect(history).toHaveBeenCalledWith(5, 1)
    expect(sent.filter((t) => t.startsWith('G'))).toEqual(['G|answer'])
  })

  it('sends the answer on a later tick when the link is busy, and survives a failure', async () => {
    const { s, sent, link } = session(async (entry) => {
      if (entry === 4) throw new Error('no')
      return 'G|answer'
    })
    s.receive('a', 'H|3|x')
    link.free = false
    s.receive('a', 'G|7|5|1')
    s.receive('a', 'G|7|4|1')
    await settle()
    expect(sent.some((t) => t.startsWith('G'))).toBe(false)
    link.free = true
    s.tick()
    s.tick()
    expect(sent.slice(-2).map((t) => t[0])).toEqual(['G', 'V'])
  })
})
