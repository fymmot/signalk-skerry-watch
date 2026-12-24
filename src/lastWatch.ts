import * as fs from 'fs'
import * as path from 'path'

/*
 * The watch that was connected most recently, kept in the plugin's data folder so that the web app can say when it
 * was last seen after a restart too.
 */

export const LAST_WATCH_FILE = 'last-watch.json'

/** Why a watch's session ended: its app was closed, the link was lost, or the plugin stopped. */
export type EndReason = 'closed' | 'lost' | 'stopped'

export interface LastWatch {
  model: string
  appVersion: string | null
  /** When it was last heard from, in ms since 1970. */
  seenAt: number
  /** Null when the plugin never saw the end, such as after a power cut. */
  ended: EndReason | null
}

export class LastWatchStore {
  private current: LastWatch | null = null

  constructor(
    private readonly dir: string,
    private readonly log: (msg: string) => void = () => undefined
  ) {}

  /** Reads the file. A missing or broken one means no watch has been seen. */
  load(): void {
    try {
      const o = JSON.parse(fs.readFileSync(path.join(this.dir, LAST_WATCH_FILE), 'utf8')) as Partial<LastWatch> | null
      if (!o || typeof o.model !== 'string' || typeof o.seenAt !== 'number' || !Number.isFinite(o.seenAt)) return
      this.current = {
        model: o.model,
        appVersion: typeof o.appVersion === 'string' ? o.appVersion : null,
        seenAt: o.seenAt,
        ended: o.ended === 'closed' || o.ended === 'lost' || o.ended === 'stopped' ? o.ended : null
      }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') this.log(`Could not read ${LAST_WATCH_FILE}: ${(e as Error).message}`)
    }
  }

  get(): LastWatch | null {
    return this.current
  }

  save(watch: LastWatch): void {
    this.current = watch
    try {
      fs.mkdirSync(this.dir, { recursive: true })
      const file = path.join(this.dir, LAST_WATCH_FILE)
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(watch) + '\n', 'utf8')
      fs.renameSync(`${file}.tmp`, file)
    } catch (e) {
      this.log(`Could not save ${LAST_WATCH_FILE}: ${(e as Error).message}`)
    }
  }
}
