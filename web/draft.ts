import { AisSettings, AisShow, DEFAULT_AIS, DIAL_CHOICES, LAYOUTS, Layout, MAX_DECIMALS, MAX_GLANCE_VALUES, MIN_DECIMALS, Page, Slot, showsNumber } from '../src/settings/model'
import { AUTO, unitsFor } from '../src/format/units'
import { labelProblem } from '../src/settings/validate'
import { Catalog, DisplayChoice, defaultLabel } from './catalog'

/*
 * A page being edited: layout switching keeps the values that still fit,
 * and a page gets its name from its values until someone types one.
 */

/** What a slot is on its page, which names it on screen. */
export type Role = 'value' | 'top' | 'bottom' | 'large' | 'smallLeft' | 'smallRight' | 'middle' | 'needle' | 'below' | 'marker' | 'smallFirst' | 'smallSecond'

export const ROLES: Record<Layout, Role[]> = {
  one: ['value'],
  two: ['top', 'bottom'],
  three: ['large', 'smallLeft', 'smallRight'],
  dial: ['middle', 'needle', 'below', 'marker'],
  course: [],
  anchor: []
}

/** The glance's values: a large one, then two small ones that may be left out. */
export const GLANCE_ROLES: Role[] = ['large', 'smallFirst', 'smallSecond']

/** The slot's name on the edit screen, and the title of its Choose a value dialog. */
export const ROLE_NAMES: Record<Role, { slot: string; choose: string }> = {
  value: { slot: 'Value', choose: 'Value' },
  top: { slot: 'Top', choose: 'Top value' },
  bottom: { slot: 'Bottom', choose: 'Bottom value' },
  large: { slot: 'Large value', choose: 'Large value' },
  smallLeft: { slot: 'Small, left', choose: 'Small value, left' },
  smallRight: { slot: 'Small, right', choose: 'Small value, right' },
  middle: { slot: 'Middle', choose: 'Value in the middle' },
  needle: { slot: 'Needle', choose: 'Angle for the needle' },
  below: { slot: 'Below', choose: 'Value below' },
  marker: { slot: 'Marker', choose: 'Angle for the marker' },
  smallFirst: { slot: 'Small, first', choose: 'First small value' },
  smallSecond: { slot: 'Small, second', choose: 'Second small value' }
}

export const LAYOUT_NAMES: Record<Layout, string> = { one: '1 value', two: '2 values', three: '3 values', dial: 'Wind dial', course: 'Course', anchor: 'Anchor' }
export const LAYOUT_ORDER: Layout[] = ['one', 'two', 'three', 'dial', 'course', 'anchor']

/** The names a course page and an anchor page get until someone types one. */
export const COURSE_PAGE_NAME = 'Course'
export const ANCHOR_PAGE_NAME = 'Anchor'

export const isWindSpeed = (role: Role) => role === 'middle' || role === 'below'
export const isWindAngle = (role: Role) => role === 'needle' || role === 'marker'

/** Whether a path with [siUnit] can go in a slot playing [role]: the dial's speeds and angles take only those. */
export function roleAccepts(role: Role, siUnit: string | null): boolean {
  if (isWindSpeed(role)) return siUnit === 'm/s'
  if (isWindAngle(role)) return siUnit === 'rad'
  return true
}

export interface PageDraft {
  id: string
  name: string
  layout: Layout
  /** One entry per slot of the layout; null is a slot with no value chosen yet. */
  slots: Array<Slot | null>
  /** The values the page had before it became a course or anchor page, for switching back. Not saved. */
  setAside?: Slot[]
  /** False until someone types a name; until then the name follows the values. */
  nameEdited: boolean
}

export const toDraft = (page: Page): PageDraft => ({ ...page, slots: page.slots.map((s) => ({ ...s })), nameEdited: true })

/** The page this draft saves as, or null while a slot is empty, a label is bad or the name is blank. */
export function toPage(draft: PageDraft): Page | null {
  if (draft.name.trim() === '') return null
  if (draft.slots.length !== LAYOUTS[draft.layout].slots) return null
  if (draft.slots.some((s) => s === null || labelProblem(s.label) !== null)) return null
  return { id: draft.id, name: draft.name.trim(), layout: draft.layout, slots: draft.slots as Slot[] }
}

/** A fresh two-value page with an id no other page has. */
export function newPageDraft(existingIds: Set<string>, random: () => string = randomId): PageDraft {
  let id: string
  do {
    id = `page-${random()}`
  } while (existingIds.has(id))
  return { id, name: '', layout: 'two', slots: [null, null], nameEdited: false }
}

function randomId(): string {
  return Math.random().toString(16).slice(2, 10).padEnd(8, '0')
}

