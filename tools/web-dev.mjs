#!/usr/bin/env node
/*
 * A stand-in Signal K server for working on the page editor without a boat: serves public/ at
 * /signalk-skerry-watch/, the plugin's real settings store and PUT handler (from dist/), a made-up boat whose values
 * move, and the WebSocket stream. Saving needs a sign-in (any user name, password "demo") unless --open is given.
 * The server has a course provider, so the Course page can be added, unless --no-course is given,
 * and one anchor alarm for the Anchor page (--anchor none or both, or while it runs /dev/anchor?is=…, for the other cases).
 *
 * The server's unit preferences are nautical metric; --units us gives °F, feet and inHg, --units none an older server
 * without them.
 *
 *   npm run build && node tools/web-dev.mjs [--port 3333] [--open] [--no-course] [--anchor none|both] [--units us|none] [--zones]
 *
 * The watch is connected with a good connection. --watch, or while it runs /dev/watch?is=…, gives another state: good,
 * checking, fair, weak, old (an older watch app), six (a vívoactive 6), two, none (last seen earlier), never, starting, off, failed or down.
 *
 * Settings go to a temporary folder, printed at start; nothing touches a real server.
 */
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const root = fileURLToPath(new URL('..', import.meta.url))
const { SettingsStore } = require(join(root, 'dist/settings/store.js'))
const { handleSettingsPut } = require(join(root, 'dist/api.js'))
const { defaultAutoUnit, resolveAutoUnit } = require(join(root, 'dist/format/units.js'))

const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

const args = process.argv.slice(2)
const port = Number(args[args.indexOf('--port') + 1]) || 3333
const open = args.includes('--open')
const courseProvider = !args.includes('--no-course')
let anchor = args.includes('--anchor') ? args[args.indexOf('--anchor') + 1] : 'one'
const plugins = () => [
  ...(courseProvider ? [{ id: 'course-provider', name: 'Course Data provider (built-in)', version: '1.5.1', enabled: true }] : []),
  ...(anchor !== 'none' ? [{ id: 'anchoralarm', name: 'Anchor Alarm', version: '2.0.1', enabled: true }] : []),
  ...(anchor === 'both' ? [{ id: 'hoekens-anchor-alarm', name: "Hoeken's Anchor Alarm", version: '2.4.0', enabled: true }] : [])
]
const units = args.includes('--units') ? args[args.indexOf('--units') + 1] : 'metric'
const US_UNITS = { K: 'F', m: 'foot', Pa: 'inHg', 'm/s': 'kn' }
let watch = args.includes('--watch') ? args[args.indexOf('--watch') + 1] : 'good'
const started = Date.now()

function watchStatus() {
  const past = (...bad) => Array.from({ length: 40 }, (_, i) => bad.find(([from, to]) => i >= from && i < to)?.[2] ?? 3)
  const one = (more) => ({ model: 'vivoactive4s', appVersion: version, since: started - 25 * 60_000, quality: 'good', drops: 0, history: past(), ...more })
  const watches =
    {
      good: [one()],
      checking: [one({ quality: 'checking', since: started, history: past([0, 39, 0]) })],
      fair: [one({ quality: 'fair', history: past([12, 14, 2], [36, 39, 2]) })],
      weak: [one({ quality: 'weak', drops: 3, history: past([5, 8, 0], [8, 10, 2], [18, 24, 0], [24, 26, 1], [31, 34, 0], [34, 40, 1]) })],
      old: [one({ appVersion: null })],
      six: [one({ model: 'vivoactive6' })],
      two: [one(), one({ model: 'vivoactive6', appVersion: '0.0.9', quality: 'fair', drops: 1, history: past([20, 25, 0]) })]
    }[watch] ?? []
  const state = watches.length ? 'connected' : ['off', 'failed', 'starting'].includes(watch) ? watch : 'waiting'
  return {
    bluetooth: watch !== 'off',
    connected: watches.length > 0,
    model: watches[0]?.model ?? null,
    models: watches.map((w) => w.model),
    state,
    message: watch === 'failed' ? 'Could not register the watch service with BlueZ on hci0: org.freedesktop.DBus.Error.ServiceUnknown' : null,
    boatName: 'Testbåt',
    pluginVersion: version,
    now: Date.now(),
    messagesPerSecond: watches.length ? 1 : 0,
    watches,
    lastWatch: watch === 'never' ? null : { model: 'vivoactive4s', appVersion: version, seenAt: started - 42 * 60_000, ended: 'lost' }
  }
}
const dir = mkdtempSync(join(tmpdir(), 'garmin-watch-web-'))
const store = new SettingsStore(dir, console.log)
store.load()
const sessions = new Set()

