import { describe, expect, it } from 'vitest'
import { Slot } from '../src/settings/model'
import {
  applyValue,
  catalogFromTree,
  autoUnitFor,
  choiceName,
  defaultChoice,
  defaultDecimals,
  defaultLabel,
  displayChoices,
  sanitizeLabelInput,
  valueGroups
} from '../web/catalog'
import {
  autoName,
  draftProblem,
  glanceProblem,
  firstTwo,
  glanceStart,
  newPageDraft,
  roleAccepts,
  slotFor,
  toDraft,
  toGlance,
  toGlanceDraft,
  toPage,
  withLabel,
  withLayout,
  withNumber,
  withName,
  withSlot
} from '../web/draft'
import { EXAMPLE_ANCHOR, EXAMPLE_COURSE, EXAMPLE_TRAIL, drawAnchor, drawCourse, drawPage, faceSvg, glanceSvg, splitNeedle } from '../web/face'

const at = '2026-12-21T16:00:00.000Z'
const leaf = (value: unknown, units?: string, extra: Record<string, unknown> = {}) => ({
  value,
  timestamp: at,
  $source: 'test',
  ...(units ? { meta: { units, ...extra } } : {})
})

const tree = {
  name: 'Stora Gumman',
  design: { beam: leaf(2.5, 'm') },
  navigation: {
    speedOverGround: leaf(2.9, 'm/s'),
    headingMagnetic: leaf(1.5, 'rad'),
    attitude: { value: { roll: 0.1, pitch: -0.02, yaw: 1.4 }, timestamp: at, meta: { units: 'rad' } },
    state: leaf('sailing')
  },
  environment: {
    wind: {
      speedApparent: leaf(6.4, 'm/s', { displayName: 'AWS' }),
      angleApparent: leaf(-0.56, 'rad')
    },
    depth: { belowTransducer: leaf(12.4, 'm') }
  },
  electrical: { batteries: { house: { voltage: leaf(13.1, 'V') } } },
  notifications: { mob: leaf(1) }
}