/** The name a page gets from its values while nobody has typed one. */
export function autoName(slots: Array<Slot | null>, catalog: Catalog, layout?: Layout): string {
  if (layout === 'course') return COURSE_PAGE_NAME
  if (layout === 'anchor') return ANCHOR_PAGE_NAME
  return slots
    .filter((s): s is Slot => s !== null)
    .map((s) => catalog.get(s.path)?.name ?? s.label)
    .join(' · ')
}

const withAutoName = (draft: PageDraft, catalog: Catalog): PageDraft =>
  draft.nameEdited ? draft : { ...draft, name: autoName(draft.slots, catalog, draft.layout) }

export const withName = (draft: PageDraft, name: string): PageDraft => ({ ...draft, name, nameEdited: true })

/** A slot for [path] in place of [previous], with a label from the path when the path changed. */
export function slotFor(previous: Slot | null, path: string, choice: DisplayChoice, decimals: number, catalog: Catalog): Slot {
  const label = previous && previous.path === path ? previous.label : defaultLabel(path, catalog.get(path)?.name ?? path)
  return {
    path,
    label,
    unit: choice.unit,
    decimals: Math.min(MAX_DECIMALS, Math.max(MIN_DECIMALS, decimals)),
    format: choice.format,
    ...(previous?.showNumber ? { showNumber: true } : {})
  }
}

/** Puts [path] in slot [index]. */
export function withSlot(draft: PageDraft, index: number, path: string, choice: DisplayChoice, decimals: number, catalog: Catalog): PageDraft {
  const slots = draft.slots.slice()
  slots[index] = slotFor(slots[index], path, choice, decimals, catalog)
  return withAutoName({ ...draft, slots }, catalog)
}

export function withLabel(draft: PageDraft, index: number, label: string): PageDraft {
  const slot = draft.slots[index]
  if (!slot) return draft
  const slots = draft.slots.slice()
  slots[index] = { ...slot, label }
  return { ...draft, slots }
}

/** Whether slot [index] of [draft] has a choice of being drawn as a number too: the dial's two small ones. */
export const numberIsAChoice = (draft: PageDraft, index: number): boolean => draft.layout === 'dial' && DIAL_CHOICES.includes(index)

/** Draws the value in slot [index] of a dial as a number too, or no longer. */
export function withNumber(draft: PageDraft, index: number, shown: boolean, catalog: Catalog): PageDraft {
  const slot = draft.slots[index]
  if (!slot || !numberIsAChoice(draft, index)) return draft
  const { showNumber: _, ...rest } = slot
  const slots = draft.slots.slice()
  // Its label field goes with the number, so a label that can't be saved must not stay behind.
  const label = labelProblem(slot.label) ? defaultLabel(slot.path, catalog.get(slot.path)?.name ?? slot.path) : slot.label
  slots[index] = shown ? { ...rest, showNumber: true } : { ...rest, label }
  return { ...draft, slots }
}

const DIAL_FALLBACK_PATHS = [
  'environment.wind.speedApparent',
  'environment.wind.angleApparent',
  'environment.wind.speedTrue',
  'environment.wind.angleTrueWater'
]
const SPEED_UNITS = new Set(unitsFor('m/s'))
const isSpeed = (slot: Slot, catalog: Catalog) =>
  slot.unit === AUTO ? catalog.get(slot.path)?.siUnit === 'm/s' : SPEED_UNITS.has(slot.unit)

/**
 * Switches layout, keeping the values that still fit:
 *
 * - One, two and three values keep the first values there are, in order.
 * - The course and anchor pages have no values: switching to one sets them aside, switching away brings them back.
 * - The dial puts the page's speeds in its speed slots and its angles (with side) in its angle slots, each in order,
 *   and fills a slot that nothing fits with apparent or true wind when the boat has it. Only the first is a number.
 */
export function withLayout(draft: PageDraft, layout: Layout, catalog: Catalog): PageDraft {
  if (layout === draft.layout) return draft
  const { setAside, ...page } = draft
  const chosen = setAside ?? draft.slots.filter((s): s is Slot => s !== null).map(({ showNumber: _, ...s }): Slot => s)
  if (LAYOUTS[layout].slots === 0) return withAutoName({ ...page, layout, slots: [], setAside: chosen }, catalog)
  let slots: Array<Slot | null>
  if (layout === 'dial') {
    const speeds = chosen.filter((s) => s.format === 'number' && isSpeed(s, catalog))
    const angles = chosen
      .filter((s) => s.format === 'angleSide' || catalog.get(s.path)?.siUnit === 'rad')
      .map((s): Slot => ({ ...s, unit: '', format: 'angleSide' }))
    slots = ROLES.dial.map((role, index) => (isWindAngle(role) ? angles : speeds).shift() ?? dialFallback(index, catalog))
  } else {
    slots = Array.from({ length: LAYOUTS[layout].slots }, (_, i) => chosen[i] ?? null)
  }
  return withAutoName({ ...page, layout, slots }, catalog)
}

