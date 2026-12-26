import { ANCHOR_NEAR, ANCHOR_OUTSIDE, ANCHOR_UP } from '../src/format/anchor'
import { ZoneLevel } from '../src/format/zones'
import { AisShow, NO_VALUE, Page, Slot, showsNumber } from '../src/settings/model'

/*
 * A watch face as SVG, drawn in the vívoactive 4S's 218 px with the watch app's own positions (PageView.mc). Close to
 * what the watch draws, not exact: the preview is for seeing what goes where. The texts are the ones the watch gets,
 * from the plugin's own formatter.
 */

const C = 109
const FONT = "'Roboto Condensed','Arial Narrow',system-ui,sans-serif"
const WHITE = '#FFFFFF'
const GREY = '#AAAAAA'
const DARK = '#555555'
const ORANGE = '#FFAA00'
const BLUE = '#55AAFF'
const STBD = '#00AA00'
const PORT = '#FF0000'
/** Font sizes: the large values, the two small ones, units and labels. */
const [HUGE, LARGE, MEDIUM, CELL, LABEL] = [67, 54, 40, 27, 14]

export function escapeXml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

/** A value text split into what is shown and the dial needle's signed degrees (`38° S@38`). */
export function splitNeedle(text: string): { shown: string; needle: number | null } {
  const at = text.lastIndexOf('@')
  if (at < 0) return { shown: text, needle: null }
  const needle = Number(text.slice(at + 1))
  return { shown: text.slice(0, at), needle: Number.isFinite(needle) ? needle : null }
}

function t(x: number, y: number, text: string, size: number, fill: string, weight = 400, anchor = 'middle'): string {
  return `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${escapeXml(text)}</text>`
}

/** Roughly how wide a text is, in em: Roboto Condensed Bold's digits, and narrower points and degree signs. */
const ems = (text: string) => [...text].reduce((w, c) => w + ('.:-°'.includes(c) ? 0.3 : 0.52), 0)

/** The number a text starts with, drawn large, and the rest of it with the unit, drawn small. */
function parts(text: string, unit: string): [string, string] {
  const number = /^-?[\d.:]*\d[\d.:]*°?/.exec(text)?.[0]
  if (!number) return [text, unit]
  return [number, [text.slice(number.length).trim(), unit].filter(Boolean).join(' ')]
}

/**
 * A bold value with its unit small and grey after it, in [size] or smaller to stay inside [width] around [x]. The number
 * is centred on [mid], or further left when the unit needs the room, as in PageView.mc (drawValueAt).
 */
function value(x: number, baseline: number, text: string, unit: string, size: number, width: number, fill = WHITE, mid = x): string {
  if (text === NO_VALUE) {
    const w = size * 0.57
    return `<rect x="${(x - w / 2).toFixed(1)}" y="${(baseline - size * 0.39).toFixed(1)}" width="${w.toFixed(1)}" height="${(size * 0.07).toFixed(1)}" fill="${GREY}"/>`
  }
  const [large, small] = parts(text, unit)
  const unitSize = size === HUGE || size === LARGE || size === MEDIUM ? 17 : LABEL
  const unitWidth = small ? 3 + ems(small) * unitSize : 0
  const room = width - unitWidth
  const s = Math.max(10, Math.min(size, room / ems(large)))
  const right = mid - x + unitWidth / 2 + (large.endsWith('°') ? s * 0.09 : 0)
  const shift = small ? Math.min(right, Math.max(0, (room - ems(large) * s) / 2 - 4)) : right
  return (
    `<text x="${(x + shift).toFixed(1)}" y="${baseline}" text-anchor="middle" fill="${fill}"><tspan font-size="${s.toFixed(1)}" font-weight="700">${escapeXml(large)}</tspan>` +
    (small ? `<tspan font-size="${unitSize}" fill="${GREY}" dx="2.5">${escapeXml(small)}</tspan>` : '') +
    '</text>'
  )
}

/** The colour of a number: [usual], or the one of the zone its value is in. */
const zoneColour = (level: ZoneLevel | undefined, usual: string) => (level === 2 ? PORT : level === 1 ? ORANGE : usual)