describe('the value catalog', () => {
  const catalog = catalogFromTree(tree)

  it('lists the numeric leaves, and the parts of a composite with its unit, without server plumbing', () => {
    expect([...catalog.keys()].sort()).toEqual([
      'electrical.batteries.house.voltage',
      'environment.depth.belowTransducer',
      'environment.wind.angleApparent',
      'environment.wind.speedApparent',
      'navigation.attitude.pitch',
      'navigation.attitude.roll',
      'navigation.attitude.yaw',
      'navigation.headingMagnetic',
      'navigation.speedOverGround'
    ])
    expect(catalog.get('navigation.attitude.roll')).toMatchObject({ siUnit: 'rad', value: 0.1, name: 'Attitude roll' })
    expect(catalog.get('environment.wind.speedApparent')).toMatchObject({ name: 'AWS', siUnit: 'm/s', at: Date.parse(at) })
  })

  it('takes live values, and paths the tree didn’t have', () => {
    const live = catalogFromTree(tree)
    applyValue(live, 'navigation.speedOverGround', 3.1, 5)
    applyValue(live, 'environment.water.temperature', 285.2, 6)
    applyValue(live, 'notifications.anchor', 1, 7)
    expect(live.get('navigation.speedOverGround')).toMatchObject({ value: 3.1, at: 5 })
    expect(live.get('environment.water.temperature')).toMatchObject({ siUnit: 'K', name: 'Water temperature' })
    applyValue(live, 'tanks.freshWater.0.currentLevel', 0.6, 8)
    expect(live.get('tanks.freshWater.0.currentLevel')).toMatchObject({ siUnit: 'ratio', name: 'Fresh water current level' })
    expect(live.has('notifications.anchor')).toBe(false)
  })

  it('groups and searches by name and path, and keeps only what the slot takes', () => {
    const groups = valueGroups(catalog.values(), (si) => roleAccepts('needle', si), '')
    expect(groups.map((g) => g.key)).toEqual(['environment', 'navigation'])
    expect(groups[1].sources.map((s) => s.path)).toContain('navigation.headingMagnetic')
    expect(valueGroups(catalog.values(), () => true, 'transd').flatMap((g) => g.sources.map((s) => s.path))).toEqual([
      'environment.depth.belowTransducer'
    ])
  })

  it('gives a value its usual short label', () => {
    expect(defaultLabel('navigation.speedOverGround', 'Speed over ground')).toBe('SOG')
    expect(defaultLabel('environment.depth.belowKeel', 'Depth below keel')).toBe('DEPTH')
    expect(defaultLabel('tanks.freshWater.0.currentLevel', 'Current level')).toBe('FRESHWAT')
    expect(defaultLabel('navigation.attitude.roll', 'Attitude roll')).toBe('ATTITUDE')
    expect(sanitizeLabelInput('sog|kn,@long name')).toBe('SOGKNLON')
  })

  it('names the automatic unit by what it means on this boat', () => {
    const f = autoUnitFor({ a: { unit: '°F', text: '°F', scale: null, offset: null, decimals: 0 } }, 'a', 'K')
    expect(choiceName({ unit: 'auto', format: 'number' }, 'K', f)).toBe('Automatic (°F)')
    expect(defaultDecimals({ unit: 'auto', format: 'number' }, 'K', f)).toBe(0)
    expect(defaultDecimals({ unit: 'inHg', format: 'number' }, 'Pa', f)).toBe(2)
    expect(choiceName({ unit: 'auto', format: 'number' }, 'K', autoUnitFor({}, 'a', 'K'))).toBe('Automatic (°C)')
    expect(choiceName({ unit: 'auto', format: 'number' }, null, autoUnitFor({}, 'a', null))).toBe('Automatic (no unit)')
  })

  it('offers only the units a value converts to, and degrees with side for wind angles', () => {
    expect(displayChoices('m/s', false).map((c) => c.unit)).toEqual(['auto', 'kn', 'km/h', 'm/s', 'mph', 'Bf'])
    expect(displayChoices('K', false).map((c) => c.unit)).toEqual(['auto', '°C', '°F'])
    expect(displayChoices(null, false).map((c) => c.unit)).toEqual(['auto', ''])
    expect(defaultChoice('environment.outside.temperature', 'K', false)).toEqual({ unit: 'auto', format: 'number' })
    expect(displayChoices('rad', true)).toEqual([{ unit: '', format: 'angleSide' }])
    expect(defaultChoice('navigation.headingMagnetic', 'rad', false)).toEqual({ unit: '', format: 'number' })
    expect(defaultChoice('environment.wind.angleApparent', 'rad', false)).toEqual({ unit: '', format: 'angleSide' })
  })
})

