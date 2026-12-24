import { mkdtempSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { handleSettingsPut, serveSettings } from '../src/api'
import { SettingsStore } from '../src/settings/store'
import { RouterResponse } from '../src/types'
import { EXAMPLE_SETTINGS_JSON } from './example'

function fakeResponse() {
  const r = { code: 0, body: undefined as unknown, ended: false }
  const res: RouterResponse = {
    status(code) {
      r.code = code
      return res
    },
    json(body) {
      r.body = body
      r.ended = true
    },
    end() {
      r.ended = true
    }
  }
  return { res, r }
}

const newStore = () => {
  const store = new SettingsStore(mkdtempSync(join(tmpdir(), 'garmin-watch-')))
  store.load()
  return store
}

describe('settings endpoint', () => {
  it('GET answers 204 until something is saved, then 200 with the document', () => {
    const store = newStore()
    const first = fakeResponse()
    serveSettings(store, first.res)
    expect(first.r).toMatchObject({ code: 204, ended: true, body: undefined })

    handleSettingsPut(store, JSON.parse(EXAMPLE_SETTINGS_JSON))
    const second = fakeResponse()
    serveSettings(store, second.res)
    expect(second.r.code).toBe(200)
    expect((second.r.body as { configId: number }).configId).toBe(8)
  })

  it('PUT answers 200 with the saved document', () => {
    const reply = handleSettingsPut(newStore(), JSON.parse(EXAMPLE_SETTINGS_JSON))
    expect(reply.state).toBe('COMPLETED')
    expect(reply.statusCode).toBe(200)
    expect((reply.data as { configId: number }).configId).toBe(8)
  })

  it('PUT accepts the document as JSON text too', () => {
    expect(handleSettingsPut(newStore(), EXAMPLE_SETTINGS_JSON).statusCode).toBe(200)
    expect(handleSettingsPut(newStore(), '{').statusCode).toBe(400)
  })

  it('PUT answers 400 with the reasons', () => {
    const doc = JSON.parse(EXAMPLE_SETTINGS_JSON)
    doc.pages[0].slots[0].label = 'too long label'
    const reply = handleSettingsPut(newStore(), doc)
    expect(reply.statusCode).toBe(400)
    expect(reply.message).toContain('pages[0].slots[0].label: LabelTooLong')
  })

  it('PUT answers 409 when the sent configId is older than the stored one', () => {
    const store = newStore()
    handleSettingsPut(store, JSON.parse(EXAMPLE_SETTINGS_JSON))
    const reply = handleSettingsPut(store, { ...JSON.parse(EXAMPLE_SETTINGS_JSON), configId: 3 })
    expect(reply.statusCode).toBe(409)
  })
})