/** A value's label: framed in a warning zone, on a filled plate in an alarm zone, as in PageView.mc (drawSlotLabel). */
function label(x: number, y: number, text: string, level: ZoneLevel | undefined = 0): string {
  if (!level) return t(x, y, text, LABEL, GREY)
  const colour = zoneColour(level, GREY)
  const w = ems(text) * LABEL + 10
  return (
    `<rect x="${(x - w / 2).toFixed(1)}" y="${y - 13.5}" width="${w.toFixed(1)}" height="17" rx="4" fill="${level === 2 ? colour : '#000000'}" stroke="${colour}" stroke-width="1.5"/>` +
    t(x, y, text, LABEL, level === 2 ? '#000000' : colour)
  )
}

/** One of two small values side by side, [off] from the middle, over its label. One alone in the middle has [off] 0. */
function cell(side: 0 | 1, baseline: number, off: number, text: string, unit: string, name: string, level: ZoneLevel | undefined, fill = WHITE): string {
  const x = side === 0 ? C - off : C + off
  return value(x, baseline, text, unit, CELL, off > 0 ? 2 * off - 3 : 80, zoneColour(level, fill)) + label(x, baseline + 18, name, level)
}

const point = (r: number, deg: number): [number, number] => {
  const a = (deg * Math.PI) / 180
  return [C + r * Math.sin(a), C - r * Math.cos(a)]
}

function arc(r: number, from: number, to: number, color: string, width: number): string {
  const [x1, y1] = point(r, from)
  const [x2, y2] = point(r, to)
  const large = Math.abs(to - from) > 180 ? 1 : 0
  return `<path d="M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 ${large} ${to > from ? 1 : 0} ${x2.toFixed(1)} ${y2.toFixed(1)}" fill="none" stroke="${color}" stroke-width="${width}"/>`
}

/** Whether [degrees] on the rim is above the strip at the bottom, where the watch says that it records or has no data. */
const overStrip = (degrees: number) => Math.abs(degrees - 180) < 16

/** How far what stands on the rim at [degrees] moves in to clear that strip, as PageView.mc's inset(). */
function inset(degrees: number, most: number): number {
  const off = Math.abs((((degrees % 360) + 360) % 360) - 180)
  return off <= 20 ? most : off >= 32 ? 0 : (most * (32 - off)) / 12
}

/** The dial's ticks: every 10°, stronger every 30°, with room for the bow mark and the sectors. */
function ticks(): string {
  const out: string[] = []
  for (let a = 10; a < 360; a += 10) {
    if ((a <= 60 ? a >= 20 : a >= 300 && a <= 340) || overStrip(a)) continue
    const major = a % 30 === 0
    const [x1, y1] = point(major ? 95 : 99.5, a)
    const [x2, y2] = point(106.2, a)
    out.push(`<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${major ? GREY : DARK}" stroke-width="${major ? 2.2 : 1.4}"/>`)
  }
  return out.join('')
}

/** A wind marker on the dial's scale, lettered: A for the apparent wind, T for the true. */
function windMarker(degrees: number, letter: string, fill: string): string {
  const by = inset(degrees, 12)
  const [x, y] = point(90.6 - by, degrees)
  return (
    `<polygon points="96.9,10.2 121.1,10.2 119.3,25.2 109,45.3 98.7,25.2" fill="${fill}" stroke="#000000" stroke-width="4.4" paint-order="stroke" transform="rotate(${degrees} ${C} ${C}) translate(0 ${by.toFixed(1)})"/>` +
    t(Number(x.toFixed(1)), Number((y + 5.4).toFixed(1)), letter, 15, '#000000', 700)
  )
}

/** The boat behind the dial's one number, starboard half: [from the middle, down], as in PageView.mc. */
const HULL_BOW = [[0, 32.4], [5.0, 39.0], [9.8, 46.0], [14.1, 53.0], [18.0, 60.0], [21.1, 66.0], [23.9, 72.0], [26.4, 78.0], [28.6, 84.0]]
const HULL_LABEL = 6
const HULL_STERN = [[36.9, 133.0], [36.3, 144.0], [35.0, 155.0], [32.9, 166.0], [30.3, 176.0], [28.0, 183.0], [25.7, 188.9], [12.9, 191.0], [0.0, 191.7]]