function dialFallback(index: number, catalog: Catalog): Slot | null {
  const source = catalog.get(DIAL_FALLBACK_PATHS[index])
  if (!source) return null
  const label = defaultLabel(source.path, source.name)
  return isWindAngle(ROLES.dial[index])
    ? { path: source.path, label, unit: '', decimals: 0, format: 'angleSide' }
    : { path: source.path, label, unit: AUTO, decimals: 1, format: 'number' }
}

/** What stops a draft from saving, as a sentence for the person, or null when it can be saved. */
export function draftProblem(draft: PageDraft): string | null {
  const roles = ROLES[draft.layout]
  const empty = draft.slots.findIndex((s) => s === null)
  if (empty >= 0) return `Choose a value for ${ROLE_NAMES[roles[empty]].slot}.`
  if (draft.name.trim() === '') return 'Give the page a name.'
  for (let i = 0; i < draft.slots.length; i++) {
    const problem = labelProblem(draft.slots[i]!.label)
    if (problem) return `${ROLE_NAMES[roles[i]].slot}: ${labelProblemText(problem)}`
  }
  return null
}

/** The glance being edited: one entry per role, or null when the watch chooses its values. */
export type GlanceDraft = Array<Slot | null> | null

export const toGlanceDraft = (glance: Slot[] | undefined): GlanceDraft =>
  glance?.length ? GLANCE_ROLES.map((_, i) => (glance[i] ? { ...glance[i] } : null)) : null

/** The glance as it is saved: without its empty places, and undefined when the watch chooses. */
export function toGlance(draft: GlanceDraft): Slot[] | undefined {
  const chosen = draft?.filter((s): s is Slot => s !== null) ?? []
  return chosen.length ? chosen : undefined
}

const HEADING_PATH = 'navigation.headingMagnetic'

/** Those of a page's first two values that it draws as numbers: what the watch puts on the glance by itself. */
export const firstTwo = (page: PageDraft | undefined): Slot[] =>
  (page?.slots ?? []).slice(0, 2).filter((s, i): s is Slot => s !== null && showsNumber(page!.layout, s, i))

/** What the watch shows without a choice, to start choosing from: the heading and the first page's first two values. */
export function glanceStart(first: PageDraft | undefined, catalog: Catalog): Array<Slot | null> {
  const heading = catalog.get(HEADING_PATH)
  const slots = firstTwo(first).map(({ showNumber: _, ...s }) => s)
  if (heading) slots.unshift({ path: HEADING_PATH, label: defaultLabel(HEADING_PATH, heading.name), unit: '', decimals: 0, format: 'number' })
  return Array.from({ length: MAX_GLANCE_VALUES }, (_, i) => slots[i] ?? null)
}

/** What stops the glance from saving, or null. The small values may be left out, the large one not. */
export function glanceProblem(draft: GlanceDraft): string | null {
  if (!draft) return null
  if (!draft[0]) return `Choose a value for ${ROLE_NAMES.large.slot}, or let the watch choose.`
  for (let i = 0; i < draft.length; i++) {
    const problem = draft[i] ? labelProblem(draft[i]!.label) : null
    if (problem) return `${ROLE_NAMES[GLANCE_ROLES[i]].slot}: ${labelProblemText(problem)}`
  }
  return null
}

/** The choices for the AIS targets on the compass ring, in the order they are offered. */
export const AIS_NAMES: Record<AisShow, string> = { nearby: 'Nearby and warnings', warnings: 'Only warnings', off: 'Off' }

const METERS_PER_NM = 1852

/** The distances offered as nearby, in metres: 0.25 to 5 nautical miles. */
export const NEARBY_CHOICES = [463, 926, 1852, 3704, 9260]

/** Those, and [current] in its place when it is another one, saved from somewhere else. */
export const nearbyChoices = (current: number): number[] => [...new Set([...NEARBY_CHOICES, current])].sort((a, b) => a - b)

export const nearbyText = (meters: number): string => `${Number((meters / METERS_PER_NM).toFixed(2))} NM`

/** What is chosen for the AIS targets, on one line. */
export const aisSummary = (ais: AisSettings = DEFAULT_AIS): string =>
  ais.show === 'nearby' ? `${AIS_NAMES.nearby}, ${nearbyText(ais.nearbyMeters)}` : AIS_NAMES[ais.show]

export function labelProblemText(problem: string): string {
  switch (problem) {
    case 'Blank':
      return 'the label is empty.'
    case 'LabelTooLong':
      return 'the label is longer than 8 characters.'
    case 'LabelForbiddenCharacter':
      return 'the label can’t hold | ; , or @.'
    case 'LabelNotCapitals':
      return 'the label must be in capitals.'
    default:
      return 'the label can’t be used.'
  }
}