// A boat on a beat: values wander a little every second.
const boat = {
  'navigation.speedOverGround': [3.0, 'm/s'],
  'navigation.speedThroughWater': [2.8, 'm/s'],
  'navigation.headingMagnetic': [1.5, 'rad'],
  'navigation.courseOverGroundTrue': [1.55, 'rad'],
  'environment.wind.speedApparent': [6.4, 'm/s'],
  'environment.wind.angleApparent': [-0.56, 'rad'],
  'environment.wind.speedTrue': [5.1, 'm/s'],
  'environment.wind.angleTrueWater': [-0.82, 'rad'],
  'environment.depth.belowTransducer': [12.4, 'm'],
  'environment.water.temperature': [285.4, 'K'],
  'environment.outside.pressure': [101320, 'Pa'],
  'electrical.batteries.house.capacity.stateOfCharge': [0.86, 'ratio'],
  'electrical.batteries.house.voltage': [13.1, 'V'],
  'electrical.batteries.house.current': [-4.2, 'A'],
  'tanks.freshWater.0.currentLevel': [0.62, 'ratio']
}
/** With --zones the boat is in shallow water with a low battery, so the preview marks both. */
const ZONES = args.includes('--zones')
  ? {
      'environment.depth.belowTransducer': [{ upper: 20, state: 'alarm' }],
      'electrical.batteries.house.capacity.stateOfCharge': [{ upper: 0.95, state: 'warn' }]
    }
  : {}
const values = Object.fromEntries(Object.entries(boat).map(([p, [v]]) => [p, v]))
function wander() {
  for (const [path, [base]] of Object.entries(boat)) {
    values[path] = base + base * 0.04 * Math.sin(Date.now() / 7000 + path.length) + (Math.random() - 0.5) * Math.abs(base) * 0.02
  }
}

function tree() {
  const now = new Date().toISOString()
  const out = { name: { value: 'Testbåt' }, design: { beam: { value: 2.5, meta: { units: 'm' } } } }
  for (const [path, [, units]] of Object.entries(boat)) {
    let node = out
    const parts = path.split('.')
    for (const part of parts.slice(0, -1)) node = node[part] ??= {}
    node[parts.at(-1)] = { value: values[path], timestamp: now, $source: 'dev', meta: { units, zones: ZONES[path] } }
  }
  return out
}