/** The boat seen from above, bow up. Its line stops over the digits, or over a label wider than the hull. */
function hull(name: string): string {
  const bow = ems(name) * LABEL > 46 ? HULL_BOW.slice(0, HULL_LABEL) : HULL_BOW
  const half = (points: number[][], side: number) => `M${points.map(([x, y]) => `${(C + side * x).toFixed(1)} ${y}`).join('L')}`
  const d = [bow, HULL_STERN].flatMap((points) => [half(points, -1), half(points, 1)]).join('')
  return `<path class="hull" d="${d}" fill="none" stroke="#444444" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>`
}

function drawDial(slots: Slot[], texts: string[], levels: ZoneLevel[]): string {
  const [aws, awa, tws, twa] = texts
  const apparent = splitNeedle(awa)
  const trueWind = splitNeedle(twa).needle
  const out = [ticks(), arc(104, -60, -20, PORT, 6.7), arc(104, 20, 60, STBD, 6.7), `<line x1="${C}" y1="2.5" x2="${C}" y2="16.5" stroke="${WHITE}" stroke-width="2.8"/>`]
  const [showAngle, showTrue] = [1, 2].map((i) => showsNumber('dial', slots[i], i))
  if (!showAngle && !showTrue) out.push(hull(slots[0].label))
  if (trueWind !== null) out.push(windMarker(trueWind, 'T', BLUE))
  if (apparent.needle !== null) out.push(windMarker(apparent.needle, 'A', ORANGE))
  // The marker shows the side, so the angle goes without its letter.
  const angle = apparent.shown.replace(/° .*$/, '°')
  // The unit is the large value's, unless it differs.
  const unit = slots[2].unit === slots[0].unit ? '' : slots[2].unit
  const down = showAngle || showTrue ? 0 : 14
  // Side by side, or one in the middle.
  const off = showAngle && showTrue ? 32.4 : 0
  out.push(label(C, 66 + down, slots[0].label, levels[0]), value(C, 114 + down, aws, slots[0].unit, LARGE, 118, zoneColour(levels[0], WHITE)))
  if (showAngle) out.push(cell(0, 146.5, off, angle, slots[1].unit, slots[1].label, levels[1], ORANGE))
  if (showTrue) out.push(cell(1, 146.5, off, splitNeedle(tws).shown, unit, slots[2].label, levels[2], BLUE))
  return out.join('')
}

/**
 * Example course entries, in the order `format/course.ts` sends them, for the preview: the editor shows what the
 * page looks like, not the boat's course.
 */
export const EXAMPLE_COURSE = ['KALVHOLMEN', '0.8', '8 min', '62° S@62', '128°', '-18', '80', 'SANDHAMN', '16:04', '10.0', '—']

/** The course page's line on the 218 px grid: its middle, its lower end and half its width. */
const LINE = { x: 129.7, end: 186.7, half: 8.4 }
/** The middle of the numbers beside it. */
const COURSE_X = 54

const fixed = (n: number) => n.toFixed(1)
const polygon = (points: number[][], fill: string) => `<polygon points="${points.map((p) => p.map(fixed).join(',')).join(' ')}" fill="${fill}"/>`
const lineRect = (top: number, bottom: number, fill: string) =>
  `<rect x="${fixed(LINE.x - LINE.half)}" y="${fixed(top)}" width="${2 * LINE.half}" height="${fixed(bottom - top)}" fill="${fill}"/>`

/**
 * The line with the turn (degrees), or the destination's mark when null, at its top, and the boat on it at [share]
 * percent of the last nautical mile. The same shape as the watch app's (PageView.mc, drawTurn).
 */
