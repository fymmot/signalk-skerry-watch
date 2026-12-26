#!/usr/bin/env node
/*
 * Builds the web app: web/main.ts to public/app.js, and web/index.html to public/index.html with a
 * fingerprint of each file in its address (app.js?v=1a2b3c4d). A browser may keep an old app.js after the plugin is
 * updated; a new address makes it fetch the new one.
 */
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
await build({
  entryPoints: [join(root, 'web/main.ts')],
  bundle: true,
  format: 'iife',
  target: ['es2020', 'safari15'],
  minify: true,
  sourcemap: true,
  outfile: join(root, 'public/app.js')
})

// Signal K's list of web apps looks for package.json's appIcon under public/, the App Store under the package itself.
const { appIcon } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).signalk
mkdirSync(dirname(join(root, 'public', appIcon)), { recursive: true })
copyFileSync(join(root, appIcon), join(root, 'public', appIcon))

let html = readFileSync(join(root, 'web/index.html'), 'utf8')
for (const file of ['app.js', 'app.css', 'logo.svg', 'favicon.svg']) {
  const version = createHash('sha256').update(readFileSync(join(root, 'public', file))).digest('hex').slice(0, 8)
  if (!html.includes(`"${file}"`)) throw new Error(`web/index.html doesn't use ${file}`)
  html = html.replaceAll(`"${file}"`, `"${file}?v=${version}"`)
}
writeFileSync(join(root, 'public/index.html'), html)
