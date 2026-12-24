import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { BOAT_NAME_UUID, FROM_WATCH_UUID, TO_WATCH_UUID } from '../src/ble/bluez'
import { decodeConfig, decodeValues } from '../src/format/protocol'
import createPlugin from '../src/plugin'
import { EXAMPLE_SETTINGS_JSON } from './example'
import { fakeApp } from './fakeApp'
import { FakeBluez, eventually, hasDbusDaemon, startBus } from './fakeBluez'

/* The whole plugin with Bluetooth on, against a stand-in BlueZ on a private bus. */

let bus: { address: string; stop: () => void }
let previousAddress: string | undefined
beforeAll(async () => {
  if (!hasDbusDaemon) return
  bus = await startBus()
  previousAddress = process.env.DBUS_SYSTEM_BUS_ADDRESS
  process.env.DBUS_SYSTEM_BUS_ADDRESS = bus.address
})
afterAll(() => {
  if (!hasDbusDaemon) return
  if (previousAddress === undefined) delete process.env.DBUS_SYSTEM_BUS_ADDRESS
  else process.env.DBUS_SYSTEM_BUS_ADDRESS = previousAddress
  bus.stop()
})

describe.skipIf(!hasDbusDaemon)('plugin with Bluetooth', () => {
  it('serves default pages, then the saved ones, to a watch', async () => {
    const bluez = new FakeBluez(bus.address)
    await bluez.start()
    const f = fakeApp({
      name: { value: 'Albatross of the North Sea' },
      'navigation.speedOverGround': { value: 3.2, units: 'm/s' },
      'environment.wind.speedApparent': { value: 5, units: 'm/s' }
    })
    const plugin = createPlugin(f.app)
    plugin.signalKApiRoutes!(f.router)
    plugin.start({ bluetooth: true })

    await eventually(() => expect(f.statuses.at(-1)).toBe('Waiting for the watch: advertising as “Albatross of the Nor” on hci0'))
    expect(bluez.advertisements[0].properties.LocalName).toBe('Albatross of the Nor')

    const device = bluez.addDevice('AA_AA_AA_AA_AA_AA')
    const watch = await bluez.watch(device)
    expect((await watch.read(BOAT_NAME_UUID)).toString('utf8')).toBe('Albatross of the Nor')
    await watch.listen(TO_WATCH_UUID)
    await watch.write(FROM_WATCH_UUID, 'H|2|vivoactive4s')
    await eventually(() => expect(watch.received.length).toBeGreaterThan(0))
    // Nothing stored yet: default pages, configId 0, and the settings endpoint still says 204.
    const defaults = decodeConfig(watch.received[0])!
    expect(defaults.configId).toBe(0)
    expect(f.get('/garmin-watch/settings').code).toBe(204)

    // Values once a second.
    await eventually(() => expect(watch.received.some((m) => m.startsWith('V|0|0|'))).toBe(true), 2500)
    const values = decodeValues(watch.received.find((m) => m.startsWith('V|'))!)!
    expect(values.values).toContain('6.2')
    await eventually(() => expect(f.statuses.at(-1)).toMatch(/^Watch connected: vivoactive4s, /), 6000)

    // A save reaches the watch at once.
    expect(f.put('vessels.self.garminWatch.settings', JSON.parse(EXAMPLE_SETTINGS_JSON)).statusCode).toBe(200)
    await eventually(() => expect(watch.received.some((m) => m.startsWith('C|3|8|'))).toBe(true))
    await eventually(() => expect(watch.received.some((m) => m.startsWith('V|8|0|9.7,'))).toBe(true), 2500)

    // A tap on a value: a server without storage gives what the plugin has seen since it started.
    f.emit('navigation.speedOverGround', 3)
    f.emit('navigation.speedOverGround', 4)
    await watch.write(FROM_WATCH_UUID, 'G|8|4|1')
    await eventually(() => expect(watch.received.some((m) => /^G\|8\|4\|1\|0\|7\.8\|5\.8\|1\|\/+50$/.test(m))).toBe(true), 2500)

    // Another vessel half a mile north, with a warning: after the heading, which the boat doesn't have.
    f.emit('navigation.position', { latitude: 59, longitude: 18 })
    f.emit('navigation.position', { latitude: 59.0083, longitude: 18 }, 'vessels.urn:mrn:imo:mmsi:230000001')
    f.emit('navigation.closestApproach', { collisionAlarmState: 'warning' }, 'vessels.urn:mrn:imo:mmsi:230000001')
    await eventually(() => expect(watch.received.at(-1)).toMatch(/^V\|8\|0\|.*,—,0:2$/), 2500)

    // Turned off in the settings: no targets, and the other vessels are no longer followed.
    const followsOthers = () => f.subscriptions.some((s) => s.subscription.context === 'vessels.*')
    expect(followsOthers()).toBe(true)
    const off = { ...JSON.parse(EXAMPLE_SETTINGS_JSON), configId: 8, ais: { show: 'off', nearbyMeters: 1852 } }
    expect(f.put('vessels.self.garminWatch.settings', off).statusCode).toBe(200)
    expect(followsOthers()).toBe(false)
    await eventually(() => expect(watch.received.at(-1)).toMatch(/^V\|9\|0\|.*,—,—$/), 2500)
    expect(f.put('vessels.self.garminWatch.settings', { ...JSON.parse(EXAMPLE_SETTINGS_JSON), configId: 9 }).statusCode).toBe(200)
    expect(followsOthers()).toBe(true)

    // A second watch joins, and both show in the status.
    const crew = await bluez.watch(bluez.addDevice('BB_BB_BB_BB_BB_BB'))
    await crew.listen(TO_WATCH_UUID)
    await crew.write(FROM_WATCH_UUID, 'H|3|vivoactive6|0.1.0')
    await eventually(() => expect(f.statuses.at(-1)).toMatch(/^2 watches connected: vivoactive4s, vivoactive6, /))
    expect(f.get('/garmin-watch/status').body).toMatchObject({
      state: 'connected',
      watches: [{ appVersion: null }, { appVersion: '0.1.0' }],
      bluetooth: true,
      connected: true,
      model: 'vivoactive4s',
      models: ['vivoactive4s', 'vivoactive6']
    })
    await eventually(() => expect(crew.received.some((m) => m.startsWith('V|10|0|'))).toBe(true), 2500)
    await crew.write(FROM_WATCH_UUID, 'X')
    await eventually(() => expect(f.statuses.at(-1)).toMatch(/^Watch connected: vivoactive4s, /))
    await watch.write(FROM_WATCH_UUID, 'X')
    await eventually(() => expect(bluez.advertisements).toHaveLength(1))
    expect(followsOthers()).toBe(false)

    await plugin.stop()
    expect(bluez.apps).toHaveLength(0)
    expect(bluez.advertisements).toHaveLength(0)
    await bluez.stop()
  }, 20_000)

  it('keeps serving the settings when Bluetooth is not available', async () => {
    const f = fakeApp()
    const plugin = createPlugin(f.app)
    plugin.signalKApiRoutes!(f.router)
    // No BlueZ on the bus.
    plugin.start({ bluetooth: true, adapter: 'hci0' })
    await eventually(() => expect(f.errors.at(-1)).toMatch(/Could not register the watch service with BlueZ on hci0/))
    expect(f.get('/garmin-watch/settings').code).toBe(204)
    await plugin.stop()
  })
})
