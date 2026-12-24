import { WatchSettings } from '../src/settings/model'
import { parseSettingsText } from '../src/settings/validate'

/** The example document from `docs/watch-protocol.md`, version 2. The phone app's tests use the same one. */
export const EXAMPLE_SETTINGS_JSON = `
{
  "schemaVersion": 2,
  "configId": 7,
  "maxAgeSeconds": { "default": 10, "electrical": 120, "tanks": 120 },
  "pages": [
    {
      "id": "wind",
      "name": "Wind",
      "layout": "dial",
      "slots": [
        { "path": "environment.wind.speedApparent", "label": "AWS", "unit": "kn", "decimals": 1, "format": "number" },
        { "path": "environment.wind.angleApparent", "label": "AWA", "unit": "", "decimals": 0, "format": "angleSide" },
        { "path": "environment.wind.speedTrue", "label": "TWS", "unit": "kn", "decimals": 1, "format": "number" },
        { "path": "environment.wind.angleTrueWater", "label": "TWA", "unit": "", "decimals": 0, "format": "angleSide" }
      ]
    },
    {
      "id": "speed-depth",
      "name": "Speed and depth",
      "layout": "two",
      "slots": [
        { "path": "navigation.speedOverGround", "label": "SOG", "unit": "kn", "decimals": 1, "format": "number" },
        { "path": "environment.depth.belowTransducer", "label": "DEPTH", "unit": "m", "decimals": 1, "format": "number" }
      ]
    },
    {
      "id": "battery",
      "name": "Battery",
      "layout": "three",
      "slots": [
        { "path": "electrical.batteries.house.capacity.stateOfCharge", "label": "BATTERY", "unit": "%", "decimals": 0, "format": "number" },
        { "path": "electrical.batteries.house.voltage", "label": "VOLTAGE", "unit": "V", "decimals": 1, "format": "number" },
        { "path": "electrical.batteries.house.current", "label": "AMPS", "unit": "A", "decimals": 1, "format": "number" }
      ]
    }
  ]
}
`

export function exampleSettings(): WatchSettings {
  const parsed = parseSettingsText(EXAMPLE_SETTINGS_JSON)
  if (!parsed.ok) throw new Error('example settings are invalid')
  return parsed.settings
}

/** The example text with the first [from] replaced by [to]. */
export function example(from: string, to: string): string {
  if (!EXAMPLE_SETTINGS_JSON.includes(from)) throw new Error(`not in the example: ${from}`)
  return EXAMPLE_SETTINGS_JSON.replace(from, to)
}