describe('a page draft', () => {
  const catalog = catalogFromTree(tree)
  const sog: Slot = { path: 'navigation.speedOverGround', label: 'SOG', unit: 'kn', decimals: 1, format: 'number' }
  const hdg: Slot = { path: 'navigation.headingMagnetic', label: 'HDG', unit: '', decimals: 0, format: 'number' }

  it('starts as two empty values with a fresh id, and saves only when every slot has a value', () => {
    const draft = newPageDraft(new Set(['page-aaaa']), (() => {
      const ids = ['aaaa', 'bbbb']
      return () => ids.shift()!
    })())
    expect(draft).toMatchObject({ id: 'page-bbbb', layout: 'two', slots: [null, null], name: '' })
    expect(toPage(draft)).toBeNull()
    expect(draftProblem(draft)).toBe('Choose a value for Top.')
    expect(draftProblem(withName({ ...draft, slots: [], layout: 'one' }, ''))).not.toBeNull()
    const one = withSlot(draft, 0, sog.path, { unit: 'kn', format: 'number' }, 1, catalog)
    expect(one.name).toBe('Navigation speed over ground')
    expect(draftProblem(one)).toBe('Choose a value for Bottom.')
    const both = withSlot(one, 1, hdg.path, { unit: '', format: 'number' }, 0, catalog)
    expect(both.name).toBe('Navigation speed over ground · Navigation heading magnetic')
    expect(toPage(both)?.slots.map((s) => s.label)).toEqual(['SOG', 'HDG'])
    expect(draftProblem(withLabel(both, 1, ''))).toBe('Bottom: the label is empty.')
  })

  it('keeps a typed name and a label when the same value is chosen again', () => {
    const named = withName({ id: 'p', name: '', layout: 'one', slots: [{ ...sog, label: 'FART' }], nameEdited: false }, 'Fart')
    const again = withSlot(named, 0, sog.path, { unit: 'km/h', format: 'number' }, 0, catalog)
    expect(again).toMatchObject({ name: 'Fart', slots: [{ label: 'FART', unit: 'km/h', decimals: 0 }] })
  })

  it('switches layout keeping what fits, filling the dial from the wind', () => {
    const page = { id: 'p', name: 'X', layout: 'two' as const, slots: [sog, hdg], nameEdited: true }
    expect(withLayout(page, 'one', catalog).slots).toEqual([sog])
    expect(withLayout(page, 'three', catalog).slots).toEqual([sog, hdg, null])
    const dial = withLayout(page, 'dial', catalog)
    expect(dial.slots.map((s) => s?.path ?? null)).toEqual([
      'navigation.speedOverGround',
      'navigation.headingMagnetic',
      null,
      null
    ])
    expect(dial.slots[1]).toMatchObject({ format: 'angleSide', unit: '' })
    const wind = withLayout({ ...page, slots: [null, null] }, 'dial', catalog)
    expect(wind.slots.map((s) => s?.label ?? null)).toEqual(['AWS', 'AWA', null, null])
  })

  it('shows the small numbers of the dial when asked to', () => {
    const wind = withLayout({ id: 'p', name: 'X', layout: 'two', slots: [null, null], nameEdited: true }, 'dial', catalog)
    expect(wind.slots[1]?.showNumber).toBeUndefined()
    expect(firstTwo(wind).map((s) => s.label)).toEqual(['AWS'])
    const shown = withNumber(wind, 1, true, catalog)
    expect(shown.slots[1]?.showNumber).toBe(true)
    expect(firstTwo(shown).map((s) => s.label)).toEqual(['AWS', 'AWA'])
    expect(glanceStart(shown, new Map())[1]).not.toHaveProperty('showNumber')
    // Choosing the value again keeps it, another layout drops it.
    const path = shown.slots[1]!.path
    expect(withSlot(shown, 1, path, { unit: '', format: 'angleSide' }, 0, catalog).slots[1]?.showNumber).toBe(true)
    expect(withLayout(shown, 'two', catalog).slots[1]).not.toHaveProperty('showNumber')
    // A label that can't be saved goes with the field it was typed in.
    const off = withNumber(withLabel(shown, 1, ''), 1, false, catalog)
    expect(off.slots[1]).toEqual(wind.slots[1])
    // Not the large value, the marker or an empty slot.
    for (const i of [0, 2, 3]) expect(withNumber(wind, i, true, catalog)).toBe(wind)
  })

  it('names itself from its values until someone types a name', () => {
    expect(autoName([sog, null], catalog)).toBe('Navigation speed over ground')
  })

  it('switches to the course page, which has no values, and gets them back afterwards', () => {
    const page = { id: 'p', name: '', layout: 'two' as const, slots: [sog, hdg], nameEdited: false }
    const course = withLayout(page, 'course', catalog)
    expect(course).toMatchObject({ layout: 'course', slots: [], name: 'Course' })
    expect(draftProblem(course)).toBeNull()
    expect(toPage(course)).toEqual({ id: 'p', name: 'Course', layout: 'course', slots: [] })
    expect(withLayout(withLayout(course, 'anchor', catalog), 'two', catalog)).toEqual({ ...page, name: withLayout(course, 'two', catalog).name })
    // A typed name stays.
    expect(withLayout({ ...page, name: 'Hem', nameEdited: true }, 'course', catalog).name).toBe('Hem')
  })

  it('does the same with the anchor page', () => {
    const page = { id: 'p', name: '', layout: 'two' as const, slots: [sog, hdg], nameEdited: false }
    const anchor = withLayout(page, 'anchor', catalog)
    expect(toPage(anchor)).toEqual({ id: 'p', name: 'Anchor', layout: 'anchor', slots: [] })
    expect(withLayout(anchor, 'two', catalog).slots).toEqual([sog, hdg])
  })
})

