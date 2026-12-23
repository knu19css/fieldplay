#!/bin/bash
# Package only the signed application from the macOS release archive.
set -euo pipefail
cd "$(dirname "$0")/.."
archive="dist/FieldPlay-macOS.zip"
./scripts/build-mac.sh
work=$(mktemp -d "$PWD/.build-dmg.XXXXXXXX")
stage="$work/stage"
mount="$work/mount"
image="$work/FieldPlay-macOS.dmg"
mounted=false
cleanup() {
    if [[ "$mounted" == true ]]; then
        hdiutil detach "$mount" -quiet || return 1
    fi
    if [[ "$work" == "$PWD"/.build-dmg.???????? ]]; then
        /bin/rm -rf "$work"
    fi
}
trap cleanup EXIT
mkdir "$stage" "$mount"
ditto -x -k "$archive" "$work/extracted"
app="$work/extracted/FieldPlay.app"
codesign --verify --deep --strict "$app"
archs=" $(lipo -archs "$app/Contents/MacOS/FieldPlay") "
[[ "$archs" == *" arm64 "* && "$archs" == *" x86_64 "* ]]
ditto --norsrc --noextattr "$app" "$stage/FieldPlay.app"
ln -s /Applications "$stage/Applications"
cp "$app/Contents/Resources/FieldPlay.icns" "$stage/.VolumeIcon.icns"
xcrun SetFile -a C "$stage"

hdiutil create -volname FieldPlay -fs HFS+ -format UDZO \
    -imagekey zlib-level=9 -srcfolder "$stage" "$image"
hdiutil verify -quiet "$image"
hdiutil attach -readonly -nobrowse -noautoopen -mountpoint "$mount" "$image"
mounted=true
[[ "$(readlink "$mount/Applications")" == /Applications ]]
[[ ! -e "$mount/FieldPlay.local.json" ]]
[[ -f "$mount/.VolumeIcon.icns" ]]
[[ "$(ls -1 "$mount")" == $'Applications\nFieldPlay.app' ]]
diff -qr "$app" "$mount/FieldPlay.app"
codesign --verify --deep --strict --verbose=2 "$mount/FieldPlay.app"
"$mount/FieldPlay.app/Contents/MacOS/FieldPlay" --smoke-test
hdiutil detach -quiet "$mount"
mounted=false
mv "$image" dist/
(cd dist && shasum -a 256 FieldPlay-macOS.dmg)
