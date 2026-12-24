import { NO_VALUE } from '../settings/model'
import { roundForWatch } from './formatter'
import { conversionFor } from './units'

/*
 * The boat values that go into a recording on the watch. A fixed set, as Garmin wants the name and the unit of every
 * recorded value built into the watch app: each has a number per unit it can be recorded in, the same as its field's
 * in `watch-app/resources/fitcontributions.xml`. Never give a number another meaning: the watch apps people have use it.
 */

interface Recorded {
  /** The first of these the boat has. */
  paths: readonly string[]
  /** The numbers by unit. The first unit stands in for one that isn't here. */
  numbers: readonly (readonly [unit: string, id: number])[]
  /** The Signal K unit of the paths. */
  si: string
}

const RECORDED: readonly Recorded[] = [
  { paths: ['navigation.speedThroughWater'], si: 'm/s', numbers: [['kn', 1]] },
  { paths: ['environment.wind.speedTrue'], si: 'm/s', numbers: [['kn', 2], ['m/s', 3]] },
  { paths: ['environment.wind.speedApparent'], si: 'm/s', numbers: [['kn', 4], ['m/s', 5]] },
  {
    paths: ['environment.depth.belowTransducer', 'environment.depth.belowKeel', 'environment.depth.belowSurface'],
    si: 'm',
    numbers: [['m', 6], ['ft', 7]]
  }
]

/** Every path a recording may need. */
export const RECORDED_PATHS: readonly string[] = RECORDED.flatMap(({ paths }) => paths)

export interface RecordedSource {
  /** Whether a value has arrived on the path, however old. */
  has: (path: string) => boolean
  /** The current number, in the Signal K unit. Undefined when there is none or it is too old. */
  current: (path: string) => number | undefined
  /** The unit the boat's settings show the path in. Null for one we don't know. */
  unit: (path: string) => string | null
}

/**
 * `number:value` for each value the boat has now, separated by `/`, such as `1:5.8/2:10.9/6:12.4`; `—` for none. A
 * value that is too old is left out, and makes a gap in the recording.
 */
export function recordedEntry(source: RecordedSource): string {
  const parts: string[] = []
  for (const { paths, numbers, si } of RECORDED) {
    // The same path for the whole recording: the next one is another depth.
    const path = paths.find(source.has)
    const value = path === undefined ? undefined : source.current(path)
    if (path === undefined || value === undefined) continue
    const unit = source.unit(path)
    const [key, id] = numbers.find(([name]) => name === unit) ?? numbers[0]
    parts.push(`${id}:${roundForWatch(conversionFor(si, key)!(value), 1)}`)
  }
  return parts.length > 0 ? parts.join('/') : NO_VALUE
}
