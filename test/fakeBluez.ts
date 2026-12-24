import * as dbus from '@jellybrick/dbus-next'
import { ChildProcess, spawn, spawnSync } from 'child_process'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { Reassembler, splitMessage } from '../src/ble/framing'

/*
 * A private D-Bus daemon and a stand-in for bluetoothd: enough of BlueZ to check that the plugin's objects have
 * the interfaces, signatures and properties BlueZ reads, and to play a watch against them.
 */

const BUS_CONFIG = `<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN"
 "http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd">
<busconfig>
  <type>session</type>
  <listen>unix:dir=DIR</listen>
  <auth>EXTERNAL</auth>
  <policy context="default">
    <allow send_destination="*" eavesdrop="true"/>
    <allow eavesdrop="true"/>
    <allow own="*"/>
  </policy>
</busconfig>`

/**
 * Whether these tests can run here. BlueZ is Linux only, and some build machines have no `dbus-daemon`; the tests
 * that need it are skipped there rather than failed.
 */
export const hasDbusDaemon = process.platform === 'linux' && spawnSync('dbus-daemon', ['--version'], { stdio: 'ignore' }).status === 0

export async function startBus(): Promise<{ address: string; stop: () => void }> {
  const dir = mkdtempSync(join(tmpdir(), 'garmin-watch-dbus-'))
  const config = join(dir, 'bus.conf')
  writeFileSync(config, BUS_CONFIG.replace('DIR', dir))
  const daemon: ChildProcess = spawn('dbus-daemon', [`--config-file=${config}`, '--print-address=1', '--nofork'], {
    stdio: ['ignore', 'pipe', 'inherit']
  })
  const address = await new Promise<string>((resolve, reject) => {
    let out = ''
    daemon.stdout!.on('data', (d) => {
      out += String(d)
      const line = out.split('\n')[0]
      if (out.includes('\n')) resolve(line.trim())
    })
    daemon.on('error', reject)
    daemon.on('exit', (code) => reject(new Error(`dbus-daemon exited with ${code}`)))
  })
  return { address, stop: () => daemon.kill() }
}

export function connect(address: string): dbus.MessageBus {
  return dbus.sessionBus({ busAddress: address })
}

type Variants = Record<string, dbus.Variant>
type Managed = Record<string, Record<string, Variants>>

const { Interface, ACCESS_READ } = dbus.interface

class Device extends Interface {
  connected = true
  constructor() {
    super('org.bluez.Device1')
    // The same dbus-next 0.11.4 workaround as in src/ble/bluez.ts.
    delete (this as unknown as Record<string, unknown>).$properties
  }
  get Connected(): boolean {
    return this.connected
  }
}
Device.configureMembers({ properties: { Connected: { signature: 'b', access: ACCESS_READ } } })

export interface RegisteredApp {
  sender: string
  path: string
  objects: Managed
}

export interface RegisteredAdvertisement {
  sender: string
  path: string
  properties: Record<string, unknown>
}

export class FakeBluez {
  apps: RegisteredApp[] = []
  advertisements: RegisteredAdvertisement[] = []
  readonly devices = new Map<string, Device>()
  /** Devices that listen for notifications. Like BlueZ, the application hears only of the first and the last. */
  readonly listeners = new Set<string>()
  /** Like the Raspberry Pi 4's own adapter: no advertising while a watch is connected. */
  oneConnection = false
  /** How many times an advertisement was registered. */
  advertised = 0
  private bus: dbus.MessageBus

  constructor(
    private readonly address: string,
    readonly adapters: string[] = ['hci0']
  ) {
    this.bus = connect(address)
  }

  async start(): Promise<void> {
    this.bus.addMethodHandler((msg) => this.handle(msg))
    await this.bus.requestName('org.bluez', 0)
  }

  /** bluetoothd going away, as when it restarts: everything registered with it is forgotten. */
  async stop(): Promise<void> {
    await this.bus.releaseName('org.bluez')
    this.bus.disconnect()
    this.apps = []
    this.advertisements = []
  }

  addDevice(name: string): string {
    const path = `/org/bluez/${this.adapters[0]}/dev_${name}`
    const device = new Device()
    this.devices.set(path, device)
    this.bus.export(path, device)
    return path
  }

  disconnectDevice(path: string): void {
    const device = this.devices.get(path)!
    device.connected = false
    Interface.emitPropertiesChanged(device, { Connected: false }, [])
  }

  /** The watch's side of the registered GATT application. */
  async watch(device: string): Promise<FakeWatch> {
    const app = this.apps[this.apps.length - 1]
    if (!app) throw new Error('No application registered')
    const find = (uuid: string) =>
      Object.entries(app.objects).find(([, ifaces]) => ifaces['org.bluez.GattCharacteristic1']?.UUID.value === uuid)?.[0]
    return new FakeWatch(this.bus, app.sender, device, find, this.listeners)
  }

  private handle(msg: dbus.Message): boolean {
    const adapter = this.adapters.find((a) => msg.path === `/org/bluez/${a}`)
    const known = ['org.bluez.GattManager1', 'org.bluez.LEAdvertisingManager1']
    if (!msg.interface || !known.includes(msg.interface)) return false
    if (!adapter) {
      this.bus.send(dbus.Message.newError(msg, 'org.freedesktop.DBus.Error.UnknownObject', `No adapter at ${msg.path}`))
      return true
    }
    void this.answer(msg).then(
      () => this.bus.send(dbus.Message.newMethodReturn(msg, '', [])),
      (e: unknown) => {
        const name = e instanceof dbus.DBusError ? e.type : 'org.bluez.Error.Failed'
        this.bus.send(dbus.Message.newError(msg, name, e instanceof Error ? e.message : String(e)))
      }
    )
    return true
  }

