#!/usr/bin/env bash
# Builds the watch app for a release, signed, in release/: a .prg for each watch in the manifest, and skerry-watch.iq with
# all of them, for the Connect IQ Store.
#
#   bash tools/build-watch.sh /path/to/developer_key
#
# Needs the Connect IQ SDK's monkeyc on the PATH, and the SDK's device files for each watch.
set -euo pipefail

key="${1:-}"
if [ -z "$key" ] || [ ! -f "$key" ]; then
  echo "Give the path to the Connect IQ signing key: bash tools/build-watch.sh /path/to/developer_key" >&2
  exit 1
fi
key="$(cd "$(dirname "$key")" && pwd)/$(basename "$key")"

root="$(cd "$(dirname "$0")/.." && pwd)"
app="$root/watch-app"
out="$root/release"
build="$(mktemp -d)"
trap 'rm -rf "$build"' EXIT
mkdir -p "$out"

jobs="$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 2)"
[ "$jobs" -le 4 ] || jobs=4

# A folder for each watch: the compiler keeps its working files next to its output, so builds that share one get
# each other's code.
build_one() {
  mkdir -p "$build/$1"
  if monkeyc -d "$1" -f "$app/monkey.jungle" -o "$build/$1/app.prg" -y "$key" -l 3 -r > "$build/$1/log" 2>&1; then
    cp "$build/$1/app.prg" "$out/skerry-watch-$1.prg"
    echo "Built for $1"
  else
    cat "$build/$1/log" >&2
    echo "Failed for $1" >&2
    return 1
  fi
}
export -f build_one
export app build key out

sed -n 's/.*<iq:product id="\([^"]*\)".*/\1/p' "$app/manifest.xml" | xargs -P "$jobs" -I {} bash -c 'set -euo pipefail; build_one {}'

# The store takes one package for all watches.
mkdir -p "$build/store"
if ! monkeyc -e -f "$app/monkey.jungle" -o "$build/store/app.iq" -y "$key" -l 3 -r > "$build/store/log" 2>&1; then
  cat "$build/store/log" >&2
  echo "Failed for the store" >&2
  exit 1
fi
cp "$build/store/app.iq" "$out/skerry-watch.iq"
ls -l "$out"/skerry-watch-*.prg "$out/skerry-watch.iq"
