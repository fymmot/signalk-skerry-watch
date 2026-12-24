import * as fs from 'fs'
import * as path from 'path'
import { SCHEMA_VERSION, WatchSettings, toDocument } from './model'
import { convertOlder } from './convert'
import { Issue, ParseResult, parseSettings } from './validate'

/*
 * The plugin's copy of the watch settings: one JSON file in the plugin's data folder. The plugin is the one
 * that stores the document on this server, so it is the one that increases `configId` on every save.
 */

export const SETTINGS_FILE = 'watch-settings.json'

/** Files set aside: `watch-settings.backup-<time>.json`, next to the settings. The plugin never reads or deletes them. */
export const BACKUP_PREFIX = 'watch-settings.backup-'

export type SaveResult =
  | { kind: 'saved'; settings: WatchSettings }
  | { kind: 'invalid'; issues: Issue[] }
  /** The sent `configId` is older than the stored one: someone saved in between. */
  | { kind: 'conflict'; storedConfigId: number }

export class SettingsStore {
  private current: WatchSettings | null = null
  /** There is a file with something in it that this version can't use: it is set aside before the next save. */
  private unread = false
  private readonly listeners = new Set<(settings: WatchSettings | null) => void>()

  constructor(
    private readonly dir: string,
    private readonly log: (msg: string) => void = () => undefined
  ) {}

  /**
   * Reads the file. A missing file means no settings yet. An older document is converted, and the original set aside.
   * A broken one, or one from a newer plugin, is logged and left where it is: the watch gets default pages, going back
   * to the newer plugin brings the old ones back, and a save sets the file aside first.
   */
  load(): WatchSettings | null {
    const file = path.join(this.dir, SETTINGS_FILE)
    this.current = null
    this.unread = false
    let text: string
    try {
      text = fs.readFileSync(file, 'utf8')
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.unread = true
        this.log(`Could not read ${file}: ${(e as Error).message}`)
      }
      return null
    }
    const { parsed, from } = read(text)
    if (!parsed.ok) {
      this.unread = true
      const [first] = parsed.issues
      this.log(
        first.problem === 'UnsupportedSchemaVersion'
          ? `Ignoring ${file}: it is schemaVersion ${first.detail}, this plugin reads up to ${SCHEMA_VERSION}. The watch gets default pages. Update the plugin to get the saved ones back`
          : `Ignoring ${file}: ${parsed.issues.map((i) => `${i.where || 'document'} ${i.problem}`).join(', ')}`
      )
      return null
    }
    this.current = parsed.settings
    if (from !== null) this.keepConverted(parsed.settings, from)
    return this.current
  }

  /** Stores what was read from an older document. If that fails, it is converted again at the next start. */
  private keepConverted(settings: WatchSettings, from: number): void {
    // The pages may differ from those a watch holds, so they get a number of their own.
    const converted = toDocument({ ...settings, configId: settings.configId + 1 })
    this.current = converted
    try {
      const backup = this.setAside()
      this.write(converted)
      this.log(`Converted the watch settings from schemaVersion ${from} to ${SCHEMA_VERSION}. The original is in ${backup}`)
    } catch (e) {
      this.log(`Could not store the converted watch settings: ${(e as Error).message}`)
    }
  }

  get(): WatchSettings | null {
    return this.current
  }

  /** Called after every save, with the saved document. */
  onChange(listener: (settings: WatchSettings | null) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /**
   * Validates and stores [document]. Its `configId` is the one the change was based on: older than the stored
   * one is a conflict; otherwise the document is stored with that `configId` plus 1. A first save (nothing
   * stored) takes the sender's `configId` plus 1, so a watch still showing the sender's pages sees a change.
   */
  save(document: unknown): SaveResult {
    const parsed = parseSettings(document)
    if (!parsed.ok) return { kind: 'invalid', issues: parsed.issues }
    const sent = parsed.settings
    const stored = this.current
    if (stored && sent.configId < stored.configId) return { kind: 'conflict', storedConfigId: stored.configId }

    const saved = toDocument({ ...sent, configId: sent.configId + 1 })
    if (this.unread) {
      this.log(`Kept the settings this plugin could not read in ${this.setAside()}`)
      this.unread = false
    }
    this.write(saved)
    this.current = saved
    for (const listener of this.listeners) {
      try {
        listener(saved)
      } catch (e) {
        this.log(`Settings listener failed: ${(e as Error).message}`)
      }
    }
    return { kind: 'saved', settings: saved }
  }

  /** Copies the settings file to a name of its own, and returns that. */
  private setAside(): string {
    const time = new Date().toISOString().replace(/[:.]/g, '-')
    const backup = path.join(this.dir, `${BACKUP_PREFIX}${time}.json`)
    fs.copyFileSync(path.join(this.dir, SETTINGS_FILE), backup)
    return backup
  }

  /** Writes through a temporary file, so a power cut mid-write leaves the old file whole. */
  private write(settings: WatchSettings): void {
    fs.mkdirSync(this.dir, { recursive: true })
    const file = path.join(this.dir, SETTINGS_FILE)
    const tmp = `${file}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(settings, null, 2) + '\n', 'utf8')
    fs.renameSync(tmp, file)
  }
}

/** Parses the file's text, converting an older document first. `from` is the version it had, null when not converted. */
function read(text: string): { parsed: ParseResult; from: number | null } {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch (e) {
    return { parsed: { ok: false, issues: [{ where: '', problem: 'Malformed', detail: (e as Error).message }] }, from: null }
  }
  const converted = convertOlder(json)
  return { parsed: parseSettings(converted?.document ?? json), from: converted?.from ?? null }
}
