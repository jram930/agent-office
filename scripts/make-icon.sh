#!/bin/sh
# Builds build/office.icns from the office's own sprites.
set -e
cd "$(dirname "$0")/.."
mkdir -p build/office.iconset
./node_modules/.bin/electron scripts/office-icon.cjs "$PWD/build/office-1024.png"
for s in 16 32 128 256 512; do
  sips -z $s $s build/office-1024.png --out build/office.iconset/icon_${s}x${s}.png >/dev/null
  d=$((s * 2))
  sips -z $d $d build/office-1024.png --out build/office.iconset/icon_${s}x${s}@2x.png >/dev/null
done
iconutil -c icns build/office.iconset -o build/office.icns
echo "build/office.icns written"
