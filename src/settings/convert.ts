import { SCHEMA_VERSION } from './model'

/*
 * Saved settings from an older version of the plugin. Nobody's pages are thrown away because the plugin was updated:
 * whoever raises SCHEMA_VERSION adds the step from the version before it.
 */

type Json = Record<string, unknown>

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)

const slot = (path: string, label: string, unit: string, decimals: number, format: string): Json => ({ path, label, unit, decimals, format })

/** Version 2 has true wind on the dial, after the two slots it had. */
function addTrueWind(document: Json): Json {
  if (!Array.isArray(document.pages)) return document
  const pages = document.pages.map((page: unknown) => {
    if (!isObject(page) || page.layout !== 'dial' || !Array.isArray(page.slots) || page.slots.length !== 2) return page
    const speed: unknown = page.slots[0]
    const unit = isObject(speed) && typeof speed.unit === 'string' ? speed.unit : 'auto'
    const trueWind = [
      slot('environment.wind.speedTrue', 'TWS', unit, 1, 'number'),
      slot('environment.wind.angleTrueWater', 'TWA', '', 0, 'angleSide')
    ]
    return { ...page, slots: [...page.slots, ...trueWind] }
  })
  return { ...document, pages }
}

/** By the version it starts from. Each takes a document one version up. */
export const STEPS: Readonly<Record<number, (document: Json) => Json>> = { 1: addTrueWind }

/**
 * [json] as a document of [SCHEMA_VERSION], and the version it was; null when it isn't an older document. What comes
 * out still has to pass `parseSettings`: a step leaves anything it doesn't recognise as it is.
 */
export function convertOlder(json: unknown): { document: Json; from: number } | null {
  if (!isObject(json)) return null
  const from = json.schemaVersion
  if (typeof from !== 'number' || from >= SCHEMA_VERSION || !(from in STEPS)) return null
  let document = json
  for (let version = from; version < SCHEMA_VERSION; version++) {
    document = { ...STEPS[version](document), schemaVersion: version + 1 }
  }
  return { document, from }
}
