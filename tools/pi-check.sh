#!/usr/bin/env bash
# Checks the Pi for what the plugin's Bluetooth needs, before testing with the watch. Changes nothing.
#
#   bash tools/pi-check.sh              # adapter hci0, the user Signal K runs as
#   bash tools/pi-check.sh hci1 pi      # another adapter or user
#
# Each line starts with ok, WARN or FAIL. Paste the output into an issue if something fails.

adapter="${1:-hci0}"
user="${2:-}"
path="/org/bluez/$adapter"
failed=0

ok() { echo "ok    $*"; }
warn() { echo "WARN  $*"; }
fail() { echo "FAIL  $*"; failed=1; }

prop() { # interface property: prints the value, or nothing
  busctl get-property org.bluez "$path" "$1" "$2" 2>/dev/null | cut -d' ' -f2-
}

if ! command -v busctl >/dev/null; then
  fail "busctl not found (it comes with systemd); can't ask BlueZ anything"
  exit 1
fi

# BlueZ itself.
if systemctl is-active --quiet bluetooth 2>/dev/null; then
  ok "bluetooth.service is running"
else
  fail "bluetooth.service is not running: sudo systemctl enable --now bluetooth"
fi
# bluetoothd is usually not on the PATH: Debian and Raspberry Pi OS keep it in /usr/libexec/bluetooth.
version=""
for bluetoothd in bluetoothd /usr/libexec/bluetooth/bluetoothd /usr/lib/bluetooth/bluetoothd /usr/sbin/bluetoothd; do
  version="$("$bluetoothd" -v 2>/dev/null)" && [ -n "$version" ] && break
done
# bluetoothctl comes from the same BlueZ build and is on the PATH: "bluetoothctl: 5.66".
[ -n "$version" ] || version="$(bluetoothctl --version 2>/dev/null | sed -n 's/^bluetoothctl:* *//p')"
if [ -n "$version" ]; then
  ok "BlueZ $version"
  major="${version%%.*}"
  minor="${version#*.}"
  minor="${minor%%.*}"
  if [ "$major" -lt 5 ] || { [ "$major" -eq 5 ] && [ "$minor" -lt 50 ]; }; then
    warn "BlueZ older than 5.50: LE advertising over D-Bus may need --experimental"
  fi
else
  warn "no BlueZ version: neither bluetoothd -v nor bluetoothctl --version answered"
fi
if pgrep -a bluetoothd | grep -q -- '--experimental\|-E\b'; then
  ok "bluetoothd runs with --experimental (not needed on recent BlueZ)"
fi

# The adapter.
if [ -z "$(prop org.bluez.Adapter1 Address)" ]; then
  fail "no adapter $adapter in BlueZ (busctl tree org.bluez lists them)"
else
  ok "adapter $adapter: $(prop org.bluez.Adapter1 Address | tr -d '"')"
  [ "$(prop org.bluez.Adapter1 Powered)" = "true" ] && ok "powered" || fail "not powered: bluetoothctl power on"
  instances="$(prop org.bluez.LEAdvertisingManager1 SupportedInstances)"
  active="$(prop org.bluez.LEAdvertisingManager1 ActiveInstances)"
  if [ -z "$instances" ]; then
    fail "no LEAdvertisingManager1 on $adapter: BlueZ can't advertise there"
  else
    ok "advertising slots: $instances free, $active in use"
    [ "$instances" = "0" ] && warn "no free advertising slot: another program advertises (the plugin needs one)"
  fi
  if busctl introspect org.bluez "$path" org.bluez.GattManager1 >/dev/null 2>&1; then
    ok "GattManager1 on $adapter"
  else
    fail "no GattManager1 on $adapter: BlueZ can't serve GATT there"
  fi
  roles="$(prop org.bluez.Adapter1 Roles)"
  [ -n "$roles" ] && ok "roles: $roles"
fi

# The user Signal K runs as.
if [ -z "$user" ]; then
  user="$(ps -o user= -p "$(pgrep -f signalk-server | head -1)" 2>/dev/null | tr -d ' ')"
fi
if [ -z "$user" ]; then
  warn "Signal K doesn't seem to be running; give its user as the second argument"
elif [ "$user" = "root" ]; then
  ok "Signal K runs as root (it may use BlueZ)"
elif id -nG "$user" 2>/dev/null | tr ' ' '\n' | grep -qx bluetooth; then
  ok "Signal K's user $user is in the bluetooth group"
else
  fail "Signal K's user $user isn't in the bluetooth group: sudo usermod -aG bluetooth $user, then restart Signal K"
fi
conf=/etc/dbus-1/system.d/bluetooth.conf
if [ -f "$conf" ] && grep -q 'group="bluetooth"' "$conf"; then
  ok "$conf lets the bluetooth group talk to BlueZ"
elif [ -f "$conf" ]; then
  warn "$conf has no policy for the bluetooth group"
fi

exit $failed
