import { formatSlot, formatValue } from '../src/format/formatter'
import { ZoneLevel, zoneLevel } from '../src/format/zones'
import { glanceValue } from '../src/format/glance'
import { AUTO, AutoUnit, convertAuto } from '../src/format/units'
import { defaultSettings } from '../src/settings/defaults'
import { AIS_SHOW, AisSettings, AisShow, DEFAULT_AIS, Layout, MAX_DECIMALS, MAX_PAGES, MIN_DECIMALS, NO_VALUE, Page, SCHEMA_VERSION, Slot, WatchSettings, aisField, showsNumber } from '../src/settings/model'
import { labelProblem, parseSettings, validateSettings } from '../src/settings/validate'
import {
  Catalog,
  DisplayChoice,
  applyValue,
  autoUnitFor,
  catalogFromTree,
  choiceName,
  defaultChoice,
  defaultDecimals,
  displayChoices,
  sanitizeLabelInput,
  valueGroups
} from './catalog'
import {
  AIS_NAMES,
  GLANCE_ROLES,
  GlanceDraft,
  LAYOUT_NAMES,
  LAYOUT_ORDER,
  PageDraft,
  ROLES,
  ROLE_NAMES,
  Role,
  aisSummary,
  draftProblem,
  firstTwo,
  glanceProblem,
  glanceStart,
  isWindAngle,
  isWindSpeed,
  labelProblemText,
  nearbyChoices,
  nearbyText,
  newPageDraft,
  numberIsAChoice,
  roleAccepts,
  slotFor,
  toDraft,
  toGlance,
  toGlanceDraft,
  toPage,
  withLabel,
  withLayout,
  withName,
  withNumber,
  withSlot
} from './draft'
import { EXAMPLE_ANCHOR, EXAMPLE_COURSE, aisSvg, drawPage, escapeXml as h, faceSvg, glanceSvg, splitNeedle } from './face'
import * as sk from './signalk'
import { watchAnnouncement, watchPanel } from './watchPanel'

/*
 * The page editor: the watch's pages, set up in a browser. Everything is kept in [state] and drawn
 * from it; text fields update the state without redrawing themselves, so typing never loses the caret.
 */

type Banner =
  | { kind: 'info'; text: string }
  | { kind: 'ok'; text: string }
  /** [anchor]: a page waits for an anchor alarm, so the message goes once it has one. */
  | { kind: 'error'; text: string; anchor?: boolean }
  | { kind: 'conflict' }
  | null

interface Snapshot {
  drafts: PageDraft[]
  glance: GlanceDraft
  ais: AisSettings
  selected: number
}

/** [state.selected] while the glance is being edited, not a page. */
const GLANCE = -1
/** The same for the AIS targets. */
const AIS = -2