  private async answer(msg: dbus.Message): Promise<void> {
    const sender = msg.sender!
    const path = msg.body[0] as string
    switch (msg.member) {
      case 'RegisterApplication': {
        const reply = await this.bus.call(
          new dbus.Message({ destination: sender, path, interface: 'org.freedesktop.DBus.ObjectManager', member: 'GetManagedObjects' })
        )
        if (reply!.signature !== 'a{oa{sa{sv}}}') throw new Error(`GetManagedObjects answered ${reply!.signature}`)
        this.apps.push({ sender, path, objects: reply!.body[0] as Managed })
        return
      }
      case 'UnregisterApplication':
        this.apps = this.apps.filter((a) => !(a.sender === sender && a.path === path))
        return
      case 'RegisterAdvertisement': {
        if (this.advertisements.some((a) => a.sender === sender && a.path === path)) {
          throw new dbus.DBusError('org.bluez.Error.AlreadyExists', 'Already registered')
        }
        if (this.oneConnection && [...this.devices.values()].some((d) => d.connected)) {
          throw new dbus.DBusError('org.bluez.Error.Failed', 'Failed to register advertisement')
        }
        const reply = await this.bus.call(
          new dbus.Message({
            destination: sender,
            path,
            interface: 'org.freedesktop.DBus.Properties',
            member: 'GetAll',
            signature: 's',
            body: ['org.bluez.LEAdvertisement1']
          })
        )
        const props = reply!.body[0] as Variants
        const properties = Object.fromEntries(Object.entries(props).map(([k, v]) => [k, v.value]))
        this.advertisements.push({ sender, path, properties })
        this.advertised++
        return
      }
      case 'UnregisterAdvertisement': {
        const before = this.advertisements.length
        this.advertisements = this.advertisements.filter((a) => !(a.sender === sender && a.path === path))
        if (before === this.advertisements.length) throw new dbus.DBusError('org.bluez.Error.DoesNotExist', 'Not registered')
        return
      }
    }
    throw new Error(`Unexpected ${msg.member}`)
  }
}

/** A watch connected to the plugin's GATT service, through the fake BlueZ. */
export class FakeWatch {
  readonly received: string[] = []
  readonly pieces: Buffer[] = []
  private readonly reassembler = new Reassembler()
  private number = 0

  constructor(
    private readonly bus: dbus.MessageBus,
    private readonly app: string,
    readonly device: string,
    private readonly find: (uuid: string) => string | undefined,
    private readonly listeners: Set<string>
  ) {}

  /** Writes the CCC descriptor, as BlueZ does when the watch enables notifications. */
  async listen(toWatchUuid: string): Promise<void> {
    const path = this.find(toWatchUuid)!
    const obj = await this.bus.getProxyObject(this.app, path)
    obj.getInterface('org.freedesktop.DBus.Properties').on('PropertiesChanged', (...args: unknown[]) => {
      const [iface, changed] = args as [string, Variants]
      if (iface !== 'org.bluez.GattCharacteristic1' || !changed.Value) return
      const piece = Buffer.from(changed.Value.value as Buffer)
      this.pieces.push(piece)
      const text = this.reassembler.push(piece)
      if (text !== null) this.received.push(text)
    })
    this.listeners.add(this.device)
    if (this.listeners.size === 1) await this.call(path, 'StartNotify', '', [])
  }

  async stopListening(toWatchUuid: string): Promise<void> {
    this.listeners.delete(this.device)
    if (this.listeners.size === 0) await this.call(this.find(toWatchUuid)!, 'StopNotify', '', [])
  }

  async write(fromWatchUuid: string, text: string): Promise<void> {
    for (const piece of splitMessage(text, this.number++)) await this.writePiece(fromWatchUuid, piece)
  }

  async writePiece(fromWatchUuid: string, piece: Buffer): Promise<void> {
    if (piece.length > 20) throw new Error('Connect IQ cannot write more than 20 bytes')
    await this.call(this.find(fromWatchUuid)!, 'WriteValue', 'aya{sv}', [
      piece,
      { device: new dbus.Variant('o', this.device), type: new dbus.Variant('s', 'command') }
    ])
  }

  /** Reads a characteristic, as BlueZ does for a read request from the watch. */
  async read(uuid: string, offset = 0): Promise<Buffer> {
    const reply = await this.call(this.find(uuid)!, 'ReadValue', 'a{sv}', [
      { device: new dbus.Variant('o', this.device), offset: new dbus.Variant('q', offset) }
    ])
    return Buffer.from(reply!.body[0] as Buffer)
  }

  private async call(path: string, member: string, signature: string, body: unknown[]): Promise<dbus.Message | null> {
    return await this.bus.call(
      new dbus.Message({ destination: this.app, path, interface: 'org.bluez.GattCharacteristic1', member, signature, body })
    )
  }
}

export async function eventually(check: () => void, timeoutMs = 3000): Promise<void> {
  const start = Date.now()
  for (;;) {
    try {
      check()
      return
    } catch (e) {
      if (Date.now() - start > timeoutMs) throw e
      await new Promise((r) => setTimeout(r, 20))
    }
  }
}
