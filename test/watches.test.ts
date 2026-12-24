import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { MODELS } from '../web/watchPanel'

const app = join(__dirname, '..', 'watch-app')
const read = (file: string) => readFileSync(join(app, file), 'utf8')
const watches = [...read('manifest.xml').matchAll(/<iq:product id="([^"]+)"/g)].map((m) => m[1])
const jungle = read('monkey.jungle')
const path = (watch: string, kind: string) => (new RegExp(`^${watch}\\.${kind}Path = (.*)$`, 'm').exec(jungle)?.[1] ?? '').split(';')

describe('the watches in the manifest', () => {
  it('are the ones the web app knows by name', () => {
    expect([...MODELS.keys()].sort()).toEqual([...watches].sort())
  })

  it.each(watches)('%s has its code, name, icon and fonts', (watch) => {
    const source = path(watch, 'source')
    const resources = path(watch, 'resource')
    expect(source.length).toBeGreaterThan(1)
    expect(resources).toContain(`devices/${watch}`)
    expect(read(`devices/${watch}/strings.xml`)).toContain(`<string id="DeviceModel">${watch}</string>`)
    for (const folder of resources.slice(1)) expect(existsSync(join(app, folder)), folder).toBe(true)
    // Without a vector font the app needs its own.
    expect(resources.some((r) => r.startsWith('fonts/'))).toBe(source.includes('source-bitmap'))
  })
})
