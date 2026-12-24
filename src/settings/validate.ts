import {
  AIS_SHOW,
  AisSettings,
  AisShow,
  DEFAULT_AIS,
  DIAL_FORMATS,
  LABEL_FORBIDDEN_CHARS,
  LABEL_MAX_LENGTH,
  LAYOUTS,
  Layout,
  MAX_ANCHOR_PAGES,
  MAX_COURSE_PAGES,
  MAX_DECIMALS,
  MAX_GLANCE_VALUES,
  MAX_NEARBY_METERS,
  MAX_PAGES,
  MIN_DECIMALS,
  Page,
  SCHEMA_VERSION,
  Slot,
  ValueFormat,
  WatchSettings,
  WatchUnit,
  aisField
} from './model'
import { UNITS } from '../format/units'

/*
 * Parsing and the rules. The phone app has its own version, and both
 * must accept and refuse the same documents: it checks before it sends, the plugin before it stores.
 */

/** One code per rule, the same names as in the phone app. */
export type Problem =
  | 'Malformed'
  | 'UnsupportedSchemaVersion'
  | 'Missing'
  | 'Blank'
  | 'NegativeConfigId'
  | 'NotPositive'
  | 'TooManyPages'
  | 'TooManyCoursePages'
  | 'TooManyAnchorPages'
  | 'TooManyGlanceValues'
  | 'DuplicatePageId'
  | 'UnknownLayout'
  | 'WrongSlotCount'
  | 'LabelTooLong'
  | 'LabelNotCapitals'
  | 'LabelForbiddenCharacter'
  | 'UnknownUnit'
  | 'UnknownFormat'
  | 'DecimalsOutOfRange'
  | 'AngleSideNeedsNoUnit'
  | 'DialNeedsSpeedThenAngle'
  | 'UnknownAisChoice'
  | 'NearbyDistanceOutOfRange'

export interface Issue {
  /** Where in the document, as a developer reads it: `pages[1].slots[0].label`. Empty for the whole. */
  where: string
  problem: Problem
  detail?: string
}

export type ParseResult = { ok: true; settings: WatchSettings } | { ok: false; issues: Issue[] }

/** One line for logs and for the `message` of a refused save. */
export function describeIssues(issues: Issue[]): string {
  return (
    'Invalid watch settings: ' +
    issues
      .map((i) => `${i.where || 'document'}: ${i.problem}${i.detail ? ` (${i.detail})` : ''}`)
      .join('; ')
  )
}

export function labelProblem(label: string): Problem | null {
  if (label.trim() === '') return 'Blank'
  if (label.length > LABEL_MAX_LENGTH) return 'LabelTooLong'
  if ([...label].some((c) => LABEL_FORBIDDEN_CHARS.includes(c))) return 'LabelForbiddenCharacter'
  if (label !== label.toUpperCase()) return 'LabelNotCapitals'
  return null
}

/**
 * The rules a well-formed document must pass. Returns every broken rule, not only the first. Empty means
 * valid. Zero pages is valid: a person may delete every page.
 */
export function validateSettings(settings: WatchSettings): Issue[] {
  const issues: Issue[] = []
  const issue = (where: string, problem: Problem, detail?: string) => issues.push({ where, problem, detail })

  if (settings.schemaVersion !== SCHEMA_VERSION) {
    issue('schemaVersion', 'UnsupportedSchemaVersion', String(settings.schemaVersion))
  }
  if (settings.configId < 0) issue('configId', 'NegativeConfigId', String(settings.configId))
  const age = settings.maxAgeSeconds
  if (age.default <= 0) issue('maxAgeSeconds.default', 'NotPositive', String(age.default))
  if (age.electrical <= 0) issue('maxAgeSeconds.electrical', 'NotPositive', String(age.electrical))
  if (age.tanks <= 0) issue('maxAgeSeconds.tanks', 'NotPositive', String(age.tanks))
  if (settings.pages.length > MAX_PAGES) issue('pages', 'TooManyPages', String(settings.pages.length))
  const coursePages = settings.pages.filter((p) => p.layout === 'course').length
  if (coursePages > MAX_COURSE_PAGES) issue('pages', 'TooManyCoursePages', String(coursePages))
  const anchorPages = settings.pages.filter((p) => p.layout === 'anchor').length
  if (anchorPages > MAX_ANCHOR_PAGES) issue('pages', 'TooManyAnchorPages', String(anchorPages))

  const checkSlot = (slot: Slot, at: string) => {
    if (slot.path.trim() === '') issue(`${at}.path`, 'Blank')
    const label = labelProblem(slot.label)
    if (label) issue(`${at}.label`, label, slot.label)
    if (!Number.isInteger(slot.decimals) || slot.decimals < MIN_DECIMALS || slot.decimals > MAX_DECIMALS) {
      issue(`${at}.decimals`, 'DecimalsOutOfRange', String(slot.decimals))
    }
    if (slot.format === 'angleSide' && slot.unit !== '') issue(`${at}.unit`, 'AngleSideNeedsNoUnit', slot.unit)
  }

  const glance = settings.glance ?? []
  if (glance.length > MAX_GLANCE_VALUES) issue('glance', 'TooManyGlanceValues', String(glance.length))
  glance.forEach((slot, s) => checkSlot(slot, `glance[${s}]`))

  if (settings.ais) {
    const { nearbyMeters } = settings.ais
    if (!Number.isInteger(nearbyMeters) || nearbyMeters < 1 || nearbyMeters > MAX_NEARBY_METERS) issue('ais.nearbyMeters', 'NearbyDistanceOutOfRange', String(nearbyMeters))
  }

  const seenIds = new Set<string>()
  settings.pages.forEach((page, p) => {
    const at = `pages[${p}]`
    if (page.id.trim() === '') {
      issue(`${at}.id`, 'Blank')
    } else if (seenIds.has(page.id)) {
      issue(`${at}.id`, 'DuplicatePageId', page.id)
    } else {
      seenIds.add(page.id)
    }
    if (page.name.trim() === '') issue(`${at}.name`, 'Blank')
    const expected = LAYOUTS[page.layout].slots
    if (page.slots.length !== expected) {
      issue(`${at}.slots`, 'WrongSlotCount', `${page.layout} takes ${expected}, got ${page.slots.length}`)
    }
    page.slots.forEach((slot, s) => {
      const slotAt = `${at}.slots[${s}]`
      checkSlot(slot, slotAt)
      if (page.layout === 'dial' && s < DIAL_FORMATS.length && slot.format !== DIAL_FORMATS[s]) {
        issue(`${slotAt}.format`, 'DialNeedsSpeedThenAngle', slot.format)
      }
    })
  })
  return issues
}

