import { readFileSync } from 'fs'
import { join } from 'path'
import { SETTINGS_ROUTE, STATUS_ROUTE, UNITS_ROUTE } from './api'
import {
  AIS_SHOW,
  LABEL_MAX_LENGTH,
  LAYOUTS,
  MAX_DECIMALS,
  MAX_GLANCE_VALUES,
  MAX_NEARBY_METERS,
  MAX_PAGES,
  MIN_DECIMALS,
  SCHEMA_VERSION
} from './settings/model'
import { UNITS } from './format/units'

/** The settings' PUT address, relative to `/signalk/v1/api`: `vessels.self` + `garminWatch.settings` as a URL. */
const SETTINGS_PUT_ROUTE = '/vessels/self/garminWatch/settings'

export function packageVersion(): string {
  try {
    return String(JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8')).version)
  } catch {
    return '0.0.0'
  }
}

const json = (schema: object) => ({ 'application/json': { schema } })
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })

/** The plugin's API, for the server's OpenAPI page. The rules a document must pass are in `settings/validate.ts`. */
export function openApi(): object {
  return {
    openapi: '3.0.0',
    info: {
      title: 'Skerry Watch',
      version: packageVersion(),
      description: 'The pages a Garmin watch shows, and which watches are connected over Bluetooth.'
    },
    // The routes are under the Signal K API, not under /plugins/<id>, which the server would assume.
    servers: [{ url: '/signalk/v1/api' }],
    paths: {
      [SETTINGS_ROUTE]: {
        get: {
          summary: 'Read the watch pages',
          description: 'Needs read access.',
          responses: {
            '200': { description: 'The stored pages', content: json(ref('WatchSettings')) },
            '204': { description: 'Nothing saved yet: the watch shows default pages' },
            '404': { description: 'The plugin is off' }
          }
        }
      },
      [STATUS_ROUTE]: {
        get: {
          summary: 'Which watches are connected over Bluetooth',
          description: 'Needs read access.',
          responses: {
            '200': { description: 'The Bluetooth status', content: json(ref('WatchStatus')) },
            '404': { description: 'The plugin is off' }
          }
        }
      },
      [UNITS_ROUTE]: {
        get: {
          summary: 'What the automatic unit means for each value',
          description: "Needs read access. Follows the server's unit preferences as the admin set them, not the signed-in user's.",
          responses: {
            '200': { description: 'The units', content: json(ref('AutoUnits')) },
            '404': { description: 'The plugin is off' }
          }
        }
      },
      [SETTINGS_PUT_ROUTE]: {
        put: {
          summary: 'Save the watch pages',
          description:
            'Needs write access. Send the document with the configId the change was based on; the plugin stores it with a higher one.',
          requestBody: {
            required: true,
            content: json({ type: 'object', required: ['value'], properties: { value: ref('WatchSettings') } })
          },
          responses: {
            '200': { description: 'Saved. The stored document is in `put`', content: json(ref('PutReply')) },
            '400': { description: 'Refused by the checks. `message` says why', content: json(ref('PutReply')) },
            '405': { description: 'The plugin is off or not installed' },
            '409': { description: 'Someone else saved in between', content: json(ref('PutReply')) }
          }
        }
      }
    },
    components: {
      schemas: {
        WatchSettings: {
          type: 'object',
          required: ['schemaVersion', 'configId', 'maxAgeSeconds', 'pages'],
          properties: {
            schemaVersion: { type: 'integer', enum: [SCHEMA_VERSION] },
            configId: { type: 'integer', minimum: 0, description: 'Goes up with every save' },
            maxAgeSeconds: {
              type: 'object',
              description: 'How old a value may be, in seconds, before the watch shows — instead',
              required: ['default', 'electrical', 'tanks'],
              properties: { default: { type: 'integer' }, electrical: { type: 'integer' }, tanks: { type: 'integer' } }
            },
            pages: { type: 'array', maxItems: MAX_PAGES, items: ref('Page') },
            glance: {
              type: 'array',
              maxItems: MAX_GLANCE_VALUES,
              items: ref('Slot'),
              description: "The watch's glance: the large value, then up to two small ones. Left out, the watch shows the heading and the first page's first two values"
            },
            ais: {
              type: 'object',
              description: 'The AIS targets on the compass ring. Left out: nearby, within 1852 m',
              required: ['show', 'nearbyMeters'],
              properties: {
                show: {
                  type: 'string',
                  enum: [...AIS_SHOW],
                  description: '`nearby`: targets within nearbyMeters, and those the CPA plugin warns about. `warnings`: only the latter'
                },
                nearbyMeters: { type: 'integer', minimum: 1, maximum: MAX_NEARBY_METERS }
              }
            }
          }
        },
        Page: {
          type: 'object',
          required: ['id', 'name', 'layout', 'slots'],
          properties: {
            id: { type: 'string' },
            name: { type: 'string' },
            layout: { type: 'string', enum: Object.keys(LAYOUTS) },
            slots: { type: 'array', items: ref('Slot') }
          }
        },
        Slot: {
          type: 'object',
          required: ['path', 'label', 'unit', 'decimals', 'format'],
          properties: {
            path: { type: 'string', example: 'navigation.speedOverGround' },
            label: { type: 'string', maxLength: LABEL_MAX_LENGTH, example: 'SOG' },
            unit: { type: 'string', enum: [...UNITS], description: '`auto` follows the unit preferences of the Signal K server' },
            decimals: { type: 'integer', minimum: MIN_DECIMALS, maximum: MAX_DECIMALS },
            format: { type: 'string', enum: ['number', 'angleSide'] },
            showNumber: { type: 'boolean', description: 'On a dial, for its second and third slots: also draw the value as a number. False when left out' }
          }
        },
        WatchStatus: {
          type: 'object',
          required: [
            'bluetooth', 'connected', 'model', 'models', 'state', 'message', 'boatName', 'pluginVersion', 'now', 'messagesPerSecond', 'watches', 'lastWatch'
          ],
          properties: {
            bluetooth: { type: 'boolean', description: "The plugin's Bluetooth setting" },
            connected: { type: 'boolean', description: 'At least one watch is connected' },
            model: { type: 'string', nullable: true, description: 'The watch connected longest', example: 'vivoactive4s' },
            models: { type: 'array', items: { type: 'string' }, description: 'Every connected watch' },
            state: { type: 'string', enum: ['off', 'starting', 'failed', 'waiting', 'connected'] },
            message: { type: 'string', nullable: true, description: 'What went wrong, when `state` is `failed`' },
            boatName: { type: 'string', description: 'The name watches look for' },
            pluginVersion: { type: 'string' },
            now: { type: 'integer', description: "The server's clock, in ms since 1970. The other times go by it" },
            messagesPerSecond: { type: 'number', description: 'To each watch' },
            watches: { type: 'array', items: ref('ConnectedWatch') },
            lastWatch: {
              type: 'object',
              nullable: true,
              description: 'The watch seen most recently',
              properties: {
                model: { type: 'string' },
                appVersion: { type: 'string', nullable: true },
                seenAt: { type: 'integer', description: 'In ms since 1970' },
                ended: { type: 'string', nullable: true, enum: ['closed', 'lost', 'stopped', null], description: 'The watch app was closed, the connection was lost, or the plugin stopped' }
              }
            }
          }
        },
        ConnectedWatch: {
          type: 'object',
          required: ['model', 'appVersion', 'since', 'quality', 'drops', 'history'],
          properties: {
            model: { type: 'string', example: 'vivoactive4s' },
            appVersion: { type: 'string', nullable: true, description: 'Null from a watch app that does not say' },
            since: { type: 'integer', description: 'In ms since 1970' },
            quality: { type: 'string', enum: ['checking', 'good', 'fair', 'weak'], description: 'By how punctual the watch is, not by signal strength' },
            drops: { type: 'integer', description: 'Times the connection was lost in the last 10 minutes' },
            history: { type: 'array', items: { type: 'integer', minimum: 0, maximum: 3 }, description: 'The last 10 minutes in 40 parts, oldest first: 3 on time, 2 late, 1 very late, 0 not connected' }
          }
        },
        AutoUnits: {
          type: 'object',
          required: ['followsServer', 'units'],
          properties: {
            followsServer: { type: 'boolean', description: 'False on a server without unit preferences: these are the built-in defaults' },
            units: { type: 'object', description: 'By Signal K path', additionalProperties: ref('AutoUnit') }
          }
        },
        AutoUnit: {
          type: 'object',
          required: ['unit', 'text', 'scale', 'offset', 'decimals'],
          properties: {
            unit: { type: 'string', nullable: true, enum: [...UNITS.filter((u) => u !== 'auto'), null], description: 'Null for a unit only the server knows' },
            text: { type: 'string', description: 'What the watch prints', example: 'kn' },
            scale: { type: 'number', nullable: true, description: 'With `unit` null: shown value = value × scale + offset' },
            offset: { type: 'number', nullable: true },
            decimals: { type: 'integer', description: 'Decimals that suit the unit' }
          }
        },
        PutReply: {
          type: 'object',
          properties: {
            state: { type: 'string' },
            statusCode: { type: 'integer' },
            message: { type: 'string' },
            put: ref('WatchSettings')
          }
        }
      }
    }
  }
}
