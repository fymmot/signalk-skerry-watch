/*
 * The watches, drawn from scratch as SVG. Each has its own proportions, colours and details; a model without a
 * drawing gets the first one. The case is centred on (200, 200).
 *
 * To add one: a [Look], and its model in LOOKS. A square watch needs a drawing of its own.
 */

type Stops = Array<[at: number, color: string, opacity?: number]>

interface Look {
  /** Radius of the case, of the glass inside its ring, and of the screen. */
  case: number
  glass: number
  screen: number
  /** The metal ring's darkest and lightest shade, as RGB, and how often the light catches it around the ring. */
  metal: { dark: number[]; light: number[]; glints: number }
  band: { half: number; stops: Stops; textured: boolean }
  /** Drawn behind the case, in its own colours. */
  lugs: string
  buttons: string
  /** On the glass, around the screen. */
  marks: string
}

const C = 200
const rad = (deg: number) => (deg * Math.PI) / 180
const at = (r: number, deg: number) => `${(C + r * Math.sin(rad(deg))).toFixed(2)} ${(C - r * Math.cos(rad(deg))).toFixed(2)}`
const arc = (r: number, from: number, to: number) => `M${at(r, from)}A${r} ${r} 0 0 1 ${at(r, to)}`
const around = (count: number, draw: (deg: number) => string) => Array.from({ length: count }, (_, i) => draw((i * 360) / count)).join('')
const both = (draw: (side: 1 | -1) => string) => draw(1) + draw(-1)

/** Steel ring, slim buttons, grey textured band, dots on the glass. */
const VIVOACTIVE_4S: Look = {
  case: 126,
  glass: 115,
  screen: 93,
  metal: { dark: [104, 108, 112], light: [244, 246, 248], glints: 2 },
  band: {
    half: 57,
    stops: [[0, '#6f7377'], [0.07, '#a3a7ab'], [0.25, '#94989c'], [0.5, '#8b8f93'], [0.75, '#92969a'], [0.93, '#a0a4a8'], [1, '#63676b']],
    textured: true
  },
  lugs: both((s) => `<path d="M${C - 62} ${C + s * 104} L${C - 59} ${C + s * 124} H${C + 59} L${C + 62} ${C + s * 104} Z" fill="#7c8084"/>`),
  buttons: both((s) => `<path d="${arc(128, 90 + s * 22 - 9, 90 + s * 22 + 9)}" fill="none" stroke="#6d7175" stroke-width="7" stroke-linecap="round"/><path d="${arc(129.5, 90 + s * 22 - 8, 90 + s * 22 + 8)}" fill="none" stroke="#d9dcdf" stroke-width="2" stroke-linecap="round"/>`),
  marks: around(12, (deg) => {
    const [x, y] = at(103.5, deg).split(' ')
    return deg % 180 === 0
      ? `<circle cx="${x}" cy="${y}" r="2.1" fill="none" stroke="#b9bdc1" stroke-width="1.1"/>`
      : `<circle cx="${x}" cy="${y}" r="1.3" fill="#a4a8ac"/>`
  })
}

/** Blue-black aluminium with lugs, pill buttons with a green one on top, curved glass with dashes. */
const VIVOACTIVE_6: Look = {
  case: 131,
  glass: 120,
  screen: 97,
  metal: { dark: [50, 54, 78], light: [128, 134, 170], glints: 1 },
  band: {
    half: 62,
    stops: [[0, '#232a38'], [0.05, '#414c60'], [0.3, '#38425a'], [0.7, '#364056'], [0.95, '#3f4a5e'], [1, '#1d2330']],
    textured: false
  },
  lugs: both((s) => {
    const y = (d: number) => C + s * d
    return [1, -1]
      .map((k) => {
        const x = (d: number) => C + k * d
        return (
          `<path d="M${x(108)} ${y(70)} C${x(92)} ${y(98)} ${x(84)} ${y(116)} ${x(80)} ${y(142)} Q${x(78)} ${y(151)} ${x(70)} ${y(151)} H${x(59)} V${y(100)} Z" fill="#39435a"/>` +
          `<path d="M${x(104)} ${y(80)} C${x(90)} ${y(103)} ${x(82)} ${y(119)} ${x(78)} ${y(143)}" fill="none" stroke="#77829c" stroke-opacity="0.55" stroke-width="1.6"/>`
        )
      })
      .join('')
  }),
  buttons: [
    [-28, '#4fc4a0', '#b8f2de'],
    [28, '#343d52', '#6f7a94']
  ]
    .map(([a, base, edge]) => {
      const angle = 90 + Number(a)
      return `<path d="${arc(133, angle - 8.5, angle + 8.5)}" fill="none" stroke="${base}" stroke-width="10" stroke-linecap="round"/><path d="${arc(136, angle - 7.5, angle + 7.5)}" fill="none" stroke="${edge}" stroke-width="1.6" stroke-linecap="round"/>`
    })
    .join(''),
  marks: around(6, (deg) => `<rect x="${C - 4.5}" y="${C - 113.5}" width="9" height="2.6" rx="1.3" fill="#6d7196" transform="rotate(${deg} ${C} ${C})"/>`)
}

const LOOKS = new Map<string, Look>([
  ['vivoactive4s', VIVOACTIVE_4S],
  ['vivoactive6', VIVOACTIVE_6]
])