describe('the glance draft', () => {
  const catalog = catalogFromTree(tree)
  const sog: Slot = { path: 'navigation.speedOverGround', label: 'SOG', unit: 'kn', decimals: 1, format: 'number' }
  const depth: Slot = { path: 'environment.depth.belowTransducer', label: 'DEPTH', unit: 'm', decimals: 1, format: 'number' }
  const page = toDraft({ id: 'p', name: 'P', layout: 'two', slots: [sog, depth] })

  it('starts from what the watch shows by itself, and is saved without its empty places', () => {
    expect(glanceStart(page, catalog).map((s) => s?.label)).toEqual(['HDG', 'SOG', 'DEPTH'])
    expect(glanceStart(page, new Map()).map((s) => s?.label ?? null)).toEqual(['SOG', 'DEPTH', null])
    expect(glanceStart(undefined, new Map())).toEqual([null, null, null])
    expect(toGlance([sog, null, depth])).toEqual([sog, depth])
  })

  it('reads and writes the setting, where no choice is no field', () => {
    expect(toGlanceDraft(undefined)).toBeNull()
    expect(toGlanceDraft([])).toBeNull()
    expect(toGlanceDraft([sog])).toEqual([sog, null, null])
    expect(toGlance(null)).toBeUndefined()
    expect(toGlance([null, null, null])).toBeUndefined()
  })

  it('needs its large value and good labels, nothing more', () => {
    expect(glanceProblem(null)).toBeNull()
    expect(glanceProblem([sog, null, null])).toBeNull()
    expect(glanceProblem([null, sog, null])).toMatch(/^Choose a value for Large value/)
    expect(glanceProblem([sog, { ...depth, label: '' }, null])).toMatch(/^Small, first: /)
  })

  it('takes a value that is on no page', () => {
    const path = 'navigation.attitude.roll'
    const slot = slotFor(null, path, defaultChoice(path, 'rad', false), 0, catalog)
    expect(slot).toMatchObject({ path, decimals: 0 })
    expect(slot.label).not.toBe('')
  })

  it('draws every line, and escapes it', () => {
    const svg = glanceSvg(['A&B 1', 'SOG 5.8 kn', 'DEPTH —'], 300, 'x "y"')
    expect(svg).toContain('A&amp;B 1')
    expect(svg).toContain('SOG 5.8 kn')
    expect(svg).toContain('DEPTH —')
    expect(svg).toContain('aria-label="x &quot;y&quot;"')
  })
})

