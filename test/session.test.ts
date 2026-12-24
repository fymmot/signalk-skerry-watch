import { describe, expect, it } from 'vitest'
import { decodeConfig, decodeValues } from '../src/format/protocol'
import { LastWatch } from '../src/lastWatch'
import { MAX_WATCHES, SILENCE_MS, SessionInfo, WatchSession } from '../src/session'
import { WatchSettings } from '../src/settings/model'
import { parseSettingsText } from '../src/settings/validate'
import { EXAMPLE_SETTINGS_JSON } from './example'

function example(): WatchSettings {
  const parsed = parseSettingsText(EXAMPLE_SETTINGS_JSON)
  if (!parsed.ok) throw new Error('example')
  return parsed.settings
}

function setUp() {
  let now = 1_000_000
  let settings = example()
  const sent: string[] = []
  const changes: SessionInfo[][] = []
  const seen: LastWatch[] = []
  let busy = false
  const session = new WatchSession({
    link: {
      send: (text) => {
        if (busy) return false
        sent.push(text)
        return true
      }
    },
    settings: () => settings,
    values: (s) => s.pages.flatMap((p) => p.slots.map((slot) => `${slot.label}`.length.toString())),
    recorded: () => '1:5.8/6:12.4',
    now: () => now,
    onChange: (s) => changes.push(s),
    onSeen: (w) => seen.push(w)
  })
  return {
    session,
    sent,
    changes,
    seen,
    advance: (ms: number) => (now += ms),
    setBusy: (b: boolean) => (busy = b),
    setSettings: (s: WatchSettings) => (settings = s)
  }
}

describe('connection quality', () => {
  const beat = (t: ReturnType<typeof setUp>, ms: number) => {
    t.advance(ms)
    t.session.receive('dev1', 'B')
  }

  it('goes by how punctual the watch is', () => {
    const t = setUp()
    const quality = () => t.session.health()[0].quality
    t.session.receive('dev1', 'H|3|vivoactive4s|0.1.0')
    expect(t.session.health()[0]).toMatchObject({ appVersion: '0.1.0', quality: 'checking', drops: 0 })
    beat(t, 11_000)
    beat(t, 11_000)
    expect(quality()).toBe('good')
    beat(t, 15_000)
    expect(quality()).toBe('fair')
    beat(t, 22_000)
    expect(quality()).toBe('weak')
    for (let i = 0; i < 6; i++) beat(t, 11_000)
    expect(quality()).toBe('good')
    t.advance(14_000)
    expect(quality()).toBe('fair')
  })

  it('keeps the last ten minutes', () => {
    const t = setUp()
    const history = () => t.session.health()[0].history.join('')
    const join = () => t.session.receive('dev1', 'H|3|vivoactive4s|0.1.0')
    join()
    expect(history()).toBe('0'.repeat(39) + '3')
    // Two minutes on time, one lost, then 40 s on time and a 20 s silence.
    for (let i = 0; i < 12; i++) beat(t, 10_000)
    t.session.disconnected('dev1')
    t.advance(60_000)
    join()
    for (let i = 0; i < 4; i++) beat(t, 10_000)
    beat(t, 20_000)
    expect(history()).toBe('0'.repeat(23) + '333333333' + '0000' + '33' + '22')
    // Nothing older than ten minutes is kept but the one it needs.
    for (let i = 0; i < 70; i++) beat(t, 10_000)
    expect(history()).toBe('3'.repeat(40))
  })

  it('counts lost connections for ten minutes, but not a closed app', () => {
    const t = setUp()
    const join = () => t.session.receive('dev1', 'H|3|vivoactive4s|0.1.0')
    join()
    t.session.receive('dev1', 'X')
    join()
    expect(t.session.health()[0].drops).toBe(0)
    t.session.disconnected('dev1')
    join()
    expect(t.session.health()[0]).toMatchObject({ quality: 'fair', drops: 1 })
    beat(t, 1000)
    // It went without Values and asks for the Config again.
    join()
    expect(t.session.health()[0]).toMatchObject({ quality: 'weak', drops: 2 })
    t.advance(601_000)
    beat(t, 0)
    expect(t.session.health()[0].drops).toBe(0)
  })

  it('tells when a watch was last seen, and why it left', () => {
    const t = setUp()
    t.session.receive('dev1', 'H|3|vivoactive4s|0.1.0')
    t.advance(SILENCE_MS + 1)
    t.session.tick()
    t.session.receive('dev1', 'H|3|vivoactive4s|0.1.0')
    t.session.end('the plugin stopped', 'stopped')
    expect(t.seen.map((w) => [w.seenAt - 1_000_000, w.ended])).toEqual([
      [0, null],
      [0, 'lost'],
      [SILENCE_MS + 1, null],
      [SILENCE_MS + 1, 'stopped']
    ])
  })
})

