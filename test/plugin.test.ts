import { describe, expect, it } from 'vitest'
import createPlugin, { MAX_NAME_BYTES, PLUGIN_ID, advertisedName, readOptions, sendIntervalMs } from '../src/plugin'
import { EXAMPLE_SETTINGS_JSON } from './example'
import { fakeApp } from './fakeApp'

describe('plugin', () => {
  it('keeps the id clients look for', () => {
    expect(PLUGIN_ID).toBe('signalk-garmin-watch')
  })

  it('serves and saves the settings through the server', () => {
    const f = fakeApp()
    const plugin = createPlugin(f.app)
    plugin.signalKApiRoutes!(f.router)
    expect(f.get('/garmin-watch/settings').code).toBe(404)

    plugin.start({ bluetooth: false })
    expect(f.get('/garmin-watch/settings').code).toBe(204)
    const reply = f.put('vessels.self.garminWatch.settings', JSON.parse(EXAMPLE_SETTINGS_JSON))
    expect(reply.statusCode).toBe(200)
    expect(f.get('/garmin-watch/settings')).toMatchObject({ code: 200, body: { configId: 8 } })

    plugin.stop()
    expect(f.get('/garmin-watch/settings').code).toBe(404)

    // A restart reads the saved file back.
    plugin.start({ bluetooth: false })
    expect(f.get('/garmin-watch/settings')).toMatchObject({ code: 200, body: { configId: 8 } })
    plugin.stop()
  })

  it('tells the web app whether a watch is connected over Bluetooth', () => {
    const f = fakeApp()
    const plugin = createPlugin(f.app)
    plugin.signalKApiRoutes!(f.router)
    expect(f.get('/garmin-watch/status').code).toBe(404)
    plugin.start({ bluetooth: false })
    expect(f.get('/garmin-watch/status')).toMatchObject({ code: 200, body: { bluetooth: false, connected: false, model: null, models: [] } })
    plugin.stop()
  })

  it('advertises the setting, else the vessel name, cut to 20 bytes of UTF-8 on a character', () => {
    const options = readOptions({})
    expect(advertisedName(fakeApp({ name: { value: ' Solvind ' } }).app, options)).toBe('Solvind')
    expect(advertisedName(fakeApp({ name: { value: 'Solvind' } }).app, { ...options, advertisedName: 'Tärnö' })).toBe('Tärnö')
    expect(advertisedName(fakeApp().app, options)).toBe('Signal K')
    // 'ö' and 'å' are 2 bytes each: 'Ölandsbåten Lilla Åsa' would be 24 bytes.
    const cut = advertisedName(fakeApp({ name: { value: 'Ölandsbåten Lilla Åsa' } }).app, options)
    expect(cut).toBe('Ölandsbåten Lilla')
    expect(Buffer.byteLength(cut)).toBeLessThanOrEqual(MAX_NAME_BYTES)
    // A 3-byte character that would cross the limit is left out whole.
    expect(advertisedName(fakeApp().app, { ...options, advertisedName: 'abcdefghijklmnopqr€' })).toBe('abcdefghijklmnopqr')
  })

  it('reads its options leniently', () => {
    expect(readOptions(undefined)).toEqual({ bluetooth: true, adapter: 'hci0', advertisedName: '', fastUpdates: false, timeZone: '' })
    expect(readOptions({ bluetooth: false, adapter: ' hci1 ', advertisedName: ' Solvind ', fastUpdates: true })).toEqual({
      bluetooth: false,
      adapter: 'hci1',
      advertisedName: 'Solvind',
      fastUpdates: true,
      timeZone: ''
    })
    expect(readOptions({ fastUpdates: 'yes' }).fastUpdates).toBe(false)
    expect(readOptions({ timeZone: ' Europe/Stockholm ' }).timeZone).toBe('Europe/Stockholm')
    expect(readOptions({ timeZone: 'Mars/Olympus' }).timeZone).toBe('')
  })

  it('sends twice a second only with fast updates on', () => {
    expect(sendIntervalMs(readOptions({}))).toBe(1000)
    expect(sendIntervalMs(readOptions({ fastUpdates: true }))).toBe(500)
    expect(readOptions({ adapter: '/dev/x' }).adapter).toBe('hci0')
  })
})
