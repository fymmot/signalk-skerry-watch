#!/usr/bin/env bash
# Prints the changelog's section for a release tag. Fails if the tag, package.json and the watch app disagree on the
# version, or if the changelog still says it's unreleased.
#
#   bash tools/release-notes.sh v0.1.0
set -euo pipefail

tag="${1:?Give the release tag: bash tools/release-notes.sh v0.1.0}"
version="${tag#v}"
cd "$(dirname "$0")/.."

fail() { echo "$1" >&2; exit 1; }

plugin="$(sed -n 's/^  "version": "\(.*\)",$/\1/p' package.json)"
app="$(sed -n 's/.*const APP_VERSION = "\([^"]*\)".*/\1/p' watch-app/source/Protocol.mc)"
[ "$plugin" = "$version" ] || fail "The tag is $tag, but package.json has version $plugin."
[ "$app" = "$version" ] || fail "The tag is $tag, but the watch app has version $app."

heading="$(grep -F "## $version " CHANGELOG.md || true)"
[ -n "$heading" ] || fail "CHANGELOG.md has no section \"## $version (date)\"."
case "$heading" in *unreleased*) fail "CHANGELOG.md still says $version is unreleased." ;; esac

awk -v heading="$heading" '$0 == heading { on = 1; next } /^## / { on = 0 } on' CHANGELOG.md
