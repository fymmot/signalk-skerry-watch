import * as dbus from '@jellybrick/dbus-next'
import { WatchLink } from '../session'
import { Reassembler, splitMessage } from './framing'

/*
 * The watch's GATT service and advertisement, registered with BlueZ over D-Bus.
 *
 * BlueZ keeps the adapter, so the other Bluetooth plugins on the boat (signalk-victron-ble, bt-sensors-plugin-sk)
 * go on scanning while the watch is connected. Nothing here talks to the adapter directly.
 *
 *   service    SERVICE_UUID, advertised so the watch can find the boat
 *   toWatch    TO_WATCH_UUID, notify: Config and Values, in pieces (see framing.ts)
 *   fromWatch  FROM_WATCH_UUID, write and write without response: hello, heartbeat and bye, in pieces
 *   boatName   BOAT_NAME_UUID, read: the advertised name in UTF-8, at most 20 bytes. Connect IQ doesn't always
 *              show the name in a scan result (BlueZ sends it in the scan response), so the watch reads it here
 *              after connecting, before it subscribes, to check it has the right boat.
 *
 * The watch app has the same four constants.
 */

export const SERVICE_UUID = '7fd80001-957a-4db0-a5ef-7d116f7d6ad0'
export const TO_WATCH_UUID = '7fd80002-957a-4db0-a5ef-7d116f7d6ad0'
export const FROM_WATCH_UUID = '7fd80003-957a-4db0-a5ef-7d116f7d6ad0'
export const BOAT_NAME_UUID = '7fd80004-957a-4db0-a5ef-7d116f7d6ad0'

const BLUEZ = 'org.bluez'
export const APP_PATH = '/se/fymmot/garminwatch'
export const SERVICE_PATH = `${APP_PATH}/service0`
export const TO_WATCH_PATH = `${SERVICE_PATH}/char0`
export const FROM_WATCH_PATH = `${SERVICE_PATH}/char1`
export const BOAT_NAME_PATH = `${SERVICE_PATH}/char2`
export const ADVERTISEMENT_PATH = `${APP_PATH}/advertisement0`

/** How long to wait before trying again when BlueZ or the adapter isn't there. */
export const RETRY_MS = 30_000
const CALL_TIMEOUT_MS = 25_000

const { Interface, ACCESS_READ } = dbus.interface
const { Variant, DBusError } = dbus

type Variants = Record<string, dbus.Variant>

/**
 * An exported D-Bus interface whose members come from `configureMembers`.
 *
 * In @jellybrick/dbus-next 0.11.4 the `Interface` constructor sets `$properties`, `$methods` and `$signals` to
 * undefined on every instance, which hides the members `configureMembers` puts on the class prototype: the
 * object would answer every call with UnknownMethod. Removing the instance's own fields brings the prototype's
 * back, and does nothing once the library is fixed.
 */
class ExportedInterface extends Interface {
  constructor(name: string) {
    super(name)
    const self = this as unknown as Record<string, unknown>
    for (const key of ['$properties', '$methods', '$signals']) {
      if (Object.prototype.hasOwnProperty.call(self, key) && self[key] === undefined) delete self[key]
    }
  }
}

export type BleState =
  | { kind: 'stopped' }
  | { kind: 'starting' }
  | { kind: 'ready'; advertising: boolean }
  | { kind: 'failed'; message: string }

export interface BleOptions {
  /** `hci0`, `hci1`, … */
  adapter: string
  /** The name advertised to the watch. */
  name: string
  log: (msg: string) => void
  /** A whole message from a watch. [device] is the BlueZ device path. */
  onMessage: (device: string, text: string) => void
  /** [device] disconnected, or no device listens for notifications any more (device null). */
  onDisconnect: (device: string | null) => void
  onState?: (state: BleState) => void
  /** For tests: the bus to use instead of the system bus. */
  bus?: () => dbus.MessageBus
}

class ObjectManager extends ExportedInterface {
  constructor(private readonly objects: () => Record<string, Record<string, Variants>>) {
    super('org.freedesktop.DBus.ObjectManager')
  }

  GetManagedObjects(): Record<string, Record<string, Variants>> {
    return this.objects()
  }
}
ObjectManager.configureMembers({
  // The objects never change while registered, so InterfacesAdded and InterfacesRemoved are never sent.
  methods: { GetManagedObjects: { inSignature: '', outSignature: 'a{oa{sa{sv}}}' } }
})

class GattService extends ExportedInterface {
  constructor() {
    super('org.bluez.GattService1')
  }

