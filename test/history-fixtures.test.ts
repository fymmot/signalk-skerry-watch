import { readFileSync } from 'fs'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { roundForWatch } from '../src/format/formatter'
import { encodeHistory } from '../src/format/protocol'
import { conversionFor } from '../src/format/units'
import { MemoryHistory, buildGraph, historyRange, mergeParts, storedParts } from '../src/history'
import { fakeApp } from './fakeApp'

/*
 * `fixtures/watch-history-v1.json` is shared with the phone app, whose port of `src/history.ts` must give the same graph.
 */

interface HistoryFixture {
  description: string
  now: number
  hours: number
  path: string
  siUnit: string
  unit: string
  decimals: number
  /** The History API's answer, null when the server has no storage. */
  answer: { values: Array<{ path: string; method: string }>; data: unknown[][] } | null
  /** What the sender has seen itself: time and value. */
  seen: Array<[number, number]>
  expected: string
}

const fixtures: HistoryFixture[] = JSON.parse(readFileSync(join(__dirname, '..', 'fixtures', 'watch-history-v1.json'), 'utf8'))

async function graph(f: HistoryFixture): Promise<string> {
  const { from, partMs } = historyRange(f.hours, f.now)
  const { app } = fakeApp()
  const answer = f.answer
  if (answer) app.getHistoryApi = async () => ({ getValues: async () => answer })
  const memory = new MemoryHistory()
  for (const [at, value] of f.seen) memory.add(f.path, value, at)
  const parts = mergeParts(await storedParts(app, f.path, from, partMs, f.now), memory.parts(f.path, from, partMs))
  const convert = conversionFor(f.siUnit, f.unit)
  const built = buildGraph(parts, from, partMs, f.now, (v) => convert?.(v) ?? null, (v) => roundForWatch(v, f.decimals))
  return encodeHistory(7, 5, f.hours, f.path.startsWith('environment.depth.') ? 1 : 0, built)
}

describe('watch-history-v1 fixtures', () => {
  it.each(fixtures.map((f) => [f.description, f] as const))('%s', async (_d, f) => {
    expect(await graph(f)).toBe(f.expected)
  })
})
