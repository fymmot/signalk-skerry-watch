import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import {
  ADVERTISEMENT_PATH,
  APP_PATH,
  BleServer,
  BleState,
  BOAT_NAME_UUID,
  FROM_WATCH_UUID,
  SERVICE_UUID,
  TO_WATCH_UUID
} from '../src/ble/bluez'
import { splitMessage } from '../src/ble/framing'
import { decodeConfig, decodeValues } from '../src/format/protocol'
import { MAX_WATCHES, WatchSession } from '../src/session'
import { parseSettingsText } from '../src/settings/validate'
import { EXAMPLE_SETTINGS_JSON } from './example'
import { FakeBluez, FakeWatch, connect, eventually, hasDbusDaemon, startBus } from './fakeBluez'

const settings = (() => {
  const parsed = parseSettingsText(EXAMPLE_SETTINGS_JSON)
  if (!parsed.ok) throw new Error('example settings')
  return parsed.settings
})()
const slotCount = settings.pages.reduce((n, p) => n + p.slots.length, 0)

let bus: { address: string; stop: () => void }
beforeAll(async () => {
  if (!hasDbusDaemon) return
  bus = await startBus()
})
afterAll(() => bus?.stop())

describe.skipIf(!hasDbusDaemon)('BLE through BlueZ', () => {
  let bluez: FakeBluez
  let server: BleServer | null = null

  afterEach(async () => {
    await server?.stop()
    server = null
    await bluez.stop().catch(() => undefined)
  })

  function setUp(adapter = 'hci0') {
    const events = { messages: [] as Array<[string, string]>, disconnects: [] as Array<string | null>, states: [] as BleState[], log: [] as string[] }
    let session: WatchSession | null = null
    server = new BleServer({
      adapter,
      name: 'Solvind',
      log: (m) => events.log.push(m),
      onMessage: (device, text) => {
        events.messages.push([device, text])
        session?.receive(device, text)
      },
      onDisconnect: (device) => {
        events.disconnects.push(device)
        if (device === null) session?.end('nobody listens', 'lost')
        else session?.disconnected(device)
      },
      onState: (s) => events.states.push(s),
      bus: () => connect(bus.address)
    })
    const ble = server
    session = new WatchSession({
      link: ble,
      settings: () => settings,
      values: () => Array.from({ length: slotCount }, (_, i) => (i === 0 ? '6.4' : '—')),
      onChange: (watches) => void ble.setAdvertising(watches.length < MAX_WATCHES, true)
    })
    return { server: ble, session, events }
  }

  it('registers the service and the advertisement the way BlueZ reads them', async () => {
    bluez = new FakeBluez(bus.address)
    await bluez.start()
    const { server, events } = setUp()
    await server.start()

    expect(events.states.at(-1)).toEqual({ kind: 'ready', advertising: true })
    expect(bluez.apps).toHaveLength(1)
    const app = bluez.apps[0]
    expect(app.path).toBe(APP_PATH)
    const objects = Object.values(app.objects)
    const service = objects.find((o) => o['org.bluez.GattService1'])!['org.bluez.GattService1']
    expect(service.UUID.value).toBe(SERVICE_UUID)
    expect(service.Primary.value).toBe(true)
    const chars = Object.entries(app.objects).filter(([, o]) => o['org.bluez.GattCharacteristic1'])
    const flags = Object.fromEntries(
      chars.map(([path, o]) => {
        const c = o['org.bluez.GattCharacteristic1']
        expect(c.Service.value).toBe(Object.keys(app.objects).find((p) => app.objects[p]['org.bluez.GattService1']))
        expect(path.startsWith(`${c.Service.value}/`)).toBe(true)
        return [c.UUID.value as string, c.Flags.value]
      })
    )
    expect(flags).toEqual({
      [TO_WATCH_UUID]: ['notify'],
      [FROM_WATCH_UUID]: ['write', 'write-without-response'],
      [BOAT_NAME_UUID]: ['read']
    })

    expect(bluez.advertisements).toHaveLength(1)
    expect(bluez.advertisements[0]).toMatchObject({
      path: ADVERTISEMENT_PATH,
      properties: { Type: 'peripheral', ServiceUUIDs: [SERVICE_UUID], LocalName: 'Solvind', Discoverable: true }
    })
  })

  it('serves a watch: hello, Config and Values in pieces of at most 20 bytes, bye', async () => {
    bluez = new FakeBluez(bus.address)
    await bluez.start()
    const { server, session, events } = setUp()
    await server.start()
    const device = bluez.addDevice('AA_BB_CC_DD_EE_FF')
    const watch = await bluez.watch(device)
    // The watch checks the boat's name before it subscribes; reading it starts nothing.
    expect((await watch.read(BOAT_NAME_UUID)).toString('utf8')).toBe('Solvind')
    expect((await watch.read(BOAT_NAME_UUID, 3)).toString('utf8')).toBe('vind')
    expect(session.watches).toEqual([])
    await watch.listen(TO_WATCH_UUID)

    await watch.write(FROM_WATCH_UUID, 'H|2|vivoactive4s')
    await eventually(() => expect(watch.received).toHaveLength(1))
    expect(events.messages).toEqual([[device, 'H|2|vivoactive4s']])
    expect(session.watches).toMatchObject([{ device, model: 'vivoactive4s' }])
    const config = decodeConfig(watch.received[0])!
    expect(config.configId).toBe(settings.configId)
    expect(config.pages).toHaveLength(settings.pages.length)
    expect(watch.pieces.every((p) => p.length <= 20)).toBe(true)
    // Advertises anew, so that another watch can find the boat.
    await eventually(() => expect(bluez.advertised).toBe(2))
    await eventually(() => expect(bluez.advertisements).toHaveLength(1))

    session.tick()
    await eventually(() => expect(watch.received).toHaveLength(2))
    const values = decodeValues(watch.received[1])!
    expect(values).toMatchObject({ configId: settings.configId, status: 0 })
    expect(values.values[0]).toBe('6.4')
    expect(values.values).toHaveLength(slotCount)

    await watch.write(FROM_WATCH_UUID, 'X')
    await eventually(() => expect(session.watches).toEqual([]))
    await eventually(() => expect(bluez.advertisements).toHaveLength(1))
  })

  it('ends the session when the watch disconnects, and advertises again', async () => {
    bluez = new FakeBluez(bus.address)
    await bluez.start()
    const { server, session, events } = setUp()
    await server.start()
    const device = bluez.addDevice('11_22_33_44_55_66')
    const watch = await bluez.watch(device)
    await watch.listen(TO_WATCH_UUID)
    await watch.write(FROM_WATCH_UUID, 'H|2|fenix7')
    await eventually(() => expect(session.watches).toHaveLength(1))

    bluez.disconnectDevice(device)
    await eventually(() => expect(events.disconnects, events.log.join('\n')).toContain(device))
    expect(session.watches).toEqual([])
    await eventually(() => expect(bluez.advertisements).toHaveLength(1))
  })

  it('serves several watches at once, and stops advertising when there is no room for more', async () => {
    bluez = new FakeBluez(bus.address)
    await bluez.start()
    const { server, session } = setUp()
    await server.start()
    const watches: FakeWatch[] = []
    for (let i = 1; i <= MAX_WATCHES; i++) {
      const watch = await bluez.watch(bluez.addDevice(`22_22_22_22_22_0${i}`))
      await watch.listen(TO_WATCH_UUID)
      await watch.write(FROM_WATCH_UUID, `H|3|watch${i}`)
      await eventually(() => expect(session.watches).toHaveLength(i))
      watches.push(watch)
    }
    await eventually(() => expect(bluez.advertisements).toHaveLength(0))

    session.tick()
    for (const w of watches) await eventually(() => expect(w.received.filter((m) => m.startsWith('V|'))).toHaveLength(1))
    // Pieces from different watches don't get mixed up.
    const [a, b] = [splitMessage('H|3|long-name-of-watch-one', 5), splitMessage('H|3|long-name-of-watch-two', 5)]
    for (let i = 0; i < a.length; i++) {
      await watches[0].writePiece(FROM_WATCH_UUID, a[i])
      await watches[1].writePiece(FROM_WATCH_UUID, b[i])
    }
    expect(session.watches.slice(0, 2).map((w) => w.model)).toEqual(['long-name-of-watch-one', 'long-name-of-watch-two'])

    // One goes out of range, another stops listening: the rest go on, and there is room again.
    bluez.disconnectDevice(watches[0].device)
    bluez.listeners.delete(watches[0].device)
    await eventually(() => expect(session.watches).toHaveLength(MAX_WATCHES - 1))
    await eventually(() => expect(bluez.advertisements).toHaveLength(1))
    await watches[1].write(FROM_WATCH_UUID, 'X')
    await watches[1].stopListening(TO_WATCH_UUID)
    await eventually(() => expect(session.watches).toHaveLength(MAX_WATCHES - 2))
    const before = watches[2].received.length
    session.tick()
    await eventually(() => expect(watches[2].received.length).toBeGreaterThan(before))
  })

  it('can be found again after a watch leaves an adapter that takes one connection', async () => {
    bluez = new FakeBluez(bus.address)
    bluez.oneConnection = true
    await bluez.start()
    const { server, session, events } = setUp()
    await server.start()
    const device = bluez.addDevice('33_33_33_33_33_33')
    const watch = await bluez.watch(device)
    await watch.listen(TO_WATCH_UUID)
    await watch.write(FROM_WATCH_UUID, 'H|3|vivoactive4s')
    await eventually(() => expect(events.log.join()).toMatch(/Could not start advertising/))
    session.tick()
    await eventually(() => expect(watch.received.some((m) => m.startsWith('V|'))).toBe(true))

    // The bye comes while the watch is still connected; only the disconnect frees the adapter.
    await watch.write(FROM_WATCH_UUID, 'X')
    await eventually(() => expect(session.watches).toEqual([]))
    bluez.disconnectDevice(device)
    await eventually(() => expect(bluez.advertisements).toHaveLength(1))
    expect(events.states.at(-1)).toEqual({ kind: 'ready', advertising: true })
  })

  it('ends the session when no one listens for notifications any more', async () => {
    bluez = new FakeBluez(bus.address)
    await bluez.start()
    const { server, session } = setUp()
    await server.start()
    const device = bluez.addDevice('11_22_33_44_55_77')
    const watch = await bluez.watch(device)
    await watch.listen(TO_WATCH_UUID)
    await watch.write(FROM_WATCH_UUID, 'H|2|fenix7')
    await eventually(() => expect(session.watches).toHaveLength(1))
    await watch.stopListening(TO_WATCH_UUID)
    await eventually(() => expect(session.watches).toEqual([]))
    // Without a listener nothing can be sent.
    expect(server.send('V|1|0|x')).toBe(false)
  })

  it('says so when the adapter is missing', async () => {
    bluez = new FakeBluez(bus.address, ['hci0'])
    await bluez.start()
    const { server, events } = setUp('hci1')
    await server.start()
    const state = events.states.at(-1)!
    expect(state.kind).toBe('failed')
    expect(state.kind === 'failed' && state.message).toMatch(/hci1.*UnknownObject/)
  })

  it('says so when there is no D-Bus to connect to', async () => {
    bluez = new FakeBluez(bus.address)
    await bluez.start()
    const states: BleState[] = []
    server = new BleServer({
      adapter: 'hci0',
      name: 'Solvind',
      log: () => undefined,
      onMessage: () => undefined,
      onDisconnect: () => undefined,
      onState: (s) => states.push(s),
      bus: () => connect('unix:path=/nonexistent/garmin-watch-test-socket')
    })
    await server.start()
    expect(states.at(-1)).toMatchObject({ kind: 'failed', message: expect.stringMatching(/^Could not connect to D-Bus/) })
  })

  it('registers again when bluetoothd restarts', async () => {
    bluez = new FakeBluez(bus.address)
    await bluez.start()
    const { server, events } = setUp()
    await server.start()
    expect(bluez.apps).toHaveLength(1)

    await bluez.stop()
    await eventually(() => expect(events.states.at(-1)).toMatchObject({ kind: 'failed' }))
    bluez = new FakeBluez(bus.address)
    await bluez.start()
    await eventually(() => expect(bluez.apps).toHaveLength(1))
    await eventually(() => expect(bluez.advertisements).toHaveLength(1))
    expect(events.states.at(-1)).toEqual({ kind: 'ready', advertising: true })
  })

  it('unregisters everything on stop', async () => {
    bluez = new FakeBluez(bus.address)
    await bluez.start()
    const { server } = setUp()
    await server.start()
    await server.stop()
    expect(bluez.apps).toHaveLength(0)
    expect(bluez.advertisements).toHaveLength(0)
  })
})