  get UUID(): string {
    return SERVICE_UUID
  }

  get Primary(): boolean {
    return true
  }

  properties(): Variants {
    return { UUID: new Variant('s', this.UUID), Primary: new Variant('b', true) }
  }
}
GattService.configureMembers({
  properties: {
    UUID: { signature: 's', access: ACCESS_READ },
    Primary: { signature: 'b', access: ACCESS_READ }
  }
})

class Characteristic extends ExportedInterface {
  value: Buffer = Buffer.alloc(0)
  notifying = false
  onWrite: (value: Buffer, options: Variants) => void = () => undefined
  onNotify: (notifying: boolean) => void = () => undefined

  constructor(
    private readonly uuid: string,
    private readonly flags: string[]
  ) {
    super('org.bluez.GattCharacteristic1')
  }

  get UUID(): string {
    return this.uuid
  }

  get Service(): string {
    return SERVICE_PATH
  }

  get Flags(): string[] {
    return this.flags
  }

  get Value(): Buffer {
    return this.value
  }

  get Notifying(): boolean {
    return this.notifying
  }

  ReadValue(options: Variants): Buffer {
    if (!this.flags.includes('read')) throw new DBusError('org.bluez.Error.NotPermitted', 'Not readable')
    // BlueZ asks for the rest of a long value with an offset (a phone may; Connect IQ has no long reads).
    const offset = Number(options?.offset?.value ?? 0)
    if (offset > this.value.length) throw new DBusError('org.bluez.Error.InvalidOffset', 'Offset past the end')
    return this.value.subarray(offset)
  }

  WriteValue(value: Buffer, options: Variants): void {
    if (!this.flags.some((f) => f.startsWith('write'))) throw new DBusError('org.bluez.Error.NotPermitted', 'Not writable')
    this.onWrite(Buffer.from(value), options)
  }

  StartNotify(): void {
    if (!this.flags.includes('notify')) throw new DBusError('org.bluez.Error.NotSupported', 'No notifications')
    if (this.notifying) return
    this.notifying = true
    this.onNotify(true)
  }

  StopNotify(): void {
    if (!this.notifying) return
    this.notifying = false
    this.onNotify(false)
  }

  /** Sends [value] to every device that listens for notifications. */
  notify(value: Buffer): void {
    this.value = value
    Interface.emitPropertiesChanged(this, { Value: value }, [])
  }

  properties(): Variants {
    const p: Variants = {
      UUID: new Variant('s', this.uuid),
      Service: new Variant('o', SERVICE_PATH),
      Flags: new Variant('as', this.flags)
    }
    if (this.flags.includes('notify')) p.Notifying = new Variant('b', this.notifying)
    return p
  }
}
Characteristic.configureMembers({
  properties: {
    UUID: { signature: 's', access: ACCESS_READ },
    Service: { signature: 'o', access: ACCESS_READ },
    Flags: { signature: 'as', access: ACCESS_READ },
    Value: { signature: 'ay', access: ACCESS_READ },
    Notifying: { signature: 'b', access: ACCESS_READ }
  },
  methods: {
    ReadValue: { inSignature: 'a{sv}', outSignature: 'ay' },
    WriteValue: { inSignature: 'aya{sv}', outSignature: '' },
    StartNotify: { inSignature: '', outSignature: '' },
    StopNotify: { inSignature: '', outSignature: '' }
  }
})

class Advertisement extends ExportedInterface {
  onRelease: () => void = () => undefined

  constructor(private readonly name: string) {
    super('org.bluez.LEAdvertisement1')
  }

  get Type(): string {
    return 'peripheral'
  }

  get ServiceUUIDs(): string[] {
    return [SERVICE_UUID]
  }

  get LocalName(): string {
    return this.name
  }

  get Discoverable(): boolean {
    return true
  }

  Release(): void {
    this.onRelease()
  }
}
Advertisement.configureMembers({
  properties: {
    Type: { signature: 's', access: ACCESS_READ },
    ServiceUUIDs: { signature: 'as', access: ACCESS_READ },
    LocalName: { signature: 's', access: ACCESS_READ },
    Discoverable: { signature: 'b', access: ACCESS_READ }
  },
  methods: { Release: { inSignature: '', outSignature: '' } }
})