const stopsSvg = (stops: Stops) =>
  stops.map(([offset, color, opacity]) => `<stop offset="${offset}" stop-color="${color}"${opacity === undefined ? '' : ` stop-opacity="${opacity}"`}/>`).join('')

/** A turned metal ring: SVG has no gradient that runs around a circle, so it is many short arcs of their own shade. */
function ring({ case: outer, glass, metal }: Look): string {
  const step = 1.5
  const width = outer - glass
  const r = glass + width / 2
  return around(360 / step, (deg) => {
    const glint = Math.max(0, Math.cos(rad(metal.glints * (deg + 42)))) ** 3
    const lit = Math.min(1, 0.3 + 0.12 * Math.cos(rad(deg + 40)) + 0.5 * glint + 0.04 * Math.sin(rad(deg * 7)))
    const shade = metal.dark.map((d, i) => Math.round(d + (metal.light[i] - d) * lit)).join(' ')
    // A little longer than its step, so no gap shows between two.
    return `<path d="${arc(r, deg, deg + step + 0.6)}" stroke="rgb(${shade})"/>`
  }).replace(/^/, `<g fill="none" stroke-width="${width}">`) + '</g>'
}

/** Where a curved glass edge catches the light. */
const REFLECTIONS: Array<[from: number, to: number, strength: number]> = [[-88, -14, 0.34], [18, 52, 0.14], [72, 150, 0.3], [196, 226, 0.16]]

/**
 * The watch [model]. The screen is an empty `g.screen` on the preview's 218 px grid, for the page to fill, and black
 * when not [on]. [id] keeps the gradients of several watches on one page apart.
 */
export function watchDrawing(model: string, id: string, on: boolean): string {
  const look = LOOKS.get(model) ?? VIVOACTIVE_4S
  const u = (name: string) => `url(#${id}-${name})`
  const { half } = look.band
  // Widest at the case, a little narrower towards the wrist.
  const band = `M${C - half} 105 C${C - half} 70 ${C - half + 2} 40 ${C - half + 2} 0 H${C + half - 2} C${C + half - 2} 40 ${C + half} 70 ${C + half} 105 Z`
  const middle = (look.glass + look.screen) / 2
  return (
    `<svg class="device${on ? '' : ' asleep'}" aria-hidden="true" viewBox="50 0 300 400" xmlns="http://www.w3.org/2000/svg"><defs>` +
    `<linearGradient id="${id}-band" x1="0" x2="1" y1="0" y2="0">${stopsSvg(look.band.stops)}</linearGradient>` +
    `<linearGradient id="${id}-fade" x1="0" x2="0" y1="0" y2="1">${stopsSvg([[0, '#fff', 0], [0.12, '#fff', 0.06], [0.25, '#fff', 0.25], [0.4, '#fff', 0.62], [0.55, '#fff', 0.92], [0.66, '#fff', 1]])}</linearGradient>` +
    `<mask id="${id}-mask"><rect x="100" width="200" height="110" fill="${u('fade')}"/></mask>` +
    `<pattern id="${id}-weave" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0H5M0 0V5" stroke="#000" stroke-opacity="0.2"/><path d="M0 1H5M1 0V5" stroke="#fff" stroke-opacity="0.16"/></pattern>` +
    `<linearGradient id="${id}-under" x1="0" x2="0" y1="0" y2="1">${stopsSvg([[0.45, '#000', 0], [1, '#000', 0.5]])}</linearGradient>` +
    `<clipPath id="${id}-clip"><circle cx="109" cy="109" r="109"/></clipPath>` +
    `<filter id="${id}-soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="2.6"/></filter>` +
    `<filter id="${id}-shadow" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="8" stdDeviation="9" flood-opacity="0.35"/></filter></defs>` +
    [0, 180]
      .map((turn) => {
        const fill = (paint: string) => `<path d="${band}" fill="${paint}"/>`
        return `<g transform="rotate(${turn} ${C} ${C})" mask="${u('mask')}">${fill(u('band'))}${look.band.textured ? fill(u('weave')) : ''}${fill(u('under'))}</g>`
      })
      .join('') +
    look.lugs +
    look.buttons +
    `<circle cx="${C}" cy="${C}" r="${look.case}" fill="#333" filter="${u('shadow')}"/>` +
    ring(look) +
    `<circle cx="${C}" cy="${C}" r="${look.case - 0.6}" fill="none" stroke="#fff" stroke-opacity="0.28" stroke-width="1.2"/>` +
    `<circle cx="${C}" cy="${C}" r="${look.glass + 1}" fill="none" stroke="#fff" stroke-opacity="0.35" stroke-width="1"/>` +
    `<circle cx="${C}" cy="${C}" r="${look.glass}" fill="#050506"/>` +
    `<g fill="none" stroke="#fff" stroke-width="${(look.glass - look.screen) * 0.42}" filter="${u('soft')}">` +
    REFLECTIONS.map(([from, to, strength]) => `<path d="${arc(middle, from, to)}" stroke-opacity="${look.band.textured ? strength * 0.45 : strength}"/>`).join('') +
    `</g>${look.marks}` +
    `<g transform="translate(${C - look.screen} ${C - look.screen}) scale(${(look.screen / 109).toFixed(4)})" clip-path="${u('clip')}"><circle cx="109" cy="109" r="109" fill="#000"/>` +
    `<g class="screen" font-family="'Roboto Condensed','Arial Narrow',system-ui,sans-serif"></g></g></svg>`
  )
}