function turnLine(degrees: number | null, near: boolean, share: number): string {
  const a = Math.max(-120, Math.min(120, degrees ?? 0))
  const sin = Math.sin((a * Math.PI) / 180)
  const cos = Math.cos((a * Math.PI) / 180)
  let length = 57.6
  if (cos > 0 && length * cos > 44.2) length = 44.2 / cos
  else if (Math.abs(a) > 90) length -= (Math.abs(a) - 90) * 0.25
  const head = [[-21.1, 24.7 - length], [21.1, 24.7 - length], [0, -3.1 - length]]
  let top = 51.4
  const nearRim = () =>
    head.some(([x, y]) => {
      const dy = top + x * sin + y * cos - C
      return dy < 0 && Math.hypot(LINE.x + x * cos - y * sin - C, dy) > 89.4
    })
  if (degrees !== null) while (top < 95 && nearRim()) top += 1

  const mark = top + (degrees === null ? 43.6 : 29.1)
  const boat = mark + (Math.max(0, Math.min(100, share)) / 100) * (LINE.end - 14.5 - mark)
  const fill = !near || !degrees ? WHITE : degrees > 0 ? STBD : PORT
  const out = [lineRect(boat, LINE.end, DARK), lineRect(top, boat, WHITE)]
  if (degrees === null) {
    out.push(`<circle cx="${LINE.x}" cy="${fixed(top)}" r="20.2" fill="#000000" stroke="${WHITE}" stroke-width="6.7"/><circle cx="${LINE.x}" cy="${fixed(top)}" r="8.2" fill="${WHITE}"/>`)
  } else {
    out.push(
      `<g fill="${fill}" transform="translate(${LINE.x} ${fixed(top)}) rotate(${a})"><circle r="${LINE.half}"/>` +
        `<rect x="${-LINE.half}" y="${fixed(23.1 - length)}" width="${2 * LINE.half}" height="${fixed(length - 23.1)}"/>` +
        `<polygon points="${head.map((p) => p.map(fixed).join(',')).join(' ')}"/></g>`
    )
  }
  const chevron = (points: number[][], colour: string) => polygon(points.map(([x, y]) => [LINE.x + x, boat + y]), colour)
  out.push(
    chevron([[0, -20.8], [18.5, 18.9], [0, 10.6], [-18.5, 18.9]], '#000000'),
    chevron([[0, -16.8], [15.1, 15.7], [0, 7.8], [-15.1, 15.7]], WHITE)
  )
  return out.join('')
}

/** `1 h 05`, both numbers large. */
function hoursText(hours: string, minutes: string): string {
  const size = hours.length > 1 ? MEDIUM : LARGE
  return (
    `<text x="60" y="135.3" text-anchor="middle" fill="${WHITE}"><tspan font-size="${size}" font-weight="700">${escapeXml(hours)}</tspan>` +
    `<tspan font-size="17" fill="${GREY}" dx="2">h</tspan><tspan font-size="${size}" font-weight="700" dx="2">${escapeXml(minutes)}</tspan></text>`
  )
}

/** The course page: the next turn and the way to it as a line, the minutes and the distance beside it. */
export function drawCourse(entries: string[]): string {
  const [next, dist, ttg, turn, then, , ringText] = entries
  if (next === NO_VALUE) {
    return t(C, 104, 'No course', 20, WHITE, 700) + t(C, 126, 'Set a destination on', 12, GREY) + t(C, 141, 'the chartplotter', 12, GREY)
  }
  const needle = turn === NO_VALUE ? null : splitNeedle(turn).needle
  const time = ttg.split(' ')
  // The last two minutes: the turn has its colour, and the new course takes the minutes' place.
  const near = needle !== null && time.length === 2 && Number(time[0]) <= 2
  const [far, unit] = dist.split('@')
  const line = turnLine(needle, near, ringText === NO_VALUE ? 100 : Number(ringText) || 0)
  if (ttg === NO_VALUE) return line + value(60, 135.3, far, unit ?? 'nm', LARGE, 98, WHITE, COURSE_X)
  const large =
    near && then !== NO_VALUE ? value(COURSE_X, 135.3, then, '', LARGE, 104)
    : time.length === 3 ? hoursText(time[0], time[2])
    : value(62.6, 135.3, time[0], time[1] ?? '', LARGE, 94, WHITE, COURSE_X)
  return line + large + value(67, 167.7, far, unit ?? 'nm', CELL, 86, WHITE, COURSE_X)
}

/** Example anchor entries, in the order `format/anchor.ts` sends them, and the trail that goes with them. */
export const EXAMPLE_ANCHOR = ['1', '23', '35 m', '1:225:617', '—']
export const EXAMPLE_TRAIL = 'T|1|-90:560/-30:600/60:610/160:590/260:545/340:490/400:430/350:500/270:570/170:620/60:645/-60:645/-160:625/-90:650/20:660/130:645'

