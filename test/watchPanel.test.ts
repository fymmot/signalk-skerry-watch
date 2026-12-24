import { watchDrawing } from '../web/watchDrawing'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { WatchStatus } from '../src/api'
import { LAST_WATCH_FILE, LastWatchStore } from '../src/lastWatch'
import { watchAnnouncement, watchPanel, whenText } from '../web/watchPanel'

const now = new Date(2026, 11, 22, 11, 49).getTime()
const status = (more: Partial<WatchStatus> = {}): WatchStatus => ({
  bluetooth: true, connected: false, model: null, models: [], state: 'waiting', message: null, boatName: 'Al<b>', pluginVersion: '0.2.0',
  now, messagesPerSecond: 1, watches: [], lastWatch: null, ...more
})
const text = (s: WatchStatus | null) => watchPanel(s).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

describe('watch panel', () => {
  it('says when a watch was last seen', () => {
    expect(whenText(new Date(2026, 11, 22, 9, 5).getTime(), now)).toBe('09:05')
    expect(whenText(new Date(2026, 11, 21, 23, 59).getTime(), now)).toBe('Yesterday 23:59')
    expect(whenText(new Date(2026, 5, 3, 7, 0).getTime(), now)).toBe('3 Jun 07:00')
    expect(whenText(new Date(2025, 5, 3, 7, 0).getTime(), now)).toBe('3 Jun 2025 07:00')
  })

  it('has an empty state, with the boat name escaped', () => {
    expect(text(status())).toContain('No watch connected Open Skerry Watch on the watch, and it finds “Al&lt;b&gt;”.')
    expect(watchPanel(status())).toContain('Al&lt;b&gt;')
    const seen = status({ lastWatch: { model: 'vivoactive4s', appVersion: null, seenAt: now - 60_000, ended: 'closed' } })
    expect(text(seen)).toContain('Last seen 11:48 Open Skerry Watch on the watch. Watch vívoactive 4S Ended App closed')
    expect(text(status({ state: 'failed', message: 'No adapter' }))).toContain('Bluetooth isn’t working No adapter.')
    expect(watchAnnouncement(seen)).toBe('No watch connected')
    expect(text(null)).toContain('No answer from the server')
  })

  it('draws each supported watch as itself, and an unknown one as the first', () => {
    const draw = (model: string) => watchDrawing(model, 'w0', true)
    expect(draw('vivoactive6')).not.toBe(draw('vivoactive4s'))
    expect(draw('unknown')).toBe(draw('vivoactive4s'))
    expect(draw('constructor')).toBe(draw('vivoactive4s'))
  })

  it('keeps the drawings of several watches apart', () => {
    const watch = { model: 'x', appVersion: null, since: now, quality: 'good' as const, drops: 0, history: [3] }
    const ids = [...watchPanel(status({ watches: [watch, watch] })).matchAll(/ id="([^"]+)"/g)].map((m) => m[1])
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('shows the model, the version and the connection in words', () => {
    const watch = { model: 'vivoactive4s', appVersion: '0.1.0', since: now, quality: 'weak' as const, drops: 2, history: [0, 1, 2, 3] }
    const s = status({ state: 'connected', watches: [watch, { ...watch, model: 'fenix<9', appVersion: null, quality: 'good', drops: 0 }] })
    expect(text(s)).toContain('Connected vívoactive 4S Weak connection Lost 2 times 10 min ago Now Since 11:49 App version 0.1.0 Plugin is 0.2.0')
    expect(text(s)).toContain('App version Unknown')
    expect(watchPanel(s)).toContain('fenix&lt;9')
    expect(watchAnnouncement(s)).toBe('Connected: vívoactive 4S, fenix<9')
  })
})

describe('last watch', () => {
  it('survives a restart, and a broken file counts as none', () => {
    const dir = mkdtempSync(join(tmpdir(), 'garmin-watch-'))
    const seen = { model: 'vivoactive6', appVersion: '0.1.0', seenAt: 5, ended: 'lost' as const }
    new LastWatchStore(dir).save(seen)
    const again = new LastWatchStore(dir)
    again.load()
    expect(again.get()).toEqual(seen)
    writeFileSync(join(dir, LAST_WATCH_FILE), '{"mod')
    const broken = new LastWatchStore(dir)
    broken.load()
    expect(broken.get()).toBeNull()
  })
})