const LAYOUT_DEPENDENT: Problem[] = ['WrongSlotCount', 'DialNeedsSpeedThenAngle']

class MalformedError extends Error {}

/** Field readers that refuse the wrong JSON type, as the phone app does. */
function readInt(value: unknown, where: string): number | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'number' || !Number.isInteger(value)) throw new MalformedError(`${where}: not a whole number`)
  return value
}

function readString(value: unknown, where: string): string | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') throw new MalformedError(`${where}: not a string`)
  return value
}

function readBoolean(value: unknown, where: string): boolean | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'boolean') throw new MalformedError(`${where}: not true or false`)
  return value
}

function readObject(value: unknown, where: string): Record<string, unknown> | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'object' || Array.isArray(value)) throw new MalformedError(`${where}: not an object`)
  return value as Record<string, unknown>
}

function readArray(value: unknown, where: string): unknown[] | undefined {
  if (value === undefined || value === null) return undefined
  if (!Array.isArray(value)) throw new MalformedError(`${where}: not a list`)
  return value
}

/** Parses JSON text. Never throws: anything wrong comes back as issues. */
export function parseSettingsText(text: string): ParseResult {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch (e) {
    return { ok: false, issues: [{ where: '', problem: 'Malformed', detail: (e as Error).message }] }
  }
  return parseSettings(json)
}

/** Reads an already-parsed JSON value. Never throws. Unknown fields are ignored. */
export function parseSettings(json: unknown): ParseResult {
  try {
    return fromJson(json)
  } catch (e) {
    if (e instanceof MalformedError) {
      return { ok: false, issues: [{ where: '', problem: 'Malformed', detail: e.message }] }
    }
    throw e
  }
}

