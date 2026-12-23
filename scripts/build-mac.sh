#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
app="dist/FieldPlay.app"
work=$(mktemp -d "${TMPDIR:-/tmp}/fieldplay.XXXXXXXX")
contents="$work/FieldPlay.app/Contents"
mkdir -p "$contents"/{MacOS,Resources} dist
cp mac/FieldPlay.icns "$contents/Resources/"
cp mac/Info.plist "$contents/Info.plist"
mkdir "$contents/Resources/web"
cp docs/*.{js,html,css,png,webmanifest,svg} "$contents/Resources/web/"
for arch in arm64 x86_64; do
  xcrun swiftc -O -swift-version 5 -target "$arch-apple-macos14.0" -module-cache-path "$PWD/.build/modules" mac/main.swift -o "$work/$arch"
done
lipo -create "$work/arm64" "$work/x86_64" -output "$contents/MacOS/FieldPlay"
codesign --force --sign - --timestamp=none "$work/FieldPlay.app"
codesign --verify --strict --verbose=2 "$work/FieldPlay.app"
if [[ -e "$app" ]]; then mv "$app" "$work/old.app"; fi
mv "$work/FieldPlay.app" "$app"
ditto -c -k --norsrc --keepParent "$app" "$work/FieldPlay-macOS.zip"
mv "$work/FieldPlay-macOS.zip" dist/
echo "Built $app and dist/FieldPlay-macOS.zip"