/** The alarm radius on the 218 px grid, and how far out the boat is drawn. */
const RING = { r: 80, reach: 93 }
/** The anchor around (0, 0). */
const ANCHOR_SHAPE = 'M0 -5.4V9M-4.6 -2H4.6M-8.4 2.4C-8 7 -4.4 9.4 0 9.4C4.4 9.4 8 7 8.4 2.4'
const anchorMark = (y: number, scale: number, fill: string) =>
  `<g transform="translate(${C} ${y}) scale(${scale})" fill="none" stroke-linecap="round">` +
  [['#000000', 6.4], [fill, 2.6]].map(([c, w]) => `<path d="${ANCHOR_SHAPE}" stroke="${c}" stroke-width="${w}"/><circle cy="-8" r="2.6" stroke="${c}" stroke-width="${w}"/>`).join('') +
  '</g>'

/**
 * The anchor page: the boat around its anchor, north up, the ring being the alarm radius. [trail] is a Trail message.
 * The same places and colours as the watch app's (PageView.mc, drawAnchor).
 */
export function drawAnchor(entries: string[], trail = ''): string {
  const [state, dist, radius, pos, note] = entries
  if (state === NO_VALUE) return value(C, 120, NO_VALUE, '', LARGE, 98)
  if (state === ANCHOR_UP) {
    return anchorMark(56, 1.5, GREY) + t(C, 104, 'Anchor up', 20, WHITE, 700) + t(C, 126, 'Drop it in the', 12, GREY) + t(C, 141, 'anchor alarm app', 12, GREY)
  }
  const outside = state === ANCHOR_OUTSIDE
  const near = state === ANCHOR_NEAR
  const [trailId, px, py] = pos.split(':').map(Number)
  const known = pos !== NO_VALUE
  const out = known ? Math.hypot(px, py) * (RING.r / 1000) : 0
  const pull = (out > RING.reach ? RING.reach / out : 1) * (RING.r / 1000)
  const [bx, by] = known ? [px * pull, py * pull] : [0, 0]
  const bearing = ((Math.atan2(bx, -by) * 180) / Math.PI + 360) % 360
  const below = by < -12
  const [far, unit] = dist.split('@')
  const parts: string[] = [t(C, 21, 'N', 14, GREY, 700)]

  if (radius !== NO_VALUE) {
    const [colour, width] = outside ? [PORT, 6.7] : near ? [ORANGE, 5] : [known ? GREY : DARK, 3]
    // As on the watch: beside the number, or in the other half when it is wide or the red field is there.
    const lower = below !== (outside || far.length > 2)
    const first = lower ? 248 : 68
    const apart = Math.abs(bearing - first)
    const at = (((Math.min(apart, 360 - apart) < 30 && known ? (lower ? 112 : 292) : first) - 90) * Math.PI) / 180
    const [lx, ly] = [C + RING.r * Math.cos(at), C + RING.r * Math.sin(at)]
    const half = (ems(radius) * 16) / 2 + 3
    parts.push(
      `<circle cx="${C}" cy="${C}" r="${RING.r}" fill="none" stroke="${colour}" stroke-width="${width}"/>`,
      `<rect x="${fixed(lx - half)}" y="${fixed(ly - 10)}" width="${fixed(2 * half)}" height="20" fill="#000000"/>`,
      t(Number(fixed(lx)), Number(fixed(ly + 5.5)), radius, 16, GREY)
    )
  }
  if (known) {
    const [, id, list] = trail.split('|')
    if (list && Number(id) === trailId) {
      const points = [...list.split('/').map((p) => p.split(':').map((n) => C + (Number(n) * RING.r) / 1000)), [C + bx, C + by]]
      const fresh = Math.floor(((points.length - 1) * 2) / 3)
      const path = (ps: number[][], colour: string) =>
        `<polyline points="${ps.map((p) => p.map(fixed).join(',')).join(' ')}" fill="none" stroke="${colour}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`
      parts.push(path(points.slice(0, fresh + 1), DARK), path(points.slice(fresh), GREY))
    }
    parts.push(`<line x1="${C}" y1="${C}" x2="${fixed(C + bx)}" y2="${fixed(C + by)}" stroke="${DARK}" stroke-width="2.2"/>`)
  }
  if (outside) {
    parts.push(
      `<path d="${below ? `M0 123H218V218H0Z` : `M0 0H218V95H0Z`}" fill="#AA0000" clip-path="circle(${C}px at ${C}px ${C}px)"/>`,
      t(C, below ? 195 : 36, 'OUTSIDE', 20, WHITE, 700)
    )
  }
  const noted = note !== NO_VALUE && far !== NO_VALUE && !outside
  const baseline = below ? (outside ? 172 : noted ? 163 : 171) : outside ? 83 : noted ? 90 : 86
  parts.push(value(C, baseline, far, unit ?? 'm', LARGE, below ? 104 : 118, near ? ORANGE : WHITE))
  if (note !== NO_VALUE) parts.push(t(C, noted ? (below ? 181 : 45) : below ? 63 : 165, note, 14, ORANGE, 700))
  parts.push(anchorMark(C, 1, WHITE))
  if (known) {
    // The bow towards the anchor, as a boat lies: the preview has no heading for its example.
    const boat = (points: string, fill: string) => `<polygon points="${points}" fill="${fill}"/>`
    parts.push(
      `<g transform="translate(${fixed(C + bx)} ${fixed(C + by)}) rotate(${fixed((bearing + 180) % 360)})">` +
        `${boat('0,-17.5 13.2,15.2 0,8.8 -13.2,15.2', '#000000')}${boat('0,-13.8 10,11.4 0,5.8 -10,11.4', WHITE)}</g>`
    )
  }
  return parts.join('')
}