describe('the watch face', () => {
  it('splits the dial needle from what is shown', () => {
    expect(splitNeedle('32° P@-32')).toEqual({ shown: '32° P', needle: -32 })
    expect(splitNeedle('12.4')).toEqual({ shown: '12.4', needle: null })
  })

  it('draws the number large and the rest of the text small with the unit, shrunk to fit', () => {
    const slot = (label: string, unit: string) => ({ path: 'a', label, unit, decimals: 0, format: 'number' as const })
    const page = { id: 'p', name: 'x', layout: 'two' as const, slots: [slot('A', ''), slot('B', 'hPa')] }
    const svg = drawPage(page, ['38° S', '1013.2'])
    expect(svg).toContain('font-size="67.0" font-weight="700">38°</tspan><tspan font-size="17" fill="#AAAAAA" dx="2.5">S<')
    expect(Number(/font-size="([\d.]+)" font-weight="700">1013\.2</.exec(svg)?.[1])).toBeLessThan(60)
  })

  it('centres the number, not the number with its unit, unless the unit needs the room', () => {
    const at = (text: string, unit: string) => {
      const slot = { path: 'a', label: 'A', unit, decimals: 0, format: 'number' as const }
      const svg = drawPage({ id: 'p', name: 'x', layout: 'one' as const, slots: [slot] }, [text])
      return Number(/<text x="([\d.]+)" y="134"/.exec(svg)?.[1])
    }
    expect(at('22', '')).toBe(109)
    // The text is anchored in its middle, so half the unit's width to the right puts the number at 109.
    expect(at('22', '%')).toBeCloseTo(109 + (3 + 0.52 * 17) / 2, 1)
    // Too long to fit at full size: the number and the unit are centred together.
    expect(at('1013.2', 'hPa')).toBe(109)
  })

  it('draws the dial with the apparent wind speed alone, or with the small numbers asked for', () => {
    const slot = (label: string, showNumber?: boolean): Slot => ({ path: 'a', label, unit: '', decimals: 0, format: 'number', ...(showNumber ? { showNumber } : {}) })
    const draw = (angle: boolean, speed: boolean) =>
      drawPage({ id: 'p', name: 'x', layout: 'dial', slots: [slot('AWS'), slot('AWA', angle), slot('TWS', speed), slot('TWA')] }, ['14.2', '38° S@38', '10.9', '52° S@52'])
    const labels = (svg: string) => ['AWS', 'AWA', 'TWS', 'TWA'].filter((l) => svg.includes(`>${l}<`))
    expect(labels(draw(false, false))).toEqual(['AWS'])
    expect(labels(draw(true, false))).toEqual(['AWS', 'AWA'])
    expect(labels(draw(false, true))).toEqual(['AWS', 'TWS'])
    expect(labels(draw(true, true))).toEqual(['AWS', 'AWA', 'TWS'])
    // The boat only behind the one number.
    expect([draw(false, false), draw(true, false), draw(false, true), draw(true, true)].map((svg) => svg.includes('class="hull"'))).toEqual([true, false, false, false])
    // Both markers, whatever the numbers.
    for (const svg of [draw(false, false), draw(true, true)]) expect(svg.match(/<polygon/g)).toHaveLength(2)
  })

  it('marks the values in a zone: a frame for a warning, a filled plate for an alarm', () => {
    const slot = (label: string): Slot => ({ path: 'a', label, unit: '', decimals: 0, format: 'number' })
    const page = { id: 'p', name: 'x', layout: 'three' as const, slots: [slot('BATTERY'), slot('VOLTAGE'), slot('AMPS')] }
    const texts = ['22', '12.1', '-4.2']
    expect(drawPage(page, texts)).not.toContain('<rect')
    expect(drawPage(page, texts, [0, 0, 0])).toBe(drawPage(page, texts))
    const marked = drawPage(page, texts, [1, 2, 0])
    expect(marked.match(/<rect [^>]*>/g)).toHaveLength(2)
    expect(marked).toMatch(/<rect [^>]*fill="#000000" stroke="#FFAA00"[^>]*><text [^>]*fill="#FFAA00"[^>]*>BATTERY</)
    expect(marked).toMatch(/<rect [^>]*fill="#FF0000" stroke="#FF0000"[^>]*><text [^>]*fill="#000000"[^>]*>VOLTAGE</)
    expect(marked).toMatch(/fill="#AAAAAA"[^>]*>AMPS</)
  })

  it('escapes what it draws', () => {
    const svg = faceSvg(
      { id: 'p', name: 'x', layout: 'one', slots: [{ path: 'a', label: '<B>', unit: '', decimals: 0, format: 'number' }] },
      ['1'],
      100,
      'Label "with" quotes'
    )
    expect(svg).toContain('&lt;B&gt;')
    expect(svg).toContain('aria-label="Label &quot;with&quot; quotes"')
  })

  it('draws the course page: a white turn, coloured for the last two minutes with the new course', () => {
    const course = (changes: Record<number, string>) => drawCourse(EXAMPLE_COURSE.map((text, i) => changes[i] ?? text))
    const turnAt = (fill: string, degrees: number) => new RegExp(`fill="${fill}" transform="translate\\(129.7 [\\d.]+\\) rotate\\(${degrees}\\)"`)
    const far = course({})
    expect(far).toMatch(turnAt('#FFFFFF', 62))
    expect(far).toContain('>8<')
    expect(far).toContain('>0.8<')
    expect(far).not.toContain('128°')

    const near = course({ 1: '0.2', 2: '2 min', 6: '20' })
    expect(near).toMatch(turnAt('#00AA00', 62))
    expect(near).toContain('>128°<')
    expect(near).not.toContain('>min<')
    expect(course({ 2: '1 min', 3: '40° P@-40' })).toMatch(turnAt('#FF0000', -40))
    // The arrow stops short of the line it bends back over.
    expect(course({ 3: '150° P@-150' })).toMatch(turnAt('#FFFFFF', -120))

    // No time: the distance alone.
    const falling = course({ 1: '1.5@km', 2: '—' })
    expect(falling).toContain('>1.5<')
    expect(falling).toContain('>km<')
    expect(falling).not.toContain('>min<')
    expect(course({ 2: '1 h 05' })).toContain('>05<')

    // The last leg has the destination's mark and stays white to the end.
    const last = course({ 2: '1 min', 3: '—', 4: '—' })
    expect(last).not.toContain('rotate(')
    expect(last).toContain('>1<')
    expect(drawCourse(Array(11).fill('—'))).toContain('No course')
  })
  it('draws the anchor page in every state', () => {
    const anchor = (changes: Record<number, string>) => drawAnchor(EXAMPLE_ANCHOR.map((text, i) => changes[i] ?? text), EXAMPLE_TRAIL)
    const holding = anchor({})
    expect(holding).toContain('>23<')
    expect(holding).toContain('>35 m<')
    expect(holding.match(/<polyline/g)).toHaveLength(2)
    expect(holding).not.toContain('OUTSIDE')
    // The trail of another ring stays away.
    expect(anchor({ 3: '2:225:617' })).not.toContain('<polyline')

    expect(anchor({ 0: '2', 1: '32' })).toContain('stroke="#FFAA00"')
    const outside = anchor({ 0: '3', 1: '412', 3: '1:4000:11000' })
    expect(outside).toContain('OUTSIDE')
    // The boat stays on the face, and the unit follows the server's.
    const [x, y] = /translate\(([\d.]+) ([\d.]+)\) rotate/.exec(outside)!.slice(1).map(Number)
    expect(Math.hypot(x - 109, y - 109)).toBeCloseTo(93, 0)
    expect(anchor({ 1: '75@ft', 2: '115 ft' })).toContain('>ft<')

    const unset = anchor({ 2: '—', 4: 'No alarm set' })
    expect(unset).toContain('No alarm set')
    expect(unset).not.toContain('r="80"')
    expect(anchor({ 1: '—', 3: '—', 4: 'No GPS position' })).not.toContain('<polygon')
    expect(anchor({ 0: '0', 1: '—', 2: '—', 3: '—' })).toContain('Anchor up')
    expect(drawAnchor(Array(5).fill('—'))).not.toContain('Anchor up')
  })
})
