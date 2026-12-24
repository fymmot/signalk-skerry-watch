import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { beforeEach, describe, expect, it } from 'vitest'
import { STEPS } from '../src/settings/convert'
import { SCHEMA_VERSION } from '../src/settings/model'
import { BACKUP_PREFIX, SETTINGS_FILE, SettingsStore } from '../src/settings/store'
import { EXAMPLE_SETTINGS_JSON } from './example'

const doc = (configId: number) => ({ ...JSON.parse(EXAMPLE_SETTINGS_JSON), configId })

describe('settings store', () => {
  let dir: string
  let logs: string[]
  let store: SettingsStore

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'garmin-watch-'))
    logs = []
    store = new SettingsStore(dir, (m) => logs.push(m))
  })

  it('starts empty', () => {
    expect(store.load()).toBeNull()
    expect(logs).toEqual([])
  })

  it('a first save takes the sender configId plus 1', () => {
    const r = store.save(doc(7))
    expect(r.kind).toBe('saved')
    expect(store.get()?.configId).toBe(8)
  })

  it('each save increases configId by 1', () => {
    store.save(doc(0))
    expect(store.get()?.configId).toBe(1)
    store.save(doc(1))
    expect(store.get()?.configId).toBe(2)
  })

  it('an older configId is a conflict and changes nothing', () => {
    store.save(doc(4))
    expect(store.save(doc(3))).toEqual({ kind: 'conflict', storedConfigId: 5 })
    expect(store.get()?.configId).toBe(5)
  })

  it('a newer configId than stored is accepted', () => {
    store.save(doc(4))
    store.save(doc(9))
    expect(store.get()?.configId).toBe(10)
  })

  it('an invalid document is refused and changes nothing', () => {
    store.save(doc(1))
    const bad = doc(2)
    bad.pages[0].slots[0].label = 'aws'
    const r = store.save(bad)
    expect(r.kind).toBe('invalid')
    expect(store.get()?.configId).toBe(2)
  })

  it('survives a restart', () => {
    store.save(doc(7))
    const again = new SettingsStore(dir)
    expect(again.load()?.configId).toBe(8)
    expect(JSON.parse(readFileSync(join(dir, SETTINGS_FILE), 'utf8')).configId).toBe(8)
  })

  it('a broken file is logged and treated as no settings', () => {
    writeFileSync(join(dir, SETTINGS_FILE), '{ nope')
    expect(store.load()).toBeNull()
    expect(logs[0]).toMatch(/Ignoring/)
  })

  const backups = () => readdirSync(dir).filter((f) => f.startsWith(BACKUP_PREFIX))
  const readBackup = () => readFileSync(join(dir, backups()[0]), 'utf8')

  it('converts a document of an older schema version, and keeps the original', () => {
    const old = { ...doc(7), schemaVersion: 1 }
    old.pages[0].slots = old.pages[0].slots.slice(0, 2)
    writeFileSync(join(dir, SETTINGS_FILE), JSON.stringify(old))
    const settings = store.load()
    expect(settings?.schemaVersion).toBe(2)
    expect(settings?.configId).toBe(8)
    expect(settings?.pages.map((p) => p.id)).toEqual(['wind', 'speed-depth', 'battery'])
    expect(settings?.pages[0].slots.map((s) => `${s.label} ${s.unit}`)).toEqual(['AWS kn', 'AWA ', 'TWS kn', 'TWA '])
    expect(JSON.parse(readBackup())).toEqual(old)
    // Once.
    expect(new SettingsStore(dir).load()).toEqual(settings)
    expect(backups()).toHaveLength(1)
  })

  it('has a step from every older schema version', () => {
    for (let version = 1; version < SCHEMA_VERSION; version++) expect(STEPS[version]).toBeTypeOf('function')
  })

  it.each([
    ['from a newer plugin', JSON.stringify({ ...doc(7), schemaVersion: SCHEMA_VERSION + 1 }), /this plugin reads up to/],
    ['with a layout from a newer plugin', EXAMPLE_SETTINGS_JSON.replace('"layout": "two"', '"layout": "new"'), /UnknownLayout/],
    ['of an older version that is broken', '{"schemaVersion":1,"pages":[{"layout":"dial","slots":[1,2]}]}', /Malformed/],
    ['that is no JSON', '{ nope', /Malformed/]
  ])('a file %s is left alone until a save, which keeps a copy', (_, text, message) => {
    writeFileSync(join(dir, SETTINGS_FILE), text)
    expect(store.load()).toBeNull()
    expect(logs[0]).toMatch(message)
    expect(readFileSync(join(dir, SETTINGS_FILE), 'utf8')).toBe(text)
    expect(backups()).toEqual([])
    store.save(doc(0))
    store.save(doc(1))
    expect(readBackup()).toBe(text)
    expect(backups()).toHaveLength(1)
    expect(new SettingsStore(dir).load()?.configId).toBe(2)
  })

  it('tells listeners about each save', () => {
    const seen: number[] = []
    store.onChange((s) => seen.push(s?.configId ?? -1))
    store.save(doc(0))
    store.save(doc(1))
    expect(seen).toEqual([1, 2])
  })
})
