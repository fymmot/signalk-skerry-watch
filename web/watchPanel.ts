import { ConnectedWatch, WatchStatus } from '../src/api'
import { escapeXml as h } from './face'
import { watchDrawing } from './watchDrawing'

/*
 * The Connection page: the watch itself, with a live page on its screen while it is connected, and the last minutes
 * of the connection as a strip. The drawings repeat what is in words next to them, so they are hidden from screen
 * readers.
 */

/** Every watch in watch-app/manifest.xml (a test checks). */
export const MODELS: ReadonlyMap<string, string> = new Map([
  ['vivoactive4s', 'vívoactive 4S'],
  ['vivoactive5', 'vívoactive 5'],
  ['vivoactive6', 'vívoactive 6'],
  ['venu2', 'Venu 2'],
  ['venu2plus', 'Venu 2 Plus'],
  ['venu2s', 'Venu 2S'],
  ['venu3', 'Venu 3'],
  ['venu3s', 'Venu 3S'],
  ['venu441mm', 'Venu 4 41mm'],
  ['venu445mm', 'Venu 4 45mm'],
  ['fr70', 'Forerunner 70'],
  ['fr165', 'Forerunner 165'],
  ['fr165m', 'Forerunner 165 Music'],
  ['fr170', 'Forerunner 170'],
  ['fr170m', 'Forerunner 170 Music'],
  ['fr255', 'Forerunner 255'],
  ['fr255m', 'Forerunner 255 Music'],
  ['fr255s', 'Forerunner 255s'],
  ['fr255sm', 'Forerunner 255s Music'],
  ['fr265', 'Forerunner 265'],
  ['fr265s', 'Forerunner 265s'],
  ['fr57042mm', 'Forerunner 570 42mm'],
  ['fr57047mm', 'Forerunner 570 47mm'],
  ['fr955', 'Forerunner 955'],
  ['fr965', 'Forerunner 965'],
  ['fr970', 'Forerunner 970'],
  ['fenix7', 'fēnix 7 or quatix 7'],
  ['fenix7pro', 'fēnix 7 Pro'],
  ['fenix7pronowifi', 'fēnix 7 Pro Solar'],
  ['fenix7s', 'fēnix 7S'],
  ['fenix7spro', 'fēnix 7S Pro'],
  ['fenix7x', 'fēnix 7X or quatix 7X'],
  ['fenix7xpro', 'fēnix 7X Pro'],
  ['fenix7xpronowifi', 'fēnix 7X Pro Solar'],
  ['fenix843mm', 'fēnix 8 43mm'],
  ['fenix847mm', 'fēnix 8 or quatix 8, 47mm or 51mm'],
  ['fenix8pro47mm', 'fēnix 8 Pro or quatix 8 Pro'],
  ['fenix8solar47mm', 'fēnix 8 Solar 47mm'],
  ['fenix8solar51mm', 'fēnix 8 Solar 51mm'],
  ['fenix943mm', 'fēnix 9 43mm'],
  ['fenix947mm', 'fēnix 9 47mm or 51mm'],
  ['fenix9pro43mm', 'fēnix 9 Pro 43mm'],
  ['fenix9pro47mm', 'fēnix 9 Pro 47mm'],
  ['fenix9pro51mm', 'fēnix 9 Pro 51mm'],
  ['fenix9prosolar47mm', 'fēnix 9 Pro Solar 47mm'],
  ['fenix9prosolar51mm', 'fēnix 9 Pro Solar 51mm'],
  ['fenixe', 'fēnix E'],
  ['epix2', 'epix (Gen 2) or quatix 7 Sapphire'],
  ['epix2pro42mm', 'epix Pro (Gen 2) 42mm'],
  ['epix2pro47mm', 'epix Pro (Gen 2) 47mm or quatix 7 Pro'],
  ['epix2pro51mm', 'epix Pro (Gen 2) 51mm'],
  ['enduro3', 'Enduro 3'],
  ['enduro4', 'Enduro 4'],
  ['marq2', 'MARQ (Gen 2)'],
  ['marq2aviator', 'MARQ (Gen 2) Aviator'],
  ['marq3', 'MARQ (Gen 3)']
])

/** The model as Garmin writes it, or as the watch says it for one we don't know. */
export const modelName = (model: string): string => MODELS.get(model) ?? (model || 'Garmin watch')

const QUALITY: Record<ConnectedWatch['quality'], string> = {
  checking: 'Checking the connection…',
  good: 'Good connection',
  fair: 'Fair connection',
  weak: 'Weak connection'
}

const two = (n: number) => String(n).padStart(2, '0')
const clock = (d: Date) => `${two(d.getHours())}:${two(d.getMinutes())}`

