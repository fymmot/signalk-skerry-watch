import { readFileSync } from 'fs'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { SETTINGS_PUT_CONTEXT, SETTINGS_PUT_PATH } from '../src/api'
import createPlugin from '../src/plugin'
import { fakeApp } from './fakeApp'

interface Doc {
  info: { version: string }
  servers: Array<{ url: string }>
  paths: Record<string, Record<string, unknown>>
  components: { schemas: Record<string, unknown> }
}

describe('OpenAPI document', () => {
  const f = fakeApp()
  const plugin = createPlugin(f.app)
  const doc = plugin.getOpenApi!() as Doc

  it('describes the address the server really saves to, and every GET route', () => {
    expect(doc.servers).toEqual([{ url: '/signalk/v1/api' }])
    const put = '/' + `${SETTINGS_PUT_CONTEXT}.${SETTINGS_PUT_PATH}`.replace(/\./g, '/')
    const mounted: string[] = []
    plugin.signalKApiRoutes!({ get: (path) => mounted.push(path) })
    expect(Object.keys(doc.paths).sort()).toEqual([...mounted, put].sort())
    expect(doc.paths[put]).toHaveProperty('put')
  })

  it('has the package version, and only references that exist', () => {
    const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8')) as { version: string }
    expect(doc.info.version).toBe(pkg.version)
    for (const [, name] of JSON.stringify(doc).matchAll(/#\/components\/schemas\/(\w+)/g)) {
      expect(doc.components.schemas).toHaveProperty(name)
    }
  })
})

describe('lifecycle', () => {
  it('starts with empty settings and no D-Bus, stops and starts again', async () => {
    const previous = process.env.DBUS_SYSTEM_BUS_ADDRESS
    process.env.DBUS_SYSTEM_BUS_ADDRESS = 'unix:path=/nonexistent/garmin-watch-bus'
    try {
      const f = fakeApp()
      const plugin = createPlugin(f.app)
      for (let i = 0; i < 2; i++) {
        plugin.start({})
        await new Promise((resolve) => setTimeout(resolve, 100))
        await plugin.stop()
      }
      expect(f.errors.some((e) => e.includes('D-Bus'))).toBe(true)
    } finally {
      if (previous === undefined) delete process.env.DBUS_SYSTEM_BUS_ADDRESS
      else process.env.DBUS_SYSTEM_BUS_ADDRESS = previous
    }
  })
})
