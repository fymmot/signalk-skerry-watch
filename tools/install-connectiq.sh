#!/usr/bin/env bash
# Installs what CI needs to build the watch app on Linux: the Connect IQ SDK and the device files for each watch in
# the manifest. On your own computer, use Garmin's SDK Manager instead.
#
#   bash tools/install-connectiq.sh /path/to/sdk
#
# Garmin's SDK Manager only downloads device files after a login. To keep a Garmin password out of CI, they come from
# the public Docker image of https://github.com/matco/connectiq-tester: only the layer with the device files, as data.
# Nothing from the image is run. Both downloads are pinned by checksum.
set -euo pipefail

sdk_file="connectiq-sdk-lin-9.3.1-2026-12-07-7ab200325.zip"
sdk_sha256="3547bb543c276a1bdf9a5c28638ebec83cb473cd92174994c2e08297882488f4"

# To update: the layer "COPY /Devices" in a newer connectiq-tester image. This one is from v2.11.0.
devices_repo="matco/connectiq-tester"
devices_sha256="274e4ab6174c905a4c1005c5c361d121454fc774c7077a6faaf4d1a555a60307"

sdk="${1:?Give the folder to install the SDK in: bash tools/install-connectiq.sh /path/to/sdk}"
manifest="$(cd "$(dirname "$0")/.." && pwd)/watch-app/manifest.xml"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

get() { curl --fail --silent --show-error --location --retry 3 "$@"; }

get_sdk() {
  get -o "$tmp/sdk.zip" "https://developer.garmin.com/downloads/connect-iq/sdks/$sdk_file"
  echo "$sdk_sha256  $tmp/sdk.zip" | sha256sum --check --quiet
  mkdir -p "$sdk"
  unzip -q "$tmp/sdk.zip" -d "$sdk"
  chmod +x "$sdk/bin/monkeyc"
}

get_devices() {
  local token watch
  token="$(get "https://ghcr.io/token?scope=repository:$devices_repo:pull" | jq -r .token)"
  get -o "$tmp/devices.tar.gz" -H "Authorization: Bearer $token" \
    "https://ghcr.io/v2/$devices_repo/blobs/sha256:$devices_sha256"
  echo "$devices_sha256  $tmp/devices.tar.gz" | sha256sum --check --quiet
  # The compiler looks for device files in this folder and nowhere else.
  mkdir -p "$HOME/.Garmin/ConnectIQ/Devices"
  # One pass over the archive for all of them. tar fails if one is missing.
  sed -n 's|.*<iq:product id="\([^"]*\)".*|root/.Garmin/ConnectIQ/Devices/\1|p' "$manifest" > "$tmp/devices.txt"
  tar -xzf "$tmp/devices.tar.gz" -C "$HOME/.Garmin/ConnectIQ/Devices" --strip-components=4 --files-from="$tmp/devices.txt"
  while read -r watch; do
    test -f "$HOME/.Garmin/ConnectIQ/Devices/${watch##*/}/compiler.json"
  done < "$tmp/devices.txt"
}

get_sdk &
sdk_job=$!
get_devices
wait "$sdk_job"
echo "Installed $sdk_file and the device files."