/** `11:46` today, `Yesterday 11:46`, else `21 Dec 11:46`, with the year when it isn't this one. */
export function whenText(at: number, now: number): string {
  const d = new Date(at)
  const today = new Date(now)
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
  if (d.toDateString() === today.toDateString()) return clock(d)
  if (d.toDateString() === yesterday.toDateString()) return `Yesterday ${clock(d)}`
  const month = d.toLocaleDateString('en-GB', { month: 'short' })
  const year = d.getFullYear() === today.getFullYear() ? '' : ` ${d.getFullYear()}`
  return `${d.getDate()} ${month}${year} ${clock(d)}`
}

/** The last ten minutes, oldest first: a tall bar for on time, lower for late, a dot for not connected. */
function strip(history: number[]): string {
  const step = 8
  const bar = (level: number, i: number) => {
    const height = [4, 14, 27, 40][level] ?? 4
    return `<rect class="l${level}" x="${i * step}" y="${40 - height}" width="5" height="${height}" rx="2.5"/>`
  }
  const width = history.length * step - 3
  return (
    `<div class="strip" aria-hidden="true"><svg viewBox="0 0 ${width} 40" preserveAspectRatio="none">${history.map(bar).join('')}</svg>` +
    '<p><span>10 min ago</span><span>Now</span></p></div>'
  )
}

const fact = (name: string, value: string, note = '') =>
  `<div><dt>${name}</dt><dd>${h(value)}${note ? `<span class="note">${h(note)}</span>` : ''}</dd></div>`

function connected(w: ConnectedWatch, i: number, s: WatchStatus): string {
  const lost = w.drops === 0 ? '' : `Lost ${w.drops === 1 ? 'once' : `${w.drops} times`}`
  const version = w.appVersion === null ? 'Unknown' : w.appVersion
  const versionNote = w.appVersion === null ? 'Update the watch app' : w.appVersion === s.pluginVersion ? '' : `Plugin is ${s.pluginVersion}`
  return (
    `<article class="watch">${watchDrawing(w.model, `w${i}`, true)}<div class="watch-text">` +
    `<p class="state on">Connected</p><h2>${h(modelName(w.model))}</h2>` +
    `<div class="signal"><p class="quality">${QUALITY[w.quality]}${lost ? `<span class="note">${lost}</span>` : ''}</p>${strip(w.history)}</div>` +
    `<dl>${fact('Since', whenText(w.since, s.now))}${fact('App version', version, versionNote)}${fact('Updates', `${Math.max(1, Math.round(s.messagesPerSecond))}/s`)}</dl>` +
    '</div></article>'
  )
}

const ENDED = { closed: 'App closed', lost: 'Connection lost', stopped: 'Plugin restarted' }

function heading(s: WatchStatus): string {
  return s.state === 'off' ? 'Bluetooth is off' : s.state === 'failed' ? 'Bluetooth isn’t working' : 'No watch connected'
}

function empty(s: WatchStatus): string {
  const last = s.lastWatch
  const help =
    s.state === 'off'
      ? 'Turn it on under Server › Plugin Config.'
      : s.state === 'failed'
        ? `${s.message ?? 'Check the Bluetooth adapter'}.`
        : s.state === 'starting'
          ? 'Bluetooth is starting…'
          : `Open Skerry Watch on the watch${last ? '' : `, and it finds “${s.boatName}”`}.`
  const facts = last ? `<dl>${fact('Watch', modelName(last.model))}${last.ended ? fact('Ended', ENDED[last.ended]) : ''}</dl>` : ''
  return (
    `<article class="watch none">${watchDrawing(last?.model ?? '', 'w0', false)}<div class="watch-text"><h2>${heading(s)}</h2>` +
    (last ? `<p class="seen"><span>Last seen</span> <strong>${whenText(last.seenAt, s.now)}</strong></p>` : '') +
    `<p class="help">${h(help)}</p>${facts}</div></article>`
  )
}

/** The page's contents, or for null (the server didn't answer) a line that says so. */
export function watchPanel(s: WatchStatus | null): string {
  if (!s) return `<article class="watch none">${watchDrawing('', 'w0', false)}<div class="watch-text"><h2>No answer from the server</h2><p class="help">Trying again…</p></div></article>`
  return s.watches.length > 0 ? s.watches.map((w, i) => connected(w, i, s)).join('') : empty(s)
}

/** What a screen reader hears when it changes: who is connected, not how well. */
export function watchAnnouncement(s: WatchStatus | null): string {
  if (!s) return 'No answer from the server'
  if (s.watches.length === 0) return heading(s)
  return `Connected: ${s.watches.map((w) => modelName(w.model)).join(', ')}`
}
