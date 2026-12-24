#!/usr/bin/env python3
"""A stand-in Garmin watch, for testing the plugin on the boat without the watch app.

Finds the plugin's advertisement, connects, says hello and prints the Config and the Values as they arrive,
with the time between Values. Sends a heartbeat every 10 s and a bye on Ctrl-C, as the watch app does.

Run it on a laptop near the boat, or on the Pi itself with a second Bluetooth adapter (a USB dongle):

    pip install bleak
    python3 tools/fake-watch.py                    # the first boat found
    python3 tools/fake-watch.py --name Albatross   # only this boat
    python3 tools/fake-watch.py --adapter hci1     # Linux: use the dongle

Writes are at most 20 bytes, as on a Connect IQ watch, and the framing is the plugin's (src/ble/framing.ts).
Like the watch app, it reads the boat's name from its characteristic after connecting, as a scan doesn't always
show it.
"""

import argparse
import asyncio
import statistics
import sys
import time

try:
    from bleak import BleakClient, BleakScanner
except ImportError:
    sys.exit("This needs bleak: pip install bleak")

# The same constants as src/ble/bluez.ts.
SERVICE_UUID = "7fd80001-957a-4db0-a5ef-7d116f7d6ad0"
TO_WATCH_UUID = "7fd80002-957a-4db0-a5ef-7d116f7d6ad0"
FROM_WATCH_UUID = "7fd80003-957a-4db0-a5ef-7d116f7d6ad0"
BOAT_NAME_UUID = "7fd80004-957a-4db0-a5ef-7d116f7d6ad0"

PIECE_SIZE = 20
FIRST, LAST = 0x80, 0x40


def split_message(text: str, number: int) -> list:
    data = text.encode("utf-8")
    payload = PIECE_SIZE - 1
    count = max(1, -(-len(data) // payload))
    pieces = []
    for i in range(count):
        header = (number & 0x3F) | (FIRST if i == 0 else 0) | (LAST if i == count - 1 else 0)
        pieces.append(bytes([header]) + data[i * payload:(i + 1) * payload])
    return pieces


class Reassembler:
    def __init__(self):
        self.parts = None
        self.number = -1

    def push(self, piece: bytes):
        if not piece:
            return None
        header, number = piece[0], piece[0] & 0x3F
        if header & FIRST:
            self.parts, self.number = [piece[1:]], number
        elif self.parts is not None and number == self.number:
            self.parts.append(piece[1:])
        else:
            self.parts = None
            return None
        if header & LAST:
            text = b"".join(self.parts).decode("utf-8", errors="replace")
            self.parts = None
            return text
        return None


async def find_boat(name, adapter, timeout):
    kwargs = {"adapter": adapter} if adapter else {}
    print(f"Looking for a boat{' named ' + repr(name) if name else ''}…")
    found = await BleakScanner.discover(timeout=timeout, return_adv=True, service_uuids=[SERVICE_UUID], **kwargs)
    for device, adv in found.values():
        if SERVICE_UUID not in [u.lower() for u in adv.service_uuids]:
            continue
        boat = adv.local_name or device.name
        if name and boat is not None and boat != name:
            print(f"  skipping {boat!r} ({device.address})")
            continue
        seen = repr(boat) if boat is not None else "a boat (no name in the scan)"
        print(f"Found {seen} at {device.address}, RSSI {adv.rssi} dBm")
        return device
    return None


async def run(args):
    device = await find_boat(args.name, args.adapter, args.scan)
    if device is None:
        sys.exit("No boat found. Is the plugin running, with Bluetooth on, and serving fewer than four watches?")

    kwargs = {"adapter": args.adapter} if args.adapter else {}
    reassembler = Reassembler()
    number = 0
    got_config = asyncio.Event()
    value_times = []

    def on_notify(_sender, data: bytearray):
        text = reassembler.push(bytes(data))
        if text is None:
            return
        if text.startswith("C|"):
            got_config.set()
            print(f"Config: {text}")
        elif text.startswith("V|"):
            now = time.monotonic()
            gap = f"+{(now - value_times[-1]) * 1000:.0f} ms" if value_times else ""
            value_times.append(now)
            print(f"Values {gap:>9}: {text}")
        else:
            print(f"Other: {text}")

    async with BleakClient(device, **kwargs) as client:
        print(f"Connected, MTU {client.mtu_size}")
        boat = (await client.read_gatt_char(BOAT_NAME_UUID)).decode("utf-8")
        print(f"Boat name read from the boat: {boat!r}")
        if args.name and boat != args.name:
            sys.exit(f"Not {args.name!r}: disconnecting, as the watch would.")
        await client.start_notify(TO_WATCH_UUID, on_notify)

        async def send(text):
            nonlocal number
            for piece in split_message(text, number):
                await client.write_gatt_char(FROM_WATCH_UUID, piece, response=True)
            number += 1

        # The watch app says hello every 3 s until a Config arrives.
        while not got_config.is_set():
            await send(f"H|3|{args.model}")
            try:
                await asyncio.wait_for(got_config.wait(), 3)
            except asyncio.TimeoutError:
                print("No Config yet, saying hello again")

        started = time.monotonic()
        try:
            while args.seconds <= 0 or time.monotonic() - started < args.seconds:
                await asyncio.sleep(10)
                await send("B")
        except asyncio.CancelledError:
            pass
        finally:
            if client.is_connected:
                await send("X")
            gaps = [b - a for a, b in zip(value_times, value_times[1:])]
            if gaps:
                print(
                    f"\n{len(value_times)} Values; gap between them: median {statistics.median(gaps) * 1000:.0f} ms, "
                    f"longest {max(gaps) * 1000:.0f} ms"
                )


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--name", help="only connect to this boat (the advertised name)")
    parser.add_argument("--adapter", help="Linux only: the Bluetooth adapter to use, such as hci1")
    parser.add_argument("--model", default="fake-watch", help="the device model to say hello with")
    parser.add_argument("--scan", type=float, default=10.0, help="seconds to look for the boat")
    parser.add_argument("--seconds", type=float, default=0, help="stop after this long (0: until Ctrl-C)")
    try:
        asyncio.run(run(parser.parse_args()))
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