const state = {
  loaded: false,
  noPlugin: false,
  /** The document on the server, null when none is saved. */
  stored: null as WatchSettings | null,
  /** What the drafts are compared with to tell unsaved changes: the stored pages, or the defaults. */
  baseline: null as WatchSettings | null,
  drafts: [] as PageDraft[],
  /** The values chosen for the glance, null while the watch chooses. */
  glance: null as GlanceDraft,
  /** The AIS targets on the compass ring. */
  ais: DEFAULT_AIS,
  /** The page being edited, [GLANCE] or [AIS]. */
  selected: 0,
  view: 'list' as 'list' | 'edit',
  catalog: new Map() as Catalog,
  live: false,
  /** What the automatic unit means for each value. */
  units: {} as Record<string, AutoUnit>,
  /** The server has unit preferences, which the automatic unit follows. */
  followsServer: false,
  /** The server has a course provider, so the Course layout is offered. A saved course page stays editable without. */
  courseProvider: false,
  /**
   * How many anchor alarm plugins the server has on, null when it didn't answer. A new anchor page can be saved only with
   * one; a saved anchor page stays editable without.
   */
  anchorAlarms: 0 as number | null,
  banner: null as Banner,
  saving: false,
  undo: [] as Snapshot[]
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

// ---- State changes -------------------------------------------------------------------------------------------------

function snapshot(): Snapshot {
  return { ...JSON.parse(JSON.stringify({ drafts: state.drafts, glance: state.glance, ais: state.ais })), selected: state.selected }
}

function change(mutate: () => void) {
  justSaved = false
  clearInfo()
  state.undo.push(snapshot())
  if (state.undo.length > 100) state.undo.shift()
  mutate()
  render()
}

function undo() {
  const last = state.undo.pop()
  if (!last) return
  clearInfo()
  state.drafts = last.drafts
  state.glance = last.glance
  state.ais = last.ais
  state.selected = Math.min(last.selected, Math.max(0, state.drafts.length - 1))
  render()
}

/** What an info banner says ("Deleted Wind.") stops being true with the next change. */
function clearInfo() {
  if (state.banner?.kind === 'info') state.banner = null
}

const current = (): PageDraft | null => state.drafts[state.selected] ?? null

/** The value slots being edited, a page's or the glance's, and what each is. */
const currentSlots = (): Array<Slot | null> => (state.selected === GLANCE ? state.glance : current()?.slots) ?? []
const currentRoles = (): Role[] => (state.selected === GLANCE ? GLANCE_ROLES : ROLES[current()?.layout ?? 'course'])

function setGlanceSlot(index: number, slot: Slot | null) {
  state.glance = GLANCE_ROLES.map((_, i) => (i === index ? slot : (state.glance?.[i] ?? null)))
}

function pagesOf(drafts: PageDraft[]): Array<Page | null> {
  return drafts.map(toPage)
}

/** Whether anything differs from the saved pages, or from the default ones when none are saved. */
function isChanged(): boolean {
  const saved = [state.baseline?.pages ?? [], toGlance(toGlanceDraft(state.baseline?.glance)), aisField(state.baseline?.ais)]
  return JSON.stringify([pagesOf(state.drafts), toGlance(state.glance), aisField(state.ais)]) !== JSON.stringify(saved)
}

// ---- Values --------------------------------------------------------------------------------------------------------

const ageSeconds = (at: number) => (at > 0 ? Math.max(0, (Date.now() - at) / 1000) : 0)

/** What the automatic unit means for [path]. */
const autoFor = (path: string): AutoUnit => autoUnitFor(state.units, path, state.catalog.get(path)?.siUnit ?? null)

/** The unit the watch prints for a value on [path] shown in [unit]. */
const unitShown = (path: string, unit: string): string => (unit === AUTO ? autoFor(path).text : unit)

const autoConverter = (path: string) => (value: number) => convertAuto(state.catalog.get(path)?.siUnit ?? null, autoFor(path), value)

/** The text the watch shows for [slot] right now. */
function slotText(slot: Slot | null): string {
  if (!slot) return NO_VALUE
  const source = state.catalog.get(slot.path)
  const maxAge = (state.baseline ?? state.stored ?? defaultSettings(new Set())).maxAgeSeconds
  return formatSlot(slot, source?.value ?? null, source?.siUnit ?? null, source ? ageSeconds(source.at) : 0, maxAge, autoConverter(slot.path), source?.timeout)
}

/** How the watch marks [slot] right now, by the path's zones on the server. */
function slotLevel(slot: Slot | null): ZoneLevel {
  const source = slot && state.catalog.get(slot.path)
  return source && slotText(slot) !== NO_VALUE ? zoneLevel(source.value, source.zones) : 0
}

const LEVEL_WORDS = ['', ', warning', ', alarm']

/** A value for a person to read: the watch's text without the dial part, and its unit. */
function readable(slot: Slot | null): string {
  if (!slot) return ''
  const shown = splitNeedle(slotText(slot)).shown
  const unit = unitShown(slot.path, slot.unit)
  return shown === NO_VALUE || !unit ? shown : `${shown} ${unit}`
}

/** The draft as a page the face can draw, an empty slot as a blank value. */
function facePage(draft: PageDraft): Page {
  const blank: Slot = { path: '', label: '', unit: '', decimals: 0, format: 'number' }
  return { id: draft.id, name: draft.name, layout: draft.layout, slots: draft.slots.map((s) => (s ? { ...s, unit: unitShown(s.path, s.unit) } : blank)) }
}

function faceLabel(draft: PageDraft): string {
  if (draft.layout === 'course') {
    return 'Watch preview, Course, with an example course: turn 62 degrees to starboard in 8 minutes, 0.8 nautical miles'
  }
  if (draft.layout === 'anchor') {
    return 'Watch preview, Anchor, with an example: the boat 23 metres from its anchor, inside an alarm radius of 35 metres'
  }
  const roles = ROLES[draft.layout]
  // An angle is a marker on the dial, with or without its number.
  const drawn = draft.slots.map((s, i) => !s || isWindAngle(roles[i]) || showsNumber(draft.layout, s, i))
  const parts = draft.slots.map((s, i) =>
    s ? `${s.label} ${readable(s) === NO_VALUE ? 'no value' : readable(s)}${LEVEL_WORDS[slotLevel(s)]}` : `${ROLE_NAMES[roles[i]].slot} not chosen`
  )
  return `Watch preview, ${LAYOUT_NAMES[draft.layout]}: ${parts.filter((_, i) => drawn[i]).join(', ')}`
}

/** The texts of a layout whose page is not made of values, as an example; null for the others. */
const EXAMPLES: Partial<Record<Layout, string[]>> = { course: EXAMPLE_COURSE, anchor: EXAMPLE_ANCHOR }
const faceTexts = (draft: PageDraft) => EXAMPLES[draft.layout] ?? draft.slots.map(slotText)

/** The preview face, or with [decorative] one hidden from screen readers. */
function face(draft: PageDraft, size: number, decorative = false): string {
  return faceSvg(facePage(draft), faceTexts(draft), size, decorative ? null : faceLabel(draft), draft.slots.map(slotLevel))
}

/** The glance's lines, the large one first, as the watch would show them if its app closed now. */
function glanceLines(): string[] {
  if (state.glance) {
    return state.glance.flatMap((s) => {
      if (!s) return []
      const { label, text } = glanceValue(s, slotText(s), unitShown(s.path, s.unit), state.catalog.get(s.path)?.siUnit ?? null)
      return [`${label} ${text}`]
    })
  }
  const first = state.drafts[0]
  const heading = state.catalog.get('navigation.headingMagnetic')
  const lines = heading ? [slotText({ path: heading.path, label: '', unit: '', decimals: 0, format: 'number' })].filter((t) => t !== NO_VALUE).map((t) => `${t}°`) : []
  if (first?.layout === 'course') lines.push(`${EXAMPLE_COURSE[0]} ${EXAMPLE_COURSE[1]} nm`)
  if (first?.layout === 'anchor') lines.push(`ANCHOR ${EXAMPLE_ANCHOR[1]} m`)
  for (const s of firstTwo(first)) lines.push(`${s.label} ${readable(s)}`)
  return lines
}

const glancePicture = (width: number, decorative = false) =>
  glanceSvg(glanceLines(), width, decorative ? null : `Glance preview: ${glanceLines().join(', ').replaceAll(NO_VALUE, 'no value') || 'empty'}`)

// ---- Drawing -------------------------------------------------------------------------------------------------------

function render() {
  const focused = document.activeElement instanceof HTMLElement ? document.activeElement.id : ''
  document.body.dataset.view = state.view
  document.body.toggleAttribute('data-no-plugin', state.noPlugin)
  document.body.toggleAttribute('data-not-loaded', !state.loaded)
  renderBanner()
  renderList()
  renderGlanceCard()
  renderAisCard()
  renderEditor()
  renderPreview()
  renderSaveBar()
  if (focused && document.activeElement?.id !== focused) document.getElementById(focused)?.focus()
}

function renderBanner() {
  // The plugin was turned on, or the page is no longer an anchor page.
  if (state.banner?.kind === 'error' && state.banner.anchor && !state.drafts.some((d) => anchorProblem(d))) state.banner = null
  const b = state.banner
  const el = $('banner')
  if (!b) {
    el.hidden = true
    el.innerHTML = ''
    return
  }
  el.hidden = false
  el.className = `banner ${b.kind}`
  if (b.kind === 'conflict') {
    el.innerHTML =
      '<p>Someone else saved while you were editing.</p>' +
      '<div class="row"><button type="button" id="conflict-load" class="plain">Load their pages</button>' +
      '<button type="button" id="conflict-overwrite" class="plain">Save mine over them</button></div>'
  } else {
    el.innerHTML = `<p>${h(b.text)}</p>`
  }
}

/** What the pages that are not made of values show, for screen readers. */
const PAGE_CONTENTS: Partial<Record<Layout, string>> = { course: 'next turn, time, distance', anchor: 'the boat, its anchor and the alarm radius' }

function renderList() {
  const list = $('page-list')
  if (!state.loaded) {
    list.innerHTML = ''
    $<HTMLButtonElement>('add-page').disabled = true
    return
  }
  list.innerHTML = state.drafts
    .map((d, i) => {
      const selected = i === state.selected
      const labels = PAGE_CONTENTS[d.layout] ?? d.slots.map((s) => (s ? s.label : 'not chosen')).join(', ')
      return (
        `<li class="page${selected ? ' selected' : ''}">` +
        `<button type="button" class="open" id="open-${i}" ${selected ? 'aria-current="true"' : ''}>` +
        `<span class="num" aria-hidden="true">${i + 1}</span>${face(d, 76, true)}` +
        `<span class="name">${h(d.name || 'New page')}</span><span class="sr">. ${h(LAYOUT_NAMES[d.layout])}: ${h(labels)}</span></button>` +
        `<span class="moves"><button type="button" class="icon" id="up-${i}" aria-label="Move ${h(d.name || 'page')} up" ${i === 0 ? 'disabled' : ''}>↑</button>` +
        `<button type="button" class="icon" id="down-${i}" aria-label="Move ${h(d.name || 'page')} down" ${i === state.drafts.length - 1 ? 'disabled' : ''}>↓</button></span></li>`
      )
    })
    .join('')
  const empty = $('pages-empty')
  empty.hidden = state.drafts.length > 0
  const full = state.drafts.length >= MAX_PAGES
  $<HTMLButtonElement>('add-page').disabled = full
  $('pages-full').hidden = !full
}

function renderGlanceCard() {
  if (!state.loaded || state.noPlugin) {
    $('glance-card').innerHTML = ''
    return
  }
  const selected = state.selected === GLANCE
  const what = state.glance?.flatMap((s) => (s ? [s.label] : [])).join(', ')
  $('glance-card').innerHTML =
    `<div class="page${selected ? ' selected' : ''}"><button type="button" class="open" id="open-glance" ${selected ? 'aria-current="true"' : ''}>` +
    `${glancePicture(140, true)}<span class="meta"><span class="sr">Glance: </span>${state.glance ? 'Your choice' : 'Automatic'}${what ? `<span class="sr">, ${h(what)}</span>` : ''}</span></button></div>`
}

function renderAisCard() {
  if (!state.loaded || state.noPlugin) {
    $('ais-card').innerHTML = ''
    return
  }
  const selected = state.selected === AIS
  $('ais-card').innerHTML =
    `<div class="page${selected ? ' selected' : ''}"><button type="button" class="open" id="open-ais" ${selected ? 'aria-current="true"' : ''}>` +
    `${aisSvg(state.ais.show, 76, null)}<span class="meta"><span class="sr">AIS targets: </span>${h(aisSummary(state.ais))}</span></button></div>`
}

/** Under a label field: what is wrong with it. The field itself keeps to 8 capitals, which only a screen reader needs told. */
const labelHint = (problem: ReturnType<typeof labelProblem>): string => (problem ? cap(labelProblemText(problem)) : 'Up to 8 capitals.')

/**
 * One value to choose, with its label on the watch. [optional]: it can be taken away again. [numberChoice]: it is drawn
 * as a number only when asked for, and has a label only then.
 */
function slotRow(s: Slot | null, i: number, role: Role, optional: boolean, numberChoice = false): string {
  const source = s ? state.catalog.get(s.path) : undefined
  const problem = s ? labelProblem(s.label) : null
  const name = ROLE_NAMES[role].slot
  const what = s
    ? `<span class="what">${h(source?.name ?? s.path)}</span>`
    : `<span class="what empty">Choose a value${optional ? ' (optional)' : ''}</span>`
  const number =
    s && numberChoice
      ? `<label class="check" for="number-${i}"><input type="checkbox" id="number-${i}" ${s.showNumber ? 'checked' : ''}>Show number<span class="sr"> for ${h(name)}</span></label>`
      : ''
  const label = s && (!numberChoice || s.showNumber)
    ? `<label class="field" for="label-${i}">Label<span class="sr"> for ${h(name)}</span>` +
      `<input type="text" id="label-${i}" data-slot="${i}" value="${h(s.label)}" maxlength="8" autocomplete="off" autocapitalize="characters" spellcheck="false" ` +
      `aria-describedby="label-${i}-hint"${problem ? ' aria-invalid="true"' : ''}></label>` +
      `<p class="hint ${problem ? 'error' : 'sr'}" id="label-${i}-hint">${h(labelHint(problem))}</p>` +
      (optional ? `<button type="button" class="danger" id="remove-${i}">Remove<span class="sr"> ${h(name)}</span></button>` : '')
    : ''
  return (
    `<div class="slot"><button type="button" class="choose" id="slot-${i}" aria-describedby="slot-${i}-now">` +
    `<span class="role">${h(name)}</span>${what}</button>` +
    `<span class="now" id="slot-${i}-now">${s ? h(readable(s)) : ''}</span><div class="labelbox">${number}${label}</div></div>`
  )
}

function renderGlanceEditor() {
  $('edit-title').textContent = 'Glance'
  const choice = (value: string, text: string, checked: boolean) =>
    `<label class="seg"><input type="radio" name="glance-by" id="glance-${value}" value="${value}" ${checked ? 'checked' : ''}><span>${text}</span></label>`
  $('editor').innerHTML =
    '<p class="hint">Updates when you close the watch app. The vívoactive 4S has no glances.</p>' +
    `<fieldset class="layouts"><legend>Values</legend><div class="segs">${choice('watch', 'Automatic', !state.glance)}${choice('you', 'Your choice', !!state.glance)}</div></fieldset>` +
    (state.glance
      ? `<div class="slots">${GLANCE_ROLES.map((role, i) => slotRow(state.glance![i], i, role, i > 0)).join('')}</div>`
      : '')
}

function renderAisEditor() {
  $('edit-title').textContent = 'AIS targets'
  const { show, nearbyMeters } = state.ais
  const choices = AIS_SHOW.map(
    (value) =>
      `<label class="seg"><input type="radio" name="ais-show" id="ais-${value}" value="${value}" ${value === show ? 'checked' : ''}><span>${h(AIS_NAMES[value])}</span></label>`
  ).join('')
  const distances = nearbyChoices(nearbyMeters)
    .map((m) => `<option value="${m}" ${m === nearbyMeters ? 'selected' : ''}>${nearbyText(m)}</option>`)
    .join('')
  $('editor').innerHTML =
    '<p class="hint">Dots on the compass ring that point at other vessels. They show while the ring follows the watch’s compass.</p>' +
    `<fieldset class="layouts ships"><legend>Vessels to show</legend><div class="segs">${choices}</div></fieldset>` +
    (show === 'nearby' ? `<label class="field" for="ais-distance">Nearby means within<select id="ais-distance">${distances}</select></label>` : '') +
    (show === 'off' ? '' : '<p class="hint">Warnings come from the CPA plugin on your server, with the limits you set there.</p>')
}

function renderEditor() {
  $('edit').hidden = state.loaded && state.selected >= 0 && !current()
  if (state.selected === AIS && state.loaded) {
    renderAisEditor()
    return
  }
  if (state.selected === GLANCE && state.loaded) {
    renderGlanceEditor()
    return
  }
  const pane = $('editor')
  const d = current()
  if (!d) {
    pane.innerHTML = ''
    $('edit-title').textContent = 'Edit page'
    return
  }
  $('edit-title').textContent = d.name || 'New page'
  const roles = ROLES[d.layout]
  // The Course layout only where the server has something for it. Anchor is there for all, and says what it needs before
  // it can be saved. One page each.
  const offered = (l: Layout) => l !== 'course' || state.courseProvider
  const taken = (['course', 'anchor'] as const).filter((l) => l !== d.layout && state.drafts.some((other) => other.layout === l))
  const layouts = LAYOUT_ORDER.filter((l) => offered(l) || d.layout === l)
    .map((l) => {
      const off = taken.some((other) => other === l)
      return (
        `<label class="seg${off ? ' off' : ''}"><input type="radio" name="layout" id="layout-${l}" value="${l}" ${l === d.layout ? 'checked' : ''}` +
        `${off ? ` disabled aria-describedby="${l}-taken"` : ''}><span>${h(LAYOUT_NAMES[l])}</span></label>`
      )
    })
    .join('')
  const layoutNote = taken
    .filter(offered)
    .map((l) => `<p class="hint" id="${l}-taken">Only one page can show the ${l}.</p>`)
    .join('')
  const slots = d.slots.map((s, i) => slotRow(s, i, roles[i], false, numberIsAChoice(d, i))).join('')
  pane.innerHTML =
    `<label class="field" for="page-name">Page name<input type="text" id="page-name" value="${h(d.name)}" autocomplete="off"></label>` +
    `<fieldset class="layouts"><legend>Layout</legend><div class="segs">${layouts}</div>${layoutNote}</fieldset>` +
    (d.layout === 'course' ? courseText() : d.layout === 'anchor' ? anchorText(d) : `<div class="slots">${slots}</div>`) +
    '<button type="button" class="danger" id="delete-page">Delete page</button>'
}

const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** What a course page shows, in place of the value slots it doesn't have. */
function courseText(): string {
  const noProvider = state.courseProvider
    ? ''
    : '<p class="hint error">No course provider. Turn on “Course Data provider” under Server › Plugin Config.</p>'
  return `<p class="hint">Follows the active course in Signal K.</p>${noProvider}`
}

/** What stops [page] from being saved: it is to become an anchor page, and the server isn't known to have an anchor alarm. */
function anchorProblem(page: PageDraft): string | null {
  if (page.layout !== 'anchor' || state.stored?.pages.some((p) => p.id === page.id && p.layout === 'anchor')) return null
  if (state.anchorAlarms === null) return 'Couldn’t check if your boat has an anchor alarm. Connect to the Signal K server to save this page.'
  if (state.anchorAlarms > 0) return null
  return 'An anchor page needs an anchor alarm. Install and turn on Anchor Alarm or Hoeken’s Anchor Alarm in Signal K to save this page.'
}

/** What is wrong with the anchor alarms, for the anchor page [page]. */
function anchorNote(page: PageDraft): string {
  const count = state.anchorAlarms ?? 1
  return (
    anchorProblem(page) ??
    (count === 0
      ? 'No anchor alarm. Install and turn on Anchor Alarm or Hoeken’s Anchor Alarm in Signal K.'
      : count > 1
        ? 'Two anchor alarms are on, and they write over each other. Turn one off under Server › Plugin Config.'
        : '')
  )
}

/** The same for the anchor page. */
function anchorText(page: PageDraft): string {
  return `<p class="hint error" id="anchor-note" role="status">${h(anchorNote(page))}</p><p class="hint">Shows the anchor alarm in Signal K. Drop the anchor and set the radius there. The watch buzzes if the boat goes outside, but only while the watch app is open and connected. Keep the plugin’s own alarm on.</p>`
}

const NOT_LIVE = '<p class="hint">No values from the boat right now</p>'

function renderPreview() {
  const d = current()
  const box = $('preview')
  if (state.selected === GLANCE && state.loaded) {
    box.innerHTML = glancePicture(300) + (state.live ? '' : NOT_LIVE)
    return
  }
  if (state.selected === AIS && state.loaded) {
    const seen = {
      nearby: 'one red, one orange and two small grey dots for vessels',
      warnings: 'one red and one orange dot for vessels',
      off: 'no vessels'
    }[state.ais.show]
    box.innerHTML = aisSvg(state.ais.show, 260, `Preview of the compass ring with ${seen}`) + (state.ais.show === 'off' ? '' : '<p class="hint">Example vessels</p>')
    return
  }
  if (!d) {
    box.innerHTML = ''
    return
  }
  box.innerHTML = face(d, 260) + (d.layout === 'course' ? '<p class="hint">Example course</p>' : d.layout === 'anchor' ? '<p class="hint">Example anchorage</p>' : state.live ? '' : NOT_LIVE)
}

/** True from a save until the next change, for the save bar's message. */
let justSaved = false

function renderSaveBar() {
  const status = $('save-status')
  const save = $<HTMLButtonElement>('save')
  $<HTMLButtonElement>('undo').disabled = state.undo.length === 0 || state.saving
  save.disabled = state.saving || !state.loaded || state.noPlugin
  save.textContent = state.saving ? 'Saving…' : 'Save'
  if (!state.loaded || state.noPlugin) status.textContent = ''
  else if (isChanged()) status.textContent = 'Unsaved changes'
  else if (!state.stored) status.textContent = 'Default pages, not saved'
  else status.textContent = justSaved ? 'Saved' : ''
}

/** Live values move the faces and the "now" readings only, never a field someone is typing in. */
function renderLive() {
  if (!state.loaded) return
  state.drafts.forEach((d, i) => {
    const old = document.querySelector(`#open-${i} svg.face`)
    if (old) old.outerHTML = face(d, 76, true)
  })
  const glance = document.querySelector('#open-glance svg.glance')
  if (glance) glance.outerHTML = glancePicture(140, true)
  currentSlots().forEach((s, i) => {
    const now = document.getElementById(`slot-${i}-now`)
    if (now) now.textContent = readable(s)
  })
  renderPreview()
  renderScreens()
}

// ---- Events --------------------------------------------------------------------------------------------------------

/** One undo step per visit to a text field, not one per key. */
let typingSnapshotTaken = false

function onClick(event: Event) {
  const target = (event.target as HTMLElement).closest('button')
  if (!target) return
  const id = target.id
  let m: RegExpMatchArray | null
  if ((m = id.match(/^open-(\d+)$/))) {
    state.selected = Number(m[1])
    state.view = 'edit'
    render()
    $('edit-title').focus()
  } else if ((m = id.match(/^(up|down)-(\d+)$/))) {
    const from = Number(m[2])
    const to = m[1] === 'up' ? from - 1 : from + 1
    change(() => {
      const [page] = state.drafts.splice(from, 1)
      state.drafts.splice(to, 0, page)
      state.selected = to
    })
    const again = document.getElementById(`${m[1]}-${to}`) as HTMLButtonElement | null
    ;(again && !again.disabled ? again : document.getElementById(`open-${to}`))?.focus()
  } else if (id === 'open-glance') {
    state.selected = GLANCE
    state.view = 'edit'
    render()
    $('edit-title').focus()
  } else if (id === 'open-ais') {
    state.selected = AIS
    state.view = 'edit'
    render()
    $('edit-title').focus()
  } else if ((m = id.match(/^remove-(\d+)$/))) {
    const index = Number(m[1])
    change(() => setGlanceSlot(index, null))
    $(`slot-${index}`).focus()
  } else if ((m = id.match(/^slot-(\d+)$/))) {
    openChooser(Number(m[1]))
  } else if (id === 'add-page') {
    change(() => {
      state.drafts.push(newPageDraft(new Set(state.drafts.map((d) => d.id))))
      state.selected = state.drafts.length - 1
      state.view = 'edit'
    })
    $('slot-0').focus()
  } else if (id === 'delete-page') {
    const name = current()?.name || 'the page'
    change(() => {
      state.drafts.splice(state.selected, 1)
      state.selected = Math.max(0, Math.min(state.selected, state.drafts.length - 1))
      state.view = 'list'
    })
    state.banner = { kind: 'info', text: `Deleted ${name}.` }
    renderBanner()
    $('pages-title').focus()
  } else if (id === 'back') {
    state.view = 'list'
    render()
    document.getElementById(state.selected === GLANCE ? 'open-glance' : state.selected === AIS ? 'open-ais' : `open-${state.selected}`)?.focus()
  } else if (id === 'undo') {
    undo()
  } else if (id === 'save') {
    void save(false)
  } else if (id === 'conflict-load') {
    void load(true)
  } else if (id === 'conflict-overwrite') {
    void save(true)
  }
}

function onInput(event: Event) {
  const input = event.target as HTMLInputElement
  if (input.name === 'glance-by') {
    change(() => {
      state.glance = input.value === 'you' ? glanceStart(state.drafts[0], state.catalog) : null
    })
    return
  }
  if (input.name === 'ais-show') {
    change(() => {
      state.ais = { ...state.ais, show: input.value as AisShow }
    })
    return
  }
  if (input.id === 'ais-distance') {
    change(() => {
      state.ais = { ...state.ais, nearbyMeters: Number(input.value) }
    })
    return
  }
  const d = current()
  if (!d && state.selected !== GLANCE) return
  if (input.id === 'page-name' || input.dataset.slot !== undefined) {
    justSaved = false
    if (!typingSnapshotTaken) {
      state.undo.push(snapshot())
      typingSnapshotTaken = true
    }
  }
  if (input.id === 'page-name' && d) {
    state.drafts[state.selected] = withName(d, input.value)
    $('edit-title').textContent = input.value || 'New page'
  } else if (input.dataset.slot !== undefined) {
    const index = Number(input.dataset.slot)
    const clean = sanitizeLabelInput(input.value)
    if (clean !== input.value) {
      const caret = Math.min(clean.length, input.selectionStart ?? clean.length)
      input.value = clean
      input.setSelectionRange(caret, caret)
    }
    if (d) state.drafts[state.selected] = withLabel(d, index, clean)
    else if (state.glance?.[index]) setGlanceSlot(index, { ...state.glance[index], label: clean })
    const problem = labelProblem(clean)
    const hint = $(`label-${index}-hint`)
    hint.textContent = labelHint(problem)
    hint.className = `hint ${problem ? 'error' : 'sr'}`
    if (problem) input.setAttribute('aria-invalid', 'true')
    else input.removeAttribute('aria-invalid')
  } else if (input.id.startsWith('number-') && d) {
    change(() => {
      state.drafts[state.selected] = withNumber(d, Number(input.id.slice('number-'.length)), input.checked, state.catalog)
    })
    return
  } else if (input.name === 'layout' && d) {
    change(() => {
      state.drafts[state.selected] = withLayout(d, input.value as Layout, state.catalog)
    })
    if (input.value === 'anchor') void askForAnchorAlarm()
    return
  } else {
    return
  }
  renderList()
  renderGlanceCard()
  renderPreview()
  renderSaveBar()
  $('undo').toggleAttribute('disabled', state.undo.length === 0)
}

/** Asks the server again, as someone may just have turned the plugin on or off. Changes only the note, never a field someone is typing in. */
async function askForAnchorAlarm() {
  state.anchorAlarms = await sk.countAnchorAlarms()
  if (state.banner?.kind === 'error' && state.banner.anchor) renderBanner()
  const page = current()
  const note = document.getElementById('anchor-note')
  if (!page || !note) return
  const text = anchorNote(page)
  if (note.textContent !== text) note.textContent = text
}

/** The same while a new anchor page waits for the plugin, which may be turned on in another tab or on another device. */
function recheckAnchorAlarm() {
  if (state.loaded && !document.hidden && state.drafts.some((d) => anchorProblem(d))) void askForAnchorAlarm()
}

// ---- Choose a value ------------------------------------------------------------------------------------------------

const chooser = {
  slot: 0,
  path: null as string | null,
  choice: null as DisplayChoice | null,
  decimals: 1,
  query: ''
}

function openChooser(slot: number) {
  const existing = currentSlots()[slot]
  chooser.slot = slot
  chooser.path = existing?.path ?? null
  chooser.choice = existing ? { unit: existing.unit, format: existing.format } : null
  chooser.decimals = existing?.decimals ?? 1
  chooser.query = ''
  const role = currentRoles()[slot]
  $('choose-title').textContent = ROLE_NAMES[role].choose
  $('choose-hint').textContent = isWindAngle(role) ? 'Angles only' : isWindSpeed(role) ? 'Speeds only' : ''
  $('choose-hint').hidden = !$('choose-hint').textContent
  $<HTMLInputElement>('choose-search').value = ''
  renderChooser()
  const dialog = $<HTMLDialogElement>('choose')
  dialog.showModal()
  const checked = dialog.querySelector<HTMLInputElement>('input[name="choose-path"]:checked')
  ;(checked ?? $('choose-search')).focus()
  checked?.scrollIntoView({ block: 'center' })
}

function chooserRole() {
  return currentRoles()[chooser.slot]
}

function renderChooser() {
  const role = chooserRole()
  const groups = valueGroups(state.catalog.values(), (si) => roleAccepts(role, si), chooser.query)
  const angleOnly = isWindAngle(role)
  const rows = groups
    .map(
      (g) =>
        `<fieldset class="group"><legend>${h(g.title)}</legend>` +
        g.sources
          .map((s, i) => {
            const choice = chooser.path === s.path && chooser.choice ? chooser.choice : defaultChoice(s.path, s.siUnit, angleOnly)
            const decimals = chooser.path === s.path ? chooser.decimals : defaultDecimals(choice, s.siUnit, autoFor(s.path))
            const text = splitNeedle(formatValue({ ...choice, decimals }, s.value, s.siUnit, ageSeconds(s.at), 60, autoConverter(s.path))).shown
            const unit = unitShown(s.path, choice.unit)
            const shown = text === NO_VALUE ? 'No recent value' : unit ? `${text} ${unit}` : text
            const id = `path-${g.key}-${i}`
            return (
              `<label class="option" for="${h(id)}"><input type="radio" name="choose-path" id="${h(id)}" value="${h(s.path)}" ${chooser.path === s.path ? 'checked' : ''}>` +
              `<span class="text"><span class="what">${h(s.name)}</span><span class="path">${h(s.path)}</span></span>` +
              `<span class="reading${text === NO_VALUE ? ' none' : ''}">${h(shown)}</span></label>`
            )
          })
          .join('') +
        '</fieldset>'
    )
    .join('')
  const none = state.catalog.size === 0 ? 'No values from the boat yet.' : 'No values match your search.'
  $('choose-list').innerHTML = rows || `<p class="hint">${h(none)}</p>`
  renderHowToShow()
}

function renderHowToShow() {
  const box = $('choose-how')
  const source = chooser.path ? state.catalog.get(chooser.path) : undefined
  if (!chooser.path) {
    box.innerHTML = ''
    $<HTMLButtonElement>('choose-use').disabled = true
    return
  }
  $<HTMLButtonElement>('choose-use').disabled = false
  const siUnit = source?.siUnit ?? null
  const choices = displayChoices(siUnit, isWindAngle(chooserRole()))
  const chosen = chooser.choice ?? choices[0]
  const auto = autoFor(chooser.path)
  const isChosen = (c: DisplayChoice) => c.unit === chosen.unit && c.format === chosen.format
  let how: string
  if (siUnit === 'rad') {
    how =
      choices.length > 1
        ? '<fieldset><legend>Show as</legend><div class="segs">' +
          choices
            .map(
              (c, i) =>
                `<label class="seg"><input type="radio" name="show-as" id="show-${i}" value="${i}" ${isChosen(c) ? 'checked' : ''}><span>${h(choiceName(c, siUnit, auto))}</span></label>`
            )
            .join('') +
          '</div></fieldset>'
        : ''
  } else {
    // A saved unit the value can't be shown in stays visible, so nothing changes by looking.
    const stray = choices.some(isChosen) ? '' : `<option value="-1" selected>${h(choiceName(chosen, siUnit, auto))}</option>`
    how =
      `<label class="field" for="show-as">Unit<select name="show-as" id="show-as"${state.followsServer ? '' : ' aria-describedby="show-as-hint"'}>${stray}` +
      choices.map((c, i) => `<option value="${i}" ${isChosen(c) ? 'selected' : ''}>${h(choiceName(c, siUnit, auto))}</option>`).join('') +
      '</select></label>' +
      (state.followsServer ? '' : '<p class="hint" id="show-as-hint">Update Signal K to 2.34 or later to use its unit preferences.</p>')
  }
  const decimals = [] as string[]
  for (let n = MIN_DECIMALS; n <= MAX_DECIMALS; n++) {
    decimals.push(
      `<label class="seg"><input type="radio" name="decimals" id="decimals-${n}" value="${n}" ${n === chooser.decimals ? 'checked' : ''}><span>${n}</span></label>`
    )
  }
  box.innerHTML =
    `<div>${how}</div><fieldset><legend>Decimals</legend><div class="segs">${decimals.join('')}</div></fieldset>`
}

function onChooserInput(event: Event) {
  const input = event.target as HTMLInputElement
  if (input.id === 'choose-search') {
    chooser.query = input.value
    renderChooser()
  } else if (input.name === 'choose-path') {
    const source = state.catalog.get(input.value)
    const existing = currentSlots()[chooser.slot]
    const keep = existing && existing.path === input.value
    chooser.path = input.value
    chooser.choice = keep ? { unit: existing.unit, format: existing.format } : defaultChoice(input.value, source?.siUnit ?? null, isWindAngle(chooserRole()))
    chooser.decimals = keep ? existing.decimals : defaultDecimals(chooser.choice, source?.siUnit ?? null, autoFor(input.value))
    renderHowToShow()
  } else if (input.name === 'show-as') {
    const source = chooser.path ? state.catalog.get(chooser.path) : undefined
    const siUnit = source?.siUnit ?? null
    const choice = displayChoices(siUnit, isWindAngle(chooserRole()))[Number(input.value)]
    if (!choice || !chooser.path) return
    // Another unit needs other decimals: 1013 hPa, 29.92 inHg. The same unit under another name keeps them.
    const shownBefore = chooser.choice ? unitShown(chooser.path, chooser.choice.unit) : ''
    if (unitShown(chooser.path, choice.unit) !== shownBefore) chooser.decimals = defaultDecimals(choice, siUnit, autoFor(chooser.path))
    chooser.choice = choice
    renderChooser()
    $(input.id)?.focus()
  } else if (input.name === 'decimals') {
    chooser.decimals = Number(input.value)
    renderChooser()
    $(input.id)?.focus()
  }
}

function useChosen() {
  const d = current()
  if (!chooser.path) return
  const source = state.catalog.get(chooser.path)
  const choice = chooser.choice ?? defaultChoice(chooser.path, source?.siUnit ?? null, isWindAngle(chooserRole()))
  const slot = chooser.slot
  $<HTMLDialogElement>('choose').close()
  change(() => {
    if (d) state.drafts[state.selected] = withSlot(d, slot, chooser.path!, choice, chooser.decimals, state.catalog)
    else setGlanceSlot(slot, slotFor(state.glance?.[slot] ?? null, chooser.path!, choice, chooser.decimals, state.catalog))
  })
  $(`slot-${slot}`).focus()
}

// ---- Loading and saving --------------------------------------------------------------------------------------------

function availablePaths(): Set<string> {
  return new Set(state.catalog.keys())
}

async function load(afterConflict: boolean) {
  const read = await sk.readSettings()
  state.noPlugin = false
  if (read.kind === 'noPlugin') {
    state.noPlugin = true
    state.banner = { kind: 'error', text: 'The watch plugin isn’t running. Turn on “Skerry Watch” under Server › Plugin Config, then reload this page.' }
    state.loaded = true
    render()
    return
  }
  if (read.kind === 'failed' || read.kind === 'notAllowed') {
    state.banner = {
      kind: 'error',
      text: read.kind === 'notAllowed' ? 'Sign in to the Signal K server to see the watch pages, then reload this page.' : `Couldn’t read the watch pages: ${read.message}. Reload to try again.`
    }
    render()
    return
  }
  let stored: WatchSettings | null = null
  if (read.kind === 'saved') {
    const parsed = parseSettings(read.document)
    if (!parsed.ok) {
      // Not the same as nothing saved: offering the default pages here would invite saving over the real ones.
      state.loaded = false
      state.banner = {
        kind: 'error',
        text: 'The boat has saved pages that this version of the plugin can’t read. Nothing has been changed. Reload this page. If that doesn’t help, update the plugin.'
      }
      render()
      return
    }
    stored = parsed.settings
  }
  state.stored = stored
  state.baseline = stored ?? defaultSettings(availablePaths())
  state.drafts = state.baseline.pages.map(toDraft)
  state.glance = toGlanceDraft(state.baseline.glance)
  state.ais = state.baseline.ais ?? DEFAULT_AIS
  state.selected = Math.min(state.selected, Math.max(0, state.drafts.length - 1))
  state.undo = []
  state.loaded = true
  state.banner = afterConflict
    ? { kind: 'info', text: 'Loaded their pages.' }
    : null
  render()
}

/** The first page that can't be saved, or the glance, as a message, with it selected. */
function firstProblem(): string | null {
  for (let i = 0; i < state.drafts.length; i++) {
    const problem = draftProblem(state.drafts[i]) ?? anchorProblem(state.drafts[i])
    if (problem) {
      state.selected = i
      state.view = 'edit'
      return `Page ${i + 1}${state.drafts[i].name ? `, ${state.drafts[i].name}` : ''}: ${problem}`
    }
  }
  const problem = glanceProblem(state.glance)
  if (problem) {
    state.selected = GLANCE
    state.view = 'edit'
    return `Glance: ${problem}`
  }
  return null
}

async function save(overwrite: boolean) {
  if (state.drafts.some((d) => anchorProblem(d))) await askForAnchorAlarm()
  const problem = firstProblem()
  if (problem) {
    const page = current()
    state.banner = { kind: 'error', text: problem, anchor: page !== null && !draftProblem(page) && anchorProblem(page) !== null }
    render()
    $('banner').focus()
    return
  }
  let baseConfigId = state.stored?.configId ?? 0
  if (overwrite) {
    const read = await sk.readSettings()
    if (read.kind === 'saved') {
      const parsed = parseSettings(read.document)
      if (parsed.ok) baseConfigId = parsed.settings.configId
    }
  }
  const ais = aisField(state.ais)
  const document: WatchSettings = {
    schemaVersion: SCHEMA_VERSION,
    configId: baseConfigId,
    maxAgeSeconds: { ...(state.baseline ?? defaultSettings(new Set())).maxAgeSeconds },
    pages: state.drafts.map((d) => toPage(d)!),
    ...(state.glance ? { glance: toGlance(state.glance) } : {}),
    ...(ais ? { ais } : {})
  }
  const issues = validateSettings(document)
  if (issues.length) {
    state.banner = { kind: 'error', text: `These pages can’t be saved: ${issues.map((i) => `${i.where} ${i.problem}`).join(', ')}.` }
    render()
    return
  }
  state.saving = true
  renderSaveBar()
  const result = await sk.saveSettings(document)
  state.saving = false
  renderSaveBar()
  switch (result.kind) {
    case 'saved': {
      const selected = state.selected
      await load(false)
      state.selected = Math.min(selected, Math.max(0, state.drafts.length - 1))
      state.banner = null
      justSaved = true
      render()
      break
    }
    case 'conflict':
      state.banner = { kind: 'conflict' }
      render()
      $('conflict-load').focus()
      break
    case 'notAllowed':
      openLogin()
      break
    case 'refused':
      state.banner = { kind: 'error', text: `The plugin didn’t accept the pages. ${result.message}` }
      render()
      break
    case 'failed':
      state.banner = { kind: 'error', text: `Couldn’t save the watch pages: ${result.message}. Try again.` }
      render()
      break
  }
}

// ---- Signing in ----------------------------------------------------------------------------------------------------

function openLogin() {
  $('login-error').hidden = true
  $<HTMLDialogElement>('login').showModal()
  $('login-user').focus()
}

async function submitLogin(event: Event) {
  event.preventDefault()
  const user = $<HTMLInputElement>('login-user').value.trim()
  const password = $<HTMLInputElement>('login-password').value
  const error = $('login-error')
  const result = await sk.login(user, password)
  if (result !== 'ok') {
    error.textContent = result === 'wrong' ? 'That user name and password don’t match an account on this server.' : 'Couldn’t reach the server. Try again.'
    error.hidden = false
    $('login-user').focus()
    return
  }
  $<HTMLInputElement>('login-password').value = ''
  $<HTMLDialogElement>('login').close()
  void renderAccount()
  void save(false)
}

async function renderAccount() {
  const status = await sk.readLoginStatus()
  const el = $('account')
  el.innerHTML = status.authenticationRequired && status.loggedIn ? `<span class="sr">Signed in as </span>${h(status.username ?? 'unknown')}` : ''
}

// ---- Start ---------------------------------------------------------------------------------------------------------

let livePending = false
function scheduleLive() {
  if (livePending) return
  livePending = true
  setTimeout(() => {
    livePending = false
    renderLive()
  }, 1000)
}

/** Redraws the watch panel only when something in it changed, and tells screen readers only who is connected. */
async function refreshWatchStatus() {
  if (document.hidden) return
  const status = await sk.readWatchStatus()
  const html = watchPanel(status)
  if (html !== panelShown) {
    $('watch-panel').innerHTML = html
    renderScreens()
  }
  $('tab-light').className = `light${status?.connected ? ' on' : ''}`
  const said = watchAnnouncement(status)
  if (panelShown !== null && said !== panelSaid) $('watch-live').textContent = said
  panelShown = html
  panelSaid = said
}

/** The first page, live, on the screen of every connected watch. The plugin can't tell which page a watch shows. */
function renderScreens() {
  const d = state.drafts[0]
  if (!d) return
  const picture = drawPage(facePage(d), faceTexts(d))
  document.querySelectorAll('.device:not(.asleep) .screen').forEach((el) => (el.innerHTML = picture))
}

/** Connection, the first tab, or Pages, by the address: Back works, and a page can be bookmarked. */
function showScreen(moved: boolean) {
  const connection = location.hash !== '#pages'
  document.body.dataset.screen = connection ? 'connection' : 'pages'
  document.title = `${connection ? 'Connection' : 'Pages'} · Skerry Watch`
  $('tab-pages').toggleAttribute('aria-current', false)
  $('tab-connection').toggleAttribute('aria-current', false)
  $(connection ? 'tab-connection' : 'tab-pages').setAttribute('aria-current', 'page')
  if (!moved) return
  window.scrollTo(0, 0)
  $(connection ? 'watch-panel' : 'pages-title').focus({ preventScroll: true })
}

let panelShown: string | null = null
let panelSaid = ''

async function refreshUnits() {
  const { followsServer, units } = await sk.readAutoUnits()
  state.units = units
  state.followsServer = followsServer
}

async function start() {
  document.addEventListener('click', onClick)
  $('editor').addEventListener('input', onInput)
  $('editor').addEventListener('focusin', () => (typingSnapshotTaken = false))
  $('choose').addEventListener('input', onChooserInput)
  $('choose-use').addEventListener('click', useChosen)
  $('choose-cancel').addEventListener('click', () => $<HTMLDialogElement>('choose').close())
  $('choose').addEventListener('close', () => $(`slot-${chooser.slot}`)?.focus())
  $('login-form').addEventListener('submit', (e) => void submitLogin(e))
  $('login-cancel').addEventListener('click', () => $<HTMLDialogElement>('login').close())
  window.addEventListener('beforeunload', (e) => {
    if (state.loaded && state.stored && isChanged()) e.preventDefault()
  })
  window.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'z' && !(e.target instanceof HTMLInputElement)) {
      e.preventDefault()
      undo()
    }
  })

  showScreen(false)
  window.addEventListener('hashchange', () => showScreen(true))
  render()
  void refreshWatchStatus()
  try {
    state.catalog = catalogFromTree(await sk.readSelf())
  } catch {
    state.catalog = new Map()
  }
  await refreshUnits()
  ;[state.courseProvider, state.anchorAlarms] = await Promise.all([sk.readCourseProvider(), sk.countAnchorAlarms()])
  await load(false)
  void renderAccount()
  setInterval(() => {
    void refreshWatchStatus()
    recheckAnchorAlarm()
  }, 5000)
  document.addEventListener('visibilitychange', () => {
    void refreshWatchStatus()
    recheckAnchorAlarm()
  })
  // Someone may change the units in Signal K meanwhile, or a new value may appear.
  setInterval(() => void refreshUnits().then(scheduleLive), 30000)
  sk.followSelf(
    (values) => {
      for (const v of values) applyValue(state.catalog, v.path, v.value, v.at)
      scheduleLive()
    },
    (open) => {
      state.live = open
      renderPreview()
    }
  )
  // An age passes even when nothing arrives: redraw so a stale value turns into a dash.
  setInterval(scheduleLive, 5000)
}

void start()