describe('watch session', () => {
  it('sends nothing before a hello', () => {
    const t = setUp()
    t.session.tick()
    t.session.receive('dev1', 'B')
    t.session.tick()
    expect(t.sent).toEqual([])
    expect(t.session.watches).toEqual([])
  })

  it('answers a hello with the Config, then Values every tick', () => {
    const t = setUp()
    t.session.receive('dev1', 'H|2|vivoactive4s')
    expect(t.changes).toEqual([[{ device: 'dev1', model: 'vivoactive4s', appVersion: null, since: 1_000_000 }]])
    expect(t.sent).toHaveLength(1)
    expect(decodeConfig(t.sent[0])).toMatchObject({ protocolVersion: 3, configId: 7 })
    t.session.tick()
    t.session.tick()
    expect(t.sent).toHaveLength(3)
    expect(decodeValues(t.sent[1])).toMatchObject({ configId: 7, status: 0 })
  })

  it('sends the Config again on every hello, as the watch has not got it', () => {
    const t = setUp()
    t.session.receive('dev1', 'H|2|vivoactive4s')
    t.session.receive('dev1', 'H|2|vivoactive4s')
    expect(t.sent.map((m) => m[0])).toEqual(['C', 'C'])
    expect(t.changes).toHaveLength(1)
  })

  it('skips a second while the link is busy rather than queueing', () => {
    const t = setUp()
    t.session.receive('dev1', 'H|2|vivoactive4s')
    t.setBusy(true)
    t.session.tick()
    t.session.tick()
    t.setBusy(false)
    t.session.tick()
    expect(t.sent.map((m) => m[0])).toEqual(['C', 'V'])
  })

  it('retries a Config that could not go out, and sends no Values until it has', () => {
    const t = setUp()
    t.setBusy(true)
    t.session.receive('dev1', 'H|2|vivoactive4s')
    expect(t.sent).toEqual([])
    t.setBusy(false)
    t.session.tick()
    expect(t.sent.map((m) => m[0])).toEqual(['C', 'V'])
  })

  it('sends a new Config when the settings change', () => {
    const t = setUp()
    t.session.receive('dev1', 'H|2|vivoactive4s')
    t.session.settingsChanged()
    expect(t.sent).toHaveLength(1)
    t.setSettings({ ...example(), configId: 8, pages: example().pages.slice(0, 1) })
    t.session.settingsChanged()
    expect(decodeConfig(t.sent[1])).toMatchObject({ configId: 8 })
    t.session.tick()
    expect(decodeValues(t.sent[2])).toMatchObject({ configId: 8 })
  })

  it('ends on a bye, a disconnect or silence', () => {
    const t = setUp()
    t.session.receive('dev1', 'H|2|a')
    t.session.receive('dev1', 'X')
    expect(t.session.watches).toEqual([])

    t.session.receive('dev1', 'H|2|a')
    t.session.disconnected('other')
    expect(t.session.watches).toHaveLength(1)
    t.session.disconnected('dev1')
    expect(t.session.watches).toEqual([])

    t.session.receive('dev1', 'H|2|a')
    t.advance(SILENCE_MS - 1000)
    t.session.receive('dev1', 'B')
    t.advance(SILENCE_MS)
    t.session.tick()
    expect(t.session.watches).toHaveLength(1)
    t.advance(1001)
    t.session.tick()
    expect(t.session.watches).toEqual([])
    expect(t.changes.filter((c) => c.length === 0)).toHaveLength(3)
  })

  it('serves several watches with the same messages', () => {
    const t = setUp()
    t.session.receive('dev1', 'H|3|a')
    t.session.tick()
    t.session.receive('dev2', 'H|3|b')
    t.session.tick()
    // One Config for the new watch, then one Values for both, not one each.
    expect(t.sent.map((m) => m[0])).toEqual(['C', 'V', 'C', 'V'])
    expect(t.session.watches.map((w) => w.model)).toEqual(['a', 'b'])
    expect(t.changes.map((c) => c.length)).toEqual([1, 2])
  })

  it('goes on with the others when one leaves, disconnects or goes silent', () => {
    const t = setUp()
    for (const d of ['dev1', 'dev2', 'dev3', 'dev4']) t.session.receive(d, `H|3|${d}`)
    t.session.receive('dev1', 'X')
    t.session.disconnected('dev2')
    t.advance(SILENCE_MS)
    t.session.receive('dev4', 'B')
    t.advance(1)
    t.sent.length = 0
    t.session.tick()
    expect(t.session.watches.map((w) => w.device)).toEqual(['dev4'])
    expect(t.sent.map((m) => m[0])).toEqual(['V'])
  })

  it('ignores one watch too many until another leaves', () => {
    const t = setUp()
    for (let i = 1; i <= MAX_WATCHES; i++) t.session.receive(`dev${i}`, 'H|3|a')
    t.sent.length = 0
    t.session.receive('extra', 'H|3|b')
    expect(t.session.watches).toHaveLength(MAX_WATCHES)
    expect(t.sent).toEqual([])
    t.session.receive('dev1', 'X')
    t.session.receive('extra', 'H|3|b')
    expect(t.session.watches.at(-1)).toMatchObject({ device: 'extra' })
    expect(t.sent.map((m) => m[0])).toEqual(['C'])
  })

  it('ignores what it does not understand', () => {
    const t = setUp()
    t.session.receive('dev1', 'S|set|something')
    t.session.receive('dev1', 'H|x|a')
    expect(t.session.watches).toEqual([])
  })

  it('counts messages per second over 10 s', () => {
    const t = setUp()
    t.session.receive('dev1', 'H|2|a')
    for (let i = 0; i < 10; i++) {
      t.advance(1000)
      t.session.tick()
    }
    expect(t.session.messagesPerSecond()).toBe(1)
    t.advance(20_000)
    expect(t.session.messagesPerSecond()).toBe(0)
  })
})

