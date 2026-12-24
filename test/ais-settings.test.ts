import { describe, expect, it } from 'vitest'
import { AisSettings, DEFAULT_AIS, MAX_NEARBY_METERS, WatchSettings, toDocument } from '../src/settings/model'
import { parseSettings, validateSettings } from '../src/settings/validate'
import { AIS_NAMES, NEARBY_CHOICES, aisSummary, nearbyChoices, nearbyText } from '../web/draft'
import { aisSvg } from '../web/face'
import { EXAMPLE_SETTINGS_JSON, exampleSettings } from './example'

const parse = (ais: unknown) => parseSettings({ ...JSON.parse(EXAMPLE_SETTINGS_JSON), ais })
const problems = (ais: unknown) => {
  const parsed = parse(ais)
  return parsed.ok ? [] : parsed.issues.map((i) => `${i.where}:${i.problem}`)
}

describe('the AIS targets in the settings', () => {
  it('are kept, last in the document', () => {
    const ais: AisSettings = { show: 'warnings', nearbyMeters: 926 }
    const parsed = parse(ais)
    if (!parsed.ok) throw new Error('refused')
    expect(parsed.settings.ais).toEqual(ais)
    const document = toDocument(parsed.settings)
    expect(Object.keys(document)).toEqual(['schemaVersion', 'configId', 'maxAgeSeconds', 'pages', 'ais'])
    expect(JSON.stringify(document.ais)).toBe('{"show":"warnings","nearbyMeters":926}')
  })

  it('are left out for the default, so a document from before them stays as it was', () => {
    const parsed = parse({ ...DEFAULT_AIS })
    expect(parsed.ok && 'ais' in parsed.settings).toBe(false)
    expect('ais' in toDocument({ ...exampleSettings(), ais: { ...DEFAULT_AIS } })).toBe(false)
    expect(parse(undefined).ok).toBe(true)
  })

  it('refuse an unknown choice, and a distance missing or out of range', () => {
    expect(problems({ show: 'all', nearbyMeters: 1852 })).toEqual(['ais.show:UnknownAisChoice'])
    expect(problems({})).toEqual(['ais.show:Missing', 'ais.nearbyMeters:Missing'])
    expect(problems({ show: 'nearby', nearbyMeters: 0 })).toEqual(['ais.nearbyMeters:NearbyDistanceOutOfRange'])
    expect(problems({ show: 'nearby', nearbyMeters: MAX_NEARBY_METERS })).toEqual([])
    expect(problems({ show: 'nearby', nearbyMeters: MAX_NEARBY_METERS + 1 })).toEqual(['ais.nearbyMeters:NearbyDistanceOutOfRange'])
    expect(problems({ show: 'nearby', nearbyMeters: 100.5 })).toEqual([':Malformed'])
    expect(problems('off')).toEqual([':Malformed'])
    const odd: WatchSettings = { ...exampleSettings(), ais: { show: 'nearby', nearbyMeters: 0.5 } }
    expect(validateSettings(odd).map((i) => i.problem)).toEqual(['NearbyDistanceOutOfRange'])
  })
})

describe('the AIS targets in the web app', () => {
  it('names what is chosen, with the distance only where it counts', () => {
    expect(aisSummary()).toBe('Nearby and warnings, 1 NM')
    expect(aisSummary({ show: 'nearby', nearbyMeters: 463 })).toBe('Nearby and warnings, 0.25 NM')
    expect(aisSummary({ show: 'warnings', nearbyMeters: 463 })).toBe(AIS_NAMES.warnings)
    expect(aisSummary({ show: 'off', nearbyMeters: 463 })).toBe('Off')
  })

  it('offers distances the plugin accepts, and one saved from somewhere else', () => {
    expect(NEARBY_CHOICES.map(nearbyText)).toEqual(['0.25 NM', '0.5 NM', '1 NM', '2 NM', '5 NM'])
    for (const nearbyMeters of NEARBY_CHOICES) expect(problems({ show: 'nearby', nearbyMeters })).toEqual([])
    expect(nearbyChoices(1852)).toEqual(NEARBY_CHOICES)
    expect(nearbyChoices(1000)).toEqual([463, 926, 1000, 1852, 3704, 9260])
  })

  it('draws the ships that are let through', () => {
    // One circle is the watch itself.
    const dots = (svg: string) => svg.match(/<circle/g)!.length - 1
    expect(dots(aisSvg('nearby', 260, 'x'))).toBe(4)
    expect(dots(aisSvg('warnings', 260, 'x'))).toBe(2)
    expect(dots(aisSvg('off', 260, 'x'))).toBe(0)
    expect(aisSvg('off', 76, null)).toContain('aria-hidden="true"')
  })
})