/** The plugin's side of BLE: one GATT application and one advertisement on one adapter. */
export class BleServer implements WatchLink {
  private bus: dbus.MessageBus | null = null
  private readonly service = new GattService()
  private readonly toWatch = new Characteristic(TO_WATCH_UUID, ['notify'])
  private readonly fromWatch = new Characteristic(FROM_WATCH_UUID, ['write', 'write-without-response'])
  private readonly boatName = new Characteristic(BOAT_NAME_UUID, ['read'])
  private readonly advertisement: Advertisement
  private readonly objectManager: ObjectManager
  private readonly reassemblers = new Map<string, Reassembler>()
  private readonly devices = new Map<string, () => void>()
  private messageNumber = 0
  private registered = false
  private advertising = false
  private wantAdvertising = true
  private advertisingQueue: Promise<void> = Promise.resolve()
  private advertisingTimer: NodeJS.Timeout | null = null
  private retryTimer: NodeJS.Timeout | null = null
  private stopped = true
  private unwatchOwner: (() => void) | null = null
  private state: BleState = { kind: 'stopped' }

  constructor(private readonly opts: BleOptions) {
    this.advertisement = new Advertisement(opts.name)
    this.boatName.value = Buffer.from(opts.name, 'utf8')
    this.objectManager = new ObjectManager(() => ({
      [SERVICE_PATH]: { 'org.bluez.GattService1': this.service.properties() },
      [TO_WATCH_PATH]: { 'org.bluez.GattCharacteristic1': this.toWatch.properties() },
      [FROM_WATCH_PATH]: { 'org.bluez.GattCharacteristic1': this.fromWatch.properties() },
      [BOAT_NAME_PATH]: { 'org.bluez.GattCharacteristic1': this.boatName.properties() }
    }))
    this.fromWatch.onWrite = (value, options) => this.received(value, options)
    this.toWatch.onNotify = (on) => {
      this.opts.log(on ? 'A watch listens for notifications' : 'No watch listens for notifications any more')
      if (!on) this.opts.onDisconnect(null)
    }
    this.advertisement.onRelease = () => {
      this.advertising = false
      this.opts.log('BlueZ released the advertisement')
      this.publishState()
    }
  }

  get adapterPath(): string {
    return `/org/bluez/${this.opts.adapter}`
  }

  /** Connects to D-Bus, exports the objects and registers them with BlueZ. Never throws: failures retry. */
  async start(): Promise<void> {
    this.stopped = false
    this.setState({ kind: 'starting' })
    await this.connectAndRegister()
  }

  /** Connects to D-Bus if not connected, then registers with BlueZ. Failures are reported and retried. */
  private async connectAndRegister(): Promise<void> {
    if (this.stopped) return
    if (!this.bus) {
      try {
        await this.connect()
      } catch (e) {
        this.dropBus()
        this.fail(`Could not connect to D-Bus: ${describe(e)}`)
        return
      }
    }
    await this.register()
  }