describe('a watch that records', () => {
  const last = (t: ReturnType<typeof setUp>) => {
    t.advance(1000)
    t.session.tick()
    return decodeValues(t.sent.at(-1)!)!.values.at(-1)
  }

  it('gets the boat values for it, until it stops', () => {
    const t = setUp()
    t.session.receive('dev1', 'H|3|vivoactive4s|0.1.0')
    t.session.receive('dev1', 'B')
    expect(last(t)).not.toBe('1:5.8/6:12.4')
    t.session.receive('dev1', 'B|1')
    expect(last(t)).toBe('1:5.8/6:12.4')
    // One that says hello again hasn't stopped, and its heartbeat says so soon.
    t.session.receive('dev1', 'H|3|vivoactive4s|0.1.0')
    expect(last(t)).toBe('1:5.8/6:12.4')
    t.session.receive('dev1', 'B')
    expect(last(t)).not.toBe('1:5.8/6:12.4')
  })

  it('gets them also when another watch does not record', () => {
    const t = setUp()
    t.session.receive('dev1', 'H|3|vivoactive4s|0.1.0')
    t.session.receive('dev2', 'H|3|vivoactive6|0.1.0')
    t.session.receive('dev1', 'B|1')
    t.session.receive('dev2', 'B')
    expect(last(t)).toBe('1:5.8/6:12.4')
    t.session.receive('dev1', 'X')
    expect(last(t)).not.toBe('1:5.8/6:12.4')
  })
})
