import { AUTO } from '../format/units'
import { DEFAULT_MAX_AGE, Page, SCHEMA_VERSION, Slot, WatchSettings } from './model'

/*
 * First-time pages from the paths the server has. The watch uses
 * them over BLE until someone saves pages. Their units are
 * `auto`: they follow the server's unit preferences.
 */

const APPARENT_WIND_SPEED = 'environment.wind.speedApparent'
const APPARENT_WIND_ANGLE = 'environment.wind.angleApparent'
const TRUE_WIND_SPEED = 'environment.wind.speedTrue'
const TRUE_WIND_ANGLE = 'environment.wind.angleTrueWater'
const SPEED_OVER_GROUND = 'navigation.speedOverGround'
const DEPTH_PATHS = ['environment.depth.belowTransducer', 'environment.depth.belowKeel', 'environment.depth.belowSurface']
const BATTERIES = 'electrical.batteries.'
const STATE_OF_CHARGE = '.capacity.stateOfCharge'
const VOLTAGE = '.voltage'
const CURRENT = '.current'

const slot = (path: string, label: string, unit: Slot['unit'], decimals: number, format: Slot['format'] = 'number'): Slot => ({
  path,
  label,
  unit,
  decimals,
  format
})

/**
 * - **Wind**: a dial, when apparent wind speed and angle both exist. Its only number is the apparent wind speed. It
 *   also holds true wind speed and angle: the angle is a marker on a server that has it.
 * - **Speed and depth**: speed over ground and the first depth path that exists.
 * - **Battery**: the first battery's state of charge and voltage, large and small when its current exists too.
 *   One with both state of charge and voltage comes first, then one called `house`, then the others by id.
 *
 * A page shows the values that exist and is left out when none does: three become one large and two small, two a
 * two-value page, one a one-value page. `configId` is 0: the first save makes it 1.
 */
export function defaultSettings(availablePaths: Set<string>): WatchSettings {
  const pages: Page[] = []

  if (availablePaths.has(APPARENT_WIND_SPEED) && availablePaths.has(APPARENT_WIND_ANGLE)) {
    pages.push({
      id: 'wind',
      name: 'Wind',
      layout: 'dial',
      slots: [
        slot(APPARENT_WIND_SPEED, 'AWS', AUTO, 1),
        slot(APPARENT_WIND_ANGLE, 'AWA', '', 0, 'angleSide'),
        slot(TRUE_WIND_SPEED, 'TWS', AUTO, 1),
        slot(TRUE_WIND_ANGLE, 'TWA', '', 0, 'angleSide')
      ]
    })
  }

  const sog = availablePaths.has(SPEED_OVER_GROUND) ? slot(SPEED_OVER_GROUND, 'SOG', AUTO, 1) : null
  const depthPath = DEPTH_PATHS.find((p) => availablePaths.has(p))
  const depth = depthPath ? slot(depthPath, 'DEPTH', AUTO, 1) : null
  const speedDepth = pageOf('speed-depth', 'Speed and depth', [sog, 'Speed'], [depth, 'Depth'])
  if (speedDepth) pages.push(speedDepth)

  const battery = firstBattery(availablePaths)
  if (battery !== null) {
    const socPath = `${BATTERIES}${battery}${STATE_OF_CHARGE}`
    const voltsPath = `${BATTERIES}${battery}${VOLTAGE}`
    const soc = availablePaths.has(socPath) ? slot(socPath, 'BATTERY', AUTO, 0) : null
    const volts = availablePaths.has(voltsPath) ? slot(voltsPath, 'VOLTAGE', AUTO, 1) : null
    const ampsPath = `${BATTERIES}${battery}${CURRENT}`
    const amps = availablePaths.has(ampsPath) ? slot(ampsPath, 'AMPS', AUTO, 1) : null
    const page = pageOf('battery', 'Battery', [soc, 'Battery'], [volts, 'Battery'], [amps, 'Battery'])
    if (page) pages.push(page)
  }

  return { schemaVersion: SCHEMA_VERSION, configId: 0, maxAgeSeconds: { ...DEFAULT_MAX_AGE }, pages }
}

/** A page of the values that exist, each with the name it gets when alone; [allName] when there are more. */
function pageOf(id: string, allName: string, ...values: Array<[Slot | null, string]>): Page | null {
  const present = values.filter((v): v is [Slot, string] => v[0] !== null)
  if (present.length === 0) return null
  const layout = present.length === 1 ? 'one' : present.length === 2 ? 'two' : 'three'
  const name = present.length === 1 ? present[0][1] : allName
  return { id, name, layout, slots: present.map((v) => v[0]) }
}

function firstBattery(availablePaths: Set<string>): string | null {
  const ids = new Set<string>()
  for (const path of availablePaths) {
    if (!path.startsWith(BATTERIES)) continue
    const rest = path.slice(BATTERIES.length)
    const dot = rest.indexOf('.')
    const id = dot < 0 ? rest : rest.slice(0, dot)
    const leaf = rest.slice(id.length)
    if (id !== '' && (leaf === STATE_OF_CHARGE || leaf === VOLTAGE)) ids.add(id)
  }
  if (ids.size === 0) return null
  const hasBoth = (id: string) =>
    availablePaths.has(`${BATTERIES}${id}${STATE_OF_CHARGE}`) && availablePaths.has(`${BATTERIES}${id}${VOLTAGE}`)
  return [...ids].sort((x, y) => {
    const both = Number(hasBoth(y)) - Number(hasBoth(x))
    if (both !== 0) return both
    const house = Number(y === 'house') - Number(x === 'house')
    if (house !== 0) return house
    return x < y ? -1 : x > y ? 1 : 0
  })[0]
}
