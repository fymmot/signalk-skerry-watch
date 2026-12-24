import { readFileSync } from 'fs'
import { join } from 'path'
import { expect, it } from 'vitest'

it('the watch app says the same version as the plugin', () => {
  const read = (file: string) => readFileSync(join(__dirname, '..', file), 'utf8')
  const app = /const APP_VERSION = "([^"]+)"/.exec(read('watch-app/source/Protocol.mc'))?.[1]
  expect(app).toBe(JSON.parse(read('package.json')).version)
})