const divider = `<line x1="22" y1="${C}" x2="196" y2="${C}" stroke="${DARK}"/>`

/** What [page] draws, on the 218 px grid. [levels], one per slot, says which values are in a zone. */
export function drawPage(page: Page, texts: string[], levels: ZoneLevel[] = []): string {
  const s = page.slots
  const shown = texts.map((text) => splitNeedle(text).shown)
  const number = (i: number, baseline: number, width: number) => value(C, baseline, shown[i], s[i].unit, HUGE, width, zoneColour(levels[i], WHITE))
  switch (page.layout) {
    case 'one':
      return label(C, 66, s[0].label, levels[0]) + number(0, 134, 190)
    case 'two':
      return (
        divider +
        label(C, 29, s[0].label, levels[0]) +
        number(0, 90.5, 165) +
        number(1, 169, 165) +
        label(C, 190, s[1].label, levels[1])
      )
    case 'three':
      return (
        divider +
        `<line x1="${C}" y1="120" x2="${C}" y2="180" stroke="${DARK}"/>` +
        label(C, 29, s[0].label, levels[0]) +
        number(0, 90.5, 165) +
        cell(0, 154.3, 42.5, shown[1], s[1].unit, s[1].label, levels[1]) +
        cell(1, 154.3, 42.5, shown[2], s[2].unit, s[2].label, levels[2])
      )
    case 'dial':
      return drawDial(s, texts, levels)
    case 'course':
      return drawCourse(texts)
    case 'anchor':
      return drawAnchor(texts, EXAMPLE_TRAIL)
  }
}

/** Example ships for [aisSvg]: where on the ring, and whether the CPA plugin raises its alarm, warns, or says nothing. */
const EXAMPLE_SHIPS: Array<{ deg: number; level: 'danger' | 'approaching' | 'nearby' }> = [
  { deg: 292, level: 'nearby' },
  { deg: 160, level: 'nearby' },
  { deg: 208, level: 'approaching' },
  { deg: 48, level: 'danger' }
]