  private async connect(): Promise<void> {
    const bus = (this.opts.bus ?? (() => dbus.systemBus()))()
    this.bus = bus
    const events = bus as unknown as NodeJS.EventEmitter
    // A failed connection is reported only as an 'error' event (not in the typings), and calls made on it are
    // never answered: wait for the bus to say hello first. Unhandled, 'error' would bring the server down.
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('no answer from the D-Bus daemon')), CALL_TIMEOUT_MS)
      events.once('connect', () => {
        clearTimeout(timer)
        resolve()
      })
      events.on('error', (err: unknown) => {
        clearTimeout(timer)
        reject(err instanceof Error ? err : new Error(String(err)))
        if (this.bus === bus && !this.stopped) {
          // The connection is gone (the D-Bus daemon restarted, or never answered): start over.
          this.opts.log(`D-Bus: ${String(err)}`)
          this.dropBus()
          this.opts.onDisconnect(null)
          this.fail(`Lost the D-Bus connection: ${describe(err)}`)
        }
      })
    })
    bus.export(APP_PATH, this.objectManager)
    bus.export(SERVICE_PATH, this.service)
    bus.export(TO_WATCH_PATH, this.toWatch)
    bus.export(FROM_WATCH_PATH, this.fromWatch)
    bus.export(BOAT_NAME_PATH, this.boatName)
    bus.export(ADVERTISEMENT_PATH, this.advertisement)
    await this.watchBluezRestarts(bus)
  }

  /** Forgets the current connection without talking to it. */
  private dropBus(): void {
    const bus = this.bus
    this.bus = null
    this.registered = false
    this.advertising = false
    this.toWatch.notifying = false
    for (const unwatch of this.devices.values()) unwatch()
    this.devices.clear()
    this.reassemblers.clear()
    this.unwatchOwner = null
    try {
      bus?.disconnect()
    } catch {
      // Already closed.
    }
  }

  async stop(): Promise<void> {
    this.stopped = true
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.retryTimer = null
    for (const unwatch of this.devices.values()) unwatch()
    this.devices.clear()
    this.unwatchOwner?.()
    this.unwatchOwner = null
    if (this.advertisingTimer) clearTimeout(this.advertisingTimer)
    this.advertisingTimer = null
    // Let a change under way finish, so that what it registered is unregistered below.
    await this.advertisingQueue
    const bus = this.bus
    if (bus) {
      if (this.advertising) await this.call(this.adapterPath, 'org.bluez.LEAdvertisingManager1', 'UnregisterAdvertisement', 'o', [ADVERTISEMENT_PATH]).catch(() => undefined)
      if (this.registered) await this.call(this.adapterPath, 'org.bluez.GattManager1', 'UnregisterApplication', 'o', [APP_PATH]).catch(() => undefined)
      for (const path of [ADVERTISEMENT_PATH, BOAT_NAME_PATH, FROM_WATCH_PATH, TO_WATCH_PATH, SERVICE_PATH, APP_PATH]) bus.unexport(path)
      bus.disconnect()
    }
    this.bus = null
    this.registered = false
    this.advertising = false
    this.toWatch.notifying = false
    this.setState({ kind: 'stopped' })
  }

  /**
   * Advertise or not. The adapter stops advertising by itself when a watch connects, and whether it starts again
   * while the watch is connected varies: [renew] registers the advertisement anew so that more watches can find
   * the boat. Some adapters, the Raspberry Pi 4's own among them, can't advertise while a watch is connected: that
   * fails, and is tried again when a watch disconnects and every [RETRY_MS]. Calls run one at a time, in order.
   */
  setAdvertising(on: boolean, renew = false): Promise<void> {
    this.wantAdvertising = on
    this.advertisingQueue = this.advertisingQueue.then(() => this.applyAdvertising(renew))
    return this.advertisingQueue
  }

  /** Never rejects: a failure is logged, and the state says whether the plugin advertises. */
  private async applyAdvertising(renew: boolean): Promise<void> {
    if (this.stopped || !this.registered) return
    const on = this.wantAdvertising
    if (on === this.advertising && !(on && renew)) return
    try {
      if (this.advertising) {
        this.advertising = false
        await this.call(this.adapterPath, 'org.bluez.LEAdvertisingManager1', 'UnregisterAdvertisement', 'o', [ADVERTISEMENT_PATH])
      }
    } catch (e) {
      this.opts.log(`Could not stop advertising: ${describe(e)}`)
    }
    try {
      if (on && this.registered) {
        await this.call(this.adapterPath, 'org.bluez.LEAdvertisingManager1', 'RegisterAdvertisement', 'oa{sv}', [ADVERTISEMENT_PATH, {}])
        this.advertising = true
      }
    } catch (e) {
      this.opts.log(`Could not start advertising: ${describe(e)}`)
      this.retryAdvertising()
    }
    this.publishState()
  }

  private retryAdvertising(): void {
    if (this.stopped || this.advertisingTimer) return
    this.advertisingTimer = setTimeout(() => {
      this.advertisingTimer = null
      void this.setAdvertising(this.wantAdvertising)
    }, RETRY_MS)
    this.advertisingTimer.unref?.()
  }

  /** Notifies every listening watch: BlueZ passes each notification on to all of them. */
  send(text: string): boolean {
    if (!this.bus || !this.toWatch.notifying) return false
    try {
      for (const piece of splitMessage(text, this.messageNumber)) this.toWatch.notify(piece)
      this.messageNumber = (this.messageNumber + 1) & 0x3f
      return true
    } catch (e) {
      this.opts.log(`Could not notify the watch: ${describe(e)}`)
      return false
    }
  }

  get currentState(): BleState {
    return this.state
  }

  private async register(): Promise<void> {
    if (this.stopped || !this.bus) return
    try {
      await this.call(this.adapterPath, 'org.bluez.GattManager1', 'RegisterApplication', 'oa{sv}', [APP_PATH, {}])
      this.registered = true
    } catch (e) {
      this.fail(`Could not register the watch service with BlueZ on ${this.opts.adapter}: ${describe(e)}`)
      return
    }
    this.opts.log(`Watch service registered on ${this.opts.adapter}`)
    this.advertising = false
    if (this.wantAdvertising) await this.setAdvertising(true)
    this.setState({ kind: 'ready', advertising: this.advertising })
  }

  private fail(message: string): void {
    this.registered = false
    this.advertising = false
    this.setState({ kind: 'failed', message })
    this.opts.log(`${message}. Trying again in ${RETRY_MS / 1000} s`)
    this.scheduleRetry()
  }

  private scheduleRetry(): void {
    if (this.stopped || this.retryTimer) return
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      void this.connectAndRegister()
    }, RETRY_MS)
    this.retryTimer.unref?.()
  }

  /** When bluetoothd restarts it forgets everything registered with it: register again. */
  private async watchBluezRestarts(bus: dbus.MessageBus): Promise<void> {
    const daemon = await bus.getProxyObject('org.freedesktop.DBus', '/org/freedesktop/DBus')
    const iface = daemon.getInterface('org.freedesktop.DBus')
    const onOwner = (...args: unknown[]) => {
      const [name, , owner] = args as [string, string, string]
      if (name !== BLUEZ || this.stopped) return
      this.registered = false
      this.advertising = false
      this.toWatch.notifying = false
      if (owner) {
        this.opts.log('BlueZ restarted: registering again')
        void this.register()
      } else {
        this.opts.onDisconnect(null)
        this.setState({ kind: 'failed', message: 'BlueZ (bluetoothd) is not running' })
      }
    }
    iface.on('NameOwnerChanged', onOwner)
    this.unwatchOwner = () => iface.off('NameOwnerChanged', onOwner)
  }

  private received(piece: Buffer, options: Variants): void {
    const device = typeof options.device?.value === 'string' ? options.device.value : 'unknown'
    let reassembler = this.reassemblers.get(device)
    if (!reassembler) {
      reassembler = new Reassembler()
      this.reassemblers.set(device, reassembler)
    }
    if (!this.devices.has(device) && device !== 'unknown') void this.watchDevice(device)
    const text = reassembler.push(piece)
    if (text !== null) this.opts.onMessage(device, text)
  }

  /** Tells the session when [device] disconnects. */
  private async watchDevice(device: string): Promise<void> {
    const bus = this.bus
    if (!bus) return
    this.devices.set(device, () => undefined)
    try {
      const obj = await bus.getProxyObject(BLUEZ, device)
      const props = obj.getInterface('org.freedesktop.DBus.Properties')
      const onChange = (...args: unknown[]) => {
        const [iface, changed] = args as [string, Variants]
        if (iface === 'org.bluez.Device1' && changed.Connected && changed.Connected.value === false) gone()
      }
      const gone = () => {
        forget()
        this.opts.onDisconnect(device)
        // The watch may have said bye while still connected, when the adapter could not advertise yet.
        void this.setAdvertising(this.wantAdvertising, true)
      }
      const forget = () => {
        props.off('PropertiesChanged', onChange)
        this.devices.delete(device)
        this.reassemblers.delete(device)
      }
      props.on('PropertiesChanged', onChange)
      if (!this.devices.has(device)) {
        forget()
        return
      }
      this.devices.set(device, forget)
      // The device may have gone before the subscription was in place. The bus keeps this connection's messages
      // in order, so this read comes after the subscription and misses nothing.
      const connected = (await (props as unknown as { Get(i: string, p: string): Promise<dbus.Variant> }).Get('org.bluez.Device1', 'Connected')).value
      if (connected === false && this.devices.get(device) === forget) gone()
    } catch (e) {
      this.devices.delete(device)
      this.opts.log(`Could not follow ${device}: ${describe(e)}`)
    }
  }

  private async call(path: string, iface: string, member: string, signature: string, body: unknown[]): Promise<void> {
    const bus = this.bus
    if (!bus) throw new Error('Not connected to D-Bus')
    let timer: NodeJS.Timeout | undefined
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`BlueZ did not answer ${member} within ${CALL_TIMEOUT_MS / 1000} s`)), CALL_TIMEOUT_MS)
    })
    try {
      // Rejects with a DBusError when BlueZ answers with an error.
      await Promise.race([bus.call(new dbus.Message({ destination: BLUEZ, path, interface: iface, member, signature, body })), timeout])
    } finally {
      clearTimeout(timer)
    }
  }

  private setState(state: BleState): void {
    this.state = state
    this.opts.onState?.(state)
  }

  private publishState(): void {
    if (this.state.kind === 'ready') this.setState({ kind: 'ready', advertising: this.advertising })
  }
}

function describe(e: unknown): string {
  if (e instanceof DBusError) return `${e.type}: ${e.text}`
  return e instanceof Error ? e.message : String(e)
}