const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.map': 'application/json', '.ttf': 'font/ttf' }
const json = (res, code, body) => {
  res.writeHead(code, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(body))
}
const signedIn = (req) => open || (req.headers.cookie ?? '').split(/;\s*/).some((c) => sessions.has(c.replace('JAUTHENTICATION=', '')))
const body = (req) => new Promise((resolve) => {
  let text = ''
  req.on('data', (c) => (text += c))
  req.on('end', () => resolve(text))
})

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost')
  const path = url.pathname
  if (path === '/') {
    res.writeHead(302, { Location: '/signalk-skerry-watch/' })
    return res.end()
  }
  if (path.startsWith('/signalk-skerry-watch/')) {
    const file = normalize(path.slice('/signalk-skerry-watch/'.length) || 'index.html')
    if (file.startsWith('..')) return json(res, 404, {})
    try {
      const data = readFileSync(join(root, 'public', file))
      res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' })
      return res.end(data)
    } catch {
      return json(res, 404, { error: 'Not found' })
    }
  }
  if (path === '/signalk/v1/api/vessels/self' && req.method === 'GET') return json(res, 200, tree())
  if (path === '/signalk/v1/api/garmin-watch/settings') {
    const settings = store.get()
    if (!settings) {
      res.writeHead(204)
      return res.end()
    }
    return json(res, 200, settings)
  }
  if (path === '/signalk/v2/features') {
    return json(res, 200, {
      apis: ['resources', ...(courseProvider ? ['course'] : [])],
      plugins: plugins()
    })
  }
  if (path === '/dev/anchor') {
    anchor = url.searchParams.get('is') ?? 'one'
    return json(res, 200, { anchor })
  }
  if (path === '/dev/watch') {
    watch = url.searchParams.get('is') ?? watch
    return json(res, 200, { watch })
  }
  if (path === '/signalk/v1/api/garmin-watch/status') return watch === 'down' ? json(res, 500, {}) : json(res, 200, watchStatus())
  if (path === '/signalk/v1/api/garmin-watch/units') {
    const auto = ([p, [, si]]) => [p, units === 'us' ? resolveAutoUnit(si, p, { targetUnit: US_UNITS[si] }, () => null) : defaultAutoUnit(si, p)]
    return json(res, 200, { followsServer: units !== 'none', units: Object.fromEntries(Object.entries(boat).map(auto)) })
  }
  if (path === '/signalk/v1/api/vessels/self/garminWatch/settings' && req.method === 'PUT') {
    if (!signedIn(req)) return json(res, 401, { state: 'COMPLETED', statusCode: 401, message: 'Not signed in' })
    let value
    try {
      value = JSON.parse(await body(req)).value
    } catch {
      return json(res, 400, { state: 'COMPLETED', statusCode: 400, message: 'Not JSON' })
    }
    const reply = handleSettingsPut(store, value)
    console.log(`PUT settings: ${reply.statusCode} ${reply.message}`)
    return json(res, reply.statusCode, reply)
  }
  if (path === '/skServer/loginStatus') {
    return json(res, 200, {
      status: signedIn(req) && !open ? 'loggedIn' : 'notLoggedIn',
      username: 'demo',
      authenticationRequired: !open,
      readOnlyAccess: true
    })
  }
  if (path === '/signalk/v1/auth/login' && req.method === 'POST') {
    const { password } = JSON.parse((await body(req)) || '{}')
    if (password !== 'demo') return json(res, 401, { message: 'Invalid username/password' })
    const token = Math.random().toString(36).slice(2)
    sessions.add(token)
    res.setHeader('Set-Cookie', `JAUTHENTICATION=${token}; Path=/; HttpOnly`)
    return json(res, 200, { token, timeToLive: 86400 })
  }
  json(res, 404, { error: `Nothing at ${path}` })
})

// Just enough WebSocket to send text frames: the stream only ever talks to the page.
server.on('upgrade', (req, socket) => {
  if (!req.url.startsWith('/signalk/v1/stream')) return socket.destroy()
  const accept = createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
  const send = (text) => {
    const payload = Buffer.from(text)
    const head = payload.length < 126 ? Buffer.from([0x81, payload.length]) : Buffer.from([0x81, 126, payload.length >> 8, payload.length & 255])
    socket.write(Buffer.concat([head, payload]))
  }
  const timer = setInterval(() => {
    wander()
    const timestamp = new Date().toISOString()
    send(JSON.stringify({ context: 'vessels.self', updates: [{ timestamp, values: Object.keys(boat).map((path) => ({ path, value: values[path] })) }] }))
  }, 1000)
  socket.on('close', () => clearInterval(timer))
  socket.on('error', () => clearInterval(timer))
  socket.on('data', (data) => {
    if ((data[0] & 0x0f) === 0x8) socket.end()
  })
})

server.listen(port, '127.0.0.1', () => {
  console.log(
    `Page editor: http://127.0.0.1:${port}/signalk-skerry-watch/  (settings in ${dir}${open ? ', no sign-in' : ', password "demo"'}` +
      `${courseProvider ? '' : ', no course provider'}${anchor === 'one' ? '' : `, anchor alarms: ${anchor}`})`
  )
})
