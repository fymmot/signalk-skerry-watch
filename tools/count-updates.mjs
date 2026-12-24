#!/usr/bin/env node
/*
 * Counts how many updates per minute the Signal K server gets for some paths, to see whether serving the watch
 * over Bluetooth costs the sensor plugins (Victron, Ruuvi) readings. Run it once with the watch connected and
 * once without, for a few minutes each, and compare.
 *
 *   node tools/count-updates.mjs [--server http://localhost:3000] [--token TOKEN] [--minutes 5] PATTERN...
 *
 * PATTERN is a Signal K path, wildcards allowed, for example:
 *
 *   node tools/count-updates.mjs 'electrical.solar.*' 'electrical.batteries.*' 'environment.inside.*'
 *
 * With security on, give a token for a read-only account. Needs Node 22 (built-in WebSocket).
 */

const args = process.argv.slice(2)
let server = 'http://localhost:3000'
let token = ''
let minutes = 5
const patterns = []
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--server') server = args[++i]
  else if (args[i] === '--token') token = args[++i]
  else if (args[i] === '--minutes') minutes = Number(args[++i])
  else if (args[i] === '--help' || args[i] === '-h') {
    console.log('Usage: node tools/count-updates.mjs [--server URL] [--token TOKEN] [--minutes N] PATTERN...')
    process.exit(0)
  } else patterns.push(args[i])
}
if (patterns.length === 0) {
  console.error('Give at least one path pattern, for example electrical.batteries.*')
  process.exit(2)
}
if (typeof WebSocket === 'undefined') {
  console.error('This needs Node 22 or later (built-in WebSocket).')
  process.exit(2)
}

const url = new URL('/signalk/v1/stream', server)
url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
url.searchParams.set('subscribe', 'none')
if (token) url.searchParams.set('token', token)

const counts = new Map() // path -> updates
const ws = new WebSocket(url)
const started = Date.now()

ws.addEventListener('open', () => {
  ws.send(
    JSON.stringify({
      context: 'vessels.self',
      subscribe: patterns.map((path) => ({ path, policy: 'instant' }))
    })
  )
  console.log(`Counting updates for ${minutes} min: ${patterns.join(', ')}`)
})

ws.addEventListener('message', (event) => {
  let delta
  try {
    delta = JSON.parse(String(event.data))
  } catch {
    return
  }
  for (const update of delta.updates ?? []) {
    for (const { path } of update.values ?? []) {
      counts.set(path, (counts.get(path) ?? 0) + 1)
    }
  }
})

ws.addEventListener('error', (e) => {
  console.error(`Stream error: ${e.message ?? e.type}. Is the server at ${server}, and the token right?`)
  process.exit(1)
})

function report() {
  const elapsed = (Date.now() - started) / 60000
  const rows = [...counts.entries()].sort(([a], [b]) => a.localeCompare(b))
  console.log(`\nAfter ${elapsed.toFixed(1)} min:`)
  const width = Math.max(4, ...rows.map(([p]) => p.length))
  console.log(`${'path'.padEnd(width)}  updates  per minute`)
  for (const [path, n] of rows) console.log(`${path.padEnd(width)}  ${String(n).padStart(7)}  ${(n / elapsed).toFixed(1).padStart(10)}`)
  if (rows.length === 0) console.log('(nothing yet: check the patterns)')
}

const timer = setTimeout(() => {
  report()
  ws.close()
  process.exit(0)
}, minutes * 60000)

process.on('SIGINT', () => {
  clearTimeout(timer)
  report()
  process.exit(0)
})
