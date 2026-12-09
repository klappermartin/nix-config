#!/usr/bin/env bash
# Run against the Home Manager candidate's mmdc, not a browser from the user's cache.
set -euo pipefail
renderer=$(type -P -- "${1:-mmdc}") || { echo "Renderer not found: ${1:-mmdc}" >&2; exit 1; }
[[ $renderer == /* ]] || renderer="$PWD/$renderer"
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
cd "$scratch"
unset PUPPETEER_EXECUTABLE_PATH
export PUPPETEER_CACHE_DIR="$scratch/cache"
printf 'graph LR; first-->second;\n' | "$renderer" -i - -o test.svg
grep -q '<svg' test.svg
grep -q 'second' test.svg
