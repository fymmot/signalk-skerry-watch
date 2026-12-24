import { describe, expect, it } from 'vitest'
import { toDocument } from '../src/settings/model'
import { Problem, labelProblem, parseSettingsText, validateSettings } from '../src/settings/validate'
import { EXAMPLE_SETTINGS_JSON, example, exampleSettings } from './example'

function issues(text: string) {
  const parsed = parseSettingsText(text)
  if (parsed.ok) throw new Error('expected an invalid document')
  return parsed.issues
}

const problems = (text: string) => issues(text).map((i) => `${i.where}:${i.problem}`).sort()
const only = (where: string, problem: Problem) => [`${where}:${problem}`]

describe('settings document', () => {
  it('the example document parses', () => {
    const s = exampleSettings()
    expect(s.configId).toBe(7)
    expect(s.pages.map((p) => p.id)).toEqual(['wind', 'speed-depth', 'battery'])
    expect(s.pages[0].slots[1]).toEqual({ path: 'environment.wind.angleApparent', label: 'AWA', unit: '', decimals: 0, format: 'angleSide' })
  })

  it('round trips through JSON with the documented key order', () => {
    const text = JSON.stringify(toDocument(exampleSettings()))
    expect(JSON.parse(text)).toEqual(JSON.parse(EXAMPLE_SETTINGS_JSON))
    expect(Object.keys(JSON.parse(text))).toEqual(['schemaVersion', 'configId', 'maxAgeSeconds', 'pages'])
  })

  it('unknown fields are tolerated', () => {
    expect(parseSettingsText(example('"configId": 7', '"configId": 7, "colour": "red"')).ok).toBe(true)
  })

  it.each(['', '{', '[]', 'null', '42', '"text"', '{"pages": 3}', '{"pages": [1]}', '{"configId": "7"}'])(
    'garbage never throws: %j',
    (text) => {
      expect(issues(text)[0].problem).toBe('Malformed')
    }
  )

  it.each([1, 3])('schema version %i is refused on its own', (version) => {
    expect(issues(example('"schemaVersion": 2', `"schemaVersion": ${version}`))).toEqual([
      { where: 'schemaVersion', problem: 'UnsupportedSchemaVersion', detail: String(version) }
    ])
  })

  it('missing fields are named', () => {
    const p = problems('{"schemaVersion":2,"pages":[{"id":"a","layout":"one","slots":[{"path":"x"}]}]}')
    expect(p).toContain('configId:Missing')
    expect(p).toContain('maxAgeSeconds:Missing')
    expect(p).toContain('pages[0].name:Missing')
    expect(p).toContain('pages[0].slots[0].label:Missing')
    expect(p).toContain('pages[0].slots[0].unit:Missing')
    // A missing label isn't also reported as blank.
    expect(p).not.toContain('pages[0].slots[0].label:Blank')
  })

  it('label rules', () => {
    expect(problems(example('"label": "AWS"', '"label": "WINDSPEED"'))).toEqual(only('pages[0].slots[0].label', 'LabelTooLong'))
    expect(problems(example('"label": "AWS"', '"label": "Aws"'))).toEqual(only('pages[0].slots[0].label', 'LabelNotCapitals'))
    for (const c of ['|', ';', ',', '@']) {
      expect(problems(example('"label": "AWS"', `"label": "A${c}S"`))).toEqual(only('pages[0].slots[0].label', 'LabelForbiddenCharacter'))
    }
    expect(problems(example('"label": "AWS"', '"label": " "'))).toEqual(only('pages[0].slots[0].label', 'Blank'))
    // Digits, spaces and capitals outside ASCII are fine.
    expect(labelProblem('TANK 2')).toBeNull()
    expect(labelProblem('SJÖ')).toBeNull()
  })

  it('layout, unit, format and decimals', () => {
    expect(problems(example('"layout": "two"', '"layout": "four"'))).toEqual(only('pages[1].layout', 'UnknownLayout'))
    expect(problems(example('"layout": "two"', '"layout": "one"'))).toEqual(only('pages[1].slots', 'WrongSlotCount'))
    expect(problems(example('"label": "SOG", "unit": "kn"', '"label": "SOG", "unit": "furlong"'))).toEqual(
      only('pages[1].slots[0].unit', 'UnknownUnit')
    )
    expect(
      problems(example('"label": "SOG", "unit": "kn", "decimals": 1, "format": "number"', '"label": "SOG", "unit": "kn", "decimals": 1, "format": "text"'))
    ).toEqual(only('pages[1].slots[0].format', 'UnknownFormat'))
    expect(problems(example('"label": "SOG", "unit": "kn", "decimals": 1', '"label": "SOG", "unit": "kn", "decimals": 3'))).toEqual(
      only('pages[1].slots[0].decimals', 'DecimalsOutOfRange')
    )
    expect(problems(example('"label": "AWA", "unit": ""', '"label": "AWA", "unit": "kn"'))).toEqual(
      only('pages[0].slots[1].unit', 'AngleSideNeedsNoUnit')
    )
    expect(problems(example('"decimals": 0, "format": "angleSide"', '"decimals": 0, "format": "number"'))).toEqual(
      only('pages[0].slots[1].format', 'DialNeedsSpeedThenAngle')
    )
    expect(
      problems(example('"label": "TWA", "unit": "", "decimals": 0, "format": "angleSide"', '"label": "TWA", "unit": "", "decimals": 0, "format": "number"'))
    ).toEqual(only('pages[0].slots[3].format', 'DialNeedsSpeedThenAngle'))
    expect(
      problems(example('"label": "TWS", "unit": "kn", "decimals": 1, "format": "number"', '"label": "TWS", "unit": "", "decimals": 1, "format": "angleSide"'))
    ).toEqual(only('pages[0].slots[2].format', 'DialNeedsSpeedThenAngle'))
    expect(problems(example('"layout": "dial"', '"layout": "three"'))).toEqual(only('pages[0].slots', 'WrongSlotCount'))
    expect(problems(example('"layout": "three"', '"layout": "two"'))).toEqual(only('pages[2].slots', 'WrongSlotCount'))
    expect(parseSettingsText(example('"label": "SOG", "unit": "kn"', '"label": "SOG", "unit": "auto"')).ok).toBe(true)
    // m/s is a slot unit, for wind.
    expect(parseSettingsText(example('"label": "AWS", "unit": "kn"', '"label": "AWS", "unit": "m/s"')).ok).toBe(true)
  })

  it('a dial shows its small numbers only when asked to', () => {
    const angle = '"label": "AWA", "unit": "", "decimals": 0, "format": "angleSide"'
    const read = (from: string, to: string) => {
      const parsed = parseSettingsText(example(from, to))
      return parsed.ok ? toDocument(parsed.settings).pages.map((p) => p.slots.map((s) => s.showNumber)) : parsed.issues.map((i) => i.problem)
    }
    const none = [[undefined, undefined, undefined, undefined], [undefined, undefined], [undefined, undefined, undefined]]
    expect(read(angle, `${angle}, "showNumber": true`)).toEqual([[undefined, true, undefined, undefined], ...none.slice(1)])
    expect(read(angle, `${angle}, "showNumber": false`)).toEqual(none)
    expect(read(angle, `${angle}, "showNumber": "yes"`)).toEqual(['Malformed'])
    // Elsewhere it means nothing, and isn't kept.
    const sog = '"label": "SOG", "unit": "kn", "decimals": 1, "format": "number"'
    expect(read(sog, `${sog}, "showNumber": true`)).toEqual(none)
  })

  it('pages, ids and ages', () => {
    expect(problems(example('"id": "speed-depth"', '"id": "wind"'))).toEqual(only('pages[1].id', 'DuplicatePageId'))
    expect(problems(example('"default": 10', '"default": 0'))).toEqual(only('maxAgeSeconds.default', 'NotPositive'))
    expect(problems(example('"configId": 7', '"configId": -1'))).toEqual(only('configId', 'NegativeConfigId'))
    const s = exampleSettings()
    const nine = { ...s, pages: ['', '2', '3'].flatMap((n) => s.pages.map((p) => ({ ...p, id: p.id + n }))) }
    expect(validateSettings({ ...nine, pages: nine.pages.slice(0, 8) })).toEqual([])
    expect(validateSettings(nine).map((i) => `${i.where}:${i.problem}`)).toEqual(['pages:TooManyPages'])
    expect(validateSettings({ ...s, pages: [] })).toEqual([])
  })

  it('every broken rule is reported, not only the first', () => {
    const text = example('"label": "AWS"', '"label": "aws"').replace('"decimals": 0', '"decimals": 9')
    expect(issues(text)).toHaveLength(2)
  })
})