function fromJson(json: unknown): ParseResult {
  const doc = readObject(json, 'document')
  if (!doc) throw new MalformedError('document: not an object')
  const issues: Issue[] = []
  const missing = (where: string) => issues.push({ where, problem: 'Missing' })

  // A document from a newer schema may mean anything; say so rather than listing its fields as wrong.
  const schemaVersion = readInt(doc.schemaVersion, 'schemaVersion')
  if (schemaVersion === undefined) {
    missing('schemaVersion')
  } else if (schemaVersion !== SCHEMA_VERSION) {
    return {
      ok: false,
      issues: [{ where: 'schemaVersion', problem: 'UnsupportedSchemaVersion', detail: String(schemaVersion) }]
    }
  }

  let configId = readInt(doc.configId, 'configId')
  if (configId === undefined) {
    missing('configId')
    configId = 0
  }

  const ageDoc = readObject(doc.maxAgeSeconds, 'maxAgeSeconds')
  if (!ageDoc) missing('maxAgeSeconds')
  const ageField = (name: 'default' | 'electrical' | 'tanks'): number => {
    const v = ageDoc ? readInt(ageDoc[name], `maxAgeSeconds.${name}`) : undefined
    if (v === undefined) {
      if (ageDoc) missing(`maxAgeSeconds.${name}`)
      return 1
    }
    return v
  }
  const maxAgeSeconds = { default: ageField('default'), electrical: ageField('electrical'), tanks: ageField('tanks') }

  const readSlot = (rawSlot: unknown, slotAt: string): Slot => {
    const slot = readObject(rawSlot, slotAt)
    if (!slot) throw new MalformedError(`${slotAt}: not an object`)

    const path = readString(slot.path, `${slotAt}.path`)
    if (path === undefined) missing(`${slotAt}.path`)
    const label = readString(slot.label, `${slotAt}.label`)
    if (label === undefined) missing(`${slotAt}.label`)

    let unit: WatchUnit = ''
    const rawUnit = readString(slot.unit, `${slotAt}.unit`)
    if (rawUnit === undefined) {
      missing(`${slotAt}.unit`)
    } else if (UNITS.includes(rawUnit)) {
      unit = rawUnit
    } else {
      issues.push({ where: `${slotAt}.unit`, problem: 'UnknownUnit', detail: rawUnit })
    }

    const decimals = readInt(slot.decimals, `${slotAt}.decimals`)
    if (decimals === undefined) missing(`${slotAt}.decimals`)

    let format: ValueFormat = 'number'
    const rawFormat = readString(slot.format, `${slotAt}.format`)
    if (rawFormat === undefined) {
      missing(`${slotAt}.format`)
    } else if (rawFormat === 'number' || rawFormat === 'angleSide') {
      format = rawFormat
    } else {
      issues.push({ where: `${slotAt}.format`, problem: 'UnknownFormat', detail: rawFormat })
    }

    const showNumber = readBoolean(slot.showNumber, `${slotAt}.showNumber`)
    return { path: path ?? '', label: label ?? '', unit, decimals: decimals ?? 0, format, ...(showNumber ? { showNumber } : {}) }
  }

  /** Undefined when left out: the default. */
  const readAis = (raw: unknown): AisSettings | undefined => {
    const aisDoc = readObject(raw, 'ais')
    if (!aisDoc) return undefined
    let show: AisShow = DEFAULT_AIS.show
    const rawShow = readString(aisDoc.show, 'ais.show')
    if (rawShow === undefined) {
      missing('ais.show')
    } else if ((AIS_SHOW as readonly string[]).includes(rawShow)) {
      show = rawShow as AisShow
    } else {
      issues.push({ where: 'ais.show', problem: 'UnknownAisChoice', detail: rawShow })
    }
    const nearbyMeters = readInt(aisDoc.nearbyMeters, 'ais.nearbyMeters')
    if (nearbyMeters === undefined) missing('ais.nearbyMeters')
    return { show, nearbyMeters: nearbyMeters ?? DEFAULT_AIS.nearbyMeters }
  }

  const pageDocs = readArray(doc.pages, 'pages')
  if (!pageDocs) missing('pages')

  const pages: Page[] = (pageDocs ?? []).map((raw, p) => {
    const at = `pages[${p}]`
    const page = readObject(raw, at)
    if (!page) throw new MalformedError(`${at}: not an object`)

    let layout: Layout = 'one'
    const rawLayout = readString(page.layout, `${at}.layout`)
    if (rawLayout === undefined) {
      missing(`${at}.layout`)
    } else if (rawLayout in LAYOUTS) {
      layout = rawLayout as Layout
    } else {
      issues.push({ where: `${at}.layout`, problem: 'UnknownLayout', detail: rawLayout })
    }

    const slotDocs = readArray(page.slots, `${at}.slots`)
    if (!slotDocs) missing(`${at}.slots`)
    const slots = (slotDocs ?? []).map((rawSlot, s) => readSlot(rawSlot, `${at}.slots[${s}]`))

    const id = readString(page.id, `${at}.id`)
    if (id === undefined) missing(`${at}.id`)
    const name = readString(page.name, `${at}.name`)
    if (name === undefined) missing(`${at}.name`)
    return { id: id ?? '', name: name ?? '', layout, slots }
  })

  const glance = (readArray(doc.glance, 'glance') ?? []).map((raw, s) => readSlot(raw, `glance[${s}]`))

  const ais = aisField(readAis(doc.ais))

  const settings: WatchSettings = {
    schemaVersion: SCHEMA_VERSION,
    configId,
    maxAgeSeconds,
    pages,
    ...(glance.length ? { glance } : {}),
    ...(ais ? { ais } : {})
  }

  // Rule checks on top of the shape checks, skipping what a missing or unknown field already explains:
  // an empty label stood in for a missing one, and slots can't fit an unknown layout.
  const explained = new Set(issues.map((i) => i.where))
  for (const found of validateSettings(settings)) {
    const page = found.where.split('.')[0]
    if (explained.has(found.where)) continue
    if (LAYOUT_DEPENDENT.includes(found.problem) && explained.has(`${page}.layout`)) continue
    issues.push(found)
  }
  return issues.length === 0 ? { ok: true, settings } : { ok: false, issues }
}