/** The compass ring with example ships, as [show] lets them through and PageView.mc draws them. [label] as for [faceSvg]. */
export function aisSvg(show: AisShow, size: number, label: string | null): string {
  const ships = EXAMPLE_SHIPS.filter((s) => show === 'nearby' || (show === 'warnings' && s.level !== 'nearby'))
  // Ticks and letters give way to a ship.
  const free = (deg: number, room: number) => ships.every((s) => Math.abs(((deg - s.deg + 540) % 360) - 180) > room)
  const ticks = Array.from({ length: 36 }, (_, i) => i * 10)
    .filter((deg) => deg % 90 !== 0 && !overStrip(deg) && free(deg, 6))
    .map((deg) => {
      const [x1, y1] = point(106, deg)
      const [x2, y2] = point(deg % 30 === 0 ? 96 : 100, deg)
      return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${deg % 30 === 0 ? GREY : DARK}" stroke-width="${deg % 30 === 0 ? 2 : 1.4}"/>`
    })
  const letters = ([['N', 0], ['E', 90], ['W', 270]] as const).map(([letter, deg]) => {
    const [x, y] = point(97, deg)
    return t(x, y + 5, letter, LABEL, deg === 0 ? WHITE : GREY, 700)
  })
  const dots = ships.map(({ deg, level }) => {
    const [x, y] = point(100.5 - inset(deg, 14), deg)
    const at = `cx="${x.toFixed(1)}" cy="${y.toFixed(1)}"`
    if (level === 'nearby') return `<circle ${at} r="2.6" fill="none" stroke="${GREY}" stroke-width="1.6"/>`
    return `<circle ${at} r="${level === 'danger' ? 6 : 4.4}" fill="${level === 'danger' ? PORT : ORANGE}"/>`
  })
  return (
    `<svg class="face" ${label === null ? 'aria-hidden="true"' : `role="img" aria-label="${escapeXml(label)}"`} width="${size}" height="${size}" viewBox="0 0 218 218" ` +
    `font-family="${FONT}" xmlns="http://www.w3.org/2000/svg"><circle cx="${C}" cy="${C}" r="${C}" fill="#000000"/>${ticks.join('')}${letters.join('')}${dots.join('')}</svg>`
  )
}

/** The app's icon, which the watch puts next to the glance: a copy of watch-app/icons/launcher.svg. */
const glanceIcon = '<image href="icon-watch.svg" x="28" y="42" width="54" height="54"/>'

/**
 * The glance on the vívoactive 6's 390 px wide screen, as Glance.mc draws it: how old the values are, the first of
 * [lines] large, and the rest under it. [label] as for [faceSvg].
 */
export function glanceSvg(lines: string[], width: number, label: string | null): string {
  const small = 30
  const large = 45
  const top = (146 - small * lines.length - large) / 2
  // Drawn as wide as the text needs, at most the watch's 274 px.
  const fit = (text: string, size: number) => Math.min(size, 274 / Math.max(1, [...text].length * 0.55))
  const line = (y: number, text: string, size: number, fill: string) =>
    `<text x="97" y="${y.toFixed(1)}" font-size="${fit(text, size).toFixed(1)}" fill="${fill}">${escapeXml(text)}</text>`
  const [first = '', ...rest] = lines
  return (
    `<svg class="glance" ${label === null ? 'aria-hidden="true"' : `role="img" aria-label="${escapeXml(label)}"`} width="${width}" height="${Math.round((width * 146) / 390)}" viewBox="0 0 390 146" ` +
    `font-family="Roboto,system-ui,sans-serif" xmlns="http://www.w3.org/2000/svg"><rect width="390" height="146" rx="40" fill="#000000"/>${glanceIcon}` +
    line(top + 23, 'Skerry · 12 min ago', 24, GREY) +
    line(top + small + 35, first, 36, WHITE) +
    rest.map((text, i) => line(top + small + large + i * small + 23, text, 24, GREY)).join('') +
    '</svg>'
  )
}

/**
 * The face for [page] with [texts] and [levels], one per slot; for a course or anchor page, its entries. [label] is what a screen reader hears for the picture; null hides it
 * from screen readers, for a face whose page is named next to it.
 */
export function faceSvg(page: Page | null, texts: string[], size: number, label: string | null, levels: ZoneLevel[] = []): string {
  const body = page ? drawPage(page, texts, levels) : t(C, 114, 'Choose a value', 15, GREY)
  return (
    `<svg class="face" ${label === null ? 'aria-hidden="true"' : `role="img" aria-label="${escapeXml(label)}"`} width="${size}" height="${size}" viewBox="-6 -6 230 230" ` +
    `font-family="${FONT}" xmlns="http://www.w3.org/2000/svg">` +
    `<circle cx="${C}" cy="${C}" r="114" fill="#2A2B2E"/><circle cx="${C}" cy="${C}" r="${C}" fill="#000000"/>${body}</svg>`
  )
}
