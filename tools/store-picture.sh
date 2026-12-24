#!/usr/bin/env bash
# Draws assets/screenshots/watch.png, the first picture in the Signal K App Store, from the screens in docs/screens/
# (see tools/demo/record.py). Run it again when those change. Needs rsvg-convert.
set -euo pipefail
cd "$(dirname "$0")/.."

screens=(two-values graph wind-dial course anchor compass-ring)
size=330
watch=444  # the whole watch, when its screen is `size`: only the screen shows
svg="$(mktemp)"
trap 'rm -f "$svg"' EXIT
{
  echo '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1280" height="800">'
  echo '<rect width="1280" height="800" fill="#1f4a58"/>'
  for i in "${!screens[@]}"; do
    x=$((70 + (i % 3) * (size + 75)))
    y=$((45 + (i / 3) * (size + 50)))
    r=$((size / 2))
    echo "<circle cx=\"$((x + r))\" cy=\"$((y + r))\" r=\"$((r + 9))\" fill=\"#12303a\"/>"
    echo "<clipPath id=\"c$i\"><circle cx=\"$((x + r))\" cy=\"$((y + r))\" r=\"$r\"/></clipPath>"
    echo "<image x=\"$((x + r - watch / 2))\" y=\"$((y + r - watch / 2))\" width=\"$watch\" height=\"$watch\" clip-path=\"url(#c$i)\" xlink:href=\"data:image/png;base64,$(base64 < "docs/screens/${screens[$i]}.png" | tr -d '\n')\"/>"
  done
  echo '</svg>'
} > "$svg"
mkdir -p assets/screenshots
rsvg-convert --unlimited "$svg" -o assets/screenshots/watch.png
